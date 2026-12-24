//! Skema cerita yang ditulis agen AI, validasinya, dan nilai bawaan.
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::LazyLock;

pub static CATALOG: LazyLock<Value> =
    LazyLock::new(|| serde_json::from_str(include_str!("../web/catalog.json")).unwrap());
pub static PROPS: LazyLock<BTreeMap<String, Value>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../web/props.json")).unwrap());

/// Waktu di dalam beat: angka detik sejak beat mulai, ATAU "@kata" = tepat saat narator mengucapkan kata itu.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum At {
    Sec(f64),
    Word(String),
}

/// Posisi: "center" | "left" | "right" | "back" | "front" | "far", atau [x,z] / [x,y,z] (meter; tokoh tingginya ±2; z positif = mendekati kamera).
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum Pos {
    Named(String),
    Xyz(Vec<f64>),
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, default)]
pub struct Story {
    /// Judul unggahan.
    pub title: String,
    /// id format dari list_options, atau "custom".
    pub format: String,
    pub niche: String,
    /// Kode bahasa narasi: "id", "en", dll.
    pub language: String,
    /// Teks besar di 1 beat pertama, maks ±7 kata. Harus bisa dimengerti TANPA suara.
    pub hook_text: String,
    /// Deskripsi unggahan; akhiri dengan pertanyaan yang memancing komentar.
    pub description: String,
    pub hashtags: Vec<String>,
    /// faceless (bawaan; tokoh tanpa mata & hidung; mulut, alis, dan lainnya tetap) | face (hanya bila pengguna memintanya) | none (tanpa tokoh, hanya benda + narasi; actors harus kosong)
    pub characters: String,
    /// Gaya gambar: toy (bawaan, 3D mainan) | anime (cel-shading, garis tinta, proporsi anime)
    pub look: String,
    /// none (bawaan; tanpa musik, narasi & efek suara tetap ada). Isi hanya bila pengguna memintanya: quirky | tense | epic | sad | chill
    pub music: String,
    /// pop (1-2 kata besar) | karaoke | box | sinema (tenang, untuk adegan art) | none
    pub caption_style: String,
    /// Nama suara Edge, mis. "id-ID-ArdiNeural", "id-ID-GadisNeural", "en-US-AndrewNeural". "silent" = tanpa suara. Kosong = otomatis dari bahasa.
    pub voice: String,
    /// Kecepatan bicara, 1.0-1.5. Bawaan 1.25.
    pub speed: f64,
    /// Benih acak: ganti agar kota/warna berbeda di tiap video.
    pub seed: u32,
    /// Warna latar untuk setting "stage".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage_color: Option<String>,
    pub cast: Vec<Cast>,
    /// Bikin prop sendiri dari bentuk dasar bila tidak ada di katalog. Kunci = nama prop.
    pub custom_props: BTreeMap<String, Vec<Part>>,
    pub beats: Vec<Beat>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, default)]
pub struct Cast {
    pub id: String,
    /// human | cat | dog | cow | chicken | object:<prop> (benda hidup berwajah, bertangan, berkaki)
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shirt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pants: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skin: Option<String>,
    /// short | long | bun | spiky | afro | bald | hijab
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hair: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hair_color: Option<String>,
    /// cap | crown | helmet | chef | tophat | peci | halo
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hat: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hat_color: Option<String>,
    /// Warna untuk hewan / object.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// Suara Edge khusus bila tokoh ini berdialog.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub voice: Option<String>,
    /// Geser nada suara dalam Hz, -50..80. Positif = cempreng.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pitch: Option<i32>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, default)]
pub struct Part {
    /// box [w,h,d] | cyl [r,h] atau [rAtas,rBawah,h] | cone [r,h] | sph [r] atau [rx,ry,rz] | torus [r,tebal] | roof [w,h,d] | spikes [r] | wheel [r,tebal] | text [w,h]
    pub shape: String,
    pub color: String,
    pub size: Vec<f64>,
    /// Pusat bagian [x,y,z]; y=0 lantai.
    pub pos: [f64; 3],
    /// Rotasi derajat.
    pub rot: [f64; 3],
    pub glow: bool,
    pub text: String,
}

/// Satu shot. Idealnya 1 kalimat pendek (1,2-2,8 detik).
#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, default)]
pub struct Beat {
    /// hook | rule | example | character | escalation | twist | payoff | cta
    pub role: String,
    /// Narasi yang diucapkan. Apit kata penting dengan *bintang* agar caption kuning. Boleh kosong (jeda hening = punchline).
    pub line: String,
    /// id tokoh bila ini dialog tokoh, bukan narator.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speaker: Option<String>,
    /// Durasi detik untuk beat tanpa narasi (bawaan 1.2).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dur: Option<f64>,
    /// Jeda setelah narasi, detik (bawaan 0.1).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pause: Option<f64>,
    /// Lokasi; kosong = sama dengan beat sebelumnya.
    pub setting: String,
    /// day | sunset | night; kosong = sama dengan sebelumnya.
    pub time: String,
    /// true = kota tumbuh dari tanah (bagus untuk hook).
    pub build: bool,
    /// Teks besar di atas layar, mis. "HARI 3", "Rp1.000.000".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label_t: Option<At>,
    /// Adegan 2D bergaya anime yang dilukis (lihat list_options visual: arts). Bila diisi, camera/actors/props/fx diabaikan.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub art: Option<String>,
    pub camera: Camera,
    pub actors: Vec<Actor>,
    pub props: Vec<Prop>,
    pub fx: Vec<Fx>,
    pub sfx: Vec<Sfx>,
    /// true = musik berhenti di beat ini (dipakai tepat sebelum/di punchline).
    pub mute_music: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, default)]
pub struct Camera {
    /// wide | medium | close | extreme | low | top | aerial | behind
    pub shot: String,
    /// static | push | pull | orbit | crash (zoom mendadak) | pan | rise | follow
    #[serde(rename = "move")]
    pub mv: String,
    /// id tokoh atau nama prop yang dibidik.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focus: Option<String>,
    /// Sudut horizontal derajat, -60..60.
    pub angle: f64,
    /// Pengali perbesaran, bawaan 1.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zoom: Option<f64>,
    /// Saat crash zoom terjadi.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub t: Option<At>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, default)]
pub struct Actor {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<Pos>,
    /// Tujuan bila bergerak sepanjang beat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<Pos>,
    /// Ketinggian dari tanah.
    pub y: f64,
    /// Arah hadap derajat; 0 = ke kamera, 90 = ke kanan layar.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub facing: Option<f64>,
    /// idle talk walk run jump dance wave cry panic sit sleep point lift fall celebrate think shock type spin fly sneak push power (kuda-kuda mengumpulkan tenaga)
    pub action: String,
    /// neutral happy sad angry shock smug scared cry dead love sleepy
    #[serde(skip_serializing_if = "Option::is_none")]
    pub face: Option<String>,
    /// Ekspresi berganti ke ini pada face_t.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub face_then: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub face_t: Option<At>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<f64>,
    /// Membesar/mengecil ke skala `to` pada waktu `t`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grow: Option<Grow>,
    /// pop | drop
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enter: Option<String>,
    /// Prop yang dipegang.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hold: Option<String>,
    /// Bagian tubuh yang copot dan jatuh di beat ini.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lose: Option<Lose>,
    /// Bagian yang SUDAH hilang (lanjutan dari beat sebelumnya): head arm_l arm_r leg_l leg_r nose hair hat
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub missing: Vec<String>,
    /// Balon ucapan.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bubble: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bubble_t: Option<At>,
    /// Label nama kecil di atas kepala.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tag: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Grow {
    pub to: f64,
    pub t: At,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Lose {
    pub part: String,
    pub t: At,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, default)]
pub struct Prop {
    /// Nama dari katalog atau custom_props.
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<Pos>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub facing: Option<f64>,
    /// Tulisan yang menempel di prop (cocok untuk "sign").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// drop = mendarat tepat di t. Pilihan: none drop grow shrink spin float shake rise fly throw orbit
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anim: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub t: Option<At>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, default)]
pub struct Fx {
    /// spam (hujan benda menumpuk) fountain confetti explode rain snow smoke sparkle shake flash lines dark aura petals impact
    pub kind: String,
    /// id tokoh yang diselimuti aura.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on: Option<String>,
    /// Prop untuk spam/fountain.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prop: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<Pos>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub t: Option<At>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spread: Option<f64>,
    /// Pengali ukuran benda spam/fountain, bawaan 1 (benda ±0,95 m).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Sfx {
    /// wings wind train rain paper pop whoosh boom ding coin rise scratch crunch splash boing alarm heartbeat sad tada
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub t: Option<At>,
}

fn keys(section: &str) -> Vec<String> {
    match &CATALOG[section] {
        Value::Object(m) => m.keys().cloned().collect(),
        Value::Array(a) => a.iter().filter_map(|v| v.as_str().map(String::from)).collect(),
        _ => vec![],
    }
}

fn or(s: &mut String, d: &str) {
    if s.trim().is_empty() {
        *s = d.into();
    }
}

impl Story {
    /// Isi nilai bawaan; lokasi & waktu diwariskan dari beat sebelumnya.
    pub fn normalize(&mut self) {
        or(&mut self.format, "custom");
        or(&mut self.language, "id");
        or(&mut self.characters, "faceless");
        or(&mut self.look, "toy");
        or(&mut self.music, "none");
        or(&mut self.caption_style, "pop");
        if self.speed <= 0.0 {
            self.speed = 1.25;
        }
        self.speed = self.speed.clamp(0.7, 1.6);
        if self.seed == 0 {
            self.seed = fnv(&self.title) % 100_000 + 1;
        }
        let voice = match self.language.get(..2).unwrap_or("id") {
            "en" => "en-US-AndrewNeural",
            "ms" => "ms-MY-OsmanNeural",
            "jv" => "jv-ID-DimasNeural",
            "su" => "su-ID-JajangNeural",
            "es" => "es-MX-JorgeNeural",
            "pt" => "pt-BR-AntonioNeural",
            "ar" => "ar-SA-HamedNeural",
            "hi" => "hi-IN-MadhurNeural",
            _ => "id-ID-ArdiNeural",
        };
        or(&mut self.voice, voice);
        for c in &mut self.cast {
            or(&mut c.kind, "human");
        }
        let (mut set, mut time) = ("street".to_string(), "day".to_string());
        for b in &mut self.beats {
            or(&mut b.setting, &set);
            or(&mut b.time, &time);
            set = b.setting.clone();
            time = b.time.clone();
            or(&mut b.camera.shot, "wide");
            or(&mut b.camera.mv, "push");
            for a in &mut b.actors {
                or(&mut a.action, "idle");
            }
        }
    }

    /// Kesalahan yang membuat video rusak. Kosong = layak render.
    pub fn problems(&self) -> Vec<String> {
        let mut e = vec![];
        let mut check = |val: &str, section: &str, what: String| {
            let k = keys(section);
            if !k.iter().any(|x| x == val) {
                e.push(format!("{what}: \"{val}\" tidak dikenal. Pilihan: {}", k.join(", ")));
            }
        };
        check(&self.characters, "characters", "characters".into());
        check(&self.look, "looks", "look".into());
        check(&self.music, "music", "music".into());
        if self.caption_style != "none" {
            check(&self.caption_style, "caption_styles", "caption_style".into());
        }
        for c in &self.cast {
            if let Some(h) = &c.hair {
                check(h, "hair", format!("cast {}.hair", c.id));
            }
            if let Some(h) = &c.hat {
                check(h, "hats", format!("cast {}.hat", c.id));
            }
        }
        for (i, b) in self.beats.iter().enumerate() {
            let n = i + 1;
            check(&b.setting, "settings", format!("beat {n} setting"));
            if let Some(a) = &b.art {
                check(a, "arts", format!("beat {n} art"));
            }
            check(&b.time, "times", format!("beat {n} time"));
            check(&b.camera.shot, "shots", format!("beat {n} camera.shot"));
            check(&b.camera.mv, "moves", format!("beat {n} camera.move"));
            for a in &b.actors {
                check(&a.action, "actions", format!("beat {n} {}.action", a.id));
                for f in [&a.face, &a.face_then].into_iter().flatten() {
                    check(f, "faces", format!("beat {n} {}.face", a.id));
                }
                for p in a.missing.iter().chain(a.lose.as_ref().map(|l| &l.part)) {
                    check(p, "parts", format!("beat {n} {} bagian tubuh", a.id));
                }
            }
            for p in &b.props {
                if let Some(a) = &p.anim {
                    check(a, "anims", format!("beat {n} {}.anim", p.kind));
                }
            }
            for f in &b.fx {
                check(&f.kind, "fx", format!("beat {n} fx"));
            }
            for s in &b.sfx {
                check(&s.name, "sfx", format!("beat {n} sfx"));
            }
        }
        if self.title.trim().is_empty() {
            e.push("title kosong".into());
        }
        if self.beats.is_empty() {
            e.push("beats kosong".into());
        }
        if self.beats.len() > 80 {
            e.push("maksimal 80 beat".into());
        }
        for (i, b) in self.beats.iter().enumerate() {
            if self.characters == "none" && !b.actors.is_empty() {
                e.push(format!("beat {}: characters \"none\" berarti tanpa tokoh; hapus actors dan ceritakan lewat props/fx", i + 1));
            }
            let nose = b.actors.iter().any(|a| a.lose.as_ref().is_some_and(|l| l.part == "nose"));
            if self.characters == "faceless" && nose {
                e.push(format!("beat {}: tokoh faceless tidak punya hidung; pakai bagian tubuh lain", i + 1));
            }
        }
        let known = |k: &str| PROPS.contains_key(k) || self.custom_props.contains_key(k);
        let mut prop = |k: &str, w: String| {
            if !known(k) {
                e.push(format!("{w}: prop \"{k}\" tidak ada. Pakai nama dari list_options(section=\"props\") atau definisikan di custom_props"));
            }
        };
        for c in &self.cast {
            if let Some(k) = c.kind.strip_prefix("object:") {
                prop(k, format!("cast {}", c.id));
            }
        }
        for (i, b) in self.beats.iter().enumerate() {
            for p in &b.props {
                prop(&p.kind, format!("beat {}", i + 1));
            }
            for h in b.actors.iter().filter_map(|a| a.hold.as_ref()) {
                prop(h, format!("beat {} hold", i + 1));
            }
            for f in b.fx.iter().filter_map(|f| f.prop.as_ref()) {
                prop(f, format!("beat {} fx", i + 1));
            }
        }
        for c in &self.cast {
            if !c.kind.starts_with("object:") && !["human", "cat", "dog", "cow", "chicken"].contains(&c.kind.as_str()) {
                e.push(format!("cast {}: kind \"{}\" tidak dikenal (human, cat, dog, cow, chicken, object:<prop>)", c.id, c.kind));
            }
        }
        let in_cast = |id: &str| self.cast.iter().any(|c| c.id == id);
        for (i, b) in self.beats.iter().enumerate() {
            let n = i + 1;
            for a in &b.actors {
                if !in_cast(&a.id) {
                    e.push(format!("beat {n}: tokoh \"{}\" belum ada di cast", a.id));
                }
            }
            if let Some(s) = &b.speaker
                && !in_cast(s)
            {
                e.push(format!("beat {n}: speaker \"{s}\" belum ada di cast"));
            }
            if let Some(f) = &b.camera.focus
                && !b.actors.iter().any(|a| &a.id == f)
                && !b.props.iter().any(|p| &p.kind == f)
            {
                e.push(format!("beat {n}: camera.focus \"{f}\" tidak tampil di beat ini"));
            }
        }
        for (k, parts) in &self.custom_props {
            for p in parts {
                let ok: &[usize] = match p.shape.as_str() {
                    "box" | "roof" => &[3],
                    "cyl" => &[2, 3],
                    "sph" => &[1, 3],
                    "cone" | "torus" | "text" | "wheel" => &[2],
                    "spikes" => &[1],
                    _ => &[],
                };
                if !ok.contains(&p.size.len()) {
                    e.push(format!("custom_props {k}: bentuk \"{}\" dengan {} angka size tidak valid", p.shape, p.size.len()));
                }
            }
            if !parts.iter().any(|p| p.shape != "text") {
                e.push(format!("custom_props {k}: butuh minimal satu bentuk padat"));
            }
        }
        e
    }
}

pub fn fnv(s: &str) -> u32 {
    s.bytes().fold(2166136261u32, |h, b| (h ^ b as u32).wrapping_mul(16777619))
}
pub fn slug(s: &str) -> String {
    let t: String = s.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let t = t.split('-').filter(|p| !p.is_empty()).take(7).collect::<Vec<_>>().join("-");
    if t.is_empty() { "video".into() } else { t }
}
/// Huruf & angka saja, untuk mencocokkan kata.
pub fn norm(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn defaults_are_faceless_and_without_music() {
        let mut s: super::Story = serde_json::from_str(r#"{"title":"x","beats":[]}"#).unwrap();
        s.normalize();
        assert_eq!((s.characters.as_str(), s.music.as_str()), ("faceless", "none"));
    }
}
