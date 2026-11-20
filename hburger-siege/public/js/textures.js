// Textures procédurales (canvas) : béton, brique, crépi, bitume, carrelage, bois, etc.
import * as THREE from 'three';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function canvas(n) { const c = document.createElement('canvas'); c.width = c.height = n; return c; }
function noise(ctx, n, amt, r, alpha = 1, size = 1) {
  for (let i = 0; i < n; i++) {
    const v = (r() - 0.5) * amt;
    ctx.fillStyle = v > 0 ? `rgba(255,255,255,${Math.min(1, v / 255 * alpha)})` : `rgba(0,0,0,${Math.min(1, -v / 255 * alpha)})`;
    ctx.fillRect(r() * ctx.canvas.width, r() * ctx.canvas.height, size, size);
  }
}

const DRAW = {
  concrete(ctx, n, r) {
    ctx.fillStyle = '#8d8d8a'; ctx.fillRect(0, 0, n, n);
    noise(ctx, 9000, 60, r, 1, 2); noise(ctx, 1500, 90, r, 1, 4);
    for (let i = 0; i < 14; i++) { const g = ctx.createRadialGradient(r() * n, r() * n, 2, r() * n, r() * n, 60 + r() * 80); g.addColorStop(0, 'rgba(60,60,55,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, n, n); }
    ctx.strokeStyle = 'rgba(40,40,40,0.35)'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, n, n);
  },
  brick(ctx, n, r) {
    ctx.fillStyle = '#6b3b2c'; ctx.fillRect(0, 0, n, n);
    const bw = n / 4, bh = n / 12;
    for (let y = 0; y < 12; y++) for (let x = -1; x < 5; x++) {
      const off = (y % 2) * bw / 2; const l = 38 + r() * 22; const hue = 12 + r() * 10;
      ctx.fillStyle = `hsl(${hue},${40 + r() * 15}%,${l}%)`; ctx.fillRect(x * bw + off + 2, y * bh + 2, bw - 4, bh - 4);
    }
    noise(ctx, 6000, 50, r, 1, 2);
  },
  plaster(ctx, n, r) { ctx.fillStyle = '#d6c9b0'; ctx.fillRect(0, 0, n, n); noise(ctx, 14000, 44, r, 1, 2); noise(ctx, 400, 60, r, 1, 6); for (let i = 0; i < 6; i++) { const g = ctx.createLinearGradient(0, r() * n, 0, n); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(70,60,40,0.10)'); ctx.fillStyle = g; ctx.fillRect(r() * n, 0, 40 + r() * 60, n); } },
  plaster2(ctx, n, r) { ctx.fillStyle = '#cfd3d6'; ctx.fillRect(0, 0, n, n); noise(ctx, 14000, 36, r, 1, 2); },
  facade(ctx, n, r) { // un module : 1 étage, 1 travée
    ctx.fillStyle = '#d9d2c3'; ctx.fillRect(0, 0, n, n); noise(ctx, 9000, 34, r, 1, 2);
    ctx.fillStyle = '#2b3646'; const ww = n * 0.42, wh = n * 0.52, wx = n * 0.29, wy = n * 0.2;
    ctx.fillRect(wx, wy, ww, wh);
    const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh); g.addColorStop(0, 'rgba(140,180,220,0.55)'); g.addColorStop(0.5, 'rgba(30,40,60,0.1)'); g.addColorStop(1, 'rgba(120,160,200,0.35)'); ctx.fillStyle = g; ctx.fillRect(wx, wy, ww, wh);
    ctx.strokeStyle = '#eee'; ctx.lineWidth = 6; ctx.strokeRect(wx, wy, ww, wh); ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, n - 10, n, 10); ctx.fillStyle = '#b8b2a4'; ctx.fillRect(wx - 8, wy + wh, ww + 16, 8);
  },
  asphalt(ctx, n, r) { ctx.fillStyle = '#2d2f33'; ctx.fillRect(0, 0, n, n); noise(ctx, 26000, 80, r, 1, 1); noise(ctx, 1500, 100, r, 1, 3); },
  paving(ctx, n, r) {
    ctx.fillStyle = '#a7a59d'; ctx.fillRect(0, 0, n, n);
    const s = n / 4;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const l = 62 + r() * 10; ctx.fillStyle = `hsl(40,6%,${l}%)`; ctx.fillRect(x * s + 2, y * s + 2, s - 4, s - 4); }
    noise(ctx, 9000, 40, r, 1, 2);
  },
  grass(ctx, n, r) { ctx.fillStyle = '#4c7a38'; ctx.fillRect(0, 0, n, n); for (let i = 0; i < 9000; i++) { ctx.fillStyle = `hsl(${85 + r() * 30},${40 + r() * 20}%,${22 + r() * 22}%)`; ctx.fillRect(r() * n, r() * n, 2, 4); } },
  tile(ctx, n, r) {
    ctx.fillStyle = '#c9c9c4'; ctx.fillRect(0, 0, n, n); const s = n / 4;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { ctx.fillStyle = ((x + y) & 1) ? '#e4e3de' : '#bdbdb8'; ctx.fillRect(x * s + 2, y * s + 2, s - 4, s - 4); }
    noise(ctx, 3000, 30, r, 1, 2);
  },
  tile2(ctx, n, r) {
    ctx.fillStyle = '#999'; ctx.fillRect(0, 0, n, n); const s = n / 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const l = 62 + r() * 8; ctx.fillStyle = `hsl(28,28%,${l}%)`; ctx.fillRect(x * s + 1.5, y * s + 1.5, s - 3, s - 3); }
  },
  wood(ctx, n, r) {
    ctx.fillStyle = '#7b5535'; ctx.fillRect(0, 0, n, n); const pw = n / 6;
    for (let i = 0; i < 6; i++) { const l = 30 + r() * 12; ctx.fillStyle = `hsl(28,45%,${l}%)`; ctx.fillRect(i * pw + 1, 0, pw - 2, n); for (let k = 0; k < 60; k++) { ctx.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.1})`; ctx.fillRect(i * pw + r() * pw, r() * n, 1, 8 + r() * 40); } }
  },
  plank(ctx, n, r) {
    ctx.fillStyle = '#5a3d24'; ctx.fillRect(0, 0, n, n); const ph = n / 4;
    for (let i = 0; i < 4; i++) { const l = 26 + r() * 10; ctx.fillStyle = `hsl(30,40%,${l}%)`; ctx.fillRect(0, i * ph + 3, n, ph - 6); for (let k = 0; k < 50; k++) { ctx.fillStyle = `rgba(0,0,0,${0.06 + r() * 0.1})`; ctx.fillRect(r() * n, i * ph + r() * ph, 10 + r() * 50, 1); } ctx.fillStyle = '#bbb'; ctx.fillRect(14, i * ph + ph / 2, 5, 5); ctx.fillRect(n - 20, i * ph + ph / 2, 5, 5); }
  },
  metal(ctx, n, r) { ctx.fillStyle = '#7d8288'; ctx.fillRect(0, 0, n, n); for (let i = 0; i < 400; i++) { ctx.fillStyle = `rgba(255,255,255,${r() * 0.08})`; ctx.fillRect(0, r() * n, n, 1); } noise(ctx, 3000, 30, r, 1, 1); },
  reinf(ctx, n, r) {
    ctx.fillStyle = '#4c5258'; ctx.fillRect(0, 0, n, n);
    const s = n / 2;
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { ctx.fillStyle = '#5b626a'; ctx.fillRect(x * s + 4, y * s + 4, s - 8, s - 8); ctx.fillStyle = '#9aa3ad'; for (const [dx, dy] of [[14, 14], [s - 18, 14], [14, s - 18], [s - 18, s - 18]]) { ctx.beginPath(); ctx.arc(x * s + dx, y * s + dy, 4, 0, 7); ctx.fill(); } }
    ctx.fillStyle = '#d7b315'; for (let i = 0; i < 8; i++) { ctx.save(); ctx.translate(i * n / 8, n - 18); ctx.rotate(-0.6); ctx.fillRect(0, 0, 14, 40); ctx.restore(); }
    noise(ctx, 3000, 36, r, 1, 1);
  },
  carpet(ctx, n, r) { ctx.fillStyle = '#4b5563'; ctx.fillRect(0, 0, n, n); noise(ctx, 30000, 50, r, 1, 1); },
  stair(ctx, n, r) { ctx.fillStyle = '#9b9a95'; ctx.fillRect(0, 0, n, n); noise(ctx, 9000, 50, r, 1, 2); },
  roof(ctx, n, r) { ctx.fillStyle = '#4e5156'; ctx.fillRect(0, 0, n, n); noise(ctx, 12000, 50, r, 1, 2); ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 3; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(i * n / 4, 0); ctx.lineTo(i * n / 4, n); ctx.stroke(); } },
};

// [taille m horizontale, taille m verticale, rugosité, métal]
export const MATS = {
  concrete: [3, 3, 0.95, 0], brick: [2, 2.0, 0.9, 0], plaster: [3, 3, 0.92, 0], plaster2: [3, 3, 0.92, 0], facade: [6, 3.2, 0.9, 0], asphalt: [4, 4, 0.95, 0],
  paving: [4, 4, 0.85, 0], grass: [4, 4, 1, 0], tile: [2, 2, 0.45, 0], tile2: [2, 2, 0.55, 0], wood: [2.4, 2.4, 0.7, 0], plank: [1.2, 1.2, 0.8, 0], metal: [2, 2, 0.45, 0.6],
  reinf: [1.5, 1.5, 0.55, 0.5], carpet: [2, 2, 1, 0], stair: [2, 2, 0.9, 0], roof: [4, 4, 0.9, 0],
};

export function makeTextures(size = 512) {
  const out = {}; let seed = 12345;
  for (const k of Object.keys(DRAW)) {
    const c = canvas(size), ctx = c.getContext('2d');
    DRAW[k](ctx, size, rng(seed += 77));
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    out[k] = t;
  }
  return out;
}

export function makeMaterials(tex, opts = {}) {
  const m = {};
  for (const k of Object.keys(MATS)) {
    const [, , rough, metal] = MATS[k];
    m[k] = new THREE.MeshStandardMaterial({ map: tex[k], roughness: rough, metalness: metal, bumpMap: tex[k], bumpScale: 1.2, vertexColors: true, envMapIntensity: 0.6 });
  }
  return m;
}

// Texture de texte néon
export function neonTexture(text, color = '#ff2a6d', w = 1024, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.font = `900 ${Math.floor(h * 0.62)}px "Arial Black", Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = color; ctx.shadowBlur = 40; ctx.fillStyle = color; ctx.fillText(text, w / 2, h / 2 + 4); ctx.fillText(text, w / 2, h / 2 + 4);
  ctx.shadowBlur = 8; ctx.lineWidth = 6; ctx.strokeStyle = '#fff'; ctx.strokeText(text, w / 2, h / 2 + 4);
  ctx.shadowBlur = 0; ctx.fillStyle = '#fff6'; ctx.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function smokeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.5, 'rgba(230,230,230,0.5)'); g.addColorStop(1, 'rgba(200,200,200,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,230,160,0.8)'); g.addColorStop(1, 'rgba(255,160,40,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
