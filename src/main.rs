mod audio;
mod ideas;
mod mcp;
mod render;
mod story;
mod studio;
mod timeline;
mod tts;

use anyhow::{Context, Result, bail};
use rmcp::ServiceExt;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager};

const HELP: &str = "viral3d - video pendek three.js untuk agen AI

  viral3d                          server MCP lewat stdio (untuk Cursor, Codex, Gemini CLI, dll)
  viral3d http [port]              server MCP lewat HTTP di http://127.0.0.1:8765/mcp
  viral3d options [concepts|visual|props]
  viral3d recommend [niche] [tujuan]
  viral3d schema                   skema JSON cerita
  viral3d check <cerita.json>      validasi + skor
  viral3d preview <cerita.json> <hasil.jpg> [nomor beat...]
  viral3d render <cerita.json> [--draft] [opsi]
  bawaan: tokoh faceless, tanpa musik. Untuk naskah lama yang belum begitu:
    --faceless    tokoh tanpa mata & hidung; mulut, alis, dan lainnya tetap
    --no-music    tanpa musik; narasi & efek suara tetap ada
    --anime       pakai gaya anime (disimpan sebagai varian)
  viral3d library | clean
  viral3d doctor                   cek ffmpeg, Chrome, uv

Variabel: VIRAL3D_HOME, VIRAL3D_CHROME, VIRAL3D_WORKERS";

fn show(v: &serde_json::Value) {
    println!("{}", serde_json::to_string_pretty(v).unwrap());
}

/// Impor file; id = nama file supaya bisa dirender ulang tanpa menumpuk salinan.
fn import(s: &studio::Studio, file: &str, args: &[String]) -> Result<(String, serde_json::Value)> {
    let mut st: story::Story = serde_json::from_slice(&std::fs::read(file).with_context(|| file.to_string())?).with_context(|| format!("{file} bukan cerita yang valid"))?;
    let mut id = story::slug(std::path::Path::new(file).file_stem().and_then(|x| x.to_str()).unwrap_or("video"));
    // Akhiran hanya untuk naskah yang memang berbeda dari bawaan.
    if args.iter().any(|x| x == "--faceless") && !matches!(st.characters.as_str(), "" | "faceless") {
        st.characters = "faceless".into();
        id += "-faceless";
    }
    if args.iter().any(|x| x == "--no-music") && !matches!(st.music.as_str(), "" | "none") {
        st.music = "none".into();
        id += "-no-music";
    }
    if args.iter().any(|x| x == "--anime") && st.look != "anime" {
        st.look = "anime".into();
        id += "-anime";
    }
    let v = s.save(st, Some(id.clone()))?;
    Ok((id, v))
}

#[tokio::main]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let arg = |i: usize| a.get(i).map(|s| s.as_str());
    match arg(0).unwrap_or("mcp") {
        "mcp" => {
            let srv = mcp::Server { studio: studio::Studio::open()? }.serve(rmcp::transport::stdio()).await?;
            srv.waiting().await?;
        }
        "http" => {
            let port: u16 = arg(1).unwrap_or("8765").parse().context("port tidak valid")?;
            let st = studio::Studio::open()?;
            let svc: StreamableHttpService<mcp::Server, LocalSessionManager> = StreamableHttpService::new(move || Ok(mcp::Server { studio: st.clone() }), Default::default(), StreamableHttpServerConfig::default());
            // Hanya loopback: alat ini menulis file dan menjalankan proses di komputer pengguna.
            let sock = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
            eprintln!("MCP siap di http://127.0.0.1:{port}/mcp");
            axum::serve(sock, axum::Router::new().route_service("/mcp", svc)).await?;
        }
        "options" => show(&mcp::options(arg(1).unwrap_or("concepts"))?),
        "recommend" => {
            let recent: Vec<_> = studio::Studio::open()?.stories().into_iter().map(|s| s.2.format).collect();
            show(&ideas::recommend(arg(1), arg(2), None, "id", None, &recent, 3));
        }
        "schema" => show(&serde_json::to_value(schemars::schema_for!(story::Story))?),
        "check" => show(&import(&*studio::Studio::open()?, arg(1).context(HELP)?, &a)?.1),
        "preview" => {
            let s = studio::Studio::open()?;
            let (id, _) = import(&s, arg(1).context(HELP)?, &a)?;
            let beats = a.iter().skip(3).filter(|x| !x.starts_with("--")).map(|x| x.parse()).collect::<Result<Vec<usize>, _>>().context("nomor beat tidak valid")?;
            let (jpg, v) = s.preview(&id, &beats).await?;
            std::fs::write(arg(2).context(HELP)?, jpg)?;
            show(&v);
        }
        "render" => {
            let s = studio::Studio::open()?;
            let (id, _) = import(&s, arg(1).context(HELP)?, &a)?;
            let job = s.start(&id, a.iter().any(|x| x == "--draft"))?;
            loop {
                let v = s.status(&job, 5).await?;
                match v["state"].as_str() {
                    Some("running") => eprintln!("{}%", v["progress_percent"]),
                    Some("done") => break show(&v["result"]),
                    _ => bail!("render gagal: {}", v["error"].as_str().unwrap_or("?")),
                }
            }
        }
        "library" => show(&studio::Studio::open()?.library()),
        "clean" => show(&studio::Studio::open()?.clean()?),
        "doctor" => {
            let has = |c: &str, f: &str| std::process::Command::new(c).arg(f).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status().is_ok_and(|s| s.success());
            println!("ffmpeg : {}", if has("ffmpeg", "-version") { "ok" } else { "TIDAK ADA (wajib)" });
            println!("chrome : {}", render::chrome().map_or_else(|e| e.to_string(), |p| p.display().to_string()));
            println!("uv     : {}", if has("uv", "--version") { "ok" } else { "tidak ada (suara natural mati, pakai cadangan)" });
            println!("folder : {}", studio::Studio::open()?.home.display());
        }
        _ => println!("{HELP}"),
    }
    Ok(())
}
