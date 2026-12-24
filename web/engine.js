// Engine three.js deterministik: setiap frame murni fungsi dari waktu t,
// sehingga beberapa tab Chrome bisa merender potongan berbeda dengan hasil identik.
import * as THREE from 'three';
import { RoundedBoxGeometry } from '/v/rounded.js';
import { Post, groundMat, SURFACE, envMap, shade, human, animal, object, clothMat } from '/v/look.js';
import { drawArt as lukis } from '/v/gambar.js';
import { RETRO, drawRetro } from '/v/retro.js';
const retro = n => RETRO.includes(n), drawArt = (c, n, t, d, l) => (retro(n) ? drawRetro : lukis)(c, n, t, d, l);
import { animeHuman, toonify, LIGHT, skyDome, auraMesh, emote } from '/v/anime.js';

const D = Math.PI / 180;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = k => { k = clamp(k); return k * k * (3 - 2 * k); };
const outBack = k => { k = clamp(k) - 1; return 1 + 2.7 * k * k * k + 1.7 * k * k; };
const outCubic = k => 1 - Math.pow(1 - clamp(k), 3);
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

const SKIES = {
  day: { top: '#3fa4f0', bottom: '#d3f1ff', sun: '#fff3da', sunI: 2.9, hemi: 1.9, ground: '#b8d59a', fog: '#cdeeff', dir: [6, 11, 8] },
  sunset: { top: '#5b4a9c', bottom: '#ffb37a', sun: '#ffb067', sunI: 3.1, hemi: 1.45, ground: '#c98a6a', fog: '#f7ae85', dir: [-9, 6, 6] },
  night: { top: '#0b1236', bottom: '#33479a', sun: '#aebfff', sunI: 1.7, hemi: 1.15, ground: '#3a4a80', fog: '#26357a', dir: [5, 10, 7] },
};
const OVERRIDE_SKY = {
  space: { top: '#05060f', bottom: '#1a1d3f', fog: '#0c0e22', hemi: 1.0, sunI: 3.4 },
  underwater: { top: '#1c86c9', bottom: '#06406f', fog: '#0f6aa6', sun: '#c9f4ff' },
  graveyard: { fog: '#2a3560' },
};
const HOUSE = ['#f2a65a', '#7cc6b8', '#f27f7f', '#f6d365', '#9db7f0', '#c9a0dc', '#f5efe0', '#8fce7e'];

export class Engine {
  constructor(props, W, H) {
    this.props = props; this.W = W; this.H = H;
    this.gl = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.gl, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.post = new Post(this.renderer, W, H); this.pm = new THREE.PMREMGenerator(this.renderer); this.envs = {};
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.cam = new THREE.PerspectiveCamera(38, W / H, 0.1, 220);
    this.geoCache = new Map(); this.matCache = new Map();
    this.lit = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4 });
    this.glow = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.35, 1.35, 1.35) });
  }

  load(tl) {
    this.tl = tl; this.story = tl.story; this.anime = this.story.look === 'anime'; this.post.mLit.uniforms.ink.value = this.anime ? 1.7 * this.W / 1080 : 0; this.shots = new Map(); this.geoCache.clear();
    this.cast = Object.fromEntries((this.story.cast || []).map(c => [c.id, c]));
  }

  // ---------- geometri ----------
  part(p, tint) {
    let [shape, color, size, pos = [0, 0, 0], rot = [0, 0, 0], opt] = Array.isArray(p) ? p
      : [p.shape, p.color, p.size, p.pos, p.rot, p.glow ? 'glow' : p.text];
    if (color[0] === '@') color = tint || color.slice(1);
    let g; const s = size;
    switch (shape) {
      case 'box': { const m = Math.min(...s); g = new RoundedBoxGeometry(s[0], s[1], s[2], 3, Math.min(m * 0.3, 0.13)); break; }
      case 'cyl': g = s.length > 2 ? new THREE.CylinderGeometry(s[0], s[1], s[2], 36) : new THREE.CylinderGeometry(s[0], s[0], s[1], 36); break;
      case 'wheel': g = new THREE.CylinderGeometry(s[0], s[0], s[1], 18); g.rotateZ(90 * D); break;
      case 'cone': g = new THREE.ConeGeometry(s[0], s[1], 18); break;
      case 'sph': g = new THREE.SphereGeometry(1, 28, 20); g.scale(s[0], s[1] ?? s[0], s[2] ?? s[0]); break;
      case 'torus': g = new THREE.TorusGeometry(s[0], s[1], 8, 26); break;
      case 'roof': { const sh = new THREE.Shape(); sh.moveTo(-s[0] / 2, 0); sh.lineTo(s[0] / 2, 0); sh.lineTo(0, s[1]); sh.closePath(); g = new THREE.ExtrudeGeometry(sh, { depth: s[2], bevelEnabled: false }); g.translate(0, 0, -s[2] / 2);
        const L = Math.hypot(s[0] / 2, s[1]), a = Math.atan2(s[1], s[0] / 2), list = [paint(g, color)], rows = Math.max(4, Math.round(L / 0.34)), cols = Math.round(s[2] / 0.42);
        for (const q of [-1, 1]) for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const u = (i + 0.5) / rows, tl = new THREE.BoxGeometry(L / rows * 1.18, 0.07, s[2] / cols * 0.94); tl.rotateZ(q * (-a + 0.09)); tl.translate(q * s[0] / 2 * u, s[1] * (1 - u) + 0.045, -s[2] / 2 + (j + 0.5) * s[2] / cols); list.push(paint(tl, shade(color, 0.88 + ((i * 7 + j * 5) % 6) * 0.045))); }
        const rg = new THREE.CylinderGeometry(0.1, 0.1, s[2] * 1.02, 12); rg.rotateX(90 * D); rg.translate(0, s[1] + 0.06, 0); list.push(paint(rg, shade(color, 0.8))); g = merge(list); break; }
      case 'leaf': { // rumpun daun: inti bergelombang + daun kecil di permukaan
        const [rx, ry, rz] = [s[0], s[1] ?? s[0], s[2] ?? s[0]], core = new THREE.SphereGeometry(0.93, 20, 14), list = [], rd = rng(hash(s.join() + pos.join())); core.scale(rx, ry, rz); list.push(paint(core, shade(color, 0.72)));
        const n = Math.round(150 * Math.max(0.5, rx)); for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + 0.5) / n, q = Math.sqrt(1 - y * y), a = i * 2.39996, l = new THREE.IcosahedronGeometry(0.17, 0); l.scale(1.25, 0.6, 1.25); l.rotateX((rd() - 0.5) * 1.6); l.rotateZ((rd() - 0.5) * 1.6); const k = 0.95 + rd() * 0.12; l.translate(Math.cos(a) * q * rx * k, y * ry * k, Math.sin(a) * q * rz * k); list.push(paint(l, shade(color, 0.82 + 0.2 * (y * 0.5 + 0.5) + rd() * 0.16))); }
        g = merge(list); break; }
      case 'spikes': {
        const list = [], n = 46;
        for (let i = 0; i < n; i++) {
          const y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996;
          const v = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
          const c = new THREE.ConeGeometry(s[0] * 0.14, s[0] * 0.38, 6);
          c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v)); c.translate(v.x * s[0] * 1.08, v.y * s[0] * 1.08, v.z * s[0] * 1.08); list.push(c);
        }
        g = merge(list); break;
      }
      default: g = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    }
    if (typeof opt === 'number') g.rotateZ(opt * D); // kemiringan sebelum rotasi
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * D, rot[1] * D, rot[2] * D)), new THREE.Vector3(1, 1, 1)));
    return g.attributes.color ? g : paint(g, color);
  }
  propGeo(kind, tint) {
    const key = kind + '|' + (tint || '');
    if (this.geoCache.has(key)) return this.geoCache.get(key);
    const parts = this.story?.custom_props?.[kind] || this.props[kind] || this.props.crate;
    const lit = [], glow = [], texts = [];
    for (const p of parts) {
      const shape = Array.isArray(p) ? p[0] : p.shape, opt = Array.isArray(p) ? p[5] : (p.glow ? 'glow' : p.text);
      if (shape === 'text') { texts.push(p); continue; }
      (opt === 'glow' ? glow : lit).push(this.part(p, tint));
    }
    const out = { lit: lit.length ? merge(lit) : null, glow: glow.length ? merge(glow) : null, texts };
    const box = new THREE.Box3();
    for (const g of [out.lit, out.glow]) if (g) { g.computeBoundingBox(); box.union(g.boundingBox); }
    out.box = box; this.geoCache.set(key, out); return out;
  }
  prop(kind, tint, text) {
    const g = this.propGeo(kind, tint), grp = new THREE.Group();
    if (g.lit) { const m = new THREE.Mesh(g.lit, this.lit); m.castShadow = m.receiveShadow = true; grp.add(m); }
    if (g.glow) grp.add(new THREE.Mesh(g.glow, this.glow));
    for (const p of g.texts) { const [, color, size, pos] = Array.isArray(p) ? p : [0, p.color, p.size, p.pos]; const m = this.textPlane(Array.isArray(p) ? p[5] : p.text, size[0], size[1], color); m.position.set(...pos); grp.add(m); }
    if (text) {
      const b = g.box, w = (b.max.x - b.min.x) * 0.9, isSign = kind === 'sign';
      const m = this.textPlane(text, isSign ? 1.55 : w, isSign ? 0.78 : w * 0.5, isSign ? '#22252e' : '#ffffff', !isSign);
      m.position.set(0, isSign ? 1.85 : (b.min.y + b.max.y) / 2, isSign ? 0.16 : b.max.z + 0.03); grp.add(m);
    }
    grp.userData.box = g.box; return grp;
  }
  textPlane(text, w, h, color = '#fff', outline = false) {
    const c = document.createElement('canvas'); c.width = 512; c.height = Math.max(32, Math.round(512 * h / w));
    const x = c.getContext('2d'); let fs = c.height * 0.8;
    x.font = `900 ${fs}px Mont`; const mw = x.measureText(text).width; if (mw > 480) fs *= 480 / mw;
    x.font = `900 ${fs}px Mont`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    if (outline) { x.lineWidth = fs * 0.22; x.strokeStyle = '#111'; x.strokeText(text, 256, c.height / 2); }
    x.fillStyle = color; x.fillText(text, 256, c.height / 2);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false }));
  }
  mat(color) {
    if (!this.matCache.has(color)) this.matCache.set(color, new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, clearcoat: 0.1 }));
    return this.matCache.get(color);
  }
  mesh(geo, color) { const m = new THREE.Mesh(geo, this.mat(color)); m.castShadow = m.receiveShadow = true; return m; }
  box(w, h, d, color, r = 0.08) { return this.mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) * 0.45)), color); }

  // ---------- karakter ----------
  actor(c) {
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const kind = c.kind || 'human', R = { root, body, parts: {}, kind }, r = rng(hash(c.id)), pick = a => a[Math.floor(r() * a.length)];
    if (kind === 'human') (this.anime ? animeHuman : human)(R, body, c, pick, k => this.prop(k));
    else if (kind.startsWith('object:')) object(R, body, this.prop(kind.slice(7), c.color, c.text));
    else animal(R, body, c, kind);
    R.parts.head = R.head; R.setFace('neutral', 0, false, 0, 0);
    if (this.story.characters === 'faceless') { // hanya mata & hidung yang hilang; mulut, alis, pipi, dan air mata tetap
      const face = R.setFace, hide = () => { for (const e of face.eyes) for (const k of ['ballG', 'line', 'heart', 'cross', 'lidM']) e[k].visible = false; };
      R.setFace = (...a) => { face(...a); hide(); }; hide();
      if (R.parts.nose && kind !== 'chicken') { R.parts.nose.visible = false; delete R.parts.nose; } // paruh ayam = mulutnya, jadi tetap
    }
    return R;
  }

  pose(R, a, t, dur, ph, words) {
    const { arm_l: AL, arm_r: AR, leg_l: LL, leg_r: LR } = R.parts, H = R.head, B = R.body, q = R.quad;
    for (const p of [AL, AR, LL, LR, H]) if (p) p.rotation.set(0, 0, 0);
    B.rotation.set(0, 0, 0); B.position.set(0, Math.sin((t + ph) * 2.4) * 0.012, 0); B.scale.set(1, 1, 1);
    if (!q) { AL.rotation.z = -0.09; AR.rotation.z = 0.09; }
    H.rotation.z = Math.sin((t + ph) * 1.3) * 0.03;
    const J = R.joint, bend = (l, q = l) => { if (J.arm_l) { J.arm_l.rotation.x = -l; J.arm_r.rotation.x = -q; } }, knee = (l, q = l) => { if (J.leg_l) { J.leg_l.rotation.x = l; J.leg_r.rotation.x = q; } };
    bend(0.28); knee(0.03);
    if (R.tail) R.tail.rotation.y = Math.sin((t + ph) * 7) * 0.5;
    const T = t + ph, w = (f, amp = 1) => Math.sin(T * f) * amp, up = k => { if (!q) { AL.rotation.x = -k; AR.rotation.x = -k; } };
    switch (a.action || 'idle') {
      case 'talk': bend(0.95 + w(4.3, 0.35), 1.25 + w(6, 0.45)); if (!q) { AR.rotation.x = -0.35 + w(6, 0.2); AL.rotation.x = -0.15 + w(4.3, 0.15); AR.rotation.z = 0.3; } H.rotation.x = w(7, 0.05); H.rotation.z = w(3.2, 0.08); break;
      case 'walk': case 'run': case 'sneak': case 'push': {
        const run = a.action === 'run', f = run ? 15 : a.action === 'sneak' ? 5 : 9, k = run ? 1.05 : 0.65;
        LL.rotation.x = w(f, k); LR.rotation.x = -w(f, k); AL.rotation.x = -w(f, k); AR.rotation.x = w(f, k);
        B.position.y = Math.abs(Math.cos(T * f)) * (run ? 0.12 : 0.05); B.rotation.x = run ? 0.18 : a.action === 'sneak' ? 0.3 : 0.03;
        { const kn = p => 0.12 + Math.max(0, Math.sin(T * f + p)) * (run ? 1.5 : 0.85); knee(kn(-1.5), kn(1.64)); bend(run ? 1.5 : 0.45); }
        if (a.action === 'push') { bend(0.1); up(1.5); B.rotation.x = 0.28; }
        if (a.action === 'sneak') up(1.0 + w(5, 0.2)); break;
      }
      case 'jump': { const k = Math.abs(Math.sin(T * 5)); B.position.y = k * 0.6; B.scale.y = 0.9 + k * 0.14; up(2.6 * k); LL.rotation.x = -k * 0.5; LR.rotation.x = k * 0.4; knee(0.9 * k, 0.5 * k); break; }
      case 'dance': B.rotation.y = w(4.2, 0.45); B.position.y = Math.abs(w(8.4)) * 0.12; B.rotation.z = w(4.2, 0.12); if (!q) { AL.rotation.z = -1.5 + w(8.4, 0.9); AR.rotation.z = 1.5 + w(8.4, 0.9); } LL.rotation.x = w(8.4, 0.4); LR.rotation.x = -w(8.4, 0.4); H.rotation.z = w(8.4, 0.16); bend(1.1 + w(8.4, 0.5), 1.1 - w(8.4, 0.5)); knee(0.35 + w(8.4, 0.3), 0.35 - w(8.4, 0.3)); break;
      case 'wave': if (!q) AR.rotation.z = 2.6 + w(12, 0.35); H.rotation.z = 0.1; break;
      case 'cry': H.rotation.x = 0.28 + w(16, 0.03); up(1.75); bend(1.75); if (!q) { AL.rotation.z = 0.3; AR.rotation.z = -0.3; } B.position.y = w(16, 0.012); break;
      case 'panic': B.rotation.y = w(5, 0.5); if (!q) { AL.rotation.z = -2.6 + w(19, 0.45); AR.rotation.z = 2.6 + w(21, 0.45); } LL.rotation.x = w(17, 0.6); LR.rotation.x = -w(17, 0.6); B.position.y = Math.abs(w(17)) * 0.08; H.rotation.y = w(9, 0.4); break;
      case 'sit': LL.rotation.x = LR.rotation.x = -1.5; knee(1.35); B.position.y = q ? 0 : -(R.sit || 0.12); up(0.4); bend(0.8); break;
      case 'sleep': B.rotation.x = -90 * D; B.position.y = 0.75 + w(2, 0.015); B.position.z = 0.8; break;
      case 'point': if (!q) { AR.rotation.x = -1.5; AR.rotation.z = -0.1 + w(8, 0.05); } bend(0.3, 0.02); B.rotation.x = 0.06; break;
      case 'lift': { const k = 0.5 + 0.5 * w(5); up(0.5 + k * 2.4); B.position.y -= (1 - k) * 0.05; break; }
      case 'fall': { const k = clamp(t / 0.45); B.rotation.x = -90 * D * k * k; B.position.y = 0.2 * k + Math.max(0, Math.sin(clamp((t - 0.45) / 0.2) * Math.PI)) * 0.12; if (!q) { AL.rotation.z = -1.8 * k; AR.rotation.z = 1.8 * k; } break; }
      case 'celebrate': up(2.8 + w(14, 0.25)); B.position.y = Math.abs(w(9)) * 0.32; LL.rotation.x = w(9, 0.25); if (!q) { AL.rotation.z = -0.35; AR.rotation.z = 0.35; } break;
      case 'think': if (!q) { AR.rotation.x = -0.95; AR.rotation.z = -0.35; AL.rotation.x = -0.45; AL.rotation.z = 0.3; bend(1.5, 2.0); } H.rotation.z = 0.14 + w(2, 0.04); break;
      case 'shock': { const k = outBack(t / 0.2); B.scale.y = 1 + 0.1 * (1 - clamp(t / 0.3)); if (!q) { AL.rotation.z = -1.3 * k; AR.rotation.z = 1.3 * k; } H.position.y = (H.userData.y ??= H.position.y) + 0.05 * k; B.position.x = w(45, 0.012); break; }
      case 'power': { const k = outBack(t / 0.25), j = Math.sin(t * 60) * 0.008; B.position.y = -0.05 * k; B.position.x = j; B.rotation.x = -0.05 * k; H.rotation.x = -0.08 * k; if (!q) { AL.rotation.z = -0.62 * k; AR.rotation.z = 0.62 * k; AL.rotation.x = AR.rotation.x = 0.3 * k; bend(1.25 * k); LL.rotation.z = -0.26 * k; LR.rotation.z = 0.26 * k; knee(0.12); } break; }
      case 'type': bend(0.85); up(0.6); if (!q) { AL.rotation.x += w(26, 0.13); AR.rotation.x += w(23, 0.13); } H.rotation.x = 0.13; break;
      case 'spin': B.rotation.y = T * 9; if (!q) { AL.rotation.z = -1.5; AR.rotation.z = 1.5; } break;
      case 'fly': B.rotation.x = 1.15; B.position.y = 0.9 + w(3, 0.1); up(2.9); LL.rotation.x = w(10, 0.2); LR.rotation.x = -w(10, 0.2); break;
    }
    if (a.hold && !q && !['walk', 'run', 'lift', 'celebrate', 'panic'].includes(a.action)) { AR.rotation.x = -0.6; AR.rotation.z = 0.12; bend(0.4, 0.75); }
    let open = 0;
    if (a.action === 'talk' || a.speak) { const now = words.find(x => t >= x.t && t < x.t + x.d); if (now) open = 1 + (Math.floor(t * 14 + ph * 5) % 2); }
    const bl = ((t + ph * 3.1) % 2.7) < 0.12;
    let ex = a.face || { cry: 'cry', panic: 'scared', shock: 'shock', celebrate: 'happy', dance: 'happy', sleep: 'sleepy', fall: 'dead', run: 'scared', wave: 'happy' }[a.action] || 'neutral';
    if (a.face_then && t >= (a.face_t ?? dur * 0.5)) ex = a.face_then;
    R.ex = ex; R.setFace(ex, open, bl, t, ph);
  }

  // ---------- latar ----------
  setting(name, seed, time) {
    const g = new THREE.Group(), r = rng(hash(name) ^ seed); let n = 0, lawn = null;
    const add = (kind, x, z, o = {}) => { const p = this.prop(kind, o.color, o.text); p.position.set(x, o.y || 0, z); p.rotation.y = (o.ry || 0) * D; p.scale.setScalar(o.s || 1); p.userData.order = n++; p.userData.s = o.s || 1; g.add(p); return p; };
    const slab = (w, d, color, x = 0, z = 0, y = 0, h = 0.2) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), groundMat(color, w, d, rng(7))); m.position.set(x, y - h / 2, z); if (SURFACE[color] === 'grass' && w > 50) lawn = color; m.receiveShadow = true; g.add(m); return m; };
    const wall = (w, h, color, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2), this.mat(color)); m.position.set(x, y, z); m.rotation.y = ry * D; m.receiveShadow = true; g.add(m); };
    const pick = a => a[Math.floor(r() * a.length)];
    const clouds = () => { if (this.anime) return; for (let i = 0; i < 7; i++) add('cloud', -26 + r() * 52, -30 - r() * 25, { y: 13 + r() * 12, s: 2 + r() * 2.2 }); };
    const room = (wc, fc) => { slab(9, 13.2, fc, 0, 2.5); wall(9, 9, wc, 0, 4.5, -4); { const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), this.mat(wc)); m.position.set(0, 4.5, 9); m.rotation.y = Math.PI; g.add(m); } wall(13.2, 9, new THREE.Color(wc).multiplyScalar(0.9).getStyle(), -4.4, 4.5, 2.5, 90); wall(13.2, 9, new THREE.Color(wc).multiplyScalar(0.9).getStyle(), 4.4, 4.5, 2.5, 90); wall(9, 0.24, '#ffffff', 0, 0.12, -3.86); };
    const pic = (x, y, w, h, c) => { const m = this.box(w, h, 0.08, '#ffffff', 0.02); m.position.set(x, y, -3.86); g.add(m); const i = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.86, h * 0.84), new THREE.MeshBasicMaterial({ color: c })); i.position.set(x, y, -3.81); g.add(i); };
    const windowC = { day: '#a9e2ff', sunset: '#ffbe86', night: '#223372' }[time];
    switch (name) {
      case 'rooftop': slab(13, 17, '#cfd3da', 0, -1.5); for (let i = -3; i <= 3; i++) for (const y of [0.55, 1.1, 1.65]) { const m = this.box(2, 0.05, 0.05, '#8fa3b8', 0.01); m.position.set(i * 2, y, -7); g.add(m); } for (let i = -13; i <= 13; i++) { const m = this.box(0.05, 1.7, 0.05, '#8fa3b8', 0.01); m.position.set(i * 0.5, 0.85, -7); g.add(m); } { const m = this.box(3.4, 3, 2.6, '#e8e2d4', 0.05); m.position.set(-4.6, 1.5, -4.6); g.add(m); } add('door', -4.6, -3.2, { s: 0.95 }); add('bench', 3.6, -5, { ry: -20 }); for (let i = 0; i < 9; i++) add('tower', -26 + i * 6.5, -30 - r() * 10, { y: -14.5, color: pick(HOUSE), s: 1.5 }); clouds(); break;
      case 'street': case 'kampung': {
        const kp = name === 'kampung', half = kp ? 2.3 : 3;
        slab(140, 140, kp ? '#93bd63' : '#86c667', 0, -40); slab(half * 2, 120, kp ? '#b99a72' : '#5d6473', 0, -40, 0.02);
        if (!kp) { for (const s of [-1, 1]) slab(1.5, 120, '#cfd3da', s * 3.75, -40, 0.12); for (let z = 8; z > -80; z -= 3.6) slab(0.16, 1.5, '#ffffff', 0, z, 0.035, 0.02); }
        for (let i = 0; i < 9; i++) for (const s of [-1, 1]) {
          const z = 3 - i * 6.2, x = s * (kp ? 5.9 : 7.4);
          if (kp && (i * 2 + (s > 0)) % 5 === 1) add('warung', s * 4.7, z, { ry: -s * 90, color: pick(['#2fa36b', '#2b6fe0', '#e2713b']) });
          else if (!kp && i > 5 && r() < 0.5) add('tower', x + s, z, { ry: -s * 90, color: pick(['#7fa7d8', '#c9b6a0', '#8fb8b0']) });
          else add('house', x, z, { ry: -s * 90, color: pick(HOUSE), s: kp ? 0.86 : 1 });
          add(kp ? pick(['palm', 'tree']) : 'tree', s * (kp ? 3.6 : 4.9), z - 3.1, { s: 0.85 + r() * 0.4, color: kp ? undefined : pick(['#4fae4a', '#6abf4b', '#3f9e5a']) });
          if (i % 2 && !kp) add('lamp', s * 3.25, z - 1, { ry: s > 0 ? 180 : 0 });
          if (kp && i % 2) add('fence', s * 3.1, z, { ry: 90, color: pick(['#ffffff', '#e3c08a']) });
        }
        if (!kp) add('car', 2.05, -13, { color: pick(['#e2413b', '#2b6fe0', '#f3b51f']) }); else add('motorbike', 1.7, -7, { ry: 20 });
        clouds(); break;
      }
      case 'plaza':
        slab(140, 140, '#d9cfbd', 0, -40);
        for (let i = 0; i < 7; i++) add(i % 2 ? 'tower' : 'house', -18 + i * 6, -17 - r() * 3, { color: pick(HOUSE), s: 1.15 });
        for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) add('tree', s * 6, -1 - i * 5); add('bench', s * 4, -4, { ry: -s * 60 }); add('lamp', s * 4.6, -7.5); } clouds(); break;
      case 'park': slab(140, 140, '#7cc45c', 0, -40); slab(2.4, 60, '#e4d2a4', 0, -20, 0.02); for (let i = 0; i < 24; i++) { const s = i % 2 ? 1 : -1; add(r() < 0.75 ? 'tree' : 'bush', s * (3.4 + r() * 11), 2 - i * 1.5, { s: 0.9 + r() * 0.6, color: pick(['#4fae4a', '#6abf4b', '#3f9e5a', '#f09db5']) }); } add('bench', -2.6, -3, { ry: 50 }); clouds(); break;
      case 'room': room('#f4c98b', '#b77a45'); pic(-1.9, 2.8, 1.7, 1.5, windowC); add('sofa', 1.4, -3, {}); add('lamp', 3.7, -3.3, { s: 0.7, ry: 180 }); add('tv', -2.6, -3.3, { s: 0.8 }); slab(4, 3, '#e8736b', 0, -0.4, 0.05, 0.05); pic(1.5, 2.9, 1.2, 0.9, '#7cc6b8'); break;
      case 'bedroom': room('#a9c4f2', '#c79a6b'); pic(1.9, 2.8, 1.6, 1.5, windowC); add('bed', -2.3, -2.4, {}); add('book', 2.8, -3, { y: 0 }); add('crate', 3, -3.3, { color: '#e0b27a' }); slab(3.4, 2.6, '#f6d365', 0.6, 0, 0.05, 0.05); break;
      case 'kitchen': room('#bfe3cf', '#e9e2d2'); add('fridge', -3.2, -3.3); for (let i = 0; i < 4; i++) { const m = this.box(1.25, 1, 0.8, '#e07a4b', 0.04); m.position.set(-1.6 + i * 1.3, 0.5, -3.4); m.castShadow = true; g.add(m); } slab(5.4, 0.95, '#f8f8f4', 0.35, -3.35, 1.12, 0.1); add('coffee', -0.8, -3.3, { y: 1.12, s: 0.6 }); add('bottle', 1.6, -3.3, { y: 1.12, s: 0.7 }); pic(0.6, 2.8, 1.9, 1.3, windowC); break;
      case 'office': room('#dfe6ee', '#7c8796'); for (const x of [-2.6, 2.6]) { add('table', x, -2.8, { color: '#c9a77c' }); add('laptop', x, -2.8, { y: 0.92, s: 0.8 }); } pic(0, 2.8, 2.6, 1.6, windowC); add('clock', 3, -3.8, { y: 2.6, s: 0.8 }); add('bush', -3.8, -0.6, {}); break;
      case 'school': room('#f3e7c4', '#c08a55'); { const m = this.box(4.4, 1.9, 0.1, '#2c6b4f', 0.03); m.position.set(0, 2.5, -3.84); g.add(m); } for (const x of [-2.6, 2.6]) for (const z of [-2.2, -0.2]) { add('table', x, z, { s: 0.72 }); add('chair', x, z - 0.8, { s: 0.85 }); } add('clock', 3.4, -3.8, { y: 3, s: 0.7 }); break;
      case 'gym': room('#48526b', '#30343f'); for (let i = 0; i < 5; i++) add('dumbbell', -3 + i * 1.5, -3.2, { s: 1.4, color: pick(['#e2413b', '#2b6fe0', '#f3b51f']) }); add('bench', -2.8, -1.8, { ry: 30, color: '#23262e' }); pic(0, 2.8, 4.4, 1.5, '#8fb3e6'); break;
      case 'beach': slab(140, 60, '#f3d99a', 0, 10); slab(200, 90, '#2fb4d8', 0, -64, -0.05); slab(200, 1.6, '#e9fbff', 0, -19.6, 0.0); for (let i = 0; i < 8; i++) add('palm', (i % 2 ? 1 : -1) * (3.8 + r() * 5), -1 - i * 1.9, { s: 1 + r() * 0.5 }); add('umbrella', -2.9, -3.5, { s: 1.5 }); add('ball', 2.6, -2.5); clouds(); break;
      case 'desert': slab(160, 160, '#e9b872', 0, -40); for (let i = 0; i < 14; i++) add('rock', (i % 2 ? 1 : -1) * (3.5 + r() * 12), 2 - i * 2.4, { s: 0.8 + r() * 2.4, color: pick(['#c98a55', '#b5764a']) }); add('skull', -2.8, -1.5, { ry: 30 }); clouds(); break;
      case 'farm': slab(140, 140, '#8fca58', 0, -40); add('house', -7.5, -13, { color: '#c23b32', s: 1.7, ry: 30 }); for (let i = 0; i < 9; i++) add('fence', -8 + i * 2, -7); for (let i = 0; i < 5; i++) add('tree', 4 + r() * 8, -9 - i * 3); for (let i = 0; i < 5; i++) slab(0.8, 8, '#8a5a33', 3.4 + i * 1.5, -2, 0.05, 0.06); clouds(); break;
      case 'underwater': slab(140, 140, '#d9c48c', 0, -40); for (let i = 0; i < 18; i++) add(r() < 0.5 ? 'rock' : 'bush', (i % 2 ? 1 : -1) * (2.8 + r() * 9), 2 - i * 1.6, { s: 0.7 + r() * 1.5, color: pick(['#ff7f8f', '#f3b51f', '#9d6fe0', '#3fc9a0']) }); break;
      case 'space': slab(160, 160, '#a8abb8', 0, -40); for (let i = 0; i < 16; i++) add('rock', (i % 2 ? 1 : -1) * (3 + r() * 14), 2 - i * 2.2, { s: 0.5 + r() * 1.8, color: '#8b8f9e' }); add('earth', -9, -38, { y: 13, s: 5 }); add('planet', 14, -55, { y: 22, s: 3 }); for (let i = 0; i < 150; i++) { const a = r() * 6.28, s = add('sun', Math.cos(a) * 90, -30 - r() * 75, { y: 2 + r() * 75, s: 0.1 + r() * 0.13, color: '#ffffff' }); s.castShadow = false; } break;
      case 'graveyard': slab(140, 140, '#4d6b4a', 0, -40); for (let i = 0; i < 16; i++) add('gravestone', (i % 2 ? 1 : -1) * (1.9 + (i % 3) * 1.9), 1 - Math.floor(i / 2) * 2.3, { ry: r() * 20 - 10 }); for (let i = 0; i < 6; i++) add('tree', (i % 2 ? 1 : -1) * 8, -3 - i * 3, { color: '#4a4560' }); add('moon', 9, -42, { y: 17, s: 3 }); break;
      default: { const c = this.story.stage_color || '#5b6ff0'; slab(200, 200, c, 0, -40); }
    }
    if (lawn) this.lawn(g, lawn, { street: 4.6, kampung: 2.5, park: 1.4, farm: 0, graveyard: 0 }[name] ?? 0, r);
    return g;
  }
  // Rumput, bunga, dan bukit di kejauhan.
  lawn(g, color, half, r) {
    const blades = []; for (let i = 0; i < 6; i++) { const b = new THREE.ConeGeometry(0.022, 0.2 + (i % 3) * 0.05, 4); b.translate(0, 0.1, 0); b.rotateX((r() - 0.5) * 0.9); b.rotateZ((r() - 0.5) * 0.9); b.translate((r() - 0.5) * 0.16, 0, (r() - 0.5) * 0.16); blades.push(paint(b, '#ffffff')); }
    const n = this.anime ? 420 : 2600, m = new THREE.InstancedMesh(merge(blades), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), n), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    const spot = () => { const s = half ? (r() < 0.5 ? -1 : 1) : 1, x = half ? s * (half + r() * r() * 11) : (r() - 0.5) * 20; return new THREE.Vector3(x, 0, 5 - r() * 26); };
    for (let i = 0; i < n; i++) { const k = 0.7 + r() * 0.9; M.compose(spot(), Q.setFromAxisAngle(Y, r() * 6.3), new THREE.Vector3(k, k, k)); m.setMatrixAt(i, M); m.setColorAt(i, new THREE.Color(shade(color, 0.8 + r() * 0.4))); } m.receiveShadow = true; m.frustumCulled = false; g.add(m);
    const pt = []; for (let i = 0; i < 5; i++) { const p = new THREE.SphereGeometry(0.035, 8, 6); p.scale(1, 0.5, 1); p.translate(Math.cos(i * 1.257) * 0.045, 0.2, Math.sin(i * 1.257) * 0.045); pt.push(paint(p, '#ffffff')); } const st = new THREE.CylinderGeometry(0.008, 0.008, 0.2, 5); st.translate(0, 0.1, 0); pt.push(paint(st, '#4c8f3a')); const ce = new THREE.SphereGeometry(0.028, 8, 6); ce.translate(0, 0.215, 0); pt.push(paint(ce, '#ffc93c'));
    const f = new THREE.InstancedMesh(merge(pt), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), 130), fc = ['#ffffff', '#ff8fb0', '#ffd84d', '#c9a2ff', '#ff7a5c']; for (let i = 0; i < 130; i++) { const k = 0.9 + r() * 0.8; M.compose(spot(), Q.setFromAxisAngle(Y, r() * 6), new THREE.Vector3(k, k, k)); f.setMatrixAt(i, M); f.setColorAt(i, new THREE.Color(fc[i % 5])); } f.frustumCulled = false; g.add(f);
    for (let i = 0; i < 9; i++) { const h = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.mat(shade(color, 0.85 + (i % 3) * 0.08))); h.position.set(-60 + i * 15 + r() * 6, -3, -68 - (i % 3) * 7); h.scale.set(16 + r() * 8, 9 + r() * 9, 9); g.add(h); }
  }
  sky(name, time) {
    const s = { ...SKIES[time] || SKIES.day, ...(OVERRIDE_SKY[name] || {}) };
    if (name === 'stage') { const c = new THREE.Color(this.story.stage_color || '#5b6ff0'); s.top = '#' + c.clone().offsetHSL(0, 0, 0.02).getHexString(); s.bottom = '#' + c.clone().offsetHSL(0, 0, 0.16).getHexString(); s.fog = s.bottom; }
    return s;
  }

  // ---------- satu shot ----------
  build(i) {
    if (this.shots.has(i)) return this.shots.get(i);
    const b = this.tl.beats[i], scene = new THREE.Scene(), seed = (this.story.seed || 1) >>> 0;
    const name = b.setting || 'street', time = b.time || 'day', s = this.sky(name, time);
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, s.top); gr.addColorStop(0.62, s.bottom); gr.addColorStop(1, s.bottom); x.fillStyle = gr; x.fillRect(0, 0, 4, 256);
    const bg = new THREE.CanvasTexture(c); bg.colorSpace = THREE.SRGBColorSpace; scene.background = bg; scene.environment = (this.envs[s.top + s.bottom] ??= envMap(this.pm, s)); scene.environmentIntensity = { day: 0.62, sunset: 0.6, night: 0.75 }[time] ?? 0.6;
    scene.fog = new THREE.Fog(s.fog, name === 'underwater' ? 6 : 28, name === 'underwater' ? 38 : name === 'space' ? 400 : 95);
    scene.add(new THREE.HemisphereLight('#ffffff', s.ground, s.hemi * 0.42));
    const sun = new THREE.DirectionalLight(s.sun, s.sunI); sun.position.set(...s.dir); sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096); sun.shadow.radius = 3.2; const sc = sun.shadow.camera, sr = ['aerial', 'top', 'wide'].includes(b.camera?.shot) ? 13 : 9; sc.left = -sr; sc.right = sr; sc.top = sr; sc.bottom = -sr; sc.far = 50; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.target.position.set(0, 0, -2); scene.add(sun, sun.target);
    if (this.anime) { // satu matahari + bayangan ungu: dua nada tegas, tanpa pantulan
      const A = LIGHT[time] || LIGHT.day; for (const o of [...scene.children]) if (o.isHemisphereLight) scene.remove(o);
      scene.environment = null; sun.color.set(A.sun); sun.intensity = A.sunI; sun.position.set(...A.dir); sun.shadow.radius = 1; scene.add(new THREE.AmbientLight(A.amb, A.ambI));
      if (!OVERRIDE_SKY[name] && name !== 'stage') { scene.fog.color.set(A.fog); scene.add(skyDome(A, rng(hash(name) ^ seed), time, true)); }
    }
    const fill = new THREE.DirectionalLight('#dfe9ff', 0.45), rim = new THREE.DirectionalLight(time === 'sunset' ? '#ffb27a' : '#ffffff', time === 'night' ? 1.6 : 1.3); fill.position.set(-4, 4, 10); rim.position.set(-5, 7, -9); if (!this.anime) scene.add(fill, rim);
    const world = this.setting(name, seed, time); scene.add(world);
    const S = { b, scene, world, actors: [], props: [], fx: [], bubbles: [] };
    for (const [k, a] of (b.actors || []).entries()) {
      const R = this.actor(this.cast[a.id] || { id: a.id }); R.a = a; R.ph = (hash(a.id) % 100) / 17 + k * 0.7;
      for (const m of a.missing || []) if (R.parts[m]) R.parts[m].visible = false;
      if (a.hold) { const p = this.prop(a.hold, a.hold_color); const z = p.userData.box.getSize(new THREE.Vector3()); p.scale.setScalar(Math.min(1, 0.62 / Math.max(z.x, z.y, z.z))); p.rotation.x = 80 * D; R.hand.add(p); }
      if (a.lose && R.parts[a.lose.part]) { // klon bagian yang copot, terbang lepas
        scene.add(R.root); this.place(R, a, a.lose.t, b.dur); this.pose(R, a, a.lose.t, b.dur, R.ph, b.words); R.root.updateMatrixWorld(true);
        const o = R.parts[a.lose.part], d = o.clone(true); o.matrixWorld.decompose(d.position, d.quaternion, d.scale); d.visible = false; scene.add(d); R.lost = { d, p0: d.position.clone(), q0: d.quaternion.clone(), side: a.lose.part.endsWith('_l') ? -1 : 1 };
      }
      scene.add(R.root); S.actors.push(R);
    }
    for (const p of b.props || []) { const o = this.prop(p.kind, p.color, p.text); scene.add(o); S.props.push({ p, o }); }
    for (const [k, f] of (b.fx || []).entries()) S.fx.push(this.fxInit(f, scene, seed + k * 77 + i * 13, b));
    if (this.anime) toonify(scene);
    // Pemanasan: dua shot terakhir saja yang disimpan agar memori tetap kecil.
    this.shots.set(i, S);
    for (const k of this.shots.keys()) if (this.shots.size > 3 && k !== i) { this.drop(this.shots.get(k)); this.shots.delete(k); }
    return S;
  }
  drop(S) {
    const keep = new Set([this.lit, this.glow, ...this.matCache.values(), ...[]]), kg = new Set(); for (const g of this.geoCache.values()) { kg.add(g.lit); kg.add(g.glow); }
    S.scene.traverse(o => { if (o.geometry && !kg.has(o.geometry)) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.material && !keep.has(o.material)) { o.material.map?.dispose(); o.material.dispose(); } if (o.isLight) o.shadow?.map?.dispose(); });
    S.scene.background?.dispose?.();
  }
  xz(at) { if (Array.isArray(at)) return [at[0] || 0, at[1] || 0]; return { left: [-0.95, 0], right: [0.95, 0], back: [0, -2.6], front: [0, 1.2], far: [0, -8] }[at] || [0, 0]; }
  place(R, a, t, dur) {
    const [x, z] = this.xz(a.at); let px = x, pz = z, ry = (a.facing ?? 0) * D, k = 0;
    if (a.to) { const [tx, tz] = this.xz(a.to); k = clamp(t / dur); px = lerp(x, tx, k); pz = lerp(z, tz, k); if (a.facing == null) ry = Math.atan2(tx - x, tz - z); }
    let s = a.scale ?? 1; if (a.grow) s = lerp(s, a.grow.to, a.grow.to > s ? outBack((t - a.grow.t) / 0.45) : outCubic((t - a.grow.t) / 0.45));
    if (a.enter === 'pop') s *= Math.max(0.001, outBack(t / 0.3));
    R.root.position.set(px, (a.y || 0) + (a.enter === 'drop' ? 7 * (1 - clamp(t / 0.35) ** 2) : 0), pz); R.root.rotation.y = ry; R.root.scale.setScalar(Math.max(0.001, s)); R.s = s;
  }
  fxInit(f, scene, seed, b) {
    const r = rng(seed), F = { f, items: [] }, at = f.at || [0, 0, 0]; const n = Math.min(260, f.count || { spam: 90, fountain: 60, confetti: 170, explode: 60, rain: 220, snow: 200, smoke: 22, sparkle: 40, petals: 90 }[f.kind] || 0);
    const inst = (geo, mat, cnt) => { const m = new THREE.InstancedMesh(geo, mat, cnt); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m; };
    F.at = at; F.t0 = f.t ?? 0; F.n = n;
    if (f.kind === 'aura') { F.aura = auraMesh(f.color); F.aura.position.set(at[0] || 0, at[1] || 0, at[2] || 0); scene.add(F.aura); return F; }
    if (f.kind === 'spam' || f.kind === 'fountain') {
      const g = this.propGeo(f.prop || 'coin', f.color); F.meshes = [g.lit && inst(g.lit, this.lit, n), g.glow && inst(g.glow, this.glow, n)].filter(Boolean); if (g.lit) { F.meshes[0].castShadow = F.meshes[0].receiveShadow = true; }
      const sz = g.box.getSize(new THREE.Vector3()), k = clamp(0.95 / Math.max(sz.x, sz.y, sz.z), 0.12, 1.3) * (f.scale || 1), cell = 0.7 * Math.max(sz.x, sz.z) * k, spread = f.spread || 3, span = Math.max(0.5, Math.min((b.dur - F.t0) * 0.75, 2.6)), h = Math.max(sz.y, 0.12) * k;
      const grid = new Map();
      for (let i = 0; i < n; i++) {
        const a = r() * 6.283, d = Math.sqrt(r()) * spread, x = at[0] + Math.cos(a) * d, z = (at[2] ?? 0) + Math.sin(a) * d * 0.8, key = Math.round(x / cell) + ',' + Math.round(z / cell), st = grid.get(key) || 0; grid.set(key, st + 1);
        F.items.push({ x, z, y: st * h * 0.62, t: f.kind === 'spam' ? span * Math.pow(i / n, 0.75) : i / n * span, rx: r() * 6, ry: r() * 6, rz: r() * 6, vx: (r() - 0.5) * 4, vz: (r() - 0.35) * 3.5, vy: 6 + r() * 4, k: k * (0.85 + r() * 0.35), flat: (r() - 0.5) * 0.7 });
      }
    } else if (['confetti', 'explode', 'rain', 'snow', 'smoke', 'sparkle', 'petals'].includes(f.kind)) {
      const geo = { confetti: new THREE.BoxGeometry(0.11, 0.015, 0.07), explode: this.anime ? new THREE.SphereGeometry(0.26, 12, 9) : new THREE.BoxGeometry(0.2, 0.2, 0.2), rain: new THREE.BoxGeometry(0.018, 0.55, 0.018), snow: new THREE.SphereGeometry(0.045, 6, 5), smoke: new THREE.SphereGeometry(0.5, 14, 10), sparkle: new THREE.OctahedronGeometry(0.05), petals: new THREE.SphereGeometry(0.06, 8, 6).scale(1, 0.14, 0.62) }[f.kind];
      const mat = new THREE.MeshBasicMaterial({ transparent: f.kind === 'smoke' || f.kind === 'rain', opacity: f.kind === 'smoke' ? 0.6 : f.kind === 'rain' ? 0.55 : 1 });
      const m = inst(geo, mat, n); F.meshes = [m]; const pal = { confetti: ['#ff4d5e', '#ffd23f', '#3fd36a', '#58c4ff', '#c77dff'], explode: ['#ff5a1f', '#ffb02e', '#ffe066', '#4a4a52'], rain: ['#bfe4ff'], snow: ['#ffffff'], smoke: ['#d9dce3', '#b9bdc8'], sparkle: ['#fff3a8', '#ffffff'], petals: ['#ffb7cf', '#ff9dbd', '#ffd9e6'] }[f.kind];
      for (let i = 0; i < n; i++) { m.setColorAt(i, new THREE.Color(f.color || pal[i % pal.length])); F.items.push({ a: r() * 6.283, b: r(), c: r(), d: r(), e: r(), r: r() * 6 }); }
    }
    return F;
  }
  fxStep(F, t, S) {
    const { f, at } = F, T = t - F.t0; const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), K = new THREE.Vector3();
    if (F.aura) { const u = F.aura.material.uniforms, q = Math.floor(t * 12) / 12; u.t.value = q; u.k.value = T < 0 ? 0 : outBack(T / 0.3); F.aura.visible = T >= 0; const R = S.actors.find(a => a.a.id === f.on); if (R) { F.aura.position.copy(R.root.position); F.aura.scale.setScalar(1); } return; }
    if (!F.meshes) return;
    for (const [i, o] of F.items.entries()) {
      let k = 0;
      if (T >= 0) switch (f.kind) {
        case 'spam': { const u = T - o.t; if (u < 0) break; const H = 6.5, fall = Math.sqrt(2 * (H - Math.min(o.y, 5)) / 16), v = u - fall; k = o.k; if (v < 0) { P.set(o.x, H - 8 * u * u, o.z); E.set(o.rx + u * 5, o.ry + u * 3, o.rz); } else { P.set(o.x, o.y + (v < 0.28 ? Math.sin(v / 0.28 * Math.PI) * 0.16 : 0), o.z); E.set(o.flat, o.ry, o.flat); } break; }
        case 'fountain': { const u = T - o.t; if (u < 0) break; const y = (at[1] || 0) + o.vy * u - 6 * u * u; k = o.k; P.set((at[0] || 0) + o.vx * u, Math.max(0.05, y), (at[2] || 0) + o.vz * u); E.set(o.rx + u * 7, o.ry + u * 5, 0); if (y < 0) k = Math.max(0, o.k * (1 - (u - 1) * 0.6)); break; }
        case 'confetti': { const u = T + o.d * -0.25; if (u < 0) break; k = 1; const v = 5 + o.b * 6; P.set((at[0] || 0) + Math.cos(o.a) * o.c * 3.6 * outCubic(u / 0.8), Math.max(0.02, (at[1] || 1) + v * u * Math.exp(-u * 1.5) - 0.8 * u * u * 0.55), (at[2] || 0) + Math.sin(o.a) * o.c * 2.6 * outCubic(u / 0.8)); E.set(o.r + u * 9, u * 6, o.r); break; }
        case 'explode': { const e = outCubic(T / 0.9); k = Math.max(0, 1.6 - T * 1.5) * (0.6 + o.b); P.set((at[0] || 0) + Math.cos(o.a) * (0.4 + o.c * 4) * e, (at[1] || 0.8) + (o.d * 4.4 - 0.6) * e - T * T * 1.6, (at[2] || 0) + Math.sin(o.a) * (0.4 + o.e * 3.4) * e); E.set(o.r + T * 8, T * 9, 0); break; }
        case 'rain': k = 1; P.set((o.b - 0.5) * 13, 9 - ((T * 13 + o.c * 9) % 9), (o.d - 0.75) * 15); E.set(0, 0, 0.06); break;
        case 'snow': k = 1; P.set((o.b - 0.5) * 13 + Math.sin(T + o.a) * 0.4, 9 - ((T * 1.7 + o.c * 9) % 9), (o.d - 0.75) * 15); E.set(0, 0, 0); break;
        case 'petals': k = 1; P.set(((o.b * 13 + T * (1.1 + o.e)) % 13) - 6.5, 7 - ((T * (0.7 + o.d * 0.5) + o.c * 7) % 7), (o.d - 0.72) * 11 + Math.sin(T * 1.6 + o.a) * 0.3); E.set(o.r + T * 2.2, T * 1.4, o.a + T * 1.7); break;
        case 'smoke': { const u = (T * 0.55 + o.c) % 1; if (T * 0.55 + 0.02 < u && T < 1.8) break; k = (0.3 + u * 1.3) * (1 - u); P.set((at[0] || 0) + Math.cos(o.a) * (0.25 + u) * o.b, (at[1] || 0.2) + u * 3.2, (at[2] || 0) + Math.sin(o.a) * (0.25 + u) * o.b); E.set(0, 0, 0); break; }
        case 'sparkle': k = Math.max(0, Math.sin(T * 5 + o.a)); P.set((at[0] || 0) + (o.b - 0.5) * 3, (at[1] || 1.2) + (o.c - 0.5) * 2.8, (at[2] || 0) - o.d * 1.6); E.set(T * 2, T * 3, 0); break;
      }
      M.compose(P, Q.setFromEuler(E), K.setScalar(k)); for (const m of F.meshes) m.setMatrixAt(i, M);
    }
    for (const m of F.meshes) m.instanceMatrix.needsUpdate = true;
  }

  // ---------- frame ----------
  draw(time) {
    const tl = this.tl; time = clamp(time, 0, tl.duration - 1e-4);
    let i = tl.beats.findIndex(b => time < b.start + b.dur); if (i < 0) i = tl.beats.length - 1;
    const art = tl.beats[i]; if (art.art) { const u = time - art.start, pv = tl.beats[i - 1]; drawArt(this.ctx, art.art, u, art.dur, this.story.language);
      if (pv?.art && u < 0.3 && art.art !== 'jendela' && !retro(art.art)) { // adegan lama terus bergerak selama larut ke adegan baru
        this.old ??= Object.assign(document.createElement('canvas'), { width: this.W, height: this.H }); const o = this.old.getContext('2d'); drawArt(o, pv.art, pv.dur + u, pv.dur); this.ctx.save(); this.ctx.globalAlpha = 1 - smooth(u / 0.3); this.ctx.drawImage(this.old, 0, 0); this.ctx.restore(); } this.overlay({ b: art, actors: [], fx: [] }, time - art.start, time, i); return; }
    const S = this.build(i), b = S.b, t = time - b.start;
    for (const o of S.world.children) if (o.userData.order != null) { const k = b.build ? outBack((t - o.userData.order * 0.028) / 0.42) : 1; o.scale.setScalar(Math.max(0.001, o.userData.s * k)); }
    for (const R of S.actors) {
      this.place(R, R.a, t, b.dur); this.pose(R, R.a, this.anime ? Math.floor(t * 12) / 12 : t, b.dur, R.ph, b.words); // anime digambar 12 gambar/detik
      const L = R.a.lose;
      if (L && R.lost) {
        const gone = t >= L.t, u = t - L.t; R.parts[L.part].visible = !gone; R.lost.d.visible = gone;
        if (gone) { const y0 = R.lost.p0.y, fl = 0.16; let y = y0 + 3.2 * u - 7 * u * u; const land = (3.2 + Math.sqrt(10.24 + 28 * Math.max(0, y0 - fl))) / 14; if (u > land) y = fl + Math.abs(Math.sin((u - land) * 9)) * 0.28 * Math.exp(-(u - land) * 5); const m = Math.min(u, land + 0.25); R.lost.d.position.set(R.lost.p0.x + R.lost.side * 0.35 * m, y, R.lost.p0.z + 1.1 * m); R.lost.d.quaternion.copy(R.lost.q0).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(m * 3.2, 0, m * 1.2 * R.lost.side))); }
      }
    }
    for (const { p, o } of S.props) {
      const at = p.at || [0, 0, 0], u = t - (p.t ?? 0), s0 = p.scale ?? 1; let s = s0, x = at[0] || 0, y = at.length > 2 ? at[1] : 0, z = at.length > 2 ? at[2] : at[1] || 0, ry = (p.facing || 0) * D, rz = 0, vis = true;
      switch (p.anim) {
        case 'drop': { const l = Math.max(0.32, p.t ?? 0), v = t - l, k = clamp(1 + v / 0.32); vis = k > 0; y += 7 * (1 - k * k); if (v > 0) y += Math.abs(Math.sin(v * 11)) * 0.35 * Math.exp(-v * 6); } break; // mendarat tepat di t
        case 'grow': vis = u >= 0; s = s0 * outBack(u / 0.35); break;
        case 'shrink': s = s0 * (1 - outCubic(u / 0.45)); break;
        case 'spin': ry += t * 3.2; break;
        case 'float': y += Math.sin(t * 2.2 + x) * 0.16 + 0.15; ry += Math.sin(t) * 0.25; break;
        case 'shake': if (u >= 0) { x += Math.sin(t * 55) * 0.04; rz = Math.sin(t * 47) * 0.05; } break;
        case 'rise': y += -3.2 * (1 - outCubic(u / 0.7)); vis = u >= 0; break;
        case 'fly': if (u > 0) { y += u * u * 5 + u; rz = Math.sin(u * 20) * 0.03; } break;
        case 'throw': vis = u >= 0; { const k = clamp(u / 0.7); x = lerp(x - 4, x, k); y += Math.sin(k * Math.PI) * 2.2; rz = (1 - k) * 9; } break;
        case 'orbit': x += Math.cos(t * 2.4) * 1.3; z += Math.sin(t * 2.4) * 1.3; ry -= t * 2.4; break;
      }
      o.visible = vis && s > 0.001; o.position.set(x, y, z); o.rotation.set(0, ry, rz); o.scale.setScalar(Math.max(0.001, s));
    }
    for (const F of S.fx) this.fxStep(F, t, S);
    this.camera(S, t);
    { const far = ['aerial', 'top'].includes(b.camera?.shot); this.post.render(S.scene, this.cam, this.cam.position.distanceTo(this.look), far ? 0 : { close: 15, extreme: 17, medium: 11, low: 11, behind: 9 }[b.camera?.shot] ?? 5); }
    const x = this.ctx; x.globalAlpha = 1; x.drawImage(this.gl, 0, 0, this.W, this.H);
    this.overlay(S, t, time, i);
  }
  focus(S, t) {
    const c = S.b.camera || {}; let R = S.actors.find(a => a.a.id === c.focus);
    if (R) return { R, p: R.root.position.clone().add(new THREE.Vector3(0, R.headY * R.s, 0)), h: R.height * R.s };
    const pr = S.props.find(q => q.p.kind === c.focus);
    if (pr) { const b = pr.o.userData.box, k = pr.p.scale ?? 1, a = pr.p.at || [0, 0, 0]; const y = a.length > 2 ? a[1] : 0; return { p: new THREE.Vector3(a[0] || 0, y + (b.min.y + b.max.y) / 2 * k, a.length > 2 ? a[2] : a[1] || 0), h: Math.max(b.max.y - b.min.y, (b.max.x - b.min.x) * 1.7) * k + (b.max.z - b.min.z) * k * 0.4, prop: true }; }
    if (S.actors[0] && !['wide', 'aerial', 'top'].includes(c.shot || 'wide')) { R = S.actors[0]; return { R, p: R.root.position.clone().add(new THREE.Vector3(0, R.headY * R.s, 0)), h: R.height * R.s }; }
    return { p: new THREE.Vector3(0, 1.1, 0), h: 2 };
  }
  // Kotak isi shot, supaya shot lebar selalu memuat semua tokoh & prop.
  extent(S) {
    if (S.ext) return S.ext; const B = new THREE.Box3();
    for (const R of S.actors) { const s = Math.max(R.a.scale ?? 1, R.a.grow?.to ?? 0); for (const at of [R.a.at, R.a.to ?? R.a.at]) { const [x, z] = this.xz(at), y = R.a.y || 0; if (z < -6) continue; B.expandByPoint(new THREE.Vector3(x - 0.65 * s, y, z)); B.expandByPoint(new THREE.Vector3(x + 0.65 * s, y + R.height * s * 1.08, z)); } }
    for (const { p, o } of S.props) { const a = p.at || [0, 0, 0], b = o.userData.box, k = p.scale ?? 1, z = a.length > 2 ? a[2] : a[1] || 0, y = a.length > 2 ? a[1] : 0; if (z < -6) continue; B.expandByPoint(new THREE.Vector3((a[0] || 0) + b.min.x * k, y + b.min.y * k, z)); B.expandByPoint(new THREE.Vector3((a[0] || 0) + b.max.x * k, y + b.max.y * k, z)); }
    if (B.isEmpty()) B.set(new THREE.Vector3(-1.5, 0, 0), new THREE.Vector3(1.5, 2.4, 0)); return (S.ext = B);
  }
  camera(S, t) {
    const b = S.b, c = b.camera || {}, dur = b.dur, k = smooth(t / dur), cam = this.cam;
    const F = this.focus(S, t);
    const shot = c.shot || 'wide';
    const L = F.p.clone(); let d, yaw = (c.angle || 0) * D, pitch = 4 * D;
    const e = this.extent(S), eh = e.max.y - e.min.y, ew = e.max.x - e.min.x, half = Math.tan(cam.fov * D / 2);
    const fit = (w, h, zf) => Math.max(h / (2 * half * 0.6), w / (2 * half * cam.aspect * 0.86)) + zf;
    switch (shot) {
      case 'medium': d = Math.max(3.1, F.h * 2.3); L.y -= F.prop ? 0 : F.h * 0.14; break;
      case 'close': d = Math.max(F.R?.tight ? 1.2 : 1.6, F.h * (F.prop ? 1.9 : 1.22) * (F.R?.tight || 1)); pitch = 1 * D; break;
      case 'extreme': d = Math.max(F.R?.tight ? 0.8 : 1.0, F.h * (F.prop ? 1.3 : 0.76) * (F.R?.tight || 1)); pitch = 0; break;
      case 'low': d = Math.max(2.8, F.h * 1.9); pitch = -13 * D; L.y -= F.h * 0.1; break;
      case 'top': d = fit(ew, eh * 0.8 + (e.max.z - e.min.z), 2.5); pitch = 58 * D; L.set((e.min.x + e.max.x) / 2, 0.8, (e.min.z + e.max.z) / 2); break;
      case 'aerial': d = 25; pitch = 36 * D; L.set(0, 1, -7); break;
      case 'behind': d = Math.max(3.4, F.h * 2.1); yaw += Math.PI + (F.R ? F.R.root.rotation.y : 0) + 0.5; pitch = 17 * D; d *= 1.25; break;
      default: d = Math.max(5.2, fit(ew, eh, e.max.z)); pitch = 7 * D; L.set((e.min.x + e.max.x) / 2, e.min.y + eh * 0.5, 0);
    }
    d *= c.zoom ? 1 / c.zoom : 1;
    // Beri ruang kepala untuk teks besar di atas layar.
    const banner = !!(b.label || (b === this.tl.beats[0] && this.story.hook_text));
    if (banner && ['medium', 'low', 'wide'].includes(shot)) d *= shot === 'wide' ? 1.04 : 1.45;
    let side = 0, lift = 0;
    switch (c.move || 'push') {
      case 'static': d *= 1 - 0.025 * t / dur; break;
      case 'push': d *= lerp(1.1, 0.9, k); break;
      case 'pull': d *= lerp(0.82, 1.14, k); break;
      case 'orbit': yaw += lerp(-0.38, 0.38, k); break;
      case 'crash': { const h = c.t ?? dur * 0.35; d *= lerp(1.12, banner ? 0.86 : 0.62, outCubic((t - h) / 0.18)); break; }
      case 'pan': side = lerp(-0.13, 0.13, k) * d; break;
      case 'rise': lift = lerp(-0.12, 0.22, k) * d; break;
      case 'follow': yaw += Math.sin(t * 0.8) * 0.08; break;
    }
    d *= 1 + 0.07 * (1 - outCubic(t / 0.22)); // hentakan kecil tiap potongan
    const room = ['room', 'bedroom', 'kitchen', 'office', 'school', 'gym'].includes(b.setting);
    if (room && shot !== 'behind') { yaw = clamp(yaw, -0.42, 0.42); }
    cam.position.set(L.x + side + Math.sin(yaw) * Math.cos(pitch) * d, Math.max(0.18, L.y + lift + Math.sin(pitch) * d), L.z + Math.cos(yaw) * Math.cos(pitch) * d);
    if (shot === 'behind' && room) cam.position.z = Math.max(cam.position.z, -3.4);
    cam.lookAt(L); this.look = L;
    for (const f of S.fx) if (f.f.kind === 'shake' || f.f.kind === 'explode') { const u = t - f.t0; if (u >= 0 && u < 0.7) { const a = 0.05 * d * 0.35 * (1 - u / 0.7); cam.position.x += Math.sin(u * 71) * a; cam.position.y += Math.sin(u * 93) * a; cam.rotation.z += Math.sin(u * 60) * 0.02 * (1 - u / 0.7); } }
    // Subjek sedikit di atas tengah: ruang caption di bawahnya.
    cam.setViewOffset(this.W, this.H, 0, this.H * (banner ? 0.005 : 0.055), this.W, this.H); cam.updateMatrixWorld();
  }

  // ---------- overlay 2D ----------
  text(s, x, y, size, o = {}) {
    const c = this.ctx; c.save(); c.translate(x, y); c.rotate((o.rot || 0) * D); c.scale(o.k || 1, o.k || 1);
    c.font = `900 ${size}px Mont`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.lineWidth = size * 0.24; c.strokeStyle = o.stroke || '#0c0b10'; c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = size * 0.12; c.shadowOffsetY = size * 0.06; c.strokeText(s, 0, 0); c.shadowColor = 'transparent'; c.fillStyle = o.fill || '#fff'; c.fillText(s, 0, 0); c.restore();
  }
  wrap(s, size, max) { const c = this.ctx; c.font = `900 ${size}px Mont`; const out = []; let l = ''; for (const w of s.split(/\s+/)) { const n = l ? l + ' ' + w : w; if (c.measureText(n).width > max && l) { out.push(l); l = w; } else l = n; } if (l) out.push(l); return out; }
  overlay(S, t, time, i) {
    const c = this.ctx, { W, H } = this, u = W / 1080, b = S.b;
    const g = c.createRadialGradient(W / 2, H * 0.46, H * 0.36, W / 2, H * 0.5, H * 0.72); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, this.anime ? 'rgba(20,10,50,.2)' : 'rgba(0,0,0,.34)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (const F of S.fx) {
      const T = t - F.t0; if (T < 0) continue;
      if (F.f.kind === 'impact' && T < 0.2) { // bingkai benturan: hitam-putih lalu negatif
        const neg = T >= 0.1; c.save(); c.filter = `grayscale(1) contrast(6) ${neg ? 'invert(1)' : ''}`; c.drawImage(this.gl, 0, 0, W, H); c.restore(); }
      if (F.f.kind === 'dark') { c.fillStyle = `rgba(4,4,14,${0.62 * clamp(T / 0.35)})`; c.fillRect(0, 0, W, H); }
      if (F.f.kind === 'flash' || F.f.kind === 'explode') { const a = (F.f.kind === 'flash' ? 0.95 : 0.7) * (1 - T / 0.22); if (a > 0) { c.fillStyle = `rgba(255,255,255,${a})`; c.fillRect(0, 0, W, H); } }
      if (F.f.kind === 'lines') { const r = rng(Math.floor(time * 15) + 5); c.fillStyle = 'rgba(255,255,255,.75)'; for (let n = 0; n < 46; n++) { const a = r() * 6.283, R0 = H * (0.36 + r() * 0.12), w = 0.006 + r() * 0.014; c.beginPath(); c.moveTo(W / 2 + Math.cos(a) * R0 * 0.72, H * 0.45 + Math.sin(a) * R0); c.lineTo(W / 2 + Math.cos(a - w) * H, H * 0.45 + Math.sin(a - w) * H); c.lineTo(W / 2 + Math.cos(a + w) * H, H * 0.45 + Math.sin(a + w) * H); c.fill(); } }
    }
    if (this.anime) for (const R of S.actors) { // simbol emosi di samping kepala
      if (R.parts.head && !R.parts.head.visible) continue;
      const v = R.root.position.clone().add(new THREE.Vector3(0, R.headY * R.s + R.body.position.y, 0)), e = v.clone().add(new THREE.Vector3(0, 0.42 * R.s, 0)); v.project(this.cam); e.project(this.cam); if (v.z > 1) continue;
      emote(c, R.ex, (v.x + 1) / 2 * W, (1 - v.y) / 2 * H, Math.min(Math.abs(e.y - v.y) / 2 * H, 330 * u), t);
    }
    // balon ucapan & label nama mengikuti tokoh
    for (const R of S.actors) {
      const say = R.a.bubble, tag = R.a.tag; if (!say && !tag) continue; if (t < (R.a.bubble_t ?? 0) && !tag) continue;
      const v = R.root.position.clone(); v.y += R.height * R.s + 0.12; v.project(this.cam); if (v.z > 1) continue;
      let px = (v.x + 1) / 2 * W, py = (1 - v.y) / 2 * H;
      if (tag) this.text(tag, clamp(px, 170 * u, W - 170 * u), clamp(py - 26 * u, H * 0.13, H * 0.6), 50 * u, { fill: '#ffe14d' });
      if (say && t >= (R.a.bubble_t ?? 0)) {
        const k = outBack((t - (R.a.bubble_t ?? 0)) / 0.2), size = 76 * u, lines = this.wrap(say, size, 640 * u); const w = Math.max(...lines.map(l => c.measureText(l).width)) + 64 * u, h = lines.length * size * 1.16 + 44 * u;
        px = clamp(px, w / 2 + 40 * u, W - w / 2 - 40 * u); py = clamp(py - (tag ? 90 : 34) * u, H * 0.12 + h, H * 0.58);
        c.save(); c.translate(px, py); c.scale(k, k); c.fillStyle = '#fff'; c.strokeStyle = '#14121a'; c.lineWidth = 8 * u; c.beginPath(); c.roundRect(-w / 2, -h, w, h, 34 * u); c.stroke(); c.fill(); c.beginPath(); c.moveTo(-20 * u, -3 * u); c.lineTo(4 * u, 32 * u); c.lineTo(24 * u, -3 * u); c.fill(); c.fillStyle = '#14121a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `900 ${size}px Mont`; lines.forEach((l, n) => c.fillText(l, 0, -h + 22 * u + size * 1.16 * (n + 0.5))); c.restore();
      }
    }
    const top = H * 0.155;
    if (b.label && t >= (b.label_t ?? 0)) { const k = outBack((t - (b.label_t ?? 0)) / 0.22), size = 92 * u; const L = this.wrap(b.label.toUpperCase(), size, W * 0.8); L.forEach((l, n) => this.text(l, W / 2, top + n * size * 1.12, size, { k, fill: '#ffe14d', rot: -2 })); }
    else if (i === 0 && this.story.hook_text) { let size = 84 * u; const L = this.wrap(this.story.hook_text.toUpperCase(), size, W * 0.8); const lh = size * 1.2; L.forEach((l, n) => { c.font = `900 ${size}px Mont`; const w = c.measureText(l).width + 44 * u, y = top + n * lh; c.fillStyle = '#fff'; c.beginPath(); c.roundRect(W / 2 - w / 2, y - lh / 2, w, lh + 2, 18 * u); c.fill(); }); L.forEach((l, n) => { c.fillStyle = '#14121a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `900 ${size}px Mont`; c.fillText(l, W / 2, top + n * lh + 4 * u); }); }
    this.caption(b, t);
  }
  caption(b, t) {
    const st = this.story.caption_style || 'pop', { W, H } = this, u = W / 1080, y = H * 0.69, c = this.ctx; if (st === 'none') return;
    const gs = b.groups; let gi = -1; for (let n = 0; n < gs.length; n++) if (t >= gs[n].t - 0.02) gi = n; if (gi < 0) return;
    const g = gs[gi]; if (t > g.t + g.d + 0.45 && st !== 'sinema') return;
    const k = lerp(1.2, 1, outCubic((t - g.t) / 0.12)), txt = st === 'pop' ? g.text.toUpperCase() : g.text;
    if (st === 'sinema') { // takarir tenang, tidak menutupi gambar
      const z = 60 * u, lines = [[]]; let lw = 0; c.save(); c.font = `900 ${z}px Mont`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.lineJoin = 'round'; const sp = z * 0.3;
      for (const q of gs) for (const w of q.words) { const ww = c.measureText(w.w).width; if (lw + ww > W * 0.8 && lw) { lines.push([]); lw = 0; } lines[lines.length - 1].push({ s: w.w, x: lw, ww, t: w.t, hot: q.hot }); lw += ww + sp; }
      lines.forEach((l, n) => { const e = l[l.length - 1], x0 = W / 2 - (e.x + e.ww) / 2, y0 = H * 0.79 + (n - (lines.length - 1) / 2) * z * 1.28; for (const w of l) { const k = clamp((t - w.t + 0.03) / 0.14); if (!k) continue; c.globalAlpha = k; c.shadowColor = 'rgba(20,8,40,.8)'; c.shadowBlur = 20 * u; c.lineWidth = z * 0.2; c.strokeStyle = 'rgba(26,14,46,.9)'; c.strokeText(w.s, x0 + w.x, y0); c.shadowBlur = 0; c.fillStyle = w.hot ? '#ffe39a' : '#fffaf0'; c.fillText(w.s, x0 + w.x, y0); } }); c.restore(); return; }
    let size = (st === 'pop' ? 112 : 78) * u; c.font = `900 ${size}px Mont`; const mw = c.measureText(txt).width; if (mw > W * 0.84) size *= W * 0.84 / mw;
    if (st === 'pop') this.text(txt, W / 2, y, size, { k, fill: g.hot ? '#ffe14d' : '#fff' });
    else {
      c.font = `900 ${size}px Mont`; const total = c.measureText(txt).width + size * 0.12 * (g.words.length - 1); let x = W / 2 - total / 2;
      if (st === 'box') { c.fillStyle = 'rgba(12,11,16,.82)'; c.beginPath(); c.roundRect(x - 30 * u, y - size * 0.78, total + 60 * u, size * 1.56, 22 * u); c.fill(); }
      for (const w of g.words) { const s = st === 'box' ? w.w : w.w, ww = c.measureText(s + ' ').width + size * 0.12, on = t >= w.t && t < w.t + w.d + 0.06, wx = x + c.measureText(s).width / 2; if (st === 'karaoke') this.text(s, wx, y, size, { fill: on ? '#ffe14d' : '#fff', k: on ? 1.08 : 1 }); else { c.fillStyle = on ? '#ffe14d' : '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, wx, y); } c.font = `900 ${size}px Mont`; x += ww; }
    }
  }
}

function paint(g, color) {
  const n = g.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
function merge(list) {
  const gs = list.map(g => g.index ? g.toNonIndexed() : g), out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    if (!gs[0].attributes[name]) continue;
    const a = new Float32Array(gs.reduce((s, g) => s + g.attributes[name].array.length, 0)); let o = 0;
    for (const g of gs) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(a, 3));
  }
  return out;
}

export async function boot(W, H) {
  const f = new FontFace('Mont', 'url(/v/font.ttf)', { weight: '900' }); document.fonts.add(await f.load());
  const props = await (await fetch('/v/props.json')).json();
  return new Engine(props, W, H);
}
