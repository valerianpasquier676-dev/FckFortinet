// Client Tower Defense : réseau, interpolation, prédiction locale, entrées, caméra, boucle de rendu.
import * as THREE from 'three';
import { createGfx, QUALITY } from './gfx.js';
import { buildTerrain } from './terrain.js';
import { buildCastle } from './castle.js';
import { UnitRenderer } from './models.js';
import { FX } from './fx.js';
import { loadLibrary } from './assets.js';
import { Crowd, newState } from './crowd.js';
import { applyProps } from './props.js';
import { CheatFX } from './cheat.js';
import * as A from './audio.js';
import * as UI from './ui.js';
import { lerp, lerpAngle, clamp, smooth } from './util.js';

const T = window.TD;
const $ = UI.$;
const TICK_MS = 1000 / T.TICK;

// ------------------------------------------------------------------ détection appareil / qualité
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window && innerWidth < 1100;
const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
let qKey = localStorage.getItem('td_q');
if (!QUALITY[qKey]) qKey = (isTouch || isMobileUA) ? 'low' : ((navigator.hardwareConcurrency || 4) >= 8 ? 'high' : 'medium');
$('quality').value = qKey; $('qsel').value = qKey;
$('quality').onchange = () => { localStorage.setItem('td_q', $('quality').value); location.reload(); };
$('qsel').onchange = () => { qKey = $('qsel').value; localStorage.setItem('td_q', qKey); gfx.applyQuality(qKey); unitsR.setShadows(!!gfx.Q.unitShadow); if (lib && lib.ok) lib.setShadows(!!gfx.Q.unitShadow); targetPR = Math.min(devicePixelRatio || 1, gfx.Q.pr); gfx.setPR(targetPR); fx.setViewport(innerHeight * gfx.pr, gfx.camera.fov); };
$('name').value = localStorage.getItem('td_name') || '';

// ------------------------------------------------------------------ état client
const S = {
  ph: 0, wave: 0, er: 0, pt: 0, g: [6000, 6000, 0, 0, 0, 20, 3600, 0, 0, 0], w: new Array(24).fill(2000), wm: [2000, 3000],
  players: new Map(), roster: new Map(), up: { dmg: 0, rate: 0, hp: 0, fire: 0, balist: 0, cata: 0, horse: 0 }, team: { walls: 0, keep: 0, pop: 0 },
  gates: [], engines: [], samy: false, save: null, me: null, myId: 0, host: false, mapUnits: [], mapPlayers: [], colors: ['#ff5d5d', '#ffb347', '#ffe14d', '#7be36b', '#4fd6c8', '#5aa7ff', '#a58bff', '#ff7ad9'], inGame: false,
};
const colorOf = i => S.colors[i % S.colors.length];
let ws = null, welcomed = false, snaps = [], clockOff = null, pingMs = 0, evQueue = [];
const ustate = new Map(), pstate = new Map(), corpses = [], floaters = [];
let diffs = null, lastSnapRaw = null;

// ------------------------------------------------------------------ rendu : initialisation
const canvas = $('gl'), hud = $('hud'), hctx = hud.getContext('2d');
let gfx, terrain, castle, unitsR, fx, targetPR = 1;
try {
  gfx = createGfx(canvas, qKey);
  terrain = buildTerrain(gfx.scene, gfx.Q);
  castle = buildCastle(gfx.scene, gfx.Q);
  unitsR = new UnitRenderer(gfx.scene, gfx.Q);
  fx = new FX(gfx, gfx.Q);
  targetPR = gfx.pr;
} catch (e) {
  console.error(e);
  $('msg').textContent = 'WebGL indisponible ou erreur : ' + e.message;
  $('join').disabled = true;
  throw e;
}
const scene = gfx.scene, camera = gfx.camera;
let lib = null;
const crowd = new Crowd(unitsR, null, scene);
const cheatFX = new CheatFX(scene, gfx, fx);
$('join').disabled = true; $('msg').textContent = 'Chargement des modèles 3D…';
loadLibrary(scene, gfx.Q, p => { $('msg').textContent = 'Chargement des modèles 3D… ' + Math.round(p * 100) + ' %'; }).then(l => {
  lib = l; crowd.lib = l; $('join').disabled = false;
  $('msg').textContent = l.ok ? '' : 'Modèles 3D indisponibles : modèles intégrés utilisés.';
  if (l.ok) { l.setShadows(!!gfx.Q.unitShadow); applyProps(scene, terrain, castle, gfx.Q); }
});
fx.setViewport(innerHeight * gfx.pr, camera.fov);

function resizeAll() {
  if (innerWidth < 2 || innerHeight < 2) return;
  gfx.resize();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  hud.width = Math.floor(innerWidth * dpr); hud.height = Math.floor(innerHeight * dpr);
  hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  fx.setViewport(innerHeight * gfx.pr, camera.fov);
}
addEventListener('resize', resizeAll); resizeAll();

// tracé de visée (trajectoire parabolique + zone d'impact)
const TRN = 44;
const trajGeo = new THREE.BufferGeometry(); trajGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRN * 3), 3));
const trajMat = new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.85, depthTest: false, fog: false });
const traj = new THREE.Line(trajGeo, trajMat); traj.frustumCulled = false; traj.renderOrder = 10; traj.visible = false; scene.add(traj);
const impact = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide, fog: false }));
impact.renderOrder = 10; impact.visible = false; scene.add(impact);
const impactFill = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff8030, transparent: true, opacity: 0.18, depthTest: false, side: THREE.DoubleSide, fog: false }));
impactFill.renderOrder = 9; impactFill.visible = false; scene.add(impactFill);
const aimDot = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.8, fog: false }));
aimDot.renderOrder = 11; aimDot.visible = false; scene.add(aimDot);

// ------------------------------------------------------------------ réseau
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function connect() {
  const name = ($('name').value || '').trim() || 'Héros';
  localStorage.setItem('td_name', name);
  $('msg').textContent = 'Connexion…'; $('join').disabled = true;
  ws = new WebSocket(`ws://${location.host}`);
  ws.onopen = () => send({ t: 'join', name });
  ws.onmessage = e => onMsg(JSON.parse(e.data));
  ws.onerror = () => fail('Impossible de joindre le serveur.');
  ws.onclose = () => { if (welcomed) fail('Connexion perdue. Recharge la page.'); else fail('Connexion fermée.'); };
}
function fail(t) { UI.screen('menu'); $('join').disabled = false; $('msg').textContent = t; welcomed = false; S.inGame = false; }

function onMsg(m) {
  switch (m.t) {
    case 's': return onSnap(m);
    case 'welcome':
      S.myId = m.id; S.host = m.host; S.cheat = !!m.cheat; S.samy = !!m.samy; if (m.colors) S.colors = m.colors; diffs = m.cfg.diffs; welcomed = true;
      UI.screen(m.phase === 0 ? 'lobby' : 'game'); S.inGame = m.phase !== 0;
      if (S.inGame) startGameUI(false);
      break;
    case 'lobby': {
      S.roster.clear(); for (const p of m.players) S.roster.set(p.id, p);
      const meP = S.roster.get(S.myId); if (meP) S.host = !!meP.h;
      S.best = m.best; S.save = m.save;
      if (m.phase === 0 && S.inGame) { S.inGame = false; UI.screen('lobby'); resetWorldState(); }
      if (!S.inGame) UI.renderLobby(m, S.myId, S.host, diffs);
      break;
    }
    case 'start': S.inGame = true; resetWorldState(); UI.screen('game'); startGameUI(true); break;
    case 'me': S.up = m.up; S.team = m.team; break;
    case 'invite': pendingInvite = { from: m.from, name: m.name }; UI.showInvite(m.name, true); A.play('click'); setTimeout(() => { if (pendingInvite && pendingInvite.from === m.from) { pendingInvite = null; UI.showInvite('', false); } }, 30000); break;
    case 'toast': UI.toast(m.m); A.play('deny'); break;
    case 'over': S.inGame = true; UI.showOver(m, S.host, colorOf); UI.screen('over'); A.play('defeat'); $('over').classList.remove('hidden'); break;
    case 'pong': pingMs = Math.round(performance.now() - m.c); $('ping').textContent = pingMs + ' ms'; break;
    case 'full': fail('Partie pleine (8 joueurs max).'); break;
    default: break;
  }
}
setInterval(() => send({ t: 'ping', c: performance.now() }), 2000);

function startGameUI(announce) {
  $('cheatbox').classList.toggle('hidden', !S.cheat || isTouch);
  $('over').classList.add('hidden');
  if (isTouch) $('touch').classList.remove('hidden');
  if (announce) UI.center('DÉFENDEZ LA FORTERESSE', 'Achetez des améliorations (B) avant la première vague');
  yaw = Math.PI; pitch = 0.32;
  A.initAudio();
  const ah = $('aimhint'); ah.textContent = isTouch ? 'Joystick : bouger · ⚔ : attaquer · ✦ : spécial · ⤒ : sauter · ✋ : utiliser · 🛒 : boutique' : 'ZQSD/WASD bouger · Espace sauter · clic attaquer · 1-5 rôle · V spécial · F G H invoquer · E réparer · R utiliser (engins/portes) · B boutique'; ah.classList.remove('hidden'); setTimeout(() => ah.classList.add('hidden'), 30000);
}
function resetWorldState() {
  ustate.clear(); pstate.clear(); corpses.length = 0; floaters.length = 0; snaps = []; evQueue = []; clockOff = null; meP.init = false;
  S.up = { dmg: 0, rate: 0, hp: 0, fire: 0, balist: 0, cata: 0, horse: 0 }; S.team = { walls: 0, keep: 0, pop: 0 };
  fx.setZones([]);
}

// snapshot reçu : indexation et file d'événements
function onSnap(m) {
  const now = performance.now(), sT = m.k * TICK_MS;
  if (snaps.length && m.k < snaps[snaps.length - 1].k - 60) { snaps = []; clockOff = null; evQueue = []; }
  const v = now - sT;
  if (clockOff === null || v < clockOff) clockOff = v; else clockOff += (v - clockOff) * 0.015;
  const s = { k: m.k, sT, m, pMap: new Map(), uMap: new Map(), jMap: new Map() };
  for (const p of m.p) s.pMap.set(p[0], p);
  for (const u of m.u) s.uMap.set(u[0], u);
  for (const j of m.j) s.jMap.set(j[0], j);
  snaps.push(s); if (snaps.length > 14) snaps.shift();
  for (const e of m.ev) evQueue.push([sT, e]);
  // état global immédiat
  S.samy = !!m.sm; $('samybox').classList.toggle('hidden', !(S.samy && !S.cheat && S.inGame));
  S.gates = (m.gt || []).map(v => ({ open: (v >> 2) / 100, locked: !!(v & 2) })); S.engines = m.en || [];
  S.ph = m.ph; S.wave = m.wv; S.er = m.er; S.pt = m.pt; S.g = m.g; S.w = m.w; S.wm = m.wm; lastSnapRaw = m;
  const p = s.pMap.get(S.myId);
  for (const a of m.p) {
    let q = S.players.get(a[0]); if (!q) S.players.set(a[0], q = {});
    const r = S.roster.get(a[0]);
    q.id = a[0]; q.name = r ? r.n : '?'; q.color = r ? r.c : 0; q.hp = a[5]; q.maxhp = a[6]; q.role = a[7]; q.alive = !!(a[8] & 1); q.gold = a[9]; q.spCd = a[10] / 10; q.cd = a[11] / 10; q.kills = a[13]; q.resp = a[14] / 10; q.ready = !!a[15]; q.scd = [a[16] / 10, a[17] / 10, a[18] / 10]; q.duel = a[19] || 0; q.duelWins = a[20] || 0;
  }
  for (const id of [...S.players.keys()]) if (!s.pMap.has(id)) { S.players.delete(id); pstate.delete(id); }
  S.me = S.players.get(S.myId) || null;
  if (!welcomed || !S.inGame) return;
}

// ------------------------------------------------------------------ entrées
const keys = new Set();
let yaw = Math.PI, pitch = 0.32, camMode = isTouch ? 'top' : 'tp', zoom = isTouch ? 1.2 : 1;
let mouseX = innerWidth / 2, mouseY = innerHeight / 2, mouseDown = false, locked = false, rmb = false;
let boomArm = 0, pendingInvite = null;
let spCount = 0, jumpCount = 0, jumpReq = false, repHold = false, tFire = false, scoreOpen = false, joy = { x: 0, y: 0, id: null };
const kdown = e => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') && !S.inGame) return;
  const c = e.code;
  if (c === 'Enter' && !S.inGame && welcomed && S.host) { startMatch(); return; }
  if (!S.inGame) return;
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(c)) e.preventDefault();
  if (e.repeat) { keys.add(c); return; }
  keys.add(c);
  const digit = /^(Digit|Numpad)([1-5])$/.exec(c);
  if (digit) setRole(+digit[2] - 1);
  else if (c === 'Space') { jumpCount++; jumpReq = true; }
  else if (c === 'KeyQ' || c === 'KeyV') special();
  else if (c === 'KeyR') send({ t: 'use' });
  else if ((S.cheat || S.samy) && c === 'KeyJ') send({ t: 'cheat', a: 'fly' });
  else if (S.cheat && c === 'KeyP') send({ t: 'cheat', a: 'samy' });
  else if ((S.cheat || S.samy) && c === 'KeyO') { if (performance.now() < boomArm) { boomArm = 0; send({ t: 'cheat', a: 'boom' }); } else { boomArm = performance.now() + 1500; UI.toast('Appuie encore sur O pour te faire exploser !'); } }
  else if (c === 'KeyN') { UI.toggleDuel(); }
  else if (c === 'Backspace' && pendingInvite) { answerInvite(false); }
  else if (S.cheat && c === 'KeyL') send({ t: 'cheat', a: 'ssj' });
  else if (S.cheat && c === 'KeyK') send({ t: 'cheat', a: 'kame' });
  else if (c === 'KeyF') summon(0); else if (c === 'KeyG') summon(1); else if (c === 'KeyH') summon(2);
  else if (c === 'KeyX') ult(); else if (c === 'KeyT') send({ t: 'heal' });
  else if (c === 'KeyC') toggleCam();
  else if (c === 'KeyB') UI.toggleShop();
  else if (e.key && e.key.toLowerCase() === 'm') toggleMute();
  else if (c === 'Tab') { scoreOpen = true; }
  else if (c === 'Enter') { if (pendingInvite) answerInvite(true); else ready(); }
  else if (c === 'Escape') { UI.toggleShop(false); UI.toggleDuel(false); }
};
const kup = e => { keys.delete(e.code); if (e.code === 'Tab') scoreOpen = false; };
addEventListener('keydown', kdown); addEventListener('keyup', kup);
addEventListener('blur', () => { keys.clear(); mouseDown = false; });
canvas.addEventListener('mousedown', e => {
  if (!S.inGame) return;
  A.initAudio();
  if (e.button === 0) { mouseDown = true; if (camMode === 'tp' && !locked && !rmb) tryLock(); } else if (e.button === 2) rmb = true;
});
addEventListener('mouseup', e => { if (e.button === 0) mouseDown = false; if (e.button === 2) rmb = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => {
  mouseX = e.clientX; mouseY = e.clientY;
  if (!S.inGame) return;
  if (locked || (rmb && camMode === 'tp')) { yaw -= e.movementX * 0.0024; pitch = clamp(pitch + e.movementY * 0.002, -0.15, 1.2); }
  if (locked) { mouseX = innerWidth / 2; mouseY = innerHeight / 2; }
});
addEventListener('wheel', e => { if (S.inGame && !UI.isShopOpen()) { zoom = clamp(zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.55, 2.2); } }, { passive: true });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; $('pauseHint').classList.toggle('hidden', locked || camMode !== 'tp' || isTouch || !S.inGame); });
function tryLock() { try { const p = canvas.requestPointerLock && canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* indisponible */ } }
function toggleCam() { camMode = camMode === 'tp' ? 'top' : 'tp'; if (camMode === 'top') { if (document.pointerLockElement) document.exitPointerLock(); yaw = Math.PI; } else { yaw = meP.rot; } $('pauseHint').classList.add('hidden'); UI.toast(camMode === 'tp' ? 'Caméra 3ᵉ personne' : 'Vue de dessus'); }
function setRole(i) { if (i === 4 && !S.up.balist) { UI.toast('Baliste : à débloquer en boutique'); A.play('deny'); return; } send({ t: 'role', r: i }); A.play('click'); }
function special() { spCount++; }
function summon(i) { send({ t: 'summon', k: i }); }
function ult() { send({ t: 'ult' }); }
function ready() { send({ t: 'ready' }); }
function toggleMute() { const m = !A.isMuted(); A.setMuted(m); $('btnMute').textContent = m ? '🔇' : '🔊'; }
function startMatch() { A.initAudio(); send({ t: 'start', diff: $('diff').value }); }
$('join').onclick = () => { A.initAudio(); connect(); };
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') $('join').click(); });
$('start').onclick = startMatch;
$('resume').onclick = () => { A.initAudio(); send({ t: 'start', diff: $('diff').value, resume: true }); };
$('diff').onchange = () => send({ t: 'diff', d: $('diff').value });
$('overBack').onclick = () => send({ t: 'lobby' });

function answerInvite(ok) { if (!pendingInvite) return; send({ t: 'duelAns', from: pendingInvite.from, ok }); pendingInvite = null; UI.showInvite('', false); }
UI.initUI({
  state: () => S, duelInvite: id => { send({ t: 'duelInv', to: id }); UI.toggleDuel(false); }, duelEnd: () => send({ t: 'duelEnd' }), inviteAnswer: answerInvite,
  role: setRole, summon, special, ult, heal: () => send({ t: 'heal' }), ready, camera: toggleCam, mute: toggleMute, colorOf,
  buy: k => { send({ t: 'buy', k }); }, shopOpened: () => { if (document.pointerLockElement) document.exitPointerLock(); }, colorOf2: colorOf,
});
$('btnReady').addEventListener('click', () => {});

// tactile
if (isTouch) {
  const joyEl = $('joyL'), knob = joyEl.querySelector('.knob');
  const jpos = t => { const r = joyEl.getBoundingClientRect(), dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2), d = Math.min(1, Math.hypot(dx, dy) / (r.width / 2)), a = Math.atan2(dy, dx); joy.x = Math.cos(a) * d; joy.y = Math.sin(a) * d; knob.style.transform = `translate(${joy.x * 35}px,${joy.y * 35}px)`; };
  joyEl.addEventListener('touchstart', e => { e.preventDefault(); joy.id = e.changedTouches[0].identifier; jpos(e.changedTouches[0]); A.initAudio(); }, { passive: false });
  joyEl.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === joy.id) jpos(t); }, { passive: false });
  const jend = e => { for (const t of e.changedTouches) if (t.identifier === joy.id) { joy.x = joy.y = 0; joy.id = null; knob.style.transform = ''; } };
  joyEl.addEventListener('touchend', jend); joyEl.addEventListener('touchcancel', jend);
  let lookId = null, lx = 0, ly = 0;
  const lp = $('lookPad');
  lp.addEventListener('touchstart', e => { const t = e.changedTouches[0]; lookId = t.identifier; lx = t.clientX; ly = t.clientY; }, { passive: true });
  lp.addEventListener('touchmove', e => { for (const t of e.changedTouches) if (t.identifier === lookId) { if (camMode === 'tp') { yaw -= (t.clientX - lx) * 0.005; pitch = clamp(pitch + (t.clientY - ly) * 0.004, -0.15, 1.2); } lx = t.clientX; ly = t.clientY; } }, { passive: true });
  lp.addEventListener('touchend', () => { lookId = null; });
  const hold = (id, on, off) => { const el = $(id); el.addEventListener('touchstart', e => { e.preventDefault(); A.initAudio(); on(); }, { passive: false }); el.addEventListener('touchend', e => { e.preventDefault(); off && off(); }, { passive: false }); };
  hold('tAtk', () => { tFire = true; }, () => { tFire = false; });
  hold('tSp', special); hold('tUlt', ult); hold('tJump', () => { jumpCount++; jumpReq = true; }); hold('tUse', () => send({ t: 'use' })); hold('tRep', () => { repHold = true; }, () => { repHold = false; });
  hold('tShop', () => UI.toggleShop());
  hold('tRole', () => { let r = ((S.me ? S.me.role : 0) + 1) % 5; if (r === 4 && !S.up.balist) r = 0; setRole(r); });
}

// ------------------------------------------------------------------ interpolation
const lerpAng = lerpAngle;
let renderT = 0;
function bracket(rt) {
  if (!snaps.length) return null;
  let a = snaps[0], b = snaps[0], f = 0;
  if (rt >= snaps[snaps.length - 1].sT) { a = b = snaps[snaps.length - 1]; }
  else if (rt > snaps[0].sT) {
    for (let i = snaps.length - 1; i > 0; i--) if (snaps[i - 1].sT <= rt) { a = snaps[i - 1]; b = snaps[i]; f = (rt - a.sT) / (b.sT - a.sT); break; }
  }
  return { a, b, f };
}

// ------------------------------------------------------------------ joueur local (prédiction)
const meP = { init: false, fly: false, ssj: false, casting: false, grounded: true, vy: 0, mount: false, x: 0, y: 0, z: 14, rot: 0, vx: 0, vz: 0, hs: 0, role: 0, lastSx: 0, lastSz: 0, lastT: 0, svx: 0, svz: 0 };
const wallAlive = i => S.w[i] > 0;
const CTX = { alive: wallAlive, gate: i => { const g = S.gates[(i / T.GATE_EVERY) | 0]; return !!g && g.open > 0.8; } };
const _v = new THREE.Vector3(), _d = new THREE.Vector3();
let aim = { x: 0, y: 0, z: 0, valid: false }, touchDir = 0;
const pick = [];      // cibles pour la visée {x,y,z,r}

function computeAim() {
  // rayon caméra -> point visé
  const nx = camMode === 'top' || !locked ? (mouseX / innerWidth) * 2 - 1 : 0, ny = camMode === 'top' || !locked ? -(mouseY / innerHeight) * 2 + 1 : 0;
  const usedX = (isTouch || (camMode === 'tp' && locked)) ? 0 : nx, usedY = (isTouch || (camMode === 'tp' && locked)) ? 0 : ny;
  _v.set(usedX, usedY, 0.5).unproject(camera);
  _d.copy(_v).sub(camera.position).normalize();
  const o = camera.position;
  let t = 3, hit = false, tg = 0;
  const maxT = 320;
  let prev = 0;
  for (t = 2; t < maxT; t += t < 40 ? 1.2 : 3) {
    const x = o.x + _d.x * t, y = o.y + _d.y * t, z = o.z + _d.z * t;
    if (y <= T.terrainHeight(x, z) + 0.02) { // affinage
      let lo = prev, hi = t;
      for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2, mx = o.x + _d.x * m, my = o.y + _d.y * m, mz = o.z + _d.z * m; if (my <= T.terrainHeight(mx, mz)) hi = m; else lo = m; }
      tg = hi; hit = true; break;
    }
    prev = t;
  }
  if (!hit) tg = 90;
  let bx = o.x + _d.x * tg, by = o.y + _d.y * tg, bz = o.z + _d.z * tg;
  // cibles : l'ennemi sous le viseur
  let bestS = tg + 6, bi = null;
  for (const c of pick) {
    if (c.team) continue;
    const dx = c.x - o.x, dy = c.y - o.y, dz = c.z - o.z, s = dx * _d.x + dy * _d.y + dz * _d.z;
    if (s < 3 || s > bestS) continue;
    const d2 = dx * dx + dy * dy + dz * dz - s * s, rr = c.r * 1.25 + 0.55;
    if (d2 < rr * rr) { bestS = s; bi = c; }
  }
  if (isTouch) {            // tactile : visée automatique sur l'ennemi le plus proche du joueur (sinon devant soi)
    let bd = 50 * 50; bi = null;
    const minD = meP.role === 3 ? 14 : 0;
    for (const c of pick) {
      if (c.team) continue;
      const d2 = (c.x - meP.x) ** 2 + (c.z - meP.z) ** 2;
      if (d2 < bd && d2 > minD * minD) { bd = d2; bi = c; }
    }
    const [jx, jz] = moveVector(); if (Math.hypot(jx, jz) > 0.25) touchDir = Math.atan2(jx, jz);
    if (!bi) { const k = meP.role === 3 ? 40 : 22; bx = meP.x + Math.sin(touchDir) * k; bz = meP.z + Math.cos(touchDir) * k; by = meP.y + 1; }
  }
  if (bi) { bx = bi.x; by = bi.y; bz = bi.z; }
  aim.x = bx; aim.y = by; aim.z = bz; aim.valid = true; aim.tgt = !!bi;
}

function moveVector() {
  let f = 0, r = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
  if (joy.id !== null) { f = -joy.y; r = joy.x; }
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  let mx = sy * f - cy * r, mz = cy * f + sy * r;
  return [mx, mz];
}

let lastSend = 0, lastIn = '';
function sendInput(now) {
  const [mx, mz] = moveVector();
  const f = (mouseDown || tFire) && !UI.isShopOpen() ? 1 : 0, rep = (keys.has('KeyE') || repHold) ? 1 : 0;
  const o = { t: 'in', mx: +mx.toFixed(2), mz: +mz.toFixed(2), ax: +aim.x.toFixed(1), ay: +aim.y.toFixed(1), az: +aim.z.toFixed(1), f, sp: spCount, rep, as: isTouch ? 1 : 0, jp: jumpCount, ls: ((S.cheat || S.samy) && keys.has(S.cheat ? 'KeyY' : 'KeyK') && !UI.isShopOpen()) ? 1 : 0, fy: meP.fly ? (keys.has('Space') ? 1 : 0) - (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : 0) : 0 };
  const key = JSON.stringify(o);
  if (now - lastSend > 33 && (key !== lastIn || now - lastSend > 200)) { send(o); lastSend = now; lastIn = key; }
  return [mx, mz];
}

// ------------------------------------------------------------------ événements différés
const UL = T.UNIT_LIST;
function worldPos(x, z) { return T.terrainHeight(x, z); }
function handleEvent(e, now) {
  const near = (x, z) => Math.hypot(x - camera.position.x, z - camera.position.z);
  switch (e[0]) {
    case 'd': { // nombre de dégâts
      const x = e[1] / 10, y = e[2] / 10, z = e[3] / 10, amt = e[4], kind = e[5];
      if (floaters.length < 70) floaters.push({ x: x + (Math.random() - 0.5) * 0.8, y, z, t: 0, text: String(amt), kind, vy: 2.5 });
      if (kind === 0) { fx.hitP(x, y - 0.5, z); if (Math.random() < 0.4) fx.bloodP(x, y - 0.5, z, 3); A.play('hit', x, z); }
      else if (kind === 1) A.play('hurt', x, z);
      else if (kind === 2) { fx.hitP(x, y, z, [1, 0.6, 0.3]); if (Math.random() < 0.3) A.play('ram', x, z); }
      if (kind === 1 && e[4] > 0 && S.me && Math.hypot(x - meP.x, z - meP.z) < 2.5) flashDmg();
      break;
    }
    case 'x': { const x = e[1] / 10, y = e[2] / 10, z = e[3] / 10, r = e[4] / 10, k = e[5]; fx.explosion(x, y, z, r, k); A.play('boom', x, z, k === 1 || k === 4); break; }
    case 'k': {
      const type = UL[e[2]], x = e[3] / 10, z = e[4] / 10, rot = e[5] / 100, d = T.UNITS[type];
      corpses.push({ rig: type, x, z, rot, age: 0, w: 0, id: e[1] }); if (corpses.length > 60) corpses.shift();
      { const us = ustate.get(e[1]); corpses[corpses.length - 1].st = us ? us.c : newState(); }
      ustate.delete(e[1]);
      fx.bloodP(x, worldPos(x, z) + 1, z, d.boss ? 18 : 6);
      if (d.boss || type === 'ram') { fx.dustP(x, worldPos(x, z), z, 18, 6, d.boss ? 6 : 4); fx.shake = Math.min(1, fx.shake + 0.5); A.play('wall', x, z); }
      if (type === 'ram') fx.explosion(x, worldPos(x, z) + 1, z, 5, 3);
      A.play('die', x, z);
      break;
    }
    case 's': { // tir / frappe d'un joueur
      const kind = e[1], pid = e[2], x = e[3] / 10, y = e[4] / 10, z = e[5] / 10;
      const ps = pstate.get(pid); if (ps) ps.atkT = 0;
      const rot = ps ? ps.rot : 0;
      if (kind === 0) A.play('bow', x, z);
      else if (kind === 1) { A.play('sword', x, z); fx.slash(x, y + 1.1, z, rot, 1); if (e[7] > 0) A.play('clang', x, z); }
      else if (kind === 2) { A.play('catapult', x, z); fx.dustP(x, y - 1.5, z, 6, 3, 2); fx.smokeP(x, y, z, 1.4, 0.5, 2, 1); if (ps) ps.armKick = 1; }
      else if (kind === 3) A.play('bolt', x, z);
      else if (kind === 4) { A.play('sword', x, z); fx.slash(x, y + 1.6, z, rot, 1.4, 0xffe8b0); }
      else if (kind === 6) { A.play('whirl', x, z); fx.ring(x, y, z, 6, 0.5, 0xfff0c0); fx.slash(x, y + 1, z, rot, 1.8); fx.slash(x, y + 1, z, rot + 2.1, 1.8); fx.slash(x, y + 1, z, rot + 4.2, 1.8); }
      else if (kind === 7) A.play('volley', x, z);
      else if (kind === 8) { A.play('gallop', x, z); fx.ring(x, y, z, 5, 0.6, 0xffe0a0); fx.dustP(x, y, z, 14, 5, 2.4); }
      break;
    }
    case 'm': { const x = e[2] / 10, z = e[3] / 10, y = worldPos(x, z); fx.ring(x, y, z, 5, 0.9, 0x7ab4ff); for (let i = 0; i < 24; i++) fx.spark.emit(x + (Math.random() - 0.5) * 2.5, y, z + (Math.random() - 0.5) * 2.5, 0, 3 + Math.random() * 4, 0, 1.2, 0.3, 0.05, 0.4, 0.7, 1, 1, 0.8, 0.9, 1, 0, -1, 0.2); A.play('summon', x, z); break; }
    case 'w': { const i = e[1], x = e[2] / 10, z = e[3] / 10; fx.explosion(x, 3, z, 8, 3); A.play('wall', x, z); break; }
    case 'wv': UI.center(`VAGUE ${e[1]}`, e[2] ? `⚠ ${e[2]} approche !` : 'Tenez vos positions !'); A.play(e[2] ? 'bossHorn' : 'horn'); if (e[2]) fx.shake = 0.6; break;
    case 'wc': UI.center('VAGUE REPOUSSÉE', `+${e[2]} or pour chaque défenseur — B : boutique`); A.play('win'); break;
    case 'pd': { const x = e[2] / 10, y = e[3] / 10, z = e[4] / 10; fx.bloodP(x, y + 1, z, 10); fx.dustP(x, y, z, 6, 3, 2); if (e[1] === S.myId) { UI.toast('Tu es tombé ! Réapparition bientôt…'); flashDmg(1); } break; }
    case 'pr': if (e[1] === S.myId) { UI.toast('De retour au combat !'); meP.init = false; } break;
    case 'ul': A.play('ult'); fx.shake = 0.8; UI.center('PLUIE DE FEU', ''); break;
    case 'hl': A.play('heal'); fx.ring(0, 1, 0, 60, 1.4, 0xfff0a0); fx.ring(0, 1, 0, 40, 1.1, 0xa0ffb0); for (let i = 0; i < 80; i++) { const a = Math.random() * 6.28, r = Math.random() * 34; fx.spark.emit(Math.cos(a) * r, 0.5, Math.sin(a) * r, 0, 2 + Math.random() * 4, 0, 1.6, 0.35, 0.05, 0.6, 1, 0.5, 1, 1, 1, 0.7, 0, -1, 0.3); } break;
    case 'b': if (e[1] === S.myId) A.play('coin'); break;
    case 'ig': fx.dustP(e[1] / 10, e[2] / 10, e[3] / 10, 2, 1, 0.9); break;
    case 'rp': { const x = e[1] / 10, y = e[2] / 10, z = e[3] / 10; for (let i = 0; i < 4; i++) fx.sparkP(x + (Math.random() - 0.5), y, z + (Math.random() - 0.5), (Math.random() - 0.5) * 3, 2 + Math.random() * 2, (Math.random() - 0.5) * 3, 0.5, 0.15); A.play('repair', x, z); break; }
    case 'ssj': { A.play(e[2] ? 'ssj' : 'click'); fx.shake = 0.9; const ps = pstate.get(e[1]); if (ps) { fx.ring(ps.x, ps.y + 0.2, ps.z, 14, 1.0, 0xffd23a); fx.ring(ps.x, ps.y + 0.2, ps.z, 8, 0.7, 0xfff0a0); if (e[2]) for (let i = 0; i < 70; i++) fx.spark.emit(ps.x + (Math.random() - 0.5), ps.y + Math.random() * 2, ps.z + (Math.random() - 0.5), (Math.random() - 0.5) * 22, 4 + Math.random() * 16, (Math.random() - 0.5) * 22, 0.9, 0.6, 0.05, 1, 0.9, 0.3, 1, 1, 0.6, 0.1, 0, 6, 0.6); } break; }
    case 'kc': A.play('kamecharge'); break;
    case 'kb': A.play('kamebeam'); fx.shake = 1.0; break;
    case 'msg': UI.feed(e[1]); break;
    default: break;
  }
}
let dmgFlash = 0;
function flashDmg(k = 0.6) { dmgFlash = Math.max(dmgFlash, k); $('dmg').style.opacity = String(dmgFlash); }

// ------------------------------------------------------------------ boucle principale
const STRIDE = { gob: 3.6, orc: 3.2, oarch: 3.4, cav: 1.9, ram: 3.3, chief: 2.2, giant: 1.0, sold: 3.4, sarch: 3, knight: 1.9 };
const tintCol = new THREE.Color(), tintLight = new THREE.Color(), whiteC = new THREE.Color(1, 1, 1);
let last = performance.now(), tAcc = 0, hudAcc = 0, miniAcc = 0, fpsAcc = 0, fpsN = 0, camPos = new THREE.Vector3(0, 40, 90), orbit = 0;
let slowT = 0, fastT = 0;
const ambient = { acc: 0 };
const cDay = new THREE.Color(1, 1, 1), partLight = new THREE.Color();
let projList = [];

function frame(now) {
  requestAnimationFrame(frame);
  const dtRaw = Math.min(0.1, (now - last) / 1000); last = now;
  if (innerWidth < 2 || innerHeight < 2) return;
  const dt = dtRaw; tAcc += dt;
  fpsAcc += dtRaw; fpsN++;
  if (fpsAcc > 1) { const fps = fpsN / fpsAcc; $('fps').textContent = Math.round(fps) + ' fps'; adaptQuality(fps); fpsAcc = 0; fpsN = 0; }

  const playing = S.inGame && snaps.length > 0;
  const br = playing || snaps.length ? bracket((now - (clockOff || 0)) - 100) : null;
  renderT = br ? br.a.sT + (br.b.sT - br.a.sT) * br.f : 0;
  // événements dont l'heure est arrivée
  while (evQueue.length && evQueue[0][0] <= renderT + 1) handleEvent(evQueue.shift()[1], now);
  if (evQueue.length > 600) evQueue.splice(0, evQueue.length - 300);

  // --- état de monde commun
  const tod = S.g[6] / 10000, weather = S.g[7];
  let cam;
  const mapUnits = [], mapPlayers = [];
  pick.length = 0;
  const beamList = [], chargeList = [], ssjList = [], laserList = [];
  unitsR.begin();

  if (br) {
    const { a, b, f } = br;
    // joueurs
    crowd.begin();
    for (const pb of b.m.p) {
      const pa = a.pMap.get(pb[0]) || pb, id = pb[0];
      let st = pstate.get(id); if (!st) pstate.set(id, st = { x: pb[1] / 10, z: pb[3] / 10, rot: pb[4] / 100, w: 0, sp: 0, atkT: 9, a: -1, deadT: 0, armAng: 0.9, armKick: 0, lastFl: 0, c: newState() });
      let x = lerp(pa[1], pb[1], f) / 10, y = lerp(pa[2], pb[2], f) / 10, z = lerp(pa[3], pb[3], f) / 10, rot = lerpAng(pa[4] / 100, pb[4] / 100, f);
      const role = pb[7], alive = !!(pb[8] & 1), mounted = !!(pb[8] & 4);
      const cf = { charging: !!(pb[8] & 32), beaming: !!(pb[8] & 64), ssj: !!(pb[8] & 128), fly: !!(pb[8] & 256) };
      let air = !!(pb[8] & 16);
      const isMe = id === S.myId;
      if (isMe) {
        if (!meP.init) { yaw = camMode === 'tp' ? Math.atan2(pb[1], pb[3]) : Math.PI; }
        meP.mount = mounted; meP.fly = cf.fly; meP.ssj = cf.ssj; meP.casting = cf.charging || cf.beaming;
        if (!meP.init || meP.role !== role || !alive || mounted) { meP.x = pb[1] / 10; meP.z = pb[3] / 10; meP.y = pb[2] / 10; meP.rot = pb[4] / 100; meP.hs = pb[12] / 10; meP.vx = meP.vz = 0; meP.vy = 0; meP.grounded = true; meP.init = true; meP.role = role; }
      }
      const mp = { x, y, z, rot, role, alive, id };
      const moved = Math.hypot(x - st.x, z - st.z);
      let px = x, pz = z;
      if (isMe && alive) { px = meP.x; pz = meP.z; y = meP.y; air = !meP.grounded; rot = role === 2 ? meP.rot : (aim.valid ? lerpAng(st.rot, Math.atan2(aim.x - meP.x, aim.z - meP.z), Math.min(1, dt * 20)) : rot); mp.rot = rot; }
      const mv = isMe && alive ? Math.hypot(px - st.x, pz - st.z) : moved;
      st.w += mv * (role === 2 ? 2.0 : role === 3 ? 1.4 : 3.6);
      st.sp += (Math.min(1, mv / Math.max(dt, 0.001) / 3.5) - st.sp) * Math.min(1, dt * 10);
      st.x = px; st.z = pz; st.rot = rot;
      st.atkT += dt; st.a = st.atkT < 0.45 ? st.atkT / 0.45 : -1;
      if (!alive) st.deadT += dt; else st.deadT = 0;
      const cdv = pb[11] / 10;
      if (role === 3) {
        const target = cdv > 0.05 ? -1.25 + 2.15 * smooth(0, 1, 1 - cdv / 3.2) : 0.9;
        st.armAng += (target - st.armAng) * Math.min(1, dt * (target < st.armAng ? 14 : 2.5));
      }
      const col = tintCol.set(colorOf(S.roster.get(id) ? S.roster.get(id).c : 0));
      const cs = st.c;
      if (air && !cs.air) cs.airT = 0; if (!air && cs.air) { fx.dustP(px, y, pz, 5, 2, 1.6); }
      cs.air = air; if (air) cs.airT += dt;
      cs.mAtk = st.a; cs.armAng = st.armAng; cs.ready = cdv <= 0.05;
      const attacking = !!(pb[8] & 2) && alive;
      cs.kT = cs.kT || 0;
      const drawn = crowd.player(role, cs, px, y, pz, rot, alive, tintLight.copy(col).lerp(whiteC, 0.72), dt, attacking, colorOf(S.roster.get(id) ? S.roster.get(id).c : 0), isMe, cf);
      if (alive && cf.charging) chargeList.push({ x: px, y, z: pz, rot, t: cs.kT, big: cf.ssj });
      if (alive && cf.ssj) ssjList.push({ x: px, y, z: pz });
      
      if (!drawn) {
        const S0 = { w: st.w, sp: st.sp, a: st.a, t: tAcc, id, d: alive ? 0 : Math.min(1, st.deadT * 0.5) * 0.28, armAng: st.armAng, ready: cdv <= 0.05 };
        unitsR.add('p' + role, px, y, pz, rot, S0, 1, col, 0);
      }
      if (role === 2 && st.sp > 0.6 && Math.random() < dt * 12) fx.dustP(px - Math.sin(rot) * 0.8, y, pz - Math.cos(rot) * 0.8, 1, 1.2, 1.6);
      if (alive) mapPlayers.push({ x: px, z: pz, rot, color: S.roster.get(id) ? S.roster.get(id).c : 0, me: isMe });
      st.duel = pb[19] || 0;
      if (st.duel && alive) crowd.marker(px, y, pz, '#ff3a2a', 2.4);
      st.y = y; st.name = S.roster.get(id) ? S.roster.get(id).n : '?'; st.hp = pb[5]; st.maxhp = pb[6]; st.alive = alive; st.isMe = isMe; st.col = colorOf(S.roster.get(id) ? S.roster.get(id).c : 0); st.role = role;
    }
    for (const e of (b.m.bm || [])) beamList.push(e);
    for (const e of (b.m.lz || [])) laserList.push(e);
    if (laserList.length) A.play('laser');
    // engins de siège du rempart sans servant
    S.engines.forEach((e, i) => {
      const def = T.ENGINES[i]; if (!def || e[0]) return;
      const S0 = { w: 0, sp: 0, a: -1, t: tAcc, id: i, d: 0, armAng: 0.9, ready: true };
      unitsR.add(def.k === 'cata' ? 'cata_m' : 'bal_m', def.x, T.WALL_H, def.z, e[1] / 100, S0, 1, null, 0);
    });
    // unités
    for (const ub of b.m.u) {
      const id = ub[0], ua = a.uMap.get(id) || ub;
      const type = UL[ub[1]], d = T.UNITS[type];
      const x = lerp(ua[2], ub[2], f) / 10, z = lerp(ua[3], ub[3], f) / 10, rot = lerpAng(ua[4] / 100, ub[4] / 100, f);
      let st = ustate.get(id);
      if (!st) { st = { x, z, w: Math.random() * 6, sp: 0, atkT: 9, a: -1, spawn: 0, fl: 0, type, c: newState() }; ustate.set(id, st); }
      const mv = Math.hypot(x - st.x, z - st.z);
      st.w += mv * STRIDE[type]; st.sp += (Math.min(1, mv / Math.max(dt, 0.001) / (d.spd * 0.55 + 0.5)) - st.sp) * Math.min(1, dt * 8);
      st.x = x; st.z = z;
      const fl = ub[6];
      if ((fl & 1) && !(st.fl & 1)) st.atkT = 0;
      st.fl = fl; st.atkT += dt; st.a = st.atkT < 0.45 ? st.atkT / 0.45 : -1;
      st.spawn = Math.min(1, st.spawn + dt * 1.6);
      const onWall = (fl & 2) !== 0, y = onWall ? T.WALL_H : worldPos(x, z);
      const k = st.spawn, sc = 0.92 + ((id * 37) % 17) / 17 * 0.16, ease = k < 1 ? 1 - Math.pow(1 - k, 3) * (1 + 1.2 * (1 - k)) : 1;
      const flash = (fl & 4) ? 0.55 : 0;
      if (!crowd.unit(type, st.c, x, y, z, rot, sc, flash, dt, !!(fl & 1))) {
        unitsR.add(type, x, y - (1 - ease) * 1.2, z, rot, { w: st.w, sp: st.sp, a: st.a, t: tAcc, id, d: 0, v: 0.88 + ((id * 13) % 11) / 11 * 0.2 }, sc * (0.5 + 0.5 * ease), null, flash);
      }
      mapUnits.push({ x, z, team: d.team, big: !!d.boss });
      pick.push({ x, y: y + d.h * 0.5 * 1, z, r: d.r, team: d.team, type, hp: ub[5], id, wall: onWall });
    }
    // purge des unités disparues
    if (tAcc - slowT > 1) { slowT = tAcc; for (const id of [...ustate.keys()]) if (!b.uMap.has(id)) ustate.delete(id); }
    // projectiles
    projList.length = 0;
    for (const jb of b.m.j) {
      const ja = a.jMap.get(jb[0]);
      let x, y, z;
      if (ja) { x = lerp(ja[2], jb[2], f); y = lerp(ja[3], jb[3], f); z = lerp(ja[4], jb[4], f); }
      else { const dtp = (renderT - b.sT) / 1000; x = jb[2] + jb[5] * dtp; y = jb[3] + jb[6] * dtp; z = jb[4] + jb[7] * dtp; x *= 1; }
      projList.push({ id: jb[0], k: jb[1], x: x / 10, y: y / 10, z: z / 10, vx: jb[5] / 10, vy: jb[6] / 10, vz: jb[7] / 10, fire: jb[8] });
    }
    const zl = b.m.z.map(z => ({ x: z[0] / 10, z: z[1] / 10, r: z[2] / 10 })); fx.setZones(zl);
  } else projList.length = 0;

  // --- joueur local : prédiction
  const mePlayer = S.me, meAlive = mePlayer && mePlayer.alive;
  if (br && S.inGame) {
    const [mx, mz] = sendInput(now);
    if (meAlive && meP.init && !meP.mount) {
      const mods = { spd: (1 + 0.04 * S.up.horse * (meP.role === 2 ? 1 : 0)) * (meP.ssj ? 1.7 : 1) };
      const cmx = meP.casting ? 0 : mx, cmz = meP.casting ? 0 : mz;
      if (meP.fly) T.stepFly(meP, { mx: cmx, mz: cmz, fy: meP.casting ? 0 : (keys.has('Space') ? 1 : 0) - (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : 0) }, dt, mods);
      else T.stepPlayer(meP, { mx: cmx, mz: cmz, jmp: jumpReq && !meP.casting }, dt, CTX, mods);
      jumpReq = false;
      // réconciliation douce avec l'état serveur (extrapolé de la latence)
      const sb = br.b.pMap.get(S.myId), sa = br.a.pMap.get(S.myId);
      if (sb) {
        const lat = Math.min(0.25, pingMs / 2000 + 0.04);
        const dts = (br.b.sT - br.a.sT) / 1000 || 1;
        const sv = sa && sa !== sb ? [(sb[1] - sa[1]) / 10 / dts, (sb[3] - sa[3]) / 10 / dts] : [0, 0];
        const tx = sb[1] / 10 + sv[0] * lat, tz = sb[3] / 10 + sv[1] * lat;
        const ex = tx - meP.x, ez = tz - meP.z, e = Math.hypot(ex, ez), ey = sb[2] / 10 - meP.y;
        if (e > 6 || Math.abs(ey) > 2.5) { meP.x = tx; meP.z = tz; meP.y = sb[2] / 10; meP.vy = 0; } else { const g = Math.min(1, dt * 5); meP.x += ex * g; meP.z += ez * g; if (meP.grounded || meP.fly) meP.y += ey * Math.min(1, dt * 4); }
        if (meP.role !== 2) meP.rot = sb[4] / 100;
      }
    }
    if (meP.mount) jumpReq = false;
  }

  // --- caméra
  const bossy = S.inGame ? 0 : 1;
  if (!S.inGame || !meP.init) {
    orbit += dt * 0.06;
    camPos.set(Math.cos(orbit) * 88, 30 + Math.sin(orbit * 1.7) * 5, Math.sin(orbit) * 88);
    camera.position.copy(camPos); camera.lookAt(0, 12, 0);
  } else {
    const tx = meP.x, ty = meP.y, tz = meP.z;
    if (camMode === 'tp') {
      const dist = (meP.role === 3 ? 13 : meP.role === 2 ? 11 : 8.5) * zoom, ph = pitch + 0.1;
      const cx = Math.cos(ph), fx_ = Math.sin(yaw) * cx, fz_ = Math.cos(yaw) * cx;
      let px = tx - fx_ * dist - Math.cos(yaw) * 0.0 + (-Math.cos(yaw)) * 1.0, pz = tz - fz_ * dist + Math.sin(yaw) * 1.0, py = ty + 1.7 + Math.sin(ph) * dist;
      py = Math.max(py, worldPos(px, pz) + 1.2);
      // la caméra ne traverse ni le donjon ni le rempart
      { const rc = Math.hypot(px, pz); if (rc < 10.6 && py < 30) { px *= 10.6 / (rc || 1); pz *= 10.6 / (rc || 1); } else if (rc > T.WALL_R - 2.9 && rc < T.WALL_R + 2.9 && py < T.WALL_H + 2.2 && meP.y < 4) { const k = (Math.hypot(tx, tz) < T.WALL_R ? T.WALL_R - 2.9 : T.WALL_R + 2.9) / (rc || 1); px *= k; pz *= k; } }
      camera.position.set(px, py, pz);
      camera.rotation.set(-pitch * 0.8 - 0.05, yaw + Math.PI, 0, 'YXZ');
    } else {
      const h = 34 * zoom, back = 20 * zoom;
      camera.position.set(tx, ty + h, tz + back);
      camera.lookAt(tx, ty + 1, tz - 3 * zoom);
    }
    if (fx.shake > 0) camera.position.add(_v.set((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(fx.shake * 0.55));
  }
  if (window.__camFn) { const o = window.__camFn(pick, meP, S); if (o) window.__camOverride = o; }
  if (window.__camOverride) { const o = window.__camOverride; camera.position.set(o[0], o[1], o[2]); camera.lookAt(o[3], o[4], o[5]); }
  camera.updateMatrixWorld();
  A.setListener(camera.position.x, camera.position.z);

  // --- visée
  if (S.inGame && br) computeAim();

  // --- cadavres
  for (let i = corpses.length - 1; i >= 0; i--) {
    const c = corpses[i]; c.age += dt;
    if (c.age > 7) { corpses.splice(i, 1); continue; }
    if (!c.st || !crowd.corpse(c.rig, c.st, c.x, worldPos(c.x, c.z), c.z, c.rot, c.age, dt)) {
      unitsR.add(c.rig, c.x, worldPos(c.x, c.z), c.z, c.rot, { w: 0, sp: 0, a: -1, t: tAcc, id: c.id, d: Math.min(1, c.age / 5.5) }, 1, null, 0);
    }
  }
  if (window.__galleryFn) window.__galleryFn(crowd, unitsR, dt, tAcc);
  cheatFX.update(dt, beamList, chargeList, ssjList, laserList);
  unitsR.end(); crowd.end();

  // --- monde
  gfx.update(dt, tod, weather, camera.position);
  terrain.update(dt, tAcc);
  const night = gfx.st.night;
  castle.setWalls(S.w, S.wm);
  castle.setKeep(S.g[0] / S.g[1]);
  castle.update(dt, tAcc, night, S.gates);
  emitAmbient(dt, night);
  const lightC = partLight.setRGB(lerp(1, 0.16, night), lerp(1, 0.2, night), lerp(1, 0.32, night)).multiplyScalar(0.35 + 0.65 * (1 - 0.4 * (weather === 1 ? 1 : 0)));
  fx.drawProjectiles(projList, dt);
  fx.update(dt, lightC, scene.fog, camera.position);
  aimVisuals();
  A.setWeather(weather, night);
  A.setTension(S.ph === 2 ? Math.min(1, S.er / 40) : 0);
  const tR0 = performance.now();
  gfx.render();
  const tR1 = performance.now();
  window.__prof = { js: +(tR0 - now).toFixed(1), render: +(tR1 - tR0).toFixed(1) };

  // --- HUD 2D
  drawOverlay(dt);
  hudAcc += dt;
  if (hudAcc > 0.1) { hudAcc = 0; if (S.inGame) { UI.updateHUD(S); UI.renderScore(S, scoreOpen); UI.renderDuel(S); const mf = S.me && S.me.duel ? S.players.get(S.me.duel) : null; UI.duelBar(mf ? mf.name : '', !!mf); } }
  miniAcc += dt;
  if (miniAcc > 0.12 && S.inGame) { miniAcc = 0; S.mapUnits = mapUnits; S.mapPlayers = mapPlayers; UI.drawMini(S, camMode === 'top' ? Math.PI : yaw); }
  if (dmgFlash > 0) { dmgFlash = Math.max(0, dmgFlash - dt * 0.8); $('dmg').style.opacity = String(dmgFlash); }
  if (S.me && S.me.alive && S.me.hp < S.me.maxhp * 0.3) $('dmg').style.opacity = String(Math.max(dmgFlash, 0.25 + 0.15 * Math.sin(now / 160)));
}

// effets d'ambiance : torches, braseros, cheminées, murs endommagés, donjon en flammes
function emitAmbient(dt, night) {
  const R = Math.random, q = gfx.Q.particles / 3800;
  for (const s of castle.fireSpots) {
    if (R() < dt * 26 * Math.min(1, q + 0.3)) {
      if (s.k === 'chimney') { if (R() < 0.3) fx.smokeP(s.x, s.y, s.z, 0.8, 0.45, 4, 1.5); }
      else { fx.fireP(s.x, s.y, s.z, s.k === 'brazier' ? 1.1 : 0.7, 1.8); if (R() < 0.12) fx.sparkP(s.x, s.y + 0.3, s.z, (R() - 0.5), 1.5 + R() * 2, (R() - 0.5), 1.2, 0.08); }
    }
  }
  for (const sg of castle.segs) {
    const f = castle.damaged[sg.i], a = T.segCenter(sg.i), x = Math.cos(a) * T.WALL_R, z = Math.sin(a) * T.WALL_R;
    if (S.w[sg.i] <= 0) { if (R() < dt * 5) fx.smokeP(x + (R() - 0.5) * 6, 1.5, z + (R() - 0.5) * 6, 1.6, 0.25, 4, 1.5); if (R() < dt * 2.5) fx.fireP(x + (R() - 0.5) * 4, 1, z + (R() - 0.5) * 4, 1.1, 2); }
    else if (f < 0.5) { if (R() < dt * (0.5 - f) * 12) fx.smokeP(x + (R() - 0.5) * 5, 8.5, z + (R() - 0.5) * 5, 1.1, 0.3, 3, 2); if (f < 0.22 && R() < dt * 5) fx.fireP(x + (R() - 0.5) * 4, 8.6, z + (R() - 0.5) * 4, 1, 2); }
  }
  const kf = S.g[0] / S.g[1];
  if (kf < 0.6 && R() < dt * (0.6 - kf) * 24) fx.smokeP((R() - 0.5) * 8, 25 + R() * 10, (R() - 0.5) * 8, 2.2, 0.28, 5, 2.5);
  if (kf < 0.3 && R() < dt * 10) fx.fireP((R() - 0.5) * 8, 14 + R() * 12, 5.5 * (R() < 0.5 ? 1 : -1), 1.8, 3);
}

// visuels de visée : trajectoire de la catapulte / de la flèche + zone d'impact
function aimVisuals() {
  const me = S.me;
  const show = S.inGame && me && me.alive && meP.init && aim.valid && !UI.isShopOpen();
  traj.visible = impact.visible = impactFill.visible = aimDot.visible = false;
  if (!show) return;
  const role = meP.role, p = traj.geometry.attributes.position;
  const fx0 = meP.x, fy0 = meP.y + (role === 3 ? 2.4 : role === 2 ? 2.4 : 1.55), fz0 = meP.z;
  if (role === 3) {
    let dx = aim.x - fx0, dz = aim.z - fz0, d = Math.hypot(dx, dz) || 1; const dc = clamp(d, meP.mount ? 14 : 12, meP.mount ? 150 : 110);
    const tx = fx0 + dx / d * dc, tz = fz0 + dz / d * dc, ty = worldPos(tx, tz);
    const L = T.lob(fx0, fy0, fz0, tx, ty, tz, T.PROJ[3].g);
    for (let i = 0; i < TRN; i++) { const t = L.t * i / (TRN - 1); p.setXYZ(i, fx0 + L.vx * t, fy0 + L.vy * t - 0.5 * T.PROJ[3].g * t * t, fz0 + L.vz * t); }
    p.needsUpdate = true; traj.visible = true;
    const rad = 6 + 0.8 * S.up.cata + (meP.mount ? 1.2 : 0), ready = me.cd <= 0.05;
    impact.position.set(tx, ty + 0.25, tz); impact.scale.setScalar(rad); impactFill.position.copy(impact.position); impactFill.scale.setScalar(rad);
    impact.material.color.setHex(ready ? 0xffd060 : 0x886644); trajMat.color.setHex(ready ? 0xffe08a : 0x998866);
    impact.visible = impactFill.visible = true;
    impact.material.opacity = 0.65 + 0.3 * Math.sin(performance.now() / 200);
  } else if (role === 0 || role === 4) {
    const sp = role === 0 ? 95 : 140, g = T.PROJ[role === 0 ? 0 : 2].g;
    const v = T.aimShot(fx0, fy0, fz0, aim.x, aim.y, aim.z, sp, g), tt = Math.hypot(aim.x - fx0, aim.y - fy0, aim.z - fz0) / sp;
    for (let i = 0; i < TRN; i++) { const t = tt * i / (TRN - 1); p.setXYZ(i, fx0 + v.vx * t, fy0 + v.vy * t - 0.5 * g * t * t, fz0 + v.vz * t); }
    p.needsUpdate = true; traj.visible = true; trajMat.color.setHex(aim.tgt ? 0xff7050 : 0xffffff); trajMat.opacity = 0.28;
    aimDot.position.set(aim.x, aim.y, aim.z); aimDot.visible = true; aimDot.material.color.setHex(aim.tgt ? 0xff5030 : 0xffffff);
  } else {
    aimDot.position.set(aim.x, aim.y + 0.1, aim.z); aimDot.visible = true; aimDot.scale.setScalar(0.8); aimDot.material.color.setHex(aim.tgt ? 0xff5030 : 0xffffff);
  }
  if (role === 3) trajMat.opacity = 0.85; else if (role !== 0 && role !== 4) trajMat.opacity = 0.0;
}

// ------------------------------------------------------------------ calque 2D : viseur, noms, barres de vie, dégâts flottants
const proj = new THREE.Vector3();
function toScreen(x, y, z) {
  proj.set(x, y, z).applyMatrix4(camera.matrixWorldInverse); if (proj.z > -0.5) return null;
  proj.applyMatrix4(camera.projectionMatrix); return [(proj.x * 0.5 + 0.5) * innerWidth, (-proj.y * 0.5 + 0.5) * innerHeight];
}
function drawOverlay(dt) {
  const c = hctx; c.clearRect(0, 0, innerWidth, innerHeight);
  if (!S.inGame) return;
  c.textAlign = 'center'; c.lineJoin = 'round';
  // dégâts flottants
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i]; f.t += dt; if (f.t > 1.1) { floaters.splice(i, 1); continue; }
    const s = toScreen(f.x, f.y + f.t * f.vy, f.z); if (!s) continue;
    const a = 1 - Math.max(0, (f.t - 0.6) / 0.5), n = +f.text, size = 13 + Math.min(14, Math.sqrt(n) * 1.2);
    c.globalAlpha = a; c.font = `bold ${size}px Georgia`; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.85)';
    c.fillStyle = f.kind === 0 ? '#fff2b0' : f.kind === 1 ? '#ff6a5a' : '#ffb060';
    c.strokeText(f.text, s[0], s[1]); c.fillText(f.text, s[0], s[1]);
  }
  c.globalAlpha = 1;
  // noms des coéquipiers
  for (const [id, st] of pstate) {
    if (st.isMe || !st.alive || st.y === undefined) continue;
    const s = toScreen(st.x, st.y + (st.role === 2 ? 3.4 : 2.7), st.z); if (!s) continue;
    c.font = 'bold 13px Georgia'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.8)'; c.fillStyle = st.duel ? '#ff6a5a' : st.col;
    const nm = (st.duel ? '⚔ ' : '') + st.name;
    c.strokeText(nm, s[0], s[1] - 8); c.fillText(nm, s[0], s[1] - 8);
    c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(s[0] - 22, s[1] - 3, 44, 5); c.fillStyle = '#6fcf5a'; c.fillRect(s[0] - 22, s[1] - 3, 44 * Math.max(0, st.hp / st.maxhp), 5);
  }
  // barres de vie des grosses cibles (+ ennemis blessés proches)
  let n = 0;
  for (const u of pick) {
    const d = T.UNITS[u.type]; const big = d.boss || d.siege || u.type === 'knight' || u.type === 'cav';
    if (!big && u.hp > 96) continue;
    if (!big && Math.hypot(u.x - camera.position.x, u.z - camera.position.z) > 40) continue;
    if (n++ > 40) break;
    const s = toScreen(u.x, u.y + d.h * 0.62 + (d.boss ? d.h * 0.1 : 0.4), u.z); if (!s) continue;
    const w = d.boss ? 90 : big ? 44 : 28;
    c.fillStyle = 'rgba(0,0,0,0.65)'; c.fillRect(s[0] - w / 2 - 1, s[1] - 1, w + 2, 6);
    c.fillStyle = u.team ? '#5aa7ff' : (d.boss ? '#ff8a2a' : '#e8452a'); c.fillRect(s[0] - w / 2, s[1], w * u.hp / 100, 4);
    if (d.boss) { c.font = 'bold 13px Georgia'; c.fillStyle = '#ffd890'; c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeText(d.n, s[0], s[1] - 6); c.fillText(d.n, s[0], s[1] - 6); }
  }
  // indications de réparation
  const me = S.me;
  if (me && me.alive && meP.init) {
    let bestSeg = -1, bd = 11;
    for (let i = 0; i < T.WALL_N; i++) {
      const a = T.segCenter(i), d = Math.hypot(Math.cos(a) * T.WALL_R - meP.x, Math.sin(a) * T.WALL_R - meP.z);
      if (d < bd) { bd = d; bestSeg = i; }
    }
    if (bestSeg >= 0) {
      const max = T.isGate(bestSeg) ? S.wm[1] : S.wm[0], f = S.w[bestSeg] / max;
      if (f < 0.99) {
        const a = T.segCenter(bestSeg), s = toScreen(Math.cos(a) * T.WALL_R, T.WALL_H + 2.5, Math.sin(a) * T.WALL_R);
        if (s) { c.font = 'bold 14px Georgia'; c.lineWidth = 3; c.strokeStyle = '#000'; c.fillStyle = f <= 0 ? '#ff7a6a' : '#ffe08a'; const t = (f <= 0 ? 'BRÈCHE — ' : `Rempart ${Math.round(f * 100)} % — `) + 'maintiens E pour réparer'; c.strokeText(t, s[0], s[1]); c.fillText(t, s[0], s[1]); }
      }
    }
  }
  // invite « utiliser » : engin de siège libre ou porte à proximité
  if (me && me.alive && meP.init) {
    let msg = null, wx = 0, wy = 0, wz = 0;
    if (meP.mount) { msg = 'R : quitter l\'engin'; wx = meP.x; wy = meP.y + 3; wz = meP.z; }
    else {
      for (let i = 0; i < T.ENGINES.length; i++) {
        const e = T.ENGINES[i], u = S.engines[i];
        if (u && u[0]) continue;
        if (Math.hypot(e.x - meP.x, e.z - meP.z) < 3.6 && Math.abs(meP.y - e.y) < 2.5) { msg = e.k === 'cata' ? 'R : servir la catapulte (portée 150 m, +25 % dégâts)' : 'R : servir la baliste'; wx = e.x; wy = e.y + 3; wz = e.z; break; }
      }
      if (!msg) for (let j = 0; j < 4; j++) {
        const a = T.segCenter(j * T.GATE_EVERY), gx = Math.cos(a) * T.WALL_R, gz = Math.sin(a) * T.WALL_R;
        if (Math.hypot(gx - meP.x, gz - meP.z) < 9 && S.w[j * T.GATE_EVERY] > 0) { const g = S.gates[j]; msg = g && g.locked ? 'R : déverrouiller la porte' : 'R : verrouiller la porte (fermée en permanence)'; wx = gx; wy = 7.5; wz = gz; break; }
      }
    }
    if (msg) {
      const s = toScreen(wx, wy, wz);
      if (s) { c.font = 'bold 15px Georgia'; c.lineWidth = 4; c.strokeStyle = '#000'; c.fillStyle = '#9be0ff'; c.strokeText(msg, s[0], s[1]); c.fillText(msg, s[0], s[1]); }
    }
  }
  // viseur
  if (!UI.isShopOpen() && !isTouch) {
    const cx = camMode === 'tp' && locked ? innerWidth / 2 : mouseX, cy = camMode === 'tp' && locked ? innerHeight / 2 : mouseY;
    const role = S.me ? S.me.role : 0;
    c.strokeStyle = aim.tgt ? '#ff6a4a' : 'rgba(255,255,255,0.9)'; c.lineWidth = 2;
    const r = role === 3 ? 14 : 9;
    c.beginPath(); c.arc(cx, cy, r, 0, 7); c.moveTo(cx - r - 6, cy); c.lineTo(cx - r + 3, cy); c.moveTo(cx + r - 3, cy); c.lineTo(cx + r + 6, cy); c.moveTo(cx, cy - r - 6); c.lineTo(cx, cy - r + 3); c.moveTo(cx, cy + r - 3); c.lineTo(cx, cy + r + 6); c.stroke();
    if (S.me && S.me.cd > 0.05 && role !== 1) { c.strokeStyle = 'rgba(255,200,80,0.9)'; c.beginPath(); c.arc(cx, cy, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, S.me.cd / T.ROLES[role].cd), false); c.stroke(); }
  }
}

// ------------------------------------------------------------------ qualité adaptative
let lowCount = 0, highCount = 0;
function adaptQuality(fps) {
  if (!S.inGame) return;
  if (fps < 26) { lowCount++; highCount = 0; } else if (fps > 56) { highCount++; lowCount = 0; } else { lowCount = highCount = 0; }
  const maxPR = Math.min(devicePixelRatio || 1, gfx.Q.pr);
  if (lowCount >= 3 && gfx.pr > 0.55) { gfx.setPR(Math.max(0.55, gfx.pr - 0.2)); fx.setViewport(innerHeight * gfx.pr, camera.fov); lowCount = 0; }
  else if (highCount >= 6 && gfx.pr < maxPR - 0.05) { gfx.setPR(Math.min(maxPR, gfx.pr + 0.15)); fx.setViewport(innerHeight * gfx.pr, camera.fov); highCount = 0; }
}

// ------------------------------------------------------------------ démarrage
UI.screen('menu');
$('best').textContent = '';
unitsR.setShadows(!!gfx.Q.unitShadow);
requestAnimationFrame(frame);
window.__td = { setYaw: v => { yaw = v; }, S, gfx, fx, castle, unitsR, crowd, newState, T, send, meP, snaps: () => snaps, setQ: k => { qKey = k; gfx.applyQuality(k); } };
