//! Suara menentukan waktu; waktu menentukan gambar. Hasilnya JSON yang dibaca engine three.js.
use crate::story::{Pos, Story, norm};
use crate::tts::{Speech, Word};
use serde_json::{Value, json};

pub struct Timeline {
    pub json: Value,
    pub starts: Vec<(f64, f64)>,
    pub duration: f64,
    pub warnings: Vec<String>,
}

/// Kelompok caption: 1-2 kata agar terbaca di HP; kata pendek tidak berdiri sendiri.
fn groups(words: &[Word], style: &str) -> Vec<Value> {
    let (max_w, max_c) = if style == "pop" { (2, 11) } else { (4, 22) };
    let mut out: Vec<Vec<&Word>> = vec![];
    for w in words {
        let fits = out.last().is_some_and(|g: &Vec<&Word>| {
            let c: usize = g.iter().map(|x| x.w.chars().count() + 1).sum::<usize>() + w.w.chars().count();
            let prev = &g.last().unwrap().w;
            let tiny = g.len() == 1 && prev.chars().count() <= 2;
            !prev.ends_with([',', '.', '!', '?', ':', '…']) && ((g.len() < max_w && c <= max_c) || tiny)
        });
        if fits { out.last_mut().unwrap().push(w) } else { out.push(vec![w]) }
    }
    out.iter()
        .map(|g| {
            let end = g.last().unwrap();
            let text = g.iter().map(|w| w.w.as_str()).collect::<Vec<_>>().join(" ");
            json!({"text": text.replace(['"', '“', '”'], "").trim_end_matches([',', '.']), "t": g[0].t, "d": end.t + end.d - g[0].t, "hot": g.iter().any(|w| w.hot),
                   "words": g.iter().map(|w| json!({"w": w.w, "t": w.t, "d": w.d})).collect::<Vec<_>>()})
        })
        .collect()
}

/// Ganti semua "@kata" menjadi detik.
fn resolve(v: &mut Value, words: &[Word], dur: f64, n: usize, warn: &mut Vec<String>) {
    match v {
        Value::Object(m) => {
            for (k, x) in m.iter_mut() {
                if matches!(k.as_str(), "t" | "face_t" | "bubble_t" | "label_t") {
                    if let Some(s) = x.as_str() {
                        let key = norm(s);
                        let hit = words.iter().find(|w| norm(&w.w) == key).or_else(|| words.iter().find(|w| !key.is_empty() && norm(&w.w).starts_with(&key)));
                        *x = json!(match hit {
                            Some(w) => w.t,
                            None if key == "end" => dur - 0.1,
                            None => {
                                warn.push(format!("beat {n}: kata acuan \"{s}\" tidak ada di narasi, dipakai tengah beat"));
                                dur * 0.5
                            }
                        });
                    }
                    if let Some(f) = x.as_f64()
                        && f > dur
                    {
                        warn.push(format!("beat {n}: waktu {f:.1} dtk melewati durasi beat ({dur:.1} dtk), digeser"));
                        *x = json!(dur * 0.6);
                    }
                } else {
                    resolve(x, words, dur, n, warn);
                }
            }
        }
        Value::Array(a) => a.iter_mut().for_each(|x| resolve(x, words, dur, n, warn)),
        _ => {}
    }
}

fn xyz(p: &Pos) -> [f64; 3] {
    match p {
        Pos::Xyz(v) if v.len() >= 3 => [v[0], v[1], v[2]],
        Pos::Xyz(v) => [v.first().copied().unwrap_or(0.0), 0.0, v.get(1).copied().unwrap_or(0.0)],
        Pos::Named(s) => match s.as_str() {
            "left" => [-0.95, 0.0, 0.0],
            "right" => [0.95, 0.0, 0.0],
            "back" => [0.0, 0.0, -2.6],
            "front" => [0.0, 0.0, 1.2],
            "far" => [0.0, 0.0, -8.0],
            _ => [0.0; 3],
        },
    }
}

pub fn build(story: &Story, sp: &[Speech], w: u32, h: u32) -> Timeline {
    let (mut t, mut starts, mut beats, mut warnings) = (0.0, vec![], vec![], vec![]);
    let last = story.beats.len().saturating_sub(1);
    for (i, (b, s)) in story.beats.iter().zip(sp).enumerate() {
        let dur = if s.words.is_empty() {
            b.dur.unwrap_or(1.2).clamp(0.3, 8.0)
        } else {
            // Ekor kecil di beat terakhir supaya loop tidak memotong kata.
            (s.dur + b.pause.unwrap_or(0.1).clamp(0.0, 3.0) + if i == last { 0.25 } else { 0.0 }).max(b.dur.unwrap_or(0.0))
        };
        // Bulatkan ke frame agar potongan pas.
        let dur = (dur * 30.0).round() / 30.0;
        let mut v = serde_json::to_value(b).unwrap();
        for (k, a) in b.actors.iter().enumerate() {
            let av = &mut v["actors"][k];
            for (name, p) in [("at", &a.at), ("to", &a.to)] {
                if let Some(p) = p {
                    let q = xyz(p);
                    av[name] = json!([q[0], q[2]]);
                }
            }
            if b.speaker.as_ref() == Some(&a.id) {
                av["speak"] = json!(true);
            }
        }
        for (k, p) in b.props.iter().enumerate() {
            v["props"][k]["at"] = json!(p.at.as_ref().map_or([0.0; 3], xyz));
        }
        for (k, f) in b.fx.iter().enumerate() {
            if let Some(p) = &f.at {
                v["fx"][k]["at"] = json!(xyz(p));
            }
        }
        resolve(&mut v, &s.words, dur, i + 1, &mut warnings);
        v["start"] = json!(t);
        v["dur"] = json!(dur);
        v["words"] = json!(s.words);
        v["groups"] = json!(groups(&s.words, &story.caption_style));
        starts.push((t, dur));
        beats.push(v);
        t += dur;
    }
    let mut meta = serde_json::to_value(story).unwrap();
    meta.as_object_mut().unwrap().remove("beats");
    Timeline { json: json!({"story": meta, "beats": beats, "duration": t, "width": w, "height": h, "fps": if story.beats.iter().any(|b| b.art.is_some()) { 60 } else { 30 }}), starts, duration: t, warnings }
}
