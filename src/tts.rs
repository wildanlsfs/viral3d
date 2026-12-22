//! Narasi + waktu per kata. Urutan: Edge TTS (gratis, online) -> `say` macOS -> estimasi hening.
use crate::story::{Story, fnv, norm};
use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

pub const SR: u32 = 44_100;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Word {
    pub w: String,
    pub t: f64,
    pub d: f64,
    #[serde(default)]
    pub hot: bool,
}
#[derive(Clone, Default)]
pub struct Speech {
    pub words: Vec<Word>,
    pub pcm: Vec<f32>,
    pub dur: f64,
}

const PY: &str = r#"
import asyncio, json, sys, edge_tts
jobs = json.load(sys.stdin); sem = asyncio.Semaphore(4)
async def one(j):
    async with sem:
        for n in range(4):
            try:
                audio, words = b"", []
                async for c in edge_tts.Communicate(j["text"], j["voice"], rate=j["rate"], pitch=j["pitch"], boundary="WordBoundary").stream():
                    if c["type"] == "audio": audio += c["data"]
                    elif c["type"] == "WordBoundary": words.append({"w": c["text"], "t": c["offset"]/1e7, "d": c["duration"]/1e7})
                if not audio or not words: raise RuntimeError("audio kosong")
                open(j["out"] + ".mp3", "wb").write(audio)
                json.dump(words, open(j["out"] + ".json", "w"))
                return
            except Exception as e:
                err = e; await asyncio.sleep(1.5 * (n + 1))
        raise err
async def main(): await asyncio.gather(*[one(j) for j in jobs])
asyncio.run(main())
"#;

/// Teks tampil (tanpa bintang) + penanda kata penting.
fn tokens(line: &str) -> Vec<(String, bool)> {
    let (mut out, mut hot) = (vec![], false);
    for tok in line.split_whitespace() {
        let start = tok.starts_with('*') || hot;
        let stars = tok.matches('*').count();
        if stars % 2 == 1 {
            hot = !hot;
        }
        let clean: String = tok.chars().filter(|c| *c != '*').collect();
        if !clean.is_empty() {
            out.push((clean, start || stars > 0));
        }
    }
    out
}

/// Petakan waktu kata dari mesin suara ke token asli lewat posisi karakter
/// (mesin bisa memecah/menggabung token seperti "50%" atau "Rp1.000").
fn align(tokens: &[(String, bool)], raw: &[Word]) -> Vec<Word> {
    let mut marks = vec![]; // (posisi karakter kumulatif, waktu)
    let mut n = 0.0;
    for w in raw {
        marks.push((n, w.t));
        n += norm(&w.w).chars().count().max(1) as f64;
        marks.push((n, w.t + w.d));
    }
    let total: f64 = tokens.iter().map(|t| norm(&t.0).chars().count().max(1) as f64).sum();
    let at = |p: f64, end: bool| -> f64 {
        let it = marks.windows(2);
        let mut best = marks.last().map_or(0.0, |m| m.1);
        for w in it {
            let inside = if end { p > w[0].0 && p <= w[1].0 } else { p >= w[0].0 && p < w[1].0 };
            if inside {
                best = w[0].1 + (w[1].1 - w[0].1) * (p - w[0].0) / (w[1].0 - w[0].0);
                break;
            }
        }
        best
    };
    let k = n / total.max(1.0);
    let mut pos = 0.0;
    tokens
        .iter()
        .map(|(s, hot)| {
            let l = norm(s).chars().count().max(1) as f64;
            let (a, b) = (at(pos * k + 1e-6, false), at((pos + l) * k - 1e-6, true));
            pos += l;
            Word { w: s.clone(), t: a, d: (b - a).max(0.05), hot: *hot || s.chars().any(|c| c.is_ascii_digit()) }
        })
        .collect()
}

fn estimate(text: &str, speed: f64) -> Vec<Word> {
    let mut t = 0.05;
    text.split_whitespace()
        .map(|w| {
            let d = (0.09 + 0.05 * w.chars().count() as f64) / speed * 1.25;
            let x = Word { w: w.into(), t, d, hot: false };
            t += d + if w.ends_with([',', '.', '!', '?']) { 0.18 } else { 0.02 };
            x
        })
        .collect()
}

pub async fn decode(path: &Path) -> Result<Vec<f32>> {
    let o = Command::new("ffmpeg")
        .args(["-v", "error", "-i"])
        .arg(path)
        .args(["-ac", "1", "-ar", &SR.to_string(), "-f", "f32le", "-"])
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .output()
        .await
        .context("ffmpeg tidak ditemukan; pasang dulu ffmpeg")?;
    if !o.status.success() {
        bail!("ffmpeg gagal membaca suara: {}", String::from_utf8_lossy(&o.stderr));
    }
    Ok(o.stdout.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect())
}

async fn edge(jobs: &[serde_json::Value]) -> Result<()> {
    let mut c = Command::new("uv");
    c.args(["run", "--no-project", "--python", "3.12", "--with", "edge-tts==7.4.2", "python", "-c", PY]);
    let mut ch = c
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .context("`uv` tidak ditemukan (dibutuhkan untuk Edge TTS)")?;
    ch.stdin.take().unwrap().write_all(&serde_json::to_vec(jobs)?).await?;
    let o = tokio::time::timeout(std::time::Duration::from_secs(150), ch.wait_with_output()).await.context("Edge TTS kehabisan waktu")??;
    if !o.status.success() {
        let s = String::from_utf8_lossy(&o.stderr);
        bail!("Edge TTS gagal: {}", s.lines().last().unwrap_or(""));
    }
    Ok(())
}

async fn say(text: &str, lang: &str, speed: f64, out: &Path) -> Result<()> {
    let mut c = Command::new("say");
    if lang.starts_with("id") {
        c.args(["-v", "Damayanti"]);
    }
    let ok = c
        .args(["-r", &format!("{:.0}", 175.0 * speed), "-o"])
        .arg(out)
        .arg("--")
        .arg(text)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await?
        .success();
    if !ok {
        bail!("`say` gagal");
    }
    Ok(())
}

/// Hasil: satu Speech per beat, dan catatan bila memakai suara cadangan.
pub async fn synth(story: &Story, cache: &Path) -> Result<(Vec<Speech>, Option<String>)> {
    std::fs::create_dir_all(cache)?;
    let mut plan: Vec<Option<(PathBuf, String)>> = vec![];
    let mut jobs = vec![];
    let silent = story.voice == "silent";
    let toks: Vec<_> = story.beats.iter().map(|b| tokens(&b.line)).collect();
    for (b, tk) in story.beats.iter().zip(&toks) {
        let text = tk.iter().map(|t| t.0.as_str()).collect::<Vec<_>>().join(" ");
        if norm(&text).is_empty() {
            plan.push(None);
            continue;
        }
        let sp = b.speaker.as_ref().and_then(|s| story.cast.iter().find(|c| &c.id == s));
        let voice = sp.and_then(|c| c.voice.clone()).unwrap_or_else(|| story.voice.clone());
        let pitch = format!("{:+}Hz", sp.and_then(|c| c.pitch).unwrap_or(0).clamp(-50, 80));
        let rate = format!("{:+.0}%", (story.speed - 1.0) * 100.0);
        let key = format!("{voice}|{pitch}|{rate}|{text}");
        let out = cache.join(format!("{:08x}{:08x}", fnv(&key), fnv(&format!("{key}#2"))));
        if !silent && !out.with_extension("json").exists() {
            jobs.push(serde_json::json!({"text": text, "voice": voice, "rate": rate, "pitch": pitch, "out": out}));
        }
        plan.push(Some((out, text)));
    }
    let mut note = None;
    if !jobs.is_empty()
        && let Err(e) = edge(&jobs).await
    {
        note = Some(format!("{e:#}. Beat yang gagal memakai suara cadangan."));
    }
    let mut res = vec![];
    for (p, tk) in plan.iter().zip(&toks) {
        let Some((out, text)) = p else {
            res.push(Speech::default());
            continue;
        };
        let (mut raw, mut pcm);
        if silent {
            raw = estimate(text, story.speed);
            pcm = vec![];
        } else if out.with_extension("json").exists() {
            raw = serde_json::from_slice(&std::fs::read(out.with_extension("json"))?)?;
            pcm = decode(&out.with_extension("mp3")).await?;
        } else {
            raw = estimate(text, story.speed);
            pcm = vec![];
            let f = out.with_extension("aiff");
            if cfg!(target_os = "macos") && say(text, &story.language, story.speed, &f).await.is_ok() {
                pcm = decode(&f).await?;
                let _ = std::fs::remove_file(&f);
                let thr = |s: &f32| s.abs() > 0.01;
                let (a, z) = (pcm.iter().position(thr).unwrap_or(0), pcm.iter().rposition(thr).unwrap_or(0));
                let (a, z) = (a as f64 / SR as f64, z as f64 / SR as f64);
                let end = raw.last().map_or(1.0, |w| w.t + w.d) - 0.05;
                for w in &mut raw {
                    w.t = a + (w.t - 0.05) * (z - a) / end;
                    w.d *= (z - a) / end;
                }
            }
        }
        // Buang hening di awal & akhir: potongan jatuh 0,06 detik sebelum kata pertama.
        let cut = (raw.first().map_or(0.0, |w| w.t) - 0.06).max(0.0);
        let end = raw.last().map_or(0.0, |w| w.t + w.d) + 0.1;
        for w in &mut raw {
            w.t -= cut;
        }
        let (a, z) = ((cut * SR as f64) as usize, (end * SR as f64) as usize);
        pcm.truncate(z);
        pcm.drain(..a.min(pcm.len()));
        let n = pcm.len();
        for i in 0..n.min(900) {
            pcm[n - 1 - i] *= i as f32 / 900.0;
        }
        res.push(Speech { words: align(tk, &raw), pcm, dur: end - cut });
    }
    Ok((res, note))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn aligns_split_tokens() {
        let tk = tokens("Harganya *Rp1.000 saja* sekarang!");
        assert_eq!(tk.iter().map(|t| t.1).collect::<Vec<_>>(), [false, true, true, false]);
        let raw: Vec<Word> = [("Harganya", 0.1, 0.4), ("Rp", 0.5, 0.2), ("1000", 0.7, 0.5), ("saja", 1.2, 0.3), ("sekarang", 1.5, 0.5)]
            .map(|(w, t, d)| Word { w: w.into(), t, d, hot: false })
            .into();
        let a = align(&tk, &raw);
        assert_eq!(a.len(), 4);
        assert!((a[1].t - 0.5).abs() < 0.01 && (a[3].t - 1.5).abs() < 0.01, "{a:?}");
        assert!((a[3].t + a[3].d - 2.0).abs() < 0.01);
    }
}
