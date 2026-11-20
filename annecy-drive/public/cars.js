// Annecy Drive - modèles 3D procéduraux détaillés des voitures (aucun asset externe).
// 1) Carrosserie "loftée" : sections transversales calculées le long de la voiture à partir de profils latéraux,
//    vue de dessus (arrondis, ailes bombées) et section (ligne d'épaules, rentré de caisse, pavillon).
// 2) Pièces "moulées" sur la carrosserie : chaque phare, feu, calandre, prise d'air, plaque, logo, joint de vitre,
//    ligne de porte… est un maillage plaqué sur la surface réelle (projection avant, arrière, latérale ou de dessus).
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const polyAt = (pts, z) => {
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (z <= pts[i][0]) { const a = pts[i - 1], b = pts[i]; return b[0] === a[0] ? b[1] : lerp(a[1], b[1], (z - a[0]) / (b[0] - a[0])); }
  return pts[pts.length - 1][1];
};
const catmull = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t, f = i => 0.5 * ((2 * p1[i]) + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3); return [f(0), f(1)]; };
const pip = (x, y, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
// normales NaN (triangles dégénérés) -> elles noirciraient tout l'écran avec le bloom
function fixNormals(g) { const n = g.attributes.normal; if (!n) return g; for (let i = 0; i < n.count; i++) { const x = n.getX(i), y = n.getY(i), z = n.getZ(i); if (!isFinite(x) || !isFinite(y) || !isFinite(z) || x * x + y * y + z * z < 1e-8) n.setXYZ(i, 0, 1, 0); } n.needsUpdate = true; return g; }
const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

// ------------------------------------------------------------------ formes 2D
function chaikin(pts, it = 2, closed = true) {
  let p = pts;
  for (let k = 0; k < it; k++) {
    const o = [], n = p.length; if (!closed) o.push(p[0]);
    for (let i = 0; i < (closed ? n : n - 1); i++) { const a = p[i], b = p[(i + 1) % n]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
    if (!closed) o.push(p[n - 1]); p = o;
  }
  return p;
}
const ell = (cx, cy, rx, ry = rx, n = 28) => { const o = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; o.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); } return o; };
const rr = (cx, cy, w, h, r = 0.02, n = 5) => {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4); const o = [], c = [[cx + w / 2 - r, cy + h / 2 - r, 0], [cx - w / 2 + r, cy + h / 2 - r, 1], [cx - w / 2 + r, cy - h / 2 + r, 2], [cx + w / 2 - r, cy - h / 2 + r, 3]];
  for (const [x, y, q] of c) for (let i = 0; i <= n; i++) { const a = (q + i / n) * Math.PI / 2; o.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
  return o;
};
const soft = (pts, it = 2) => chaikin(pts, it, true);
// décalage d'un polygone (positif = vers l'extérieur), suffisant pour des formes convexes ou peu concaves
function offsetPoly(p, d) {
  const s = Math.sign(area(p)) || 1, n = p.length, o = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n];
    let n1x = (b[1] - a[1]), n1y = -(b[0] - a[0]), n2x = (c[1] - b[1]), n2y = -(c[0] - b[0]);
    const l1 = Math.hypot(n1x, n1y) || 1, l2 = Math.hypot(n2x, n2y) || 1; n1x /= l1; n1y /= l1; n2x /= l2; n2y /= l2;
    let mx = n1x + n2x, my = n1y + n2y; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const k = 1 / Math.max(0.35, mx * n1x + my * n1y);
    o.push([b[0] + mx * d * k * s, b[1] + my * d * k * s]);
  }
  return o;
}
// polyligne -> bande fermée de largeur w (pour lignes de portes, bandeaux chromés, LED…)
function strip(line, w) {
  const L = [], R = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    L.push([line[i][0] - dy / l * w / 2, line[i][1] + dx / l * w / 2]); R.push([line[i][0] + dy / l * w / 2, line[i][1] - dx / l * w / 2]);
  }
  return L.concat(R.reverse());
}
const arc = (cx, cy, r, a0, a1, n = 18) => { const o = []; for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return o; };

// ------------------------------------------------------------------ textures procédurales
const texCache = new Map();
function canvasTex(key, w, h, draw, opts = {}) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); draw(x, w, h);
  const t = new THREE.CanvasTexture(c); if (!opts.data) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; texCache.set(key, t); return t;
}
const plateTex = text => canvasTex('plate' + text, 520, 112, (x) => {
  x.fillStyle = '#f6f4ec'; x.fillRect(0, 0, 520, 112); const band = (x0) => { x.fillStyle = '#1d3f9e'; x.fillRect(x0, 0, 46, 112); };
  band(0); band(474); x.fillStyle = '#fff'; x.font = '700 24px Arial'; x.textAlign = 'center'; x.fillText('F', 23, 98);
  x.fillStyle = '#ffd400'; for (let i = 0; i < 12; i++) { x.beginPath(); x.arc(23 + Math.cos(i / 12 * 6.28) * 12, 36 + Math.sin(i / 12 * 6.28) * 12, 2.2, 0, 7); x.fill(); }
  x.fillStyle = '#fff'; x.fillText('74', 497, 98); x.fillStyle = '#fff'; x.beginPath(); x.arc(497, 40, 13, 0, 7); x.fill();
  x.fillStyle = '#121212'; x.font = '700 82px "Arial Narrow", Arial, sans-serif'; x.textBaseline = 'middle'; x.fillText(text, 260, 60);
  x.strokeStyle = '#222'; x.lineWidth = 4; x.strokeRect(2, 2, 516, 108);
});
const grilleTex = (kind, bg = '#060708', fg = '#33363d') => canvasTex('gr' + kind + bg + fg, 256, 256, (x) => {
  x.fillStyle = bg; x.fillRect(0, 0, 256, 256); x.strokeStyle = fg; x.fillStyle = fg;
  if (kind === 'honey') { x.lineWidth = 3.2; const r = 10; for (let j = -1; j < 20; j++) for (let i = -1; i < 16; i++) { const cx = i * r * 1.732 + (j % 2 ? r * 0.866 : 0), cy = j * r * 1.5; x.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; k ? x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r) : x.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } x.closePath(); x.stroke(); } }
  else if (kind === 'mesh') { x.lineWidth = 4; for (let i = -256; i < 512; i += 18) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 256, 256); x.stroke(); x.beginPath(); x.moveTo(i + 256, 0); x.lineTo(i, 256); x.stroke(); } }
  else if (kind === 'slats') { for (let j = 0; j < 8; j++) { const g = x.createLinearGradient(0, j * 32 + 8, 0, j * 32 + 22); g.addColorStop(0, '#5a5e66'); g.addColorStop(1, fg); x.fillStyle = g; x.fillRect(0, j * 32 + 8, 256, 14); } }
  else if (kind === 'bars') { for (let j = 0; j < 4; j++) { const g = x.createLinearGradient(0, j * 64 + 20, 0, j * 64 + 40); g.addColorStop(0, '#e6e9ee'); g.addColorStop(1, '#6d7178'); x.fillStyle = g; x.fillRect(0, j * 64 + 20, 256, 20); } }
  else if (kind === 'dots') { for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { x.beginPath(); x.arc(i * 16 + (j % 2) * 8 + 4, j * 16 + 8, 4.5, 0, 7); x.fill(); } }
}, { repeat: true });
const logoTex = kind => canvasTex('logo' + kind, 256, 256, (x) => {
  x.clearRect(0, 0, 256, 256);
  const chrome = (x0, y0, x1, y1) => { const g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#9da3ab'); g.addColorStop(0.55, '#e8ebef'); g.addColorStop(1, '#6b7078'); return g; };
  x.lineCap = 'round'; x.lineJoin = 'round';
  if (kind === 'vw') { x.fillStyle = '#16325c'; x.beginPath(); x.arc(128, 128, 120, 0, 7); x.fill(); x.strokeStyle = chrome(0, 0, 256, 256); x.lineWidth = 14; x.beginPath(); x.arc(128, 128, 112, 0, 7); x.stroke(); x.lineWidth = 16; x.beginPath(); x.moveTo(62, 52); x.lineTo(128, 160); x.lineTo(194, 52); x.stroke(); x.beginPath(); x.moveTo(38, 110); x.lineTo(82, 210); x.lineTo(128, 140); x.lineTo(174, 210); x.lineTo(218, 110); x.stroke(); }
  else if (kind === 'nissan') { x.strokeStyle = chrome(0, 0, 256, 256); x.lineWidth = 16; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.stroke(); x.fillStyle = chrome(0, 90, 0, 166); x.fillRect(4, 98, 248, 60); x.fillStyle = '#1a1b1e'; x.font = '900 46px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('NISSAN', 128, 130); }
  else if (kind === 'mini') { x.fillStyle = chrome(0, 0, 256, 256); for (const s of [-1, 1]) { x.beginPath(); x.moveTo(128 + s * 40, 96); x.lineTo(128 + s * 126, 104); x.lineTo(128 + s * 96, 122); x.lineTo(128 + s * 120, 128); x.lineTo(128 + s * 88, 146); x.lineTo(128 + s * 106, 152); x.lineTo(128 + s * 40, 164); x.fill(); } x.beginPath(); x.arc(128, 130, 50, 0, 7); x.fill(); x.fillStyle = '#0c0c0e'; x.beginPath(); x.arc(128, 130, 42, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = '900 30px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('MINI', 128, 132); }
  else if (kind === 'renault') { x.strokeStyle = chrome(0, 0, 256, 256); x.lineWidth = 20; for (const k of [0, 1]) { x.beginPath(); const s = k ? 0.55 : 1; x.moveTo(128, 128 - 118 * s); x.lineTo(128 + 70 * s, 128); x.lineTo(128, 128 + 118 * s); x.lineTo(128 - 70 * s, 128); x.closePath(); x.stroke(); } }
  else if (kind === 'audi') { x.strokeStyle = chrome(0, 60, 0, 196); x.lineWidth = 11; for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(46 + i * 55, 128, 38, 0, 7); x.stroke(); } }
  else if (kind === 'rs7') { x.fillStyle = '#c4161c'; x.fillRect(10, 86, 140, 84); x.fillStyle = chrome(0, 80, 0, 180); x.font = 'italic 900 70px Arial'; x.textBaseline = 'middle'; x.fillText('RS', 22, 130); x.fillText('7', 168, 130); }
  else if (kind === 'nismo') { x.fillStyle = '#d6131a'; x.font = 'italic 900 74px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('NISMO', 128, 130); }
  else if (kind === 'z') { x.fillStyle = chrome(0, 0, 256, 256); x.font = 'italic 900 210px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('Z', 128, 136); }
  else if (kind === 'bose') { x.fillStyle = '#e6e8ec'; x.font = '900 86px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('BOSE', 128, 130); }
  else if (kind === 'quattro') { x.fillStyle = chrome(0, 100, 0, 160); x.font = 'italic 700 58px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('quattro', 128, 130); }
  else if (kind === 'polo') { x.fillStyle = chrome(0, 100, 0, 160); x.font = '700 80px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('Polo', 128, 130); }
  else if (kind === 'megane') { x.fillStyle = chrome(0, 100, 0, 160); x.font = '600 52px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('MEGANE', 128, 130); }
});
const unionJack = () => canvasTex('uj', 128, 256, (x) => {
  x.fillStyle = '#3a0306'; x.fillRect(0, 0, 128, 256); x.strokeStyle = '#ff2a2a'; x.lineWidth = 16;
  x.beginPath(); x.moveTo(0, 0); x.lineTo(128, 256); x.moveTo(128, 0); x.lineTo(0, 256); x.moveTo(64, 0); x.lineTo(64, 256); x.moveTo(0, 128); x.lineTo(128, 128); x.stroke();
  x.strokeStyle = '#ff9090'; x.lineWidth = 5; x.beginPath(); x.moveTo(64, 0); x.lineTo(64, 256); x.moveTo(0, 128); x.lineTo(128, 128); x.stroke();
});
const flakeNormal = () => canvasTex('flake', 256, 256, (x) => {
  const im = x.createImageData(256, 256); let s = 7;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 256 * 256; i++) { const a = r() * 6.28, m = r() * 0.6; im.data[i * 4] = 128 + Math.cos(a) * m * 127; im.data[i * 4 + 1] = 128 + Math.sin(a) * m * 127; im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = 255; }
  x.putImageData(im, 0, 0);
}, { repeat: true, data: true });
const tireTex = (label) => canvasTex('tire' + label, 1024, 256, (x) => {
  x.fillStyle = '#1b1b1c'; x.fillRect(0, 0, 1024, 256);
  // bande de roulement (milieu en v) : blocs et rainures
  x.fillStyle = '#121213'; x.fillRect(0, 80, 1024, 96);
  x.fillStyle = '#060607'; for (const v of [100, 128, 156]) x.fillRect(0, v - 3, 1024, 6);
  for (let i = 0; i < 1024; i += 16) { x.fillRect(i, 82, 3, 16); x.fillRect(i + 8, 158, 3, 16); x.save(); x.translate(i, 112); x.rotate(0.5); x.fillRect(0, 0, 2, 12); x.restore(); }
  // flancs : inscriptions en relief
  x.fillStyle = '#2b2b2d'; x.font = '700 22px Arial'; x.textBaseline = 'middle';
  for (const [y, flip] of [[30, false], [226, true]]) for (let k = 0; k < 2; k++) { x.save(); x.translate(k * 512 + 60, y); if (flip) x.scale(1, -1); x.fillText(label + '   TUBELESS   RADIAL   M+S', 0, 0); x.restore(); }
});
const tireBump = (label) => canvasTex('tireB' + label, 1024, 256, (x) => {
  x.fillStyle = '#808080'; x.fillRect(0, 0, 1024, 256); x.fillStyle = '#2a2a2a'; for (const v of [100, 128, 156]) x.fillRect(0, v - 3, 1024, 6);
  for (let i = 0; i < 1024; i += 16) { x.fillRect(i, 82, 3, 16); x.fillRect(i + 8, 158, 3, 16); }
  x.fillStyle = '#b0b0b0'; x.font = '700 22px Arial'; x.textBaseline = 'middle'; for (const y of [30, 226]) for (let k = 0; k < 2; k++) x.fillText(label + '   TUBELESS   RADIAL   M+S', k * 512 + 60, y);
}, { data: true });
const discTex = (drilled) => canvasTex('disc' + drilled, 256, 256, (x) => {
  const g = x.createRadialGradient(128, 128, 30, 128, 128, 128); g.addColorStop(0, '#5a5d62'); g.addColorStop(0.35, '#3b3d41'); g.addColorStop(0.4, '#9b9fa5'); g.addColorStop(0.97, '#8a8e94'); g.addColorStop(1, '#55585d'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  x.strokeStyle = 'rgba(40,40,40,.35)'; x.lineWidth = 1; for (let r = 56; r < 126; r += 3) { x.beginPath(); x.arc(128, 128, r, 0, 7); x.stroke(); }
  if (drilled) { x.fillStyle = '#18191b'; for (let k = 0; k < 3; k++) for (let i = 0; i < 24; i++) { const a = i / 24 * 6.28 + k * 0.09, rr2 = 70 + k * 17; x.beginPath(); x.arc(128 + Math.cos(a) * rr2, 128 + Math.sin(a) * rr2, 3.2, 0, 7); x.fill(); } }
  x.fillStyle = '#2a2b2e'; x.beginPath(); x.arc(128, 128, 52, 0, 7); x.fill();
});
const hubcapTex = () => canvasTex('hubcap', 256, 256, (x) => {
  const g = x.createRadialGradient(128, 110, 10, 128, 128, 128); g.addColorStop(0, '#e9ecef'); g.addColorStop(0.7, '#a7adb4'); g.addColorStop(1, '#6f747b'); x.fillStyle = g; x.beginPath(); x.arc(128, 128, 127, 0, 7); x.fill();
  x.fillStyle = '#1d1f22'; for (let i = 0; i < 12; i++) { x.save(); x.translate(128, 128); x.rotate(i / 12 * 6.28); x.beginPath(); x.ellipse(0, 84, 9, 26, 0, 0, 7); x.fill(); x.restore(); }
  x.strokeStyle = '#5c6168'; x.lineWidth = 3; x.beginPath(); x.arc(128, 128, 48, 0, 7); x.stroke();
});

// ------------------------------------------------------------------ fiches de style (z depuis l'arrière, y depuis le sol, mètres)
// bottom : bas de caisse ; deck : ligne d'épaule / capot / malle ; roof : pavillon (lunette -> pare-brise)
// dlo : contours des vitres latérales (z,y) ; ws / rg : zones z du pare-brise et de la lunette
const D = {
  polo: {
    ro: 0.62, paint: { color: 0x2753a6, metalness: 0.55, roughness: 0.38, clearcoat: 0.45, clearcoatRoughness: 0.22, flakes: 0.03 },
    bottom: [[0, 0.40], [0.08, 0.30], [0.3, 0.25], [0.7, 0.23], [3.0, 0.23], [3.5, 0.26], [3.68, 0.31], [3.74, 0.40]],
    deck: [[0, 0.94], [0.12, 0.965], [0.6, 0.985], [2.5, 0.99], [2.75, 0.965], [3.15, 0.91], [3.5, 0.84], [3.66, 0.77], [3.73, 0.67], [3.74, 0.6]],
    roof: [[0.05, 0.96], [0.3, 1.34], [0.62, 1.405], [1.7, 1.42], [2.05, 1.39], [2.75, 0.975]],
    belt: [[0, 0.98], [3.74, 0.97]], plan: { nose: 0.7, tail: 0.72, rN: 0.45, rT: 0.4 }, bulge: [[0.62, 0.012, 0.45], [3.08, 0.012, 0.4]],
    sec: { tuck: 0.8, shoulder: 1.0, tumble: 0.9, roofW: 0.78, crown: 0.03 },
    dlo: [[[0.5, 1.0], [0.66, 1.31], [1.32, 1.36], [1.32, 1.0]], [[1.44, 1.0], [1.44, 1.365], [2.0, 1.37], [2.58, 1.02]]], pillar: 'paint',
    ws: [2.06, 2.7], rg: [0.08, 0.6],
    arch: 0.05, sills: false, lowTrim: true,
    tire: '175/65 R14 82T', rim: 'hubcap', rimR: 0.178, tireW: 0.175, caliper: 0x3a3a3a, discDrill: false,
    plate: 'AB-742-VW',
  },
  z370: {
    ro: 0.80, paint: { color: 0x050507, metalness: 0.9, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.03, flakes: 0.05 },
    bottom: [[0, 0.44], [0.12, 0.30], [0.45, 0.22], [1.0, 0.19], [3.3, 0.19], [3.85, 0.2], [4.15, 0.25], [4.25, 0.34]],
    deck: [[0, 0.95], [0.08, 1.0], [0.35, 1.02], [0.95, 1.035], [2.0, 1.02], [2.75, 0.99], [3.2, 0.93], [3.75, 0.85], [4.1, 0.77], [4.22, 0.67], [4.25, 0.56]],
    roof: [[0.28, 1.02], [0.85, 1.16], [1.45, 1.29], [1.85, 1.322], [2.15, 1.305], [2.88, 0.98]],
    belt: [[0, 1.0], [1.2, 1.03], [2.9, 0.99], [4.25, 0.9]], plan: { nose: 0.62, tail: 0.7, rN: 0.6, rT: 0.45 }, bulge: [[0.8, 0.05, 0.55], [3.35, 0.035, 0.5]],
    sec: { tuck: 0.78, shoulder: 1.02, tumble: 0.86, roofW: 0.66, crown: 0.035, hoodDip: 0.045 },
    dlo: [[[1.12, 1.035], [1.45, 1.22], [1.9, 1.28], [2.18, 1.27], [2.72, 1.0]]], pillar: 'black',
    ws: [2.18, 2.84], rg: [0.32, 1.42],
    arch: 0.045, sills: true, lowTrim: true,
    tire: '245/40 R19 94W', rim: 'nismo', rimR: 0.24, tireW: 0.265, caliper: 0xc8141c, discDrill: true,
    plate: 'NI-370-ZZ',
  },
  mini: {
    ro: 0.64, paint: { color: 0x07080a, metalness: 0.85, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, flakes: 0.04 },
    bottom: [[0, 0.44], [0.08, 0.32], [0.3, 0.25], [0.75, 0.22], [3.1, 0.22], [3.55, 0.25], [3.78, 0.3], [3.85, 0.36]],
    deck: [[0, 0.95], [0.08, 0.99], [0.4, 1.0], [2.62, 1.0], [2.9, 0.985], [3.3, 0.96], [3.6, 0.935], [3.76, 0.9], [3.83, 0.86], [3.85, 0.8]],
    roof: [[0.06, 1.0], [0.18, 1.33], [0.42, 1.405], [2.02, 1.41], [2.25, 1.37], [2.76, 1.0]],
    belt: [[0, 1.0], [3.85, 1.0]], plan: { nose: 0.8, tail: 0.76, rN: 0.36, rT: 0.32 }, bulge: [[0.64, 0.02, 0.45], [3.14, 0.02, 0.45]],
    sec: { tuck: 0.82, shoulder: 1.0, tumble: 0.93, roofW: 0.8, crown: 0.025 },
    dlo: [[[0.36, 1.02], [0.45, 1.33], [1.26, 1.37], [1.26, 1.02]], [[1.38, 1.02], [1.38, 1.375], [2.07, 1.38], [2.62, 1.03]]], pillar: 'black',
    ws: [2.25, 2.72], rg: [0.08, 0.36],
    arch: 0.05, sills: true, lowTrim: true, archTrim: true,
    tire: '195/55 R16 87W', rim: 'loop', rimR: 0.205, tireW: 0.195, caliper: 0x2a2a2a, discDrill: false,
    plate: 'MI-001-NI',
  },
  megane: {
    ro: 0.84, paint: { color: 0xf2f3f5, metalness: 0.35, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05, flakes: 0.02, sheen: true },
    bottom: [[0, 0.44], [0.12, 0.31], [0.45, 0.25], [1.0, 0.22], [3.4, 0.22], [3.95, 0.24], [4.27, 0.31], [4.36, 0.42]],
    deck: [[0, 0.98], [0.1, 1.03], [0.5, 1.065], [1.2, 1.075], [2.95, 1.045], [3.3, 1.01], [3.85, 0.95], [4.2, 0.88], [4.32, 0.8], [4.36, 0.72]],
    roof: [[0.12, 1.05], [0.62, 1.385], [1.05, 1.435], [2.2, 1.44], [2.45, 1.40], [3.08, 1.04]],
    belt: [[0, 1.08], [1.0, 1.08], [3.0, 1.04], [4.36, 0.95]], plan: { nose: 0.72, tail: 0.68, rN: 0.5, rT: 0.45 }, bulge: [[0.84, 0.03, 0.5], [3.51, 0.02, 0.45]],
    sec: { tuck: 0.8, shoulder: 1.012, tumble: 0.88, roofW: 0.74, crown: 0.03, hoodDip: 0.015 },
    dlo: [[[0.66, 1.1], [0.98, 1.37], [1.9, 1.395], [1.9, 1.085]], [[2.0, 1.08], [2.0, 1.40], [2.35, 1.40], [2.98, 1.065]]], pillar: 'black', beltChrome: true,
    ws: [2.46, 3.06], rg: [0.14, 0.9],
    arch: 0.045, sills: true, lowTrim: true,
    tire: '205/55 R17 95V', rim: 'blade', rimR: 0.215, tireW: 0.205, caliper: 0x2a2a2a, discDrill: false,
    plate: 'RE-141-BO',
  },
  rs7: {
    ro: 1.12, paint: { color: 0x7c8085, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06, flakes: 0.015 },
    bottom: [[0, 0.46], [0.15, 0.31], [0.6, 0.22], [1.25, 0.19], [3.95, 0.19], [4.6, 0.22], [4.92, 0.29], [5.01, 0.4]],
    deck: [[0, 0.98], [0.07, 1.045], [0.35, 1.075], [1.1, 1.09], [3.25, 1.06], [3.65, 1.025], [4.3, 0.97], [4.78, 0.88], [4.97, 0.77], [5.01, 0.64]],
    roof: [[0.4, 1.085], [1.15, 1.24], [1.85, 1.375], [2.45, 1.42], [3.05, 1.41], [3.72, 1.05]],
    belt: [[0, 1.1], [1.2, 1.1], [3.6, 1.06], [5.01, 0.96]], plan: { nose: 0.74, tail: 0.7, rN: 0.55, rT: 0.5 }, bulge: [[1.12, 0.035, 0.6], [4.04, 0.02, 0.7]],
    sec: { tuck: 0.8, shoulder: 1.018, tumble: 0.86, roofW: 0.68, crown: 0.035, hoodDip: 0.02 },
    dlo: [[[1.22, 1.11], [1.55, 1.27], [1.95, 1.355], [2.38, 1.385], [2.38, 1.095]], [[2.48, 1.095], [2.48, 1.39], [3.0, 1.38], [3.6, 1.075]]], pillar: 'black', beltChrome: true,
    ws: [3.06, 3.7], rg: [0.42, 1.8],
    arch: 0.045, sills: true, lowTrim: true,
    tire: '275/35 R20 102Y', rim: 'twin5', rimR: 0.255, tireW: 0.275, caliper: 0xb9bcc2, discDrill: true,
    plate: 'RS-007-AU',
  },
};

// ------------------------------------------------------------------ carrosserie
class Body {
  static SHARP = new Set([5, 6, 9]);       // arêtes vives : ligne d'épaule, ligne de ceinture, bord du pavillon
  constructor(spec, d) {
    const L = spec.length, W = spec.width, N = 220;
    this.L = L; this.W = W; this.d = d; this.N = N;
    const zs = [], yt = [], yb = [], hw = [], belt = [], bul = [];
    for (let i = 0; i < N; i++) zs.push(L * (0.5 - 0.5 * Math.cos(Math.PI * i / (N - 1))));
    zs[0] = 0; zs[N - 1] = L;
    const r0 = d.roof[0][0], r1 = d.roof[d.roof.length - 1][0];
    for (let i = 0; i < N; i++) { const z = zs[i]; let y = polyAt(d.deck, z); if (z >= r0 && z <= r1) y = Math.max(y, polyAt(d.roof, z)); yt.push(y); }
    const ends = [yt[0], yt[N - 1]];
    for (let pass = 0; pass < 7; pass++) { const c = yt.slice(); for (let i = 1; i < N - 1; i++) yt[i] = (c[i - 1] + 2 * c[i] + c[i + 1]) / 4; yt[0] = ends[0]; yt[N - 1] = ends[1]; }
    const p = d.plan;
    for (let i = 0; i < N; i++) {
      const z = zs[i];
      yb.push(polyAt(d.bottom, z));
      belt.push(Math.max(yb[i] + 0.16, Math.min(polyAt(d.belt, z), yt[i] - 0.035)));
      const front = z > L / 2, dd = front ? L - z : z, r = front ? p.rN : p.rT, f0 = front ? p.nose : p.tail;
      const f = dd >= r ? 1 : f0 + (1 - f0) * Math.sqrt(Math.max(0, 1 - Math.pow((r - dd) / r, 2)));
      hw.push(W / 2 * f * 0.985);
      let b = 0; for (const [zc, amt, sg] of d.bulge) b += amt * Math.exp(-Math.pow((z - zc) / sg, 2)); bul.push(b);
    }
    Object.assign(this, { zs, yt, yb, hw, belt, bul });
    // sections : 13 points (côté +x) du dessous jusqu'au centre du toit, subdivisées (plus finement dans le vitrage)
    const SUB = [2, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2, 2];
    this.SUB = SUB;
    const rows = [], bandOf = [];
    for (let i = 0; i < N; i++) {
      const s = this.section(i), q = [];
      for (let j = 0; j < s.length - 1; j++) {
        const SH = Body.SHARP, b = s[j], c = s[j + 1], a = SH.has(j) ? b : s[Math.max(0, j - 1)], e = SH.has(j + 1) ? c : s[Math.min(s.length - 1, j + 2)];
        for (let k = 0; k < SUB[j]; k++) { q.push(k === 0 ? b : catmull(a, b, c, e, k / SUB[j])); if (i === 0) bandOf.push(j); }
      }
      q.push(s[s.length - 1]); rows.push(q);
    }
    this.rows = rows; this.bandOf = bandOf; this.R = rows[0].length; this._hc = new Map();
  }
  section(i) {
    const d = this.d, s = d.sec, hd = (s.hoodDip || 0) * smooth(d.ws[1] - 0.05, d.ws[1] + 0.35, this.zs[i]) * (1 - smooth(this.L - 0.35, this.L, this.zs[i])), h = this.hw[i], y1 = this.yb[i], yB = this.belt[i], y2 = Math.max(this.yt[i], yB + 0.025), g = y2 - yB, bl = smooth(0.03, 0.26, g), b = this.bul[i], hB = h * (1 + b);
    return [
      [0, y1], [h * s.tuck, y1], [h * 0.955, y1 + 0.045], [hB * 0.995, y1 + 0.24 * (yB - y1)], [hB, y1 + 0.52 * (yB - y1)],
      [h * (1 + b * 0.55) * s.shoulder, yB - 0.12 * (yB - y1)], [h * 0.975, yB],
      [h * lerp(0.955, s.tumble, bl), yB + 0.32 * g], [h * lerp(0.925, s.roofW + 0.07, bl), yB + 0.72 * g], [h * lerp(0.87, s.roofW + 0.015, bl), yB + 0.935 * g],
      [h * lerp(0.76, s.roofW * 0.86, bl), y2 + s.crown * 0.4 + hd * 0.25], [h * lerp(0.46, s.roofW * 0.45, bl), y2 + s.crown * 0.85 - hd * 0.6], [0, y2 + s.crown - hd],
    ];
  }
  // demi-largeur (x max) de la section i à la hauteur y ; -1 si la hauteur est hors de la section
  halfAt(i, y) {
    const key = i * 100000 + Math.round(y * 2000); const c = this._hc.get(key); if (c !== undefined) return c;
    const r = this.rows[i]; let best = -1;
    for (let j = 0; j < r.length - 1; j++) { const a = r[j], b = r[j + 1]; if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) { const x = lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1])); if (x > best) best = x; } }
    this._hc.set(key, best); return best;
  }
  // profondeur de la face avant / arrière au point (x,y) de la vue de face
  zFront(x, y) {
    const ax = Math.abs(x), N = this.N; let prevW = -1, bw = -1, bi = N - 1;
    for (let i = N - 1; i > N * 0.45; i--) {
      const w = this.halfAt(i, y);
      if (w >= ax) { if (i === N - 1 || prevW < 0) return this.zs[i]; const t = clamp((w - ax) / Math.max(1e-6, w - prevW), 0, 1); return lerp(this.zs[i], this.zs[i + 1], 1 - t); }
      prevW = w;
    }
    return NaN;
  }
  zRear(x, y) {
    const ax = Math.abs(x), N = this.N; let prevW = -1, bw = -1, bi = 0;
    for (let i = 0; i < N * 0.55; i++) {
      const w = this.halfAt(i, y);
      if (w >= ax) { if (i === 0 || prevW < 0) return this.zs[i]; const t = clamp((w - ax) / Math.max(1e-6, w - prevW), 0, 1); return lerp(this.zs[i], this.zs[i - 1], 1 - t); }
      prevW = w;
    }
    return NaN;
  }
  station(z) { let lo = 0, hi = this.N - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.zs[m] <= z) lo = m; else hi = m; } return [lo, hi, clamp((z - this.zs[lo]) / Math.max(1e-6, this.zs[hi] - this.zs[lo]), 0, 1)]; }
  sideX(z, y) { const [a, b, t] = this.station(z); const wa = this.halfAt(a, y), wb = this.halfAt(b, y); return lerp(Math.max(0, wa), Math.max(0, wb), t); }
  topY(x, z) {
    const [a, b, t] = this.station(z), f = i => { const r = this.rows[i]; for (let j = r.length - 1; j > 0; j--) { const p = r[j], q = r[j - 1]; if (q[0] >= x && p[0] <= x) return lerp(p[1], q[1], (x - p[0]) / Math.max(1e-6, q[0] - p[0])); } return this.belt[i]; };
    return lerp(f(a), f(b), t);
  }
  at(z) { const [a, b, t] = this.station(z); return { yt: lerp(this.yt[a], this.yt[b], t), yb: lerp(this.yb[a], this.yb[b], t), hw: lerp(this.hw[a], this.hw[b], t) * (1 + lerp(this.bul[a], this.bul[b], t)), belt: lerp(this.belt[a], this.belt[b], t) }; }

  geometry(spec) {
    const d = this.d, N = this.N, R = this.R, ring = 2 * R - 2, rows = this.rows, zs = this.zs, wr = spec.wheelR;
    const pos = new Float32Array(N * ring * 3), uv = new Float32Array(N * ring * 2);
    for (let i = 0; i < N; i++) {
      let acc = 0;
      for (let k = 0; k < ring; k++) {
        const idx = k < R ? k : 2 * R - 2 - k, sgn = k < R ? 1 : -1, p = rows[i][idx], o = (i * ring + k) * 3;
        pos[o] = sgn * (idx === 0 || idx === R - 1 ? 0 : p[0]); pos[o + 1] = p[1]; pos[o + 2] = zs[i];
        if (k > 0) acc += Math.hypot(pos[o] - pos[o - 3], pos[o + 1] - pos[o - 2]);
        uv[(i * ring + k) * 2] = zs[i] * 3; uv[(i * ring + k) * 2 + 1] = acc * 3;
      }
    }
    const axF = d.ro + spec.wheelbase, axR = d.ro, arch = wr + d.arch;
    const b1 = this.bandOf.indexOf(1), b5 = this.bandOf.lastIndexOf(5) + 1, snapped = new Uint8Array(N * ring);
    for (let i = 0; i < N; i++) for (let k = 0; k < ring; k++) {
      const ri = k < R ? k : 2 * R - 2 - k; if (ri < b1 || ri > b5) continue;
      const o = (i * ring + k) * 3, z = pos[o + 2], y = pos[o + 1];
      for (const az of [axF, axR]) { const dz = z - az, dy = y - wr, dd = Math.hypot(dz, dy); if (dd < arch) { const s = arch / Math.max(dd, 1e-4); pos[o + 2] = az + dz * s; pos[o + 1] = wr + dy * s; snapped[i * ring + k] = 1; } }
    }
    const dloZ = [Math.min(...d.dlo.flat().map(p => p[0])), Math.max(...d.dlo.flat().map(p => p[0]))];
    const G = { paint: [], glass: [], trim: [], black: [] };
    for (let i = 0; i < N - 1; i++) for (let k = 0; k < ring; k++) {
      const k2 = (k + 1) % ring, a = i * ring + k, b = i * ring + k2, c = (i + 1) * ring + k, e = (i + 1) * ring + k2;
      const j = k < R - 1 ? k : (k === ring - 1 ? 0 : ring - 2 - k), band = this.bandOf[j];
      const zc = (zs[i] + zs[i + 1]) / 2, yc = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1] + pos[e * 3 + 1]) / 4, dEnd = Math.min(zc, this.L - zc);
      const gHt = this.yt[i] - this.belt[i];
      if (snapped[a] && snapped[b] && snapped[c] && snapped[e]) continue;
      let g = G.paint;
      if (band === 0) g = G.trim;
      else if (band === 1 && (d.sills || dEnd < 0.45)) g = G.trim;
      else if (band >= 6 && band <= 8 && gHt > 0.12) {
        if (d.dlo.some(poly => pip(zc, yc, poly))) g = G.glass;
        else if (d.pillar === 'black' && zc > dloZ[0] && zc < dloZ[1] && yc > this.belt[i] + 0.03) g = G.black;
      } else if (band >= 9 && gHt > 0.08 && ((zc > d.ws[0] && zc < d.ws[1]) || (zc > d.rg[0] && zc < d.rg[1]))) g = G.glass;
      const tri = (p, q, r) => { const ux = pos[q * 3] - pos[p * 3], uy = pos[q * 3 + 1] - pos[p * 3 + 1], uz = pos[q * 3 + 2] - pos[p * 3 + 2], vx = pos[r * 3] - pos[p * 3], vy = pos[r * 3 + 1] - pos[p * 3 + 1], vz = pos[r * 3 + 2] - pos[p * 3 + 2]; const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx; if (cx * cx + cy * cy + cz * cz > 1e-12) g.push(p, q, r); };
      tri(a, c, b); tri(b, c, e);
    }
    // orientation (normale du toit vers le haut)
    { const i = N >> 1, a = i * ring + R - 2, c = (i + 1) * ring + R - 2, b = i * ring + R - 1; const ux = pos[c * 3] - pos[a * 3], uz = pos[c * 3 + 2] - pos[a * 3 + 2], vx = pos[b * 3] - pos[a * 3], vz = pos[b * 3 + 2] - pos[a * 3 + 2];
      if (uz * vx - ux * vz < 0) for (const arr of Object.values(G)) for (let t = 0; t < arr.length; t += 3) { const tmp = arr[t + 1]; arr[t + 1] = arr[t + 2]; arr[t + 2] = tmp; } }
    // faces d'extrémité (éventails)
    const base0 = pos.length / 3, cap = [], capTris = [];
    for (const [i, front] of [[0, false], [N - 1, true]]) {
      const bi = base0 + cap.length / 3; let cy = 0; for (let k = 0; k < ring; k++) cy += pos[(i * ring + k) * 3 + 1]; cy /= ring;
      cap.push(0, cy, zs[i]); for (let k = 0; k < ring; k++) cap.push(pos[(i * ring + k) * 3], pos[(i * ring + k) * 3 + 1], zs[i]);
      for (let k = 0; k < ring; k++) {
        const a = bi + 1 + k, b = bi + 1 + (k + 1) % ring, ao = (a - base0) * 3, bo = (b - base0) * 3;
        const nz = cap[ao] * (cap[bo + 1] - cy) - (cap[ao + 1] - cy) * cap[bo];
        if ((nz > 0) === front) capTris.push(bi, a, b); else capTris.push(bi, b, a);
      }
    }
    const allPos = new Float32Array(pos.length + cap.length); allPos.set(pos); allPos.set(cap, pos.length);
    const allUv = new Float32Array(allPos.length / 3 * 2); allUv.set(uv);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(allPos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(allUv, 2));
    const index = []; let start = 0;
    for (const [arr, m] of [[G.paint, 0], [G.glass, 1], [G.trim, 2], [G.black, 3], [capTris, 0]]) { geo.addGroup(start, arr.length, m); for (const v of arr) index.push(v); start += arr.length; }
    geo.setIndex(index); geo.computeVertexNormals();
    const cg = fixNormals(toCreasedNormals(geo, 0.42)); cg.computeBoundingSphere();
    return cg;
  }
}

// ------------------------------------------------------------------ pièces moulées sur la carrosserie
// outline : contour 2D (a,b) ; holes : trous ; proj(a,b) -> [x,y,z] ; dir : normale attendue (pour l'orientation des faces)
function patchGeo(outline, holes, proj, dir, uvf, maxEdge = 0.035, off = 0) {
  const V = outline.map(p => new THREE.Vector2(p[0], p[1])), H = (holes || []).map(h => h.map(p => new THREE.Vector2(p[0], p[1])));
  if (area(outline) < 0) V.reverse();
  for (const h of H) if (area(h.map(v => [v.x, v.y])) > 0) h.reverse();
  let tris; try { tris = THREE.ShapeUtils.triangulateShape(V, H); } catch { return null; }
  const P = V.concat(...H).map(v => [v.x, v.y]), mid = new Map();
  const midp = (i, j) => { const k = i < j ? i + ',' + j : j + ',' + i; let m = mid.get(k); if (m === undefined) { m = P.length; P.push([(P[i][0] + P[j][0]) / 2, (P[i][1] + P[j][1]) / 2]); mid.set(k, m); } return m; };
  const out = [];
  const len = (i, j) => Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]);
  const sub = (a, b, c, depth) => {          // bisection de l'arête la plus longue (pas de sur-découpage des bandes fines)
    const l0 = len(a, b), l1 = len(b, c), l2 = len(c, a), m = Math.max(l0, l1, l2);
    if (m < maxEdge || depth > 16) { out.push(a, b, c); return; }
    if (m === l0) { const k = midp(a, b); sub(a, k, c, depth + 1); sub(k, b, c, depth + 1); }
    else if (m === l1) { const k = midp(b, c); sub(a, b, k, depth + 1); sub(a, k, c, depth + 1); }
    else { const k = midp(c, a); sub(a, b, k, depth + 1); sub(k, b, c, depth + 1); }
  };
  for (const [a, b, c] of tris) sub(a, b, c, 0);
  const pos = new Float32Array(P.length * 3), uv = new Float32Array(P.length * 2);
  const bad = new Uint8Array(P.length);
  P.forEach((p, i) => { const q = proj(p[0], p[1]); if (!(isFinite(q[0]) && isFinite(q[1]) && isFinite(q[2]))) { bad[i] = 1; q[0] = q[1] = q[2] = 0; } pos[i * 3] = q[0]; pos[i * 3 + 1] = q[1]; pos[i * 3 + 2] = q[2]; const u = uvf ? uvf(p[0], p[1]) : p; uv[i * 2] = u[0]; uv[i * 2 + 1] = u[1]; });
  const keep = []; for (let k = 0; k < out.length; k += 3) if (!bad[out[k]] && !bad[out[k + 1]] && !bad[out[k + 2]]) keep.push(out[k], out[k + 1], out[k + 2]);
  if (!keep.length) return null;
  for (let k = keep.length - 3; k >= 0; k -= 3) { const [i0, i1, i2] = [keep[k], keep[k + 1], keep[k + 2]]; const ux = pos[i1 * 3] - pos[i0 * 3], uy = pos[i1 * 3 + 1] - pos[i0 * 3 + 1], uz = pos[i1 * 3 + 2] - pos[i0 * 3 + 2], vx = pos[i2 * 3] - pos[i0 * 3], vy = pos[i2 * 3 + 1] - pos[i0 * 3 + 1], vz = pos[i2 * 3 + 2] - pos[i0 * 3 + 2]; const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx; if (cx * cx + cy * cy + cz * cz < 1e-14) keep.splice(k, 3); }
  if (!keep.length) return null;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(keep); g.computeVertexNormals();
  // orientation
  fixNormals(g); const n = g.attributes.normal; let s = 0; for (let i = 0; i < n.count; i += Math.max(1, n.count >> 4)) s += n.getX(i) * dir[0] + n.getY(i) * dir[1] + n.getZ(i) * dir[2];
  if (s < 0) { const ix = g.index.array; for (let t = 0; t < ix.length; t += 3) { const tmp = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = tmp; } g.index.needsUpdate = true; g.computeVertexNormals(); fixNormals(g); }
  // décalage le long de la normale de la surface (pas seulement selon l'axe de projection)
  if (off) { const p = g.attributes.position, nn = g.attributes.normal; for (let i = 0; i < p.count; i++) { const nx = nn.getX(i), ny = nn.getY(i), nz = nn.getZ(i); if (!isFinite(nx)) continue; p.setXYZ(i, p.getX(i) + nx * off, p.getY(i) + ny * off, p.getZ(i) + nz * off); } p.needsUpdate = true; }
  return g;
}

// ------------------------------------------------------------------ modèle complet
export function buildCar(spec) {
  const d = D[spec.id], W = spec.width, L = spec.length, WB = spec.wheelbase, wr = spec.wheelR;
  const root = new THREE.Group(); root.name = 'car-' + spec.id;
  const pivot = new THREE.Group(); root.add(pivot);
  const zOff = d.ro + spec.b, Z = zr => zr - zOff;
  const bodyG = new THREE.Group(); bodyG.position.z = -zOff; pivot.add(bodyG);
  const envMats = [];
  const PM = o => { const m = new THREE.MeshPhysicalMaterial(o); envMats.push(m); return m; };
  const SM = o => { const m = new THREE.MeshStandardMaterial(o); envMats.push(m); return m; };
  const pp = d.paint;
  const paint = PM({ color: pp.color, metalness: pp.metalness, roughness: pp.roughness, clearcoat: pp.clearcoat, clearcoatRoughness: pp.clearcoatRoughness, normalMap: flakeNormal(), normalScale: new THREE.Vector2(pp.flakes, pp.flakes), envMapIntensity: 1.2, ...(pp.sheen ? { sheen: 0.3, sheenColor: new THREE.Color(0xdde6ff), sheenRoughness: 0.5 } : {}) });
  paint.normalMap.repeat.set(1, 1);
  const glass = PM({ color: 0x0b1116, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.5, envMapIntensity: 2, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  const trim = SM({ color: 0x111215, metalness: 0.15, roughness: 0.62 });
  const gloss = PM({ color: 0x050506, metalness: 0.3, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 });
  const chrome = SM({ color: 0xe9edf2, metalness: 1, roughness: 0.08, envMapIntensity: 1.6 });
  const satin = SM({ color: 0xb8bcc2, metalness: 1, roughness: 0.32 });
  const rubber = SM({ color: 0x0a0a0b, roughness: 0.85, metalness: 0 });
  const lens = PM({ color: 0xffffff, metalness: 0, roughness: 0.0, transparent: true, opacity: 0.18, clearcoat: 1, envMapIntensity: 2.4, depthWrite: false });
  const reflector = SM({ color: 0xc9ccd1, metalness: 1, roughness: 0.18, envMapIntensity: 1.4 });
  const housing = SM({ color: 0x1a1b1e, metalness: 0.4, roughness: 0.45 });
  const headCore = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3dd, emissiveIntensity: 0.15, roughness: 0.15, metalness: 0.5 });
  const drl = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f0ff, emissiveIntensity: 1.6, roughness: 0.3 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xffa21a, emissive: 0xff8a00, emissiveIntensity: 0.25, roughness: 0.25 });
  const tailMat = new THREE.MeshPhysicalMaterial({ color: 0x9a0610, emissive: 0xff0a0a, emissiveIntensity: 0.25, roughness: 0.12, clearcoat: 1, transparent: true, opacity: 0.92 });
  const tailLed = new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xff1010, emissiveIntensity: 0.8, roughness: 0.3 });
  const revMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.2 });
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex(d.plate), roughness: 0.4, metalness: 0.1 });
  const pair = fn => { fn(1); fn(-1); };
  const add = (m, parent = bodyG) => { parent.add(m); return m; };
  const mirrorX = m => { const c = m.clone(); c.scale.x *= -1; c.position.x *= -1; m.parent.add(c); return c; };

  // ---- carrosserie
  const body = new Body(spec, d);
  const bodyMesh = new THREE.Mesh(body.geometry(spec), [paint, glass, trim, d.pillar === 'black' ? gloss : paint]); bodyMesh.castShadow = true; add(bodyMesh);
  // projections
  const F = off => (x, y) => [x, y, body.zFront(x, y) + off];
  const Rr = off => (x, y) => [x, y, body.zRear(x, y) - off];
  const Sd = off => (z, y) => [body.sideX(z, y) + off, y, z];
  const Tp = off => (x, z) => [x, body.topY(x, z) + off, z];
  const paintPO = paint.clone(); envMats.push(paintPO);
  const po = mat => { if (mat === paint) mat = paintPO; if (!mat.userData.po) { mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -4; mat.userData.po = true; } return mat; };
  const part = (outline, holes, proj, dir, mat, opts = {}) => { mat = po(mat); const g = patchGeo(outline, holes, proj, dir, opts.uv, opts.max, opts.off || 0); if (!g) return null; const m = new THREE.Mesh(g, mat); m.castShadow = !!opts.shadow; add(m); if (opts.mirror) mirrorX(m); return m; };
  // fit : resserre le contour pour qu'il reste sur la face plane d'extrémité (boucliers, diffuseurs)
  const fitTo = (o, i) => o.map(([x, y]) => { const w = Math.max(0.05, body.halfAt(i, y) * 0.95 - 0.01); return [Math.sign(x) * Math.min(Math.abs(x), w), y]; });
  const front = (o, mat, off = 0.004, opts = {}) => part(opts.fit ? fitTo(o, body.N - 1) : o, opts.holes, F(0), [0, 0, 1], mat, { mirror: true, ...opts, off });
  const rear = (o, mat, off = 0.004, opts = {}) => part(opts.fit ? fitTo(o, 0) : o, opts.holes, Rr(0), [0, 0, -1], mat, { mirror: true, ...opts, off });
  const side = (o, mat, off = 0.003, opts = {}) => part(o, opts.holes, Sd(0), [1, 0, 0], mat, { mirror: true, ...opts, off });
  const top = (o, mat, off = 0.003, opts = {}) => part(o, opts.holes, Tp(0), [0, 1, 0], mat, { mirror: true, ...opts, off });
  const ringOf = (o, w) => ({ outer: offsetPoly(o, w), hole: o });
  const sideBadge = (o, mat, off, cz, cy, w, h) => { part(o, null, Sd(0), [1, 0, 0], mat, { off, uv: (a, b) => [(a - cz) / w + 0.5, (b - cy) / h + 0.5] }); part(o, null, (z, y) => [-body.sideX(z, y), y, z], [-1, 0, 0], mat, { off, uv: (a, b) => [-(a - cz) / w + 0.5, (b - cy) / h + 0.5] }); };
  const lights = { head: [headCore], tail: [] };

  // ---- vitrage : joints noirs, enjoliveurs chromés, essuie-glaces
  for (const poly of d.dlo) {
    const outer = offsetPoly(poly, 0.024), inner = offsetPoly(poly, -0.014);
    side(outer, rubber, 0.003, { holes: [inner] });
  }
  if (d.beltChrome) { const z0 = Math.min(...d.dlo.flat().map(p => p[0])), z1 = Math.max(...d.dlo.flat().map(p => p[0])); const line = []; for (let k = 0; k <= 30; k++) { const z = lerp(z0 + 0.05, z1 - 0.06, k / 30); line.push([z, body.at(z).belt + 0.012]); } side(strip(line, 0.018), chrome, 0.004); }
  { const zb = d.ws[1] + 0.02, yb2 = body.at(zb).yt; pair(s => { const wg = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.012, 0.58), gloss); wg.position.set(s * 0.2 + 0.05, yb2 + 0.01, zb - 0.05); wg.rotation.y = s * 1.35; add(wg); }); }

  // ---- lignes de portes et de capot (fines bandes sombres plaquées)
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x08090a });
  const doorLine = (pts) => side(strip(pts, 0.006), lineMat, 0.002, { max: 0.05 });
  const style = STYLE[spec.id];
  for (const ln of style.doorLines(body)) doorLine(ln);
  for (const ln of (style.hoodLines ? style.hoodLines(body) : [])) top(strip(ln, 0.006), lineMat, 0.002, { max: 0.05 });
  for (const ln of (style.rearLines ? style.rearLines(body) : [])) rear(strip(ln, 0.006), lineMat, 0.002, { max: 0.05 });

  // ---- passages de roues : fond sombre + élargisseurs
  const axF = d.ro + WB, axR = d.ro, arch = wr + d.arch;
  const liner = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 1, side: THREE.DoubleSide });
  for (const az of [axF, axR]) {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(arch * 0.99, arch * 0.99, spec.track + 0.12, 24, 1, true, 0, Math.PI), liner); cyl.rotation.z = Math.PI / 2; cyl.position.set(0, wr, az); add(cyl);
    pair(s => { const disc = new THREE.Mesh(new THREE.CircleGeometry(arch * 0.99, 24), liner); disc.rotation.y = Math.PI / 2; disc.position.set(s * (spec.track / 2 - d.tireW / 2 - 0.06), wr, az); add(disc); });
    { const pts = [], n = 36, a0 = -0.12; for (let k = 0; k <= n; k++) { const a = lerp(a0, Math.PI - a0, k / n), z = az + Math.cos(a) * arch, y = wr + Math.sin(a) * arch; const x = body.sideX(z, Math.max(y, d.bottom[3][1] + 0.02)); pts.push([x, y, z]); }
      const P = [], I = []; pts.forEach(([x, y, z], k) => { P.push(x + 0.002, y, z, x - 0.075, y, z); if (k) { const b = (k - 1) * 2; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
      pair(s => { const fl = new THREE.Mesh(g, liner); fl.scale.x = s; add(fl); }); }
    if (d.archTrim) side(strip(arc(az, wr, arch + 0.02, 0.0, Math.PI, 30), 0.05), trim, 0.012, { max: 0.03 });
  }
  { const b0 = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.06, L * 0.74), trim); b0.position.set(0, d.bottom[3][1] + 0.03, L / 2); add(b0); }

  // ---- style propre au modèle (optiques, calandre, détails)
  const ctx = { body, d, spec, W, L, front, rear, side, top, part, sideBadge, add, pair, mirrorX, lights, mats: { paint, glass, trim, gloss, chrome, satin, rubber, lens, reflector, housing, headCore, drl, amber, tailMat, tailLed, revMat, plateMat, SM, PM }, F, Rr, Sd, Tp, ringOf, axF, axR, Z };
  style.build(ctx);

  // ---- rétroviseurs (coque arrondie, verre, répétiteur)
  {
    const dl = d.dlo[d.dlo.length - 1], zc = Math.max(...dl.map(p => p[0])) - 0.12, yc = body.at(zc).belt + 0.09, xs = body.sideX(zc, yc);
    const sh = new THREE.Shape(rr(0, 0, 0.21, 0.11, 0.045, 6).map(p => new THREE.Vector2(p[0], p[1])));
    const mg = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.018, bevelSegments: 4, curveSegments: 8 });
    mg.translate(0, 0, -0.035); mg.rotateY(Math.PI / 2);         // longueur selon z, épaisseur selon x
    pair(s => {
      const g = new THREE.Group(); g.position.set(s * (xs + 0.13), yc, zc); g.rotation.y = s * -0.12; g.scale.x = s; add(g);
      const shell = new THREE.Mesh(mg, style.mirrorMat ? style.mirrorMat(ctx) : paint); shell.castShadow = true; g.add(shell);
      const glassM = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.085), chrome); glassM.rotation.y = Math.PI; glassM.position.set(-0.005, 0, -0.072); g.add(glassM);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.07), trim); arm.position.set(-0.1, -0.03, 0.02); g.add(arm);
      if (style.mirrorRepeater) { const rp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.12), amber); rp.position.set(0.03, -0.05, 0.02); g.add(rp); }
    });
  }

  // ---- roues
  const wheels = buildWheels(ctx, root, Z);

  // ---- intérieur (visible à travers les vitres et en vue habitacle)
  const interior = new THREE.Group(); bodyG.add(interior);
  const cabZ0 = d.dlo[0][0][0], cabZ1 = d.ws[1], y0 = body.at((cabZ0 + cabZ1) / 2).belt, floorY = d.bottom[3][1] + 0.12;
  const plastic = SM({ color: 0x1c1d21, roughness: 0.75 }), leather = SM({ color: 0x2a2c31, roughness: 0.62 });
  const box = (w, h, dd, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), mat); m.position.set(x, y, z); m.rotation.x = rx; interior.add(m); return m; };
  const dashZ = cabZ1 - 0.42;
  box(W * 0.84, 0.24, 0.42, plastic, 0, y0 - 0.08, dashZ);
  box(W * 0.8, 0.04, 0.3, SM({ color: 0x0c0d0f, roughness: 0.3 }), 0, y0 + 0.05, dashZ + 0.06, 0.25);
  box(0.24, 0.13, 0.02, new THREE.MeshStandardMaterial({ color: 0x0a2a44, emissive: 0x1e6fb0, emissiveIntensity: 0.6 }), 0, y0 + 0.02, dashZ - 0.22, -0.2);
  box(0.36, 0.1, 0.03, new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0x9fd0ff, emissiveIntensity: 0.25 }), 0.36, y0 + 0.04, dashZ - 0.16, -0.5);
  box(0.22, 0.26, 0.6, plastic, 0, floorY + 0.13, dashZ - 0.5);
  const seatZ = dashZ - 0.95, roofAt = z => body.at(z).yt - 0.1, cushY = floorY + 0.2;
  const backH = Math.max(0.35, Math.min(0.62, roofAt(seatZ - 0.2) - 0.14 - cushY));
  pair(s => { box(0.5, 0.12, 0.52, leather, s * 0.37, cushY, seatZ + 0.1); box(0.48, backH, 0.12, leather, s * 0.37, cushY + backH / 2 + 0.03, seatZ - 0.2, -0.18); box(0.26, 0.13, 0.1, leather, s * 0.37, Math.min(cushY + backH + 0.1, roofAt(seatZ - 0.3) - 0.04), seatZ - 0.3, -0.15); });
  if (seatZ - 0.75 > cabZ0 + 0.1 && roofAt(seatZ - 0.9) - cushY > 0.55) { const rb = Math.min(0.55, roofAt(seatZ - 1.0) - cushY - 0.08); box(W * 0.62, 0.12, 0.48, leather, 0, cushY, seatZ - 0.75); box(W * 0.62, rb, 0.1, leather, 0, cushY + rb / 2 + 0.03, seatZ - 1.02, -0.18); }
  const wheelG = new THREE.Group(); wheelG.position.set(0.37, y0 - 0.02, dashZ - 0.32); wheelG.rotation.x = -1.05; interior.add(wheelG);
  wheelG.add(new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.022, 10, 32), SM({ color: 0x0c0c0e, roughness: 0.55 })));
  for (const a of [0, Math.PI * 0.5, Math.PI]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.03, 0.02), SM({ color: 0x18191c, roughness: 0.5 })); sp.position.set(Math.cos(a) * 0.085, -Math.sin(a) * 0.085 * (a === Math.PI * 0.5 ? 1 : 0), 0); sp.rotation.z = a === Math.PI * 0.5 ? Math.PI / 2 : 0; if (a !== Math.PI * 0.5) sp.position.y = 0; wheelG.add(sp); }
  wheelG.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 16).rotateX(Math.PI / 2), SM({ color: 0x15161a })));

  // ---- faisceaux de phares (effet léger sans éclairage dynamique)
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 3.6, 20, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff0cc, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  beam.rotation.x = -Math.PI / 2 - 0.06; beam.position.set(0, 0.7, Z(L) + 10); beam.visible = false; root.add(beam);

  const hoodY = body.at(L - 0.7).yt;
  return {
    root, pivot, wheels, spec, lights, beam, steerWheel: wheelG, envMats, interior, bodyMesh, spoiler: ctx.spoiler || null,
    mats: { head: headCore, drl, tail: tailMat, tailLed, rev: revMat, paint, lens, amber },
    eye: new THREE.Vector3(0.37, y0 + 0.24, Z(seatZ + 0.05)), hoodCam: new THREE.Vector3(0, hoodY + 0.32, Z(L) - 0.35),
    frontZ: Z(L), rearZ: Z(0), state: {},
    setEnv(tex) { for (const m of envMats) { m.envMap = tex; m.needsUpdate = true; } },
    setCockpit(on) { for (const c of bodyG.children) c.visible = on ? c === interior : true; },
  };
}

// ------------------------------------------------------------------ roues (pneu texturé, jante propre au modèle, disque, étrier)
function buildWheels(ctx, root, Z) {
  const { d, spec, mats } = ctx, wr = spec.wheelR, tw = d.tireW, rr2 = d.rimR, SM = mats.SM;
  const profile = (() => {
    const h = tw / 2, pts = [[rr2 * 0.99, -h * 0.76], [rr2 + 0.02, -h * 0.9], [wr - 0.06, -h * 1.0], [wr - 0.02, -h * 0.97], [wr - 0.004, -h * 0.82], [wr, -h * 0.5], [wr, h * 0.5], [wr - 0.004, h * 0.82], [wr - 0.02, h * 0.97], [wr - 0.06, h * 1.0], [rr2 + 0.02, h * 0.9], [rr2 * 0.99, h * 0.76]];
    const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), 64); g.rotateZ(Math.PI / 2); return g;
  })();
  const tireMat = SM({ color: 0xffffff, map: tireTex(d.tire), bumpMap: tireBump(d.tire), bumpScale: 1.2, roughness: 0.88, metalness: 0 });
  const RIM = {
    hubcap: { color: 0x9ea4ab, metal: 0.5, rough: 0.45 }, nismo: { color: 0x2a2c30, metal: 0.85, rough: 0.35, accent: 0xc8141c }, loop: { color: 0xc9cdd3, metal: 0.95, rough: 0.2 },
    blade: { color: 0x15161a, metal: 0.6, rough: 0.35, face: 0xc5c9ce }, twin5: { color: 0x4a4d52, metal: 0.95, rough: 0.28 },
  }[d.rim];
  const rimMat = SM({ color: RIM.color, metalness: RIM.metal, roughness: RIM.rough, envMapIntensity: 1.3 });
  const faceMat = RIM.face ? SM({ color: RIM.face, metalness: 1, roughness: 0.15 }) : rimMat;
  const discMat = SM({ map: discTex(d.discDrill), metalness: 0.9, roughness: 0.35 });
  const calMat = SM({ color: d.caliper, metalness: 0.3, roughness: 0.3 });
  const nut = SM({ color: 0xd0d4d9, metalness: 1, roughness: 0.2 });
  const faceX = tw * 0.42;
  // géométries de rayons (une fois par modèle)
  const spokes = [];
  const mkSpoke = (outline, depth, mat, angle0 = 0, n = 5, dish = 0.06) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(p => new THREE.Vector2(p[0], p[1]))), { depth, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2, curveSegments: 6 });
    g.translate(0, 0, -depth / 2); g.rotateY(Math.PI / 2);
    // creusement (dish) : les extrémités extérieures reculent
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getY(i), p.getZ(i)); p.setX(i, p.getX(i) - dish * Math.pow(Math.max(0, 1 - r / rr2), 1.2)); } g.computeVertexNormals();
    spokes.push({ g, mat, angle0, n });
  };
  const R0 = rr2 * 0.2, R1 = rr2 * 0.94;
  if (d.rim === 'nismo') { for (const off of [-0.11, 0.11]) mkSpoke([[off * 0.25 - 0.016, R0], [off * 0.25 + 0.016, R0], [off + 0.02, R1], [off - 0.02, R1]], 0.035, rimMat, 0, 5, 0.05); }
  else if (d.rim === 'twin5') { for (const off of [-0.075, 0.075]) mkSpoke(soft([[off * 0.3 - 0.018, R0], [off * 0.3 + 0.018, R0], [off + 0.018, R1], [off - 0.018, R1]], 1), 0.04, rimMat, 0, 5, 0.07); }
  else if (d.rim === 'loop') { mkSpoke(soft([[-0.03, R0], [0.03, R0], [0.075, R1], [0.03, R1], [0, R0 + 0.06], [-0.03, R1], [-0.075, R1]], 1), 0.035, rimMat, 0, 5, 0.04); }
  else if (d.rim === 'blade') { const bl = []; for (let k = 0; k <= 8; k++) { const t = k / 8, r = lerp(R0, R1, t); bl.push([Math.sin(t * 1.1) * 0.06 + 0.018, r]); } for (let k = 8; k >= 0; k--) { const t = k / 8, r = lerp(R0, R1, t); bl.push([Math.sin(t * 1.1) * 0.06 - 0.018, r]); } mkSpoke(bl, 0.03, faceMat, 0, 10, 0.03); }
  const mkWheel = (x, zAxle, front, right) => {
    const w = new THREE.Group(); w.position.set(x, wr, Z(zAxle)); root.add(w);
    const dir = new THREE.Group(); if (right) dir.rotation.y = Math.PI; w.add(dir);
    const spin = new THREE.Group(); dir.add(spin);
    const tire = new THREE.Mesh(profile, tireMat); tire.castShadow = true; spin.add(tire);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rr2 * 0.985, rr2 * 0.985, tw * 0.8, 40, 1, true), SM({ color: 0x2a2c30, metalness: 0.9, roughness: 0.45, side: THREE.DoubleSide })); barrel.rotation.z = Math.PI / 2; spin.add(barrel);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(rr2 * 0.985, 0.011, 10, 56), RIM.accent ? SM({ color: RIM.accent, metalness: 0.5, roughness: 0.3 }) : rimMat); lip.rotation.y = Math.PI / 2; lip.position.x = faceX; spin.add(lip);
    if (d.rim === 'hubcap') {
      const cap = new THREE.Mesh(new THREE.CircleGeometry(rr2 * 0.98, 40), SM({ map: hubcapTex(), metalness: 0.45, roughness: 0.4 })); cap.rotation.y = Math.PI / 2; cap.position.x = faceX + 0.004; spin.add(cap);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(rr2 * 0.98, 32, 8, 0, Math.PI * 2, 0, 0.35), SM({ color: 0x9ea4ab, metalness: 0.5, roughness: 0.4, transparent: true, opacity: 0.0 })); spin.add(dome);
    } else {
      const back = new THREE.Mesh(new THREE.CylinderGeometry(rr2 * 0.97, rr2 * 0.9, 0.02, 40), SM({ color: 0x0c0d0f, metalness: 0.5, roughness: 0.6 })); back.rotation.z = Math.PI / 2; back.position.x = faceX - 0.08; spin.add(back);
      for (const s of spokes) for (let k = 0; k < s.n; k++) { const h = new THREE.Group(); h.rotation.x = s.angle0 + k / s.n * Math.PI * 2; h.position.x = faceX - 0.025; h.add(new THREE.Mesh(s.g, s.mat)); spin.add(h); }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(rr2 * 0.24, rr2 * 0.27, 0.045, 28), rimMat); hub.rotation.z = Math.PI / 2; hub.position.x = faceX - 0.02; spin.add(hub);
      const capM = new THREE.Mesh(new THREE.CircleGeometry(rr2 * 0.13, 24), SM({ map: logoTex({ z370: 'nissan', mini: 'mini', megane: 'renault', rs7: 'audi' }[spec.id]), transparent: true, metalness: 0.6, roughness: 0.3 })); capM.rotation.y = Math.PI / 2; capM.position.x = faceX + 0.005; spin.add(capM);
      for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + Math.PI / 5, n = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.02, 6), nut); n.rotation.z = Math.PI / 2; n.position.set(faceX - 0.002, Math.cos(a) * rr2 * 0.19, Math.sin(a) * rr2 * 0.19); spin.add(n); }
    }
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(rr2 * 0.82, rr2 * 0.82, 0.03, 48), [SM({ color: 0x77797d, metalness: 0.9, roughness: 0.4 }), discMat, discMat]); disc.rotation.z = Math.PI / 2; disc.position.x = faceX - 0.13; spin.add(disc);
    // étrier (fixe, ne tourne pas)
    const cs = new THREE.Shape(); cs.absarc(0, 0, rr2 * 0.86, Math.PI * 0.62, Math.PI * 0.38, true); cs.absarc(0, 0, rr2 * 0.6, Math.PI * 0.38, Math.PI * 0.62, false);
    const cg = new THREE.ExtrudeGeometry(cs, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3 }); cg.translate(0, 0, -0.035); cg.rotateY(Math.PI / 2);
    const cal = new THREE.Mesh(cg, calMat); cal.position.x = faceX - 0.1; cal.rotation.x = -0.5; dir.add(cal);
    return { root: w, spin, front, right, baseY: wr };
  };
  const tx = spec.track / 2;
  return [mkWheel(tx, ctx.axF, true, false), mkWheel(-tx, ctx.axF, true, true), mkWheel(tx, ctx.axR, false, false), mkWheel(-tx, ctx.axR, false, true)];
}

// ------------------------------------------------------------------ styles propres à chaque modèle
// Coordonnées vue de face/arrière : x (côté droit de l'image = gauche de la voiture), y hauteur. Les pièces sont symétrisées.
const logoPart = (c, kind, x, y, w, h, where = 'front', off = 0.008) => { const mat = new THREE.MeshStandardMaterial({ map: logoTex(kind), transparent: true, metalness: 0.7, roughness: 0.25, depthWrite: false }); const o = rr(x, y, w, h, 0.001, 1), fl = where === 'rear' ? -1 : 1; return c[where](o, mat, off, { mirror: false, uv: (a, b) => [fl * (a - x) / w + 0.5, (b - y) / h + 0.5] }); };
const platePart = (c, y, where, off = 0.006) => { const o = rr(0, y, 0.52, 0.112, 0.008, 3), fl = where === 'rear' ? -1 : 1; return c[where](o, c.mats.plateMat, off, { mirror: false, uv: (a, b) => [fl * a / 0.52 + 0.5, (b - y) / 0.112 + 0.5] }); };
const grillePart = (c, outline, kind, where, off, bg, fg, scale = 4) => { const mat = new THREE.MeshStandardMaterial({ map: grilleTex(kind, bg, fg), roughness: 0.45, metalness: 0.4 }); return c[where](outline, mat, off, { mirror: false, fit: true, uv: (a, b) => [a * scale, b * scale] }); };
const STYLE = {
  // ------------------------------ Volkswagen Polo 6N2 (1999-2001) : doubles optiques rondes sous verre clair, petite calandre à lamelles
  polo: {
    doorLines: b => [[[1.4, 0.3], [1.4, 0.98]], [[2.52, 0.3], [2.58, 0.97]], [[0.06, 0.56], [0.08, 0.95]]],
    hoodLines: b => [[[-0.62, 2.82], [0.62, 2.82]]],
    rearLines: b => [[[-0.58, 0.56], [0.58, 0.56]]],
    mirrorRepeater: false,
    build(c) {
      const { front, rear, side, mats: m, d } = c;
      const hl = soft([[0.3, 0.6], [0.66, 0.6], [0.73, 0.64], [0.72, 0.725], [0.62, 0.745], [0.3, 0.73]], 2);
      front(offsetPoly(hl, 0.005), m.gloss, 0.002, { holes: [hl] });
      front(hl, m.housing, 0.002);
      for (const [cx, r] of [[0.41, 0.06], [0.565, 0.066]]) { front(ell(cx, 0.668, r), m.reflector, 0.004); front(ell(cx, 0.668, r * 0.35), m.headCore, 0.006); }
      front(soft([[0.655, 0.63], [0.715, 0.645], [0.71, 0.715], [0.655, 0.72]], 1), m.amber, 0.006);
      front(hl, m.lens, 0.011);
      const gr = soft([[-0.27, 0.62], [0.27, 0.62], [0.28, 0.72], [-0.28, 0.72]], 1); grillePart(c, gr, 'slats', 'front', 0.002, '#0a0b0d', '#25272b', 3);
      front(offsetPoly(gr, 0.01), m.chrome, 0.003, { holes: [gr], mirror: false });
      logoPart(c, 'vw', 0, 0.67, 0.11, 0.11);
      front(soft([[-0.42, 0.29], [0.42, 0.29], [0.45, 0.33], [-0.45, 0.33]], 1), m.trim, 0.002, { mirror: false });
      platePart(c, 0.475, 'front');
      // arrière : feux verticaux dans les angles du hayon
      const tl = soft([[0.47, 0.62], [0.64, 0.62], [0.66, 0.9], [0.53, 0.9], [0.47, 0.86]], 1);
      rear(tl, m.tailMat, 0.005); c.lights.tail.push(m.tailMat);
      rear(rr(0.565, 0.67, 0.13, 0.06, 0.01), m.revMat, 0.008); rear(rr(0.57, 0.83, 0.12, 0.05, 0.01), m.amber, 0.008);
      rear(offsetPoly(tl, 0.01), m.trim, 0.003, { holes: [tl] });
      rear(rr(0, 0.4, 1.62, 0.1, 0.03), m.trim, 0.008, { mirror: false, fit: true });
      platePart(c, 0.66, 'rear'); logoPart(c, 'vw', 0, 0.8, 0.1, 0.1, 'rear'); logoPart(c, 'polo', 0.38, 0.76, 0.14, 0.06, 'rear', 0.006);
      // baguette de protection latérale
      side(strip([[0.75, 0.52], [3.0, 0.52]], 0.045), m.trim, 0.008);
      // antenne de toit, essuie-glace arrière, trappe à carburant
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.005, 0.42, 6), m.trim); ant.position.set(0, c.body.at(1.95).yt + 0.18, 1.95); ant.rotation.x = 0.45; c.add(ant);
      const rw = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.012, 0.015), m.gloss); rw.position.set(0.05, 1.0, c.body.zRear(0, 1.0) - 0.02); rw.rotation.z = 0.3; c.add(rw);
      side(ell(0.55, 0.82, 0.055, 0.055), new THREE.MeshBasicMaterial({ color: 0x0a0a0b }), 0.002, { mirror: false });
      // échappement simple à gauche (côté conducteur opposé)
      exhaust(c, [[-0.42, 0.24, 0.03]], m.chrome);
    },
  },
  // ------------------------------ Nissan 370Z Nismo : phares "boomerang", bouclier Nismo à grande bouche, LED verticales, aileron noir
  z370: {
    doorLines: b => [[[1.3, 0.28], [1.25, 1.0]], [[2.68, 0.28], [2.74, 0.98]]],
    hoodLines: b => [[[-0.55, 2.98], [0.55, 2.98]], [[0.62, 3.0], [0.66, 3.9]], [[-0.62, 3.0], [-0.66, 3.9]]],
    rearLines: b => [[[-0.6, 0.8], [0.6, 0.8]]],
    mirrorRepeater: false,
    build(c) {
      const { front, rear, side, top, mats: m, d, body } = c;
      const hl = soft([[0.38, 0.69], [0.6, 0.715], [0.78, 0.77], [0.86, 0.78], [0.86, 0.72], [0.74, 0.66], [0.52, 0.64], [0.38, 0.65]], 2);
      front(hl, m.housing, 0.002); front(ell(0.52, 0.675, 0.042), m.reflector, 0.004); front(ell(0.52, 0.675, 0.03), m.headCore, 0.006);
      front(ell(0.66, 0.705, 0.038), m.reflector, 0.004); front(ell(0.66, 0.705, 0.027), m.headCore, 0.006);
      front(strip([[0.42, 0.655], [0.6, 0.68], [0.8, 0.74]], 0.012), m.drl, 0.006);
      front(hl, m.lens, 0.011); front(offsetPoly(hl, 0.008), m.trim, 0.002, { holes: [hl] });
      // bouche Nismo (nid d'abeille) et lèvre rouge
      const mouth = soft([[-0.46, 0.27], [0.46, 0.27], [0.56, 0.36], [0.5, 0.53], [-0.5, 0.53], [-0.56, 0.36]], 2);
      grillePart(c, mouth, 'mesh', 'front', 0.002, '#040405', '#2a2c31', 5); front(offsetPoly(mouth, 0.012), m.gloss, 0.003, { holes: [mouth], mirror: false });
      front(strip([[-0.84, 0.235], [0.84, 0.235]], 0.03), new THREE.MeshPhysicalMaterial({ color: 0xc8141c, clearcoat: 1, roughness: 0.3 }), 0.012, { mirror: false });
      front(rr(0.72, 0.4, 0.035, 0.17, 0.012), m.drl, 0.004);      // LED verticales Nismo
      front(offsetPoly(rr(0.72, 0.4, 0.035, 0.17, 0.012), 0.012), m.gloss, 0.002, { holes: [rr(0.72, 0.4, 0.035, 0.17, 0.012)] });
      logoPart(c, 'nissan', 0, 0.6, 0.12, 0.12); platePart(c, 0.415, 'front', 0.02);
      // arrière : feux boomerang, diffuseur, échappements
      const tl = soft([[0.5, 0.86], [0.66, 0.875], [0.86, 0.88], [0.9, 0.78], [0.82, 0.73], [0.78, 0.82], [0.6, 0.84], [0.5, 0.83]], 2);
      rear(tl, m.tailMat, 0.005); rear(strip([[0.53, 0.85], [0.8, 0.86], [0.86, 0.77]], 0.015), m.tailLed, 0.007); c.lights.tail.push(m.tailMat);
      rear(offsetPoly(tl, 0.008), m.trim, 0.003, { holes: [tl] });
      rear(rr(0, 0.36, 1.2, 0.09, 0.03), m.gloss, 0.006, { mirror: false, fit: true });
      for (let k = -3; k <= 3; k++) rear(rr(k * 0.12, 0.35, 0.015, 0.08, 0.004), m.trim, 0.012, { mirror: false });
      rear(rr(0.62, 0.38, 0.2, 0.025, 0.008), new THREE.MeshStandardMaterial({ color: 0xc8141c, emissive: 0x500000, roughness: 0.3 }), 0.006);
      platePart(c, 0.62, 'rear', 0.004); logoPart(c, 'z', 0.0, 0.8, 0.09, 0.09, 'rear', 0.008); logoPart(c, 'nismo', -0.48, 0.73, 0.22, 0.07, 'rear', 0.006);
      exhaust(c, [[0.48, 0.33, 0.048], [-0.48, 0.33, 0.048]], m.chrome);
      c.sideBadge(rr(3.38, 0.86, 0.09, 0.06, 0.01), new THREE.MeshStandardMaterial({ map: logoTex('z'), transparent: true, metalness: 0.8, roughness: 0.2 }), 0.006, 3.38, 0.86, 0.09, 0.06);
      // aileron NISMO
      const wing = new THREE.Group(); c.add(wing);
      const zW = 0.4, yW = body.at(zW).yt;
      const bladeS = new THREE.Shape(soft([[-0.17, 0], [0.12, -0.012], [0.17, 0.006], [0.0, 0.026], [-0.17, 0.016]], 1).map(p => new THREE.Vector2(p[0], p[1])));
      const blade = new THREE.ExtrudeGeometry(bladeS, { depth: 1.5, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 2 }); blade.translate(0, 0, -0.75); blade.rotateY(Math.PI / 2);
      const bm = new THREE.Mesh(blade, m.gloss); bm.position.set(0, yW + 0.13, zW); bm.castShadow = true; wing.add(bm);
      c.pair(s => { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.14, 0.09), m.gloss); leg.position.set(s * 0.46, yW + 0.065, zW + 0.02); leg.rotation.x = -0.15; wing.add(leg); const ep = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.07, 0.3), m.gloss); ep.position.set(s * 0.755, yW + 0.14, zW); wing.add(ep); });
    },
  },
  // ------------------------------ Mini Cooper F56 : phares ronds avec anneau LED, calandre hexagonale chromée, feux Union Jack, élargisseurs noirs
  mini: {
    doorLines: b => [[[1.3, 0.3], [1.3, 1.0]], [[2.6, 0.3], [2.66, 0.99]]],
    hoodLines: b => [[[-0.7, 3.1], [0.7, 3.1]]],
    rearLines: b => [[[-0.6, 0.6], [0.6, 0.6]]],
    mirrorRepeater: true,
    build(c) {
      const { front, rear, side, mats: m } = c;
      const cx = 0.5, cy = 0.73, R = 0.12;
      front(ell(cx, cy, R + 0.018), m.chrome, 0.004, { holes: [ell(cx, cy, R)] });
      front(ell(cx, cy, R), m.housing, 0.002); front(ell(cx, cy, R * 0.82), m.drl, 0.006, { holes: [ell(cx, cy, R * 0.72)] });
      front(ell(cx, cy, R * 0.42), m.reflector, 0.004); front(ell(cx, cy, R * 0.3), m.headCore, 0.006);
      front(ell(cx, cy, R), m.lens, 0.011);
      const hex = []; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; hex.push([Math.cos(a) * 0.33, 0.5 + Math.sin(a) * 0.14]); }
      const hx = soft(hex, 1); grillePart(c, hx, 'slats', 'front', 0.002, '#060607', '#2c2e34', 3);
      front(offsetPoly(hx, 0.022), m.chrome, 0.006, { holes: [hx], mirror: false });
      front(strip([[-0.3, 0.5], [0.3, 0.5]], 0.025), m.chrome, 0.004, { mirror: false });
      logoPart(c, 'mini', 0, 0.71, 0.2, 0.11, 'front', 0.01);
      front(soft([[-0.42, 0.29], [0.42, 0.29], [0.48, 0.35], [-0.48, 0.35]], 1), m.trim, 0.004, { mirror: false });
      front(ell(0.6, 0.37, 0.035), m.headCore, 0.006); front(ell(0.6, 0.37, 0.048), m.chrome, 0.004, { holes: [ell(0.6, 0.37, 0.035)] });
      platePart(c, 0.3, 'front', 0.02);
      // feux Union Jack verticaux
      const tl = rr(0.66, 0.79, 0.15, 0.25, 0.04);
      c.rear(tl, new THREE.MeshStandardMaterial({ map: unionJack(), emissive: 0xffffff, emissiveMap: unionJack(), emissiveIntensity: 0.4, roughness: 0.2 }), 0.004, { uv: (a, b) => [(Math.abs(a) - 0.66) / 0.15 + 0.5, (b - 0.79) / 0.25 + 0.5] });
      rear(tl, m.lens, 0.01); rear(offsetPoly(tl, 0.016), m.chrome, 0.004, { holes: [tl] }); c.lights.tail.push(m.tailMat);
      rear(rr(0, 0.4, 1.5, 0.1, 0.03), m.trim, 0.008, { mirror: false, fit: true }); rear(rr(0.5, 0.33, 0.1, 0.03, 0.01), m.revMat, 0.012);
      platePart(c, 0.66, 'rear'); logoPart(c, 'mini', 0, 0.86, 0.2, 0.11, 'rear', 0.008);
      side(rr(3.3, 0.8, 0.14, 0.06, 0.02), m.chrome, 0.006); side(rr(3.3, 0.8, 0.07, 0.02, 0.01), m.amber, 0.009);
      exhaust(c, [[0.35, 0.26, 0.035]], m.chrome);
      // becquet de toit noir et feu stop
      const rz = 0.3, ry = c.body.at(rz).yt; const sp = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.035, 0.16), m.gloss); sp.position.set(0, ry + 0.0, rz - 0.03); sp.rotation.x = 0.18; c.add(sp);
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.07, 4), m.gloss); fin.position.set(0, c.body.at(0.75).yt + 0.03, 0.75); fin.scale.set(0.5, 1, 2.2); c.add(fin);
    },
    mirrorMat: c => c.mats.gloss,
  },
  // ------------------------------ Renault Mégane IV : signature lumineuse en "C", grand losange, feux arrière étirés
  megane: {
    doorLines: b => [[[1.92, 0.3], [1.95, 1.08]], [[2.98, 0.3], [3.02, 1.05]], [[0.95, 0.4], [1.0, 1.08]], [[0.06, 0.6], [0.1, 0.98]]],
    hoodLines: b => [[[-0.6, 3.18], [0.6, 3.18]], [[0.66, 3.2], [0.7, 4.0]], [[-0.66, 3.2], [-0.7, 4.0]]],
    rearLines: b => [[[-0.62, 0.62], [0.62, 0.62]]],
    mirrorRepeater: true,
    build(c) {
      const { front, rear, side, mats: m } = c;
      const hl = soft([[0.34, 0.68], [0.62, 0.705], [0.8, 0.72], [0.86, 0.68], [0.82, 0.635], [0.6, 0.63], [0.36, 0.645]], 2);
      front(hl, m.housing, 0.002); for (const [x, y] of [[0.46, 0.665], [0.6, 0.672], [0.72, 0.678]]) { front(ell(x, y, 0.026), m.reflector, 0.004); front(ell(x, y, 0.018), m.headCore, 0.006); }
      front(hl, m.lens, 0.011); front(offsetPoly(hl, 0.008), m.trim, 0.002, { holes: [hl] });
      // signature en C : remonte du bouclier jusqu'au phare
      front(strip([[0.79, 0.69], [0.815, 0.64], [0.82, 0.56], [0.8, 0.48], [0.74, 0.43]], 0.022), m.drl, 0.008);
      const gr = soft([[-0.3, 0.62], [0.3, 0.62], [0.34, 0.69], [-0.34, 0.69]], 1); grillePart(c, gr, 'dots', 'front', 0.002, '#050506', '#24262b', 6);
      front(strip([[-0.33, 0.695], [0.33, 0.695]], 0.016), m.chrome, 0.006, { mirror: false }); front(strip([[-0.3, 0.618], [0.3, 0.618]], 0.01), m.chrome, 0.006, { mirror: false });
      logoPart(c, 'renault', 0, 0.66, 0.11, 0.17, 'front', 0.014);
      const low = soft([[-0.5, 0.32], [0.5, 0.32], [0.6, 0.44], [-0.6, 0.44]], 2); grillePart(c, low, 'honey', 'front', 0.002, '#050506', '#25272c', 5); front(offsetPoly(low, 0.012), m.gloss, 0.003, { holes: [low], mirror: false });
      platePart(c, 0.5, 'front', 0.012);
      // arrière : feux en LED étirés vers le logo
      const tl = soft([[0.2, 0.89], [0.56, 0.9], [0.84, 0.91], [0.89, 0.86], [0.84, 0.83], [0.5, 0.84], [0.22, 0.86]], 2);
      rear(tl, m.tailMat, 0.005); rear(strip([[0.24, 0.875], [0.55, 0.878], [0.84, 0.885]], 0.01), m.tailLed, 0.007); rear(strip([[0.6, 0.855], [0.84, 0.86]], 0.008), m.tailLed, 0.007); c.lights.tail.push(m.tailMat);
      rear(offsetPoly(tl, 0.008), m.trim, 0.003, { holes: [tl] });
      logoPart(c, 'renault', 0, 0.87, 0.09, 0.14, 'rear', 0.01); logoPart(c, 'megane', 0, 0.72, 0.3, 0.05, 'rear', 0.006);
      rear(rr(0, 0.38, 1.3, 0.09, 0.03), m.gloss, 0.008, { mirror: false, fit: true }); rear(rr(0.5, 0.35, 0.18, 0.03, 0.01), m.chrome, 0.012);
      platePart(c, 0.6, 'rear');
      c.sideBadge(rr(3.62, 0.74, 0.1, 0.035, 0.008), new THREE.MeshStandardMaterial({ map: logoTex('bose'), transparent: true, roughness: 0.3, metalness: 0.4 }), 0.005, 3.62, 0.74, 0.1, 0.035);
      const rz = 0.18, ry = c.body.at(rz).yt; const sp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.03, 0.15), m.paint); sp.position.set(0, ry - 0.005, rz - 0.04); sp.rotation.x = 0.12; c.add(sp);
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.07, 4), m.paint); fin.position.set(0, c.body.at(0.9).yt + 0.03, 0.9); fin.scale.set(0.5, 1, 2.4); c.add(fin);
    },
  },
  // ------------------------------ Audi RS7 Sportback C7 : calandre Singleframe nid d'abeille, prises d'air latérales, 2 sorties ovales, becquet escamotable
  rs7: {
    doorLines: b => [[[2.43, 0.28], [2.43, 1.1]], [[3.6, 0.28], [3.64, 1.07]], [[1.2, 0.36], [1.24, 1.1]]],
    hoodLines: b => [[[-0.66, 3.84], [0.66, 3.84]], [[0.7, 3.85], [0.74, 4.75]], [[-0.7, 3.85], [-0.74, 4.75]]],
    rearLines: b => [[[-0.7, 0.68], [0.7, 0.68]]],
    mirrorRepeater: true,
    mirrorMat: c => c.mats.satin,
    build(c) {
      const { front, rear, side, mats: m, body } = c;
      const hl = soft([[0.4, 0.7], [0.66, 0.715], [0.86, 0.72], [0.91, 0.685], [0.86, 0.645], [0.6, 0.64], [0.42, 0.655]], 2);
      front(hl, m.housing, 0.002); for (const [x, y] of [[0.52, 0.672], [0.66, 0.678]]) { front(ell(x, y, 0.03), m.reflector, 0.004); front(ell(x, y, 0.02), m.headCore, 0.006); }
      front(strip([[0.43, 0.66], [0.62, 0.652], [0.82, 0.66], [0.88, 0.695]], 0.012), m.drl, 0.006);
      for (let k = 0; k < 5; k++) front(rr(0.47 + k * 0.08, 0.698, 0.05, 0.008, 0.003), m.drl, 0.006);
      front(hl, m.lens, 0.011); front(offsetPoly(hl, 0.008), m.trim, 0.002, { holes: [hl] });
      const sf = soft([[-0.4, 0.69], [0.4, 0.69], [0.47, 0.61], [0.4, 0.31], [-0.4, 0.31], [-0.47, 0.61]], 1);
      grillePart(c, sf, 'honey', 'front', 0.002, '#020203', '#34373d', 5); front(offsetPoly(sf, 0.016), new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 1, roughness: 0.25 }), 0.006, { holes: [sf], mirror: false });
      logoPart(c, 'audi', 0, 0.63, 0.26, 0.09, 'front', 0.012); logoPart(c, 'rs7', -0.3, 0.56, 0.11, 0.05, 'front', 0.008);
      const si = soft([[0.5, 0.3], [0.7, 0.3], [0.76, 0.37], [0.74, 0.5], [0.53, 0.49]], 2);
      grillePart(c, si, 'honey', 'front', 0.002, '#020203', '#34373d', 5); front(offsetPoly(si, 0.012), m.gloss, 0.003, { holes: [si] }); grillePart(c, si.map(p => [-p[0], p[1]]).reverse(), 'honey', 'front', 0.002, '#020203', '#34373d', 5);
      front(strip([[-0.8, 0.22], [0.8, 0.22]], 0.035), m.gloss, 0.012, { mirror: false });
      logoPart(c, 'quattro', 0.62, 0.26, 0.14, 0.035, 'front', 0.016);
      platePart(c, 0.4, 'front', 0.012);
      // arrière
      const tl = soft([[0.36, 0.95], [0.66, 0.97], [0.86, 0.98], [0.92, 0.93], [0.86, 0.885], [0.5, 0.885], [0.38, 0.9]], 2);
      rear(tl, m.tailMat, 0.005); rear(strip([[0.4, 0.93], [0.66, 0.935], [0.88, 0.95]], 0.012), m.tailLed, 0.007); for (let k = 0; k < 6; k++) rear(rr(0.46 + k * 0.07, 0.905, 0.04, 0.012, 0.003), m.tailLed, 0.007); c.lights.tail.push(m.tailMat);
      rear(offsetPoly(tl, 0.008), m.trim, 0.003, { holes: [tl] });
      logoPart(c, 'audi', 0, 0.86, 0.24, 0.085, 'rear', 0.01); logoPart(c, 'rs7', 0.55, 0.8, 0.12, 0.055, 'rear', 0.008);
      const df = soft([[-0.82, 0.3], [0.82, 0.3], [0.86, 0.42], [-0.86, 0.42]], 1); rear(df, m.gloss, 0.012, { mirror: false, fit: true });
      for (let k = -2; k <= 2; k++) rear(rr(k * 0.1, 0.34, 0.012, 0.07, 0.003), m.trim, 0.022, { mirror: false });
      rear(rr(0.7, 0.42, 0.12, 0.03, 0.01), m.tailLed, 0.012); platePart(c, 0.62, 'rear');
      exhaust(c, [[0.56, 0.34, 0.055, 1.7], [-0.56, 0.34, 0.055, 1.7]], m.chrome);
      // becquet escamotable (sort au-dessus de 120 km/h)
      const sz = 0.18, sy = body.at(sz).yt; const sp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.02, 0.17), m.paint); sp.position.set(0, sy + 0.005, sz); sp.userData.base = sy + 0.005; c.add(sp); c.spoiler = sp;
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.07, 4), m.paint); fin.position.set(0, body.at(2.1).yt + 0.03, 2.1); fin.scale.set(0.5, 1, 2.4); c.add(fin);
    },
  },
};
function exhaust(c, list, mat) {
  for (const [x, y, r, ov = 1] of list) {
    let z = c.body.zRear(x, y + 0.07); if (!isFinite(z)) z = c.body.zRear(x * 0.8, y + 0.12); if (!isFinite(z)) z = 0.06; z += 0.02;
    const g = new THREE.CylinderGeometry(r, r * 0.92, 0.16, 28, 1, true); const o = new THREE.Mesh(g, [mat]); o.material = mat; o.rotation.x = Math.PI / 2; o.position.set(x, y, z - 0.04); o.scale.set(ov, 1, 1); c.add(o);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, 0.005, 8, 28), mat); lip.position.set(x, y, z - 0.12); lip.scale.set(ov, 1, 1); c.add(lip);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(r * 0.8, 24), new THREE.MeshBasicMaterial({ color: 0x050505 })); inner.rotation.y = Math.PI; inner.position.set(x, y, z - 0.06); inner.scale.set(ov, 1, 1); c.add(inner);
  }
}

// met à jour l'apparence d'une voiture à partir de l'état physique (roues, direction, assiette, feux)
export function poseCar(model, s, f = {}) {
  model.pivot.rotation.x = s.pitch || 0; model.pivot.rotation.z = -(s.roll || 0);
  const sa = s.steer || 0;
  for (const w of model.wheels) { if (w.front) w.root.rotation.y = sa; w.spin.rotation.x = (w.right ? -1 : 1) * (s.wheelRot || 0); }
  if (model.steerWheel) model.steerWheel.rotation.z = -sa * 8;
  const lightsOn = !!f.lights, brake = !!f.brake, rev = !!f.reverse;
  model.mats.head.emissiveIntensity = lightsOn ? 4 : 0.15;
  model.mats.drl.emissiveIntensity = lightsOn ? 3 : 1.6;
  model.mats.tail.emissiveIntensity = brake ? 4.5 : lightsOn ? 1.6 : 0.3;
  model.mats.tailLed.emissiveIntensity = brake ? 6 : lightsOn ? 3 : 0.8;
  model.mats.rev.emissiveIntensity = rev ? 3 : 0;
  if (model.spoiler) { const up = Math.abs(s.vx || 0) * 3.6 > 120 ? 1 : 0; model.spoiler.userData.k = lerp(model.spoiler.userData.k || 0, up, 0.05); model.spoiler.position.y = model.spoiler.userData.base + model.spoiler.userData.k * 0.06; model.spoiler.rotation.x = -model.spoiler.userData.k * 0.12; }
  model.beam.visible = lightsOn && !!f.night;
}
