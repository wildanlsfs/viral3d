//! Efek suara (dan musik, hanya bila diminta) disintesis sendiri, tanpa file sampel.
use crate::timeline::Timeline;
use crate::tts::{SR, Speech};
use serde_json::Value;
use std::f32::consts::TAU;

const S: f32 = SR as f32;
struct Rng(u32);
impl Rng {
    fn n(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}
struct Bus(Vec<[f32; 2]>);
impl Bus {
    fn add(&mut self, at: f64, len: f32, vol: f32, pan: f32, mut f: impl FnMut(f32) -> f32) {
        let a = (at.max(0.0) * SR as f64) as usize;
        for i in 0..(len * S) as usize {
            let Some(x) = self.0.get_mut(a + i) else { break };
            let v = f(i as f32 / S) * vol;
            x[0] += v * (1.0 - pan.max(0.0));
            x[1] += v * (1.0 + pan.min(0.0));
        }
    }
}
fn hz(m: f32) -> f32 {
    440.0 * 2f32.powf((m - 69.0) / 12.0)
}

fn sfx(b: &mut Bus, name: &str, at: f64, vol: f32, seed: u32) {
    let mut r = Rng(seed | 1);
    let mut ph = 0.0f32;
    let mut lp = 0.0f32;
    let mut sweep = move |f: f32| {
        ph += f / S;
        (ph * TAU).sin()
    };
    match name {
        "pop" => b.add(at, 0.12, vol * 0.55, 0.0, |t| sweep(380.0 + 900.0 * (t / 0.05).min(1.0)) * (-t * 34.0).exp()),
        "whoosh" => b.add(at - 0.12, 0.36, vol * 0.8, 0.0, |t| {
            let e = (t / 0.36 * std::f32::consts::PI).sin().powi(2);
            lp += (r.n() - lp) * (0.04 + 0.22 * e);
            lp * e
        }),
        // Suara alam dari derau yang disaring, tanpa nada.
        "wings" => b.add(at, 1.5, vol * 1.1, 0.0, |t| {
            let e = (t * 11.0 * std::f32::consts::PI).sin().abs().powi(3) + 0.6 * (t * 14.3 * std::f32::consts::PI + 1.0).sin().abs().powi(4);
            lp += (r.n() - lp) * (0.05 + 0.16 * e);
            lp * e * (t * 8.0).min(1.0) * (1.0 - t / 1.5)
        }),
        "wind" => b.add(at, 3.4, vol * 0.75, 0.0, |t| {
            lp += (r.n() - lp) * (0.018 + 0.014 * (t * 1.9).sin());
            lp * (t / 3.4 * std::f32::consts::PI).sin()
        }),
        "train" => b.add(at, 2.6, vol * 1.2, 0.0, |t| {
            lp += (r.n() - lp) * 0.05;
            let k = (t * 3.4).fract();
            let clack = (-k * 26.0).exp() + 0.8 * (-((k - 0.22).abs()) * 40.0).exp() * (k > 0.22) as u8 as f32;
            lp * (0.7 + 1.5 * clack) * (t * 3.0).min(1.0) * ((2.6 - t) * 2.0).min(1.0)
        }),
        "rain" => b.add(at, 3.0, vol * 0.2, 0.0, |t| {
            lp += (r.n() - lp) * 0.4;
            lp * (t * 6.0).min(1.0) * ((3.0 - t) * 2.0).min(1.0)
        }),
        "paper" => b.add(at, 0.5, vol * 0.4, 0.0, |t| {
            let g = ((t * 37.0).sin() * (t * 61.0).sin()).max(0.0);
            lp += (r.n() - lp) * 0.6;
            lp * g * (t * 20.0).min(1.0) * (1.0 - t / 0.5)
        }),
        "boom" => b.add(at, 1.0, vol * 0.95, 0.0, |t| {
            lp += (r.n() - lp) * 0.08;
            (sweep(38.0 + 90.0 * (-t * 14.0).exp()) + lp * 1.2 * (-t * 9.0).exp()).tanh() * (-t * 4.2).exp()
        }),
        "ding" => b.add(at, 0.9, vol * 0.3, 0.0, |t| ((t * 1568.0 * TAU).sin() + 0.4 * (t * 3951.0 * TAU).sin()) * (-t * 5.5).exp()),
        "coin" => b.add(at, 0.5, vol * 0.28, 0.0, |t| {
            let f = if t < 0.07 { 988.0 } else { 1319.0 };
            ((t * f * TAU).sin() + 0.3 * (t * f * 2.0 * TAU).sin()) * (-t * 7.0).exp()
        }),
        "rise" => b.add(at, 0.9, vol * 0.3, 0.0, |t| sweep(220.0 * 2f32.powf(t * 2.2)) * (t / 0.9) * (1.0 - (t / 0.9).powi(12))),
        "scratch" => b.add(at, 0.42, vol * 0.7, 0.0, |t| {
            let f = (t * 13.0).sin().abs();
            lp += (r.n() - lp) * (0.1 + 0.5 * f);
            (lp * 1.4 + 0.4 * sweep(300.0 + 1500.0 * f)) * f * (1.0 - t / 0.42)
        }),
        "crunch" => b.add(at, 0.25, vol * 0.7, 0.0, |t| {
            if (t * 90.0).fract() < 0.05 { lp = r.n() }
            (lp * 0.5 + r.n() * 0.5) * (-t * 16.0).exp()
        }),
        "splash" => b.add(at, 0.7, vol * 0.6, 0.0, |t| {
            lp += (r.n() - lp) * 0.35;
            lp * (-t * 6.0).exp() * (t * 40.0).min(1.0) + 0.15 * sweep(500.0 + 400.0 * (t * 30.0).sin()) * (-t * 8.0).exp()
        }),
        "boing" => b.add(at, 0.55, vol * 0.45, 0.0, |t| sweep(170.0 + 110.0 * (t * 40.0).sin() * (-t * 4.0).exp() + 130.0 * t) * (-t * 5.0).exp()),
        "alarm" => b.add(at, 0.9, vol * 0.22, 0.0, |t| sweep(if (t * 5.0).fract() < 0.5 { 880.0 } else { 660.0 }).signum() * 0.6 * (1.0 - t / 0.9).min(0.2) * 5.0),
        "heartbeat" => {
            for (o, v) in [(0.0, 1.0), (0.22, 0.75), (0.85, 1.0), (1.07, 0.75)] {
                let mut p = 0.0f32;
                b.add(at + o, 0.25, vol * v, 0.0, |t| {
                    p += (45.0 + 45.0 * (-t * 30.0).exp()) / S;
                    (p * TAU).sin() * (-t * 15.0).exp()
                });
            }
        }
        "sad" => {
            for (i, m) in [62.0, 61.0, 60.0, 59.0].into_iter().enumerate() {
                let l = if i == 3 { 0.9 } else { 0.27 };
                let mut p = 0.0f32;
                b.add(at + i as f64 * 0.29, l, vol * 0.24, 0.0, |t| {
                    p += hz(m) * (1.0 + if i == 3 { 0.018 * (t * 34.0).sin() } else { 0.0 }) / S;
                    ((p * TAU).sin() + 0.5 * (p * 2.0 * TAU).sin() + 0.3 * (p * 3.0 * TAU).sin()) * (t * 40.0).min(1.0) * (1.0 - t / l).max(0.0).sqrt()
                });
            }
        }
        "tada" => {
            for (o, l, ns) in [(0.0, 0.14, [60.0, 64.0, 67.0]), (0.15, 0.95, [65.0, 69.0, 72.0])] {
                for m in ns {
                    b.add(at + o, l, vol * 0.13, 0.0, |t| {
                        let p = t * hz(m) * TAU;
                        (p.sin() + 0.5 * (2.0 * p).sin() + 0.33 * (3.0 * p).sin()) * (t * 60.0).min(1.0) * (1.0 - t / l as f32).max(0.0)
                    });
                }
            }
        }
        _ => {}
    }
}

fn music(b: &mut Bus, mood: &str, dur: f64, seed: u32) {
    // (bpm, progresi akor [akar, minor?], pola petikan, drum)
    let (bpm, prog, drums): (f64, [(f32, bool); 4], bool) = match mood {
        "tense" => (92.0, [(45.0, true), (45.0, true), (41.0, false), (40.0, false)], true),
        "epic" => (104.0, [(45.0, true), (41.0, false), (48.0, false), (43.0, false)], true),
        "sad" => (74.0, [(45.0, true), (41.0, false), (48.0, false), (43.0, false)], false),
        "chill" => (84.0, [(48.0, false), (45.0, true), (41.0, false), (43.0, false)], true),
        _ => (116.0, [(48.0, false), (45.0, true), (50.0, true), (43.0, false)], true),
    };
    let key = (seed % 5) as f32 - 2.0;
    let st = 60.0 / bpm / 2.0; // not seperdelapan
    let mut r = Rng(seed.wrapping_mul(7919) | 1);
    let pats: [[i32; 8]; 4] = [[0, -1, 1, 2, -1, 1, 2, -1], [0, 2, -1, 1, 3, -1, 2, 1], [0, -1, 2, -1, 1, 3, -1, 2], [0, 1, 2, 3, -1, 2, 1, -1]];
    let pat = pats[(seed / 5 % 4) as usize];
    for i in 0..(dur / st) as usize + 1 {
        let at = i as f64 * st;
        let (root, minor) = prog[i / 8 % 4];
        let root = root + key;
        let ch = [0.0, if minor { 3.0 } else { 4.0 }, 7.0, 12.0];
        let k = i % 8;
        if k == 0 || (k == 5 && drums) {
            let f = hz(root - 12.0);
            b.add(at, 0.5, 0.2, 0.0, |t| ((t * f * TAU).sin() + 0.35 * (t * f * 2.0 * TAU).sin()) * (-t * 4.5).exp() * (t * 200.0).min(1.0));
        }
        if matches!(mood, "epic" | "sad" | "tense" | "chill") && k == 0 {
            let l = (st * 8.0) as f32;
            for (j, c) in ch[..3].iter().enumerate() {
                let f = hz(root + 12.0 + c);
                b.add(at, l, 0.028, j as f32 * 0.5 - 0.5, |t| ((t * f * TAU).sin() + (t * f * 1.004 * TAU).sin() + 0.4 * (t * f * 2.0 * TAU).sin()) * (t * 3.0).min(1.0) * ((l - t) * 4.0).min(1.0));
            }
        }
        let deg = pat[(k + i / 32 * 3) % 8];
        if deg >= 0 && !(mood == "tense" && k % 2 == 1) && !(mood == "sad" && k % 2 == 1) {
            let f = hz(root + 24.0 + ch[deg as usize]);
            let dec = if mood == "sad" { 3.0 } else { 9.0 };
            b.add(at + r.n() as f64 * 0.004, 0.6, 0.085, r.n() * 0.4, |t| ((t * f * TAU).sin() + 0.25 * (t * f * 3.93 * TAU).sin() * (-t * 22.0).exp()) * (-t * dec).exp() * (t * 400.0).min(1.0));
        }
        if drums {
            if k == 0 || k == 4 || (mood == "epic" && k == 3) {
                let mut p = 0.0f32;
                b.add(at, 0.22, 0.3, 0.0, |t| {
                    p += (46.0 + 110.0 * (-t * 38.0).exp()) / S;
                    (p * TAU).sin() * (-t * 15.0).exp()
                });
            }
            if (k == 2 || k == 6) && mood != "tense" {
                b.add(at, 0.13, 0.075, 0.0, |t| r.n() * (-t * 34.0).exp());
            }
            if mood != "tense" || k % 4 == 2 {
                let mut l = 0.0;
                b.add(at, 0.05, 0.03, 0.25, |t| {
                    let x = r.n();
                    let h = x - l;
                    l = x;
                    h * (-t * 90.0).exp()
                });
            }
        }
    }
}

/// Campur suara + musik + efek menjadi WAV stereo 16-bit.
pub fn mix(tl: &Timeline, speech: &[Speech], seed: u32) -> Vec<u8> {
    let n = (tl.duration * SR as f64) as usize;
    let (mut mus, mut fx) = (Bus(vec![[0.0; 2]; n]), Bus(vec![[0.0; 2]; n]));
    let mood = tl.json["story"]["music"].as_str().unwrap_or("none");
    if mood != "none" {
        music(&mut mus, mood, tl.duration, seed);
    }
    let beats = tl.json["beats"].as_array().unwrap();
    let f = |v: &Value| v.as_f64().unwrap_or(0.0);
    let mut prev = String::new();
    for (i, b) in beats.iter().enumerate() {
        let (at, sd) = (tl.starts[i].0, seed.wrapping_add(i as u32 * 97));
        let place = format!("{}{}", b["setting"], b["time"]);
        let mut hit = |name: &str, t: f64, v: f32| {
            // Tanpa musik berarti tanpa melodi sama sekali: dua efek bernada diganti bunyi biasa.
            let name = match name {
                "sad" if mood == "none" => "whoosh",
                "tada" if mood == "none" => "pop",
                x => x,
            };
            sfx(&mut fx, name, at + t, v, sd ^ (t * 1000.0) as u32)
        };
        if i > 0 && (place != prev || b["camera"]["move"] == "crash") {
            hit("whoosh", if b["camera"]["move"] == "crash" && place == prev { b["camera"]["t"].as_f64().unwrap_or(tl.starts[i].1 * 0.35) } else { 0.0 }, 0.5);
        }
        prev = place;
        if b["build"] == true {
            for k in 0..9 {
                hit("pop", k as f64 * 0.1, 0.28);
            }
        }
        for a in b["actors"].as_array().unwrap() {
            if a["lose"].is_object() {
                hit("pop", f(&a["lose"]["t"]), 1.0);
                hit("boing", f(&a["lose"]["t"]) + 0.08, 0.55);
            }
            if a["grow"].is_object() {
                hit("rise", f(&a["grow"]["t"]) - 0.1, 0.5);
            }
            if a["bubble"].is_string() {
                hit("pop", f(&a["bubble_t"]), 0.5);
            }
            if a["enter"] == "pop" {
                hit("pop", 0.02, 0.8);
            }
            if a["enter"] == "drop" {
                hit("boom", 0.33, 0.4);
            }
        }
        for p in b["props"].as_array().unwrap() {
            match p["anim"].as_str().unwrap_or("") {
                "drop" => hit("boom", f(&p["t"]).max(0.32), 0.42),
                "grow" | "rise" => hit("pop", f(&p["t"]), 0.6),
                "throw" | "fly" => hit("whoosh", f(&p["t"]) + 0.1, 0.6),
                _ => {}
            }
        }
        for e in b["fx"].as_array().unwrap() {
            let t = f(&e["t"]);
            match e["kind"].as_str().unwrap_or("") {
                "explode" => hit("boom", t, 1.0),
                "shake" => hit("boom", t, 0.55),
                "impact" => {
                    hit("scratch", t - 0.05, 0.5);
                    hit("boom", t, 1.0);
                }
                "aura" => hit("rise", t, 0.7),
                "flash" => hit("ding", t, 0.5),
                "confetti" => hit("tada", t, 0.8),
                "spam" | "fountain" => {
                    let (span, coin) = ((tl.starts[i].1 - t).clamp(0.4, 3.2), matches!(e["prop"].as_str(), Some("coin") | None));
                    let k = (span * 11.0) as usize;
                    for j in 0..k {
                        hit(if coin { "coin" } else { "pop" }, t + 0.3 + span * j as f64 / k as f64, 0.3);
                    }
                }
                _ => {}
            }
        }
        if b["label"].is_string() {
            hit("ding", f(&b["label_t"]), 0.35);
        }
        for s in b["sfx"].as_array().unwrap() {
            hit(s["name"].as_str().unwrap_or(""), f(&s["t"]), 1.0);
        }
    }
    let mut voice = vec![0f32; n];
    for (s, (at, _)) in speech.iter().zip(&tl.starts) {
        let peak = s.pcm.iter().fold(0.05f32, |a, x| a.max(x.abs()));
        let a = (at * SR as f64) as usize;
        for (i, x) in s.pcm.iter().enumerate() {
            if let Some(v) = voice.get_mut(a + i) {
                *v += x / peak * 0.8;
            }
        }
    }
    let mute: Vec<(usize, usize)> = beats.iter().zip(&tl.starts).filter(|(b, _)| b["mute_music"] == true).map(|(_, (a, d))| ((a * SR as f64) as usize, ((a + d) * SR as f64) as usize)).collect();
    let (mut env, mut gain) = (0f32, 1f32);
    let mut pcm = Vec::with_capacity(n * 4 + 44);
    let bytes = (n * 4) as u32;
    pcm.extend(b"RIFF");
    pcm.extend((36 + bytes).to_le_bytes());
    pcm.extend(b"WAVEfmt ");
    pcm.extend(16u32.to_le_bytes());
    pcm.extend(1u16.to_le_bytes());
    pcm.extend(2u16.to_le_bytes());
    pcm.extend(SR.to_le_bytes());
    pcm.extend((SR * 4).to_le_bytes());
    pcm.extend(4u16.to_le_bytes());
    pcm.extend(16u16.to_le_bytes());
    pcm.extend(b"data");
    pcm.extend(bytes.to_le_bytes());
    for i in 0..n {
        // Musik merunduk saat narator bicara.
        let v = voice[i].abs();
        env += (v - env) * if v > env { 0.01 } else { 0.00006 };
        let open = if mute.iter().any(|(a, z)| i >= *a && i < *z) { 0.0 } else { 1.0 };
        gain += (open - gain) * 0.0012;
        let duck = gain * (1.0 - 0.5 * (env * 4.0).min(1.0));
        for c in 0..2 {
            let x = voice[i] + mus.0[i][c] * duck * 1.7 + fx.0[i][c] * 0.62;
            pcm.extend(((x.clamp(-3.0, 3.0) * 0.8).tanh() * 32000.0).to_le_bytes_i16());
        }
    }
    pcm
}
trait ToI16 {
    fn to_le_bytes_i16(self) -> [u8; 2];
}
impl ToI16 for f32 {
    fn to_le_bytes_i16(self) -> [u8; 2] {
        (self as i16).to_le_bytes()
    }
}
