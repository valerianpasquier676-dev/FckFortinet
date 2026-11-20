'use strict';
// Front Arena - rendu canvas : relief, eau animée, territoires, structures, unités, missiles, explosions
const R = (() => {
  let cv, ctx, W = 0, H = 0, dpr = 1;
  let terrC, terrX, waterMask, waveC, waveX, wavePat, terrL, terrLX, terrImg, terrData, hexPat;
  let dirty = null, lastWave = 0, scale2 = 2;
  const colCache = new Map();
  const sprites = new Map();
  const fxs = [], parts = [];
  let shake = 0;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  function hexRGB(h) {
    let c = colCache.get(h);
    if (!c) { const n = parseInt(h.slice(1), 16); c = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; colCache.set(h, c); }
    return c;
  }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  function shade(h, k) { const c = hexRGB(h); return `rgb(${clamp(c[0] * k | 0, 0, 255)},${clamp(c[1] * k | 0, 0, 255)},${clamp(c[2] * k | 0, 0, 255)})`; }
  function hash(a, b) { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

  // ---------------------------------------------------------------- initialisation
  function init(canvas) {
    cv = canvas; ctx = cv.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }

  // ---------------------------------------------------------------- terrain
  function buildTerrain() {
    const g = G, w = g.w, h = g.h, ter = g.map.ter, hgt = g.map.hgt, coast = g.map.coast;
    scale2 = w > 350 ? 1 : 2;
    terrC = document.createElement('canvas'); terrC.width = w; terrC.height = h; terrX = terrC.getContext('2d');
    const img = terrX.createImageData(w, h), d = img.data;
    const L = (a, b, t) => a + (b - a) * t;
    const hv = (x, y) => { x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1); const i = y * w + x; return ter[i] ? hgt[i] : 100; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, p = i * 4;
      let r, gg, b;
      const nz = (hash(x, y) - 0.5) * 7;
      if (!ter[i]) {
        const t = Math.pow(hgt[i] / 99, 1.7);
        r = L(8, 46, t); gg = L(34, 128, t); b = L(70, 160, t);
        // reflets de relief sous-marin
        const sh = (hgt[clamp(i - 1, 0, w * h - 1)] - hgt[clamp(i + 1, 0, w * h - 1)]) * 0.15;
        r += sh; gg += sh; b += sh;
      } else {
        const lv = (hgt[i] - 100) / 155;
        const t = ter[i];
        if (t === 1) { r = L(76, 134, lv * 1.5); gg = L(132, 158, lv * 1.5); b = L(64, 72, lv * 1.5); }
        else if (t === 2) { r = L(148, 176, lv); gg = L(136, 156, lv); b = L(90, 104, lv); }
        else { const q = clamp((lv - 0.7) * 3.2, 0, 1); r = L(118, 244, q); gg = L(114, 246, q); b = L(112, 250, q); }
        // ombrage directionnel (lumière NO)
        const sh = (hv(x - 1, y - 1) - hv(x + 1, y + 1)) * (t === 3 ? 0.9 : 0.55) + (hv(x - 1, y) - hv(x + 1, y)) * 0.25;
        const k = clamp(1 + sh * 0.035, 0.68, 1.4);
        r *= k; gg *= k; b *= k;
        if (coast[i]) { r = L(r, 214, 0.38); gg = L(gg, 200, 0.38); b = L(b, 146, 0.38); }
      }
      d[p] = clamp(r + nz, 0, 255); d[p + 1] = clamp(gg + nz, 0, 255); d[p + 2] = clamp(b + nz, 0, 255); d[p + 3] = 255;
    }
    terrX.putImageData(img, 0, 0);
    // masque d'eau + vagues
    waterMask = document.createElement('canvas'); waterMask.width = w * scale2; waterMask.height = h * scale2;
    const wmx = waterMask.getContext('2d'), wi = wmx.createImageData(w * scale2, h * scale2);
    for (let y = 0; y < h * scale2; y++) for (let x = 0; x < w * scale2; x++) {
      const i = ((y / scale2) | 0) * w + ((x / scale2) | 0);
      wi.data[(y * w * scale2 + x) * 4 + 3] = ter[i] ? 0 : 255;
    }
    wmx.putImageData(wi, 0, 0);
    waveC = document.createElement('canvas'); waveC.width = w * scale2; waveC.height = h * scale2; waveX = waveC.getContext('2d');
    const pc = document.createElement('canvas'); pc.width = 160; pc.height = 160; const px = pc.getContext('2d');
    for (let k = 0; k < 90; k++) {
      const x = hash(k, 1) * 160, y = hash(k, 2) * 160, len = 6 + hash(k, 3) * 16;
      px.strokeStyle = `rgba(210,240,255,${0.12 + hash(k, 4) * 0.28})`; px.lineWidth = 1.2;
      px.beginPath(); px.moveTo(x, y); px.quadraticCurveTo(x + len / 2, y - 3, x + len, y); px.stroke();
    }
    wavePat = waveX.createPattern(pc, 'repeat');
    // calque des territoires
    terrL = document.createElement('canvas'); terrL.width = w; terrL.height = h; terrLX = terrL.getContext('2d');
    terrImg = terrLX.createImageData(w, h); terrData = terrImg.data;
    // motif hexagonal du dôme
    hexPat = document.createElement('canvas'); hexPat.width = 36; hexPat.height = 62;
    const hx = hexPat.getContext('2d'); hx.strokeStyle = 'rgba(190,250,255,.9)'; hx.lineWidth = 1.5;
    const hexs = (cx, cy, r) => { hx.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k + Math.PI / 6; hx[k ? 'lineTo' : 'moveTo'](cx + r * Math.cos(a), cy + r * Math.sin(a)); } hx.closePath(); hx.stroke(); };
    hexs(18, 0, 18); hexs(18, 62, 18); hexs(0, 31, 18); hexs(36, 31, 18);
    paintAllOwners();
    fxs.length = 0; parts.length = 0;
  }
  function paintAllOwners() {
    for (let i = 0; i < G.owner.length; i++) paintPixel(i);
    dirty = [0, 0, G.w - 1, G.h - 1];
  }
  function paintPixel(i) {
    const g = G, w = g.w, o = g.owner[i], p = i * 4, d = terrData;
    if (!o) { d[p + 3] = 0; return; }
    const pl = g.players.get(o);
    const c = hexRGB(pl ? pl.color : '#888888');
    const x = i % w, y = (i / w) | 0, ter = g.map.ter, own = g.owner;
    let border = false;
    if (x > 0 && ter[i - 1] && own[i - 1] !== o) border = true;
    else if (x < w - 1 && ter[i + 1] && own[i + 1] !== o) border = true;
    else if (y > 0 && ter[i - w] && own[i - w] !== o) border = true;
    else if (y < g.h - 1 && ter[i + w] && own[i + w] !== o) border = true;
    if (border) { d[p] = Math.min(255, c[0] * 0.8 + 50); d[p + 1] = Math.min(255, c[1] * 0.8 + 50); d[p + 2] = Math.min(255, c[2] * 0.8 + 50); d[p + 3] = 235; }
    else { d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = 108; }
  }
  function tileChanged(i) {
    const w = G.w, x = i % w, y = (i / w) | 0;
    paintPixel(i);
    if (x > 0) paintPixel(i - 1); if (x < w - 1) paintPixel(i + 1);
    if (y > 0) paintPixel(i - w); if (y < G.h - 1) paintPixel(i + w);
    const x0 = Math.max(0, x - 1), x1 = Math.min(w - 1, x + 1), y0 = Math.max(0, y - 1), y1 = Math.min(G.h - 1, y + 1);
    if (!dirty) dirty = [x0, y0, x1, y1];
    else { if (x0 < dirty[0]) dirty[0] = x0; if (y0 < dirty[1]) dirty[1] = y0; if (x1 > dirty[2]) dirty[2] = x1; if (y1 > dirty[3]) dirty[3] = y1; }
  }
  function repaintPlayer(id) { for (let i = 0; i < G.owner.length; i++) if (G.owner[i] === id) paintPixel(i); dirty = [0, 0, G.w - 1, G.h - 1]; }
  function scar(x, y, r, k) {
    if (!terrX) return;
    const g = terrX.createRadialGradient(x, y, 0, x, y, r);
    const a = k === 'x' ? 0.55 : 0.35;
    g.addColorStop(0, `rgba(10,8,6,${a})`); g.addColorStop(0.6, `rgba(25,18,12,${a * 0.6})`); g.addColorStop(1, 'rgba(30,20,10,0)');
    terrX.save(); terrX.globalCompositeOperation = 'source-atop'; terrX.fillStyle = g; terrX.beginPath(); terrX.arc(x, y, r, 0, 7); terrX.fill(); terrX.restore();
  }

  // ---------------------------------------------------------------- sprites de structures
  function glyph(c, type) {
    c.save(); c.fillStyle = '#f6f8ff'; c.strokeStyle = '#f6f8ff'; c.lineCap = 'round'; c.lineJoin = 'round';
    const dark = 'rgba(10,20,40,.75)';
    if (type === 'city') {
      c.fillRect(13, 35, 11, 14); c.fillRect(26, 22, 13, 27); c.fillRect(41, 30, 10, 19);
      c.fillStyle = dark; for (let y = 38; y < 48; y += 5) { c.fillRect(16, y, 3, 2.5); c.fillRect(44, y - 3, 3, 2.5); }
      for (let y = 26; y < 47; y += 5) { c.fillRect(29, y, 3, 2.5); c.fillRect(34, y, 3, 2.5); }
    } else if (type === 'port') {
      c.lineWidth = 4.2; c.beginPath(); c.arc(32, 18, 4.5, 0, 7); c.stroke();
      c.beginPath(); c.moveTo(32, 23); c.lineTo(32, 47); c.moveTo(23, 29); c.lineTo(41, 29); c.stroke();
      c.beginPath(); c.arc(32, 38, 14, 0.12 * Math.PI, 0.88 * Math.PI); c.stroke();
      c.beginPath(); c.moveTo(19, 41); c.lineTo(17, 35); c.moveTo(45, 41); c.lineTo(47, 35); c.stroke();
    } else if (type === 'defense') {
      c.beginPath(); c.moveTo(32, 12); c.lineTo(49, 19); c.lineTo(47, 36); c.quadraticCurveTo(44, 47, 32, 53); c.quadraticCurveTo(20, 47, 17, 36); c.lineTo(15, 19); c.closePath(); c.fill();
      c.strokeStyle = dark; c.lineWidth = 4; c.beginPath(); c.moveTo(32, 20); c.lineTo(32, 44); c.moveTo(22, 29); c.lineTo(42, 29); c.stroke();
    } else if (type === 'station') {
      c.beginPath(); c.roundRect ? c.roundRect(19, 14, 26, 29, 7) : c.rect(19, 14, 26, 29); c.fill();
      c.fillStyle = dark; c.fillRect(23, 19, 18, 9); c.beginPath(); c.arc(26, 36, 2.4, 0, 7); c.arc(38, 36, 2.4, 0, 7); c.fill();
      c.fillStyle = '#f6f8ff'; c.beginPath(); c.arc(25, 48, 3.5, 0, 7); c.arc(39, 48, 3.5, 0, 7); c.fill();
      c.strokeStyle = '#f6f8ff'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(12, 53); c.lineTo(52, 53); c.stroke();
    } else if (type === 'silo') {
      c.beginPath(); c.moveTo(32, 9); c.quadraticCurveTo(40, 18, 38, 24); c.lineTo(38, 42); c.lineTo(26, 42); c.lineTo(26, 24); c.quadraticCurveTo(24, 18, 32, 9); c.fill();
      c.beginPath(); c.moveTo(26, 36); c.lineTo(19, 47); c.lineTo(26, 44); c.moveTo(38, 36); c.lineTo(45, 47); c.lineTo(38, 44); c.fill();
      c.fillStyle = dark; c.beginPath(); c.arc(32, 28, 3, 0, 7); c.fill();
      c.fillStyle = '#ffb347'; c.beginPath(); c.moveTo(28, 43); c.lineTo(36, 43); c.lineTo(32, 53); c.fill();
    } else if (type === 'sam') {
      c.beginPath(); c.moveTo(20, 50); c.lineTo(44, 50); c.lineTo(38, 40); c.lineTo(26, 40); c.closePath(); c.fill();
      c.lineWidth = 4; c.beginPath(); c.arc(32, 31, 14, 0.9 * Math.PI, 1.9 * Math.PI); c.stroke();
      c.beginPath(); c.moveTo(32, 38); c.lineTo(32, 26); c.stroke(); c.beginPath(); c.arc(32, 22, 2.5, 0, 7); c.fill();
      c.lineWidth = 2.5; c.beginPath(); c.arc(32, 31, 20, 1.25 * Math.PI, 1.75 * Math.PI); c.stroke();
    } else if (type === 'factory') {
      c.beginPath(); c.moveTo(12, 50); c.lineTo(12, 30); c.lineTo(23, 38); c.lineTo(23, 30); c.lineTo(34, 38); c.lineTo(34, 30); c.lineTo(45, 38); c.lineTo(45, 50); c.closePath(); c.fill();
      c.fillRect(40, 14, 8, 24); c.fillStyle = dark; c.fillRect(17, 42, 5, 5); c.fillRect(27, 42, 5, 5);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.arc(46, 11, 4, 0, 7); c.arc(51, 7, 3, 0, 7); c.fill();
    } else if (type === 'warship') {
      c.beginPath(); c.moveTo(10, 38); c.lineTo(54, 38); c.lineTo(46, 48); c.lineTo(16, 48); c.closePath(); c.fill(); c.fillRect(24, 28, 16, 10); c.fillRect(30, 18, 4, 10);
    }
    c.restore();
  }
  function sprite(type, color) {
    const key = type + color;
    let s = sprites.get(key);
    if (s) return s;
    s = document.createElement('canvas'); s.width = s.height = 64;
    const c = s.getContext('2d');
    const g = c.createRadialGradient(26, 22, 4, 32, 32, 31);
    g.addColorStop(0, shade(color, 1.05)); g.addColorStop(1, shade(color, 0.55));
    c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.arc(33, 35, 29, 0, 7); c.fill();
    c.fillStyle = g; c.beginPath(); c.arc(32, 32, 29, 0, 7); c.fill();
    c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,.85)'; c.stroke();
    glyph(c, type);
    sprites.set(key, s);
    return s;
  }
  function iconInto(canvas, type, color) {
    canvas.width = canvas.height = 52;
    const c = canvas.getContext('2d'); c.drawImage(sprite(type, color || '#2a6bb3'), 0, 0, 52, 52);
  }

  // ---------------------------------------------------------------- effets
  function addPart(x, y, vx, vy, life, size, color, grav, add) {
    if (parts.length > 1400) return;
    parts.push({ x, y, vx, vy, life, max: life, size, color, grav: grav || 0, add: !!add });
  }
  function explosion(e) {
    const now = performance.now();
    const k = e.k, r = e.r;
    const big = k === 'hydrogen' ? 3 : k === 'atom' ? 2 : k === 'neutron' || k === 'napalm' || k === 'emp' ? 1.6 : 1;
    const dur = k === 'shell' ? 900 : k === 'warhead' ? 1800 : k === 'hydrogen' ? 5200 : k === 'atom' ? 3600 : 2600;
    fxs.push({ k, x: e.x, y: e.y, r, t0: now, dur, seed: (Math.random() * 1000) | 0 });
    if (k === 'atom' || k === 'hydrogen' || k === 'warhead' || k === 'shell') scar(e.x, e.y, r * 0.85, 'x');
    if (k === 'napalm') scar(e.x, e.y, r * 0.8, 'n');
    const n = Math.min(160, Math.round(r * 7));
    const col = { atom: [255, 190, 70], hydrogen: [255, 120, 60], warhead: [255, 150, 200], neutron: [140, 255, 190], napalm: [255, 150, 50], emp: [120, 220, 255], shell: [255, 220, 120] }[k] || [255, 200, 100];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, v = (0.4 + Math.random()) * r * (k === 'shell' ? 1.4 : 1.1);
      addPart(e.x, e.y, Math.cos(a) * v, Math.sin(a) * v, 0.7 + Math.random() * 1.2, 0.2 + Math.random() * 0.35, rgba(col, 1), 0, true);
    }
    if (k !== 'emp' && k !== 'neutron') {
      for (let i = 0; i < Math.min(70, r * 3 + 6); i++) {
        const a = Math.random() * 6.283, v = Math.random() * r * 0.35;
        addPart(e.x + Math.cos(a) * r * 0.3 * Math.random(), e.y + Math.sin(a) * r * 0.3 * Math.random(), Math.cos(a) * v * 0.4, -v * 0.5 - 0.4, 2 + Math.random() * 3, r * (0.12 + Math.random() * 0.12) + 0.4, 'rgba(60,55,52,.5)', 0, false);
      }
    }
    // secousse de l'écran selon proximité
    const dx = e.x - G.cam.x, dy = e.y - G.cam.y, d = Math.hypot(dx, dy) * G.cam.z;
    const near = clamp(1 - d / (Math.max(W, H) * 0.9), 0, 1);
    shake = Math.max(shake, near * Math.min(14, 2 + r * 0.55) * (k === 'shell' ? 0.3 : 1));
    return { near, big };
  }
  function flash(x, y, r, color) { fxs.push({ k: 'flash', x, y, r, t0: performance.now(), dur: 450, color: color || [200, 240, 255] }); }
  function smokePuff(x, y) { for (let i = 0; i < 5; i++) addPart(x + (Math.random() - 0.5) * 2, y + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 0.8, -0.8 - Math.random(), 1.5 + Math.random() * 1.5, 0.7 + Math.random() * 0.6, 'rgba(70,65,60,.55)', 0, false); }
  function dome(x, y, r) { fxs.push({ k: 'domehit', x, y, r, t0: performance.now(), dur: 900 }); }
  function shot(x, y, tx, ty) { fxs.push({ k: 'shot', x, y, tx, ty, t0: performance.now(), dur: 260 }); }
  function sink(x, y) { for (let i = 0; i < 16; i++) addPart(x, y, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 0.8 + Math.random(), 0.25, 'rgba(235,245,255,.9)', 0, true); fxs.push({ k: 'flash', x, y, r: 2.5, t0: performance.now(), dur: 500, color: [255, 200, 120] }); }

  // ---------------------------------------------------------------- caméra
  function worldToScreen(x, y) { const c = G.cam; return [(x - c.x) * c.z + W / 2, (y - c.y) * c.z + H / 2]; }
  function screenToWorld(sx, sy) { const c = G.cam; return [(sx - W / 2) / c.z + c.x, (sy - H / 2) / c.z + c.y]; }
  function clampCam() {
    const c = G.cam, minZ = Math.min(W / G.w, H / G.h) * 0.9;
    c.z = clamp(c.z, minZ, 28);
    const hw = W / 2 / c.z, hh = H / 2 / c.z;
    c.x = G.w * 0.5 + clamp(c.x - G.w * 0.5, -(G.w * 0.5 + hw * 0.4), G.w * 0.5 + hw * 0.4);
    c.y = G.h * 0.5 + clamp(c.y - G.h * 0.5, -(G.h * 0.5 + hh * 0.4), G.h * 0.5 + hh * 0.4);
  }
  function fit() { G.cam.z = Math.min(W / G.w, H / G.h) * 0.96; G.cam.x = G.w / 2; G.cam.y = G.h / 2; }

  // ---------------------------------------------------------------- dessin des unités
  function drawBoat(c, u, color, kind, k, ang) {
    c.save(); c.translate(u.x, u.y); c.rotate(ang); c.scale(k, k);
    c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(0.1, 0.25, 1.9, 0.75, 0, 0, 7); c.fill();
    if (kind === 0) {      // transport
      c.fillStyle = '#e9e6dc'; c.strokeStyle = '#1a2530'; c.lineWidth = 0.1;
      c.beginPath(); c.moveTo(-1.5, 0.55); c.lineTo(1.1, 0.55); c.lineTo(1.8, 0); c.lineTo(1.1, -0.55); c.lineTo(-1.5, -0.55); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = color; c.fillRect(-1.3, -0.35, 1.5, 0.7); c.fillStyle = '#fff'; c.fillRect(0.3, -0.25, 0.6, 0.5);
    } else if (kind === 1) { // navire de guerre
      c.fillStyle = '#8795a3'; c.strokeStyle = '#1a2530'; c.lineWidth = 0.1;
      c.beginPath(); c.moveTo(-2.2, 0.6); c.lineTo(1.6, 0.6); c.lineTo(2.5, 0); c.lineTo(1.6, -0.6); c.lineTo(-2.2, -0.6); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = color; c.fillRect(-2, -0.12, 3.6, 0.24);
      c.fillStyle = '#5e6b78'; c.fillRect(-0.6, -0.4, 1.2, 0.8); c.fillRect(-1.8, -0.25, 0.7, 0.5); c.fillRect(1.0, -0.25, 0.7, 0.5);
      c.strokeStyle = '#2a323a'; c.lineWidth = 0.16; c.beginPath(); c.moveTo(1.3, 0); c.lineTo(2.4, 0); c.moveTo(-1.5, 0); c.lineTo(-2.3, 0); c.stroke();
    } else {                // marchand
      c.fillStyle = '#7a5a3a'; c.strokeStyle = '#1a2530'; c.lineWidth = 0.1;
      c.beginPath(); c.moveTo(-1.3, 0.5); c.lineTo(0.9, 0.5); c.lineTo(1.5, 0); c.lineTo(0.9, -0.5); c.lineTo(-1.3, -0.5); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = color; c.fillRect(-1.0, -0.3, 0.55, 0.6); c.fillStyle = '#e8d9a8'; c.fillRect(-0.3, -0.3, 0.55, 0.6); c.fillStyle = color; c.fillRect(0.4, -0.3, 0.5, 0.6);
    }
    c.restore();
  }

  // ---------------------------------------------------------------- image principale
  function frame(now, dt) {
    const g = G; if (!g.map || !terrC) return;
    const c = g.cam; clampCam();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#071a2e'; ctx.fillRect(0, 0, W, H);
    // mise à jour du calque des territoires
    if (dirty) {
      terrLX.putImageData(terrImg, 0, 0, dirty[0], dirty[1], dirty[2] - dirty[0] + 1, dirty[3] - dirty[1] + 1);
      dirty = null;
    }
    // vagues
    if (now - lastWave > 90) {
      lastWave = now;
      const t = now / 1000;
      waveX.globalCompositeOperation = 'source-over'; waveX.clearRect(0, 0, waveC.width, waveC.height);
      waveX.save(); waveX.translate((t * 5) % 160, (t * 3) % 160); waveX.translate(-160, -160); waveX.fillStyle = wavePat; waveX.fillRect(0, 0, waveC.width + 320, waveC.height + 320); waveX.restore();
      waveX.save(); waveX.globalAlpha = 0.6; waveX.translate((-t * 4) % 160, (t * 2) % 160); waveX.translate(-160, -160); waveX.scale(1.3, 1.3); waveX.fillStyle = wavePat; waveX.fillRect(0, 0, waveC.width + 320, waveC.height + 320); waveX.restore();
      waveX.globalCompositeOperation = 'destination-in'; waveX.drawImage(waterMask, 0, 0);
    }
    ctx.save();
    let sx = 0, sy = 0;
    if (shake > 0.2) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; shake *= Math.pow(0.02, dt); } else shake = 0;
    ctx.translate(W / 2 - c.x * c.z + sx, H / 2 - c.y * c.z + sy); ctx.scale(c.z, c.z);
    ctx.imageSmoothingEnabled = c.z < 7.5;
    ctx.drawImage(terrC, 0, 0, g.w, g.h);
    ctx.globalAlpha = 0.5; ctx.drawImage(waveC, 0, 0, g.w, g.h); ctx.globalAlpha = 1;
    // bordure de la carte
    ctx.strokeStyle = 'rgba(120,180,230,.25)'; ctx.lineWidth = 2 / c.z; ctx.strokeRect(0, 0, g.w, g.h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(terrL, 0, 0, g.w, g.h);
    ctx.imageSmoothingEnabled = true;
    const tick = g.curTick();
    const vx0 = c.x - W / 2 / c.z - 6, vx1 = c.x + W / 2 / c.z + 6, vy0 = c.y - H / 2 / c.z - 6, vy1 = c.y + H / 2 / c.z + 6;
    const vis = (x, y, m) => x > vx0 - (m || 0) && x < vx1 + (m || 0) && y > vy0 - (m || 0) && y < vy1 + (m || 0);

    drawZones(now, tick, vis);
    drawRails(c.z);
    drawStructs(now, tick, vis);
    drawUnits(now, vis, tick);
    drawMissiles(now, tick, vis);
    drawFx(now, dt);
    drawLabels(c.z, vis);
    drawOverlay(now, tick);
    ctx.restore();
    // hint de survol
    if (frameCount++ % 6 === 0) drawMini();
  }
  let frameCount = 0;

  function drawZones(now, tick, vis) {
    for (const z of G.zones) {
      if (!vis(z.x, z.y, z.r)) continue;
      const left = z.until - tick; if (left <= 0) continue;
      const fade = clamp(left / 80, 0, 1);
      if (z.kind === 'dome') {
        const g = ctx.createRadialGradient(z.x, z.y, z.r * 0.2, z.x, z.y, z.r);
        const mine = z.o === G.pid;
        g.addColorStop(0, 'rgba(90,230,255,0.02)'); g.addColorStop(0.8, `rgba(90,230,255,${0.12 * fade})`); g.addColorStop(1, `rgba(170,250,255,${0.42 * fade})`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, 7); ctx.fill();
        ctx.save(); ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, 7); ctx.clip();
        ctx.globalAlpha = (0.16 + 0.07 * Math.sin(now / 300)) * fade; ctx.fillStyle = ctx.createPattern(hexPat, 'repeat');
        ctx.save(); ctx.translate(z.x, z.y); ctx.scale(0.09, 0.09); ctx.translate(-z.r * 11, -z.r * 11); ctx.fillRect(0, 0, z.r * 22, z.r * 22); ctx.restore();
        ctx.restore();
        ctx.strokeStyle = `rgba(190,250,255,${0.8 * fade})`; ctx.lineWidth = 2 / G.cam.z; ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, 7); ctx.stroke();
        if (mine) { ctx.strokeStyle = `rgba(255,255,255,${0.35 * fade})`; ctx.setLineDash([1, 1]); ctx.beginPath(); ctx.arc(z.x, z.y, z.r + 0.6, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      } else if (z.kind === 'fall') {
        const g = ctx.createRadialGradient(z.x, z.y, 0, z.x, z.y, z.r);
        g.addColorStop(0, `rgba(170,255,70,${0.26 * fade})`); g.addColorStop(0.7, `rgba(130,230,60,${0.14 * fade})`); g.addColorStop(1, 'rgba(120,220,60,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, 7); ctx.fill();
        ctx.strokeStyle = `rgba(190,255,80,${0.5 * fade})`; ctx.lineWidth = 1.5 / G.cam.z; ctx.setLineDash([2.5, 2.5]); ctx.lineDashOffset = -now / 250;
        ctx.beginPath(); ctx.arc(z.x, z.y, z.r * 0.97, 0, 7); ctx.stroke(); ctx.setLineDash([]);
        // symbole de radiation
        if (G.cam.z > 3) { ctx.fillStyle = `rgba(210,255,90,${0.5 * fade})`; ctx.font = `${Math.min(z.r * 0.5, 5)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('☢', z.x, z.y + 1.5); }
      } else if (z.kind === 'fire') {
        const g = ctx.createRadialGradient(z.x, z.y, 0, z.x, z.y, z.r);
        g.addColorStop(0, `rgba(255,150,40,${0.3 * fade})`); g.addColorStop(0.7, `rgba(255,90,20,${0.14 * fade})`); g.addColorStop(1, 'rgba(255,60,20,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, 7); ctx.fill();
        const ph = Math.floor(now / 140);
        ctx.globalCompositeOperation = 'lighter';
        for (let k = 0; k < Math.min(26, z.r * 2); k++) {
          const a = hash(z.id, k) * 6.283, d = Math.sqrt(hash(z.id, k + 99)) * z.r * 0.9;
          const f = 0.5 + 0.5 * hash(k, ph + z.id);
          ctx.fillStyle = `rgba(255,${120 + f * 100 | 0},40,${0.35 * fade * f})`;
          ctx.beginPath(); ctx.ellipse(z.x + Math.cos(a) * d, z.y + Math.sin(a) * d - f * 0.6, 0.45, 0.45 + f * 0.9, 0, 0, 7); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  function drawRails(z) {
    if (!G.rails.length) return;
    ctx.save(); ctx.lineCap = 'round';
    for (const [a, b] of G.rails) {
      const A = G.structs.get(a), B = G.structs.get(b); if (!A || !B) continue;
      const col = G.players.get(A.o) ? G.players.get(A.o).color : '#aaa';
      ctx.strokeStyle = 'rgba(20,15,10,.7)'; ctx.lineWidth = 3.2 / z;
      ctx.beginPath(); ctx.moveTo(A.x + 0.5, A.y + 0.5); ctx.lineTo(B.x + 0.5, B.y + 0.5); ctx.stroke();
      ctx.strokeStyle = shade(col, 1.25); ctx.lineWidth = 1.5 / z; ctx.setLineDash([3 / z, 3 / z]);
      ctx.beginPath(); ctx.moveTo(A.x + 0.5, A.y + 0.5); ctx.lineTo(B.x + 0.5, B.y + 0.5); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function structSize() { return clamp(16 / G.cam.z, 3.2, 7); }
  function drawStructs(now, tick, vis) {
    const z = G.cam.z, s = structSize();
    for (const st of G.structs.values()) {
      const x = st.x + 0.5, y = st.y + 0.5;
      if (!vis(x, y, 4)) continue;
      const pl = G.players.get(st.o); const col = pl ? pl.color : '#888';
      const building = tick < st.ready, dis = tick < st.dis;
      ctx.save();
      if (building) ctx.globalAlpha = 0.55;
      else if (dis) ctx.globalAlpha = 0.75 + 0.2 * Math.sin(now / 60);
      ctx.drawImage(sprite(st.type, col), x - s / 2, y - s / 2, s, s);
      ctx.restore();
      if (building) {
        const p = clamp(1 - (st.ready - tick) / (st.dur || 60), 0, 1);
        ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2 / z; ctx.beginPath(); ctx.arc(x, y, s * 0.55, -Math.PI / 2, -Math.PI / 2 + p * 6.283); ctx.stroke();
      } else if (dis) {
        ctx.strokeStyle = `rgba(120,220,255,${0.5 + 0.4 * Math.sin(now / 80)})`; ctx.lineWidth = 1.6 / z;
        ctx.beginPath(); const a = now / 90; ctx.moveTo(x - s * 0.3, y - s * 0.1); ctx.lineTo(x - s * 0.05 + Math.sin(a) * 0.3, y + s * 0.1); ctx.lineTo(x + s * 0.05, y - s * 0.15); ctx.lineTo(x + s * 0.3, y + s * 0.15); ctx.stroke();
      } else {
        if (st.type === 'sam') {
          const a = now / 600 + st.id;
          ctx.strokeStyle = rgba(hexRGB(col), 0.7); ctx.lineWidth = 1.5 / z; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * s * 0.62, y + Math.sin(a) * s * 0.62); ctx.stroke();
        }
        if ((st.type === 'silo' || st.type === 'sam') && st.cd > tick) {
          const tot = st.type === 'silo' ? FA.SILO_RELOAD : FA.SAM_RELOAD;
          const p = clamp(1 - (st.cd - tick) / tot, 0, 1);
          ctx.strokeStyle = '#ff7a5c'; ctx.lineWidth = 2 / z; ctx.beginPath(); ctx.arc(x, y, s * 0.58, -Math.PI / 2, -Math.PI / 2 + p * 6.283); ctx.stroke();
        }
      }
    }
  }

  function drawUnits(now, vis, tick) {
    const k = clamp(11 / (G.cam.z * 1.6), 1, 3);
    for (const u of G.units.values()) {
      const t = clamp((now - u.t) / 200, 0, 1.4);
      const x = u.px + (u.cx - u.px) * t, y = u.py + (u.cy - u.py) * t;
      u.x = x; u.y = y;
      if (!vis(x, y, 4)) continue;
      const dx = u.cx - u.px, dy = u.cy - u.py;
      if (Math.abs(dx) + Math.abs(dy) > 0.01) u.ang = Math.atan2(dy, dx);
      const pl = G.players.get(u.o); const col = pl ? pl.color : '#999';
      if (u.k === 3) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(u.ang || 0); ctx.scale(k * 0.9, k * 0.9);
        ctx.fillStyle = col; ctx.strokeStyle = '#111'; ctx.lineWidth = 0.12;
        for (let q = 0; q < 2; q++) { ctx.beginPath(); ctx.rect(-1.1 - q * 1.3, -0.45, 1.15, 0.9); ctx.fill(); ctx.stroke(); }
        ctx.fillStyle = '#fff'; ctx.fillRect(-0.4, -0.25, 0.4, 0.5);
        ctx.restore();
        continue;
      }
      // sillage
      u.trail = u.trail || [];
      if (!u.lt || now - u.lt > 120) { u.lt = now; u.trail.push([x, y]); if (u.trail.length > 8) u.trail.shift(); }
      ctx.strokeStyle = 'rgba(235,248,255,.35)'; ctx.lineWidth = 0.5 * k; ctx.lineCap = 'round';
      for (let i = 1; i < u.trail.length; i++) { ctx.globalAlpha = i / u.trail.length * 0.5; ctx.beginPath(); ctx.moveTo(u.trail[i - 1][0], u.trail[i - 1][1]); ctx.lineTo(u.trail[i][0], u.trail[i][1]); ctx.stroke(); }
      ctx.globalAlpha = 1;
      drawBoat(ctx, { x, y }, col, u.k, k, u.ang || 0);
      if (u.k === 0 && G.cam.z > 3.2) {
        ctx.fillStyle = '#fff'; ctx.font = `bold ${1.5 * k}px sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 0.35; ctx.strokeStyle = 'rgba(0,0,0,.8)';
        ctx.strokeText(fmtN(u.extra), x, y - 1.3 * k); ctx.fillText(fmtN(u.extra), x, y - 1.3 * k);
      }
      if (u.k === 1 && u.o === G.pid && u.sel) { ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2 / G.cam.z; ctx.beginPath(); ctx.arc(x, y, 3 * k, 0, 7); ctx.stroke(); }
    }
  }

  function arcH(m) { return Math.min(16, Math.hypot(m.x1 - m.x0, m.y1 - m.y0) * 0.3 + 2); }
  function drawMissiles(now, tick, vis) {
    const z = G.cam.z;
    for (const m of G.missiles.values()) {
      const dur = m.dur, p = clamp((tick - m.t0) / dur, 0, 1);
      if (tick < m.t0) continue;
      const W_ = FA.WEAPONS[m.k === 'warhead' ? 'mirv' : m.k === 'shell' ? 'artillery' : m.k];
      const col = hexRGB(W_.color);
      const hostile = m.o !== G.pid && !(G.players.get(G.pid) && G.players.get(G.pid).al.includes(m.o));
      // marqueur de cible
      const r = m.k === 'shell' ? 2.6 : m.k === 'warhead' ? 5 : W_.r;
      if (vis(m.x1, m.y1, r)) {
        const a = 0.35 + 0.25 * Math.sin(now / 160);
        ctx.strokeStyle = hostile ? `rgba(255,70,70,${a + 0.2})` : rgba(col, a + 0.1); ctx.lineWidth = (m.k === 'shell' ? 1 : 2) / z;
        ctx.setLineDash([2, 2]); ctx.lineDashOffset = -now / 120;
        ctx.beginPath(); ctx.arc(m.x1, m.y1, r, 0, 7); ctx.stroke(); ctx.setLineDash([]);
        if (m.k !== 'shell') {
          ctx.beginPath(); ctx.moveTo(m.x1 - r * 0.35, m.y1); ctx.lineTo(m.x1 + r * 0.35, m.y1); ctx.moveTo(m.x1, m.y1 - r * 0.35); ctx.lineTo(m.x1, m.y1 + r * 0.35); ctx.stroke();
          ctx.fillStyle = hostile ? 'rgba(255,60,60,.07)' : rgba(col, 0.06); ctx.beginPath(); ctx.arc(m.x1, m.y1, r, 0, 7); ctx.fill();
          if (z > 2.5 && m.k !== 'warhead') { ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.min(3, r * 0.4)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText(Math.max(0, Math.ceil((m.t0 + m.dur - tick) / 10)) + 's', m.x1, m.y1 - r - 0.6); }
        }
      }
      const H_ = arcH(m);
      const pos = q => { const qq = clamp(q, 0, 1); return [m.x0 + (m.x1 - m.x0) * qq, m.y0 + (m.y1 - m.y0) * qq - Math.sin(qq * Math.PI) * H_]; };
      const [hx, hy] = pos(p);
      if (!vis(hx, hy, 20) && !vis(m.x1, m.y1, 20) && !vis(m.x0, m.y0, 20)) continue;
      // ombre au sol
      ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(m.x0 + (m.x1 - m.x0) * p, m.y0 + (m.y1 - m.y0) * p, 0.7, 0.35, 0, 0, 7); ctx.fill();
      // traînée
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      const seg = m.k === 'shell' ? 0.1 : 0.22;
      for (let i = 0; i < 12; i++) {
        const q0 = p - seg * i / 12, q1 = p - seg * (i + 1) / 12;
        if (q1 < 0) break;
        const a = pos(q0), b = pos(q1);
        ctx.strokeStyle = rgba(col, (1 - i / 12) * 0.8); ctx.lineWidth = (m.k === 'shell' ? 1.1 : 2.2) * (1 - i / 14) / z * 1.6;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
      // tête
      const gr = ctx.createRadialGradient(hx, hy, 0, hx, hy, m.k === 'shell' ? 1.2 : 2.6);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, rgba(col, 0.9)); gr.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(hx, hy, m.k === 'shell' ? 1.2 : 2.6, 0, 7); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      if (m.k !== 'shell') {
        const b = pos(p + 0.01), a = pos(p - 0.01); const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang); const sc = (m.k === 'warhead' ? 0.6 : 1) * Math.max(1, 6 / z / 2);
        ctx.fillStyle = '#e8edf4'; ctx.beginPath(); ctx.moveTo(1.4 * sc, 0); ctx.lineTo(0.4 * sc, 0.4 * sc); ctx.lineTo(-1.2 * sc, 0.4 * sc); ctx.lineTo(-1.2 * sc, -0.4 * sc); ctx.lineTo(0.4 * sc, -0.4 * sc); ctx.closePath(); ctx.fill();
        ctx.fillStyle = hostile ? '#ff4d4d' : '#ffb02e'; ctx.fillRect(-0.2 * sc, -0.4 * sc, 0.5 * sc, 0.8 * sc);
        ctx.restore();
      }
    }
    // intercepteurs SAM
    for (const s of G.sams) {
      const dt_ = s.at - s.t; const p = (tick - s.t) / dt_;
      if (p < 0 || p > 1.05) continue;
      const x = s.sx + (s.ix - s.sx) * p, y = s.sy + (s.iy - s.sy) * p - Math.sin(p * Math.PI) * 1.5;
      ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = 'rgba(200,240,255,.7)'; ctx.lineWidth = 1.6 / z;
      ctx.beginPath(); const p0 = Math.max(0, p - 0.25); ctx.moveTo(s.sx + (s.ix - s.sx) * p0, s.sy + (s.iy - s.sy) * p0 - Math.sin(p0 * Math.PI) * 1.5); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 0.5, 0, 7); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function drawFx(now, dt) {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = fxs.length - 1; i >= 0; i--) {
      const f = fxs[i], u = (now - f.t0) / 1000, tot = f.dur / 1000;
      if (u > tot) { fxs.splice(i, 1); continue; }
      const k = f.k, r = f.r, easeOut = q => 1 - Math.pow(1 - clamp(q, 0, 1), 3);
      if (k === 'flash') {
        const a = 1 - u / tot; const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r * (0.6 + u * 2));
        g.addColorStop(0, rgba(f.color, a)); g.addColorStop(1, rgba(f.color, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, r * (0.6 + u * 2), 0, 7); ctx.fill(); continue;
      }
      if (k === 'shot') { ctx.strokeStyle = `rgba(255,230,160,${1 - u / tot})`; ctx.lineWidth = 1.5 / G.cam.z; ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.tx, f.ty); ctx.stroke(); continue; }
      if (k === 'domehit') { ctx.strokeStyle = `rgba(160,250,255,${1 - u / tot})`; ctx.lineWidth = 3 / G.cam.z; ctx.beginPath(); ctx.arc(f.x, f.y, r * 0.6 * easeOut(u / tot) + 1, 0, 7); ctx.stroke(); const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, 6); g.addColorStop(0, `rgba(200,255,255,${1 - u / tot})`); g.addColorStop(1, 'rgba(100,230,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, 6, 0, 7); ctx.fill(); continue; }
      if (k === 'emp') {
        for (let q = 0; q < 3; q++) { const uu = u - q * 0.25; if (uu < 0) continue; const rr = r * easeOut(uu / 1.4); ctx.strokeStyle = `rgba(120,225,255,${clamp(1 - uu / 1.4, 0, 1) * 0.9})`; ctx.lineWidth = 2.2 / G.cam.z * 1.5; ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, 7); ctx.stroke(); }
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r); g.addColorStop(0, `rgba(180,240,255,${(1 - u / tot) * 0.5})`); g.addColorStop(1, 'rgba(60,160,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, 7); ctx.fill();
        if (u < 1.4) { ctx.strokeStyle = 'rgba(210,250,255,.9)'; ctx.lineWidth = 1.2 / G.cam.z * 1.5; for (let b = 0; b < 7; b++) { let x = f.x, y = f.y; const a = hash(f.seed, b) * 6.283 + Math.floor(now / 70) * 0.7; ctx.beginPath(); ctx.moveTo(x, y); for (let s = 1; s <= 6; s++) { x = f.x + Math.cos(a + (hash(b, s + Math.floor(now / 70)) - 0.5) * 0.6) * r * s / 6 * easeOut(u / 0.5); y = f.y + Math.sin(a + (hash(b, s + 7 + Math.floor(now / 70)) - 0.5) * 0.6) * r * s / 6 * easeOut(u / 0.5); ctx.lineTo(x, y); } ctx.stroke(); } }
        continue;
      }
      if (k === 'neutron') {
        for (let q = 0; q < 4; q++) { const uu = (u * 1.4 + q * 0.25) % 1; ctx.strokeStyle = `rgba(150,255,190,${(1 - uu) * 0.7 * (1 - u / tot)})`; ctx.lineWidth = 2 / G.cam.z * 1.5; ctx.beginPath(); ctx.arc(f.x, f.y, r * uu, 0, 7); ctx.stroke(); }
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r); g.addColorStop(0, `rgba(210,255,225,${(1 - u / tot) * 0.55})`); g.addColorStop(1, 'rgba(90,255,150,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, 7); ctx.fill();
        continue;
      }
      // explosions « classiques » : atom / hydrogen / warhead / napalm / shell
      const fireColors = k === 'napalm' ? ['255,230,120', '255,140,30', '200,50,10'] : k === 'warhead' ? ['255,240,230', '255,130,200', '170,40,110'] : ['255,250,200', '255,160,40', '200,50,15'];
      if (u < 0.28) { const a = 1 - u / 0.28; const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r * 1.6); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, r * 1.6, 0, 7); ctx.fill(); }
      const e1 = easeOut(u / (tot * 0.3)), fa = clamp(1 - u / (tot * 0.8), 0, 1);
      const fr = r * (0.2 + 0.85 * e1);
      let g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, fr);
      g.addColorStop(0, `rgba(${fireColors[0]},${fa})`); g.addColorStop(0.45, `rgba(${fireColors[1]},${fa * 0.85})`); g.addColorStop(1, `rgba(${fireColors[2]},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, fr, 0, 7); ctx.fill();
      if (u < 1.4 && k !== 'shell') {
        ctx.strokeStyle = `rgba(255,240,210,${(1 - u / 1.4) * 0.8})`; ctx.lineWidth = Math.max(r * 0.09, 1.2 / G.cam.z);
        ctx.beginPath(); ctx.arc(f.x, f.y, r * 1.3 * easeOut(u / 1.4), 0, 7); ctx.stroke();
      }
      // champignon atomique
      if ((k === 'atom' || k === 'hydrogen' || k === 'warhead') && u > 0.25) {
        const m = clamp((u - 0.25) / (tot * 0.5), 0, 1), me = easeOut(m), fade = clamp(1 - (u - tot * 0.45) / (tot * 0.55), 0, 1);
        const capR = r * (k === 'hydrogen' ? 0.55 : 0.5) * me + 0.2, capY = f.y - r * (0.4 + 1.05 * me) - 0.2;
        ctx.globalCompositeOperation = 'source-over';
        const sg = ctx.createLinearGradient(0, f.y, 0, capY);
        sg.addColorStop(0, `rgba(255,120,40,${0.8 * fade})`); sg.addColorStop(1, `rgba(120,90,80,${0.8 * fade})`);
        ctx.fillStyle = sg; ctx.beginPath(); ctx.moveTo(f.x - capR * 0.22, f.y); ctx.quadraticCurveTo(f.x - capR * 0.16, (f.y + capY) / 2, f.x - capR * 0.3, capY); ctx.lineTo(f.x + capR * 0.3, capY); ctx.quadraticCurveTo(f.x + capR * 0.16, (f.y + capY) / 2, f.x + capR * 0.22, f.y); ctx.closePath(); ctx.fill();
        const cg = ctx.createRadialGradient(f.x, capY - capR * 0.1, 0, f.x, capY, capR * 1.15);
        cg.addColorStop(0, `rgba(255,210,120,${0.95 * fade})`); cg.addColorStop(0.5, `rgba(230,100,40,${0.9 * fade})`); cg.addColorStop(1, `rgba(90,60,55,${0.85 * fade})`);
        ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(f.x, capY, capR * 1.15, capR * 0.75, 0, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.ellipse(f.x - capR * 0.7, capY + capR * 0.25, capR * 0.55, capR * 0.4, 0, 0, 7); ctx.ellipse(f.x + capR * 0.7, capY + capR * 0.25, capR * 0.55, capR * 0.4, 0, 0, 7); ctx.fill();
        ctx.globalCompositeOperation = 'lighter';
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    // particules
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt; if (p.life <= 0) { parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt; p.vx *= 1 - 0.8 * dt; p.vy *= 1 - 0.5 * dt;
      const a = p.life / p.max;
      ctx.globalCompositeOperation = p.add ? 'lighter' : 'source-over';
      ctx.globalAlpha = p.add ? a : a * 0.9;
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (p.add ? a : 1.6 - a * 0.6), 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  function drawLabels(z, vis) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of G.players.values()) {
      if (p.tribe || !p.alive || !p.tiles || !p.spawned) continue;
      const lx = p.lx + 0.5, ly = p.ly + 0.5;
      if (!vis(lx, ly, p.lr)) continue;
      const len = Math.max(4, p.name.length);
      let fs = Math.min(p.lr * 0.32, p.lr * 3.3 / len, 12);
      fs = Math.max(Math.min(fs, 46 / z), 0.01);
      if (fs * z < 6) continue;
      ctx.font = `700 ${fs}px "Segoe UI", sans-serif`;
      ctx.lineWidth = fs * 0.2; ctx.strokeStyle = 'rgba(5,12,22,.85)'; ctx.lineJoin = 'round';
      ctx.strokeText(p.name, lx, ly - fs * 0.45); ctx.fillStyle = '#fff'; ctx.fillText(p.name, lx, ly - fs * 0.45);
      ctx.font = `600 ${fs * 0.78}px "Segoe UI", sans-serif`;
      const tr = p.id === G.pid && G.my ? G.my.troops : p.troops;
      const txt = (p.bl ? '⚔ ' : '') + fmtN(tr);
      ctx.strokeText(txt, lx, ly + fs * 0.55); ctx.fillStyle = '#ffe9a8'; ctx.fillText(txt, lx, ly + fs * 0.55);
      if (p.tr) { ctx.fillStyle = '#ff6a6a'; ctx.font = `700 ${fs * 0.6}px sans-serif`; ctx.fillText('TRAÎTRE', lx, ly + fs * 1.25); }
    }
  }

  function validPlace(type, tx, ty) {
    const g = G, w = g.w;
    if (tx < 0 || ty < 0 || tx >= w || ty >= g.h) return false;
    const i = ty * w + tx;
    if (g.owner[i] !== g.pid || !g.map.ter[i]) return false;
    for (const s of g.structs.values()) if (Math.abs(s.x - tx) < FA.MIN_SPACING && Math.abs(s.y - ty) < FA.MIN_SPACING) return false;
    if (type === 'port') {
      if (!g.map.coast[i]) return false;
      let ok = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = tx + dx, y = ty + dy; if (x >= 0 && y >= 0 && x < w && y < g.h) { const j = y * w + x; if (!g.map.ter[j] && g.map.waterSizes[g.map.waterComp[j]] >= 60) ok = true; } }
      return ok;
    }
    return true;
  }

  function drawOverlay(now, tick) {
    const g = G, z = g.cam.z, m = g.mode;
    if (g.hover && g.hover.tx >= 0 && !m) {
      // surbrillance de la case survolée
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1 / z; ctx.strokeRect(g.hover.tx, g.hover.ty, 1, 1);
    }
    // portées des structures survolées/sélectionnées
    const showRange = s => {
      const r = s.type === 'sam' ? FA.SAM_RANGE : s.type === 'defense' ? FA.DEF_RANGE : s.type === 'station' ? FA.RAIL_RANGE : 0;
      if (!r) return;
      ctx.strokeStyle = s.type === 'sam' ? 'rgba(120,230,255,.6)' : s.type === 'station' ? 'rgba(255,230,150,.35)' : 'rgba(255,220,120,.6)'; ctx.lineWidth = 1.5 / z; ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.arc(s.x + 0.5, s.y + 0.5, r, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = s.type === 'sam' ? 'rgba(120,230,255,.06)' : 'rgba(255,220,120,.05)'; ctx.fill();
    };
    if (g.hoverStruct) showRange(g.hoverStruct);
    if (!m || m.kind === 'spawn' || !g.hover) return;
    const hx = g.hover.fx, hy = g.hover.fy, tx = g.hover.tx, ty = g.hover.ty;
    if (m.kind === 'build') {
      const ok = validPlace(m.type, tx, ty);
      const s = structSize();
      ctx.globalAlpha = 0.85; ctx.drawImage(sprite(m.type, g.players.get(g.pid) ? g.players.get(g.pid).color : '#fff'), tx + 0.5 - s / 2, ty + 0.5 - s / 2, s, s); ctx.globalAlpha = 1;
      ctx.strokeStyle = ok ? 'rgba(90,255,140,.9)' : 'rgba(255,80,80,.9)'; ctx.lineWidth = 2 / z; ctx.beginPath(); ctx.arc(tx + 0.5, ty + 0.5, s * 0.6, 0, 7); ctx.stroke();
      const r = m.type === 'sam' ? FA.SAM_RANGE : m.type === 'defense' ? FA.DEF_RANGE : 0;
      if (r) { ctx.setLineDash([2, 2]); ctx.beginPath(); ctx.arc(tx + 0.5, ty + 0.5, r, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      for (const st of g.structs.values()) if (st.o === g.pid && (st.type === 'sam' || st.type === 'defense') && Math.hypot(st.x - tx, st.y - ty) < 40) showRange(st);
    } else if (m.kind === 'weapon') {
      const W_ = FA.WEAPONS[m.type];
      const rr = m.type === 'mirv' ? W_.spread + 4 : W_.r;
      if (m.type === 'artillery') {
        ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,210,80,.28)'; ctx.lineWidth = 1.5 / z;
        for (const st of g.structs.values()) if (st.o === g.pid && tick >= st.ready) { ctx.beginPath(); ctx.arc(st.x + 0.5, st.y + 0.5, W_.range, 0, 7); ctx.stroke(); }
        ctx.setLineDash([]);
      }
      if (!W_.noTarget) {
        const a = 0.55 + 0.25 * Math.sin(now / 120);
        ctx.strokeStyle = rgba(hexRGB(W_.color), a + 0.2); ctx.fillStyle = rgba(hexRGB(W_.color), 0.12); ctx.lineWidth = 2 / z;
        ctx.beginPath(); ctx.arc(hx, hy, rr, 0, 7); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(hx - rr * 0.4, hy); ctx.lineTo(hx + rr * 0.4, hy); ctx.moveTo(hx, hy - rr * 0.4); ctx.lineTo(hx, hy + rr * 0.4); ctx.stroke();
        // lignes depuis les silos prêts
        if (W_.silo) {
          ctx.setLineDash([1.5, 2]); ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1 / z;
          for (const st of g.structs.values()) if (st.o === g.pid && st.type === 'silo' && tick >= st.ready && tick >= st.cd) { ctx.beginPath(); ctx.moveTo(st.x + 0.5, st.y + 0.5); ctx.lineTo(hx, hy); ctx.stroke(); }
          ctx.setLineDash([]);
        }
      }
    } else if (m.kind === 'move') {
      ctx.strokeStyle = 'rgba(255,220,100,.9)'; ctx.lineWidth = 2 / z; ctx.beginPath(); ctx.arc(hx, hy, 1.5, 0, 7); ctx.stroke();
    }
  }

  // ---------------------------------------------------------------- minicarte
  function drawMini() {
    const mc = document.getElementById('mini'); if (!mc || !G.map || !terrC) return;
    const mx = mc.getContext('2d'), mw = mc.width, mh = mc.height;
    const s = Math.min(mw / G.w, mh / G.h), ox = (mw - G.w * s) / 2, oy = (mh - G.h * s) / 2;
    mx.fillStyle = '#061423'; mx.fillRect(0, 0, mw, mh);
    mx.imageSmoothingEnabled = true; mx.drawImage(terrC, ox, oy, G.w * s, G.h * s);
    mx.imageSmoothingEnabled = false; mx.drawImage(terrL, ox, oy, G.w * s, G.h * s);
    mx.imageSmoothingEnabled = true;
    for (const st of G.structs.values()) if (st.type === 'silo' || st.type === 'city') {
      const pl = G.players.get(st.o); mx.fillStyle = st.type === 'silo' ? '#fff' : (pl ? pl.color : '#888');
      if (st.o === G.pid || st.type === 'silo') mx.fillRect(ox + st.x * s - 1, oy + st.y * s - 1, 2.5, 2.5);
    }
    const tick = G.curTick();
    for (const m of G.missiles.values()) {
      if (m.k === 'shell') continue;
      const host = m.o !== G.pid; mx.strokeStyle = host ? '#ff4040' : '#ffd34d'; mx.lineWidth = 1.2;
      mx.beginPath(); mx.arc(ox + m.x1 * s, oy + m.y1 * s, 3 + (Math.sin(performance.now() / 150) + 1), 0, 7); mx.stroke();
      const p = clamp((tick - m.t0) / m.dur, 0, 1);
      mx.fillStyle = host ? '#ff6060' : '#ffe27a'; mx.fillRect(ox + (m.x0 + (m.x1 - m.x0) * p) * s - 1.5, oy + (m.y0 + (m.y1 - m.y0) * p) * s - 1.5, 3, 3);
    }
    const c = G.cam;
    mx.strokeStyle = '#fff'; mx.lineWidth = 1.2;
    mx.strokeRect(ox + (c.x - W / 2 / c.z) * s, oy + (c.y - H / 2 / c.z) * s, W / c.z * s, H / c.z * s);
  }
  function miniToWorld(ev) {
    const mc = document.getElementById('mini'), r = mc.getBoundingClientRect();
    const mw = mc.width, mh = mc.height, s = Math.min(mw / G.w, mh / G.h), ox = (mw - G.w * s) / 2, oy = (mh - G.h * s) / 2;
    const px = (ev.clientX - r.left) / r.width * mw, py = (ev.clientY - r.top) / r.height * mh;
    return [(px - ox) / s, (py - oy) / s];
  }

  function fmtN(n) {
    n = Math.round(n || 0);
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e4) return Math.round(n / 1e3) + 'k';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
    return String(n);
  }

  return { init, resize, buildTerrain, tileChanged, paintAllOwners, repaintPlayer, frame, fit, clampCam, worldToScreen, screenToWorld, sprite, iconInto,
    explosion, flash, smokePuff, dome, shot, sink, miniToWorld, validPlace, fmtN, hexRGB, get W() { return W; }, get H() { return H; } };
})();
