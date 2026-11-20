// Annecy Drive - client principal : menu, boucle de jeu, caméra, collisions, réseau, courses, interface.
import * as THREE from 'three';
import { WorldData, CLASS_NAMES } from './data.js';
import { World, QUALITY } from './world.js';
import { buildCar, poseCar } from './cars.js';
import { Showroom, fillSpec } from './showroom.js';
import { drawSpeedo, MiniMap } from './hud.js';
import { GameAudio } from './audio.js';
import { Net } from './net.js';
import { Post } from './post.js';

const P = window.DrivePhysics;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtT = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };
const CAR_SHORT = { polo: 'Polo', z370: '370Z', mini: 'Mini', megane: 'Mégane', rs7: 'RS7' };
const PLAYER_COLORS = ['#ff9f1c', '#2ec4b6', '#e71d36', '#9b5de5', '#f15bb5', '#00bbf9', '#fee440', '#80ed99', '#ff6b35', '#c77dff', '#4cc9f0', '#b5e48c'];

// ------------------------------------------------------------------ réglages persistants
const DEF = { name: '', car: 'polo', quality: 'medium', volume: 0.7, tc: true, abs: true, auto: true, cam: 0, kmh: true, fps: false };
const settings = { ...DEF };
try { Object.assign(settings, JSON.parse(localStorage.getItem('annecyDrive') || '{}')); } catch {}
const saveSettings = () => { try { localStorage.setItem('annecyDrive', JSON.stringify(settings)); } catch {} };
if (!QUALITY[settings.quality]) settings.quality = 'medium';
if (!P.CARS[settings.car]) settings.car = 'polo';

let data = null, world = null, minimap = null, bigBase = null, post = null, pmrem = null, cubeRT = null, cubeCam = null, reflT = 0, reflRT = null;
// ------------------------------------------------------------------ rendu
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' });
} catch (e) { fatal('WebGL indisponible dans ce navigateur : ' + e.message); throw e; }
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.85;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
function fatal(msg) { const f = $('fatal'); f.hidden = false; f.textContent = '⚠ ' + msg; }
window.addEventListener('error', e => { if (!$('fatal').hidden) return; console.error(e.error || e.message); });
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); if (post) post.setSize(innerWidth, innerHeight); if (cam) { cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); } };
let cam = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.4, 12000);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * QUALITY[settings.quality].pixelRatio); resize();
addEventListener('resize', resize);

const showroom = new Showroom(renderer, P);
const audio = new GameAudio(); audio.volume = settings.volume;
const net = new Net();
let mode = 'menu', paused = false, typing = false, worldReady = false;

// ------------------------------------------------------------------ menu / showroom
$('name').value = settings.name;
const carsEl = $('cars');
P.ORDER.forEach((id, i) => {
  const c = P.CARS[id], b = document.createElement('button'); b.className = 'carbtn'; b.dataset.i = i;
  b.innerHTML = `<span class="dot" style="background:#${c.color.toString(16).padStart(6, '0')}"></span><span><b>${esc(c.name)}</b><small>${esc(c.sub)}</small></span>`;
  b.onclick = () => selectCar(i); carsEl.appendChild(b);
});
function selectCar(i) { showroom.show(i); const id = showroom.id; settings.car = id; [...carsEl.children].forEach((b, k) => b.classList.toggle('on', k === showroom.index)); fillSpec(P, id); saveSettings(); }
selectCar(Math.max(0, P.ORDER.indexOf(settings.car)));
addEventListener('keydown', e => { if (mode !== 'menu' || e.target.tagName === 'INPUT') return; if (e.code === 'ArrowRight') selectCar(showroom.index + 1); if (e.code === 'ArrowLeft') selectCar(showroom.index - 1); if (e.code === 'Enter' && !$('go').disabled) $('go').click(); });
let dragging = false;
$('gl').addEventListener('pointerdown', e => { if (mode === 'menu') { dragging = true; $('gl').setPointerCapture(e.pointerId); } });
$('gl').addEventListener('pointermove', e => { if (dragging) showroom.drag(e.movementX); });
$('gl').addEventListener('pointerup', () => { dragging = false; });
$('gl').addEventListener('wheel', e => { if (mode === 'menu') { e.preventDefault(); showroom.wheel(e.deltaY); } }, { passive: false });
$('srv').textContent = `Serveur : ${location.host} · les autres joueurs ouvrent la même adresse sur leur navigateur`;

// chargement du monde en arrière-plan
(async () => {
  try {
    const prog = (p, m) => { $('loadfill').style.width = Math.round(p * 100) + '%'; $('loadtxt').textContent = m; };
    data = await WorldData.load(prog);
    for (const p of data.pois) p.short = p.name.replace(/^(Château d'|Château de la |Église |Basilique de la |Pont des |Jardins de l'|Restaurant |Bâtiment |Mairie d')/, '');
    world = new World(data, renderer, settings.quality);
    await world.build(prog);
    post = new Post(renderer, world.scene, cam); applyPost();
    pmrem = new THREE.PMREMGenerator(renderer); cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: false }); cubeCam = new THREE.CubeCamera(0.3, 2500, cubeRT);
    minimap = new MiniMap(data);
    worldReady = true;
    $('loadbar').style.display = 'none'; $('go').disabled = false; $('go').textContent = 'Rouler';
  } catch (e) { console.error(e); $('loadtxt').textContent = 'Erreur : ' + e.message; fatal('Chargement impossible : ' + e.message + '\n\nVérifie que le dossier public/data contient map.json (node tools/build-map.js).'); }
})();

// ------------------------------------------------------------------ état du jeu
let spec, st, model = null, spawnInfo = null;
const remotes = new Map();
let roster = [], myId = 0, records = {}, todBase = { h: 15, t: performance.now(), speed: 48 };
const ctl = { th: 0, br: 0, steer: 0, hb: 0, reverse: false, steerIn: 0, horn: false };
const flags = { lights: false, lightsManual: false, auto: settings.auto, tc: settings.tc, abs: settings.abs };
const cs = { shake: 0, camPsi: 0, camPos: new THREE.Vector3(), initialized: false, mode: settings.cam || 0, fov: 65 };
const drift = { total: 0, chain: 0, mult: 1, time: 0, grace: 0, active: false, sent: 0, popup: 0 };
const stat = { yS: 0, tilt: { p: 0, r: 0 }, surface: { kind: 'route', grip: 1, rr: 0 }, slope: 0, collided: 0, offroad: false };
const race = { active: false, def: null, state: '', members: [], goAtAbs: 0, t0: 0, next: 0, fin: null, frozen: false, startedAt: 0, joinEnds: 0, pos: 0, total: 1, resultTimer: 0 };

function updateCarMeta() {
  spec = P.CARS[settings.car];
}

async function startGame() {
  if (!worldReady) return;
  settings.name = $('name').value.trim().slice(0, 16) || 'Pilote'; saveSettings();
  audio.init(); audio.setCar(settings.car);
  $('go').disabled = true; $('go').textContent = 'Connexion…';
  let welcome = null;
  try {
    welcome = await net.connect(settings.name, settings.car);
  } catch (e) {
    $('go').disabled = false; $('go').textContent = 'Rouler'; $('srv').textContent = '⚠ Connexion au serveur impossible (' + e.message + '). Vérifie que start.bat tourne.'; return;
  }
  myId = welcome.id; records = welcome.records || {}; todBase = { h: welcome.tod.h, t: performance.now(), speed: welcome.tod.speed };
  bindNet();
  enterGame();
}
$('go').onclick = startGame;

function enterGame() {
  updateCarMeta();
  if (model) { world.scene.remove(model.root); }
  model = buildCar(spec); model.root.rotation.order = 'YXZ'; world.scene.add(model.root);
  model.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  const home = data.poiById.iut;
  const off = ((myId - 1) % 8) * 8;
  const psi0 = home.sh;
  st = P.createState(spec, home.sx - Math.sin(psi0) * off, home.sz - Math.cos(psi0) * off, psi0);
  stat.yS = data.landY(st.x, st.z);
  cs.initialized = false; world.setTimeOfDay(currentTod(), true);
  mode = 'play'; paused = false;
  $('menu').hidden = true; $('hud').hidden = false; $('help').style.opacity = 1; setTimeout(() => { $('help').style.opacity = 0; }, 22000);
  if ('ontouchstart' in window) $('touch').hidden = false;
  addChat('', 'Bienvenue ' + settings.name + ' ! Bonne route entre Annecy-le-Vieux et Annecy. (F1 : aide, Échap : menu, courses et lieux)', true);
  sendState(true);
}
function backToMenu() {
  if (race.active) net.send({ t: 'rc.quit' });
  net.ws && net.ws.close(); net.connected = false;
  for (const r of remotes.values()) removeRemote(r); remotes.clear();
  if (model) { world.scene.remove(model.root); model = null; }
  mode = 'menu'; paused = false; $('hud').hidden = true; $('panel').hidden = true; $('menu').hidden = false; $('go').disabled = false; $('go').textContent = 'Rouler';
  audio.horn(false); if (audio.engine) audio.update(800, 0, 0, 0, false, true);
  clearRace();
}

// ------------------------------------------------------------------ heure du jeu
function currentTod() { return (todBase.h + (performance.now() - todBase.t) / 1000 * todBase.speed / 3600) % 24; }
let todTimer = 0;

// ------------------------------------------------------------------ réseau
function bindNet() {
  net.on('roster', m => {
    roster = m.list; const ids = new Set(roster.map(p => p.id));
    for (const [id, r] of remotes) if (!ids.has(id)) { removeRemote(r); remotes.delete(id); }
    for (const p of roster) { if (p.id === myId) continue; let r = remotes.get(p.id); if (!r) { r = makeRemote(p); remotes.set(p.id, r); } else { r.name = p.name; r.ds = p.ds; r.raceId = p.race; if (r.car !== p.car) { r.car = p.car; rebuildRemote(r); } } }
    if (!$('panel').hidden) renderTab(currentTab);
  });
  net.on('snap', m => {
    const now = performance.now();
    for (const a of m.p) { const r = remotes.get(a[0]); if (!r) continue; r.buf.push({ t: now, x: a[1], z: a[2], psi: a[3], vx: a[4], vy: a[5], r: a[6], sr: a[7], rpm: a[8], g: a[9], fl: a[10], y: a[11] }); if (r.buf.length > 20) r.buf.shift(); }
  });
  net.on('chat', m => addChat(m.n, m.m, !!m.sys));
  net.on('records', m => { records = m.data; if (!$('panel').hidden && currentTab === 'records') renderTab('records'); });
  net.on('tod', m => { todBase = { h: m.h, t: performance.now(), speed: m.speed }; });
  net.on('rc', onRaceMsg);
  net.on('close', () => { notice('⚠ Connexion au serveur perdue', 6000); });
}
let lastSend = 0;
function sendState(force) {
  const now = performance.now(); if (!force && now - lastSend < 48) return; lastSend = now;
  let fl = 0; if (flags.lights) fl |= 1; if (ctl.br > 0.1) fl |= 2; if (st.gear === -1) fl |= 4; if (ctl.horn) fl |= 8; if (Math.abs(st.slipR) > 0.2 || st.wheelSpin > 0.3) fl |= 16;
  net.send({ t: 's', x: st.x, z: st.z, psi: st.psi, vx: st.vx, vy: st.vy, r: st.r, sr: st.steer, rpm: st.rpm, g: st.gear === -1 ? 9 : st.gear, fl, y: stat.yS, ds: drift.total });
}

// ------------------------------------------------------------------ voitures distantes
function makeRemote(p) {
  const r = { id: p.id, name: p.name, car: p.car, ds: p.ds || 0, raceId: p.race, buf: [], model: null, label: null, wheelRot: 0, color: PLAYER_COLORS[p.id % PLAYER_COLORS.length], lastHorn: 0, st: { x: 0, z: 0, psi: 0, vx: 0, vy: 0, steer: 0, rpm: 900, fl: 0 } };
  buildRemoteModel(r); return r;
}
function buildRemoteModel(r) {
  r.model = buildCar(P.CARS[r.car]); r.model.root.rotation.order = 'YXZ'; r.model.root.visible = false;
  r.model.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  world.scene.add(r.model.root); if (reflRT) r.model.setEnv(reflRT.texture);
  const c = document.createElement('canvas'); const x = c.getContext('2d'); x.font = '700 34px "Segoe UI", sans-serif'; const w = Math.ceil(x.measureText(r.name).width) + 36; c.width = w; c.height = 56;
  x.font = '700 34px "Segoe UI", sans-serif'; x.fillStyle = 'rgba(8,12,22,.78)'; x.beginPath(); x.roundRect(0, 4, w, 48, 14); x.fill(); x.fillStyle = r.color; x.beginPath(); x.arc(18, 28, 7, 0, 7); x.fill(); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(r.name, 32, 29);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  r.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, sizeAttenuation: false, fog: false })); r.label.scale.set(w / 56 * 0.03, 0.03, 1); r.label.renderOrder = 11; r.label.visible = false; world.scene.add(r.label);
}
function rebuildRemote(r) { world.scene.remove(r.model.root); world.scene.remove(r.label); buildRemoteModel(r); }
function removeRemote(r) { if (r.model) world.scene.remove(r.model.root); if (r.label) world.scene.remove(r.label); }
function updateRemotes(dt, now) {
  const rt = now - 110, near = [];
  for (const r of remotes.values()) {
    const b = r.buf; if (!b.length) continue;
    let s;
    if (b.length === 1 || rt <= b[0].t) s = b[0];
    else {
      let i = b.length - 1; while (i > 0 && b[i - 1].t > rt) i--;
      const a = b[Math.max(0, i - 1)], c = b[i];
      if (rt >= c.t) { const e = Math.min(0.25, (rt - c.t) / 1000), sp = Math.sin(c.psi), cp = Math.cos(c.psi); s = { ...c, x: c.x + (c.vx * sp + c.vy * cp) * e, z: c.z + (c.vx * cp - c.vy * sp) * e, psi: c.psi + c.r * e }; }
      else { const k = (rt - a.t) / Math.max(1, c.t - a.t); s = { x: lerp(a.x, c.x, k), z: lerp(a.z, c.z, k), psi: a.psi + angDiff(c.psi, a.psi) * k, vx: lerp(a.vx, c.vx, k), vy: lerp(a.vy, c.vy, k), r: lerp(a.r, c.r, k), sr: lerp(a.sr, c.sr, k), rpm: lerp(a.rpm, c.rpm, k), g: c.g, fl: c.fl }; }
    }
    const rs = r.st; rs.x = s.x; rs.z = s.z; rs.psi = s.psi; rs.vx = s.vx; rs.vy = s.vy; rs.steer = s.sr; rs.rpm = s.rpm; rs.fl = s.fl;
    const sp = P.CARS[r.car], hw = sp.wheelbase / 2, ht = sp.track / 2, sn = Math.sin(s.psi), cn = Math.cos(s.psi);
    const yF = data.landY(s.x + sn * hw, s.z + cn * hw), yR = data.landY(s.x - sn * hw, s.z - cn * hw), yL = data.landY(s.x + cn * ht, s.z - sn * ht), yRt = data.landY(s.x - cn * ht, s.z + sn * ht);
    const m = r.model, y = (yF + yR + yL + yRt) / 4;
    m.root.position.set(s.x, y, s.z); m.root.rotation.set(-Math.atan2(yF - yR, 2 * hw), s.psi, Math.atan2(yL - yRt, 2 * ht), 'YXZ'); m.root.visible = true;
    r.wheelRot += s.vx / sp.wheelR * dt;
    poseCar(m, { steer: s.sr, wheelRot: r.wheelRot, pitch: 0, roll: 0 }, { lights: !!(s.fl & 1), brake: !!(s.fl & 2), reverse: !!(s.fl & 4), night: world.night > 0.5 });
    const dist = Math.hypot(s.x - st.x, s.z - st.z);
    r.label.visible = dist < 300; r.label.position.set(s.x, y + sp.height + 1.4, s.z);
    r.label.material.opacity = clamp((300 - dist) / 120, 0, 1);
    if (dist < 150) near.push({ id: r.id, car: r.car, rpm: s.rpm, dist });
    if ((s.fl & 8) && now - r.lastHorn > 300) { r.lastHorn = now; if (dist < 120) audio.beep(430, 0.25, 0.05 * (1 - dist / 120)); }
  }
  near.sort((a, b) => a.dist - b.dist); audio.updateRemote(near);
}

// ------------------------------------------------------------------ entrées
const keys = new Set();
let gp = null;
const touch = { left: 0, right: 0, gas: 0, brake: 0, hb: 0 };
addEventListener('keydown', e => {
  if (mode !== 'play') return;
  if (typing) { if (e.code === 'Escape') closeChat(); return; }
  if (e.code === 'Tab') { e.preventDefault(); $('players').hidden = false; renderPlayers(); return; }
  if (e.repeat) { if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault(); return; }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  switch (e.code) {
    case 'Escape': if (!$('bigmap').hidden) toggleMap(); else togglePanel(); break;
    case 'KeyL': flags.lights = !flags.lights; flags.lightsManual = true; notice(flags.lights ? '💡 Phares allumés' : 'Phares éteints', 1200); break;
    case 'KeyC': cs.mode = (cs.mode + 1) % 4; settings.cam = cs.mode; saveSettings(); notice(['Caméra : poursuite', 'Caméra : habitacle', 'Caméra : capot', 'Caméra : vue éloignée'][cs.mode], 1200); break;
    case 'KeyR': resetOnRoad(); break;
    case 'KeyM': toggleMap(); break;
    case 'KeyG': flags.auto = !flags.auto; settings.auto = flags.auto; saveSettings(); notice(flags.auto ? 'Boîte automatique' : 'Boîte manuelle : E monter / F rétrograder', 1800); break;
    case 'KeyT': flags.tc = !flags.tc; settings.tc = flags.tc; saveSettings(); notice(flags.tc ? 'Anti-patinage activé' : 'Anti-patinage désactivé — attention aux survirages !', 1800); break;
    case 'KeyB': flags.abs = !flags.abs; settings.abs = flags.abs; saveSettings(); notice(flags.abs ? 'ABS activé' : 'ABS désactivé : les roues peuvent se bloquer', 1800); break;
    case 'KeyE': shiftUp = true; break;
    case 'KeyF': shiftDown = true; break;
    case 'KeyJ': joinOrOpenRace(); break;
    case 'F1': e.preventDefault(); $('help').style.opacity = $('help').style.opacity === '1' ? 0 : 1; break;
    case 'F3': e.preventDefault(); settings.fps = !settings.fps; saveSettings(); break;
    case 'Enter': openChat(); e.preventDefault(); break;
    case 'KeyH': break;
  }
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Tab') $('players').hidden = true; });
addEventListener('blur', () => keys.clear());
let shiftUp = false, shiftDown = false;
function openChat() { typing = true; const i = $('chatinput'); i.hidden = false; i.value = ''; i.focus(); keys.clear(); }
function closeChat() { typing = false; const i = $('chatinput'); i.hidden = true; i.blur(); }
$('chatinput').addEventListener('keydown', e => { if (e.code === 'Enter') { const v = $('chatinput').value.trim(); if (v) net.send({ t: 'chat', m: v }); closeChat(); e.stopPropagation(); } else if (e.code === 'Escape') closeChat(); e.stopPropagation(); });
function addChat(name, text, sys) {
  const d = document.createElement('div'); d.className = 'msg' + (sys ? ' sys' : ''); d.innerHTML = name ? `<b>${esc(name)}</b> ${esc(text)}` : esc(text);
  const log = $('chatlog'); log.appendChild(d); while (log.children.length > 9) log.removeChild(log.firstChild);
  setTimeout(() => d.classList.add('old'), 14000); setTimeout(() => d.remove(), 16000);
}
let noticeT = 0;
function notice(msg, ms = 2200) { const n = $('notice'); n.textContent = msg; n.classList.add('show'); clearTimeout(noticeT); noticeT = setTimeout(() => n.classList.remove('show'), ms); }
function readGamepad() {
  gp = null; const pads = navigator.getGamepads ? navigator.getGamepads() : []; for (const p of pads) if (p && p.connected) { gp = p; break; }
}
function setupTouch() {
  const bind = (id, k) => { const el = $(id); const on = e => { e.preventDefault(); touch[k] = 1; }, off = e => { e.preventDefault(); touch[k] = 0; }; el.addEventListener('touchstart', on); el.addEventListener('touchend', off); el.addEventListener('touchcancel', off); };
  bind('t-left', 'left'); bind('t-right', 'right'); bind('t-gas', 'gas'); bind('t-brake', 'brake'); bind('t-hb', 'hb');
}
setupTouch();

function gatherControls(dt) {
  const k = c => keys.has(c);
  let up = k('ArrowUp') || k('KeyW') || touch.gas, dn = k('ArrowDown') || k('KeyS') || touch.brake;
  let left = k('ArrowLeft') || k('KeyA') || touch.left, right = k('ArrowRight') || k('KeyD') || touch.right;
  let steerTarget = (left ? 1 : 0) - (right ? 1 : 0), th = up ? 1 : 0, br = 0, hb = k('Space') || touch.hb ? 1 : 0;
  readGamepad();
  let analog = false;
  if (gp) {
    const ax = Math.abs(gp.axes[0]) > 0.08 ? gp.axes[0] : 0; if (ax) { steerTarget = -ax; analog = true; }
    const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
    if (rt > 0.05) th = Math.max(th, rt); if (lt > 0.05) { dn = true; br = lt; }
    if (gp.buttons[0] && gp.buttons[0].pressed) hb = 1; if (gp.buttons[1] && gp.buttons[1].pressed) ctl.horn = true;
    if (gp.buttons[5] && gp.buttons[5].pressed && !gp._u) { shiftUp = true; } gp._u = gp.buttons[5] && gp.buttons[5].pressed;
    if (gp.buttons[4] && gp.buttons[4].pressed && !gp._d) { shiftDown = true; } gp._d = gp.buttons[4] && gp.buttons[4].pressed;
    if (gp.buttons[3] && gp.buttons[3].pressed && !gp._l) { flags.lights = !flags.lights; flags.lightsManual = true; } gp._l = gp.buttons[3] && gp.buttons[3].pressed;
    if (gp.buttons[8] && gp.buttons[8].pressed && !gp._r) resetOnRoad(); gp._r = gp.buttons[8] && gp.buttons[8].pressed;
    if (gp.buttons[9] && gp.buttons[9].pressed && !gp._s) togglePanel(); gp._s = gp.buttons[9] && gp.buttons[9].pressed;
  }
  ctl.horn = k('KeyH') || ctl.horn && gp && gp.buttons[1] && gp.buttons[1].pressed;
  // direction : montée progressive au clavier, retour au centre plus rapide
  const rate = analog ? 12 : (steerTarget === 0 ? 7 : (Math.sign(steerTarget) !== Math.sign(ctl.steerIn) && ctl.steerIn !== 0 ? 9 : 4.2));
  ctl.steerIn += clamp(steerTarget - ctl.steerIn, -rate * dt, rate * dt);
  // frein / marche arrière
  const fwd = st.vx; let rev = false;
  if (dn && !up) { if (fwd > 1.0 && st.gear !== -1) { br = Math.max(br, 1); th = 0; } else { rev = true; th = Math.max(th, 1); br = 0; } }
  else if (up && !dn) { if (fwd < -1.0) { br = 1; th = 0; } }
  else if (up && dn) { br = 1; th = 0; }
  if (st.gear === -1 && !up && !dn && fwd < -0.5) rev = true;
  ctl.th = th; ctl.br = br; ctl.hb = hb; ctl.reverse = rev; ctl.steer = ctl.steerIn;
  if (race.frozen) { ctl.th = 0; ctl.br = 1; ctl.hb = 1; ctl.reverse = false; }
}

// ------------------------------------------------------------------ collisions
const tmpC = {};
function collideStatic(dtStep) {
  const sp = spec, f = [Math.sin(st.psi), Math.cos(st.psi)], l = [Math.cos(st.psi), -Math.sin(st.psi)];
  const half = (sp.length - sp.wheelbase) / 2 + 0.05, zf = sp.a + half, zr = -(sp.b + half), r = sp.width * 0.5 - 0.02;
  const offs = [zf - r, (zf + zr) / 2, zr + r];
  let worst = 0;
  for (const zc of offs) {
    const cx = st.x + f[0] * zc, cz = st.z + f[1] * zc;
    let hit = data.buildingContact(cx, cz, r, tmpC) || data.boundsContact(cx, cz, tmpC);
    let soft = 1;
    if (!hit) { hit = data.waterContact(cx, cz, r, tmpC); soft = 0.6; }
    if (!hit || !(hit.pen > 0)) continue;
    const nx = hit.nx, nz = hit.nz, pen = hit.pen;
    // correction de position
    st.x += nx * pen; st.z += nz * pen;
    // impulsion (corps rigide 2D contre mur fixe)
    const sn = Math.sin(st.psi), cn = Math.cos(st.psi);
    const vwx = st.vx * sn + st.vy * cn, vwz = st.vx * cn - st.vy * sn;
    const vn = vwx * nx + vwz * nz;
    if (vn < 0) {
      const rcx = f[0] * zc - nx * r, rcz = f[1] * zc - nz * r, q = nx * rcz - nz * rcx;
      const e = 0.22 * soft, jj = -(1 + e) * vn / (1 / sp.mass + q * q / sp.iz);
      const dvx = jj / sp.mass * nx, dvz = jj / sp.mass * nz;
      st.vx += dvx * sn + dvz * cn; st.vy += dvx * cn - dvz * sn; st.r += jj * q / sp.iz;
      // frottement sur la paroi
      const k = 1 - 0.06 * Math.min(1, -vn / 8); st.vx *= k; st.vy *= k;
      worst = Math.max(worst, -vn);
    }
  }
  if (worst > 1.5) { audio.bump(Math.min(1, worst / 25)); cs.shake = Math.max(cs.shake, Math.min(1, worst / 20)); stat.collided = 1.5; if (worst > 8) notice(worst > 18 ? '💥 Gros choc !' : '💥 Choc !', 900); }
}
function collideCars(dt) {
  const sp = spec; if (!remotes.size) return;
  const f = [Math.sin(st.psi), Math.cos(st.psi)], r1 = sp.width * 0.5 - 0.05;
  const mine = [sp.a + (sp.length - sp.wheelbase) / 2 - r1, -(sp.b + (sp.length - sp.wheelbase) / 2) + r1];
  for (const rm of remotes.values()) {
    if (!rm.model || !rm.model.root.visible) continue; const o = rm.st, osp = P.CARS[rm.car];
    if (Math.hypot(o.x - st.x, o.z - st.z) > 7) continue;
    const of = [Math.sin(o.psi), Math.cos(o.psi)], r2 = osp.width * 0.5 - 0.05, hf = (osp.length - osp.wheelbase) / 2;
    const theirs = [osp.a + hf - r2, -(osp.b + hf) + r2];
    const ovx = o.vx * of[0] + o.vy * of[1], ovz = o.vx * of[1] - o.vy * of[0];
    for (const za of mine) for (const zb of theirs) {
      const ax = st.x + f[0] * za, az = st.z + f[1] * za, bx = o.x + of[0] * zb, bz = o.z + of[1] * zb;
      let dx = ax - bx, dz = az - bz; const d = Math.hypot(dx, dz), rr = r1 + r2; if (d >= rr || d < 1e-4) continue;
      dx /= d; dz /= d; const pen = rr - d;
      st.x += dx * pen * 0.5; st.z += dz * pen * 0.5;            // l'autre client fait la même chose de son côté : chacun pousse la moitié
      const sn = Math.sin(st.psi), cn = Math.cos(st.psi), vwx = st.vx * sn + st.vy * cn, vwz = st.vx * cn - st.vy * sn;
      const vn = (vwx - ovx) * dx + (vwz - ovz) * dz;
      if (vn < 0) {
        const rcx = f[0] * za - dx * r1, rcz = f[1] * za - dz * r1, q = dx * rcz - dz * rcx;
        const j = -(1 + 0.18) * vn / (1 / sp.mass + 1 / osp.mass + q * q / sp.iz) * 0.5 * 2;
        const dvx = j / sp.mass * dx, dvz = j / sp.mass * dz; st.vx += dvx * sn + dvz * cn; st.vy += dvx * cn - dvz * sn; st.r += j * q / sp.iz * 0.8;
        if (-vn > 2.5) { audio.bump(Math.min(0.8, -vn / 20)); cs.shake = Math.max(cs.shake, Math.min(0.6, -vn / 25)); stat.collided = 1.2; }
      }
    }
  }
}

// ------------------------------------------------------------------ retour sur route / téléportation
function placeCar(x, z, psi) {
  st.x = x; st.z = z; st.psi = psi; st.vx = 0; st.vy = 0; st.r = 0; st.steer = 0; st.gear = 1; st.rpm = spec.idle; st.ax = 0; st.ay = 0;
  stat.yS = data.landY(x, z); cs.initialized = false; drift.chain = 0; drift.active = false;
  sendState(true);
}
function resetOnRoad() {
  if (race.frozen) return;
  const s = data.snapToRoad(st.x, st.z, st.psi); placeCar(s.x, s.z, s.psi); notice('Remis sur la route', 1200);
}
function teleport(poiId) {
  if (race.active && race.state !== 'end') { notice('Impossible de se téléporter pendant une course', 2500); return; }
  const p = data.poiById[poiId]; if (!p) return;
  placeCar(p.sx, p.sz, p.sh); togglePanel(false); notice('📍 ' + p.name, 2500);
}

// ------------------------------------------------------------------ courses
function raceDef(id) { return data.races.find(r => r.id === id); }
function joinOrOpenRace() {
  if (race.active) { net.send({ t: 'rc.go' }); return; }
  const open = roster.find(p => p.race); if (open) { net.send({ t: 'rc.open', race: open.race }); return; }
  togglePanel(true); showTab('courses');
}
function onRaceMsg(m) {
  if (m.state === 'end') { clearRace(); return; }
  const def = raceDef(m.id); if (!def) return;
  race.active = true; race.def = def; race.state = m.state; race.members = m.members || [];
  race.pathArr = Float32Array.from(def.path); race.total = def.cps.length;
  const me = race.members.find(x => x.id === myId);
  if (!me && m.state !== 'running') { /* spectateur du lobby */ }
  if (me) { race.next = me.cp; if (me.fin != null && race.fin == null) { race.fin = me.fin; race.pos = me.pos; audio.beep(1200, 0.4, 0.2); } }
  if (m.state === 'lobby') { race.joinEnds = performance.now() + m.joinEnds; race.fin = null; race.next = 0; race.frozen = false; }
  if (m.state === 'countdown') {
    race.goAtAbs = performance.now() + m.goAt; race.fin = null; race.next = 0; race.frozen = true;
    if (m.slot) placeCar(m.slot.x, m.slot.z, m.slot.psi);
    if (cs.mode === 1 || cs.mode === 2) { /* garde la vue choisie */ }
  }
  if (m.state === 'running') { race.frozen = false; if (!race.t0) race.t0 = race.goAtAbs; }
  if (!$('panel').hidden) renderTab(currentTab);
}
function clearRace() { race.active = false; race.def = null; race.state = ''; race.frozen = false; race.t0 = 0; race.fin = null; race.next = 0; race.members = []; $('racebar').hidden = true; $('countdown').textContent = ''; hideGates(); }
let gateNext, gateNext2, gateBeam;
function makeGates() {
  const mk = (col, r) => { const g = new THREE.Group(); const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.45, 10, 40), new THREE.MeshBasicMaterial({ color: col, fog: false })); ring.position.y = r + 0.5; g.add(ring); return g; };
  gateNext = mk(0xffb020, 7); gateNext2 = mk(0xffffff, 6);
  gateBeam = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 90, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  gateBeam.position.y = 45; gateNext.add(gateBeam);
  gateNext.visible = gateNext2.visible = false; world.scene.add(gateNext, gateNext2);
}
function hideGates() { if (gateNext) gateNext.visible = gateNext2.visible = false; }
function placeGate(g, cps, i, path) {
  if (i >= cps.length) { g.visible = false; return; }
  const c = cps[i], prev = i > 0 ? cps[i - 1] : [path[0], path[1]];
  const dx = c[0] - prev[0], dz = c[1] - prev[1], ang = Math.atan2(dx, dz);
  g.position.set(c[0], data.landY(c[0], c[1]), c[1]); g.rotation.y = ang; g.visible = true;
}
function updateRace(now, dt) {
  if (!race.active) return;
  const def = race.def, bar = $('racebar');
  bar.hidden = false;
  if (!gateNext) makeGates();
  const nxt = race.next, last = def.cps.length - 1;
  if (race.state === 'lobby') {
    hideGates(); const rem = Math.max(0, (race.joinEnds - now) / 1000);
    const joined = race.members.some(x => x.id === myId);
    bar.innerHTML = `<b>${esc(def.name)}</b><small>${(def.len / 1000).toFixed(1)} km · ${race.members.length} inscrit(s) · départ dans ${Math.ceil(rem)} s</small><small>${joined ? (race.members[0] && race.members[0].id === myId ? 'Tu es l\'organisateur : <b>J</b> pour démarrer tout de suite' : 'Tu es inscrit') : 'Touche <b>J</b> pour participer'}</small>`;
  } else if (race.state === 'countdown') {
    const rem = (race.goAtAbs - now) / 1000; $('countdown').textContent = rem > 5.0 ? 'Prêts ?' : String(Math.max(1, Math.ceil(rem)));
    if (Math.ceil(rem) !== race._lastCd) { race._lastCd = Math.ceil(rem); if (rem <= 5) audio.beep(660, 0.12, 0.15); }
    placeGate(gateNext, def.cps, 0, def.path); gateNext2.visible = false;
    bar.innerHTML = `<b>${esc(def.name)}</b><small>Place-toi, le départ est imminent…</small>`;
  } else if (race.state === 'running') {
    const t = (now - race.t0) / 1000;
    if (t < 1.2 && t >= 0) { $('countdown').textContent = 'GO !'; if (!race._go) { race._go = true; audio.beep(1100, 0.5, 0.2); } } else { $('countdown').textContent = ''; if (t > 1.2) race._go = false; }
    if (race.fin == null && !race.frozen) {
      // détection des points de passage
      const c = def.cps[nxt]; if (c) {
        const d = Math.hypot(st.x - c[0], st.z - c[1]);
        if (d < 26) { net.send({ t: 'rc.cp', i: nxt }); race.next = nxt + 1; audio.beep(nxt === last ? 1300 : 880, 0.2, 0.18); if (nxt !== last) notice(`Point ${nxt + 1}/${def.cps.length}`, 900); }
      }
      placeGate(gateNext, def.cps, race.next, def.path); placeGate(gateNext2, def.cps, race.next + 1, def.path);
    } else { hideGates(); }
    // classement
    const dist = c => { const cp = def.cps[Math.min(c.cp, last)]; return cp ? 0 : 0; };
    const sorted = race.members.slice().sort((a, b) => (a.fin != null && b.fin != null) ? a.fin - b.fin : (a.fin != null ? -1 : b.fin != null ? 1 : b.cp - a.cp));
    const myPos = sorted.findIndex(x => x.id === myId) + 1;
    const c = def.cps[Math.min(race.next, last)], dn = c ? Math.hypot(st.x - c[0], st.z - c[1]) : 0;
    let ang = 0; if (c) ang = Math.atan2(c[0] - st.x, c[1] - st.z) - st.psi;       // + = à gauche (convention du jeu)
    const arrow = `<span style="display:inline-block;transform:rotate(${(-ang * 180 / Math.PI).toFixed(0)}deg);color:#ffb454;font-size:22px">▲</span>`;
    if (race.fin != null) bar.innerHTML = `<b>🏁 ${esc(def.name)}</b><div class="rt">${fmtT(race.fin)}</div><small>Tu termines ${race.pos}${race.pos === 1 ? 'er' : 'e'} !</small>`;
    else bar.innerHTML = `<b>${esc(def.name)}</b><div class="rt">${fmtT(Math.max(0, t))}</div><small>Point ${Math.min(race.next + 1, def.cps.length)}/${def.cps.length} · ${arrow} ${Math.round(dn)} m · ${myPos}/${race.members.length}</small>`;
  }
}

// ------------------------------------------------------------------ dérapage (score de drift)
function updateDrift(dt) {
  const v = Math.hypot(st.vx, st.vy), kmh = v * 3.6, beta = Math.abs(Math.atan2(st.vy, Math.max(Math.abs(st.vx), 0.1)));
  const sliding = kmh > 35 && beta > 0.2 && Math.abs(st.vx) > 3 && stat.surface.kind !== 'herbe' && stat.collided <= 0;
  const el = $('drift');
  if (sliding) {
    drift.active = true; drift.grace = 0.8; drift.time += dt; drift.mult = Math.min(6, 1 + Math.floor(drift.time / 1.3) * 0.5);
    drift.chain += (beta * 57.3 - 8) * kmh * 0.025 * dt * drift.mult;
  } else if (drift.active) {
    drift.grace -= dt;
    if (stat.collided > 0) { drift.chain = 0; drift.active = false; drift.time = 0; drift.mult = 1; }
    else if (drift.grace <= 0) {
      const gain = Math.round(drift.chain); drift.total += gain; drift.active = false;
      if (gain > 20) { notice(`🌀 Drift +${gain} (×${drift.mult.toFixed(1)})`, 1800); }
      drift.chain = 0; drift.time = 0; drift.mult = 1;
    }
  }
  if (drift.active || drift.total > 0) { el.hidden = false; $('drift-score').textContent = String(Math.round(drift.total + (drift.active ? drift.chain : 0))); $('drift-mult').textContent = drift.active ? `DRIFT ×${drift.mult.toFixed(1)}` : 'score de drift'; } else el.hidden = true;
}

// ------------------------------------------------------------------ effets : traces de pneus, fumée, phares
let skids = null, smokeSprites = [], smokeIdx = 0, headSpot = null;
function initEffects() {
  const N = 2200;
  const pos = new Float32Array(N * 4 * 3), idx = new Uint32Array(N * 6);
  for (let i = 0; i < N; i++) { const b = i * 4; idx.set([b, b + 1, b + 2, b + 2, b + 1, b + 3], i * 6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x0c0c0e, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  m.frustumCulled = false; world.scene.add(m);
  skids = { mesh: m, pos, head: 0, N, last: new Map(), count: 0 };
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(235,235,235,.9)'); gr.addColorStop(1, 'rgba(235,235,235,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  for (let i = 0; i < 40; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; s.userData = { life: 0, vx: 0, vz: 0, vy: 0 }; world.scene.add(s); smokeSprites.push(s); }
  headSpot = new THREE.SpotLight(0xfff0cc, 0, 90, 0.55, 0.55, 1.2); headSpot.castShadow = false; world.scene.add(headSpot, headSpot.target);
}
function skidPoint(key, x, y, z, on) {
  const S = skids; if (!on) { S.last.delete(key); return; }
  const p = S.last.get(key); S.last.set(key, [x, y, z]);
  if (!p) return; const dx = x - p[0], dz = z - p[2], d = Math.hypot(dx, dz); if (d < 0.15 || d > 3) return;
  const nx = -dz / d * 0.11, nz = dx / d * 0.11, i = S.head, o = i * 12, a = S.pos;
  a[o] = p[0] + nx; a[o + 1] = p[1] + 0.03; a[o + 2] = p[2] + nz; a[o + 3] = p[0] - nx; a[o + 4] = p[1] + 0.03; a[o + 5] = p[2] - nz;
  a[o + 6] = x + nx; a[o + 7] = y + 0.03; a[o + 8] = z + nz; a[o + 9] = x - nx; a[o + 10] = y + 0.03; a[o + 11] = z - nz;
  S.head = (S.head + 1) % S.N; S.count = Math.min(S.N, S.count + 1);
  S.mesh.geometry.setDrawRange(0, S.count * 6); S.mesh.geometry.attributes.position.needsUpdate = true;
}
function emitSmoke(x, y, z, vx, vz, size) {
  const s = smokeSprites[smokeIdx++ % smokeSprites.length]; s.position.set(x, y + 0.3, z); s.userData.life = 1; s.userData.vx = vx * 0.3 + (Math.random() - 0.5); s.userData.vz = vz * 0.3 + (Math.random() - 0.5); s.userData.vy = 0.8 + Math.random() * 0.6; s.scale.setScalar(size); s.visible = true; s.material.opacity = 0.5;
}
function updateEffects(dt) {
  for (const s of smokeSprites) { if (!s.visible) continue; const u = s.userData; u.life -= dt * 0.9; if (u.life <= 0) { s.visible = false; continue; } s.position.x += u.vx * dt; s.position.z += u.vz * dt; s.position.y += u.vy * dt; s.scale.addScalar(dt * 3.5); s.material.opacity = u.life * 0.4; }
  const sp = spec, sn = Math.sin(st.psi), cn = Math.cos(st.psi), tx = sp.track / 2;
  const slipR = Math.abs(st.slipR) > 0.17 || st.wheelSpin > 0.35 || (st.locked && Math.abs(st.vx) > 4), slipF = Math.abs(st.slipF) > 0.2 || (st.locked && Math.abs(st.vx) > 4 && ctl.br > 0.9 && false);
  const v = Math.hypot(st.vx, st.vy), ok = v > 3 && stat.surface.kind !== 'herbe';
  const wheels = [[tx, -sp.b, 'RL', slipR], [-tx, -sp.b, 'RR', slipR], [tx, sp.a, 'FL', slipF], [-tx, sp.a, 'FR', slipF]];
  for (const [lx, lz, key, on] of wheels) {
    const wx = st.x + sn * lz + cn * lx, wz = st.z + cn * lz - sn * lx;
    skidPoint(key, wx, data.landY(wx, wz), wz, on && ok);
    if (on && ok && Math.random() < dt * 22) emitSmoke(wx, data.landY(wx, wz), wz, sn * st.vx * 0.2, cn * st.vx * 0.2, 1.6);
  }
  // phares réels du joueur la nuit
  const night = world.night, lamp = flags.lights && night > 0.15;
  headSpot.intensity = lamp ? 1400 * Math.min(1, night * 1.6) : 0;
  if (lamp) { headSpot.position.set(st.x + sn * (sp.a + 0.3), stat.yS + 0.75, st.z + cn * (sp.a + 0.3)); headSpot.target.position.set(st.x + sn * (sp.a + 25), stat.yS - 0.2, st.z + cn * (sp.a + 25)); }
}

// ------------------------------------------------------------------ caméra
const camTmp = new THREE.Vector3();
function updateCamera(dt) {
  const sp = spec, v = Math.hypot(st.vx, st.vy), sn = Math.sin(st.psi), cn = Math.cos(st.psi);
  const wx = st.vx * sn + st.vy * cn, wz = st.vx * cn - st.vy * sn;
  // cap de la caméra : mélange du cap de la voiture et de la direction de déplacement (pour bien voir les dérapages)
  let target = st.psi; if (v > 4 && st.vx > 0) target = st.psi + angDiff(Math.atan2(wx, wz), st.psi) * 0.35;
  if (!cs.initialized) { cs.camPsi = st.psi; cs.initialized = true; cs.camPos.set(st.x - sn * 8, stat.yS + 3, st.z - cn * 8); }
  cs.camPsi += angDiff(target, cs.camPsi) * (1 - Math.exp(-dt * 5));
  const ym = stat.yS;
  let fov = 62 + Math.min(18, v * 0.22);
  const gl = Math.sin(cs.camPsi), gc = Math.cos(cs.camPsi);
  const mode = cs.mode;
  model.setCockpit(mode === 1);
  if (mode === 0 || mode === 3) {
    const far = mode === 3 ? 1.9 : 1;
    const d = (6.2 + sp.length * 0.25 + Math.min(3, v * 0.03)) * far, h = (1.9 + sp.height * 0.35 + v * 0.008) * (mode === 3 ? 1.6 : 1);
    const px = st.x - gl * d, pz = st.z - gc * d, py = Math.max(data.landY(px, pz) + 0.8, ym + h);
    const k = 1 - Math.exp(-dt * 9); cs.camPos.x += (px - cs.camPos.x) * k; cs.camPos.z += (pz - cs.camPos.z) * k; cs.camPos.y += (py - cs.camPos.y) * (1 - Math.exp(-dt * 6));
    cam.position.copy(cs.camPos); cam.lookAt(st.x + sn * 3 + gl * 2, ym + sp.height * 0.7, st.z + cn * 3 + gc * 2);
  } else {
    const local = mode === 1 ? model.eye : model.hoodCam;
    camTmp.copy(local).applyMatrix4(model.pivot.matrixWorld);
    cam.position.copy(camTmp);
    camTmp.set(local.x, local.y - 0.03, local.z + 10).applyMatrix4(model.pivot.matrixWorld); cam.lookAt(camTmp);
    fov += 6;
  }
  if (cs.shake > 0) { cam.position.x += (Math.random() - 0.5) * cs.shake * 0.5; cam.position.y += (Math.random() - 0.5) * cs.shake * 0.4; cs.shake = Math.max(0, cs.shake - dt * 2.5); }
  cs.fov += (fov - cs.fov) * (1 - Math.exp(-dt * 3)); if (Math.abs(cam.fov - cs.fov) > 0.05) { cam.fov = cs.fov; cam.updateProjectionMatrix(); }
}

// ------------------------------------------------------------------ boucle principale
let last = performance.now(), acc = 0, fpsAcc = 0, fpsN = 0, fpsShown = 0, slowT = 0, hudT = 0, miniT = 0, placeT = 0, effectsReady = false;
function currentEnv() {
  const s = data.surface(st.x, st.z, stat.surface);
  const sn = Math.sin(st.psi), cn = Math.cos(st.psi), hw = spec.wheelbase / 2 + 0.3;
  const yF = data.landY(st.x + sn * hw, st.z + cn * hw), yR = data.landY(st.x - sn * hw, st.z - cn * hw);
  stat.slope = clamp((yF - yR) / (2 * hw), -0.3, 0.3);
  stat.offroad = s.kind === 'herbe';
  return { grip: s.grip, rr: s.rr, slope: stat.slope };
}
function update(dt, now) {
  if (!effectsReady) { initEffects(); effectsReady = true; }
  // heure du jeu
  todTimer -= dt; if (todTimer <= 0) { todTimer = 1; world.setTimeOfDay(currentTod()); if (!flags.lightsManual) flags.lights = world.night > 0.45; }
  if (!typing && !paused) gatherControls(dt); else { ctl.th = 0; ctl.br = 0.2; ctl.hb = 0; ctl.horn = false; }
  if (paused) { /* le jeu continue (multijoueur) : voiture au point mort */ ctl.th = 0; ctl.br = 0.4; }
  audio.horn(ctl.horn);
  // physique à pas fixe
  const env = currentEnv(); acc += dt; let n = 0; const H = 1 / 120;
  const inp = { th: ctl.th, br: ctl.br, steer: ctl.steer, hb: ctl.hb, reverse: ctl.reverse, manual: !flags.auto, shiftUp, shiftDown, tc: flags.tc, abs: flags.abs };
  while (acc >= H && n < 14) {
    P.step(st, spec, inp, H, env); inp.shiftUp = inp.shiftDown = false;
    collideStatic(H); acc -= H; n++;
  }
  if (n >= 14) acc = 0; shiftUp = shiftDown = false;
  collideCars(dt);
  if (stat.collided > 0) stat.collided -= dt;
  if (!isFinite(st.x + st.z + st.vx + st.vy + st.r)) { resetOnRoad(); }
  // assiette sur le relief
  const sp = spec, sn = Math.sin(st.psi), cn = Math.cos(st.psi), hw = sp.wheelbase / 2, ht = sp.track / 2;
  const yF = data.landY(st.x + sn * hw, st.z + cn * hw), yR = data.landY(st.x - sn * hw, st.z - cn * hw), yL = data.landY(st.x + cn * ht, st.z - sn * ht), yRt = data.landY(st.x - cn * ht, st.z + sn * ht);
  const yT = (yF + yR + yL + yRt) / 4; stat.yS += (yT - stat.yS) * (1 - Math.exp(-dt * 25));
  stat.tilt.p += (-Math.atan2(yF - yR, 2 * hw) - stat.tilt.p) * (1 - Math.exp(-dt * 15)); stat.tilt.r += (Math.atan2(yL - yRt, 2 * ht) - stat.tilt.r) * (1 - Math.exp(-dt * 15));
  model.root.position.set(st.x, stat.yS, st.z); model.root.rotation.set(stat.tilt.p, st.psi, stat.tilt.r, 'YXZ'); model.root.updateMatrixWorld(true);
  poseCar(model, st, { lights: flags.lights, brake: ctl.br > 0.1 || ctl.hb > 0.5, reverse: st.gear === -1, night: world.night > 0.5 });
  model.pivot.updateMatrixWorld(true);
  updateDrift(dt); updateRace(now, dt); updateEffects(dt);
  updateCamera(dt);
  updateRemotes(dt, now);
  updateReflection(dt);
  world.update(cam.position, { x: st.x, y: stat.yS, z: st.z }, dt);
  // réseau
  sendState(false); net.tickPing();
  // son
  const slip = clamp(Math.max(Math.abs(st.slipR) - 0.1, Math.abs(st.slipF) - 0.14, st.wheelSpin * 0.6, st.locked ? 0.6 : 0) * 2.6, 0, 1) * (Math.hypot(st.vx, st.vy) > 3 ? 1 : 0) * (stat.offroad ? 0.2 : 1);
  audio.update(st.rpm, st.throttle, Math.hypot(st.vx, st.vy), slip, stat.offroad, false);
  // HUD
  hudT -= dt; miniT -= dt;
  drawSpeedo($('speedo'), { kmh: Math.abs(st.vx) * 3.6, rpm: st.rpm, gear: st.shiftT > 0 && st.gear > 0 ? st.gear : st.gear, shiftT: st.shiftT, auto: flags.auto, spec, tc: flags.tc, abs: flags.abs, lights: flags.lights, hb: ctl.hb > 0.5, limiter: st.limiterOn && st.throttle > 0.9 }, dt);
  if (miniT <= 0) { miniT = 1 / 24; minimap.draw($('mini'), { x: st.x, z: st.z, psi: st.psi }, miniOthers(), race.active && race.def ? { path: race.pathArr, cps: race.def.cps, next: race.next } : null, data.pois); }
  placeT -= dt; if (placeT <= 0) { placeT = 0.5; updatePlace(); }
  if (hudT <= 0) { hudT = 0.5; if (!$('players').hidden) renderPlayers(); }
  if (!$('bigmap').hidden) drawBig();
}
function miniOthers() { const a = []; for (const r of remotes.values()) if (r.model && r.model.root.visible) a.push({ x: r.st.x, z: r.st.z, name: r.name, color: r.color }); return a; }
function updatePlace() {
  const a = data.poiById.mairie_alv, b = data.poiById.palais;
  const da = Math.hypot(st.x - a.x, st.z - a.z), db = Math.hypot(st.x - b.x, st.z - b.z);
  const campus = data.poiById.iut, dc = Math.hypot(st.x - campus.x, st.z - campus.z);
  $('town').textContent = db < 2300 && db < da ? 'Annecy' : (dc < 700 ? 'Annecy-le-Vieux · Campus USMB' : 'Annecy-le-Vieux');
  const nm = data.streetName(st.x, st.z); $('street').textContent = (nm || '') + (stat.surface.kind === 'herbe' ? ' · hors route' : '');
  $('place').style.visibility = 'visible';
  let near = null, nd = 1e9; for (const p of data.pois) { const d = Math.hypot(st.x - p.x, st.z - p.z); if (d < nd) { nd = d; near = p; } }
  if (near && nd < 160) $('street').textContent = (nm ? nm + ' · ' : '') + near.name;
}
function frame(t) {
  requestAnimationFrame(frame);
  const dt = clamp((t - last) / 1000, 0, 0.1); last = t;
  fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { fpsShown = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; $('fps').textContent = settings.fps ? fpsShown + ' im/s' : ''; autoQuality(dt, fpsShown); }
  try {
    if (mode === 'menu') showroom.update(dt, innerWidth, innerHeight);
    else if (mode === 'play') { update(dt, t); if (post && post.enabled) post.render(dt); else renderer.render(world.scene, cam); }
  } catch (e) { console.error(e); if (!window.__lastErr || performance.now() - window.__lastErr > 2000) { window.__lastErr = performance.now(); } throw e; }
}
function autoQuality(dt, fps) {
  if (mode !== 'play' || paused || !world) return;
  if (fps < 24) slowT += 0.5; else slowT = Math.max(0, slowT - 0.5);
  if (slowT >= 5) { slowT = 0; const order = ['high', 'medium', 'low'], i = order.indexOf(settings.quality); if (i >= 0 && i < order.length - 1) { setQuality(order[i + 1]); notice('Qualité réduite automatiquement (' + QUALITY[order[i + 1]].name + ') pour garder la fluidité', 3500); } }
}
function applyPost() { if (post) post.setMode(settings.quality === 'high' ? 'high' : settings.quality === 'medium' ? 'medium' : 'off'); }
function setQuality(q) { settings.quality = q; saveSettings(); if (world) { world.setQuality(q); applyPost(); } }
// reflets dynamiques : le décor est rendu dans une cubemap autour de la voiture, filtrée par PMREM pour le vernis, les vitres et les jantes
function updateReflection(dt) {
  if (!settings.reflect && settings.quality === 'low') return;
  reflT -= dt; if (reflT > 0) return; reflT = settings.quality === 'high' ? 0.3 : 0.9;
  const vis = model.root.visible; model.root.visible = false; const sm = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
  const rx = st.x, rz = st.z; cubeCam.position.set(rx, stat.yS + 1.3, rz); cubeCam.update(renderer, world.scene);
  renderer.shadowMap.autoUpdate = sm; model.root.visible = vis;
  const old = reflRT; reflRT = pmrem.fromCubemap(cubeRT.texture); model.setEnv(reflRT.texture); if (old) old.dispose();
  for (const r of remotes.values()) if (r.model) r.model.setEnv(reflRT.texture);
}
requestAnimationFrame(frame);
// accès de débogage / tests automatisés
window.__annecy = { get st() { return st; }, get spec() { return spec; }, get race() { return race; }, get remotes() { return remotes; }, get data() { return data; }, get world() { return world; }, get stat() { return stat; }, get drift() { return drift; }, get net() { return net; }, get flags() { return flags; }, get ctl() { return ctl; }, get mode() { return mode; }, placeCar: (x, z, p) => placeCar(x, z, p), teleport, keys, settings, setQuality: q => setQuality(q), get post() { return post; }, get cam() { return cam; },
  tick(dt, n = 1, render = false) { for (let i = 0; i < n; i++) { update(dt, performance.now()); } if (render) { if (post && post.enabled) post.render(dt); else renderer.render(world.scene, cam); } } };

// ------------------------------------------------------------------ cartes
function toggleMap() {
  const bm = $('bigmap'); bm.hidden = !bm.hidden;
  if (!bm.hidden) { if (!bigBase) { bigBase = document.createElement('canvas'); minimap.bigMap(bigBase); } $('bigmapcv').width = bigBase.width; $('bigmapcv').height = bigBase.height; drawBig(); }
}
function drawBig() { minimap.drawBigOverlay($('bigmapcv'), bigBase, { x: st.x, z: st.z, psi: st.psi }, miniOthers(), data.pois, race.active && race.def ? { path: race.pathArr } : null); }
$('bigmapcv').addEventListener('click', e => {
  if (race.active && race.state !== 'end') { notice('Impossible de se téléporter pendant une course', 2500); return; }
  const [x, z] = minimap.bigToWorld($('bigmapcv'), e); const s = data.snapToRoad(x, z, st.psi); placeCar(s.x, s.z, s.psi); toggleMap(); notice('📍 Téléportation', 1500);
});

// ------------------------------------------------------------------ joueurs (Tab)
function renderPlayers() {
  const rows = [{ id: myId, name: settings.name, car: settings.car, ds: drift.total, race: race.active && race.def ? race.def.id : '', me: true }, ...roster.filter(p => p.id !== myId)];
  rows.sort((a, b) => (b.ds || 0) - (a.ds || 0));
  $('players').innerHTML = `<table><tr><th>Pilote</th><th>Voiture</th><th>Score de drift</th><th>Course</th></tr>${rows.map(p => `<tr class="${p.me ? 'me' : ''}"><td>${esc(p.me ? settings.name : p.name)}${p.me ? ' (toi)' : ''}</td><td>${esc(P.CARS[p.car] ? P.CARS[p.car].name : p.car)}</td><td>${Math.round(p.ds || 0)}</td><td>${p.race ? esc((raceDef(p.race) || {}).name || p.race) : '—'}</td></tr>`).join('')}</table><small style="color:#93a3c4">Ping serveur : ${net.ping} ms · ${rows.length} joueur(s)</small>`;
}

// ------------------------------------------------------------------ panneau (Échap)
let currentTab = 'courses';
function togglePanel(force) {
  const open = force === undefined ? $('panel').hidden : force;
  $('panel').hidden = !open; paused = open; if (open) { keys.clear(); renderTab(currentTab); }
}
function showTab(t) { currentTab = t; document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); document.querySelectorAll('.tab').forEach(s => { s.hidden = s.id !== 'tab-' + t; }); renderTab(t); }
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
$('btn-resume').onclick = () => togglePanel(false);
$('btn-changecar').onclick = () => { backToMenu(); };
function renderTab(t) {
  if (t !== currentTab) return;
  const el = $('tab-' + t);
  if (t === 'courses') {
    const openIds = new Set(roster.filter(p => p.race).map(p => p.race));
    el.innerHTML = `<p style="color:#93a3c4;margin-top:0">Les courses suivent le <b>vrai réseau routier</b> : l'itinéraire est calculé dans le graphe OpenStreetMap, les points de passage sont orange sur la carte. Un temps par voiture est enregistré par le serveur.</p>` +
      data.races.map(r => {
        const best = records[r.id] && records[r.id][settings.car] ? records[r.id][settings.car][0] : null;
        const inRace = race.active && race.def && race.def.id === r.id;
        return `<div class="race"><div class="info"><b>${esc(r.name)}</b> <span class="stars">${'★'.repeat(r.diff)}${'☆'.repeat(3 - r.diff)}</span><small>${esc(r.desc)} · ${(r.len / 1000).toFixed(1)} km · ${r.cps.length} points · temps de référence ${fmtT(r.par)}</small>${best ? `<small>Meilleur temps (${esc(P.CARS[settings.car].name)}) : <b>${fmtT(best.t)}</b> par ${esc(best.n)}</small>` : ''}${openIds.has(r.id) ? '<span class="open">● inscriptions ouvertes</span>' : ''}</div>${inRace ? `<button class="btn" data-quit="1">Quitter</button>` : `<button class="btn pri" data-race="${r.id}">${openIds.has(r.id) ? 'Rejoindre' : 'Lancer'}</button>`}</div>`;
      }).join('');
    el.querySelectorAll('[data-race]').forEach(b => b.onclick = () => { net.send({ t: 'rc.open', race: b.dataset.race }); togglePanel(false); });
    el.querySelectorAll('[data-quit]').forEach(b => b.onclick = () => { net.send({ t: 'rc.quit' }); clearRace(); togglePanel(false); });
  } else if (t === 'lieux') {
    const groups = [['campus', 'Campus d\'Annecy-le-Vieux'], ['ville', 'Annecy-le-Vieux · Annecy'], ['histoire', 'Vieille ville & patrimoine'], ['lac', 'Lac & jardins']];
    el.innerHTML = `<p style="color:#93a3c4;margin-top:0">Téléportation vers un lieu (désactivée pendant une course). Tu peux aussi cliquer sur la carte (M).</p>` + groups.map(([k, n]) => `<h2>${n}</h2><div class="poigrid">${data.pois.filter(p => p.kind === k).map(p => `<button class="poibtn" data-poi="${p.id}"><b>${esc(p.name)}</b><small>altitude ${Math.round(p.y + data.meta.waterLevel)} m</small></button>`).join('')}</div>`).join('');
    el.querySelectorAll('[data-poi]').forEach(b => b.onclick = () => teleport(b.dataset.poi));
  } else if (t === 'reglages') {
    const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, n]) => `<option value="${k}"${k === v ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
    el.innerHTML = `
      <div class="row"><label>Qualité graphique</label>${sel('s-q', Object.entries(QUALITY).map(([k, v]) => [k, v.name]), settings.quality)}<small style="color:#93a3c4">la résolution du sol s'applique au prochain chargement</small></div>
      <div class="row"><label>Volume</label><input type="range" id="s-vol" min="0" max="1" step="0.05" value="${settings.volume}"></div>
      <div class="row"><label>Boîte de vitesses</label>${sel('s-auto', [['1', 'Automatique'], ['0', 'Manuelle (E / F)']], flags.auto ? '1' : '0')}</div>
      <div class="row"><label>Anti-patinage (T)</label>${sel('s-tc', [['1', 'Activé'], ['0', 'Désactivé']], flags.tc ? '1' : '0')}</div>
      <div class="row"><label>ABS (B)</label>${sel('s-abs', [['1', 'Activé'], ['0', 'Désactivé']], flags.abs ? '1' : '0')}</div>
      <div class="row"><label>Caméra (C)</label>${sel('s-cam', [['0', 'Poursuite'], ['1', 'Habitacle'], ['2', 'Capot'], ['3', 'Vue éloignée']], String(cs.mode))}</div>
      <div class="row"><label>Heure de la journée</label><span>cycle accéléré partagé entre joueurs ; tape <span class="chip">/heure 22</span> dans le chat pour régler l'heure de tout le monde</span></div>
      <div class="row"><label>Afficher les images/s (F3)</label>${sel('s-fps', [['1', 'Oui'], ['0', 'Non']], settings.fps ? '1' : '0')}</div>`;
    $('s-q').onchange = e => setQuality(e.target.value); $('s-vol').oninput = e => { settings.volume = +e.target.value; audio.setVolume(settings.volume); saveSettings(); };
    $('s-auto').onchange = e => { flags.auto = e.target.value === '1'; settings.auto = flags.auto; saveSettings(); }; $('s-tc').onchange = e => { flags.tc = e.target.value === '1'; settings.tc = flags.tc; saveSettings(); };
    $('s-abs').onchange = e => { flags.abs = e.target.value === '1'; settings.abs = flags.abs; saveSettings(); }; $('s-cam').onchange = e => { cs.mode = +e.target.value; settings.cam = cs.mode; saveSettings(); };
    $('s-fps').onchange = e => { settings.fps = e.target.value === '1'; saveSettings(); };
  } else if (t === 'records') {
    el.className = 'tab rec';
    el.innerHTML = data.races.map(r => {
      const byCar = records[r.id] || {}; const rows = P.ORDER.filter(c => byCar[c] && byCar[c].length).map(c => `<tr><td>${esc(P.CARS[c].name)}</td><td>${byCar[c].map((e, i) => `<span class="chip">${i + 1}. ${fmtT(e.t)} ${esc(e.n)}</span>`).join('')}</td></tr>`).join('');
      return `<h2>${esc(r.name)} — ${(r.len / 1000).toFixed(1)} km</h2><table>${rows || '<tr><td style="color:#93a3c4">Aucun temps pour l\'instant</td></tr>'}</table>`;
    }).join('');
  } else if (t === 'aide') {
    el.className = 'tab aide';
    el.innerHTML = `<table>
      <tr><td>Z / W / ↑</td><td>Accélérer</td></tr><tr><td>S / ↓</td><td>Freiner ; à l'arrêt : marche arrière</td></tr><tr><td>Q D / A D / ← →</td><td>Tourner</td></tr>
      <tr><td>Espace</td><td>Frein à main (lance les dérapages, score de drift)</td></tr><tr><td>H</td><td>Klaxon</td></tr><tr><td>L</td><td>Phares (automatiques la nuit tant que tu n'y touches pas)</td></tr>
      <tr><td>C</td><td>Changer de caméra (poursuite, habitacle, capot, éloignée)</td></tr><tr><td>R</td><td>Remise sur la route la plus proche</td></tr><tr><td>M</td><td>Grande carte (clic = téléportation)</td></tr>
      <tr><td>G / E / F</td><td>Boîte manuelle / monter / rétrograder</td></tr><tr><td>T / B</td><td>Anti-patinage / ABS on-off</td></tr><tr><td>J</td><td>Rejoindre ou démarrer une course ouverte</td></tr>
      <tr><td>Entrée</td><td>Chat (<span class="chip">/heure 22</span> pour changer l'heure)</td></tr><tr><td>Tab</td><td>Liste des joueurs</td></tr><tr><td>Échap</td><td>Ce menu (le jeu continue pour les autres joueurs)</td></tr>
      <tr><td>Manette</td><td>Stick : direction · RT/LT : gaz/frein · A : frein à main · B : klaxon · Y : phares · LB/RB : rapports · Back : retour route</td></tr></table>
      <p style="color:#93a3c4">Carte : © contributeurs OpenStreetMap (ODbL) · altitudes EU-DEM / OpenTopoData · Three.js (MIT).</p>`;
  }
  if (t !== 'records' && t !== 'aide') el.className = 'tab';
}
addEventListener('keydown', e => { if (e.code === 'Escape' && mode === 'play' && !typing && !$('bigmap').hidden) { } });
