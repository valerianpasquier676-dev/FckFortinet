// Textures procédurales (canvas) : pierre, pavés, bois, herbe, nuages, sprites de particules.
import * as THREE from 'three';
import { rng } from './util.js';

function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function toTex(c, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
function grain(ctx, w, h, amount, seed) {
  const r = rng(seed), img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

// Pierre de taille : rangées de blocs décalées, teintes variées, joints sombres. Retourne {map, bump}
export function stoneTex(size = 512, rows = 8, seed = 7, tint = [168, 160, 148]) {
  const r = rng(seed);
  const [c, ctx] = mk(size, size), [b, bx] = mk(size, size);
  ctx.fillStyle = '#4a4640'; ctx.fillRect(0, 0, size, size);
  bx.fillStyle = '#000'; bx.fillRect(0, 0, size, size);
  const rh = size / rows;
  for (let j = 0; j < rows; j++) {
    const cols = 3 + (j % 2), bw = size / cols, off = (j % 2) * bw * 0.5 + (r() - 0.5) * 6;
    for (let i = -1; i <= cols; i++) {
      const x = i * bw + off, y = j * rh;
      const v = (r() - 0.5) * 38, w = 0.92 + r() * 0.06;
      ctx.fillStyle = `rgb(${tint[0] + v | 0},${tint[1] + v * 0.95 | 0},${tint[2] + v * 0.85 | 0})`;
      ctx.fillRect(x + 2, y + 2, bw - 4, rh - 4);
      // mousse / saleté en bas des blocs
      const g = ctx.createLinearGradient(0, y, 0, y + rh);
      g.addColorStop(0, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(20,18,10,0.22)');
      ctx.fillStyle = g; ctx.fillRect(x + 2, y + 2, bw - 4, rh - 4);
      bx.fillStyle = `rgb(${150 + r() * 60 | 0},${150 + r() * 60 | 0},${150 + r() * 60 | 0})`;
      bx.fillRect(x + 3, y + 3, bw - 6, rh - 6);
      // petites ébréchures
      for (let k = 0; k < 4; k++) {
        const px = x + 4 + r() * (bw - 8), py = y + 4 + r() * (rh - 8), pr = 1 + r() * 4;
        ctx.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.1})`; ctx.beginPath(); ctx.arc(px, py, pr, 0, 7); ctx.fill();
        bx.fillStyle = `rgba(0,0,0,${0.3})`; bx.beginPath(); bx.arc(px, py, pr, 0, 7); bx.fill();
      }
    }
  }
  grain(ctx, size, size, 26, seed + 1); grain(bx, size, size, 40, seed + 2);
  return { map: toTex(c), bump: toTex(b, false) };
}

// Pavés irréguliers de la cour
export function cobbleTex(size = 512, seed = 3) {
  const r = rng(seed);
  const [c, ctx] = mk(size, size), [b, bx] = mk(size, size);
  ctx.fillStyle = '#3d3a35'; ctx.fillRect(0, 0, size, size); bx.fillStyle = '#000'; bx.fillRect(0, 0, size, size);
  const n = 12, s = size / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * s + (j % 2) * s * 0.5, y = j * s;
    for (const dx of [0, -size]) {
      const w = s * (0.82 + r() * 0.14), h = s * (0.78 + r() * 0.14), v = (r() - 0.5) * 46;
      const rr = 6 + r() * 6, px = x + dx + (s - w) / 2, py = y + (s - h) / 2;
      ctx.fillStyle = `rgb(${128 + v | 0},${122 + v | 0},${112 + v * 0.8 | 0})`;
      ctx.beginPath(); ctx.roundRect(px, py, w, h, rr); ctx.fill();
      bx.fillStyle = `rgb(${170 + r() * 60 | 0},${170 + r() * 50 | 0},${170 + r() * 50 | 0})`;
      bx.beginPath(); bx.roundRect(px, py, w, h, rr); bx.fill();
    }
  }
  grain(ctx, size, size, 24, seed); grain(bx, size, size, 40, seed + 5);
  return { map: toTex(c), bump: toTex(b, false) };
}

export function woodTex(size = 256, seed = 11, base = [112, 78, 46]) {
  const r = rng(seed), [c, ctx] = mk(size, size);
  ctx.fillStyle = `rgb(${base})`; ctx.fillRect(0, 0, size, size);
  const planks = 6, pw = size / planks;
  for (let i = 0; i < planks; i++) {
    const v = (r() - 0.5) * 28;
    ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 220 : 0},${v > 0 ? 180 : 0},${Math.abs(v) / 140})`; ctx.fillRect(i * pw, 0, pw, size);
    for (let k = 0; k < 22; k++) {
      ctx.strokeStyle = `rgba(30,18,8,${0.08 + r() * 0.16})`; ctx.lineWidth = 0.6 + r();
      const x = i * pw + r() * pw; ctx.beginPath(); ctx.moveTo(x, 0); ctx.bezierCurveTo(x + r() * 6 - 3, size * 0.3, x + r() * 6 - 3, size * 0.7, x + r() * 4 - 2, size); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(15,8,3,0.85)'; ctx.fillRect(i * pw, 0, 2, size);
  }
  grain(ctx, size, size, 18, seed);
  return toTex(c);
}

export function roofTex(size = 256, seed = 5, base = [128, 62, 48]) {
  const r = rng(seed), [c, ctx] = mk(size, size);
  ctx.fillStyle = '#2a1a14'; ctx.fillRect(0, 0, size, size);
  const rows = 8, rh = size / rows;
  for (let j = 0; j < rows; j++) {
    const cols = 8;
    for (let i = -1; i <= cols; i++) {
      const x = (i + (j % 2) * 0.5) * size / cols, v = (r() - 0.5) * 40;
      ctx.fillStyle = `rgb(${base[0] + v | 0},${base[1] + v * 0.6 | 0},${base[2] + v * 0.5 | 0})`;
      ctx.beginPath(); ctx.roundRect(x + 1, j * rh, size / cols - 2, rh + 3, [0, 0, 8, 8]); ctx.fill();
    }
  }
  grain(ctx, size, size, 22, seed);
  return toTex(c);
}

// Bruit fractal niveaux de gris (détail du terrain)
export function noiseTex(size = 256, seed = 2, lo = 150, hi = 255) {
  const r = rng(seed), [c, ctx] = mk(size, size);
  const img = ctx.createImageData(size, size), d = img.data;
  const g = []; for (let o = 0; o < 4; o++) { const n = 8 << o, a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = r(); g.push(a); }
  const sample = (a, n, x, y) => {
    const fx = x * n, fy = y * n, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const A = a[(iy % n) * n + ix % n], B = a[(iy % n) * n + (ix + 1) % n], C = a[((iy + 1) % n) * n + ix % n], D = a[((iy + 1) % n) * n + (ix + 1) % n];
    const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
    return A + (B - A) * u + (C - A) * v + (A - B - C + D) * u * v;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0, amp = 0.5, tot = 0;
    for (let o = 0; o < 4; o++) { v += sample(g[o], 8 << o, x / size, y / size) * amp; tot += amp; amp *= 0.55; }
    v = v / tot + (r() - 0.5) * 0.18;
    const k = lo + (hi - lo) * Math.min(1, Math.max(0, v));
    const i = (y * size + x) * 4; d[i] = d[i + 1] = d[i + 2] = k; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTex(c);
}

// Brins d'herbe (alpha) pour les touffes croisées
export function grassBladeTex() {
  const [c, ctx] = mk(128, 128);
  const r = rng(9);
  for (let i = 0; i < 16; i++) {
    const x = 8 + r() * 112, h = 55 + r() * 70, lean = (r() - 0.5) * 30, w = 3 + r() * 4;
    const g = ctx.createLinearGradient(0, 128, 0, 128 - h);
    g.addColorStop(0, '#3f5a22'); g.addColorStop(1, '#a8c860');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - w, 128); ctx.quadraticCurveTo(x, 128 - h * 0.6, x + lean, 128 - h); ctx.quadraticCurveTo(x + w * 0.4, 128 - h * 0.5, x + w, 128); ctx.fill();
  }
  const t = toTex(c, true, false); return t;
}

// Nuages (alpha) pour le plafond nuageux
export function cloudTex(size = 512, seed = 21) {
  const r = rng(seed), [c, ctx] = mk(size, size);
  const img = ctx.createImageData(size, size), d = img.data;
  const g = []; for (let o = 0; o < 5; o++) { const n = 4 << o, a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = r(); g.push(a); }
  const sample = (a, n, x, y) => {
    const fx = x * n, fy = y * n, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const A = a[(iy % n) * n + ix % n], B = a[(iy % n) * n + (ix + 1) % n], C = a[((iy + 1) % n) * n + ix % n], D = a[((iy + 1) % n) * n + (ix + 1) % n];
    const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
    return A + (B - A) * u + (C - A) * v + (A - B - C + D) * u * v;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0, amp = 0.5, tot = 0;
    for (let o = 0; o < 5; o++) { v += sample(g[o], 4 << o, x / size, y / size) * amp; tot += amp; amp *= 0.5; }
    v /= tot;
    const a = Math.min(1, Math.max(0, (v - 0.46) * 3.2));
    const i = (y * size + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = a * 235;
  }
  ctx.putImageData(img, 0, 0);
  return toTex(c);
}

// Sprites de particules
export function spriteTex(kind) {
  const s = 128, [c, ctx] = mk(s, s);
  if (kind === 'soft') {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
  } else if (kind === 'smoke') {
    const r = rng(77);
    for (let i = 0; i < 26; i++) {
      const x = 64 + (r() - 0.5) * 46, y = 64 + (r() - 0.5) * 46, rad = 14 + r() * 24;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(255,255,255,0.28)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    }
    const m = ctx.createRadialGradient(64, 64, 20, 64, 64, 64);
    m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = m; ctx.fillRect(0, 0, s, s);
  } else if (kind === 'flame') {
    const g = ctx.createRadialGradient(64, 84, 2, 64, 70, 54);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.save(); ctx.translate(64, 64); ctx.scale(0.65, 1); ctx.translate(-64, -64); ctx.fillRect(0, 0, s, s); ctx.restore();
  } else if (kind === 'ring') {
    const g = ctx.createRadialGradient(64, 64, 40, 64, 64, 63);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
  } else if (kind === 'scorch') {
    const r = rng(5);
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(10,8,6,0.95)'); g.addColorStop(0.55, 'rgba(14,10,8,0.6)'); g.addColorStop(1, 'rgba(14,10,8,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 30; i++) { const a = r() * 6.28, d = 20 + r() * 40; ctx.fillStyle = 'rgba(8,6,4,0.35)'; ctx.beginPath(); ctx.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1 + r() * 4, 0, 7); ctx.fill(); }
  } else if (kind === 'streak') {
    const g = ctx.createLinearGradient(0, 0, s, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,1)');
    ctx.fillStyle = g; ctx.fillRect(0, 56, s, 16);
  }
  return toTex(c, true, false);
}

// Bannière héraldique : champ rouge, tour dorée
export function bannerTex(color = '#9b1c1c', emblem = '#e8c25a') {
  const [c, ctx] = mk(128, 192);
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, color); g.addColorStop(0.5, '#c62a2a'); g.addColorStop(1, color);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 192);
  ctx.fillStyle = emblem; ctx.fillRect(0, 0, 128, 10); ctx.fillRect(0, 176, 128, 16);
  ctx.beginPath(); ctx.moveTo(0, 192); ctx.lineTo(0, 150); ctx.lineTo(0, 192); ctx.fill();
  ctx.fillStyle = emblem;
  ctx.fillRect(44, 62, 40, 72); ctx.fillRect(38, 48, 52, 18);
  for (let i = 0; i < 4; i++) ctx.fillRect(38 + i * 15, 38, 9, 12);
  ctx.fillStyle = '#6b1212'; ctx.beginPath(); ctx.moveTo(54, 134); ctx.lineTo(54, 104); ctx.arc(64, 104, 10, Math.PI, 0); ctx.lineTo(74, 134); ctx.fill();
  grain(ctx, 128, 192, 14, 3);
  return toTex(c, true, false);
}

// Texture d'étoiles + lune
export function moonTex() {
  const [c, ctx] = mk(128, 128);
  const g = ctx.createRadialGradient(64, 64, 20, 64, 64, 64);
  g.addColorStop(0, 'rgba(235,240,255,1)'); g.addColorStop(0.45, 'rgba(225,232,255,1)'); g.addColorStop(0.5, 'rgba(200,215,255,0.45)'); g.addColorStop(1, 'rgba(160,190,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const r = rng(4);
  for (let i = 0; i < 9; i++) { ctx.fillStyle = 'rgba(150,160,190,0.25)'; ctx.beginPath(); ctx.arc(40 + r() * 48, 40 + r() * 48, 3 + r() * 8, 0, 7); ctx.fill(); }
  return toTex(c, true, false);
}

// Bannière horizontale (drapeaux de tours)
export function bannerTexH() {
  const [c, ctx] = mk(192, 128);
  const g = ctx.createLinearGradient(0, 0, 192, 0);
  g.addColorStop(0, '#8e1818'); g.addColorStop(0.5, '#c62a2a'); g.addColorStop(1, '#8e1818');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 192, 128);
  ctx.fillStyle = '#e8c25a'; ctx.fillRect(0, 0, 192, 8); ctx.fillRect(0, 120, 192, 8);
  ctx.fillRect(84, 38, 24, 56); ctx.fillRect(78, 28, 36, 14);
  for (let i = 0; i < 4; i++) ctx.fillRect(78 + i * 10, 20, 7, 10);
  ctx.fillStyle = '#6b1212'; ctx.beginPath(); ctx.moveTo(90, 94); ctx.lineTo(90, 70); ctx.arc(96, 70, 6, Math.PI, 0); ctx.lineTo(102, 94); ctx.fill();
  grain(ctx, 192, 128, 14, 4);
  return toTex(c, true, false);
}
