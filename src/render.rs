//! Render: Rust membagi frame ke beberapa Chrome headless, menerima JPEG,
//! menyusunnya lagi, lalu mengalirkannya langsung ke ffmpeg. Tidak ada frame yang ditulis ke disk.
use anyhow::{Context, Result};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path as P, State},
    http::header,
    response::IntoResponse,
    routing::{get, post},
};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::mpsc;

const CHUNK: usize = 12;
const AHEAD: usize = 160;

struct Ctx {
    token: String,
    timeline: Value,
    times: Vec<f64>,
    next: AtomicUsize,
    written: AtomicUsize,
    tx: mpsc::Sender<Result<(usize, Bytes), String>>,
}
type S = State<Arc<Ctx>>;

async fn next(State(c): S) -> Json<Value> {
    let a = c.next.fetch_add(CHUNK, Ordering::SeqCst);
    // Tahan pekerja yang terlalu jauh di depan agar RAM tidak membengkak.
    while a < c.times.len() && a > c.written.load(Ordering::SeqCst) + AHEAD {
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
    let frames: Vec<_> = (a..(a + CHUNK).min(c.times.len())).map(|i| json!([i, c.times[i]])).collect();
    Json(json!({"frames": frames}))
}

fn router(c: Arc<Ctx>) -> Router {
    // Build dev membaca web/ dari disk supaya tampilan bisa diubah tanpa kompilasi ulang.
    let js = |name: &'static str, s: &'static str| {
        get(move || async move {
            let live = cfg!(debug_assertions).then(|| std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("web").join(name)).ok()).flatten();
            ([(header::CONTENT_TYPE, "text/javascript")], live.unwrap_or_else(|| s.to_string()))
        })
    };
    let base = format!("/job/{}", c.token);
    Router::new()
        .route("/render.html", get(|| async { axum::response::Html(include_str!("../web/render.html")) }))
        .route("/v/three.js", js("vendor/three.min.js", include_str!("../web/vendor/three.min.js")))
        .route("/v/rounded.js", js("vendor/rounded.js", include_str!("../web/vendor/rounded.js")))
        .route("/v/engine.js", js("engine.js", include_str!("../web/engine.js")))
        .route("/v/look.js", js("look.js", include_str!("../web/look.js")))
        .route("/v/gambar.js", js("gambar.js", include_str!("../web/gambar.js")))
        .route("/v/retro.js", js("retro.js", include_str!("../web/retro.js")))
        .route("/v/anime.js", js("anime.js", include_str!("../web/anime.js")))
        .route("/v/props.json", js("props.json", include_str!("../web/props.json")))
        .route("/v/font.ttf", get(|| async { include_bytes!("../web/vendor/montserrat-900.ttf").as_slice().into_response() }))
        .route(&format!("{base}/timeline"), get(|State(c): S| async move { Json(c.timeline.clone()) }))
        .route(&format!("{base}/next"), get(next))
        .route(&format!("{base}/frame/{{n}}"), post(|State(c): S, P(n): P<usize>, b: Bytes| async move { let _ = c.tx.send(Ok((n, b))).await; }))
        .route(&format!("{base}/fail"), post(|State(c): S, b: String| async move { let _ = c.tx.send(Err(b)).await; }))
        .layer(DefaultBodyLimit::max(30 << 20))
        .with_state(c)
}

pub fn chrome() -> Result<PathBuf> {
    if let Ok(p) = std::env::var("VIRAL3D_CHROME") {
        return Ok(p.into());
    }
    let mut c: Vec<PathBuf> = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    ]
    .iter()
    .map(PathBuf::from)
    .collect();
    for d in std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()) {
        for n in ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"] {
            c.push(d.join(n));
        }
    }
    c.into_iter().find(|p| p.exists()).context("Chrome/Chromium tidak ditemukan. Pasang Chrome atau set VIRAL3D_CHROME")
}

/// Folder sementara yang pasti terhapus, juga saat render gagal.
pub struct Temp(pub PathBuf);
impl Temp {
    pub fn new() -> Result<Self> {
        static N: AtomicU32 = AtomicU32::new(0);
        let p = std::env::temp_dir().join(format!("viral3d-{}-{}", std::process::id(), N.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&p)?;
        Ok(Self(p))
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        for _ in 0..5 {
            if std::fs::remove_dir_all(&self.0).is_ok() {
                return;
            }
            std::thread::sleep(Duration::from_millis(60));
        }
    }
}

/// Gambar semua `times`; frame ditulis ke `sink` (stdin ffmpeg) berurutan.
async fn frames(timeline: Value, times: Vec<f64>, workers: usize, tmp: &Path, sink: &mut ChildStdin, progress: &AtomicU32) -> Result<()> {
    let (tx, mut rx) = mpsc::channel(64);
    let total = times.len();
    let token = format!("{:x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_nanos());
    let ctx = Arc::new(Ctx { token: token.clone(), timeline, times, next: 0.into(), written: 0.into(), tx });
    let sock = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let url = format!("http://{}/render.html?job={token}", sock.local_addr()?);
    let app = router(ctx.clone());
    let srv = tokio::spawn(async move { axum::serve(sock, app).await });
    let bin = chrome()?;
    let mut kids: Vec<Child> = vec![];
    for i in 0..workers {
        let mut c = Command::new(&bin);
        c.args(["--headless=new", "--no-first-run", "--no-default-browser-check", "--mute-audio", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disk-cache-size=1", "--enable-unsafe-swiftshader", "--window-size=400,700"]);
        if cfg!(target_os = "macos") {
            c.arg("--use-angle=metal");
        }
        c.arg(format!("--user-data-dir={}", tmp.join(format!("chrome{i}")).display())).arg(&url);
        kids.push(c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true).spawn().context("gagal menjalankan Chrome")?);
    }
    let res = async {
        let (mut buf, mut want) = (BTreeMap::new(), 0usize);
        while want < total {
            let msg = tokio::time::timeout(Duration::from_secs(90), rx.recv()).await.map_err(|_| anyhow::anyhow!("tidak ada frame selama 90 detik (berhenti di {want}/{total})"))?;
            let (n, b) = msg.context("server render tertutup")?.map_err(|e| anyhow::anyhow!("engine three.js: {e}"))?;
            buf.insert(n, b);
            while let Some(b) = buf.remove(&want) {
                sink.write_all(&b).await?;
                want += 1;
                ctx.written.store(want, Ordering::SeqCst);
                progress.store((want * 100 / total) as u32, Ordering::SeqCst);
            }
        }
        Ok(())
    }
    .await;
    srv.abort();
    for k in &mut kids {
        let _ = k.kill().await;
    }
    res
}

fn ffmpeg(args: &[&str], out: &Path) -> Result<Child> {
    Command::new("ffmpeg")
        .args(["-v", "error", "-y"])
        .args(args)
        .arg(out)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .context("ffmpeg tidak ditemukan; pasang dulu ffmpeg")
}
async fn finish(ff: Child, r: Result<()>) -> Result<()> {
    let o = ff.wait_with_output().await?;
    if !o.status.success() {
        let ff = String::from_utf8_lossy(&o.stderr).trim().to_string();
        // Bila engine gagal duluan, itulah penyebab aslinya.
        return Err(match r { Err(e) => e.context(format!("ffmpeg: {ff}")), Ok(()) => anyhow::anyhow!("ffmpeg: {ff}") });
    }
    r
}

pub fn workers() -> usize {
    std::env::var("VIRAL3D_WORKERS").ok().and_then(|x| x.parse().ok()).unwrap_or_else(|| if std::thread::available_parallelism().map_or(4, |n| n.get()) >= 6 { 2 } else { 1 })
}

pub async fn video(timeline: Value, duration: f64, wav: &Path, out: &Path, tmp: &Path, progress: &AtomicU32) -> Result<()> {
    // Adegan 2D dirender 60 fps supaya rambut, kain, dan kamera mengalir.
    let fps = timeline["fps"].as_f64().unwrap_or(30.0);
    let rate = fps.to_string();
    let n = (duration * fps).round() as usize;
    let times = (0..n).map(|i| i as f64 / fps).collect();
    let part = out.with_extension("part.mp4");
    let w = wav.to_string_lossy();
    // Perata volume menghasilkan NaN bila seluruh suara hening, jadi dilewati untuk video tanpa bunyi.
    let silent = std::fs::read(wav)?.iter().skip(44).all(|b| *b == 0);
    let level = if silent { "anull" } else { "loudnorm=I=-14:TP=-1.5:LRA=9" };
    let mut ff = ffmpeg(
        &["-f", "image2pipe", "-framerate", &rate, "-c:v", "mjpeg", "-i", "-", "-i", &w, "-map", "0:v", "-map", "1:a",
          "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-maxrate", "14M", "-bufsize", "28M",
          "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-af", level, "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart"],
        &part,
    )?;
    let mut pipe = ff.stdin.take().unwrap();
    let r = frames(timeline, times, workers(), tmp, &mut pipe, progress).await;
    drop(pipe);
    let r = finish(ff, r).await;
    if r.is_err() {
        let _ = std::fs::remove_file(&part);
        return r;
    }
    Ok(std::fs::rename(part, out)?)
}

/// Lembar kontak: satu gambar berisi banyak momen, untuk diperiksa agen AI.
pub async fn sheet(timeline: Value, times: Vec<f64>, cols: usize, out: &Path, tmp: &Path) -> Result<()> {
    let rows = times.len().div_ceil(cols);
    let tile = format!("tile={cols}x{rows}:padding=6:color=white");
    let mut ff = ffmpeg(&["-f", "image2pipe", "-framerate", "1", "-c:v", "mjpeg", "-i", "-", "-vf", &tile, "-frames:v", "1", "-q:v", "4"], out)?;
    let mut pipe = ff.stdin.take().unwrap();
    let w = workers().min(times.len().div_ceil(CHUNK));
    let r = frames(timeline, times, w, tmp, &mut pipe, &AtomicU32::new(0)).await;
    drop(pipe);
    finish(ff, r).await
}

/// Pemeriksaan hasil akhir: frame hitam, gambar beku, kenyaringan, ukuran.
pub async fn qa(file: &Path) -> Result<Value> {
    let o = Command::new("ffmpeg")
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(file)
        .args(["-vf", "scale=270:-2,blackdetect=d=0.05:pix_th=0.06,freezedetect=n=-62dB:d=0.7", "-af", "ebur128", "-f", "null", "-"])
        .stdin(Stdio::null())
        .output()
        .await?;
    let s = String::from_utf8_lossy(&o.stderr);
    let after = |k: &str| s.rfind(k).map(|i| s[i + k.len()..].split_whitespace().next().unwrap_or("").to_string());
    let (black, freeze) = (s.matches("black_start").count(), s.matches("freeze_start").count());
    let size = s.lines().find(|l| l.contains("Video:")).and_then(|l| l.split(", ").find(|x| x.contains('x') && x.chars().next().is_some_and(|c| c.is_ascii_digit()))).unwrap_or("?").split(' ').next().unwrap_or("?").to_string();
    Ok(json!({"ok": o.status.success() && black == 0 && freeze == 0, "black_segments": black, "frozen_segments": freeze, "loudness_lufs": after("I:"), "duration": after("Duration:").map(|d| d.trim_end_matches(',').to_string()), "resolution": size, "megabytes": (std::fs::metadata(file)?.len() as f64 / 1e5).round() / 10.0}))
}
