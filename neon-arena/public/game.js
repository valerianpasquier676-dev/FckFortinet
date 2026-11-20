'use strict';
(() => {
const $ = id => document.getElementById(id);
const COLORS = ['#ff4d6d', '#4dabf7', '#ffd43b', '#69db7c', '#da77f2', '#ff922b', '#38d9a9', '#a9e34b', '#f783ac', '#74c0fc', '#ffa8a8', '#b197fc'];
const INTERP_DELAY = 55; // ms
const canvas = $('c'), ctx = canvas.getContext('2d');

// ------------------------------------------------------------------ état
let ws = null, myId = 0, world = null, admin = false;
const rings = [], lasers = [];
let mode3d = false, modeBanner = 0, modeFlash = 0;
const roster = new Map();
let snaps = [];            // {rt, pl: Map}
let latest = null;         // dernier snapshot
let latestAt = 0;
let pickupsOn = [];
let phase = 0, winner = '', overAt = 0;
const parts = [];
let shake = 0, flash = 0;
let killedBy = '';
const me = { x: 0, y: 0, ready: false };
let camX = 900, camY = 550;
let pingMs = 0;

// ------------------------------------------------------------------ audio
let actx = null, muted = false;
try { muted = localStorage.getItem('na_mute') === '1'; } catch {}
function beep(freq, dur, type = 'square', vol = 0.06, slide = 0) {
  if (muted || !actx) return;
  const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur);
}
const near = (x, y) => { const d = Math.hypot(x - me.x, y - me.y); return Math.max(0.15, 1 - d / 900); };

// ------------------------------------------------------------------ connexion
$('name').value = (() => { try { return localStorage.getItem('na_name') || ''; } catch { return ''; } })();
$('play').onclick = join;
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') join(); });

function join() {
  const name = $('name').value.trim() || 'Joueur';
  try { localStorage.setItem('na_name', name); } catch {}
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch {}
  $('play').disabled = true; $('msg').textContent = 'Connexion…';
  ws = new WebSocket(`ws://${location.host}`);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name }));
  ws.onmessage = e => onMsg(JSON.parse(e.data));
  ws.onerror = () => fail('Impossible de joindre le serveur.');
  ws.onclose = () => { if (world) fail('Connexion perdue. Recharge la page.'); else fail('Connexion fermée.'); };
}
function fail(t) {
  $('menu').classList.remove('hidden'); $('hud').classList.add('hidden');
  $('play').disabled = false; $('msg').textContent = t;
}
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function onMsg(m) {
  if (m.t === 's') return onSnap(m);
  if (m.t === 'welcome') {
    myId = m.id; world = m.world; admin = !!m.admin;
    $('kl').textContent = world.killLimit;
    $('limit').textContent = admin ? '⚡ HÔTE : clic droit/E = zone · T = mode 2D/3D · B = ulti' : `B = ulti · premier à ${world.killLimit} éliminations`;
    $('modeBtn').classList.toggle('hidden', !admin); $('nukeBtn').classList.toggle('hidden', !admin);
    if (admin) $('limit').style.cssText = 'opacity:1;color:#ff8fa3;font-weight:700';
    $('menu').classList.add('hidden'); $('hud').classList.remove('hidden');
    resize();
  } else if (m.t === 'roster') {
    roster.clear(); for (const r of m.list) roster.set(r.id, r);
  } else if (m.t === 'pong') {
    pingMs = Math.round(performance.now() - m.c); $('ping').textContent = pingMs + ' ms';
  } else if (m.t === 'full') {
    $('msg').textContent = 'Partie pleine (16 joueurs max).'; $('play').disabled = false;
  }
}
setInterval(() => send({ t: 'ping', c: performance.now() }), 2000);

const nameOf = id => (roster.get(id) || { n: '?' }).n;
const colorOf = id => COLORS[(roster.get(id) || { c: 0 }).c % COLORS.length];

// ------------------------------------------------------------------ snapshots
function onSnap(m) {
  const now = performance.now();
  const pl = new Map();
  for (const a of m.p) pl.set(a[0], { x: a[1], y: a[2], a: a[3], hp: a[4], fl: a[5], k: a[6], d: a[7], rt: a[8], u: a[9] });
  if (!!m.md !== mode3d) setMode(!!m.md, false);
  const s = { rt: now, pl };
  snaps.push(s); if (snaps.length > 12) snaps.shift();
  latest = { pl, b: m.b }; latestAt = now;
  pickupsOn = m.pk;
  const wasOver = phase;
  phase = m.ph; winner = m.w || ''; overAt = now + (m.ro || 0);
  if (phase === 1 && !wasOver) { beep(523, 0.15, 'triangle', 0.08); setTimeout(() => beep(784, 0.3, 'triangle', 0.08), 150); }
  for (const e of m.ev) onEvent(e);
}

function burst(x, y, color, n, speed, life, size = 3) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color, size: size * (0.5 + Math.random()) });
  }
}

function setMode(on, announce) {
  mode3d = on; modeBanner = 2.2; modeFlash = 0.5;
  if (on) camYaw = -Math.PI / 2;
  if (on) { input.ang = me.ready && latest && latest.pl.get(myId) ? latest.pl.get(myId).a : input.ang; }
  beep(on ? 300 : 500, 0.35, 'sawtooth', 0.07, on ? 600 : -250);
  $('modeTxt').textContent = on ? 'MODE 3D · LASERS' : 'MODE 2D · BALLES';
  $('modeTxt').classList.add('show'); clearTimeout(setMode.t); setMode.t = setTimeout(() => $('modeTxt').classList.remove('show'), 2200);
  $('hint3d').classList.toggle('hidden', !on);
}

function onEvent(e) {
  if (e.e === 'L') {
    lasers.push({ x1: e.x, y1: e.y, x2: e.x2, y2: e.y2, c: colorOf(e.id), life: 0.14, max: 0.14 });
    beep(e.id === myId ? 900 : 700, 0.1, 'sawtooth', 0.04 * near(e.x, e.y), -500);
  } else if (e.e === 'u') {
    rings.push({ x: e.x, y: e.y, r: e.r, life: 0.55, max: 0.55, c: '#69f0ff' });
    burst(e.x, e.y, colorOf(e.id), 50, 480, 0.7, 4);
    burst(e.x, e.y, '#69f0ff', 30, 360, 0.6, 3);
    if (e.id === myId || Math.hypot(e.x - me.x, e.y - me.y) < 400) shake = Math.max(shake, 12);
    beep(180, 0.5, 'square', 0.1 * near(e.x, e.y), -120);
  } else if (e.e === 'm') {
    // géré via le snapshot (setMode)
  } else if (e.e === 'n') {
    rings.push({ x: e.x, y: e.y, r: e.r, life: 0.6, max: 0.6, c: '#ff4d6d' });
    burst(e.x, e.y, '#ff4d6d', 60, 520, 0.8, 5);
    burst(e.x, e.y, '#ffe066', 30, 380, 0.6, 4);
    shake = Math.max(shake, 14);
    beep(70, 0.6, 'sawtooth', 0.12, -40);
  } else if (e.e === 's') {
    const c = colorOf(e.id);
    burst(e.x + Math.cos(e.a) * 22, e.y + Math.sin(e.a) * 22, c, 3, 120, 0.2, 2);
    beep(e.id === myId ? 520 : 380, 0.09, 'square', 0.045 * near(e.x, e.y), -260);
  } else if (e.e === 'h') {
    burst(e.x, e.y, '#fff', 6, 180, 0.3, 2);
    if (e.v === myId) { shake = 10; flash = 0.35; beep(140, 0.15, 'sawtooth', 0.09, -80); }
    else beep(240, 0.07, 'triangle', 0.05 * near(e.x, e.y), -100);
  } else if (e.e === 'w') {
    burst(e.x, e.y, '#8fa4ff', 4, 110, 0.25, 2);
  } else if (e.e === 'k') {
    burst(e.x, e.y, colorOf(e.v), 36, 340, 0.8, 4);
    burst(e.x, e.y, '#fff', 12, 260, 0.5, 3);
    addFeed(e);
    if (e.v === myId) { killedBy = e.k ? nameOf(e.k) : ''; shake = 18; }
    beep(110, 0.35, 'sawtooth', 0.09 * near(e.x, e.y), -70);
  } else if (e.e === 'p') {
    burst(e.x, e.y, e.t === 'hp' ? '#69f0ae' : '#ffe066', 20, 220, 0.6, 3);
    if (e.id === myId) beep(e.t === 'hp' ? 660 : 880, 0.2, 'sine', 0.09, 300);
  }
}

function addFeed(e) {
  const d = document.createElement('div');
  const mk = (txt, id) => { const b = document.createElement('b'); b.textContent = txt; b.style.color = colorOf(id); return b; };
  if (e.k && e.k !== e.v) {
    d.append(mk(nameOf(e.k), e.k), document.createTextNode(' 💥 '), mk(nameOf(e.v), e.v));
  } else d.append(mk(nameOf(e.v), e.v), document.createTextNode(' est éliminé'));
  $('feed').prepend(d);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  setTimeout(() => d.remove(), 5000);
}

// ------------------------------------------------------------------ interpolation
const angLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

function renderState(id, rt) {
  for (let i = snaps.length - 1; i >= 0; i--) {
    const s1 = snaps[i], p1 = s1.pl.get(id);
    if (!p1) continue;
    if (s1.rt <= rt || i === 0) return p1;
    const s0 = snaps[i - 1], p0 = s0.pl.get(id);
    if (s0.rt <= rt && p0) {
      const t = (rt - s0.rt) / (s1.rt - s0.rt || 1);
      if (!(p0.fl & 1) !== !(p1.fl & 1) || Math.hypot(p1.x - p0.x, p1.y - p0.y) > 120) return p1;
      return { ...p1, x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t, a: angLerp(p0.a, p1.a, t) };
    }
  }
  return null;
}

// ------------------------------------------------------------------ entrées
const keys = new Set();
const mouse = { x: 0, y: 0, down: false };
const touch = { move: null, aim: null }; // {id, ox, oy, x, y}
const input = { mx: 0, my: 0, ang: 0, fire: false };
let lastSent = 0, lastKey = '';

addEventListener('keydown', e => {
  if (e.target.id === 'name') return;
  keys.add(e.code);
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyE' && !e.repeat) nuke();
  if (e.code === 'KeyB' && !e.repeat) ult();
  if (e.code === 'KeyT' && !e.repeat) toggleMode();
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouse.down = false; });
canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; } });
canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse') {
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (e.button === 0) mouse.down = true;
    if (e.button === 2) nuke();
    return;
  }
  const side = e.clientX < innerWidth / 2 ? 'move' : 'aim';
  if (!touch[side]) { touch[side] = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); }
});
addEventListener('pointerup', e => {
  if (e.pointerType === 'mouse') { if (e.button === 0) mouse.down = false; return; }
  for (const k of ['move', 'aim']) if (touch[k] && touch[k].id === e.pointerId) touch[k] = null;
});
addEventListener('pointercancel', e => { for (const k of ['move', 'aim']) if (touch[k] && touch[k].id === e.pointerId) touch[k] = null; });
canvas.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') return;
  for (const k of ['move', 'aim']) if (touch[k] && touch[k].id === e.pointerId) { touch[k].x = e.clientX; touch[k].y = e.clientY; }
});
addEventListener('contextmenu', e => e.preventDefault());

function mouseWorld() {
  const s = camScale();
  return { x: (mouse.x - innerWidth / 2) / s + camX, y: (mouse.y - innerHeight / 2) / s + camY };
}
function nuke() {
  if (!admin || !world) return;
  const w = mode3d && aimPt ? aimPt : mouseWorld();
  send({ t: 'nuke', x: w.x, y: w.y });
}
function ult() { if (world) send({ t: 'ult' }); }
function toggleMode() { if (admin && world) send({ t: 'mode' }); }
$('ultBtn').onclick = ult;
$('modeBtn').onclick = toggleMode;
$('nukeBtn').onclick = nuke;
if ('ontouchstart' in window) document.body.classList.add('touch');

function toggleMute() { muted = !muted; try { localStorage.setItem('na_mute', muted ? '1' : '0'); } catch {} $('mute').textContent = muted ? '🔇' : '🔊'; }
$('mute').onclick = toggleMute; $('mute').textContent = muted ? '🔇' : '🔊';
$('botAdd').onclick = () => send({ t: 'bot', d: 1 });
$('botDel').onclick = () => send({ t: 'bot', d: -1 });

function stick(t, max = 60) {
  if (!t) return null;
  let dx = t.x - t.ox, dy = t.y - t.oy; const l = Math.hypot(dx, dy);
  if (l > max) { dx = dx / l * max; dy = dy / l * max; }
  return { dx: dx / max, dy: dy / max };
}

function readInput() {
  if (mode3d) return readInput3d();
  let mx = 0, my = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
  let fire = mouse.down || keys.has('Space');
  const mv = stick(touch.move);
  if (mv) { mx = mv.dx; my = mv.dy; }
  const am = stick(touch.aim);
  if (am && Math.hypot(am.dx, am.dy) > 0.2) { input.ang = Math.atan2(am.dy, am.dx); fire = true; }
  else if (!touch.aim) {
    // visée souris: depuis la position écran du joueur
    const s = camScale(), sx = (me.x - camX) * s + innerWidth / 2, sy = (me.y - camY) * s + innerHeight / 2;
    if (mouse.x || mouse.y) input.ang = Math.atan2(mouse.y - sy, mouse.x - sx);
  }
  if (phase === 1) fire = false;
  input.mx = Math.round(mx * 100) / 100; input.my = Math.round(my * 100) / 100; input.fire = fire;
}

// Mode 3D: caméra libre derrière le joueur, curseur libre = on vise le point du sol sous la souris.
// W/A/S/D se déplacent par rapport à la caméra, ←/→ la font tourner, molette = zoom.
function readInput3d() {
  const dt = 0.016;
  if (keys.has('ArrowLeft')) camYaw -= 1.8 * dt;
  if (keys.has('ArrowRight')) camYaw += 1.8 * dt;
  const cy = Math.cos(camYaw), sy = Math.sin(camYaw);
  let f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  let s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  let fire = mouse.down || keys.has('Space');
  const mv = stick(touch.move);
  if (mv) { f = -mv.dy; s = mv.dx; }
  const am = stick(touch.aim);
  if (am && Math.hypot(am.dx, am.dy) > 0.2) {
    input.ang = Math.atan2(sy * -am.dy + cy * am.dx, cy * -am.dy - sy * am.dx); fire = true;
  } else if (!touch.aim && aimPt && (mouse.x || mouse.y)) {
    input.ang = Math.atan2(aimPt.y - me.y, aimPt.x - me.x);
  }
  // la caméra suit le canon: elle tourne vers la direction visée (zone morte au centre)
  let diff = Math.atan2(Math.sin(input.ang - camYaw), Math.cos(input.ang - camYaw));
  if (Math.abs(diff) < 0.06) diff = 0;
  camYaw += Math.max(-3 * dt, Math.min(3 * dt, diff * 2.5 * dt));
  if (phase === 1) fire = false;
  input.mx = Math.round((cy * f - sy * s) * 100) / 100; input.my = Math.round((sy * f + cy * s) * 100) / 100; input.fire = fire;
}
addEventListener('wheel', e => { if (mode3d) camDist = Math.max(260, Math.min(760, camDist * (1 + e.deltaY * 0.001))); }, { passive: true });

setInterval(() => {
  if (!world) return;
  readInput();
  const now = performance.now();
  const key = `${input.mx},${input.my},${input.fire}`;
  if (key !== lastKey || now - lastSent > 33) {
    send({ t: 'in', mx: input.mx, my: input.my, ang: Math.round(input.ang * 100) / 100, fire: input.fire });
    lastSent = now; lastKey = key;
  }
}, 16);

// ------------------------------------------------------------------ rendu
let dpr = 1;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(innerWidth * dpr); canvas.height = Math.floor(innerHeight * dpr);
}
addEventListener('resize', resize); resize();
const camScale = () => Math.min(innerWidth / 1300, innerHeight / 800) * (innerWidth < 700 ? 1.15 : 1);

function roundRect(x, y, w, h) { ctx.beginPath(); ctx.rect(x, y, w, h); }

let lastT = performance.now();
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  draw(t, dt);
}
requestAnimationFrame(frame);

function draw(t, dt) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#070a14'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!world) return;

  const rt = t - INTERP_DELAY;
  const mine = latest && latest.pl.get(myId);
  if (mine) {
    if (!me.ready || Math.hypot(mine.x - me.x, mine.y - me.y) > 100) { me.x = mine.x; me.y = mine.y; me.ready = true; }
    else { const k = Math.min(1, dt * 30); me.x += (mine.x - me.x) * k; me.y += (mine.y - me.y) * k; }
  }

  if (mode3d) { draw3d(t, dt, mine, rt); return; }

  // caméra
  const s = camScale(), vw = innerWidth / s, vh = innerHeight / s;
  let tx = me.ready ? me.x : world.w / 2, ty = me.ready ? me.y : world.h / 2;
  tx = vw >= world.w ? world.w / 2 : Math.max(vw / 2, Math.min(world.w - vw / 2, tx));
  ty = vh >= world.h ? world.h / 2 : Math.max(vh / 2, Math.min(world.h - vh / 2, ty));
  camX += (tx - camX) * Math.min(1, dt * 12); camY += (ty - camY) * Math.min(1, dt * 12);
  shake = Math.max(0, shake - dt * 40); flash = Math.max(0, flash - dt);
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;

  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (innerWidth / 2 - camX * s + sx), dpr * (innerHeight / 2 - camY * s + sy));

  // sol + grille
  ctx.fillStyle = '#0b1022'; ctx.fillRect(0, 0, world.w, world.h);
  ctx.strokeStyle = 'rgba(90,120,255,.10)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let x = 0; x <= world.w; x += 100) { ctx.moveTo(x, 0); ctx.lineTo(x, world.h); }
  for (let y = 0; y <= world.h; y += 100) { ctx.moveTo(0, y); ctx.lineTo(world.w, y); }
  ctx.stroke();
  ctx.strokeStyle = '#4c6fff'; ctx.lineWidth = 4; ctx.shadowColor = '#4c6fff'; ctx.shadowBlur = 18;
  ctx.strokeRect(0, 0, world.w, world.h); ctx.shadowBlur = 0;

  // murs
  for (const w of world.walls) {
    ctx.fillStyle = '#18213f'; ctx.fillRect(w.x, w.y, w.w, w.h);
    ctx.strokeStyle = '#6f8cff'; ctx.lineWidth = 2; ctx.shadowColor = '#4c6fff'; ctx.shadowBlur = 10;
    ctx.strokeRect(w.x, w.y, w.w, w.h); ctx.shadowBlur = 0;
  }

  // bonus
  world.pickups.forEach((p, i) => {
    if (!pickupsOn[i]) return;
    const pulse = 1 + Math.sin(t / 200 + i) * 0.12, c = p.type === 'hp' ? '#69f0ae' : '#ffe066';
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(pulse, pulse);
    ctx.shadowColor = c; ctx.shadowBlur = 16; ctx.strokeStyle = c; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, 7); ctx.stroke(); ctx.fillStyle = c;
    if (p.type === 'hp') { ctx.fillRect(-3.5, -9, 7, 18); ctx.fillRect(-9, -3.5, 18, 7); }
    else { ctx.beginPath(); ctx.moveTo(3, -10); ctx.lineTo(-6, 2); ctx.lineTo(0, 2); ctx.lineTo(-3, 10); ctx.lineTo(6, -3); ctx.lineTo(0, -3); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  });

  // balles
  if (latest) {
    const age = Math.min(0.1, (t - latestAt) / 1000);
    ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (const b of latest.b) {
      const x = b[0] + b[2] * age, y = b[1] + b[3] * age, c = colorOf(b[4]);
      ctx.strokeStyle = c; ctx.shadowColor = c; ctx.shadowBlur = 12; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.moveTo(x - b[2] * 0.035, y - b[3] * 0.035); ctx.lineTo(x, y); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  }

  // lasers (si le mode vient de basculer)
  ctx.lineCap = 'round';
  for (let i = lasers.length - 1; i >= 0; i--) {
    const l = lasers[i]; l.life -= dt;
    if (l.life <= 0) { lasers.splice(i, 1); continue; }
    ctx.globalAlpha = l.life / l.max; ctx.strokeStyle = l.c; ctx.lineWidth = 3; ctx.shadowColor = l.c; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.moveTo(l.x1, l.y1); ctx.lineTo(l.x2, l.y2); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;

  // joueurs
  let myState = null;
  for (const [id] of roster) {
    const st = id === myId ? (mine ? { ...mine, x: me.x, y: me.y, a: input.ang } : null) : renderState(id, rt);
    if (!st) continue;
    if (id === myId) myState = st;
    if (!(st.fl & 1)) continue;
    drawPlayer(id, st, t);
  }

  // particules
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.life -= dt;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96;
    ctx.globalAlpha = p.life / p.max; ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;

  // pouvoir hôte: anneaux d'explosion + réticule
  for (let i = rings.length - 1; i >= 0; i--) {
    const g = rings[i]; g.life -= dt;
    if (g.life <= 0) { rings.splice(i, 1); continue; }
    const k = 1 - g.life / g.max;
    ctx.globalAlpha = 1 - k; ctx.lineWidth = 6; ctx.strokeStyle = g.c; ctx.shadowColor = g.c; ctx.shadowBlur = 20;
    ctx.fillStyle = g.c + '40';
    ctx.beginPath(); ctx.arc(g.x, g.y, g.r * (0.3 + 0.7 * k), 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  if (admin) {
    const w = mouseWorld();
    ctx.strokeStyle = 'rgba(255,77,109,.55)'; ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(w.x, w.y, 150, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  }

  // joysticks tactiles
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const k of ['move', 'aim']) {
    const j = touch[k]; if (!j) continue;
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(j.ox, j.oy, 60, 0, 7); ctx.stroke();
    const st = stick(j); ctx.fillStyle = k === 'aim' ? 'rgba(255,100,120,.5)' : 'rgba(255,255,255,.4)';
    ctx.beginPath(); ctx.arc(j.ox + st.dx * 60, j.oy + st.dy * 60, 26, 0, 7); ctx.fill();
  }
  if (flash > 0) { ctx.fillStyle = `rgba(255,30,60,${flash * 0.6})`; ctx.fillRect(0, 0, innerWidth, innerHeight); }

  updateHud(t, myState);
}

// ------------------------------------------------------------------ rendu 3D (perspective sur canvas: éclairage, brouillard, reflets, ville au loin)
const NEAR = 12;
const FOG = [16, 24, 58];
const LIGHT = [-0.45, -0.55, 0.7].map((v, _, a) => v / Math.hypot(...a));
let camYaw = -Math.PI / 2, camPitch = 0.42, camDist = 440;   // yaw -90° = le haut de la carte 2D est « devant »
let aimPt = null, mirror = false;
const cam = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, rx: 0, ry: 0, ux: 0, uy: 0, uz: 0, F: 600, cx: 0, cy: 0 };

function setupCam(px, py, W, H, shk) {
  const cy = Math.cos(camYaw), sy = Math.sin(camYaw), cp = Math.cos(camPitch), sp = Math.sin(camPitch);
  cam.fx = cy * cp; cam.fy = sy * cp; cam.fz = -sp;
  cam.rx = -sy; cam.ry = cy;
  cam.ux = cy * sp; cam.uy = sy * sp; cam.uz = cp;
  cam.x = px - cam.fx * camDist; cam.y = py - cam.fy * camDist; cam.z = 14 - cam.fz * camDist;
  cam.F = Math.min(W, H * 1.5) * 0.95; cam.cx = W / 2 + shk; cam.cy = H * 0.5 + shk;
}
// monde (X,Y,Z) -> espace caméra {r (droite), u (haut), d (profondeur)}; mirror = reflet dans le sol
function toCam(X, Y, Z) {
  if (mirror) Z = -Z;
  const dx = X - cam.x, dy = Y - cam.y, dz = Z - cam.z;
  return { r: dx * cam.rx + dy * cam.ry, u: dx * cam.ux + dy * cam.uy + dz * cam.uz, d: dx * cam.fx + dy * cam.fy + dz * cam.fz };
}
const scr = p => [cam.cx + (p.r / p.d) * cam.F, cam.cy - (p.u / p.d) * cam.F];
function proj(X, Y, Z) { const p = toCam(X, Y, Z); return p.d < NEAR ? null : scr(p); }
// pixel écran -> point du sol (plan z = zPlane)
function unproject(mx, my, zPlane) {
  const r = (mx - cam.cx) / cam.F, u = -(my - cam.cy) / cam.F;
  const dx = cam.rx * r + cam.ux * u + cam.fx, dy = cam.ry * r + cam.uy * u + cam.fy, dz = cam.uz * u + cam.fz;
  if (dz > -1e-3) { const l = Math.hypot(dx, dy) || 1; return { x: cam.x + (dx / l) * 3000, y: cam.y + (dy / l) * 3000 }; }
  const t = (zPlane - cam.z) / dz;
  return { x: cam.x + dx * t, y: cam.y + dy * t };
}

function polyScr(pts) {
  const cs = pts.map(q => toCam(q[0], q[1], q[2])), out = [];
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i], b = cs[(i + 1) % cs.length], ain = a.d >= NEAR, bin = b.d >= NEAR;
    if (ain) out.push(a);
    if (ain !== bin) { const k = (NEAR - a.d) / (b.d - a.d); out.push({ r: a.r + (b.r - a.r) * k, u: a.u + (b.u - a.u) * k, d: NEAR }); }
  }
  return out.length >= 3 ? out.map(scr) : null;
}
function fillPoly(pts3, fill, stroke, glow) {
  const p = polyScr(pts3); if (!p) return;
  ctx.beginPath(); p.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.4; ctx.shadowColor = stroke; ctx.shadowBlur = glow || 0; ctx.stroke(); ctx.shadowBlur = 0; }
}
function line3d(a, b, color, width, glow) {
  const ca = toCam(a[0], a[1], a[2]), cb = toCam(b[0], b[1], b[2]);
  if (ca.d < NEAR && cb.d < NEAR) return;
  let A = ca, B = cb;
  if (ca.d < NEAR) { const k = (NEAR - ca.d) / (cb.d - ca.d); A = { r: ca.r + (cb.r - ca.r) * k, u: ca.u + (cb.u - ca.u) * k, d: NEAR }; }
  else if (cb.d < NEAR) { const k = (NEAR - cb.d) / (ca.d - cb.d); B = { r: cb.r + (ca.r - cb.r) * k, u: cb.u + (ca.u - cb.u) * k, d: NEAR }; }
  const p = scr(A), q = scr(B);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.shadowColor = color; ctx.shadowBlur = glow || 0;
  ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.shadowBlur = 0;
}
function circle3d(x, y, z, rad, color, width, glow) {
  const n = 32; let prev = null;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, p = [x + Math.cos(a) * rad, y + Math.sin(a) * rad, z];
    if (prev) line3d(prev, p, color, width, glow);
    prev = p;
  }
}

const rgb = hex => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
function shadeCol(c, k, d) {
  const f = Math.min(0.88, Math.max(0, (d - 350) / 2800));
  return `rgb(${(c[0] * k * (1 - f) + FOG[0] * f) | 0},${(c[1] * k * (1 - f) + FOG[1] * f) | 0},${(c[2] * k * (1 - f) + FOG[2] * f) | 0})`;
}

// boîte éclairée (lambert + brouillard); faces tournées vers la caméra seulement
function box3d(cx, cy, z0, lx, ly, h, rot, col, edge, glow) {
  const c = Math.cos(rot), s = Math.sin(rot), hx = lx / 2, hy = ly / 2, z1 = z0 + h, mz = mirror ? -1 : 1;
  const P = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
  const NL = [[0, -1], [1, 0], [0, 1], [-1, 0]], faces = [];
  for (let i = 0; i < 4; i++) {
    const a = P[i], b = P[(i + 1) % 4], n = NL[i];
    faces.push({ pts: [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]],
      n: [n[0] * c - n[1] * s, n[0] * s + n[1] * c, 0], c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (z0 + z1) / 2] });
  }
  faces.push({ pts: P.map(p => [p[0], p[1], z1]), n: [0, 0, 1], c: [cx, cy, z1] });
  faces.push({ pts: P.map(p => [p[0], p[1], z0]), n: [0, 0, -1], c: [cx, cy, z0] });
  for (const f of faces) {
    const nz = f.n[2] * mz;
    if (f.n[0] * (cam.x - f.c[0]) + f.n[1] * (cam.y - f.c[1]) + nz * (cam.z - f.c[2] * mz) <= 0) continue;
    const k = 0.28 + 0.72 * Math.max(0, f.n[0] * LIGHT[0] + f.n[1] * LIGHT[1] + nz * LIGHT[2]) + (glow || 0);
    fillPoly(f.pts, shadeCol(col, k, toCam(f.c[0], f.c[1], f.c[2]).d), edge, edge ? 6 : 0);
  }
}

// décor lointain: ville + étoiles (générés une fois)
const skyline = (() => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2 + rnd() * 0.08, r = 2300 + rnd() * 1300;
    out.push({ x: 900 + Math.cos(a) * r, y: 550 + Math.sin(a) * r, w: 110 + rnd() * 190, d: 110 + rnd() * 190, h: 260 + rnd() * 1000, rot: rnd() * 3 });
  }
  return out;
})();
const stars = Array.from({ length: 150 }, (_, i) => {
  const a = ((i * 2654435761) % 1000) / 1000 * Math.PI * 2, e = 0.04 + (((i * 40503) % 997) / 997) * 1.1;
  return { a, e, s: 0.6 + (i % 5) * 0.3 };
});

const WALL_H = 92;
function draw3d(t, dt, mine, rt) {
  const W = innerWidth, H = innerHeight, g = ctx;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ang = input.ang, px = me.ready ? me.x : world.w / 2, py = me.ready ? me.y : world.h / 2;
  shake = Math.max(0, shake - dt * 40); flash = Math.max(0, flash - dt);
  setupCam(px, py, W, H, shake ? (Math.random() - 0.5) * shake : 0);
  mirror = false;
  const ap = unproject(mouse.x, mouse.y, 20);
  aimPt = { x: Math.max(0, Math.min(world.w, ap.x)), y: Math.max(0, Math.min(world.h, ap.y)) };

  // ciel
  const hy = cam.cy - (Math.sin(camPitch) / Math.cos(camPitch)) * cam.F;
  let gr = g.createLinearGradient(0, 0, 0, Math.max(10, hy));
  gr.addColorStop(0, '#02030a'); gr.addColorStop(0.7, '#101a44'); gr.addColorStop(1, '#3a2a70');
  g.fillStyle = gr; g.fillRect(0, 0, W, Math.max(0, hy) + 1);
  for (const s of stars) {
    const q = proj(cam.x + Math.cos(s.a) * Math.cos(s.e) * 9000, cam.y + Math.sin(s.a) * Math.cos(s.e) * 9000, cam.z + Math.sin(s.e) * 9000);
    if (!q || q[1] > hy) continue;
    g.fillStyle = `rgba(255,255,255,${0.35 + 0.3 * Math.sin(t / 700 + s.a * 9)})`; g.fillRect(q[0], q[1], s.s, s.s);
  }
  const moon = proj(cam.x + Math.cos(0.9) * 6000, cam.y + Math.sin(0.9) * 6000, 2300);
  if (moon && moon[1] < hy + 40) {
    const rg = g.createRadialGradient(moon[0], moon[1], 4, moon[0], moon[1], 90);
    rg.addColorStop(0, 'rgba(255,245,230,.95)'); rg.addColorStop(0.18, 'rgba(255,240,220,.9)'); rg.addColorStop(0.2, 'rgba(160,180,255,.25)'); rg.addColorStop(1, 'rgba(160,180,255,0)');
    g.fillStyle = rg; g.fillRect(moon[0] - 90, moon[1] - 90, 180, 180);
  }
  // sol + lueur d'horizon
  gr = g.createLinearGradient(0, hy, 0, H);
  gr.addColorStop(0, '#2a2466'); gr.addColorStop(0.12, '#141c46'); gr.addColorStop(0.5, '#0a1130'); gr.addColorStop(1, '#060a1c');
  g.fillStyle = gr; g.fillRect(0, hy, W, H - hy);

  // ville au loin
  for (const b of skyline.map(b => ({ b, d: toCam(b.x, b.y, 0).d })).sort((p, q) => q.d - p.d)) {
    if (b.d < 200) continue;
    box3d(b.b.x, b.b.y, 0, b.b.w, b.b.d, b.b.h, b.b.rot, [34, 44, 100], 'rgba(105,240,255,.28)', 0);
  }
  // brume d'horizon
  gr = g.createLinearGradient(0, hy - 60, 0, hy + 50);
  gr.addColorStop(0, 'rgba(70,60,170,0)'); gr.addColorStop(0.55, 'rgba(70,60,170,.4)'); gr.addColorStop(1, 'rgba(20,28,70,0)');
  g.fillStyle = gr; g.fillRect(0, hy - 60, W, 110);

  // objets
  const items = [];
  const dep = (X, Y) => toCam(X, Y, 0).d;
  for (const w of world.walls) items.push({ k: 'w', w, d: dep(w.x + w.w / 2, w.y + w.h / 2) - Math.max(w.w, w.h) * 0.3 });
  const B = 60, WW = world.w, HH = world.h;
  for (const w of [{ x: -B, y: -B, w: WW + 2 * B, h: B }, { x: -B, y: HH, w: WW + 2 * B, h: B }, { x: -B, y: 0, w: B, h: HH }, { x: WW, y: 0, w: B, h: HH }])
    items.push({ k: 'w', w, edge: true, d: dep(w.x + w.w / 2, w.y + w.h / 2) - Math.max(w.w, w.h) * 0.45 });
  world.pickups.forEach((p, i) => { if (pickupsOn[i]) items.push({ k: 'p', p, i, d: dep(p.x, p.y) }); });
  for (const [id] of roster) {
    const st = id === myId ? (mine ? { ...mine, x: me.x, y: me.y, a: ang } : null) : renderState(id, rt);
    if (st && (st.fl & 1)) items.push({ k: 'pl', id, st, d: dep(st.x, st.y) });
  }
  items.sort((a, b) => b.d - a.d);
  const drawItem = it => {
    if (it.k === 'w') drawWall3d(it.w, it.edge);
    else if (it.k === 'p') drawPickup3d(it.p, it.i, t);
    else drawPlayer3d(it.id, it.st, t);
  };

  // reflets (sol brillant)
  mirror = true; g.globalAlpha = 0.2;
  for (const it of items) drawItem(it);
  mirror = false; g.globalAlpha = 1;

  // dalles + grille (s'estompent avec la distance)
  const gx0 = Math.max(0, Math.floor((px - 900) / 100) * 100), gx1 = Math.min(world.w, Math.ceil((px + 900) / 100) * 100);
  const gy0 = Math.max(0, Math.floor((py - 900) / 100) * 100), gy1 = Math.min(world.h, Math.ceil((py + 900) / 100) * 100);
  for (let x = gx0; x < gx1; x += 100) for (let y = gy0; y < gy1; y += 100) {
    if (((x + y) / 100) & 1) fillPoly([[x, y, 0], [x + 100, y, 0], [x + 100, y + 100, 0], [x, y + 100, 0]], 'rgba(90,120,255,.055)');
  }
  g.lineCap = 'round';
  for (let x = gx0; x <= gx1; x += 100) for (let y = gy0; y < gy1; y += 150) {
    const d = dep(x, y); g.globalAlpha = Math.max(0, 0.5 - d / 2600);
    line3d([x, y, 0], [x, Math.min(gy1, y + 150), 0], '#6f8cff', 1);
  }
  for (let y = gy0; y <= gy1; y += 100) for (let x = gx0; x < gx1; x += 150) {
    const d = dep(x, y); g.globalAlpha = Math.max(0, 0.5 - d / 2600);
    line3d([x, y, 0], [Math.min(gx1, x + 150), y, 0], '#6f8cff', 1);
  }
  g.globalAlpha = 1;

  // ligne de visée au sol
  if (me.ready && latest && latest.pl.get(myId) && (latest.pl.get(myId).fl & 1)) {
    g.globalAlpha = 0.35; line3d([px, py, 2], [aimPt.x, aimPt.y, 2], '#ffffff', 1.5);
    g.globalAlpha = 0.9; circle3d(aimPt.x, aimPt.y, 2, 14, '#ffffff', 2, 8); circle3d(aimPt.x, aimPt.y, 2, 4, '#ff6b81', 2, 6);
    if (admin) { g.globalAlpha = 0.45; circle3d(aimPt.x, aimPt.y, 2, 150, '#ff4d6d', 2); }
    g.globalAlpha = 1;
  }

  for (const it of items) drawItem(it);

  // anneaux (zone / ulti)
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]; r.life -= dt;
    if (r.life <= 0) { rings.splice(i, 1); continue; }
    const k = 1 - r.life / r.max; g.globalAlpha = 1 - k;
    circle3d(r.x, r.y, 2, r.r * (0.3 + 0.7 * k), r.c, 5, 18);
    circle3d(r.x, r.y, 45, r.r * (0.3 + 0.7 * k) * 0.8, r.c, 3, 14);
  }
  g.globalAlpha = 1;

  // lasers (halo + cœur blanc)
  for (let i = lasers.length - 1; i >= 0; i--) {
    const l = lasers[i]; l.life -= dt;
    if (l.life <= 0) { lasers.splice(i, 1); continue; }
    const f = l.life / l.max, a = [l.x1, l.y1, 22], b = [l.x2, l.y2, 22];
    g.globalAlpha = f * 0.35; line3d(a, b, l.c, 16, 30);
    g.globalAlpha = f * 0.8; line3d(a, b, l.c, 6, 18);
    g.globalAlpha = f; line3d(a, b, '#ffffff', 2, 0);
    const q = proj(l.x2, l.y2, 22);
    if (q) { const rg = g.createRadialGradient(q[0], q[1], 1, q[0], q[1], 26); rg.addColorStop(0, '#fff'); rg.addColorStop(0.3, l.c); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(q[0] - 26, q[1] - 26, 52, 52); }
  }
  g.globalAlpha = 1;

  // particules
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.life -= dt;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96;
    const z = 20 + (1 - p.life / p.max) * 15, sp = proj(p.x, p.y, z), c = toCam(p.x, p.y, z);
    if (!sp) continue;
    g.globalAlpha = p.life / p.max; g.fillStyle = p.color;
    const sz = Math.max(1.5, (p.size * 2.2 / c.d) * cam.F * 0.5);
    g.fillRect(sp[0] - sz / 2, sp[1] - sz / 2, sz, sz);
  }
  g.globalAlpha = 1;

  // vignette
  const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,10,.5)'); g.fillStyle = vg; g.fillRect(0, 0, W, H);

  // joysticks + flash dégâts
  for (const k of ['move', 'aim']) {
    const j = touch[k]; if (!j) continue;
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.beginPath(); g.arc(j.ox, j.oy, 60, 0, 7); g.stroke();
    const st = stick(j); g.fillStyle = k === 'aim' ? 'rgba(255,100,120,.5)' : 'rgba(255,255,255,.4)';
    g.beginPath(); g.arc(j.ox + st.dx * 60, j.oy + st.dy * 60, 26, 0, 7); g.fill();
  }
  if (flash > 0) { g.fillStyle = `rgba(255,30,60,${flash * 0.6})`; g.fillRect(0, 0, W, H); }
  updateHud(t, mine);
}

function drawWall3d(w, edge) {
  box3d(w.x + w.w / 2, w.y + w.h / 2, 0, w.w, w.h, edge ? 48 : WALL_H, 0,
    edge ? [28, 38, 88] : [46, 62, 132], mirror ? null : '#6f8cff', edge ? 0 : 0.04);
}

function drawPickup3d(p, i, t) {
  const c = p.type === 'hp' ? '#69f0ae' : '#ffe066', z = 28 + Math.sin(t / 250 + i) * 6;
  const sp = proj(p.x, p.y, z), cc = toCam(p.x, p.y, z), gp = proj(p.x, p.y, 0);
  if (!sp) return;
  const r = Math.max(3, (15 / cc.d) * cam.F);
  if (gp && !mirror) { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(gp[0], gp[1], r, r * Math.sin(camPitch), 0, 0, 7); ctx.fill(); }
  ctx.save(); ctx.translate(sp[0], sp[1]); ctx.rotate(t / 600);
  ctx.strokeStyle = c; ctx.fillStyle = c + '55'; ctx.lineWidth = 2.5; ctx.shadowColor = c; ctx.shadowBlur = 14;
  ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

// char hover: coque + tourelle + canon, éclairés, avec halo de la couleur du joueur
function drawPlayer3d(id, st, t) {
  const cs = colorOf(id), col = rgb(cs), isMe = id === myId, a = st.a, x = st.x, y = st.y;
  const cc = toCam(x, y, 20); if (cc.d < NEAR) return;
  const sc = cam.F / cc.d, ca = Math.cos(a), sa = Math.sin(a);
  if (!mirror) {
    const gp = proj(x, y, 0);
    if (gp) { ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.beginPath(); ctx.ellipse(gp[0], gp[1], 27 * sc, 27 * sc * Math.sin(camPitch), 0, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 0.55; circle3d(x, y, 1, 24, cs, 2.5, 14); ctx.globalAlpha = 1;
  }
  const hull = mix(col, [70, 78, 105], 0.6), tur = mix(col, [215, 220, 235], 0.4), gun = [48, 52, 72];
  box3d(x, y, 6, 40, 30, 11, a, hull, mirror ? null : cs, 0.05);
  box3d(x - ca * 3, y - sa * 3, 17, 22, 19, 8, a, tur, mirror ? null : cs, 0.1);
  box3d(x + ca * 24, y + sa * 24, 18.5, 32, 6, 6, a, gun, null, 0);
  if (!mirror) {
    const th = proj(x - ca * 24, y - sa * 24, 12);
    if (th) { const rg = ctx.createRadialGradient(th[0], th[1], 0, th[0], th[1], 16 * sc); rg.addColorStop(0, cs); rg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = rg; ctx.globalAlpha = 0.7 + 0.3 * Math.sin(t / 60); ctx.fillRect(th[0] - 16 * sc, th[1] - 16 * sc, 32 * sc, 32 * sc); ctx.globalAlpha = 1; }
    if (st.fl & 4) { ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t / 80); circle3d(x, y, 14, 32, '#a0dcff', 3, 12); ctx.globalAlpha = 1; }
    if (st.fl & 2) circle3d(x, y, 14, 28, '#ffe066', 2, 12);
    const top = proj(x, y, 46);
    if (top && cc.d < 1800) {
      const w = Math.max(30, 50 * sc), yy = top[1] - 10;
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(top[0] - w / 2, yy, w, 5);
      ctx.fillStyle = st.hp > 50 ? '#69db7c' : st.hp > 25 ? '#ffd43b' : '#ff4d6d'; ctx.fillRect(top[0] - w / 2, yy, w * Math.max(0, st.hp) / 100, 5);
      ctx.font = '600 13px Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = isMe ? '#fff' : 'rgba(255,255,255,.85)';
      ctx.fillText(nameOf(id), top[0], yy - 5);
    }
  }
}

function drawPlayer(id, st, t) {
  const c = colorOf(id), R = world.r, isMe = id === myId;
  ctx.save(); ctx.translate(st.x, st.y);
  if (st.fl & 4) { ctx.strokeStyle = `rgba(160,220,255,${0.5 + Math.sin(t / 80) * 0.3})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, R + 7, 0, 7); ctx.stroke(); }
  if (st.fl & 2) { ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 2; ctx.shadowColor = '#ffd43b'; ctx.shadowBlur = 14; ctx.beginPath(); ctx.arc(0, 0, R + 4, 0, 7); ctx.stroke(); }
  ctx.rotate(st.a);
  ctx.shadowColor = c; ctx.shadowBlur = 16;
  ctx.fillStyle = c; ctx.fillRect(4, -4, R + 8, 8);
  ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(0, 0, R * 0.55, 0, 7); ctx.fill();
  if (isMe) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.stroke(); }
  ctx.restore();
  // barre de vie + nom
  const w = 38, x = st.x - w / 2, y = st.y + R + 8;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x, y, w, 5);
  ctx.fillStyle = st.hp > 50 ? '#69db7c' : st.hp > 25 ? '#ffd43b' : '#ff4d6d'; ctx.fillRect(x, y, w * Math.max(0, st.hp) / 100, 5);
  ctx.font = '600 13px Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = isMe ? '#fff' : 'rgba(255,255,255,.8)';
  ctx.fillText(nameOf(id), st.x, st.y - R - 9);
}

// ------------------------------------------------------------------ HUD DOM
let lastScore = 0;
function updateHud(t, mine) {
  if (!latest) return;
  const m = latest.pl.get(myId);
  if (m) {
    $('hp').style.width = Math.max(0, m.hp) + '%';
    $('hp').style.background = m.hp > 50 ? '' : m.hp > 25 ? 'linear-gradient(90deg,#ffb700,#ffe066)' : 'linear-gradient(90deg,#ff2d55,#ff6b81)';
    $('hptxt').textContent = Math.max(0, m.hp);
    const u = m.u || 0;
    $('ultfill').style.width = u + '%'; $('ultwrap').classList.toggle('ready', u >= 100);
    $('ulttxt').textContent = u >= 100 ? 'ULTI PRÊT · touche B' : `ULTI ${u}%`;
    $('rapid').classList.toggle('hidden', !(m.fl & 2));
    const dead = !(m.fl & 1) && phase === 0;
    $('death').classList.toggle('hidden', !dead);
    if (dead) $('deathTxt').textContent = (killedBy ? `Par ${killedBy} — ` : '') + `retour dans ${Math.ceil(m.rt / 1000)} s`;
  }
  $('over').classList.toggle('hidden', phase !== 1);
  if (phase === 1) {
    $('winTxt').textContent = `🏆 ${winner} gagne !`;
    $('overTxt').textContent = `Nouvelle manche dans ${Math.max(0, Math.ceil((overAt - t) / 1000))} s`;
  }
  if (t - lastScore > 200) {
    lastScore = t;
    const rows = [...latest.pl].sort((a, b) => b[1].k - a[1].k || a[1].d - b[1].d);
    const box = $('scores'); box.textContent = '';
    const hd = document.createElement('div'); hd.className = 'hd'; hd.textContent = 'SCORE'; box.append(hd);
    for (const [id, p] of rows.slice(0, 10)) {
      const r = document.createElement('div'); r.className = 'row' + (id === myId ? ' me' : '');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = colorOf(id);
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = nameOf(id);
      const k = document.createElement('span'); k.className = 'k'; k.textContent = p.k;
      const d = document.createElement('span'); d.className = 'd'; d.textContent = '☠' + p.d;
      r.append(dot, nm, k, d); box.append(r);
    }
  }
}
})();
