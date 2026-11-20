// Textures procédurales (aucune image externe) : couleur + bump-map pour que la lampe torche "accroche" le relief.
import * as THREE from 'three';

const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(canvas, srgb = true, repeat = false) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
function speckle(ctx, w, h, n, alpha, light = true) {
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = rnd(0.02, alpha);
    ctx.fillStyle = Math.random() < 0.5 && light ? '#fff' : '#000';
    const s = rnd(1, 3); ctx.fillRect(rnd(w), rnd(h), s, s);
  }
  ctx.globalAlpha = 1;
}
function streaks(ctx, w, h, n, color, maxLen) {
  for (let i = 0; i < n; i++) {
    const x = rnd(w), y = rnd(h * 0.5), len = rnd(maxLen * 0.2, maxLen), ww = rnd(3, 16);
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, color + '00'); g.addColorStop(0.2, color + '55'); g.addColorStop(1, color + '00');
    ctx.fillStyle = g; ctx.fillRect(x, y, ww, len);
  }
}
function grime(ctx, w, h) {
  const g = ctx.createLinearGradient(0, h, 0, h * 0.55);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, h * 0.55, w, h * 0.45);
  const g2 = ctx.createLinearGradient(0, 0, 0, h * 0.25);
  g2.addColorStop(0, 'rgba(0,0,0,0.4)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h * 0.25);
}
function cracks(ctx, w, h, n, bump) {
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    let x = rnd(w), y = rnd(h);
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += rnd(-14, 14); y += rnd(4, 22); ctx.lineTo(x, y); }
    ctx.strokeStyle = bump ? '#000' : 'rgba(0,0,0,0.55)'; ctx.lineWidth = rnd(0.8, 2); ctx.stroke();
  }
}

// ------------------------------------------------------------ MURS (3 variantes)
function brickWall() {
  const W = 512, H = 512, [c, x] = mk(W, H), [b, bx] = mk(W, H);
  x.fillStyle = '#2a1b18'; x.fillRect(0, 0, W, H); bx.fillStyle = '#000'; bx.fillRect(0, 0, W, H);
  const bh = 32, bw = 64;
  for (let r = 0; r < H / bh; r++) {
    const off = (r % 2) * bw / 2;
    for (let i = -1; i < W / bw + 1; i++) {
      const px = i * bw + off, py = r * bh;
      const l = rnd(18, 32), hue = rnd(5, 20);
      x.fillStyle = `hsl(${hue},${rnd(30, 50)}%,${l}%)`; x.fillRect(px + 2, py + 2, bw - 4, bh - 4);
      const v = Math.floor(rnd(110, 235)); bx.fillStyle = `rgb(${v},${v},${v})`; bx.fillRect(px + 2, py + 2, bw - 4, bh - 4);
    }
  }
  speckle(x, W, H, 7000, 0.18); streaks(x, W, H, 10, '#0a0605', 380); grime(x, W, H); cracks(x, W, H, 3, false); cracks(bx, W, H, 3, true);
  speckle(bx, W, H, 4000, 0.4);
  return [c, b];
}
function concreteWall() {
  const W = 512, H = 512, [c, x] = mk(W, H), [b, bx] = mk(W, H);
  x.fillStyle = '#3a3b3d'; x.fillRect(0, 0, W, H); bx.fillStyle = '#888'; bx.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) { x.globalAlpha = 0.05; x.fillStyle = Math.random() < 0.5 ? '#000' : '#9a9ea3'; x.fillRect(rnd(W), rnd(H), rnd(40, 160), rnd(30, 120)); }
  x.globalAlpha = 1;
  // joints de panneaux + boulons
  x.strokeStyle = '#141414'; bx.strokeStyle = '#000'; x.lineWidth = bx.lineWidth = 4;
  for (const p of [0, W / 2]) { x.beginPath(); x.moveTo(p, 0); x.lineTo(p, H); x.stroke(); bx.beginPath(); bx.moveTo(p, 0); bx.lineTo(p, H); bx.stroke(); }
  x.beginPath(); x.moveTo(0, H / 2); x.lineTo(W, H / 2); x.stroke(); bx.beginPath(); bx.moveTo(0, H / 2); bx.lineTo(W, H / 2); bx.stroke();
  for (const px of [18, W / 2 - 18, W / 2 + 18, W - 18]) for (const py of [18, H / 2 - 18, H / 2 + 18, H - 18]) {
    x.fillStyle = '#5b5750'; x.beginPath(); x.arc(px, py, 5, 0, 7); x.fill(); bx.fillStyle = '#fff'; bx.beginPath(); bx.arc(px, py, 5, 0, 7); bx.fill();
  }
  streaks(x, W, H, 14, '#5a2b0d', 420); // coulées de rouille
  streaks(x, W, H, 6, '#000000', 300);
  speckle(x, W, H, 9000, 0.2); grime(x, W, H); cracks(x, W, H, 4, false); cracks(bx, W, H, 4, true); speckle(bx, W, H, 5000, 0.4);
  return [c, b];
}
function tiledWall() {
  const W = 512, H = 512, [c, x] = mk(W, H), [b, bx] = mk(W, H);
  x.fillStyle = '#10201c'; x.fillRect(0, 0, W, H); bx.fillStyle = '#000'; bx.fillRect(0, 0, W, H);
  const s = 64;
  for (let r = 0; r < H / s; r++) for (let i = 0; i < W / s; i++) {
    const g = rnd(150, 185), dirt = r > 5 ? 0.55 : 1;
    x.fillStyle = `rgb(${g * 0.78 * dirt},${g * dirt},${g * 0.9 * dirt})`; x.fillRect(i * s + 2, r * s + 2, s - 4, s - 4);
    bx.fillStyle = '#ddd'; bx.fillRect(i * s + 2, r * s + 2, s - 4, s - 4);
    // reflet
    const gr = x.createLinearGradient(i * s, r * s, i * s + s, r * s + s); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(i * s + 2, r * s + 2, s - 4, s - 4);
  }
  // carreaux manquants
  for (let k = 0; k < 6; k++) { const i = Math.floor(rnd(W / s)), r = Math.floor(rnd(H / s)); x.fillStyle = '#1a1612'; x.fillRect(i * s + 2, r * s + 2, s - 4, s - 4); bx.fillStyle = '#222'; bx.fillRect(i * s + 2, r * s + 2, s - 4, s - 4); }
  // sang / moisissure
  for (let k = 0; k < 3; k++) {
    const px = rnd(W), py = rnd(H * 0.4);
    const gr = x.createRadialGradient(px, py, 2, px, py, rnd(30, 80)); gr.addColorStop(0, 'rgba(90,0,0,0.65)'); gr.addColorStop(1, 'rgba(90,0,0,0)');
    x.fillStyle = gr; x.fillRect(px - 90, py - 90, 180, 180);
    x.fillStyle = 'rgba(80,0,0,0.5)'; x.fillRect(px - 2, py, rnd(3, 7), rnd(60, 220));
  }
  speckle(x, W, H, 5000, 0.15); grime(x, W, H);
  return [c, b];
}

export function makeWallTextures() {
  return [brickWall(), concreteWall(), tiledWall()].map(([c, b]) => ({ map: tex(c, true, true), bump: tex(b, false, true) }));
}

// ------------------------------------------------------------ SOL
export function makeFloorTexture() {
  const W = 512, H = 512, [c, x] = mk(W, H), [b, bx] = mk(W, H);
  x.fillStyle = '#0c0c0e'; x.fillRect(0, 0, W, H); bx.fillStyle = '#000'; bx.fillRect(0, 0, W, H);
  const s = 128;
  for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) {
    const v = rnd(26, 44) + ((i + r) % 2) * 6;
    x.fillStyle = `rgb(${v},${v + 1},${v + 3})`; x.fillRect(i * s + 3, r * s + 3, s - 6, s - 6);
    bx.fillStyle = '#bbb'; bx.fillRect(i * s + 3, r * s + 3, s - 6, s - 6);
  }
  for (let k = 0; k < 8; k++) { // flaques / taches
    const px = rnd(W), py = rnd(H), r = rnd(20, 70);
    const gr = x.createRadialGradient(px, py, 1, px, py, r); gr.addColorStop(0, `rgba(${k % 3 ? '5,5,5' : '50,8,8'},0.55)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(px - r, py - r, r * 2, r * 2);
  }
  speckle(x, W, H, 12000, 0.14); cracks(x, W, H, 6, false); cracks(bx, W, H, 6, true); speckle(bx, W, H, 6000, 0.5);
  return { map: tex(c, true, true), bump: tex(b, false, true) };
}

export function makeCeilingTexture() {
  const W = 512, H = 512, [c, x] = mk(W, H), [b, bx] = mk(W, H);
  x.fillStyle = '#0a0a0b'; x.fillRect(0, 0, W, H); bx.fillStyle = '#000'; bx.fillRect(0, 0, W, H);
  const s = 128;
  for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) {
    const v = rnd(34, 52); x.fillStyle = `rgb(${v},${v},${v - 2})`; x.fillRect(i * s + 3, r * s + 3, s - 6, s - 6);
    bx.fillStyle = '#aaa'; bx.fillRect(i * s + 3, r * s + 3, s - 6, s - 6);
    for (let k = 0; k < 40; k++) { x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(i * s + rnd(s), r * s + rnd(s), 2, 2); }
  }
  streaks(x, W, H, 6, '#3a2b10', 200); speckle(x, W, H, 6000, 0.14);
  return { map: tex(c, true, true), bump: tex(b, false, true) };
}

// ------------------------------------------------------------ DÉCORS
export function makeHazardTexture() {
  const [c, x] = mk(128, 32);
  x.fillStyle = '#e6b800'; x.fillRect(0, 0, 128, 32); x.fillStyle = '#111';
  for (let i = -2; i < 10; i++) { x.beginPath(); x.moveTo(i * 24, 32); x.lineTo(i * 24 + 12, 32); x.lineTo(i * 24 + 28, 0); x.lineTo(i * 24 + 16, 0); x.fill(); }
  const t = tex(c, true, true); t.repeat.set(2, 1); return t;
}

export function makeTruckDecal(label = 'CAMION — DÉPÔT') {
  const W = 512, H = 512, [c, x] = mk(W, H);
  x.clearRect(0, 0, W, H);
  x.fillStyle = 'rgba(20,120,50,0.35)'; x.fillRect(0, 0, W, H);
  x.strokeStyle = '#22d36a'; x.lineWidth = 14; x.setLineDash([36, 26]); x.strokeRect(14, 14, W - 28, H - 28);
  x.setLineDash([]); x.fillStyle = '#3dff8a'; x.font = 'bold 54px "Courier New", monospace'; x.textAlign = 'center';
  x.fillText('DÉPÔT', W / 2, H / 2 + 6); x.font = 'bold 26px "Courier New", monospace'; x.fillText('apporte le butin ici', W / 2, H / 2 + 46);
  // flèches vers le bas
  x.beginPath(); x.moveTo(W / 2 - 40, H / 2 - 120); x.lineTo(W / 2 + 40, H / 2 - 120); x.lineTo(W / 2, H / 2 - 66); x.fill();
  return tex(c, true);
}

export function makeDoorTexture() {
  const W = 256, H = 288, [c, x] = mk(W, H);
  x.fillStyle = '#222a30'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#2f3a42'; for (let i = 0; i < 8; i++) x.fillRect(10, 10 + i * 34, W - 20, 28);
  x.fillStyle = '#e6b800'; x.fillRect(0, H - 40, W, 14); x.fillStyle = '#111';
  for (let i = 0; i < 20; i++) x.fillRect(i * 14, H - 40, 7, 14);
  x.fillStyle = '#ff2a2a'; x.font = 'bold 40px "Courier New", monospace'; x.textAlign = 'center'; x.fillText('SORTIE', W / 2, 100);
  x.font = 'bold 20px "Courier New", monospace'; x.fillText('VERROUILLÉE', W / 2, 128);
  x.strokeStyle = '#ff2a2a'; x.lineWidth = 8; x.strokeRect(8, 8, W - 16, H - 16);
  speckle(x, W, H, 3000, 0.2);
  return tex(c, true);
}

const GRAFFITI = [
  'COURS !', 'NE TE RETOURNE PAS', 'GOUTIER A PIQUÉ MON SANDWICH', 'TWIST VOIT TOUT', 'MIDAS = TOUT EN OR (SAUF LE WIFI)',
  'HOODIE A MIS LE CHAUFFAGE À 0', 'BOUCLETTE : 12 SHAMPOOINGS PERDUS', 'LA SORTIE ? PAR LÀ →', '← NON PAR LÀ', 'J\'AI FAIM', 'PAS DE WIFI ICI',
  'MAMAN ?', 'POURQUOI 3 LEVIERS ?', 'RESPIRE PAS TROP FORT', 'ÇA SENT LE KEBAB', 'AFK = MORT', 'ILS T\'ENTENDENT CRIER', 'CROUCH = LIFE',
  'VALER A LAISSÉ LA PORTE OUVERTE', 'NE FAIS PAS CONFIANCE AUX CHAUSSETTES DORÉES', 'GG', 'SKILL ISSUE', 'IL EST DERRIÈRE TOI',
];
export function makeGraffiti(text, i = 0) {
  const W = 512, H = 160, [c, x] = mk(W, H);
  x.clearRect(0, 0, W, H);
  const colors = ['#c21818', '#e8e8e8', '#e6b800', '#1b1b1b', '#2aa8ff'];
  x.fillStyle = colors[i % colors.length]; x.textAlign = 'center'; x.textBaseline = 'middle';
  let size = 64; x.font = `bold ${size}px Impact, "Arial Black", sans-serif`;
  while (x.measureText(text).width > W - 30 && size > 18) { size -= 4; x.font = `bold ${size}px Impact, "Arial Black", sans-serif`; }
  x.save(); x.translate(W / 2, H / 2); x.rotate(rnd(-0.08, 0.08)); x.globalAlpha = 0.85;
  x.fillText(text, 0, 0);
  // coulures de peinture
  for (let k = 0; k < 8; k++) { x.fillRect(rnd(-W / 2 + 30, W / 2 - 30), size * 0.2, 3, rnd(8, 44)); }
  x.restore();
  // écaille la peinture
  x.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 400; k++) { x.globalAlpha = rnd(0.2, 0.9); x.fillRect(rnd(W), rnd(H), rnd(1, 4), rnd(1, 4)); }
  return tex(c, true);
}
export const GRAFFITI_LIST = GRAFFITI;

export function makeGlowTexture(color = '255,255,255') {
  const [c, x] = mk(128, 128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, `rgba(${color},1)`); g.addColorStop(0.25, `rgba(${color},0.45)`); g.addColorStop(1, `rgba(${color},0)`);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return tex(c, true);
}

/** Cookie de lampe torche : disque lumineux avec halo, taches sombres, anneau — rend la lumière beaucoup plus crédible. */
export function makeFlashlightCookie() {
  const S = 512, [c, x] = mk(S, S);
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#f2f2f2'); g.addColorStop(0.62, '#b9b9b9'); g.addColorStop(0.8, '#555'); g.addColorStop(0.93, '#161616'); g.addColorStop(1, '#000');
  x.fillStyle = g; x.beginPath(); x.arc(S / 2, S / 2, S / 2, 0, 7); x.fill();
  // anneau de la parabole
  x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = 7; x.beginPath(); x.arc(S / 2, S / 2, S * 0.27, 0, 7); x.stroke();
  x.strokeStyle = 'rgba(255,255,255,0.12)'; x.lineWidth = 12; x.beginPath(); x.arc(S / 2, S / 2, S * 0.4, 0, 7); x.stroke();
  // tache centrale (hot-spot) + petites impuretés
  const hg = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.14); hg.addColorStop(0, 'rgba(255,255,255,0.5)'); hg.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = hg; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 70; i++) { x.globalAlpha = rnd(0.03, 0.12); x.fillStyle = '#000'; x.beginPath(); x.arc(rnd(S * 0.2, S * 0.8), rnd(S * 0.2, S * 0.8), rnd(4, 22), 0, 7); x.fill(); }
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeLabel(text, color = '#fff', bg = 'rgba(0,0,0,0.55)') {
  const [c, x] = mk(256, 64);
  x.font = 'bold 30px "Courier New", monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const w = Math.min(250, x.measureText(text).width + 24);
  x.fillStyle = bg; x.beginPath(); x.roundRect((256 - w) / 2, 8, w, 48, 12); x.fill();
  x.fillStyle = color; x.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeGrainDataURL() {
  const [c, x] = mk(160, 160); const id = x.createImageData(160, 160);
  for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
  x.putImageData(id, 0, 0); return c.toDataURL();
}
