// Tampilan: material, tekstur, karakter, dan pasca-proses (AO, blur latar, bloom, grading).
import * as THREE from 'three';
const D = Math.PI / 180, N = 2.7;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const shade = (c, k) => { const x = new THREE.Color(c), h = {}; x.getHSL(h); return '#' + x.setHSL(h.h, h.s, clamp(h.l * k)).getHexString(); };

// ---------- superelipsoid: bentuk dasar kepala & rambut ----------
const radius = (v, s) => Math.pow(Math.abs(v.x / s[0]) ** N + Math.abs(v.y / s[1]) ** N + Math.abs(v.z / s[2]) ** N, -1 / N);
function soften(g, s, k = () => 1) {
  const p = g.attributes.position, uv = g.attributes.uv, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); v.multiplyScalar(radius(v, s) * k(1 - uv.getY(i), v)); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); return g;
}
export const blobGeo = s => soften(new THREE.SphereGeometry(1, 40, 28), s);
// Cangkang dengan lubang menghadap `dir`; tepinya masuk ke kepala sehingga terlihat tebal.
function shell(s, dir, open, thick, wave = 0) {
  const g = new THREE.SphereGeometry(1, 56, 30, 0, Math.PI * 2, open, Math.PI - open);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir).normalize()));
  return soften(g, s, (u, v) => 0.97 + (thick + wave * Math.sin(Math.atan2(v.x, v.y + 0.3) * 9)) * Math.sin(Math.min(1, u * 5) * Math.PI / 2));
}

// ---------- tekstur prosedural ----------
export const SURFACE = { '#5d6473': 'asphalt', '#86c667': 'grass', '#93bd63': 'grass', '#7cc45c': 'grass', '#8fca58': 'grass', '#4d6b4a': 'grass', '#b99a72': 'dirt', '#e4d2a4': 'dirt', '#8a5a33': 'dirt', '#f3d99a': 'sand', '#e9b872': 'sand', '#d9c48c': 'sand', '#a8abb8': 'sand', '#cfd3da': 'tile', '#d9cfbd': 'tile', '#b77a45': 'wood', '#c79a6b': 'wood', '#c08a55': 'wood', '#e9e2d2': 'tile', '#7c8796': 'carpet', '#30343f': 'carpet' };
const SCALE = { asphalt: 5, grass: 9, dirt: 6, sand: 8, tile: 1.6, wood: 3.2, carpet: 2 };
const texs = {};
function surfaceTex(kind, rand) {
  if (texs[kind]) return texs[kind];
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  x.fillStyle = '#e6e6e6'; x.fillRect(0, 0, S, S);
  const dab = (n, r0, r1, a) => { for (let i = 0; i < n; i++) { const l = rand() < 0.5 ? 0 : 255, r = r0 + rand() * r1, px = rand() * S, py = rand() * S; for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { if (px + ox < -r || px + ox > S + r || py + oy < -r || py + oy > S + r) continue; const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, r); g.addColorStop(0, `rgba(${l},${l},${l},${a})`); g.addColorStop(1, `rgba(${l},${l},${l},0)`); x.fillStyle = g; x.fillRect(px + ox - r, py + oy - r, r * 2, r * 2); } } };
  const speck = (n, w, h, a) => { for (let i = 0; i < n; i++) { const l = rand() < 0.5 ? 0 : 255; x.fillStyle = `rgba(${l},${l},${l},${rand() * a})`; x.fillRect(rand() * S, rand() * S, w, h); } };
  if (kind === 'wood') {
    for (let r = 0; r < 6; r++) { const y = r * S / 6, off = rand() * S; for (let k = 0; k < 2; k++) { const l = 205 + rand() * 48; x.fillStyle = `rgb(${l},${l * 0.97},${l * 0.94})`; const px = (off + k * S / 2) % S; for (const o of [0, -S]) x.fillRect(px + o, y, S / 2, S / 6); x.fillStyle = 'rgba(40,20,0,.45)'; for (const o of [0, -S]) x.fillRect(px + o, y, 2, S / 6); } x.fillStyle = 'rgba(40,20,0,.45)'; x.fillRect(0, y, S, 2.5); }
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(60,30,0,${rand() * 0.12})`; x.fillRect(rand() * S, rand() * S, 40 + rand() * 160, 1.5); }
  } else if (kind === 'tile') { dab(40, 40, 90, 0.05); speck(3000, 2, 2, 0.07); x.strokeStyle = 'rgba(60,50,40,.38)'; x.lineWidth = 5; for (let i = 0; i <= 2; i++) { x.strokeRect(i * S / 2 - S / 2, -10, S / 2, S + 20); x.strokeRect(-10, i * S / 2 - S / 2, S + 20, S / 2); } }
  else { dab(kind === 'asphalt' ? 26 : 60, 50, 110, kind === 'grass' ? 0.13 : 0.08); speck(kind === 'carpet' ? 30000 : 14000, kind === 'grass' ? 2 : 2.4, kind === 'grass' ? 6 : 2.4, kind === 'grass' ? 0.16 : 0.13); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; return (texs[kind] = t);
}
export function groundMat(color, w, d, rand) {
  const kind = SURFACE[color]; if (!kind) return new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
  const map = surfaceTex(kind, rand).clone(); map.repeat.set(w / SCALE[kind], d / SCALE[kind]); map.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ color, map, roughness: kind === 'wood' ? 0.42 : kind === 'tile' ? 0.55 : 0.95 });
}

// Pantulan lingkungan dari warna langit + dua softbox.
export function envMap(pm, sky) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, sky.top); g.addColorStop(0.49, sky.bottom); g.addColorStop(0.52, sky.ground); g.addColorStop(1, shade(sky.ground, 0.6)); x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  x.filter = 'blur(7px)'; x.fillStyle = '#fff'; x.fillRect(60, 40, 80, 60); x.fillRect(330, 30, 120, 36);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping;
  const r = pm.fromEquirectangular(t).texture; t.dispose(); return r;
}

// ---------- karakter ----------
const G = {}; const geo = (k, f) => (G[k] ??= f());
const ball = () => geo('ball', () => new THREE.SphereGeometry(1, 28, 20));
const cap = (r, l) => geo(`cap${r}|${l}`, () => new THREE.CapsuleGeometry(r, l, 8, 18));
const M = {};
export function skinMat(c) { return (M['s' + c] ??= new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.48, clearcoat: 0.12, clearcoatRoughness: 0.5, emissive: c, emissiveIntensity: 0.07 })); }
export function clothMat(c) { return (M['c' + c] ??= new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.78, sheen: 0.55, sheenRoughness: 0.5, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#fff'), 0.5) })); }
export function glossMat(c) { return (M['g' + c] ??= new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.18 })); }
export function hairMat(c) { return (M['h' + c] ??= new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35, side: THREE.DoubleSide })); }
const basic = c => (M['b' + c] ??= new THREE.MeshBasicMaterial({ color: c }));
export function put(parent, g, m, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) { const o = new THREE.Mesh(g, m); o.position.set(...p); o.scale.set(...(typeof s === 'number' ? [s, s, s] : s)); o.rotation.set(...r); o.castShadow = o.receiveShadow = true; parent.add(o); return o; }
export const pivot = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

const mouths = new Map();
function mouthMat(expr, open, blush, ink = '#4a1720', anime = false) {
  const key = `${expr}|${open}|${blush}|${ink}|${anime}`; if (mouths.has(key)) return mouths.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 384; const x = c.getContext('2d'); x.scale(1.5, 1.5);
  if (blush) for (const bx of [44, 212]) { const g = x.createRadialGradient(bx, 158, 2, bx, 158, 32); g.addColorStop(0, 'rgba(255,84,84,.42)'); g.addColorStop(1, 'rgba(255,84,84,0)'); x.fillStyle = g; x.fillRect(bx - 34, 124, 68, 68); }
  if (anime && blush) { x.strokeStyle = 'rgba(226,70,80,.7)'; x.lineCap = 'round'; x.lineWidth = 3; for (const bx of [44, 212]) for (let i = -1; i < 2; i++) { x.beginPath(); x.moveTo(bx + i * 11 + 4, 150); x.lineTo(bx + i * 11 - 4, 166); x.stroke(); } }
  x.strokeStyle = ink; x.lineCap = 'round'; x.lineWidth = anime ? 6 : 8; const my = 188; if (anime) { x.translate(128, my); x.scale(0.8, 0.8); x.translate(-128, -my); }
  const mouth = (w, h) => { x.save(); x.beginPath(); x.ellipse(128, my, w, h, 0, 0, 7); x.fillStyle = '#5a1220'; x.fill(); x.clip(); x.fillStyle = '#ff6f7d'; x.beginPath(); x.ellipse(128, my + h * 0.85, w * 0.75, h * 0.62, 0, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillRect(128 - w * 0.7, my - h - 2, w * 1.4, h * 0.42); x.restore(); };
  const arc = (y, r, a, b) => { x.beginPath(); x.arc(128, y, r, a * Math.PI, b * Math.PI); x.stroke(); };
  if (open > 0) mouth(19 + open * 7, 8 + open * 10);
  else if (['shock', 'scared'].includes(expr)) mouth(17, 24);
  else if (['happy', 'love'].includes(expr)) { x.save(); x.beginPath(); x.arc(128, my - 15, 37, 0, Math.PI); x.closePath(); x.fillStyle = '#5a1220'; x.fill(); x.clip(); x.fillStyle = '#ff6f7d'; x.beginPath(); x.ellipse(128, my + 20, 24, 15, 0, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillRect(88, my - 16, 80, 12); x.restore(); }
  else if (['sad', 'cry'].includes(expr)) arc(my + 24, 26, 1.17, 1.83);
  else if (expr === 'angry') arc(my + 30, 40, 1.3, 1.7);
  else if (expr === 'smug') { x.beginPath(); x.moveTo(100, my + 2); x.quadraticCurveTo(142, my + 18, 162, my - 12); x.stroke(); }
  else if (expr === 'dead') { x.beginPath(); x.moveTo(106, my); x.lineTo(150, my); x.stroke(); }
  else arc(my - 20, 28, 0.24, 0.76);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE[anime ? 'MeshBasicMaterial' : 'MeshStandardMaterial']({ map: t, transparent: true, depthWrite: false, ...(anime ? {} : { roughness: 0.6 }), polygonOffset: true, polygonOffsetFactor: -3 }); mouths.set(key, m); return m;
}
const heartGeo = () => geo('heart', () => { const s = new THREE.Shape(); s.moveTo(0, -1); s.bezierCurveTo(-1.9, 0.2, -1, 1.5, 0, 0.55); s.bezierCurveTo(1, 1.5, 1.9, 0.2, 0, -1); const g = new THREE.ExtrudeGeometry(s, { depth: 0.25, bevelEnabled: true, bevelSize: 0.16, bevelThickness: 0.16, bevelSegments: 4, curveSegments: 16 }); return g; });

// Wajah 3D: bola mata mengilap, kelopak, alis, mulut yang mengikuti lengkung kepala.
export function faceRig(parent, { y, size, surf, lid, brow = '#2a1c18', blush = true, white = true, ink, anime }) {
  const g = pivot(parent, 0, y, 0), k = size, eyes = [];
  const pg = new THREE.PlaneGeometry(k, k, 20, 20), p = pg.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, surf(p.getX(i), p.getY(i)) + 0.004 * k);
  pg.computeVertexNormals(); const mouth = new THREE.Mesh(pg, mouthMat('neutral', 0, blush, ink, anime)); mouth.renderOrder = 2; g.add(mouth);
  for (const s of [-1, 1]) {
    const ex = s * 0.205 * k, ey = 0.075 * k, e = pivot(g, ex, ey, surf(ex, ey)); e.rotation.y = s * 0.16;
    const ballG = pivot(e, 0, 0, 0), look = pivot(ballG, 0, 0, 0);
    if (white) put(ballG, ball(), glossMat('#fbfbff'), [0, 0, 0], [0.125 * k, 0.155 * k, 0.05 * k]);
    const iris = put(look, ball(), glossMat('#16121c'), [0, 0, 0.03 * k], [0.082 * k, 0.112 * k, 0.034 * k]);
    const hl = pivot(look, 0, 0, 0); put(hl, ball(), basic('#ffffff'), [0.03 * k, 0.045 * k, 0.06 * k], [0.025 * k, 0.03 * k, 0.01 * k]); put(hl, ball(), basic('#ffffff'), [-0.028 * k, -0.045 * k, 0.058 * k], 0.012 * k);
    const lidM = put(e, geo('lid', () => new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2)), lid, [0, 0, 0.002 * k], [0.135 * k, 0.165 * k, 0.066 * k]);
    const line = put(e, geo('shut', () => new THREE.TorusGeometry(1, 0.13, 8, 20, Math.PI)), basic('#231820'), [0, 0.03 * k, 0.02 * k], [0.1 * k, 0.06 * k, 0.06 * k], [0, 0, Math.PI]);
    const heart = put(e, heartGeo(), glossMat('#ff2f63'), [0, 0, 0.01 * k], 0.095 * k);
    const cross = pivot(e, 0, 0, 0.02 * k); for (const r of [45, -45]) put(cross, cap(0.1, 1.5), basic('#231820'), [0, 0, 0], 0.115 * k, [0, 0, r * D]);
    const tear = put(e, cap(0.5, 1.6), glossMat('#4fb8ff'), [0, -0.24 * k, 0.0], [0.05 * k, 0.09 * k, 0.03 * k]);
    const br = put(g, cap(0.5, 3), hairMat(brow), [ex, 0, surf(ex, 0.27 * k) + 0.03 * k], [(anime ? 0.026 : 0.042) * k, 0.05 * k, 0.04 * k]);
    eyes.push({ s, ballG, look, iris, hl, lidM, line, heart, cross, tear, br });
  }
  const set = (expr, open, blink, t, ph) => {
    mouth.material = mouthMat(expr, open, blush, ink, anime);
    const big = expr === 'shock' || expr === 'scared', q = Math.floor((t + ph) / 0.9), gx = Math.sin(q * 12.9 + ph) * 0.022 * k, gy = Math.sin(q * 7.7 + ph) * 0.012 * k;
    for (const e of eyes) {
      const special = expr === 'love' || expr === 'dead', shut = !special && (blink || expr === 'sleepy');
      e.ballG.visible = !special && !shut; e.line.visible = shut; e.heart.visible = expr === 'love'; e.cross.visible = expr === 'dead'; e.tear.visible = expr === 'cry';
      e.heart.scale.setScalar(0.095 * k * (1 + 0.12 * Math.sin(t * 9))); e.tear.position.y = (-0.24 - 0.03 * Math.sin(t * 11 + e.s)) * k;
      e.ballG.scale.setScalar(big ? 1.22 : 1); e.look.position.set(big ? 0 : gx, big ? 0 : gy, 0); e.iris.scale.set((big ? 0.05 : 0.082) * k, (big ? 0.066 : 0.112) * k, 0.034 * k);
      const L = { smug: 0.2, angry: 0.12, sad: 0.25, cry: 0.3 }[expr] || 0; e.lidM.visible = e.ballG.visible && L > 0; e.lidM.rotation.set(0.9 - L * 1.5, 0, expr === 'angry' ? -e.s * -0.3 : ['sad', 'cry'].includes(expr) ? -e.s * 0.25 : 0);
      e.lidM.position.y = 0.035 * k;
      const w = { angry: [-0.03, 0.5], sad: [0.0, -0.4], cry: [0.0, -0.42], scared: [0.05, -0.35], shock: [0.075, 0], smug: [e.s > 0 ? 0.06 : 0.0, e.s > 0 ? 0.12 : 0.1] }[expr] || [0.01, -0.06]; if (anime) w[0] -= 0.1; // tanpa mata: alis turun supaya tidak tertutup poni
      e.br.position.y = (0.27 + w[0]) * k; e.br.position.z = surf(0.2 * k, (0.27 + w[0]) * k) + (['angry', 'sad', 'cry'].includes(expr) ? 0.065 : 0.03) * k; e.br.rotation.z = Math.PI / 2 + e.s * w[1]; e.br.visible = expr !== 'love';
    }
  };
  set.eyes = eyes; return set;
}

const HEAD = [0.385, 0.37, 0.35];
export const headSurf = (s = HEAD) => (x, y) => s[2] * Math.pow(Math.max(0.05, 1 - Math.abs(x / s[0]) ** N - Math.abs(y / s[1]) ** N), 1 / N);

// topi
export function hats(T, c, propHat) {
  const hc = c.hat_color; const cyl = (a, b, l) => geo(`cy${a}|${b}|${l}`, () => new THREE.CylinderGeometry(a, b, l, 40));
  const dome = (m, y, s) => put(T, geo('dome', () => new THREE.SphereGeometry(1, 36, 16, 0, 7, 0, Math.PI / 2)), m, [0, y, 0], s);
  if (c.hat === 'cap') { const m = clothMat(hc || '#2457c5'); dome(m, -0.13, [0.45, 0.36, 0.43]); put(T, ball(), clothMat(shade(hc || '#2457c5', 0.8)), [0, -0.1, 0.45], [0.31, 0.028, 0.27], [0.14, 0, 0]); put(T, ball(), m, [0, 0.23, 0], [0.045, 0.025, 0.045]); }
  if (c.hat === 'peci') { const m = clothMat(hc || '#1d1d26'); put(T, cyl(0.33, 0.39, 0.27), m, [0, 0.03, -0.01], [1, 1, 0.94]); put(T, ball(), m, [0, 0.16, -0.01], [0.33, 0.035, 0.31]); }
  if (c.hat === 'helmet') { const m = glossMat(hc || '#f3b51f'); dome(m, -0.12, [0.47, 0.4, 0.46]); put(T, cyl(0.52, 0.53, 0.035), m, [0, -0.11, 0.03]); put(T, cap(0.05, 0.5), m, [0, 0.2, 0], [1, 1, 0.8], [90 * D, 0, 0]); }
  if (c.hat === 'chef') { const m = clothMat('#ffffff'); put(T, cyl(0.33, 0.34, 0.26), m, [0, 0.02, 0]); for (let i = 0; i < 7; i++) put(T, ball(), m, [Math.cos(i * 0.9) * 0.2, 0.27, Math.sin(i * 0.9) * 0.2], 0.21); put(T, ball(), m, [0, 0.34, 0], 0.24); }
  if (c.hat === 'tophat') { const m = clothMat('#24212b'); put(T, cyl(0.56, 0.56, 0.035), m, [0, -0.08, 0]); put(T, cyl(0.36, 0.33, 0.5), m, [0, 0.17, 0]); put(T, cyl(0.345, 0.34, 0.09), clothMat('#b3262e'), [0, -0.01, 0]); }
  if (c.hat === 'halo') put(T, geo('halo', () => new THREE.TorusGeometry(0.28, 0.035, 10, 40)), basic('#ffe884'), [0, 0.28, 0], 1, [90 * D, 0, 0]).castShadow = false;
  if (c.hat === 'crown') { const p = propHat('crown'); p.position.y = -0.1; T.add(p); }
}

export function human(R, body, c, pick, propHat) {
  const skinC = c.skin || pick(['#f6c9a8', '#e9b088', '#cf9064', '#96603f', '#ffd9bd']), skin = skinMat(skinC);
  const shirtC = c.shirt || pick(['#e2413b', '#2b6fe0', '#f3b51f', '#2fa36b', '#8a4fd0', '#ff7f3f']), shirt = clothMat(shirtC), trim = clothMat(shade(shirtC, 0.74));
  const pants = clothMat(c.pants || pick(['#35486f', '#5a463a', '#3b404d']));
  // badan
  put(body, geo('torso', () => new THREE.LatheGeometry([[0, 0], [0.27, 0], [0.31, 0.03], [0.315, 0.12], [0.3, 0.3], [0.285, 0.46], [0.24, 0.58], [0.14, 0.65], [0, 0.66]].map(p => new THREE.Vector2(...p)), 36)), shirt, [0, 0.68, 0], [1.06, 1, 0.76]);
  put(body, geo('hem', () => new THREE.TorusGeometry(0.305, 0.022, 10, 40)), trim, [0, 0.715, 0], [1.06, 0.76, 1.2], [90 * D, 0, 0]);
  put(body, geo('collar', () => new THREE.TorusGeometry(0.135, 0.034, 10, 28)), trim, [0, 1.3, 0], [1.05, 0.9, 1], [90 * D, 0, 0]);
  put(body, ball(), pants, [0, 0.67, 0], [0.305, 0.13, 0.22]); put(body, cap(0.1, 0.12), skin, [0, 1.34, 0]);
  if (c.shirt2 !== 'polos') for (let i = 0; i < 3; i++) put(body, ball(), glossMat('#ffffff'), [0, 1.17 - i * 0.15, 0.2 + [0, 0.02, 0.03][i]], [0.018, 0.018, 0.012]);
  // kepala
  const H = R.head = pivot(body, 0, 1.36, 0), cy = 0.36;
  put(H, geo('head', () => blobGeo(HEAD)), skin, [0, cy, 0]);
  for (const s of [-1, 1]) { put(H, ball(), skin, [s * 0.385, cy - 0.02, -0.01], [0.055, 0.085, 0.06]); put(H, ball(), skinMat(shade(skinC, 0.82)), [s * 0.412, cy - 0.02, 0.012], [0.03, 0.05, 0.035]); }
  const hs = c.hair || 'short', hairC = c.hair_color || (hs === 'hijab' ? shirtC : pick(['#3a251c', '#211c25', '#7a4826', '#d29a3c']));
  R.setFace = faceRig(H, { y: cy, size: 0.66, surf: headSurf(), lid: skin, brow: hs === 'hijab' ? '#33221c' : shade(hairC, 0.8) });
  R.parts.nose = put(H, ball(), skinMat(shade(skinC, 0.93)), [0, cy - 0.045, headSurf()(0, -0.045) + 0.02], [0.05, 0.045, 0.05]);
  const h = R.parts.hair = pivot(H, 0, cy, 0), hm = hs === 'hijab' ? clothMat(hairC) : hairMat(hairC), hat = c.hat && c.hat !== 'none';
  const top = (th = 0.13, w = 0.018) => put(h, geo(`hair${th}|${w}`, () => shell(HEAD, [0, -0.62, 1], 1.36, th, w)), hm);
  const lock = (x, y, z, r, l, rx, rz) => put(h, cap(0.5, 1.3), hm, [x, y, z], [r, l, r], [rx, 0, rz]);
  if (hs === 'short') { top(); if (!hat) { lock(-0.05, 0.36, 0.2, 0.17, 0.13, 1.0, 1.1); lock(0.12, 0.38, 0.17, 0.15, 0.11, 1.0, 0.7); lock(-0.2, 0.31, 0.2, 0.13, 0.1, 1.0, 1.4); } }
  if (hs === 'long') { top(0.14); put(h, ball(), hm, [0, -0.12, -0.2], [0.42, 0.5, 0.22]); for (const s of [-1, 1]) lock(s * 0.375, -0.12, 0.02, 0.13, 0.2, 0, s * 0.08); if (!hat) lock(-0.12, 0.33, 0.23, 0.15, 0.13, 0.9, 1.2); }
  if (hs === 'bun') { top(0.12); if (!hat) { put(h, ball(), hm, [0, 0.5, -0.1], [0.19, 0.17, 0.19]); put(h, geo('band', () => new THREE.TorusGeometry(0.12, 0.028, 8, 24)), clothMat(shirtC), [0, 0.4, -0.08], 1, [80 * D, 0, 0]); } }
  if (hs === 'spiky') { top(0.12); if (!hat) for (let i = 0; i < 11; i++) { const a = -1.15 + (i % 6) * 0.46 + (i > 5 ? 0.23 : 0), z = i > 5 ? -0.14 : 0.1, L = 0.3 + (i % 3) * 0.05; put(h, geo('spike', () => { const g = new THREE.ConeGeometry(0.5, 1, 14); g.translate(0, 0.35, 0); return g; }), hm, [Math.sin(a) * 0.3, 0.2 + Math.cos(a) * 0.17, z], [0.23, L, 0.23], [i > 5 ? -0.45 : 0.3, 0, -a * 0.75]); } }
  if (hs === 'afro') { top(0.12); put(h, geo('afro', () => shell([0.52, 0.5, 0.47], [0, -0.5, 1], 1.02, 0.05)), hm, [0, 0.1, -0.07]); for (let i = 0; i < 90; i++) { const y = 1 - 1.55 * (i + 0.5) / 90, r = Math.sqrt(1 - y * y), a = i * 2.39996, x = Math.cos(a) * r, z = Math.sin(a) * r; if (z > 0.35 && y < 0.55) continue; put(h, ball(), hm, [x * 0.5, 0.1 + y * 0.48, z * 0.46 - 0.07], 0.095); } }
  if (hs === 'hijab') { put(h, geo('hijab', () => shell(HEAD, [0, -0.06, 1], 0.93, 0.15)), hm); put(h, geo('drape', () => new THREE.LatheGeometry([[0.2, 0.3], [0.33, 0.17], [0.4, 0.04], [0.42, -0.04], [0.39, -0.05]].map(p => new THREE.Vector2(...p)), 36)), hm, [0, -0.5, 0.0], [1, 1, 0.86]).material.side = THREE.DoubleSide; put(h, geo('fold', () => new THREE.TorusGeometry(0.3, 0.06, 10, 30)), hm, [0, -0.32, 0.02], [1, 0.86, 0.9], [80 * D, 0, 0]); }
  hats(R.parts.hat = pivot(H, 0, cy + 0.33, -0.01), c, propHat);
  // lengan & kaki bersendi
  R.joint = {};
  for (const s of [-1, 1]) {
    const n = s < 0 ? '_l' : '_r', A = R.parts['arm' + n] = pivot(body, s * 0.33, 1.2, 0);
    put(A, ball(), shirt, [0, 0, 0], 0.115); put(A, cap(0.095, 0.16), shirt, [s * 0.02, -0.13, 0], 1, [0, 0, s * 0.1]); put(A, geo('cuff', () => new THREE.TorusGeometry(0.088, 0.02, 8, 24)), trim, [s * 0.03, -0.24, 0], 1, [90 * D, 0, 0]);
    const E = R.joint['arm' + n] = pivot(A, s * 0.03, -0.27, 0); put(E, cap(0.07, 0.17), skin, [0, -0.1, 0]);
    const W = pivot(E, 0, -0.25, 0); put(W, ball(), skin, [0, -0.02, 0], [0.075, 0.09, 0.09]);
    for (let i = 0; i < 3; i++) put(W, cap(0.028, 0.06), skin, [0, -0.115 + Math.abs(i - 1) * 0.012, (i - 1) * 0.052], 1, [(i - 1) * -0.12, 0, -s * 0.15]); put(W, cap(0.028, 0.045), skin, [-s * 0.045, -0.04, 0.07], 1, [-0.8, 0, 0]);
    if (s > 0) R.hand = pivot(W, 0, -0.08, 0.04);
    const L = R.parts['leg' + n] = pivot(body, s * 0.145, 0.62, 0); put(L, cap(0.125, 0.18), pants, [0, -0.12, 0]);
    const K = R.joint['leg' + n] = pivot(L, 0, -0.27, 0); put(K, cap(0.108, 0.15), pants, [0, -0.09, 0]); put(K, geo('pcuff', () => new THREE.TorusGeometry(0.1, 0.024, 8, 24)), pants, [0, -0.2, 0], 1, [90 * D, 0, 0]);
    const shoe = c.shoes || '#f4f4f6'; put(K, ball(), glossMat(shoe), [0, -0.275, 0.06], [0.122, 0.085, 0.19]); put(K, ball(), glossMat(shirtC), [0, -0.245, 0.0], [0.105, 0.075, 0.11]); put(K, geo('sole', () => blobGeo([0.13, 0.03, 0.2])), glossMat('#ffffff'), [0, -0.325, 0.06]);
  }
  R.height = 2.1; R.headY = 1.7;
}

export function animal(R, body, c, kind) {
  const [def, s] = { cat: ['#f2a24d', 0.42], dog: ['#c4854f', 0.5], cow: ['#fbf7f2', 0.85], chicken: ['#fffaf0', 0.4] }[kind] || ['#c4854f', 0.5];
  const col = c.color || def, m = clothMat(col), light = clothMat(shade(col, kind === 'cow' || kind === 'chicken' ? 0.94 : 1.35)), dark = clothMat(kind === 'cow' ? '#2b2730' : shade(col, 0.62)), bird = kind === 'chicken', leg = s * 0.75;
  put(body, geo('ab' + kind, () => blobGeo([s * 0.55, s * 0.52, s * (bird ? 0.66 : 0.98)])), m, [0, leg + s * 0.45, 0]); put(body, ball(), light, [0, leg + s * 0.3, s * 0.05], [s * 0.45, s * 0.42, s * (bird ? 0.55 : 0.85)]);
  if (kind === 'cow') for (const [x, y, z, r] of [[0.4, 1.15, 0.2, 0.22], [-0.42, 1.05, -0.3, 0.26], [0.42, 0.95, -0.45, 0.2], [-0.38, 1.2, 0.4, 0.17]]) put(body, ball(), dark, [x, y, z], [0.08, r, r * 1.2]);
  if (kind === 'cat') for (let i = 0; i < 4; i++) put(body, cap(0.03, 0.34), dark, [0, leg + s * 0.95, -0.28 + i * 0.16], [1, 1, 1], [0, 0, 90 * D]);
  const hs = s * (bird ? 0.95 : 1.2), H = R.head = pivot(body, 0, leg + s * 0.9, s * (bird ? 0.45 : 0.85)), hy = hs * 0.36, dim = [hs * 0.54, hs * 0.48, hs * 0.46];
  put(H, geo('ah' + kind, () => blobGeo(dim)), m, [0, hy, 0]);
  R.setFace = faceRig(H, { y: hy, size: hs * 0.9, surf: headSurf(dim), lid: m, brow: shade(col, 0.45), blush: !bird });
  if (bird) { R.parts.nose = put(H, geo('beak', () => new THREE.ConeGeometry(0.5, 1, 16)), glossMat('#f59a23'), [0, hs * 0.27, hs * 0.55], [0.13, 0.18, 0.1], [90 * D, 0, 0]); for (let i = 0; i < 3; i++) put(H, ball(), glossMat('#e2413b'), [0, hs * 0.88, 0.07 - i * 0.08], [0.035, 0.075 - i * 0.012, 0.05]); put(H, ball(), glossMat('#e2413b'), [0, hs * 0.1, hs * 0.42], [0.04, 0.07, 0.035]); }
  else {
    put(H, ball(), kind === 'cow' ? clothMat('#f4b3ad') : light, [0, hs * 0.19, hs * 0.42], [hs * 0.24, hs * 0.15, hs * 0.14]); R.parts.nose = put(H, ball(), glossMat(kind === 'cow' ? '#8d4a4a' : '#2a1c20'), [0, hs * 0.27, hs * 0.55], [hs * 0.08, hs * 0.055, hs * 0.05]);
    for (const e of [-1, 1]) {
      if (kind === 'cat') { put(H, geo('ear', () => new THREE.ConeGeometry(0.5, 1, 20)), m, [e * hs * 0.32, hs * 0.86, 0], [hs * 0.36, hs * 0.4, hs * 0.2], [0, 0, -e * 0.22]); put(H, geo('ear', () => 0), clothMat('#f7a8a8'), [e * hs * 0.315, hs * 0.83, hs * 0.05], [hs * 0.22, hs * 0.28, hs * 0.13], [0, 0, -e * 0.22]); for (const w of [-1, 0, 1]) put(H, cap(0.02, 1), basic('#5a4a44'), [e * hs * 0.42, hs * (0.2 + w * 0.05), hs * 0.42], [hs * 0.22, hs * 0.24, hs * 0.22], [0, e * -0.3, 90 * D + e * w * 0.2]); }
      else put(H, ball(), dark, [e * hs * 0.55, hs * (kind === 'cow' ? 0.55 : 0.42), -0.02], [hs * 0.12, hs * (kind === 'cow' ? 0.13 : 0.32), hs * 0.16], [0, 0, e * (kind === 'cow' ? 1.0 : 0.25)]);
      if (kind === 'cow') put(H, geo('horn', () => new THREE.ConeGeometry(0.5, 1, 14)), glossMat('#eadcc0'), [e * hs * 0.3, hs * 0.9, 0], [0.13, 0.26, 0.13], [0, 0, -e * 0.4]);
    }
  }
  R.joint = {}; const L = (x, z) => { const g = pivot(body, x, leg + 0.05, z); put(g, cap(s * 0.14, leg * 0.7), bird ? glossMat('#f59a23') : m, [0, -leg * 0.45, 0], bird ? [0.45, 1, 0.45] : 1); put(g, ball(), bird ? glossMat('#f59a23') : kind === 'cow' ? dark : light, [0, -leg * 0.95, s * 0.06], [s * 0.18, s * 0.11, s * 0.24]); return g; };
  if (bird) { R.parts.leg_l = L(-0.1, 0); R.parts.leg_r = L(0.1, 0); for (const e of [-1, 1]) { const g = pivot(body, e * s * 0.52, leg + s * 0.72, 0); put(g, ball(), light, [0, -s * 0.22, -0.02], [0.05, s * 0.32, s * 0.4]); R.parts[e < 0 ? 'arm_l' : 'arm_r'] = g; } }
  else { R.parts.arm_l = L(-s * 0.3, s * 0.6); R.parts.arm_r = L(s * 0.3, s * 0.6); R.parts.leg_l = L(-s * 0.3, -s * 0.6); R.parts.leg_r = L(s * 0.3, -s * 0.6); R.quad = true; }
  R.tail = pivot(body, 0, leg + s * 0.75, -s * (bird ? 0.55 : 0.9)); put(R.tail, cap(0.5, 3), bird ? light : m, [0, s * 0.35, -s * 0.25], [bird ? 0.16 : 0.09, s * 0.24, 0.09], [-0.65, 0, 0]);
  R.hand = pivot(H, 0, 0.1, hs * 0.6); R.height = leg + s * 2; R.headY = leg + s * 0.9 + hs * 0.35;
}

export function object(R, body, p) {
  const b = p.userData.box, sz = b.getSize(new THREE.Vector3()), k = 1.25 / Math.max(sz.y, sz.x * 0.9); p.scale.setScalar(k);
  R.head = pivot(body, 0, 0.42, 0); p.position.set(-(b.min.x + b.max.x) / 2 * k, -b.min.y * k, -(b.min.z + b.max.z) / 2 * k); R.head.add(p);
  const w = sz.x * k, h = sz.y * k, d = sz.z * k, fs = Math.min(w * 1.02, h * 0.8);
  // Benda gelap memakai garis wajah putih agar terbaca.
  let lum = 0, n = 0; p.traverse(o => { const a = o.geometry?.attributes.color; if (a) { const m = Math.min(a.count, 600); for (let i = 0; i < m; i++) { lum += a.getX(i) * 0.21 + a.getY(i) * 0.72 + a.getZ(i) * 0.07; n++; } } }); const dark = n && lum / n < 0.09;
  const fr = pivot(R.head, 0, 0, d / 2 + 0.015); R.setFace = faceRig(fr, { y: h * 0.54, size: fs, surf: () => 0, lid: glossMat('#e9e4ee'), ...(dark ? { ink: '#ffffff', brow: '#ffffff', blush: false } : {}) });
  const ink = glossMat('#26222d'), glove = clothMat('#ffffff'); R.joint = {};
  for (const s of [-1, 1]) {
    const n = s < 0 ? '_l' : '_r', A = R.parts['arm' + n] = pivot(body, s * (w / 2 + 0.02), 0.42 + h * 0.45, 0); put(A, cap(0.04, 0.2), ink, [0, -0.12, 0]);
    const E = R.joint['arm' + n] = pivot(A, 0, -0.24, 0); put(E, cap(0.04, 0.18), ink, [0, -0.1, 0]); put(E, ball(), glove, [0, -0.27, 0], [0.095, 0.1, 0.09]); put(E, cap(0.035, 0.05), glove, [-s * 0.07, -0.22, 0.05], 1, [-0.5, 0, s * 0.6]); for (let i = 0; i < 3; i++) put(E, cap(0.034, 0.05), glove, [(i - 1) * 0.055, -0.36, 0], 1, [0, 0, (i - 1) * 0.2]);
    if (s > 0) R.hand = pivot(E, 0, -0.32, 0.05);
    const L = R.parts['leg' + n] = pivot(body, s * Math.min(0.2, w * 0.25), 0.46, 0); put(L, cap(0.045, 0.14), ink, [0, -0.09, 0]); const K = R.joint['leg' + n] = pivot(L, 0, -0.19, 0); put(K, cap(0.045, 0.12), ink, [0, -0.09, 0]); put(K, ball(), glossMat('#e2413b'), [0, -0.21, 0.06], [0.11, 0.075, 0.17]); put(K, geo('sole2', () => blobGeo([0.115, 0.025, 0.175])), glossMat('#ffffff'), [0, -0.255, 0.06]);
  }
  R.height = 0.42 + h; R.headY = 0.42 + h * 0.54;
}

// ---------- pasca-proses ----------
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
export class Post {
  constructor(renderer, W, H) {
    this.r = renderer; const HF = THREE.HalfFloatType, rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.round(w), Math.round(h), { type: HF, depthBuffer: false, ...o });
    this.main = rt(W, H, { samples: 4, depthBuffer: true, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType) });
    this.ao = rt(W / 2, H / 2); this.lit = rt(W, H); this.b1 = rt(W / 4, H / 4); this.b2 = rt(W / 4, H / 4);
    this.cam = new THREE.Camera(); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.sc = new THREE.Scene(); this.sc.add(this.quad);
    const mk = (fs, u) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { value: v }])), depthTest: false, depthWrite: false });
    const POS = 'uniform sampler2D tD; uniform mat4 pInv; varying vec2 vUv; vec3 P(vec2 u){ vec4 q = pInv * vec4(vec3(u, texture2D(tD, u).x) * 2. - 1., 1.); return q.xyz / q.w; }';
    this.mAO = mk(`${POS} uniform mat4 proj; uniform vec2 px; void main(){
      if (texture2D(tD, vUv).x > .99999) { gl_FragColor = vec4(1.); return; }
      vec3 p = P(vUv), l = p - P(vUv - vec2(px.x, 0.)), r = P(vUv + vec2(px.x, 0.)) - p, d = p - P(vUv - vec2(0., px.y)), u = P(vUv + vec2(0., px.y)) - p;
      vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
      vec2 f = mod(gl_FragCoord.xy, 4.); float rot = (f.x + f.y * 4.) * .3927, R = clamp(-p.z * .075, .16, 1.1), o = 0.;
      for (int i = 0; i < 16; i++) { float k = (float(i) + .5) / 16., a = float(i) * 2.39996 + rot; float z = 1. - k * .92, s = sqrt(1. - z * z);
        vec3 t = abs(n.y) < .9 ? normalize(cross(n, vec3(0., 1., 0.))) : normalize(cross(n, vec3(1., 0., 0.))), b = cross(n, t);
        vec3 q = p + n * .008 * -p.z * .3 + (t * cos(a) * s + b * sin(a) * s + n * z) * R * (.12 + .88 * fract(k * 7.3 + .1));
        vec4 c = proj * vec4(q, 1.); vec2 uv = c.xy / c.w * .5 + .5; float sz = P(uv).z; o += step(q.z + .006 * R, sz) * smoothstep(0., 1., R / max(abs(p.z - sz), 1e-3)); }
      gl_FragColor = vec4(vec3(pow(1. - o / 16., 1.5)), 1.); }`, { tD: this.main.depthTexture, pInv: new THREE.Matrix4(), proj: new THREE.Matrix4(), px: new THREE.Vector2(1 / W, 1 / H) });
    this.mLit = mk(`${POS} uniform sampler2D tC, tA; uniform vec2 px; uniform float ink; float dz(vec2 u){ return texture2D(tD, u).x; } void main(){ float z = P(vUv).z, a = 0., w = 0.;
      for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) { vec2 u = vUv + (vec2(float(i), float(j)) - 1.5) * px * 2.; float k = 1. / (.02 + abs(P(u).z - z)); a += texture2D(tA, u).x * k; w += k; }
      a /= w; a = mix(a, 1., smoothstep(25., 60., -z)); vec3 c = texture2D(tC, vUv).rgb;
      if (ink > 0.) { a = 1.; float d0 = dz(vUv), e = 0.; for (int i = 0; i < 4; i++) { float q = float(i) * .7854; vec2 o = vec2(cos(q), sin(q)) * px * ink; float d1 = dz(vUv + o), d2 = dz(vUv - o); e = max(e, abs(d1 + d2 - 2. * d0) / (1.0005 - min(d0, min(d1, d2)))); } // bidang datar selalu nol, jadi hanya tepi bentuk yang bergaris
        c = mix(c, c * vec3(.16, .11, .2), smoothstep(.012, .035, e) * mix(1., .25, smoothstep(8., 45., -z)) * step(-z, 100.)); }
      gl_FragColor = vec4(min(c, vec3(8.)) * mix(vec3(.20, .15, .26), vec3(1.), a), min(-z, 500.)); }`, { tD: this.main.depthTexture, tC: this.main.texture, tA: this.ao.texture, pInv: new THREE.Matrix4(), px: this.mAO.uniforms.px.value, ink: 0 });
    this.mBlur = mk(`uniform sampler2D t; uniform vec2 d; uniform float th; varying vec2 vUv; void main(){ vec3 c = vec3(0.); float w = 0.; for (int i = -8; i <= 8; i++) { float k = exp(-float(i * i) / 26.); vec3 s = texture2D(t, vUv + d * float(i)).rgb; if (th > 0.) s *= smoothstep(th, th + .5, max(s.r, max(s.g, s.b))); c += s * k; w += k; } gl_FragColor = vec4(c / w, 1.); }`, { t: null, d: new THREE.Vector2(), th: 0 });
    this.mOut = mk(`uniform sampler2D t, tB; uniform vec2 px; uniform float focus, dof; varying vec2 vUv;
      float coc(float z){ return clamp((z - focus * 1.18) / focus, 0., 1.) * dof; }
      void main(){ vec4 c0 = texture2D(t, vUv); float R = coc(c0.a); vec3 c = c0.rgb; float w = 1.;
      if (R > .4) for (int i = 1; i < 40; i++) { float r = sqrt(float(i) / 40.) * R, a = float(i) * 2.39996; vec4 s = texture2D(t, vUv + vec2(cos(a), sin(a)) * r * px); float k = smoothstep(r - 1.5, r + .5, coc(s.a)); c += s.rgb * k; w += k; }
      c = c / w + texture2D(tB, vUv).rgb * .22; float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, 1.06); c = mix(c, c * vec3(1.03, 1., .96), smoothstep(.2, .9, l));
      gl_FragColor = vec4(max(c, 0.), 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`, { t: this.lit.texture, tB: this.b1.texture, px: new THREE.Vector2(1 / W, 1 / H), focus: 5, dof: 0 }); this.W = W;
  }
  pass(m, to) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.sc, this.cam); }
  render(scene, cam, focus, dof) {
    const r = this.r; r.setRenderTarget(this.main); r.render(scene, cam); const auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    for (const m of [this.mAO, this.mLit]) m.uniforms.pInv.value.copy(cam.projectionMatrixInverse); this.mAO.uniforms.proj.value.copy(cam.projectionMatrix);
    this.pass(this.mAO, this.ao); this.pass(this.mLit, this.lit);
    const b = this.mBlur.uniforms, q = 4 / this.W, qy = 1 / this.b1.height; b.t.value = this.lit.texture; b.th.value = 1.0; b.d.value.set(q * 1.4, 0); this.pass(this.mBlur, this.b2); b.t.value = this.b2.texture; b.th.value = 0; b.d.value.set(0, qy * 1.4); this.pass(this.mBlur, this.b1);
    this.mOut.uniforms.focus.value = focus; this.mOut.uniforms.dof.value = dof * this.W / 1080; this.pass(this.mOut, null); r.shadowMap.autoUpdate = auto;
  }
}
