//! Rekomendasi konsep & skor kesiapan. Skor = kelengkapan resep, BUKAN ramalan jumlah penonton.
use crate::story::{Story, norm};
use serde_json::{Value, json};
use std::collections::HashSet;
use std::sync::LazyLock;

pub static DB: LazyLock<Value> = LazyLock::new(|| serde_json::from_str(include_str!("../data/concepts.json")).unwrap());

pub fn list(key: &str) -> &'static Vec<Value> {
    DB[key].as_array().unwrap()
}
pub fn format(id: &str) -> Option<&'static Value> {
    list("formats").iter().find(|f| f["id"] == id)
}
fn strs(v: &Value) -> Vec<&str> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_str()).collect()).unwrap_or_default()
}

/// `recent`: format video sebelumnya, terbaru dulu, supaya kanal tidak monoton.
pub fn recommend(niche: Option<&str>, goal: Option<&str>, fmt: Option<&str>, lang: &str, topic: Option<&str>, recent: &[String], n: usize) -> Value {
    let key = niche.map(norm).unwrap_or_default();
    let matches = |x: &Value| {
        !key.is_empty() && {
            let (id, name) = (norm(x["id"].as_str().unwrap()), norm(x["name"].as_str().unwrap()));
            name.contains(&key) || key.contains(&id)
        }
    };
    let found = list("niches").iter().any(matches);
    let mut out = vec![];
    for ni in list("niches").iter().filter(|x| !found || matches(x)) {
        for f in list("formats") {
            let id = f["id"].as_str().unwrap();
            if fmt.is_some_and(|x| x != id) {
                continue;
            }
            let seeds = strs(&ni["seeds"][id]);
            let fits = strs(&ni["fits"]).iter().position(|x| *x == id);
            if seeds.is_empty() && fits.is_none() && fmt.is_none() {
                continue;
            }
            let mut s = f["heat"].as_f64().unwrap() * 6.0;
            let mut why = vec![format!("format: {}", f["trend"].as_str().unwrap())];
            if let Some(p) = fits {
                s += 22.0 - 5.0 * p as f64;
                why.push(format!("cocok untuk niche {}", ni["name"].as_str().unwrap()));
            }
            if !seeds.is_empty() {
                s += 8.0;
            }
            if let Some(g) = goal {
                if strs(&ni["goal"]).contains(&g) {
                    s += 8.0;
                    why.push(format!("niche cocok untuk tujuan {g}"));
                }
                if g == "monetisasi" && f["seconds"][1].as_f64().unwrap() >= 60.0 {
                    s += 8.0;
                    why.push("sanggup melewati 1 menit".into());
                }
            }
            if let Some(k) = recent.iter().take(4).position(|x| x == id) {
                s -= 14.0 - 3.0 * k as f64;
                why.push("baru saja dipakai, nilainya dikurangi agar kanal tidak monoton".into());
            }
            out.push((s, json!({
                "format": id, "format_name": f["name"], "niche": if found || niche.is_none() { ni["id"].clone() } else { json!(niche) },
                "score": s.round(), "reasons": why, "why_it_works": f["why"], "seconds": f["seconds"],
                "hook_template": f["hook"][if lang.starts_with("id") { "id" } else { "en" }],
                "premise_seeds": if found || niche.is_none() { json!(seeds) } else { json!([]) },
            })));
        }
    }
    out.sort_by(|a, b| b.0.total_cmp(&a.0));
    // Satu format per kartu agar pilihannya benar-benar berbeda.
    let mut seen = HashSet::new();
    let picks: Vec<Value> = out.into_iter().map(|x| x.1).filter(|v| fmt.is_some() || seen.insert(v["format"].to_string())).take(n).collect();
    json!({
        "recommendations": picks, "topic": topic, "trend_checked": DB["trend_checked"],
        "note": if niche.is_some() && !found { "Niche ini di luar katalog; format diurutkan umum, karang premisnya sendiri." } else { "" },
        "next": "Ubah tiap rekomendasi menjadi 1 premis konkret yang orisinal (benih hanya pemantik, sesuaikan dengan topik & bahasa). Tampilkan ke pengguna sebagai pilihan bernomor beserta alasan dan tandai favoritmu. TUNGGU pengguna memilih, kecuali ia bilang 'terserah'. Bila bisa mencari web, cek dulu tren terbaru. Lalu panggil get_format_guide."
    })
}

struct Card {
    score: f64,
    max: f64,
    fixes: Vec<String>,
}
impl Card {
    fn add(&mut self, pts: f64, ok: f64, fix: impl Into<String>) {
        self.max += pts;
        self.score += pts * ok.clamp(0.0, 1.0);
        if ok < 0.75 {
            self.fixes.push(fix.into());
        }
    }
}

fn words(s: &str) -> Vec<String> {
    s.split_whitespace().map(norm).filter(|w| !w.is_empty()).collect()
}

/// `timing`: (mulai, durasi) asli per beat bila suara sudah dibuat; tanpa itu memakai estimasi.
pub fn score(st: &Story, timing: Option<&[(f64, f64)]>, others: &[(String, String)]) -> Value {
    let est: Vec<(f64, f64)> = {
        let mut t = 0.0;
        st.beats
            .iter()
            .map(|b| {
                let n = words(&b.line).len() as f64;
                let d = if n > 0.0 { n / 3.2 + 0.25 } else { b.dur.unwrap_or(1.2) };
                let r = (t, d);
                t += d;
                r
            })
            .collect()
    };
    let tm = timing.unwrap_or(&est);
    let total: f64 = tm.iter().map(|x| x.1).sum();
    let n = st.beats.len().max(1) as f64;
    let mut c = Card { score: 0.0, max: 0.0, fixes: vec![] };
    let first = &st.beats[0];

    // Hook: porsi terbesar karena penonton memutuskan di detik awal.
    let hw = words(&first.line).len();
    c.add(10.0, if (3..=13).contains(&hw) { 1.0 } else { 0.3 }, format!("Kalimat hook {hw} kata; idealnya 4-12 kata dan langsung ke konflik"));
    c.add(8.0, if tm[0].1 <= 3.6 { 1.0 } else { 3.6 / tm[0].1 - 0.3 }, format!("Beat pertama {:.1} dtk; pangkas ke bawah 3,5 dtk", tm[0].1));
    let ht = words(&st.hook_text).len();
    c.add(7.0, if (2..=8).contains(&ht) { 1.0 } else { 0.0 }, "hook_text harus 2-8 kata supaya hook terbaca tanpa suara");
    let moving = |b: &crate::story::Beat| !b.fx.is_empty() || b.build || b.props.iter().any(|p| p.anim.is_some()) || b.actors.iter().any(|a| a.lose.is_some() || a.grow.is_some() || a.to.is_some() || a.enter.is_some() || !["idle", "talk", "think", "sit"].contains(&a.action.as_str()));
    c.add(8.0, moving(first) as u8 as f64, "Beat pertama terlalu diam; beri kejadian visual (fx, lose, drop, crash zoom)");
    let greet = ["halo", "hai", "hello", "pernahkah", "tahukah", "selamat", "welcome"];
    c.add(4.0, !words(&first.line).first().is_some_and(|w| greet.contains(&w.as_str())) as u8 as f64, "Buang salam/pembuka basa-basi di hook");

    // Tempo.
    let avg = total / n;
    c.add(10.0, if avg <= 2.6 { 1.0 } else { 2.6 / avg - 0.2 }, format!("Rata-rata {avg:.1} dtk per shot; pecah kalimat supaya ±1,5-2,5 dtk"));
    let slow: Vec<_> = tm.iter().enumerate().filter(|(_, x)| x.1 > 4.0).map(|(i, _)| (i + 1).to_string()).collect();
    c.add(5.0, 1.0 - slow.len() as f64 / 3.0, format!("Beat {} lebih dari 4 dtk; pecah jadi dua shot", slow.join(", ")));
    let still = st.beats.iter().filter(|b| !moving(b)).count() as f64 / n;
    c.add(14.0, 1.0 - (still - 0.2).max(0.0) * 3.0, format!("{:.0}% beat tanpa kejadian visual; tambah aksi, prop bergerak, atau fx", still * 100.0));

    // Struktur.
    let has = |r: &[&str]| st.beats.iter().any(|b| r.contains(&b.role.as_str()));
    c.add(6.0, has(&["escalation"]) as u8 as f64, "Belum ada beat ber-role escalation");
    let tw = st.beats.iter().position(|b| b.role == "twist");
    c.add(9.0, match tw { Some(i) => if tm[i].0 / total >= 0.5 { 1.0 } else { 0.5 }, None => 0.0 }, "Butuh beat ber-role twist di paruh akhir (±65-85% durasi)");
    let hookw: HashSet<_> = words(&first.line).into_iter().filter(|w| w.len() > 3).collect();
    let tail = st.beats.iter().rev().take(3).flat_map(|b| words(&b.line)).any(|w| hookw.contains(&w));
    let same = st.beats.last().is_some_and(|b| b.setting == first.setting);
    c.add(6.0, if tail { 1.0 } else if same { 0.5 } else { 0.0 }, "Akhir belum menyambung ke awal; ulangi kata kunci hook atau lokasi yang sama supaya video enak diloop");

    // Kamera & audio.
    let shots: HashSet<_> = st.beats.iter().map(|b| &b.camera.shot).collect();
    c.add(5.0, shots.len() as f64 / (n / 2.0).clamp(1.0, 4.0), "Variasi shot kurang; campur wide, close, low, extreme");
    let rep = st.beats.windows(2).filter(|w| w[0].camera.shot == w[1].camera.shot && w[0].camera.focus == w[1].camera.focus && w[0].setting == w[1].setting).count() as f64 / n;
    c.add(5.0, 1.0 - rep * 2.0, "Terlalu banyak shot berurutan dengan bingkai sama; ganti shot atau focus");
    let hush = st.beats.iter().any(|b| b.mute_music || (b.line.trim().is_empty()) || b.pause.unwrap_or(0.0) >= 0.35);
    c.add(4.0, hush as u8 as f64, "Tambahkan satu momen hening (mute_music / beat tanpa narasi) di sekitar punchline");

    // Interaksi & durasi.
    c.add(3.0, st.description.contains('?') as u8 as f64, "Akhiri description dengan pertanyaan untuk memancing komentar");
    let range = format(&st.format).map(|f| (f["seconds"][0].as_f64().unwrap(), f["seconds"][1].as_f64().unwrap())).unwrap_or((15.0, 75.0));
    c.add(6.0, if total >= range.0 * 0.85 && total <= range.1 * 1.1 { 1.0 } else { 0.4 }, format!("Durasi {total:.0} dtk; format ini idealnya {:.0}-{:.0} dtk", range.0, range.1));

    // Orisinalitas terhadap video sendiri: konten nyaris kembar berisiko diturunkan platform.
    let bag = |s: &str| words(s).into_iter().filter(|w| w.len() > 3).collect::<HashSet<_>>();
    let me = bag(&st.beats.iter().map(|b| b.line.as_str()).collect::<Vec<_>>().join(" "));
    let sim = others.iter().map(|(id, t)| { let o = bag(t); (me.intersection(&o).count() as f64 / me.union(&o).count().max(1) as f64, id) }).max_by(|a, b| a.0.total_cmp(&b.0));
    if let Some((s, id)) = sim {
        c.add(8.0, 1.0 - (s - 0.25).max(0.0) * 2.5, format!("Naskah {:.0}% mirip \"{id}\"; ubah premis agar tidak dianggap konten massal", s * 100.0));
    }
    let pct = (c.score / c.max * 100.0).round();
    json!({"score": pct, "ready": pct >= 80.0, "seconds": (total * 10.0).round() / 10.0, "beats": st.beats.len(), "timing": if timing.is_some() { "asli" } else { "estimasi" }, "fixes": c.fixes,
           "meaning": "Skor kesiapan resep (hook, tempo, struktur), bukan ramalan jumlah penonton."})
}
