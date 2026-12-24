// Gaya anime: cel-shading, tokoh berproporsi anime, langit lukis, dan simbol emosi komik.
import * as THREE from 'three';
import { put, pivot, faceRig, clothMat, skinMat, hairMat, glossMat, shade, hats } from '/v/look.js';
const D = Math.PI / 180, G = {}; const geo = (k, f) => (G[k] ??= f());
const ball = () => geo('ball', () => new THREE.SphereGeometry(1, 28, 20));

// ---------- cel-shading ----------
const ramp = (() => { const n = 64, a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = i < 34 ? 0 : i < 36 ? 130 : 255; const t = new THREE.DataTexture(a, n, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const cels = new WeakMap();
function cel(m) {
  if (!m.isMeshStandardMaterial) return m; if (cels.has(m)) return cels.get(m);
  const t = new THREE.MeshToonMaterial({ color: m.color, map: m.map, vertexColors: m.vertexColors, transparent: m.transparent, opacity: m.opacity, side: m.side, depthWrite: m.depthWrite, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, gradientMap: ramp });
  if (m.userData.hair) t.onBeforeCompile = s => { // pita kilau bergerigi khas rambut anime
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float hb = normal.y + .05 * sin(normal.x * 38.); outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.5 + vec3(.16, .17, .24), step(.5, hb) * step(hb, .66) * .85);\n#include <opaque_fragment>');
  };
  if (m.userData.skin) { t.emissive.copy(m.color); t.emissiveIntensity = 0.16; }
  cels.set(m, t); return t;
}
export const toonify = scene => scene.traverse(o => { if (o.material && !Array.isArray(o.material)) o.material = cel(o.material); });

export const LIGHT = {
  day: { top: '#1f78e6', mid: '#58b4fb', low: '#c9f0ff', fog: '#bfe6ff', cloud: ['#ffffff', '#cfe0fb', '#a9c3ef'], sun: '#fff4dc', sunI: 1.9, amb: '#cfc8ff', ambI: 2.3, dir: [4, 9, 11] },
  sunset: { top: '#3d3a94', mid: '#e0628c', low: '#ffd08a', fog: '#ffb08a', cloud: ['#ffe0b0', '#f58f8f', '#a75a9c'], sun: '#ffcf9a', sunI: 1.9, amb: '#d2b4f0', ambI: 2.35, dir: [-5, 7, 11] },
  night: { top: '#070b2e', mid: '#1c2f7c', low: '#4a6cc4', fog: '#30479a', cloud: ['#6f88d6', '#3d55a8', '#2a3c86'], sun: '#c6d6ff', sunI: 1.5, amb: '#8f9cf0', ambI: 1.9, dir: [4, 9, 10] },
};
// Kubah langit bergambar awan kumulus bertumpuk.
export function skyDome(L, rand, time, clouds) {
  const W = 4096, H = 2048, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, L.top); g.addColorStop(0.55, L.mid); g.addColorStop(0.86, L.low); g.addColorStop(1, L.low); x.fillStyle = g; x.fillRect(0, 0, W, H);
  if (time === 'night') for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(255,255,255,${0.3 + rand() * 0.7})`; const r = rand() * rand() * 2.6 + 0.5; x.beginPath(); x.arc(rand() * W, rand() * H * 0.8, r, 0, 7); x.fill(); }
  if (clouds) for (let k = 0; k < 9; k++) {
    const cx = (k + rand() * 0.6) / 9 * W, w = 80 + rand() * 90, h = 170 + rand() * 330, base = H * (0.8 + rand() * 0.05), puffs = [];
    for (let i = 0; i < 70; i++) { const v = rand(), u = (rand() * 2 - 1) * (1 - v * 0.72); puffs.push([cx + u * w, base - v * h, (30 + rand() * 38) * (1.15 - v * 0.5)]); }
    puffs.sort((a, b) => a[1] - b[1]);
    for (const [col, dx, dy, s] of [[L.cloud[2], 14, 18, 1], [L.cloud[1], 0, 0, 1], [L.cloud[0], -15, -20, 0.88]]) { x.fillStyle = col; for (const o of [-W, 0, W]) { x.beginPath(); x.ellipse(cx + o + dx, base + dy, w * 0.86 * s, h * 0.62 * s, 0, 0, 7); x.fill(); } for (const [px, py, r] of puffs) for (const o of [-W, 0, W]) { if (px + o < -140 || px + o > W + 140) continue; x.beginPath(); x.arc(px + o + dx, py + dy, r * s, 0, 7); x.fill(); } }
    const f = x.createLinearGradient(0, base - 90, 0, base + 110); f.addColorStop(0, L.low + '00'); f.addColorStop(1, L.low); x.fillStyle = f; for (const o of [-W, 0, W]) x.fillRect(cx + o - w - 130, base - 90, w * 2 + 260, 230);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 4; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(125, 125, 130, 48, 1, true), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false })); m.position.y = 52; return m;
}

// ---------- tokoh ----------
const S = [0.262, 0.315, 0.268], taper = y => (y < 0 ? 1 - 0.46 * Math.pow(Math.min(1, -y / S[1]), 1.7) : 1);
const surf = (x, y) => { const k = taper(y); return S[2] * k * Math.sqrt(Math.max(0.03, 1 - (x / (S[0] * k)) ** 2 - (y / S[1]) ** 2)); };
const headGeo = () => geo('head', () => { const g = new THREE.SphereGeometry(1, 48, 36), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) * S[1], k = taper(y); p.setXYZ(i, p.getX(i) * S[0] * k, y, p.getZ(i) * S[2] * k); } g.computeVertexNormals(); return g; });
const capGeo = (dir, open, k) => geo(`cap${dir}|${open}|${k}`, () => { const g = new THREE.SphereGeometry(1, 48, 28, 0, Math.PI * 2, open, Math.PI - open), uv = g.attributes.uv; g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir).normalize())); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const e = 0.93 + (k - 0.93) * Math.sin(Math.min(1, (1 - uv.getY(i)) * 4) * Math.PI / 2); p.setXYZ(i, p.getX(i) * S[0] * e, p.getY(i) * S[1] * e, p.getZ(i) * S[2] * e); } g.computeVertexNormals(); return g; });
// Helai rambut meruncing dan melengkung; pangkal di titik nol, ujung ke +y.
const tuft = (bend = 0.25) => geo('tuft' + bend, () => { const g = new THREE.ConeGeometry(0.5, 1, 14, 8), p = g.attributes.position; g.translate(0, 0.5, 0); for (let i = 0; i < p.count; i++) { const y = p.getY(i), f = Math.sqrt(Math.max(0, 1 - y)) / Math.max(1e-3, 1 - y); const w = y > 0.999 ? 0 : Math.min(f, 2.2); p.setXYZ(i, p.getX(i) * w, y, p.getZ(i) * w + bend * y * y); } g.computeVertexNormals(); return g; });
const tube = (r0, r1, l) => geo(`t${r0}|${r1}|${l}`, () => { const g = new THREE.CylinderGeometry(r0, r1, l, 20); g.translate(0, -l / 2, 0); return g; });

export function animeHuman(R, body, c, pick, propHat) {
  const mark = (m, k) => { m.userData[k] = true; return m; };
  const skin = mark(skinMat(c.skin || pick(['#ffe0c8', '#f7cfae', '#e3ab80', '#b67a52'])), 'skin'), coatC = c.shirt || pick(['#27325e', '#b3323a', '#2e6b57', '#5a3b86', '#d98a2b']);
  const coat = clothMat(coatC), trim = clothMat(shade(coatC, 0.62)), white = clothMat('#ffffff'), pants = clothMat(c.pants || pick(['#262b40', '#3b3f55', '#4a3f3a'])), hs = c.hair || 'short', hairC = c.hair_color || (hs === 'hijab' ? '#f1e8ee' : pick(['#2a2440', '#4b2f2a', '#1f2f4f', '#8a4a2a']));
  const HIP = 0.98, SH = 1.55;
  // badan: kemeja putih di dalam jaket terbuka
  const lathe = (k, pts) => geo(k, () => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), 32));
  put(body, lathe('torso', [[0, -0.02], [0.17, -0.02], [0.18, 0.1], [0.165, 0.24], [0.195, 0.44], [0.2, 0.54], [0.15, 0.63], [0.07, 0.68], [0, 0.69]]), white, [0, HIP, 0], [1, 1, 0.68]);
  put(body, geo('coat', () => new THREE.LatheGeometry([[0.215, -0.12], [0.2, 0.08], [0.185, 0.24], [0.215, 0.44], [0.222, 0.55], [0.17, 0.645], [0.1, 0.68]].map(p => new THREE.Vector2(...p)), 32, 0.32, Math.PI * 2 - 0.64)), coat, [0, HIP, 0], [1.04, 1, 0.74]).material.side = THREE.DoubleSide;
  for (const s of [-1, 1]) put(body, geo('lapel', () => new THREE.BoxGeometry(0.055, 0.2, 0.02)), trim, [s * 0.07, HIP + 0.53, 0.135], 1, [-0.28, 0, s * 0.33]);
  put(body, geo('tie', () => { const g = new THREE.ConeGeometry(0.045, 0.3, 4); g.rotateX(Math.PI); return g; }), clothMat(c.pants && c.shirt === c.pants ? '#d23b45' : shade(coatC, 1.25)), [0, HIP + 0.45, 0.137], [1, 1, 0.3], [-0.06, 0, 0]);
  put(body, tube(0.062, 0.07, 0.16), skin, [0, 1.76, 0]); put(body, ball(), pants, [0, HIP - 0.02, 0], [0.18, 0.11, 0.13]);
  // kepala
  const H = R.head = pivot(body, 0, 1.68, 0), cy = 0.3; put(H, headGeo(), skin, [0, cy, 0]);
  for (const s of [-1, 1]) if (hs !== 'hijab') put(H, ball(), skin, [s * 0.262, cy - 0.03, -0.01], [0.022, 0.058, 0.04], [0, 0, s * -0.15]);
  R.setFace = faceRig(H, { y: cy + 0.015, size: 0.5, surf: (x, y) => surf(x, y + 0.015) + 0.002, lid: skin, brow: hs === 'hijab' ? '#33221c' : shade(hairC, 0.75), anime: true });
  R.parts.nose = put(H, geo('nose', () => new THREE.ConeGeometry(0.02, 0.05, 4)), skin, [0, cy - 0.04, surf(0, -0.04) + 0.005], 1, [0.5, 0, 0]);
  // rambut
  const h = R.parts.hair = pivot(H, 0, cy, 0), hm = hs === 'hijab' ? clothMat(hairC) : mark(hairMat(hairC), 'hair'), hat = c.hat && c.hat !== 'none', V = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const lock = (p, dir, len, w, bend = 0.25, flat = 0.55) => { const m = put(h, tuft(bend), hm, p, [w, len, w * flat]); const y = V.set(...dir).normalize().clone(), out = new THREE.Vector3(...p).setY(0).normalize(), z = out.sub(y.clone().multiplyScalar(out.dot(y))).normalize(); if (z.lengthSq() < 0.1) z.set(0, 0, 1); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z)); return m; };
  const bangs = (len, n = 7) => { for (let i = 0; i < n; i++) { const u = (i / (n - 1)) * 2 - 1, a = u * 1.15, side = Math.abs(u) > 0.8; lock([Math.sin(a) * 0.235, 0.235 - Math.abs(u) * 0.05, Math.cos(a) * 0.215], [u * 0.45 + (i % 2 ? 0.16 : -0.1), -1, 0.28], side ? len * 1.9 : len * (0.85 + (i % 3) * 0.16), 0.125, 0.05); } };
  if (['short', 'long', 'bun', 'spiky', 'afro'].includes(hs)) { put(h, capGeo([0, -0.42, 1], 1.18, 1.13), hm); bangs(hs === 'spiky' ? 0.14 : 0.125); }
  if (hs === 'spiky' || hs === 'afro') { const n = hat ? 0 : 26; for (let i = 0; i < n; i++) { const e = 0.12 + 1.45 * ((i % 13) / 12), a = i * 2.39996, y = Math.cos(e), q = Math.sin(e), z = Math.sin(a) * q; if (z > 0.55) continue; const x = Math.cos(a) * q; lock([x * 0.23, y * 0.27, z * 0.23], [x * 1.0, y + 0.55, z - 0.35], 0.3 + (i % 4) * 0.045, 0.2, 0.18, 0.8); } }
  if (hs === 'short' && !hat) for (let i = 0; i < 15; i++) { const a = Math.PI + (i / 14) * Math.PI, x = Math.cos(a), z = Math.sin(a); lock([x * 0.25, -0.02 - (i % 2) * 0.05, z * 0.25], [x * 0.35, -1, z * 0.3], 0.2 + (i % 3) * 0.03, 0.15, 0.1); if (i < 5) lock([(i - 2) * 0.07, 0.3, -0.03], [(i - 2) * 0.5, 0.75, 0.35 - (i % 2) * 0.7], 0.15, 0.13, 0.3); }
  if (hs === 'long' || hs === 'bun') { const n = 13, L = hs === 'long' ? 0.8 : 0.2; for (let i = 0; i < n; i++) { const a = Math.PI * (0.98 + (i / (n - 1)) * 1.04), x = Math.cos(a), z = Math.sin(a); lock([x * 0.235, 0.1, z * 0.235], [x * 0.2, -1, z * 0.22], L * (0.9 + (i % 3) * 0.1), 0.2, 0.06, 0.6); } if (hs === 'bun' && !hat) { put(h, ball(), hm, [0, 0.37, -0.1], [0.13, 0.12, 0.13]); put(h, geo('band', () => new THREE.TorusGeometry(0.085, 0.022, 8, 24)), trim, [0, 0.29, -0.08], 1, [75 * D, 0, 0]); } }
  if (hs === 'hijab') { put(h, capGeo([0, -0.05, 1], 0.92, 1.2), hm).material.side = THREE.DoubleSide; put(h, lathe('drape', [[0.1, 0.16], [0.17, 0.08], [0.25, -0.06], [0.3, -0.24], [0.28, -0.27]]), hm, [0, -0.3, 0], [1, 1, 0.82]); }
  const T = R.parts.hat = pivot(H, 0, cy + 0.27, -0.01); T.scale.setScalar(0.7); hats(T, c, propHat);
  // lengan & kaki jenjang
  R.joint = {};
  for (const s of [-1, 1]) {
    const n = s < 0 ? '_l' : '_r', A = R.parts['arm' + n] = pivot(body, s * 0.235, SH, 0); put(A, ball(), coat, [0, 0, 0], [0.078, 0.075, 0.08]); put(A, tube(0.074, 0.062, 0.31), coat, [0, 0, 0], 1, [0, 0, s * 0.05]);
    const E = R.joint['arm' + n] = pivot(A, s * 0.015, -0.31, 0); put(E, ball(), coat, [0, 0, 0], 0.062); put(E, tube(0.062, 0.066, 0.25), coat); put(E, tube(0.069, 0.069, 0.035), trim, [0, -0.22, 0]);
    const W = pivot(E, 0, -0.27, 0); put(W, ball(), skin, [0, -0.045, 0], [0.034, 0.062, 0.05]); for (let i = 0; i < 4; i++) put(W, geo('finger', () => new THREE.CapsuleGeometry(0.0125, 0.055, 4, 8)), skin, [0, -0.115 + Math.abs(i - 1.4) * 0.008, (i - 1.5) * 0.024], 1, [(i - 1.5) * -0.08, 0, -s * 0.12]); put(W, geo('finger', () => 0), skin, [-s * 0.02, -0.055, 0.05], 1, [-0.7, 0, 0]);
    if (s > 0) R.hand = pivot(W, 0, -0.1, 0.03);
    const L = R.parts['leg' + n] = pivot(body, s * 0.095, HIP - 0.04, 0); put(L, ball(), pants, [0, 0, 0], [0.095, 0.09, 0.1]); put(L, tube(0.095, 0.073, 0.43), pants);
    const K = R.joint['leg' + n] = pivot(L, 0, -0.43, 0); put(K, ball(), pants, [0, 0, 0], 0.073); put(K, tube(0.073, 0.07, 0.4), pants);
    put(K, ball(), glossMat(c.shoes || '#f7f7fb'), [0, -0.435, 0.05], [0.066, 0.055, 0.135]); put(K, geo('sole', () => new THREE.BoxGeometry(0.115, 0.03, 0.25)), glossMat('#c8413f'), [0, -0.483, 0.05]);
  }
  R.height = 2.3; R.headY = 1.95; R.tight = 0.72; R.sit = 0.42;
}

// ---------- efek ----------
export function auraMesh(color = '#ffd23f') {
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, k: { value: 0 }, c: { value: new THREE.Color(color) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(0., 0., 0., 1.); p.xy += position.xy; p.z -= .95; p.xy *= 1.12; gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec2 vUv; uniform float t, k; uniform vec3 c;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1., 1.)), f.x), f.y); }
      void main(){ vec2 p = vec2(vUv.x * 2. - 1., vUv.y); float y = p.y, tongue = n(vec2(p.x * 5., y * 3. - t * 5.)) * .55 + n(vec2(p.x * 11., y * 6. - t * 9.)) * .3;
      float w = (.62 + .1 * sin(y * 5.)) * pow(max(0., 1. - y), .55) * (.62 + tongue) * smoothstep(-.02, .08, y) * k, d = w - abs(p.x);
      if (d < 0.) discard; vec3 col = d < .05 ? c * .75 : d < .15 ? c * 1.25 : mix(c, vec3(1.), .45) * 1.25; float a = d < .05 ? .95 : d < .15 ? .85 : .34; gl_FragColor = vec4(col, a * smoothstep(.02, .3, y));
      #include <colorspace_fragment>
      }` });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 3.5).translate(0, 1.62, 0), mat); m.frustumCulled = false; return m;
}

// Simbol emosi komik: menggantikan mata sebagai penanda perasaan.
export function emote(c, ex, x, y, s, t) {
  const pulse = 1 + 0.1 * Math.sin(Math.floor(t * 12) / 12 * 16); c.save(); c.lineCap = c.lineJoin = 'round';
  if (ex === 'angry') { c.translate(x + s * 0.88, y - s * 0.78); c.scale(pulse, pulse); c.rotate(0.15); for (const [w, col] of [[0.2, '#ffffff'], [0.1, '#e3202f']]) { c.lineWidth = s * w; c.strokeStyle = col; for (let i = 0; i < 4; i++) { c.save(); c.rotate(i * Math.PI / 2); c.beginPath(); c.moveTo(s * 0.07, s * 0.27); c.quadraticCurveTo(s * 0.08, s * 0.08, s * 0.27, s * 0.07); c.stroke(); c.restore(); } } }
  else if (ex === 'scared' || ex === 'shock') { const fall = (t * 0.9) % 1; c.translate(x + s * 0.7, y - s * 0.45 + fall * s * 0.3); c.globalAlpha = 1 - fall * 0.5; c.beginPath(); c.moveTo(0, -s * 0.27); c.quadraticCurveTo(s * 0.2, s * 0.06, 0, s * 0.13); c.quadraticCurveTo(-s * 0.2, s * 0.06, 0, -s * 0.27); c.fillStyle = '#8fdcff'; c.strokeStyle = '#1b2a4a'; c.lineWidth = s * 0.045; c.fill(); c.stroke(); }
  else if (ex === 'happy' || ex === 'love') { for (let i = 0; i < 3; i++) { const k = Math.max(0, Math.sin(t * 6 + i * 2.1)) * s * (0.2 - i * 0.03), px = x + [-0.85, 0.85, 0.62][i] * s, py = y + [-0.5, -0.25, -0.85][i] * s; if (k < 2) continue; c.beginPath(); for (let j = 0; j < 8; j++) { const r = j % 2 ? k * 0.26 : k, a = j * Math.PI / 4; c.lineTo(px + Math.sin(a) * r, py + Math.cos(a) * r); } c.closePath(); c.fillStyle = ex === 'love' ? '#ff5c8a' : '#ffe35c'; c.strokeStyle = '#ffffff'; c.lineWidth = s * 0.05; c.stroke(); c.fill(); } }
  c.restore();
}
