// Jet Arena - client : réseau, entrées, caméra, HUD, audio.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { QUALITY, SUN_DIR, buildWorld } from './world.js';
import { createJet, setThrottleVisual, createMissile } from './jet.js';
import { Particles, Tracers } from './fx.js';

const S = window.Shared;
const $ = id => document.getElementById(id);
const COLORS = [0xff4d6d, 0x4dabf7, 0xffd43b, 0x69db7c, 0xda77f2, 0xff922b, 0x38d9a9, 0xa9e34b, 0xf783ac, 0x74c0fc, 0xffa8a8, 0xb197fc];
const hex = c => '#' + c.toString(16).padStart(6, '0');
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

// ------------------------------------------------------------------ menu
const qKey = store.get('ja_q', isTouch ? 'low' : 'medium');
$('quality').value = QUALITY[qKey] ? qKey : 'medium';
$('qsel').value = $('quality').value;
$('name').value = store.get('ja_name', '');
$('bots').value = store.get('ja_bots', '3');
$('kl').textContent = S.KILL_LIMIT;
$('mode').value = store.get('ja_mode', 'simple');
$('diff').value = store.get('ja_diff', 'normal');
$('biome').value = store.get('ja_biome', 'islands');
$('size').value = store.get('ja_size', 'medium');
$('seed').value = store.get('ja_seed', String(1 + Math.floor(Math.random() * 999998)));
$('dice').onclick = () => { $('seed').value = 1 + Math.floor(Math.random() * 999998); };
$('qsel').onchange = () => { store.set('ja_q', $('qsel').value); location.reload(); };
$('play').onclick = start;
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') start(); });

// ------------------------------------------------------------------ état global
let Q, renderer, composer, scene, camera, world, smoke, fire, tracers, hudCtx;
let ws = null, myId = 0, cfg = null, running = false;
const roster = new Map();
const snaps = [];
let latest = null, latestAt = 0;
const jets = new Map(), msls = new Map();
const wrecks = [];
const me = { pos: new THREE.Vector3(), q: new THREE.Quaternion(), ready: false };
const camQ = new THREE.Quaternion(), camPos = new THREE.Vector3();
let phase = 0, winner = '', overAt = 0, killedBy = '';
let pingMs = 0, shake = 0, flash = 0;
let cockpit = false, invert = store.get('ja_inv', '0') === '1', assist = true, steer = !isTouch, muted = store.get('ja_mute', '0') === '1';
let thr = 0.6, mslCount = 0;
let mode = store.get('ja_mode', 'simple'), isHost = false, curPR = 1;

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const FWDV = new THREE.Vector3(0, 0, -1);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const nameOf = id => (roster.get(id) || { n: '?' }).n;
const colorOf = id => COLORS[(roster.get(id) || { c: 0 }).c % COLORS.length];

// ------------------------------------------------------------------ audio
let actx = null, master = null, engOsc = null, engOsc2 = null, engGain = null, windGain = null, noiseBuf = null;
function initAudio() {
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    master = actx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(actx.destination);
    noiseBuf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    engOsc = actx.createOscillator(); engOsc.type = 'sawtooth';
    engOsc2 = actx.createOscillator(); engOsc2.type = 'square';
    const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    engGain = actx.createGain(); engGain.gain.value = 0;
    engOsc.connect(lp); engOsc2.connect(lp); lp.connect(engGain); engGain.connect(master);
    engOsc.start(); engOsc2.start();
    const wind = actx.createBufferSource(); wind.buffer = noiseBuf; wind.loop = true;
    const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.5;
    windGain = actx.createGain(); windGain.gain.value = 0;
    wind.connect(bp); bp.connect(windGain); windGain.connect(master); wind.start();
  } catch { actx = null; }
}
function noise(dur, vol, f0, f1, type = 'lowpass') {
  if (!actx || muted || vol < 0.01) return;
  const t = actx.currentTime, s = actx.createBufferSource(); s.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = actx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 1.5, dur);
}
function beep(freq, dur, vol = 0.08) {
  if (!actx || muted) return;
  const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
  o.type = 'sine'; o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur);
}
const near = (x, y, z) => { const d = Math.hypot(x - me.pos.x, y - me.pos.y, z - me.pos.z); return clamp(1 - d / 3000, 0, 1) ** 2; };
function setMute(m) { muted = m; store.set('ja_mute', m ? '1' : '0'); $('btnMute').textContent = m ? '🔇' : '🔊'; if (master) master.gain.value = m ? 0 : 0.5; }

// ------------------------------------------------------------------ démarrage
async function start() {
  const name = $('name').value.trim() || 'Pilote';
  store.set('ja_name', name); store.set('ja_bots', $('bots').value); store.set('ja_q', $('quality').value);
  for (const k of ['mode', 'diff', 'biome', 'size', 'seed']) store.set('ja_' + k, $(k).value);
  mode = $('mode').value;
  Q = QUALITY[$('quality').value] || QUALITY.medium;
  $('qsel').value = $('quality').value;
  $('play').disabled = true; $('msg').textContent = 'Initialisation…';
  initAudio();
  await new Promise(r => setTimeout(r, 50));
  try { initGL(); } catch (e) { console.error(e); $('msg').textContent = 'WebGL indisponible : ' + e.message; $('play').disabled = false; return; }
  $('msg').textContent = 'Connexion…';
  ws = new WebSocket(`ws://${location.host}`);
  ws.onopen = () => ws.send(JSON.stringify({
    t: 'join', name, bots: Number($('bots').value), diff: $('diff').value,
    map: { seed: Number($('seed').value) || 1, biome: $('biome').value, size: $('size').value },
  }));
  ws.onmessage = e => onMsg(JSON.parse(e.data));
  ws.onerror = () => fail('Impossible de joindre le serveur.');
  ws.onclose = () => fail(cfg ? 'Connexion perdue. Recharge la page.' : 'Connexion fermée.');
}
function fail(t) {
  running = false; $('menu').classList.remove('hidden'); $('ui').classList.add('hidden');
  $('play').disabled = false; $('msg').textContent = t;
}
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function initGL() {
  const canvas = $('gl');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !Q.bloom, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.62;
  if (Q.shadow) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.8, 45000);
  smoke = new Particles(scene, Q.particles, false);
  fire = new Particles(scene, Math.floor(Q.particles / 2), true);
  tracers = new Tracers(scene);
  if (Q.bloom) {
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: Q.msaa });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.55, 0.92));
    composer.addPass(new OutputPass());
  }
  hudCtx = $('hud').getContext('2d');
  resize();
  addEventListener('resize', resize);
  camera.position.set(0, 1500, 0);
  curPR = Math.min(window.devicePixelRatio || 1, Q.pr);
}

// (re)génère le décor depuis la carte du serveur : même graine => même relief que sur le serveur
function setWorld(map) {
  S.setMap(map);
  if (world) world.dispose();
  world = buildWorld(scene, renderer, Q, S.MAP);
}

function resize() {
  if (!renderer) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setSize(innerWidth, innerHeight, false);
  if (composer) composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  if (composer) composer.setPixelRatio(renderer.getPixelRatio());
  const h = $('hud'); h.width = Math.floor(innerWidth * dpr); h.height = Math.floor(innerHeight * dpr);
  hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const BIOME_FR = { islands: 'îles', mountains: 'montagnes', desert: 'désert', snow: 'neige', archipelago: 'archipel' };
// ------------------------------------------------------------------ réseau
function onMsg(m) {
  if (m.t === 's') return onSnap(m);
  if (m.t === 'welcome') {
    myId = m.id; cfg = m.world; isHost = !!m.host;
    $('msg').textContent = 'Génération de la carte…';
    setWorld(cfg.map);
    $('btnMap').classList.toggle('hidden', !isHost);
    $('menu').classList.add('hidden'); $('ui').classList.remove('hidden');
    showHint();
    if (isTouch) $('touch').classList.remove('hidden');
    setMute(muted);
    if (!running) { running = true; lastT = performance.now(); requestAnimationFrame(frame); }
  } else if (m.t === 'map') {
    cfg.half = m.half; cfg.bound = m.bound; cfg.map = m.map;
    setWorld(m.map); me.ready = false;
    addFeed(['🗺 Nouvelle carte : ' + BIOME_FR[m.map.biome] + ' · graine ' + m.map.seed]);
  } else if (m.t === 'roster') {
    roster.clear(); for (const r of m.list) roster.set(r.id, r);
    for (const [id, j] of jets) if (!roster.has(id)) { scene.remove(j.mesh); jets.delete(id); }
  } else if (m.t === 'pong') {
    pingMs = Math.round(performance.now() - m.c); $('ping').textContent = pingMs + ' ms';
  } else if (m.t === 'full') {
    fail('Partie pleine (16 joueurs max).');
  }
}
setInterval(() => send({ t: 'ping', c: performance.now() }), 2000);

function parsePlayer(a) {
  return {
    id: a[0], x: a[1], y: a[2], z: a[3], q: new THREE.Quaternion(a[4], a[5], a[6], a[7]),
    v: a[8], th: a[9], hp: a[10], fl: a[11], k: a[12], d: a[13], rt: a[14], ms: a[15], lt: a[16], lp: a[17],
  };
}
function onSnap(m) {
  const now = performance.now(), pl = new Map();
  for (const a of m.p) pl.set(a[0], parsePlayer(a));
  snaps.push({ rt: now, pl }); if (snaps.length > 10) snaps.shift();
  latest = { pl, m: m.m }; latestAt = now;
  const was = phase;
  phase = m.ph; winner = m.w || ''; overAt = now + (m.ro || 0);
  if (phase === 1 && !was) { beep(523, 0.18, 0.1); setTimeout(() => beep(784, 0.35, 0.1), 180); }
  for (const e of m.ev) onEvent(e);
  const mine = pl.get(myId); if (mine) mslCount = mine.ms;
}

// ------------------------------------------------------------------ événements
const FIRE0 = [1, 0.75, 0.3, 0.9], FIRE1 = [0.9, 0.2, 0.05, 0];
function explode(x, y, z, size) {
  const n = size === 2 ? 46 : 22, R = size === 2 ? 70 : 40;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, b = (Math.random() - 0.3) * 3, sp = (0.3 + Math.random()) * R;
    fire.emit(x, y, z, Math.cos(a) * sp, b * sp * 0.6, Math.sin(a) * sp, 0.5 + Math.random() * 0.7, R * 0.6, R * 1.6, FIRE0, FIRE1);
  }
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, sp = Math.random() * R * 0.6;
    smoke.emit(x, y, z, Math.cos(a) * sp, Math.random() * R * 0.5, Math.sin(a) * sp, 2.5 + Math.random() * 3, R * 0.7, R * 3.2, [0.12, 0.12, 0.12, 0.7], [0.3, 0.3, 0.3, 0]);
  }
  fire.emit(x, y, z, 0, 0, 0, 0.18, R * 3.5, R * 5, [1, 0.95, 0.75, 0.9], [1, 0.6, 0.2, 0]);   // flash
  for (let i = 0; i < 28; i++) {                                                               // onde de choc
    const a = (i / 28) * 6.283;
    fire.emit(x, y, z, Math.cos(a) * R * 3.2, 0, Math.sin(a) * R * 3.2, 0.45, R * 0.35, R * 0.9, [1, 0.8, 0.5, 0.35], [1, 0.4, 0.1, 0]);
  }
  for (let i = 0; i < 34; i++) {                                                               // étincelles
    const a = Math.random() * 6.283, b = Math.random() * 6.283, sp = R * (2 + Math.random() * 4);
    fire.emit(x, y, z, Math.cos(a) * Math.cos(b) * sp, Math.sin(b) * sp, Math.sin(a) * Math.cos(b) * sp, 0.6 + Math.random(), 3, 1, [1, 0.8, 0.4, 1], [1, 0.3, 0.05, 0]);
  }
  const k = near(x, y, z);
  noise(size === 2 ? 1.4 : 0.8, 0.5 * k, 900, 60);
  shake = Math.max(shake, k * (size === 2 ? 14 : 7));
}
function addFeed(text, ids) {
  const d = document.createElement('div');
  for (const part of text) {
    if (typeof part === 'number') { const b = document.createElement('b'); b.textContent = nameOf(part); b.style.color = hex(colorOf(part)); d.append(b); }
    else d.append(document.createTextNode(part));
  }
  $('feed').prepend(d);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  setTimeout(() => d.remove(), 5500);
}
function onEvent(e) {
  switch (e[0]) {
    case 's': {
      tracers.add(e[2], e[3], e[4], e[5], e[6], e[7]);
      fire.emit(e[2], e[3], e[4], 0, 0, 0, 0.08, 6, 2, [1, 0.8, 0.4, 0.9], [1, 0.5, 0.1, 0]);
      const k = e[1] === myId ? 0.5 : near(e[2], e[3], e[4]) * 0.6;
      noise(0.06, 0.18 * k, 3800, 900, 'bandpass');
      break;
    }
    case 'h':
      for (let i = 0; i < 6; i++) fire.emit(e[1], e[2], e[3], (Math.random() - 0.5) * 120, (Math.random() - 0.5) * 120, (Math.random() - 0.5) * 120, 0.35, 4, 1, [1, 0.9, 0.5, 1], [1, 0.3, 0.1, 0]);
      smoke.emit(e[1], e[2], e[3], 0, 5, 0, 1.2, 4, 14, [0.15, 0.15, 0.15, 0.6], [0.3, 0.3, 0.3, 0]);
      if (e[4] === myId) { flash = 0.45; shake = Math.max(shake, 6); noise(0.12, 0.3, 700, 200); }
      else noise(0.05, 0.12 * near(e[1], e[2], e[3]), 2400, 800, 'bandpass');
      break;
    case 'x': explode(e[1], e[2], e[3], e[4]); break;
    case 'm': {
      const p = latest && latest.pl.get(e[1]);
      noise(0.7, 0.35 * (e[1] === myId ? 1 : p ? near(p.x, p.y, p.z) : 0.2), 2400, 300, 'bandpass');
      break;
    }
    case 'k': {
      const [, k, v, cause, x, y, z] = e;
      if (cause === 'gun' || cause === 'missile') addFeed(k ? [k, cause === 'missile' ? ' 🚀 ' : ' 🔫 ', v] : [v, ' est abattu']);
      else if (cause === 'ram') addFeed(k ? [k, ' 💥 collision avec ', v] : [v, ' : collision']);
      else if (cause === 'zone') addFeed([v, ' a quitté la zone']);
      else addFeed(k ? [k, ' 🔥 ', v, ' (écrasé)'] : [v, ' s\'est écrasé']);
      if (v === myId) { killedBy = k ? nameOf(k) : ''; shake = 18; }
      const pv = latest && latest.pl.get(v);
      if (pv && cause !== 'crash' && cause !== 'ram') {
        _v.set(0, 0, -1).applyQuaternion(pv.q).multiplyScalar(pv.v * 0.6);
        wrecks.push({ x, y, z, vx: _v.x, vy: _v.y, vz: _v.z, t: 0, v });
      }
      break;
    }
  }
}

// ------------------------------------------------------------------ entrées
const keys = new Set();
const mouse = { x: innerWidth / 2, y: innerHeight / 2, active: false, left: false };
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
const touchBtn = { fire: false, up: false, down: false };
let mslCounter = 0, lastSent = 0, lastKey = '';
const input = { p: 0, r: 0, y: 0, f: 0 };

addEventListener('keydown', e => {
  if (!running || e.target.tagName === 'INPUT') return;
  if (e.repeat) { if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); return; }
  keys.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyC') toggleCam();
  if (e.code === 'KeyI') { invert = !invert; store.set('ja_inv', invert ? '1' : '0'); }
  if (e.code === 'KeyT') { steer = !steer; mouse.active = false; }
  if (e.code === 'KeyK') assist = !assist;
  if (e.code === 'KeyV') { mode = mode === 'simple' ? 'expert' : 'simple'; store.set('ja_mode', mode); showHint(); }
  if (e.code === 'KeyH') { if ($('hint').classList.contains('hidden')) showHint(); else $('hint').classList.add('hidden'); }
  if (e.code === 'KeyN') setMute(!muted);
  if (e.code === 'KeyX' || e.code === 'Enter') mslCounter++;
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouse.left = false; });
addEventListener('contextmenu', e => { if (running) e.preventDefault(); });
const onUi = e => e.target.closest && e.target.closest('#tools, #touch, #menu');
addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; }
  else if (stick.id === e.pointerId) { stick.x = e.clientX; stick.y = e.clientY; }
});
addEventListener('pointerdown', e => {
  if (!running || onUi(e)) return;
  if (e.pointerType === 'mouse') {
    if (e.button === 0) mouse.left = true; else if (e.button === 2) mslCounter++;
  } else if (stick.id === null && e.clientX < innerWidth * 0.6) {
    stick.id = e.pointerId; stick.ox = stick.x = e.clientX; stick.oy = stick.y = e.clientY;
  }
});
const pend = e => {
  if (e.pointerType === 'mouse') { if (e.button === 0) mouse.left = false; }
  else if (stick.id === e.pointerId) stick.id = null;
};
addEventListener('pointerup', pend); addEventListener('pointercancel', pend);
addEventListener('wheel', e => { if (running) thr = clamp(thr - Math.sign(e.deltaY) * 0.06, 0, 1); }, { passive: true });

function hold(el, k) {
  el.addEventListener('pointerdown', e => { touchBtn[k] = true; e.preventDefault(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => { touchBtn[k] = false; });
}
hold($('tFire'), 'fire'); hold($('thrUp'), 'up'); hold($('thrDown'), 'down');
$('tMsl').addEventListener('pointerdown', e => { mslCounter++; e.preventDefault(); });
$('btnCam').onclick = toggleCam;
$('btnMap').onclick = () => {
  if (cfg && cfg.map) { $('mBiome').value = cfg.map.biome; $('mSize').value = cfg.map.size; $('mSeed').value = cfg.map.seed; }
  $('mDiff').value = $('diff').value;
  $('mapDlg').classList.toggle('hidden');
};
$('mClose').onclick = () => $('mapDlg').classList.add('hidden');
$('mDice').onclick = () => { $('mSeed').value = 1 + Math.floor(Math.random() * 999998); };
$('mGo').onclick = () => {
  send({ t: 'newmap', diff: $('mDiff').value, map: { seed: Number($('mSeed').value) || 1, biome: $('mBiome').value, size: $('mSize').value } });
  $('mapDlg').classList.add('hidden');
};
$('btnMute').onclick = () => setMute(!muted);
$('botAdd').onclick = () => send({ t: 'bot', d: 1 });
$('botDel').onclick = () => send({ t: 'bot', d: -1 });
function toggleCam() { cockpit = !cockpit; }

const BANK_MAX = 1.05;
// pilotage simple : le curseur (ox, oy dans [-1,1]) donne la direction voulue ; l'avion s'incline et tire tout seul
function autopilot(ox, oy) {
  const right = _v.set(1, 0, 0).applyQuaternion(me.q);
  const bank = -Math.asin(clamp(right.y, -1, 1));            // > 0 : incliné à droite
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(me.q);
  const inv = invert ? -1 : 1;
  let p = -oy * inv;
  if (Math.abs(ox) > 0.05) p += Math.abs(Math.sin(bank)) * 0.6;       // tirer dans les virages
  if (Math.abs(oy) < 0.06) p += clamp(-f.y * 1.6, -0.35, 0.35);       // maintien d'assiette
  input.r = clamp((ox * BANK_MAX - bank) * 3, -1, 1);
  input.p = clamp(p, -1, 1); input.y = 0;
}

function readInput(dt) {
  let f = mouse.left || keys.has('Space') || touchBtn.fire;
  const gp = (navigator.getGamepads && navigator.getGamepads()[0]) || null;
  const dz = v => (Math.abs(v) < 0.12 ? 0 : v);
  let gx = 0, gy = 0, gz = 0;
  if (gp) {
    gx = dz(gp.axes[0] || 0); gy = dz(gp.axes[1] || 0); gz = dz(gp.axes[2] || 0);
    if (gp.buttons[7] && gp.buttons[7].pressed) f = true;
    if (gp.buttons[5] && gp.buttons[5].pressed) thr = clamp(thr + dt * 0.6, 0, 1);
    if (gp.buttons[4] && gp.buttons[4].pressed) thr = clamp(thr - dt * 0.6, 0, 1);
    const b = !!(gp.buttons[0] && gp.buttons[0].pressed) || !!(gp.buttons[6] && gp.buttons[6].pressed && gp.buttons[6].value > 0.6);
    if (b && !readInput.gpm) mslCounter++; readInput.gpm = b;
    const c = !!(gp.buttons[3] && gp.buttons[3].pressed); if (c && !readInput.gpc) toggleCam(); readInput.gpc = c;
  }
  const sh = v => (Math.abs(v) < 0.07 ? 0 : (v - Math.sign(v) * 0.07) / 0.93);
  const ms = Math.min(innerWidth, innerHeight) * 0.3;

  if (mode === 'simple') {
    let ox = 0, oy = 0;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ox += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ox -= 1;
    if (keys.has('ArrowUp')) oy -= 1;
    if (keys.has('ArrowDown')) oy += 1;
    if (steer && mouse.active) { ox += sh((mouse.x - innerWidth / 2) / ms); oy += sh((mouse.y - innerHeight / 2) / ms); }
    if (stick.id !== null) { ox += clamp((stick.x - stick.ox) / 60, -1, 1); oy += clamp((stick.y - stick.oy) / 60, -1, 1); }
    ox += gx; oy += gy;
    if (me.ready) autopilot(clamp(ox, -1, 1), clamp(oy, -1, 1));
    if (keys.has('KeyW')) thr = clamp(thr + dt * 0.6, 0, 1);
    if (keys.has('KeyS')) thr = clamp(thr - dt * 0.6, 0, 1);
  } else {
    let p = 0, r = 0, y = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) p += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) p -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
    if (keys.has('KeyE')) y += 1;
    if (keys.has('KeyQ')) y -= 1;
    if (steer && mouse.active) { r += clamp(sh((mouse.x - innerWidth / 2) / ms), -1, 1); p -= clamp(sh((mouse.y - innerHeight / 2) / ms), -1, 1); }
    if (stick.id !== null) { r += clamp((stick.x - stick.ox) / 60, -1, 1); p -= clamp((stick.y - stick.oy) / 60, -1, 1); }
    r += gx; p -= gy; y += gz;
    const inv = invert ? -1 : 1;
    input.p = clamp(p * inv, -1, 1); input.r = clamp(r, -1, 1); input.y = clamp(y, -1, 1);
  }
  if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyR') || touchBtn.up) thr = clamp(thr + dt * 0.55, 0, 1);
  if (keys.has('ControlLeft') || keys.has('KeyF') || touchBtn.down) thr = clamp(thr - dt * 0.55, 0, 1);
  input.f = f && phase === 0 ? 1 : 0;
}

let hintTimer = 0;
function showHint() {
  const simple = mode === 'simple';
  $('hint').innerHTML = simple
    ? "<b>PILOTAGE SIMPLE</b> — l'avion suit ta souris : <i>souris à droite = virage à droite, en haut = monter</i> (garde-la près du centre pour voler droit)<br>" +
      "<b>Tir</b> maintenir clic gauche · <b>Missile</b> clic droit (verrouillage auto sur la cible dans ton viseur) · <b>Vitesse</b> W / S ou molette<br>" +
      "<span>C caméra · V mode expert · H aide · pas de décrochage, le sol est évité automatiquement</span>"
    : "<b>PILOTAGE EXPERT</b> — W/S tangage, A/D roulis, Q/E lacet · souris = manche · Maj/Ctrl ou R/F moteur<br>" +
      "<b>Tir</b> clic gauche / Espace · <b>Missile</b> clic droit / X · <span>C caméra · I inverser · V mode simple · H aide</span>";
  $('hint').classList.remove('hidden');
  clearTimeout(hintTimer); hintTimer = setTimeout(() => $('hint').classList.add('hidden'), 16000);
}

setInterval(() => {
  if (!running) return;
  const now = performance.now();
  const k = `${input.p.toFixed(2)},${input.r.toFixed(2)},${input.y},${input.f},${thr.toFixed(2)},${mslCounter},${mode}`;
  if (k !== lastKey || now - lastSent > 100) {
    send({ t: 'in', p: +input.p.toFixed(3), r: +input.r.toFixed(3), y: +input.y.toFixed(3), th: +thr.toFixed(3), f: input.f, m: mslCounter, as: assist ? 1 : 0, sm: mode === 'simple' ? 1 : 0 });
    lastSent = now; lastKey = k;
  }
}, 33);

// ------------------------------------------------------------------ interpolation
function interpState(id, rt) {
  for (let i = snaps.length - 1; i >= 0; i--) {
    const a = snaps[i].pl.get(id);
    if (!a) continue;
    if (snaps[i].rt <= rt || i === 0) return a;
    const b = i > 0 ? snaps[i - 1].pl.get(id) : null;
    if (b && snaps[i - 1].rt <= rt) {
      if (!(b.fl & 1) || !(a.fl & 1)) return a;
      const t = (rt - snaps[i - 1].rt) / (snaps[i].rt - snaps[i - 1].rt || 1);
      return { ...a, x: b.x + (a.x - b.x) * t, y: b.y + (a.y - b.y) * t, z: b.z + (a.z - b.z) * t, q: new THREE.Quaternion().slerpQuaternions(b.q, a.q, t) };
    }
  }
  return null;
}

// prédiction locale de mon avion : extrapole le dernier snapshot avec mes commandes
function predictMe(s, dt) {
  const age = Math.min(0.15, (performance.now() - latestAt) / 1000);
  _q.copy(s.q);
  const ctl = clamp(s.v / 95, 0.4, 1), stall = mode === 'simple' ? 0 : clamp((80 - s.v) / 80, 0, 1);
  _q.multiply(_q2.setFromAxisAngle(AX, (input.p * 1.15 * ctl - stall * 0.9) * age));
  _q.multiply(_q2.setFromAxisAngle(AZ, -input.r * 2.9 * ctl * age));
  _q.multiply(_q2.setFromAxisAngle(AY, -input.y * 0.5 * ctl * age));
  _v.copy(FWDV).applyQuaternion(_q).multiplyScalar(s.v * age).add({ x: s.x, y: s.y, z: s.z });
  if (!me.ready) { me.pos.copy(_v); me.q.copy(_q); me.ready = true; }
  else {
    const k = 1 - Math.exp(-dt * 22);
    if (me.pos.distanceTo(_v) > 150) { me.pos.copy(_v); me.q.copy(_q); }
    else { me.pos.lerp(_v, k); me.q.slerp(_q, k); }
  }
}

// ------------------------------------------------------------------ boucle de rendu
let lastT = 0, fpsN = 0, fpsT = 0, hudT = 0, engT = 0;
const NOADAPT = /noadapt/.test(location.search);
const jetMat = {};
function getJet(id) {
  let j = jets.get(id);
  if (!j) {
    const mesh = createJet(colorOf(id)); scene.add(mesh);
    j = { mesh, trailT: 0, hp: 100 }; jets.set(id, j);
  }
  return j;
}

function frame(t) {
  if (!running) return;
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  fpsN++;
  if (t - fpsT > 1000) {
    $('fps').textContent = fpsN + ' fps';
    if (!NOADAPT && t > 6000 && !document.hidden) {   // résolution dynamique
      const maxPR = Math.min(window.devicePixelRatio || 1, Q.pr);
      let pr = curPR;
      if (fpsN < 32 && pr > 0.6) pr = Math.max(0.6, pr - 0.2); else if (fpsN > 56 && pr < maxPR) pr = Math.min(maxPR, pr + 0.1);
      if (pr !== curPR) { curPR = pr; renderer.setPixelRatio(pr); resize(); }
    }
    fpsN = 0; fpsT = t;
  }
  readInput(dt);
  const rt = t - 110;
  const mine = latest && latest.pl.get(myId);
  if (mine) predictMe(mine, dt);

  // avions
  for (const [id] of roster) {
    const st = id === myId ? (mine ? { ...mine, x: me.pos.x, y: me.pos.y, z: me.pos.z, q: me.q } : null) : interpState(id, rt);
    const j = jets.get(id) || (st ? getJet(id) : null);
    if (!j) continue;
    if (!st || !(st.fl & 1)) { j.mesh.visible = false; continue; }
    j.mesh.visible = !(id === myId && cockpit);
    j.mesh.position.set(st.x, st.y, st.z); j.mesh.quaternion.copy(st.q);
    setThrottleVisual(j.mesh, st.th, t / 1000);
    j.hp = st.hp;
    // traînées
    j.trailT += dt;
    if (j.trailT > 0.04) {
      j.trailT = 0;
      _v.set(0, 0, 10.5).applyQuaternion(st.q).add(j.mesh.position);
      smoke.emit(_v.x, _v.y, _v.z, 0, 0, 0, 1.7, 2, 11, [1, 1, 1, 0.16 + st.th * 0.1], [1, 1, 1, 0]);
      if (st.th > 0.4) fire.emit(_v.x, _v.y, _v.z, 0, 0, 0, 0.09, 6 + st.th * 4, 2, [1, 0.6, 0.25, 0.6], [1, 0.3, 0.1, 0]);
      if (st.hp < 50) smoke.emit(st.x, st.y, st.z, 0, 0, 0, 3, 3, 24, [0.06, 0.06, 0.06, 0.65], [0.2, 0.2, 0.2, 0]);
      if (st.hp < 25) fire.emit(st.x, st.y, st.z, 0, 0, 0, 0.35, 6, 1, [1, 0.6, 0.2, 0.9], [1, 0.2, 0.05, 0]);
      // traînées de condensation en bout d'ailes pendant les virages serrés
      if (j.prevQ) {
        const ang = 2 * Math.acos(Math.min(1, Math.abs(j.prevQ.dot(st.q))));
        if (ang / 0.04 > 0.6 && st.v > 140) {
          for (const sx of [-8.4, 8.4]) {
            _v.set(sx, -0.1, 5.2).applyQuaternion(st.q).add(j.mesh.position);
            smoke.emit(_v.x, _v.y, _v.z, 0, 0, 0, 1.4, 1.2, 5, [1, 1, 1, 0.3], [1, 1, 1, 0]);
          }
        }
      } else j.prevQ = new THREE.Quaternion();
      j.prevQ.copy(st.q);
    }
  }

  // missiles
  const seen = new Set();
  if (latest) {
    const age = Math.min(0.1, (t - latestAt) / 1000);
    for (const m of latest.m) {
      seen.add(m[0]);
      let o = msls.get(m[0]);
      if (!o) { o = { mesh: createMissile(), tt: 0 }; scene.add(o.mesh); msls.set(m[0], o); }
      const x = m[1] + m[4] * 420 * age, y = m[2] + m[5] * 420 * age, z = m[3] + m[6] * 420 * age;
      o.mesh.position.set(x, y, z);
      _v.set(m[4], m[5], m[6]); o.mesh.quaternion.setFromUnitVectors(FWDV, _v.normalize());
      o.tt += dt;
      if (o.tt > 0.02) {
        o.tt = 0;
        smoke.emit(x - m[4] * 3, y - m[5] * 3, z - m[6] * 3, 0, 0, 0, 2.6, 1.8, 9, [1, 1, 1, 0.5], [0.9, 0.9, 0.9, 0]);
        fire.emit(x - m[4] * 2.4, y - m[5] * 2.4, z - m[6] * 2.4, 0, 0, 0, 0.1, 5, 2, [1, 0.85, 0.5, 0.9], [1, 0.4, 0.1, 0]);
      }
    }
  }
  for (const [id, o] of msls) if (!seen.has(id)) { scene.remove(o.mesh); msls.delete(id); }

  // épaves en feu
  for (let i = wrecks.length - 1; i >= 0; i--) {
    const w = wrecks[i]; w.t += dt; w.vy -= 25 * dt;
    w.x += w.vx * dt; w.y += w.vy * dt; w.z += w.vz * dt;
    smoke.emit(w.x, w.y, w.z, 0, 0, 0, 3, 5, 30, [0.05, 0.05, 0.05, 0.75], [0.2, 0.2, 0.2, 0]);
    fire.emit(w.x, w.y, w.z, 0, 0, 0, 0.3, 14, 4, [1, 0.6, 0.2, 0.9], [1, 0.2, 0.05, 0]);
    if (w.y < S.groundHeight(w.x, w.z) + 2) { explode(w.x, Math.max(1, w.y), w.z, 1); wrecks.splice(i, 1); }
    else if (w.t > 9) wrecks.splice(i, 1);
  }

  updateCamera(dt, t);
  smoke.setScale(renderer.domElement.height, camera.fov); fire.setScale(renderer.domElement.height, camera.fov);
  smoke.update(dt); fire.update(dt); tracers.update(dt);
  world.update(t / 1000, me.ready ? me.pos : camera.position, camera.position);
  if (composer) composer.render(); else renderer.render(scene, camera);

  drawHud(t, mine);
  updateAudio(mine, t);
  if (t - hudT > 120) { hudT = t; updateDom(mine, t); }
}

function updateCamera(dt, t) {
  if (!me.ready) return;
  const mine = latest && latest.pl.get(myId);
  const sp = mine ? mine.v : 150, spN = clamp((sp - 70) / 215, 0, 1);
  if (cockpit) {
    camera.position.copy(_v.set(0, 1.5, -3.8).applyQuaternion(me.q).add(me.pos));
    camera.quaternion.copy(me.q);
    camera.fov += (78 + spN * 8 - camera.fov) * Math.min(1, dt * 4);
  } else {
    if (!updateCamera.init) { camQ.copy(me.q); updateCamera.init = true; }
    camQ.slerp(me.q, 1 - Math.exp(-dt * 7));
    camPos.set(0, 5.5, 25 + spN * 8).applyQuaternion(camQ).add(me.pos);
    if (camera.position.distanceTo(camPos) > 90) camera.position.copy(camPos); // premier cadre / téléportation
    else camera.position.lerp(camPos, 1 - Math.exp(-dt * 18));
    camera.quaternion.copy(camQ).multiply(_q.setFromAxisAngle(AX, -0.06));
    camera.fov += (66 + spN * 14 - camera.fov) * Math.min(1, dt * 3);
  }
  shake = Math.max(0, shake - dt * 22);
  if (shake > 0) camera.position.add(_v.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
  const g = S.groundHeight(camera.position.x, camera.position.z) + 4;
  if (camera.position.y < g) camera.position.y = g;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// ------------------------------------------------------------------ HUD canvas
const GREEN = '#7dff9b', SHADOW = 'rgba(0,20,10,.95)';
function project(x, y, z) {
  _v.set(x, y, z).project(camera);
  return { x: (_v.x * 0.5 + 0.5) * innerWidth, y: (-_v.y * 0.5 + 0.5) * innerHeight, behind: _v.z > 1 || _v.z < -1 };
}
const fwdOf = q => new THREE.Vector3(0, 0, -1).applyQuaternion(q);

function drawHud(t, mine) {
  const c = hudCtx, W = innerWidth, H = innerHeight;
  c.clearRect(0, 0, W, H);
  if (!mine || !me.ready) return;
  const alive = !!(mine.fl & 1), narrow = isTouch || W < 700;
  c.lineWidth = 1.6; c.strokeStyle = GREEN; c.fillStyle = GREEN; c.shadowColor = SHADOW; c.shadowBlur = 4;
  c.font = '600 13px Segoe UI, sans-serif'; c.textAlign = 'center';

  if (cockpit) {
    // cadre de verrière
    c.shadowBlur = 0;
    const g = c.createLinearGradient(0, H * 0.78, 0, H); g.addColorStop(0, 'rgba(8,10,14,0)'); g.addColorStop(1, 'rgba(8,10,14,.92)');
    c.fillStyle = g; c.fillRect(0, H * 0.78, W, H * 0.22);
    c.strokeStyle = 'rgba(10,12,16,.9)'; c.lineWidth = 14;
    c.beginPath(); c.moveTo(0, H * 0.2); c.quadraticCurveTo(W / 2, -H * 0.12, W, H * 0.2); c.stroke();
    c.beginPath(); c.moveTo(W * 0.08, H); c.lineTo(W * 0.3, H * 0.05); c.moveTo(W * 0.92, H); c.lineTo(W * 0.7, H * 0.05); c.stroke();
    c.lineWidth = 1.6; c.strokeStyle = GREEN; c.fillStyle = GREEN; c.shadowBlur = 5;
  }

  const fwd = fwdOf(me.q), right = new THREE.Vector3(1, 0, 0).applyQuaternion(me.q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(me.q);
  const pitch = Math.asin(clamp(fwd.y, -1, 1)), roll = Math.atan2(right.y, up.y);
  const heading = (Math.atan2(fwd.x, -fwd.z) * 180 / Math.PI + 360) % 360;

  if (alive) {
    // collimateur de tir
    const ap = project(me.pos.x + fwd.x * 900, me.pos.y + fwd.y * 900, me.pos.z + fwd.z * 900);
    if (!ap.behind) {
      c.beginPath(); c.arc(ap.x, ap.y, 14, 0, 7); c.stroke();
      c.beginPath(); c.moveTo(ap.x - 24, ap.y); c.lineTo(ap.x - 14, ap.y); c.moveTo(ap.x + 14, ap.y); c.lineTo(ap.x + 24, ap.y);
      c.moveTo(ap.x, ap.y - 24); c.lineTo(ap.x, ap.y - 14); c.stroke();
      c.fillRect(ap.x - 1.5, ap.y - 1.5, 3, 3);
    }
    // curseur souris (manche virtuel)
    if (steer && mouse.active && !isTouch) {
      c.globalAlpha = 0.55; c.beginPath(); c.moveTo(W / 2, H / 2); c.lineTo(mouse.x, mouse.y); c.stroke();
      c.beginPath(); c.arc(mouse.x, mouse.y, 6, 0, 7); c.stroke(); c.globalAlpha = 1;
    }
    // échelle de tangage (cockpit) ou horizon artificiel (poursuite)
    if (cockpit) {
      c.save(); c.translate(W / 2, H / 2); c.rotate(roll);
      const ppd = H / camera.fov;
      for (let a = -60; a <= 60; a += 10) {
        const y = (pitch * 180 / Math.PI - a) * ppd;
        if (Math.abs(y) > H * 0.45) continue;
        const w = a === 0 ? 150 : 56;
        c.beginPath(); c.moveTo(-w, y); c.lineTo(-24, y); c.moveTo(24, y); c.lineTo(w, y); c.stroke();
        if (a !== 0) { c.fillText(Math.abs(a), -w - 14, y + 4); c.fillText(Math.abs(a), w + 14, y + 4); }
      }
      c.restore();
    } else if (!narrow) {
      const cx = W / 2, cy = H - 120, r = 36;
      c.save(); c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke(); c.clip();
      c.translate(cx, cy); c.rotate(roll);
      const py = pitch * 180 / Math.PI * 0.8;
      c.fillStyle = 'rgba(70,150,255,.28)'; c.fillRect(-r, -r + py, 2 * r, r);
      c.fillStyle = 'rgba(120,80,40,.4)'; c.fillRect(-r, py, 2 * r, r * 2);
      c.beginPath(); c.moveTo(-r, py); c.lineTo(r, py); c.stroke();
      c.restore();
      c.beginPath(); c.moveTo(cx - 14, cy); c.lineTo(cx + 14, cy); c.stroke();
      c.fillStyle = GREEN;
    }
  }

  // bandeau de cap
  c.save(); c.beginPath(); c.rect(W / 2 - 160, 10, 320, 34); c.clip();
  for (let d = -60; d <= 60; d++) {
    const hh = Math.round(heading) + d, x = W / 2 + (hh - heading) * 5;
    const v = ((hh % 360) + 360) % 360;
    if (v % 10 === 0) {
      c.beginPath(); c.moveTo(x, 12); c.lineTo(x, v % 30 === 0 ? 26 : 20); c.stroke();
      if (v % 30 === 0) c.fillText(v === 0 ? 'N' : v === 90 ? 'E' : v === 180 ? 'S' : v === 270 ? 'O' : v, x, 40);
    }
  }
  c.restore();
  c.beginPath(); c.moveTo(W / 2, 46); c.lineTo(W / 2 - 5, 54); c.lineTo(W / 2 + 5, 54); c.closePath(); c.fill();

  // indicateur de mode
  c.font = '600 11px Segoe UI, sans-serif'; c.textAlign = 'center';
  c.fillText(mode === 'simple' ? 'PILOTAGE SIMPLE (V : expert)' : 'PILOTAGE EXPERT (V : simple)', W / 2, 68);
  drawSpeedLines(c, W, H, mine.v, mine.th);
  drawFlare(c, W, H);

  // vitesse / altitude / moteur
  const ground = S.groundHeight(me.pos.x, me.pos.z);
  c.textAlign = 'left'; c.font = '700 17px Segoe UI, sans-serif';
  const lx = isTouch ? 76 : 26;
  c.fillText(`${Math.round(mine.v * 3.6)} km/h`, lx, H / 2 - 6);
  c.font = '600 11px Segoe UI, sans-serif'; c.fillText('VITESSE', lx, H / 2 - 24);
  c.textAlign = 'right'; c.font = '700 17px Segoe UI, sans-serif';
  c.fillText(`${Math.round(me.pos.y)} m`, W - 26, H / 2 - 6);
  c.font = '600 11px Segoe UI, sans-serif'; c.fillText('ALTITUDE', W - 26, H / 2 - 24);
  c.fillText(`sol ${Math.max(0, Math.round(me.pos.y - ground))} m`, W - 26, H / 2 + 12);
  c.textAlign = 'left'; c.fillText(`MOTEUR ${Math.round(thr * 100)}%`, lx, H / 2 + 12);
  $('thrFill').style.height = Math.round(thr * 100) + '%';

  // PV + missiles (bas centre)
  const bw = narrow ? 170 : 250, bx = W / 2 - bw / 2, by = narrow ? H - 165 : H - 58;
  c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(bx, by, bw, 12);
  const hp = mine.hp;
  c.fillStyle = hp > 50 ? GREEN : hp > 25 ? '#ffd43b' : '#ff4d6d'; c.fillRect(bx, by, bw * hp / 100, 12);
  c.strokeRect(bx, by, bw, 12); c.fillStyle = GREEN;
  c.textAlign = 'center'; c.font = '700 12px Segoe UI, sans-serif';
  c.fillText(`PV ${hp}`, W / 2, by - 6);
  for (let i = 0; i < cfg.mslMax; i++) {
    const x = W / 2 - (cfg.mslMax - 1) * 12 + i * 24;
    c.globalAlpha = i < mine.ms ? 1 : 0.2; c.fillRect(x - 3, by + 18, 6, 15); c.beginPath(); c.moveTo(x - 3, by + 18); c.lineTo(x, by + 12); c.lineTo(x + 3, by + 18); c.fill();
  }
  c.globalAlpha = 1;

  // cibles
  c.font = '600 12px Segoe UI, sans-serif';
  let nearest = null, nd = 1e12;
  for (const [id, st] of latest.pl) {
    if (id === myId || !(st.fl & 1)) continue;
    const d = Math.hypot(st.x - me.pos.x, st.y - me.pos.y, st.z - me.pos.z);
    if (d < nd) { nd = d; nearest = st; }
    const sp = project(st.x, st.y, st.z);
    const locked = mine.lt === id, lk = locked ? mine.lp : 0;
    const col = locked && lk >= 1 ? '#ff3b4e' : locked ? '#ffd43b' : '#ff8f8f';
    if (sp.behind || sp.x < 20 || sp.x > W - 20 || sp.y < 60 || sp.y > H - 20) continue;
    const s = clamp(2600 / d * 14, 9, 30);
    c.strokeStyle = col; c.fillStyle = col; c.shadowColor = SHADOW;
    c.beginPath();
    const k = s * 0.5;
    c.moveTo(sp.x - s, sp.y - s + k); c.lineTo(sp.x - s, sp.y - s); c.lineTo(sp.x - s + k, sp.y - s);
    c.moveTo(sp.x + s - k, sp.y - s); c.lineTo(sp.x + s, sp.y - s); c.lineTo(sp.x + s, sp.y - s + k);
    c.moveTo(sp.x + s, sp.y + s - k); c.lineTo(sp.x + s, sp.y + s); c.lineTo(sp.x + s - k, sp.y + s);
    c.moveTo(sp.x - s + k, sp.y + s); c.lineTo(sp.x - s, sp.y + s); c.lineTo(sp.x - s, sp.y + s - k);
    c.stroke();
    if (locked) { c.beginPath(); c.arc(sp.x, sp.y, s + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * lk); c.stroke(); }
    c.textAlign = 'center'; c.fillText(`${nameOf(id)}  ${(d / 1000).toFixed(1)} km`, sp.x, sp.y + s + 14);
    c.strokeStyle = GREEN; c.fillStyle = GREEN; c.shadowColor = SHADOW;
  }
  // flèche vers l'ennemi le plus proche s'il est hors de l'écran
  if (nearest && alive) {
    const sp = project(nearest.x, nearest.y, nearest.z);
    if (sp.behind || sp.x < 0 || sp.x > W || sp.y < 0 || sp.y > H) {
      let dx = sp.x - W / 2, dy = sp.y - H / 2; if (sp.behind) { dx = -dx; dy = -dy; }
      const a = Math.atan2(dy, dx), rr = Math.min(W, H) * 0.36;
      c.save(); c.translate(W / 2 + Math.cos(a) * rr, H / 2 + Math.sin(a) * rr); c.rotate(a);
      c.strokeStyle = '#ff8f8f'; c.fillStyle = '#ff8f8f';
      c.beginPath(); c.moveTo(12, 0); c.lineTo(-8, -9); c.lineTo(-3, 0); c.lineTo(-8, 9); c.closePath(); c.fill(); c.restore();
    }
  }

  // radar
  const R = narrow ? 52 : 62, rx = 24 + R, ry = narrow ? 200 + R : H - 24 - R;
  c.strokeStyle = GREEN; c.fillStyle = 'rgba(0,25,10,.35)'; c.shadowColor = SHADOW;
  c.beginPath(); c.arc(rx, ry, R, 0, 7); c.fill(); c.stroke();
  c.globalAlpha = 0.35; c.beginPath(); c.arc(rx, ry, R / 2, 0, 7); c.moveTo(rx, ry - R); c.lineTo(rx, ry + R); c.moveTo(rx - R, ry); c.lineTo(rx + R, ry); c.stroke(); c.globalAlpha = 1;
  const hrad = heading * Math.PI / 180, RANGE = 5000;
  const dot = (x, z, col, s) => {
    const dx = x - me.pos.x, dz = z - me.pos.z;
    // repère "cap en haut"
    const sn = Math.sin(hrad), cs = Math.cos(hrad);
    let px = dx * cs - dz * sn, py = -(dx * sn + dz * cs);
    const l = Math.hypot(px, py) / RANGE; if (l > 1) { px /= l; py /= l; }
    c.fillStyle = col; c.beginPath(); c.arc(rx + px / RANGE * R, ry + py / RANGE * R, s, 0, 7); c.fill();
  };
  for (const [id, st] of latest.pl) if (id !== myId && (st.fl & 1)) dot(st.x, st.z, st.y > me.pos.y + 150 ? '#ffb3b3' : '#ff4d6d', 3.2);
  for (const m of latest.m) if (m[8] === myId) dot(m[1], m[3], '#ffa94d', 2.4);
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(rx, ry - 6); c.lineTo(rx - 4, ry + 4); c.lineTo(rx + 4, ry + 4); c.closePath(); c.fill();
  c.fillStyle = GREEN; c.shadowBlur = 0;
}

// ------------------------------------------------------------------ DOM (alertes, scores)
let lastBeep = 0, lastScore = 0;
function updateDom(mine, t) {
  if (!mine || !latest) return;
  const alive = !!(mine.fl & 1);
  $('death').classList.toggle('hidden', alive || phase === 1);
  if (!alive) $('deathTxt').textContent = (killedBy ? `Par ${killedBy} — ` : '') + `retour en vol dans ${Math.ceil(mine.rt / 1000)} s`;
  $('over').classList.toggle('hidden', phase !== 1);
  if (phase === 1) {
    $('winTxt').textContent = `🏆 ${winner} gagne !`;
    $('overTxt').textContent = `Nouvelle manche dans ${Math.max(0, Math.ceil((overAt - t) / 1000))} s`;
  }
  $('dmg').style.opacity = flash > 0 ? Math.min(1, flash * 1.8) : 0; flash = Math.max(0, flash - 0.12);

  // alertes
  const msgs = [];
  if (alive) {
    let incoming = 1e12;
    for (const m of latest.m) if (m[8] === myId) incoming = Math.min(incoming, Math.hypot(m[1] - me.pos.x, m[2] - me.pos.y, m[3] - me.pos.z));
    if (incoming < 1e11) msgs.push(`<div class="warn">⚠ MISSILE ! ${Math.round(incoming)} m</div>`);
    if (me.pos.y - S.groundHeight(me.pos.x, me.pos.z) < 220 && fwdOf(me.q).y < -0.05) {
      const f = fwdOf(me.q);
      let hit = false;
      for (const s of [0.8, 1.6, 2.4]) {
        const x = me.pos.x + f.x * mine.v * s, y = me.pos.y + f.y * mine.v * s, z = me.pos.z + f.z * mine.v * s;
        if (y < S.groundHeight(x, z) + 25) hit = true;
      }
      if (hit) msgs.push('<div class="warn">TERRAIN — REDRESSEZ !</div>');
    }
    if (mine.fl & 4) msgs.push('<div class="warn">RETOURNEZ DANS LA ZONE !</div>');
    if (mine.v < 85) msgs.push('<div class="info">DÉCROCHAGE</div>');
    if (mine.lt && mine.lp >= 1) msgs.push('<div class="info">MISSILE VERROUILLÉ — TIREZ (X / clic droit)</div>');
    else if (mine.lt) msgs.push(`<div class="info">VERROUILLAGE ${Math.round(mine.lp * 100)}%</div>`);
    if (mine.fl & 2) msgs.push('<div class="info" style="opacity:.6;font-size:14px">PROTECTION DE DÉCOLLAGE</div>');
    // bips
    if (t - lastBeep > (incoming < 1e11 ? 220 : 400)) {
      if (incoming < 1e11) { beep(880, 0.1, 0.1); lastBeep = t; }
      else if (mine.lt && mine.lp >= 1) { beep(1500, 0.07, 0.06); lastBeep = t; }
      else if (mine.lt) { beep(700, 0.06, 0.05); lastBeep = t; }
    }
  }
  $('center').innerHTML = msgs.join('');

  if (t - lastScore > 300) {
    lastScore = t;
    const rows = [...latest.pl].sort((a, b) => b[1].k - a[1].k || a[1].d - b[1].d);
    const box = $('scores'); box.textContent = '';
    const hd = document.createElement('div'); hd.className = 'hd'; hd.textContent = `SCORE · PREMIER À ${cfg.killLimit}`; box.append(hd);
    for (const [id, p] of rows.slice(0, 10)) {
      const r = document.createElement('div'); r.className = 'row' + (id === myId ? ' me' : '');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = hex(colorOf(id));
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = nameOf(id);
      const k = document.createElement('span'); k.textContent = p.k;
      const d = document.createElement('span'); d.className = 'd'; d.textContent = '☠' + p.d;
      r.append(dot, nm, k, d); box.append(r);
    }
  }
}

function updateAudio(mine, t) {
  if (!actx || !engOsc || !mine) return;
  const alive = !!(mine.fl & 1), th = mine.th, v = mine.v;
  const T = actx.currentTime;
  engOsc.frequency.setTargetAtTime(48 + th * 70 + v * 0.12, T, 0.1);
  engOsc2.frequency.setTargetAtTime(24 + th * 35 + v * 0.06, T, 0.1);
  engGain.gain.setTargetAtTime(alive ? 0.1 + th * 0.12 : 0, T, 0.15);
  windGain.gain.setTargetAtTime(alive ? clamp(v / 345, 0, 1) * 0.16 : 0, T, 0.2);
}

// debug : accès lecture seule pour tester
window.__ja = { get state() { return { running, myId, players: latest ? latest.pl.size : 0, me: me.pos.toArray(), fps: $('fps').textContent, cockpit, mslCount }; }, snaps: () => snaps.length,
  bench(n = 20) {
    const gl = renderer.getContext(), t0 = performance.now();
    for (let i = 0; i < n; i++) { if (composer) composer.render(); else renderer.render(scene, camera); gl.finish(); }
    const t1 = performance.now();
    for (let i = 0; i < n; i++) { smoke.update(0.016); fire.update(0.016); tracers.update(0.016); }
    return { renderMs: (t1 - t0) / n, fxMs: (performance.now() - t1) / n, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  } };

// ------------------------------------------------------------------ effets d'écran
function drawSpeedLines(c, W, H, v, th) {
  const k = clamp((v - 210) / 110, 0, 1) * (cockpit ? 0.5 : 1);
  if (k <= 0.02) return;
  c.save(); c.shadowBlur = 0; c.strokeStyle = 'rgba(255,255,255,0.22)'; c.lineWidth = 1.2; c.globalAlpha = k;
  const cx = W / 2, cy = H / 2, t = performance.now() / 1000;
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * 6.283 + Math.sin(i * 12.9) * 0.2, ph = (t * 1.7 + (i * 0.37) % 1) % 1;
    const r0 = Math.min(W, H) * (0.45 + ph * 0.55), r1 = r0 + 24 + th * 50;
    c.beginPath(); c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.8); c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.8); c.stroke();
  }
  c.restore();
}

function drawFlare(c, W, H) {
  const cp = camera.position;
  const sp = project(cp.x + SUN_DIR.x * 20000, cp.y + SUN_DIR.y * 20000, cp.z + SUN_DIR.z * 20000);
  if (!Number.isFinite(sp.x + sp.y) || sp.behind || sp.x < -150 || sp.x > W + 150 || sp.y < -150 || sp.y > H + 150) return;
  for (let d = 400; d < 9000; d += 700) {            // le relief masque le soleil
    const y = cp.y + SUN_DIR.y * d;
    if (y < S.groundHeight(cp.x + SUN_DIR.x * d, cp.z + SUN_DIR.z * d)) return;
  }
  const edge = Math.max(Math.abs(sp.x - W / 2) / (W / 2), Math.abs(sp.y - H / 2) / (H / 2));
  const k = clamp(1.25 - edge * 0.6, 0.15, 1);
  c.save(); c.shadowBlur = 0; c.globalCompositeOperation = 'lighter';
  const glow = (x, y, r, a, col) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${col},${a * k})`); g.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  };
  glow(sp.x, sp.y, 220, 0.5, '255,236,190'); glow(sp.x, sp.y, 60, 0.9, '255,250,235');
  const dx = W / 2 - sp.x, dy = H / 2 - sp.y;
  [[0.4, 40, '120,180,255', 0.18], [0.7, 26, '255,200,120', 0.16], [1.1, 55, '140,255,200', 0.12], [1.6, 34, '255,150,200', 0.12]].forEach(([t, r, col, a]) => glow(sp.x + dx * t, sp.y + dy * t, r, a, col));
  const g2 = c.createLinearGradient(sp.x - 260, sp.y, sp.x + 260, sp.y);
  g2.addColorStop(0, 'rgba(255,230,180,0)'); g2.addColorStop(0.5, `rgba(255,240,210,${0.35 * k})`); g2.addColorStop(1, 'rgba(255,230,180,0)');
  c.fillStyle = g2; c.fillRect(sp.x - 260, sp.y - 1.5, 520, 3);
  c.restore();
}
