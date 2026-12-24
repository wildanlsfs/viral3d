//! Server MCP: alat yang bisa dipanggil agen AI apa pun (stdio atau HTTP).
use crate::{ideas, story::*, studio::Studio};
use base64::Engine;
use rmcp::{
    ServerHandler,
    handler::server::wrapper::Parameters,
    model::{CallToolResult, ContentBlock, Implementation, ServerCapabilities, ServerConfig},
    tool, tool_handler, tool_router,
};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

const GUIDE: &str = "Viral3D membuat video pendek vertikal 3D (three.js) dari naskah JSON, lengkap dengan narasi, efek suara, dan caption.

ALUR WAJIB
1. Tanyakan singkat atau simpulkan: niche, tujuan (views/followers/monetisasi/jualan), bahasa. Tampilkan pilihan dari list_options bila pengguna bingung.
2. recommend_concepts -> sajikan 3 premis konkret bernomor + rekomendasimu. Pengguna yang memilih; bila ia bilang 'terserah', pilih sendiri dan sebutkan alasannya. Pengguna bebas mengganti format, niche, gaya caption, suara, durasi.
   Bawaan: tokoh faceless dan TANPA musik. Jangan menawarkan atau mengisi musik maupun characters = face, kecuali pengguna sendiri yang memintanya.
   Gaya gambar (look): toy atau anime. Tawarkan anime untuk cerita dramatis, sekolah, pertarungan, atau parodi.
3. get_format_guide -> tulis naskah. Baca list_options(section='visual') dan 'props' sebelum menulis.
4. create_story -> perbaiki lewat edit_story sampai check.score >= 80.
5. preview_story -> LIHAT gambarnya. Perbaiki tokoh terpotong, prop menutupi wajah, shot membosankan. Ulangi sampai rapi.
6. render_video -> render_status sampai done. Beri pengguna lokasi file.
Skor adalah kelengkapan resep, bukan janji viral. Jangan menjanjikan jumlah penonton.";

#[derive(Clone)]
pub struct Server {
    pub studio: Arc<Studio>,
}

#[derive(Deserialize, JsonSchema)]
pub struct OptionsReq {
    /// concepts (format, niche, tujuan) | visual (lokasi, aksi, kamera, fx, dll) | props (daftar benda). Kosong = concepts.
    #[serde(default)]
    section: Option<String>,
}
#[derive(Deserialize, JsonSchema)]
pub struct RecommendReq {
    /// Niche bebas; yang ada di katalog memberi benih premis.
    #[serde(default)]
    niche: Option<String>,
    /// views | followers | monetisasi | jualan
    #[serde(default)]
    goal: Option<String>,
    /// Kunci satu format bila pengguna sudah memilih, mis. "in_this_town".
    #[serde(default)]
    format: Option<String>,
    #[serde(default)]
    language: Option<String>,
    /// Topik khusus dari pengguna.
    #[serde(default)]
    topic: Option<String>,
    /// Jumlah rekomendasi, bawaan 3.
    #[serde(default)]
    count: Option<usize>,
}
#[derive(Deserialize, JsonSchema)]
pub struct FormatReq {
    format: String,
}
#[derive(Deserialize, JsonSchema)]
pub struct CreateReq {
    story: Story,
}
#[derive(Deserialize, JsonSchema)]
pub struct BeatEdit {
    /// Nomor beat mulai dari 1.
    number: usize,
    /// replace (bawaan) | insert_before | insert_after | delete
    #[serde(default)]
    op: Option<String>,
    /// Beat lengkap; tidak perlu untuk delete.
    #[serde(default)]
    beat: Option<Beat>,
}
#[derive(Deserialize, JsonSchema)]
pub struct EditReq {
    story_id: String,
    /// Field tingkat atas yang diganti, mis. {"hook_text":"...","voice":"id-ID-GadisNeural"}.
    #[serde(default)]
    set: Option<serde_json::Map<String, Value>>,
    /// Diterapkan berurutan.
    #[serde(default)]
    beats: Vec<BeatEdit>,
}
#[derive(Deserialize, JsonSchema)]
pub struct IdReq {
    story_id: String,
}
#[derive(Deserialize, JsonSchema)]
pub struct PreviewReq {
    story_id: String,
    /// Kosong = satu gambar per beat. Isi nomor beat untuk melihat 4 momen tiap beat (gerakan).
    #[serde(default)]
    beats: Vec<usize>,
}
#[derive(Deserialize, JsonSchema)]
pub struct RenderReq {
    story_id: String,
    /// true = 540x960 cepat; false = 1080x1920 final.
    #[serde(default)]
    draft: bool,
}
#[derive(Deserialize, JsonSchema)]
pub struct StatusReq {
    job_id: String,
    /// Lama menunggu dalam detik, 0-50. Bawaan 45.
    #[serde(default)]
    wait_seconds: Option<u64>,
}

fn reply(r: anyhow::Result<Value>) -> CallToolResult {
    match r {
        Ok(v) => CallToolResult::success(vec![ContentBlock::text(serde_json::to_string(&v).unwrap())]),
        Err(e) => CallToolResult::error(vec![ContentBlock::text(format!("{e:#}"))]),
    }
}

pub fn options(section: &str) -> anyhow::Result<Value> {
    Ok(match section {
        "concepts" => json!({
            "formats": ideas::list("formats").iter().map(|f| json!({"id": f["id"], "name": f["name"], "trend": f["trend"], "hook": f["hook"], "seconds": f["seconds"]})).collect::<Vec<_>>(),
            "niches": ideas::list("niches").iter().map(|f| json!({"id": f["id"], "name": f["name"]})).collect::<Vec<_>>(),
            "goals": ideas::DB["goals"], "note": "Niche dan format di luar daftar juga boleh (format: custom)."}),
        "visual" => CATALOG.clone(),
        "props" => json!({"props": PROPS.keys().collect::<Vec<_>>(), "custom": "Benda lain bisa dirakit lewat story.custom_props dari box, cyl, cone, sph, torus, roof, spikes, text."}),
        _ => anyhow::bail!("section harus concepts, visual, atau props"),
    })
}

pub fn guide(id: &str) -> anyhow::Result<Value> {
    let f = ideas::format(id).ok_or_else(|| anyhow::anyhow!("format \"{id}\" tidak ada; lihat list_options"))?;
    let example: Value = serde_json::from_str(include_str!("../examples/kota-bohong.json"))?;
    Ok(json!({"format": f, "script_rules": ideas::DB["rules"],
        "staging": ["Tokoh ±2 m. Dua tokoh berdialog: at left & right. Jangan taruh prop besar di depan tokoh (z lebih besar).",
            "Waktu efek pakai \"@kata\" agar jatuh tepat di kata narator.", "Caption ada di sepertiga bawah, label/hook di atas; aksi utama di tengah.",
            "Bagian tubuh yang copot (lose) harus diteruskan dengan missing di beat berikutnya.", "Shot close/extreme untuk reaksi, wide/aerial untuk skala, low untuk kesan megah.",
            "characters faceless: tanpa mata & hidung; face tetap terlihat lewat mulut dan alis, perkuat dengan action dan pose. characters none: actors kosong, bidik props.",
            "look anime: tokoh lebih jenjang; emosi muncul sebagai simbol komik dari face (angry, shock, scared, happy, love). Pakai fx aura (on = id tokoh), petals, lines, impact, dan setting rooftop. Lebih-lebihkan hal sepele seperti pertarungan terakhir.",
            "Adegan 2D bergaya anime: isi beat.art dan caption_style sinema. Contoh utuh: examples/burung-kertas.json.",
            "Potongan tubuh gaya retro (arts berawalan 'retro:'): cedera terlihat di detik pertama, kamera masuk ke jaringan, label waktu MENIT sampai BULAN, sembuh, lalu kembali ke awal. Fakta medis wajib dicek. Contoh utuh: examples/paku-berkarat.json.",
            "Ruangan indoor sempit: hindari shot aerial dan prop ber-scale > 1.5."],
        "example_story": example, "next": "Tulis naskah orisinal lalu create_story. Contoh hanya untuk struktur, jangan disalin."}))
}

pub fn edit(studio: &Studio, r: EditReq) -> anyhow::Result<Value> {
    let mut v = serde_json::to_value(studio.load(&r.story_id)?)?;
    for (k, x) in r.set.unwrap_or_default() {
        anyhow::ensure!(k != "beats", "ubah beat lewat field beats, bukan set");
        v[k] = x;
    }
    let mut st: Story = serde_json::from_value(v)?;
    for e in r.beats {
        let (n, len) = (e.number, st.beats.len());
        anyhow::ensure!(n >= 1 && n <= len, "beat {n} tidak ada (1..{len})");
        let op = e.op.as_deref().unwrap_or("replace");
        if op == "delete" {
            st.beats.remove(n - 1);
            continue;
        }
        let b = e.beat.ok_or_else(|| anyhow::anyhow!("beat {n}: isi beat kosong"))?;
        match op {
            "replace" => st.beats[n - 1] = b,
            "insert_before" => st.beats.insert(n - 1, b),
            "insert_after" => st.beats.insert(n, b),
            _ => anyhow::bail!("op tidak dikenal: {op}"),
        }
    }
    studio.save(st, Some(r.story_id))
}

#[tool_router]
impl Server {
    #[tool(description = "Lihat semua pilihan: konsep (format, niche, tujuan), visual (lokasi, aksi, kamera, efek), atau props.", annotations(read_only_hint = true))]
    async fn list_options(&self, Parameters(r): Parameters<OptionsReq>) -> CallToolResult {
        reply(options(r.section.as_deref().unwrap_or("concepts")))
    }
    #[tool(description = "Rekomendasikan konsep video berdasarkan niche, tujuan, dan riwayat video. Sajikan hasilnya sebagai pilihan untuk pengguna.", annotations(read_only_hint = true))]
    async fn recommend_concepts(&self, Parameters(r): Parameters<RecommendReq>) -> CallToolResult {
        let recent: Vec<String> = self.studio.stories().into_iter().map(|s| s.2.format).collect();
        reply(Ok(ideas::recommend(r.niche.as_deref(), r.goal.as_deref(), r.format.as_deref(), r.language.as_deref().unwrap_or("id"), r.topic.as_deref(), &recent, r.count.unwrap_or(3).clamp(1, 9))))
    }
    #[tool(description = "Panduan menulis satu format: struktur beat, aturan naskah, tips tata panggung, dan contoh JSON lengkap.", annotations(read_only_hint = true))]
    async fn get_format_guide(&self, Parameters(r): Parameters<FormatReq>) -> CallToolResult {
        reply(guide(&r.format))
    }
    #[tool(description = "Simpan naskah cerita baru. Memvalidasi, memberi skor kesiapan, dan daftar perbaikan.")]
    async fn create_story(&self, Parameters(r): Parameters<CreateReq>) -> CallToolResult {
        reply(self.studio.save(r.story, None))
    }
    #[tool(description = "Ubah sebagian cerita: ganti field tingkat atas dan/atau ganti, sisipkan, hapus beat.")]
    async fn edit_story(&self, Parameters(r): Parameters<EditReq>) -> CallToolResult {
        reply(edit(&self.studio, r))
    }
    #[tool(description = "Ambil JSON lengkap satu cerita.", annotations(read_only_hint = true))]
    async fn get_story(&self, Parameters(r): Parameters<IdReq>) -> CallToolResult {
        reply(self.studio.load(&r.story_id).and_then(|s| Ok(serde_json::to_value(s)?)))
    }
    #[tool(description = "Render lembar kontak (gambar) untuk diperiksa secara visual, plus waktu asli tiap beat. Wajib sebelum render_video.")]
    async fn preview_story(&self, Parameters(r): Parameters<PreviewReq>) -> CallToolResult {
        match self.studio.preview(&r.story_id, &r.beats).await {
            Ok((jpg, v)) => CallToolResult::success(vec![ContentBlock::image(base64::engine::general_purpose::STANDARD.encode(jpg), "image/jpeg"), ContentBlock::text(v.to_string())]),
            Err(e) => reply(Err(e)),
        }
    }
    #[tool(description = "Mulai render MP4 di latar belakang. Mengembalikan job_id; pantau dengan render_status.")]
    async fn render_video(&self, Parameters(r): Parameters<RenderReq>) -> CallToolResult {
        reply(self.studio.start(&r.story_id, r.draft).map(|j| json!({"job_id": j, "next": "Panggil render_status sampai state = done."})))
    }
    #[tool(description = "Tunggu dan cek kemajuan render. Saat selesai memberi lokasi file dan hasil pemeriksaan mutu.", annotations(read_only_hint = true))]
    async fn render_status(&self, Parameters(r): Parameters<StatusReq>) -> CallToolResult {
        reply(self.studio.status(&r.job_id, r.wait_seconds.unwrap_or(45).min(50)).await)
    }
    #[tool(description = "Daftar cerita, video, dan pemakaian disk.", annotations(read_only_hint = true))]
    async fn list_library(&self) -> CallToolResult {
        reply(Ok(self.studio.library()))
    }
    #[tool(description = "Hemat storage: hapus cache suara dan video draft. Cerita dan video final tetap ada.")]
    async fn clean_storage(&self) -> CallToolResult {
        reply(self.studio.clean())
    }
}

#[tool_handler]
impl ServerHandler for Server {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build()).with_server_info(Implementation::new("viral3d", env!("CARGO_PKG_VERSION"))).with_instructions(GUIDE)
    }
}
