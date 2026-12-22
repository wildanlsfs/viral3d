//! Penyimpanan cerita & pekerjaan render. Dipakai bersama oleh MCP dan CLI.
use crate::{audio, ideas, render, story::*, timeline, tts};
use anyhow::{Context, Result, bail};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::{Semaphore, watch};

pub struct Job {
    pub story: String,
    pub progress: AtomicU32,
    pub started: Instant,
    pub done: watch::Sender<Option<std::result::Result<Value, String>>>,
}
pub struct Studio {
    pub home: PathBuf,
    jobs: Mutex<BTreeMap<String, Arc<Job>>>,
    gate: Semaphore,
}

impl Studio {
    pub fn open() -> Result<Arc<Self>> {
        let home = match std::env::var_os("VIRAL3D_HOME") {
            Some(h) => h.into(),
            None => {
                let h = PathBuf::from(std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).context("HOME tidak ada")?);
                if cfg!(target_os = "macos") { h.join("Movies/Viral3D") } else { h.join("Videos/Viral3D") }
            }
        };
        for d in ["stories", "videos", "cache"] {
            std::fs::create_dir_all(home.join(d)).with_context(|| format!("tidak bisa membuat {}", home.display()))?;
        }
        Ok(Arc::new(Self { home, jobs: Default::default(), gate: Semaphore::new(1) }))
    }
    fn path(&self, id: &str) -> Result<PathBuf> {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            bail!("story_id tidak valid: {id}");
        }
        Ok(self.home.join("stories").join(format!("{id}.json")))
    }
    pub fn load(&self, id: &str) -> Result<Story> {
        let b = std::fs::read(self.path(id)?).with_context(|| format!("cerita \"{id}\" tidak ada; lihat list_library"))?;
        Ok(serde_json::from_slice(&b)?)
    }
    /// (waktu ubah, id, cerita), terbaru dulu.
    pub fn stories(&self) -> Vec<(SystemTime, String, Story)> {
        let mut v: Vec<_> = std::fs::read_dir(self.home.join("stories"))
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let id = e.path().file_stem()?.to_str()?.to_string();
                Some((e.metadata().ok()?.modified().ok()?, id.clone(), self.load(&id).ok()?))
            })
            .collect();
        v.sort_by(|a, b| b.0.cmp(&a.0));
        v
    }
    fn others(&self, id: &str) -> Vec<(String, String)> {
        self.stories().into_iter().filter(|s| s.1 != id).map(|s| (s.1, s.2.beats.iter().map(|b| b.line.clone()).collect::<Vec<_>>().join(" "))).collect()
    }
    pub fn save(&self, mut st: Story, id: Option<String>) -> Result<Value> {
        st.normalize();
        let bad = st.problems();
        if !bad.is_empty() {
            bail!("Cerita belum valid, perbaiki:\n- {}", bad.join("\n- "));
        }
        let id = match id {
            Some(i) => i,
            None => {
                let base = slug(&st.title);
                (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}-{n}") }).find(|i| self.path(i).is_ok_and(|p| !p.exists())).unwrap()
            }
        };
        std::fs::write(self.path(&id)?, serde_json::to_vec_pretty(&st)?)?;
        let sc = ideas::score(&st, None, &self.others(&id));
        let next = if sc["ready"] == true { "Panggil preview_story untuk memeriksa gambar." } else { "Perbaiki poin di fixes lewat edit_story sampai skor >= 80, baru preview_story." };
        Ok(json!({"story_id": id, "check": sc, "next": next}))
    }
    async fn prepare(&self, st: &Story, w: u32, h: u32) -> Result<(timeline::Timeline, Vec<tts::Speech>, Option<String>)> {
        let (sp, note) = tts::synth(st, &self.home.join("cache")).await?;
        Ok((timeline::build(st, &sp, w, h), sp, note))
    }

    /// Lembar kontak. `beats` kosong = satu gambar per beat; diisi = 4 momen per beat terpilih.
    pub async fn preview(&self, id: &str, beats: &[usize]) -> Result<(Vec<u8>, Value)> {
        let st = self.load(id)?;
        let (tl, _, note) = self.prepare(&st, 360, 640).await?;
        let mut times = vec![];
        for (i, (a, d)) in tl.starts.iter().enumerate() {
            if beats.is_empty() {
                times.push(a + d * 0.62);
            } else if beats.contains(&(i + 1)) {
                times.extend([0.08, 0.36, 0.64, 0.95].map(|k| a + d * k));
            }
        }
        if times.is_empty() {
            bail!("nomor beat tidak ada; cerita ini punya {} beat", st.beats.len());
        }
        let _g = self.gate.acquire().await?;
        let tmp = render::Temp::new()?;
        let out = tmp.0.join("sheet.jpg");
        let cols = if beats.is_empty() { times.len().clamp(1, 5) } else { 4 };
        render::sheet(tl.json.clone(), times, cols, &out, &tmp.0).await?;
        let sc = ideas::score(&st, Some(&tl.starts), &self.others(id));
        let list: Vec<_> = tl.starts.iter().zip(&st.beats).enumerate().map(|(i, ((a, d), b))| format!("{}. {a:.1}s ({d:.1}s) {}", i + 1, b.line)).collect();
        Ok((std::fs::read(out)?, json!({"check": sc, "warnings": tl.warnings, "voice_note": note, "layout": if beats.is_empty() { format!("{cols} kolom, urut beat kiri->kanan") } else { "satu baris per beat: 8%, 36%, 64%, 95%".into() }, "beats": list})))
    }

    pub fn start(self: &Arc<Self>, id: &str, draft: bool) -> Result<String> {
        let st = self.load(id)?;
        let mut jobs = self.jobs.lock().unwrap();
        if let Some((k, _)) = jobs.iter().find(|(_, j)| j.story == id && j.done.borrow().is_none()) {
            return Ok(k.clone());
        }
        let jid = format!("job-{}", jobs.len() + 1);
        let job = Arc::new(Job { story: id.into(), progress: 0.into(), started: Instant::now(), done: watch::channel(None).0 });
        jobs.insert(jid.clone(), job.clone());
        let (me, id) = (self.clone(), id.to_string());
        tokio::spawn(async move {
            let r = me.run(&id, st, draft, &job.progress).await.map_err(|e| format!("{e:#}"));
            job.done.send_replace(Some(r));
        });
        Ok(jid)
    }
    async fn run(&self, id: &str, st: Story, draft: bool, progress: &AtomicU32) -> Result<Value> {
        let t0 = Instant::now();
        let (w, h) = if draft { (540, 960) } else { (1080, 1920) };
        let (tl, sp, note) = self.prepare(&st, w, h).await?;
        let _g = self.gate.acquire().await?;
        let tmp = render::Temp::new()?;
        let wav = tmp.0.join("mix.wav");
        std::fs::write(&wav, audio::mix(&tl, &sp, st.seed))?;
        let out = self.home.join("videos").join(format!("{id}{}.mp4", if draft { "-draft" } else { "" }));
        render::video(tl.json.clone(), tl.duration, &wav, &out, &tmp.0, progress).await?;
        let mut files = json!({"video": out});
        if !draft {
            let cover = out.with_extension("jpg");
            render::sheet(tl.json.clone(), vec![tl.starts[0].1 * 0.7], 1, &cover, &tmp.0).await?;
            let txt = out.with_extension("txt");
            std::fs::write(&txt, format!("{}\n\n{}\n\n{}\n", st.title, st.description, st.hashtags.iter().map(|h| format!("#{}", h.trim_start_matches('#'))).collect::<Vec<_>>().join(" ")))?;
            files["cover"] = json!(cover);
            files["post_text"] = json!(txt);
        }
        Ok(json!({"files": files, "qa": render::qa(&out).await?, "check": ideas::score(&st, Some(&tl.starts), &self.others(id)), "warnings": tl.warnings, "voice_note": note, "render_seconds": t0.elapsed().as_secs(),
                  "reminder": "Tonton dulu sebelum unggah, dan aktifkan label konten AI bila diwajibkan platform."}))
    }
    pub async fn status(&self, jid: &str, wait: u64) -> Result<Value> {
        let job = self.jobs.lock().unwrap().get(jid).cloned().with_context(|| format!("job \"{jid}\" tidak ada"))?;
        let mut rx = job.done.subscribe();
        let _ = tokio::time::timeout(Duration::from_secs(wait), rx.wait_for(|d| d.is_some())).await;
        let d = job.done.borrow().clone();
        Ok(match d {
            Some(Ok(v)) => json!({"state": "done", "story_id": job.story, "result": v}),
            Some(Err(e)) => json!({"state": "failed", "story_id": job.story, "error": e}),
            None => json!({"state": "running", "progress_percent": job.progress.load(Ordering::SeqCst), "elapsed_seconds": job.started.elapsed().as_secs(), "next": "Panggil render_status lagi."}),
        })
    }
    pub fn library(&self) -> Value {
        let v: Vec<_> = self.stories().into_iter().map(|(_, id, s)| {
            let f = self.home.join("videos").join(format!("{id}.mp4"));
            json!({"story_id": id, "title": s.title, "format": s.format, "niche": s.niche, "beats": s.beats.len(), "video": f.exists().then_some(f)})
        }).collect();
        json!({"folder": self.home, "stories": v, "disk_megabytes": {"videos": mb(&self.home.join("videos")), "cache": mb(&self.home.join("cache"))}})
    }
    /// Hanya menghapus yang bisa dibuat ulang: cache suara dan render draft.
    pub fn clean(&self) -> Result<Value> {
        let before = mb(&self.home);
        for e in std::fs::read_dir(self.home.join("cache"))?.flatten() {
            if e.path().extension().is_some_and(|x| ["mp3", "json", "aiff"].iter().any(|k| x == *k)) {
                std::fs::remove_file(e.path())?;
            }
        }
        for e in std::fs::read_dir(self.home.join("videos"))?.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.ends_with("-draft.mp4") || n.ends_with(".part.mp4") {
                std::fs::remove_file(e.path())?;
            }
        }
        Ok(json!({"before_megabytes": before, "after_megabytes": mb(&self.home), "kept": "cerita dan video final"}))
    }
}
fn mb(p: &Path) -> f64 {
    fn sum(p: &Path) -> u64 {
        std::fs::read_dir(p).into_iter().flatten().flatten().map(|e| if e.path().is_dir() { sum(&e.path()) } else { e.metadata().map_or(0, |m| m.len()) }).sum()
    }
    (sum(p) as f64 / 1e5).round() / 10.0
}
