// H BURGER SIEGE — client : réseau, prédiction, rendu, HUD, interface
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { World, stepPlayer, FH } from '/shared/world.js';
import { DT, PLAYER, PHASE, RULES, WEAPONS, OPS, OP_LIST, GADGETS, TEAMS } from '/shared/defs.js';
import { SceneBuilder } from './scene.js';
import { FX } from './fx.js';
import { Sound } from './audio.js';
import { makeSoldier, makeGun, makeDrone } from './chars.js';
import { Input, isTouch } from './input.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const angLerp = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };

// ---------------------------------------------------------------- réglages
const DEFAULTS = { sens: 1, ads: 0.8, fov: 80, aim: 'low', quality: 'auto', vol: 0.7, fps: 0, name: '' };
let SET = { ...DEFAULTS };
try { SET = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('hbs-settings') || '{}') }; } catch {}
const saveSet = () => { try { localStorage.setItem('hbs-settings', JSON.stringify(SET)); } catch {} };

const QUALITY = {
  low: { tex: 256, shadow: 0, bloom: false, lights: 0, pr: 0.7, particles: 4, decals: 0, aa: false },
  med: { tex: 512, shadow: 1024, bloom: false, lights: 4, pr: 1, particles: 8, decals: 24, aa: true },
  high: { tex: 512, shadow: 2048, bloom: true, lights: 8, pr: Math.min(devicePixelRatio || 1, 1.5), particles: 14, decals: 60, aa: true },
};
function pickQuality() {
  if (SET.quality !== 'auto') return SET.quality;
  if (isTouch) return 'low';
  return (navigator.hardwareConcurrency || 4) >= 8 ? 'high' : 'med';
}
const qName = pickQuality(); const Q = QUALITY[qName];

// ---------------------------------------------------------------- état global
const S = {
  id: 0, team: 'atk', phase: 'lobby', pt: 0, ptT: 0, round: 0, score: { atk: 0, def: 0 }, lobby: null, host: null,
  me: null, pl: new Map(), info: new Map(), bomb: { st: 'none' }, ents: [], smokes: [], sites: [], site: null, inGame: false,
  seq: 0, pending: [], outbox: [], pred: { x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, og: true, cr: 0 }, errOff: new THREE.Vector3(),
  yaw: 0, pitch: 0, punch: 0, punchYaw: 0, ads: 0, fovCur: 80, rtt: 40, srvOff: 0, hasOff: false, spec: null, score_on: false,
  lastSnap: 0, kills: [], roundInfo: null, droneCam: null, blind: 0, camY: 1.62, bob: 0, shakeT: 0, fireT: 0, reloadAnim: 0, swapAnim: 0,
};
let world = null, map = null, sb = null, renderer, composer, bloom, camera, vmScene, vmCam, fx, sound = new Sound(), input;
let ws = null;
const remote = new Map();
const tmpV = new THREE.Vector3();

// ---------------------------------------------------------------- démarrage
async function boot() {
  $('conn-status').textContent = 'Chargement de la carte…';
  map = await (await fetch('/data/map.json')).json();
  world = new World(map);
  const canvas = $('gl');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.aa, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Q.pr); renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = Q.shadow > 0; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sb = new SceneBuilder(renderer, world, map, Q);
  camera = new THREE.PerspectiveCamera(SET.fov, innerWidth / innerHeight, 0.05, 900); camera.rotation.order = 'YXZ'; sb.scene.add(camera);
  vmScene = new THREE.Scene(); vmCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.02, 10);
  vmScene.add(new THREE.HemisphereLight(0xdfe8ff, 0x665544, 1.6)); const vd = new THREE.DirectionalLight(0xffe0b0, 2.4); vd.position.set(1, 2, 1.5); vmScene.add(vd);
  vmScene.environment = sb.scene.environment; vmScene.environmentIntensity = 0.5;
  fx = new FX(sb.scene, Q);
  if (Q.bloom) {
    composer = new EffectComposer(renderer); composer.setPixelRatio(Q.pr); composer.setSize(innerWidth, innerHeight);
    composer.addPass(new RenderPass(sb.scene, camera));
    const vmPass = new RenderPass(vmScene, vmCam); vmPass.clear = false; vmPass.clearDepth = true; composer.addPass(vmPass);
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.38, 0.55, 0.9); composer.addPass(bloom);
    composer.addPass(new OutputPass());
  } else renderer.autoClear = false;
  buildViewModel(); buildMarkersAndSites();
  input = new Input(canvas); input.on.act = onAct; input.on.lock = onLock;
  addEventListener('resize', onResize);
  initUI();
  $('conn-status').textContent = '';
  $('in-name').value = SET.name || qs.get('name') || '';
  console.log(`[H Burger Siege] qualité : ${qName} — ${world.boxes.length} volumes`);
  requestAnimationFrame(frame);
  if (qs.get('auto')) { $('in-name').value = qs.get('name') || 'Testeur'; join(); }
}
function onResize() {
  renderer.setSize(innerWidth, innerHeight); if (composer) composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); vmCam.aspect = camera.aspect; vmCam.updateProjectionMatrix();
}

// ---------------------------------------------------------------- réseau
function join() {
  const name = ($('in-name').value || '').trim() || 'Joueur' + Math.floor(Math.random() * 99);
  SET.name = name; saveSet(); sound.init();
  $('conn-status').textContent = 'Connexion…'; $('btn-join').disabled = true;
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => { send({ t: 'join', name }); };
  ws.onmessage = (e) => onMsg(JSON.parse(e.data));
  ws.onclose = () => { $('conn-status').textContent = 'Connexion perdue. Recharge la page.'; $('btn-join').disabled = false; showScreen('connect'); S.inGame = false; input.unlock(); };
  ws.onerror = () => { $('conn-status').textContent = 'Impossible de joindre le serveur.'; $('btn-join').disabled = false; };
  setInterval(() => send({ t: 'ping', ts: performance.now() }), 1000);
}
const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function onMsg(m) {
  switch (m.t) {
    case 'welcome': S.id = m.id; S.sites = m.sites; applyWState(m); showScreen('lobby'); if (qs.get('auto')) setTimeout(autoStart, 400); break;
    case 'full': $('conn-status').textContent = 'Serveur complet (6 joueurs max).'; $('btn-join').disabled = false; break;
    case 'lobby': onLobby(m); break;
    case 'pong': S.rtt = lerp(S.rtt, performance.now() - m.ts, 0.3); break;
    case 'msg': toast(m.text); break;
    case 'round': onRound(m); break;
    case 'wstate': applyWState(m); break;
    case 's': onSnap(m); break;
    case 'ev': for (const e of m.e) onEvent(e); break;
    case 'match': onMatch(m); break;
  }
}
function autoStart() { if (qs.get('mode')) send({ t: 'cfg', mode: qs.get('mode'), bots: true, diff: qs.get('diff') || 'normal' }); if (qs.get('team')) send({ t: 'team', team: qs.get('team') }); if (qs.get('start')) setTimeout(() => send({ t: 'start' }), 300); }

function applyWState(m) {
  for (const [id, mesh] of sb.boxMesh) mesh.visible = (mesh.userData.box.kind === 'barricade') ? false : true;
  for (const b of world.boxes) { if (b.kind === 'prep') continue; b.kind = b.k0; b.hp = b.hp0; b.maxhp = b.hp0; b.alive = !(b.k0 === 'door' || b.k0 === 'barricade'); }
  for (const id of m.dead) { const b = world.boxes[id]; b.alive = false; sb.setBoxAlive(id, false); }
  for (const id of m.reinf || []) { const b = world.boxes[id]; b.kind = 'reinf'; b.hp = b.maxhp = 2000; sb.setReinf(id, true); }
  // les murs renforcés par gadget doivent perdre leur aspect à la manche suivante
  for (const [id, mesh] of sb.boxMesh) { if (mesh.userData.box.k0 === 'wall' && mesh.userData.box.kind === 'wall' && mesh.material === sb.mats.reinf) { /* reconstruit */ restoreWall(id); } }
  m.op.forEach((bits, i) => { sb.openingObjs[i].destroyed = false; sb.applyOpening(i, bits); });
  sb.clearDyn(); for (const id of [...world.dynMap.keys()]) world.removeDyn(world.dynMap.get(id));
  fx && fx.clear();
}
function restoreWall(id) { sb.resetWall(id); }

function onLobby(m) {
  S.lobby = m; S.host = m.host; S.phase = m.ph; S.score = m.score;
  S.info.clear(); for (const p of m.pl) S.info.set(p.id, p);
  const me = S.info.get(S.id); if (me && !S.inGame) S.team = me.tm;
  renderLobby();
}

function onRound(m) {
  S.roundInfo = m; S.team = m.team; S.round = m.n; S.score = m.score; S.site = S.sites.find(s => s.id === m.site);
  S.inGame = true; S.phase = 'prep'; S.pending = []; S.outbox = []; S.bomb = { st: 'none' };
  S.spec = null; S.me = null; S.firstSnap = true;
  showScreen(null); $('hud').classList.remove('hidden'); if (isTouch) $('touch').classList.remove('hidden');
  $('screen-match').classList.add('hidden');
  const role = m.team === 'atk' ? 'TU ATTAQUES' : m.team === 'def' ? 'TU DÉFENDS' : 'SPECTATEUR';
  banner(`MANCHE ${m.n}`, `${role} — objectif : ${m.siteName} (${m.siteSub})`, 3200);
  const hs = world.sites.find(s => s.id === m.site); S.siteObj = hs;
  if (!input.locked && !isTouch) $('click-to-play').classList.remove('hidden');
  sound.go();
  for (const r of remote.values()) { sb.scene.remove(r.model.group); } remote.clear();
}
function onMatch(m) {
  S.inGame = false; input.unlock(); $('hud').classList.add('hidden');
  const mine = S.lobby?.pl.find(p => p.id === S.id);
  const iAtk = (mine && (m.pl.find(p => p.n === mine.n)?.sq)) || 'atk';
  const w = m.winner === 'draw' ? 'ÉGALITÉ' : (m.winner === iAtk ? 'VICTOIRE' : 'DÉFAITE');
  const cls = m.winner === 'draw' ? '' : (m.winner === iAtk ? 'win' : 'lose');
  $('match-panel').innerHTML = `<h2>Fin de la partie</h2><div class="logo ${cls}" style="font-size:38px">${w}</div><p>Score : <b>${m.score.atk}</b> — <b>${m.score.def}</b> <small>(équipe qui a commencé en attaque — en défense)</small></p>
   <table><tr><th>Joueur</th><th>Équipe de départ</th><th>Éliminations</th><th>Morts</th></tr>${m.pl.map(p => `<tr><td>${esc(p.n)}${p.b ? ' 🤖' : ''}</td><td>${p.sq === 'atk' ? 'Attaque' : 'Défense'}</td><td>${p.k}</td><td>${p.d}</td></tr>`).join('')}</table><p class="note">Retour au salon automatique…</p>`;
  $('screen-match').classList.remove('hidden');
  (m.winner === iAtk ? sound.win() : sound.lose());
  setTimeout(() => { if (!S.inGame) { showScreen('lobby'); } }, 11500);
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- snapshots
function onSnap(m) {
  const now = performance.now() / 1000;
  const off = m.st - now; S.srvOff = S.hasOff ? lerp(S.srvOff, off, 0.1) : off; S.hasOff = true;
  S.phase = m.ph; S.pt = m.pt; S.ptT = now; S.score = m.sc; S.round = m.rd;
  S.bomb = m.bomb; S.prog = m.prog; S.ents = m.ents; S.smokes = m.sm;
  if (m.op) m.op.forEach((bits, i) => { const o = world.openings[i]; if (!o) return; const cur = (o.door && o.door.alive ? 1 : 0) | (o.bar.alive ? 2 : 0) | (o.broken ? 4 : 0); if (cur !== bits) sb.applyOpening(i, bits); });
  if (m.ev) for (const e of m.ev) onEvent(e);
  for (const p of m.pl) {
    let r = remote.get(p.id);
    if (!r) { const inf = S.info.get(p.id); r = { id: p.id, buf: [], vis: false, alive: true, team: inf?.tm || 'def', model: null, lastPos: null, stepT: 0 }; remote.set(p.id, r); }
    const inf = S.info.get(p.id);
    if (!r.model) { const col = (inf?.tm || r.team) === 'atk' ? 0xff7a3d : 0x3db8ff; const op = OPS[inf?.op]; r.model = makeSoldier(col, op ? parseInt(op.color.slice(1), 16) : 0xffffff); sb.scene.add(r.model.group); r.model.group.visible = false; }
    r.alive = !!p.a; r.hid = !!p.hid;
    if (p.hid) { r.vis = false; continue; }
    r.vis = true; r.sp = !!p.sp; r.cr = p.cr; r.w = p.w; r.rl = p.rl; r.fr = p.fr; r.hp = p.hp; r.mv = p.mv || 0; r.dr = p.dr; r.u = p.u;
    r.buf.push({ t: m.st, x: p.x, y: p.y, z: p.z, yw: p.yw, pt: p.pt });
    if (r.buf.length > 20) r.buf.shift();
  }
  const me = m.me; S.me = me; S.blind = me.bl; S.team = me.tm;
  if (S.firstSnap && me.al) { S.pred = { x: me.x, y: me.y, z: me.z, vx: 0, vz: 0, vy: 0, og: true, cr: 0 }; S.yaw = remote.get(S.id)?.yaw ?? S.yaw; S.firstSnap = false; const sp = world.spawns[me.tm]; }
  if (me.al) reconcile(me);
  S.lastSnap = now;
}
function reconcile(me) {
  const p = S.pred;
  const old = { x: p.x, y: p.y, z: p.z };
  if (Math.hypot(me.x - p.x, me.z - p.z) > 4 || Math.abs(me.y - p.y) > 3) { S.pending = []; }
  let q = { x: me.x, y: me.y, z: me.z, vx: me.vx, vz: me.vz, vy: me.vy, og: !!me.og, cr: me.cr };
  S.pending = S.pending.filter(r => r.s > me.seq);
  if (!me.dr) for (const r of S.pending) stepPlayer(world, q, r.inp, DT, r.sm);
  const dx = old.x - q.x, dy = old.y - q.y, dz = old.z - q.z;
  const d = Math.hypot(dx, dy, dz);
  if (d > 0.002 && d < 1.2) S.errOff.add(tmpV.set(dx, dy, dz)); // lissage visuel
  S.pred = q;
}

// ---------------------------------------------------------------- événements serveur
function pos3(a) { return new THREE.Vector3(a[0], a[1], a[2]); }
function onEvent(e) {
  const meId = S.id;
  switch (e.k) {
    case 'sh': {
      const mine = e.id === meId; const o = pos3(e.o);
      sound.shot(e.w, o.x, o.z, mine);
      const r = remote.get(e.id);
      for (const t of e.t) {
        const end = new THREE.Vector3(t[0], t[1], t[2]);
        const start = mine ? (vm.muzzleWorld(tmpV.clone())) : (r && r.model && r.model.gunModel ? r.model.gunModel.userData.muzzle.getWorldPosition(new THREE.Vector3()) : o);
        fx.tracer(mine ? o.clone().add(new THREE.Vector3(0, -0.12, 0)) : start, end, mine ? 0.8 : 1);
        if (t[3] === 1) { const n = new THREE.Vector3(t[4], t[5], t[6]); fx.impact(end, n, t[7], 5); fx.decal(end, n); }
        else if (t[3] === 2) { fx.blood(end, new THREE.Vector3(t[4], t[5], t[6])); }
      }
      if (mine) { vm.kick(e.w); S.fireT = 0.1; fx.shell(vm.muzzleWorld(tmpV.clone()), { x: 0.7, z: 0.4 }); }
      else if (r && r.model) { r.flashT = 0.05; fx.muzzle(r.model.gunModel.userData.muzzle.getWorldPosition(new THREE.Vector3()), 1); }
      break;
    }
    case 'hit':
      if (e.by === meId) { hitmark(e.h ? 'head' : ''); sound.hit(e.h); }
      if (e.id === meId) { sound.hurt(); damageIndicator(e.by); }
      break;
    case 'kill': {
      addKill(e); if (e.by === meId && e.id !== meId) { hitmark('kill'); }
      if (e.id === meId) { toast('Tu as été éliminé'); }
      break;
    }
    case 'bd': {
      const b = world.boxes[e.id]; if (!b) break; b.alive = false; sb.setBoxAlive(e.id, false);
      if (b.kind === 'barricade') { fx.debris(b, 4); } else if (b.kind === 'door') { const o = world.openings.find(o => o.door === b); if (o) sb.destroyDoor(o.id); fx.debris(b, 4); } else fx.debris(b, b.mat === 'brick' ? 2 : b.mat === 'wood' ? 4 : 1);
      sound.crash((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
      break;
    }
    case 'bh': { const b = world.boxes[e.id]; if (b) b.hp = e.hp * b.maxhp; break; }
    case 'bx': { const b = world.addDyn(...e.b, { kind: e.kd, mat: 'metal', hp: 600, id: e.id }); sb.addDynBox(e.id, e.b, e.kd); break; }
    case 'bdd': { const b = world.dynMap.get(e.id); if (b) world.removeDyn(b); sb.removeDynBox(e.id); sound.crash(0, 0); break; }
    case 'rf': { const b = world.boxes[e.id]; if (b) { b.kind = 'reinf'; b.hp = b.maxhp = 2000; sb.setReinf(e.id, true); } sound.beep(500, 0.1); break; }
    case 'door': { const o = world.openings[e.id]; sb.applyOpening(e.id, (e.c ? 1 : 0) | (o.bar.alive ? 2 : 0) | (o.broken ? 4 : 0)); sound.door(o.cx, o.cz); break; }
    case 'bar': { const o = world.openings[e.id]; sb.applyOpening(e.id, (e.d ? 1 : 0) | (e.c ? 2 : 0) | (o.broken ? 4 : 0)); sound.door(o.cx, o.cz); break; }
    case 'glass': { const o = world.openings[e.id]; sb.applyOpening(e.id, (o.door && o.door.alive ? 1 : 0) | (o.bar.alive ? 2 : 0) | 4); const c = new THREE.Vector3(o.cx, o.y0 + 1.7, o.cz); fx.impact(c, new THREE.Vector3(0, 0.3, 0), 6, 10); sound.crash(o.cx, o.cz); break; }
    case 'ex': { const c = new THREE.Vector3(e.x, e.y, e.z); fx.explosion(c, e.r, !!e.big); sound.explosion(e.x, e.z, e.big); shake(clamp(1 - Math.hypot(e.x - S.pred.x, e.z - S.pred.z) / 25, 0, 1)); break; }
    case 'boom': toast('💥 LA BOMBE A EXPLOSÉ'); break;
    case 'planted': toast(S.team === 'def' ? '⚠ BOMBE PLANTÉE — désamorcez-la !' : 'BOMBE PLANTÉE — protégez-la !', 2500); sound.beep(1200, 0.3, 0.3); break;
    case 'defused': toast('BOMBE DÉSAMORCÉE'); break;
    case 'plantstart': case 'defusestart': sound.beep(900, 0.1); break;
    case 'tag': if (e.tm === S.team) { sound.beep(1800, 0.05, 0.2); } break;
    case 'sonar': { sound.sonar(); break; }
    case 'smoke': fx.smoke(new THREE.Vector3(e.x, e.y, e.z), 4.2, 12); sound.smokePop(e.x, e.z); break;
    case 'fl': fx.explosion(new THREE.Vector3(e.x, e.y, e.z), 1, false); sound.explosion(e.x, e.z, false); break;
    case 'throw': break;
    case 'rl': { const r = remote.get(e.id); if (e.id === S.id) vm.reload(); else if (r) sound.reload(r.buf.at(-1)?.x, r.buf.at(-1)?.z); break; }
    case 'mel': { if (e.id === S.id) vm.melee(); sound.melee(); break; }
    case 'mine': fx.explosion(new THREE.Vector3(e.x, e.y + 0.2, e.z), 1.2, false); sound.explosion(e.x, e.z, false); break;
    case 'heal': sound.heal(); if (e.id === S.id) toast('+40 PV'); break;
    case 'go': banner('ACTION !', 'Les attaquants avancent', 1800); sound.go(); break;
    case 'end': onRoundEnd(e); break;
    case 'chat': toast(`${e.n} : ${e.text}`, 3000); break;
  }
}
function onRoundEnd(e) {
  const win = e.w === S.team;
  banner(win ? 'MANCHE GAGNÉE' : 'MANCHE PERDUE', `${e.w === 'atk' ? 'Les attaquants' : 'Les défenseurs'} l'emportent — ${e.why}`, 4800);
  (win ? sound.win() : sound.lose());
}

// ---------------------------------------------------------------- actions du joueur
function onAct(k, v) {
  if (!S.inGame) return;
  sound.init();
  switch (k) {
    case 'score': S.score_on = !!v; $('scoreboard').classList.toggle('hidden', !v); if (v) renderScoreboard(); break;
    case 'reload': send({ t: 'act', k: 'reload' }); break;
    case 'slot': send({ t: 'act', k: 'slot', v }); vm.swap(); break;
    case 'wheel': if (S.me) { send({ t: 'act', k: 'slot', v: S.me.sl ? 0 : 1 }); vm.swap(); } break;
    case 'gad': send({ t: 'act', k: 'gad' }); break;
    case 'flash': send({ t: 'act', k: 'flash' }); break; case 'smoke': send({ t: 'act', k: 'smoke' }); break;
    case 'use': send({ t: 'act', k: 'use' }); break; case 'useUp': send({ t: 'act', k: 'useUp' }); break;
    case 'bar': send({ t: 'act', k: 'bar' }); break; case 'melee': send({ t: 'act', k: 'melee' }); break;
    case 'drone': send({ t: 'act', k: 'drone' }); break;
    case 'space': if (S.me && !S.me.al) cycleSpec(1); break;
    case 'loadout': if (S.phase === 'prep') { openLoadout(); } break;
    case 'menu': showPause(); break;
  }
}
function onLock(l) {
  if (!S.inGame) return;
  if (l) { input.enabled = true; $('click-to-play').classList.add('hidden'); showScreen(null); } else input.enabled = isTouch;
}
addEventListener('mousedown', () => { if (S.inGame && !input.locked && !isTouch && $('screen-pause').classList.contains('hidden') && $('screen-settings').classList.contains('hidden') && $('screen-help').classList.contains('hidden') && $('screen-loadout').classList.contains('hidden')) { sound.init(); input.lock(); } });
function showPause() { if (!S.inGame) return; $('screen-pause').classList.remove('hidden'); input.enabled = false; $('click-to-play').classList.add('hidden'); $('btn-leave-match').classList.toggle('hidden', S.host !== S.id); }

// ---------------------------------------------------------------- simulation locale (60 Hz fixe)
let simAcc = 0;
function simStep() {
  const me = S.me; if (!me) return;
  const enabled = input.enabled && S.inGame && !S.score_off;
  let [mx, mz] = enabled ? input.axes() : [0, 0];
  const jump = enabled && input.jump, crouch = enabled && input.crouch, fire = enabled && input.fire && S.phase !== 'end', ads = enabled && (input.ads);
  const w = me.w ? WEAPONS[me.w[me.sl]] : null;
  const fl = (jump ? 1 : 0) | (crouch ? 2 : 0) | (fire ? 4 : 0) | (ads ? 8 : 0);
  const pitchSend = S.pitch + S.punch;
  const yawSend = S.yaw + S.punchYaw;
  const r = { s: ++S.seq, mx, mz, yaw: yawSend, pitch: pitchSend, fl, lag: Math.min(250, Math.round(100 + S.rtt / 2)) };
  S.outbox.push([r.s, +mx.toFixed(2), +mz.toFixed(2), +r.yaw.toFixed(4), +r.pitch.toFixed(4), fl, r.lag]);
  S.adsWant = ads;
  if (me.al && !me.dr) {
    const op = OPS[me.op]; const sm = (op ? op.speed : 1) * (me.slow ? 0.5 : 1);
    const inp = { mx: me.use ? mx * 0.5 : mx, mz: me.use ? mz * 0.5 : mz, yaw: yawSend, j: jump ? 1 : 0, c: crouch ? 2 : 0, a: ads ? 8 : 0 };
    stepPlayer(world, S.pred, inp, DT, sm);
    S.pending.push({ s: r.s, inp, sm }); if (S.pending.length > 120) S.pending.shift();
  } else if (me.al) { S.pending = []; }
  if (S.outbox.length >= 2) { send({ t: 'in', r: S.outbox }); S.outbox = []; }
}

// ---------------------------------------------------------------- aide à la visée
const AIM = { none: { cone: 0, slow: 1, mag: 0 }, low: { cone: 0.05, slow: 0.75, mag: 1.2 }, high: { cone: 0.085, slow: 0.5, mag: 3.2 } };
function aimAssist(dt, firing) {
  const cfg = AIM[SET.aim] || AIM.low; S.sensMul = 1; if (!cfg.cone || !S.me || !S.me.al || S.me.dr) return;
  const eye = camPos(); const fwd = new THREE.Vector3(-Math.sin(S.yaw) * Math.cos(S.pitch), Math.sin(S.pitch), -Math.cos(S.yaw) * Math.cos(S.pitch));
  let best = null, bd = cfg.cone;
  for (const r of remote.values()) {
    if (!r.vis || !r.alive || r.id === S.id || (S.info.get(r.id)?.tm === S.team)) continue;
    const p = r.cur; if (!p) continue;
    const tx = p.x, ty = p.y + (r.cr ? 0.75 : 1.3), tz = p.z;
    const d = tmpV.set(tx - eye.x, ty - eye.y, tz - eye.z); const L = d.length(); if (L > 70 || L < 0.5) continue;
    d.divideScalar(L); const ang = Math.acos(clamp(d.dot(fwd), -1, 1));
    if (ang < bd) { // ligne de vue
      const h = world.raycast(eye.x, eye.y, eye.z, d.x, d.y, d.z, L - 0.3, (b) => b.bullet); if (h) continue;
      bd = ang; best = { d: d.clone(), L, ty };
    }
  }
  if (!best) return;
  const k = 1 - bd / cfg.cone;
  S.sensMul = lerp(1, cfg.slow, k);
  if (firing || S.ads > 0.3) { // légère attraction vers la cible
    const ty = Math.atan2(-best.d.x, -best.d.z), tp = Math.asin(clamp(best.d.y, -1, 1));
    const dy = angLerp(S.yaw, ty, 1) - S.yaw, dp = tp - S.pitch;
    const f = Math.min(1, cfg.mag * k * dt);
    S.yaw += dy * f; S.pitch += dp * f * 0.6;
  }
}

// ---------------------------------------------------------------- vue à la première personne (arme)
const vm = {
  g: new THREE.Group(), gun: null, id: null, kickV: 0, rl: 0, sw: 0, mel: 0, bob: 0, hands: null,
  set(id) { if (this.id === id) return; this.id = id; if (this.gun) this.g.remove(this.gun); this.gun = makeGun(id); this.gun.scale.setScalar(1.0); this.g.add(this.gun); this.gun.position.set(0, 0, 0); },
  kick(w) { this.kickV = 1; },
  reload() { this.rl = 1; }, swap() { this.sw = 1; }, melee() { this.mel = 1; },
  muzzleWorld(v) { if (!this.gun) return v.set(0, 0, 0); this.gun.userData.muzzle.getWorldPosition(v); v.applyMatrix4(vmCam.matrixWorld.clone().invert()); v.applyMatrix4(camera.matrixWorld); return v; },
};
function buildViewModel() {
  vmScene.add(vm.g); vmScene.add(vmCam);
  const skin = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6 }); const glove = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7 });
  const arm = (x, rz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.4), skin); m.position.set(x, -0.1, 0.18); m.rotation.set(0.2, 0, rz); vm.g.add(m); const h = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.08, 0.1), glove); h.position.set(x * 0.4, -0.04, -0.1); vm.g.add(h); };
  arm(0.1, -0.2); arm(-0.12, 0.3);
  vm.set('ar4');
}
function updateViewModel(dt) {
  const me = S.me; const show = !!(me && me.al && !me.dr && S.inGame);
  vm.g.visible = show; if (!show) return;
  const wid = me.w[me.sl]; vm.set(wid); const w = WEAPONS[wid];
  vm.kickV = Math.max(0, vm.kickV - dt * 9); vm.rl = Math.max(0, vm.rl - dt / Math.max(0.6, w.reload)); vm.sw = Math.max(0, vm.sw - dt * 3); vm.mel = Math.max(0, vm.mel - dt * 4);
  const ads = S.ads, spd = Math.hypot(S.pred.vx, S.pred.vz);
  vm.bob += dt * spd * 1.8; const bob = spd > 0.5 && S.pred.og ? 1 : 0;
  const bx = Math.sin(vm.bob) * 0.012 * bob * (1 - ads), by = Math.abs(Math.cos(vm.bob)) * 0.01 * bob * (1 - ads);
  const baseX = lerp(0.2, 0.0, ads), baseY = lerp(-0.2, -0.105, ads), baseZ = lerp(-0.4, -0.3 - (w.adsFov < 0.5 ? 0.1 : 0), ads);
  let rlDip = vm.rl > 0 ? Math.sin((1 - vm.rl) * Math.PI) : 0;
  vm.g.position.set(baseX + bx, baseY - by - rlDip * 0.15 - vm.sw * 0.25, baseZ + vm.kickV * 0.05 - vm.mel * 0.1);
  vm.g.rotation.set(vm.kickV * 0.05 + rlDip * 0.5 + vm.sw * 0.6 - vm.mel * 0.3, 0, rlDip * 0.4 + (me.cr ? 0 : 0));
  vm.g.rotation.y = vm.mel * 0.5;
  vmCam.fov = camera.fov; vmCam.updateProjectionMatrix();
  vmCam.position.set(0, 0, 0); vmCam.rotation.set(0, 0, 0);
  vm.g.position.y += 0; vmCam.updateMatrixWorld(true);
  // lampe: lumière d'arme (flash au tir)
  if (S.fireT > 0) { S.fireT -= dt; if (!vm.flash) { vm.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: fx.glowTex, color: new THREE.Color(3, 2.2, 1), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); vm.flash.scale.setScalar(0.35); vmScene.add(vm.flash); } vm.flash.visible = true; const wp = new THREE.Vector3(); vm.gun.userData.muzzle.getWorldPosition(wp); vm.flash.position.copy(wp); vm.flash.material.rotation = Math.random() * 6; }
  else if (vm.flash) vm.flash.visible = false;
}

// ---------------------------------------------------------------- caméra & rendu des joueurs distants
function camPos() {
  const p = S.pred; const me = S.me;
  const eh = (p.cr ? PLAYER.eyec : PLAYER.eye);
  S.camY = lerp(S.camY, eh, 0.25);
  return new THREE.Vector3(p.x + S.errOff.x, p.y + S.camY + S.errOff.y, p.z + S.errOff.z);
}
function serverNow() { return performance.now() / 1000 + S.srvOff; }
function sampleRemote(r, rt) {
  const b = r.buf; if (!b.length) return null;
  if (rt <= b[0].t) return b[0]; if (rt >= b[b.length - 1].t) return b[b.length - 1];
  for (let i = b.length - 1; i > 0; i--) if (b[i - 1].t <= rt) { const a = b[i - 1], c = b[i], k = (rt - a.t) / (c.t - a.t || 1); return { x: lerp(a.x, c.x, k), y: lerp(a.y, c.y, k), z: lerp(a.z, c.z, k), yw: angLerp(a.yw, c.yw, k), pt: lerp(a.pt, c.pt, k) }; }
  return b[b.length - 1];
}
function updateRemotes(dt) {
  const rt = serverNow() - 0.1;
  for (const r of remote.values()) {
    if (!r.model) continue;
    const inf = S.info.get(r.id);
    const self = r.id === S.id;
    const spectated = S.me && !S.me.al && S.spec === r.id;
    const show = r.vis && !self && !spectated && !r.dr;
    const cur = sampleRemote(r, rt); r.cur = cur;
    if (self) { r.model.group.visible = false; continue; }
    r.model.group.visible = !!(show && cur);
    if (!cur) continue;
    r.model.group.position.set(cur.x, cur.y, cur.z); r.model.group.userData.baseY = cur.y; r.model.group.rotation.y = cur.yw + Math.PI;
    // le modèle regarde vers -Z local ; on le retourne (+PI) car il est construit avec le dos en +Z
    r.model.setWeapon(r.w || 'ar4');
    r.model.group.scale.y = r.cr ? 0.8 : 1;
    r.model.animate(dt, { speed: r.mv, crouch: r.cr, firing: r.flashT > 0, reloading: r.rl, alive: r.alive, pitch: cur.pt });
    if (r.flashT > 0) r.flashT -= dt;
    // pas
    if (r.alive && r.mv > 1.5) { r.stepT -= dt * r.mv; if (r.stepT <= 0) { r.stepT = 2.1; sound.step(cur.x, cur.z, r.cr ? 0.3 : 1); } }
    // contour des ennemis repérés
    if (r.sp && inf && inf.tm !== S.team && r.alive) { if (!r.outline) { r.outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.7, 1.9, 0.5)), new THREE.LineBasicMaterial({ color: 0xff3030, depthTest: false, transparent: true })); r.outline.renderOrder = 999; r.outline.position.y = 0.95; r.model.group.add(r.outline); } r.outline.visible = true; r.model.group.visible = true; }
    else if (r.outline) r.outline.visible = false;
  }
}

// entités (grenades, charges, mines, drone, bombe)
const entMeshes = new Map(); let bombMesh = null, droneMesh = null; const siteMarks = [];
function buildMarkersAndSites() {
  for (const s of world.sites) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.x1 - s.x0, s.z1 - s.z0), new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set((s.x0 + s.x1) / 2, s.y + 0.04, (s.z0 + s.z1) / 2); m.visible = false; m.userData.site = s.id; sb.scene.add(m); siteMarks.push(m);
  }
  const g = new THREE.Group(); const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.25), new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.5, metalness: 0.5 })); body.position.y = 0.07; g.add(body);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.06), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.2), toneMapped: false })); led.position.set(0, 0.155, 0); g.add(led); g.userData.led = led;
  const l = new THREE.PointLight(0xff2020, 0, 6, 2); l.position.y = 0.4; g.add(l); g.userData.light = l; g.visible = false; sb.scene.add(g); bombMesh = g;
  droneMesh = makeDrone(); droneMesh.visible = false; sb.scene.add(droneMesh);
}
function updateEnts(dt) {
  const seen = new Set();
  for (const e of S.ents) {
    seen.add(e.id); let m = entMeshes.get(e.id);
    if (!m) {
      if (e.k === 'gr') m = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 8), new THREE.MeshStandardMaterial({ color: e.ty === 'flash' ? 0xdddddd : 0x6a8a6a, roughness: 0.4, metalness: 0.5 }));
      else if (e.k === 'ch') { m = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.08), new THREE.MeshStandardMaterial({ color: 0x884400, roughness: 0.6 })); m.add(b); const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.04), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.1, 0.1), toneMapped: false })); l.position.z = 0.06; m.add(l); m.userData.led = l; }
      else if (e.k === 'mi') m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.05, 12), new THREE.MeshStandardMaterial({ color: 0x884455, roughness: 0.5, metalness: 0.5 }));
      else m = new THREE.Group();
      sb.scene.add(m); entMeshes.set(e.id, m);
    }
    m.position.set(e.x, e.y + (e.k === 'mi' ? 0.03 : 0), e.z);
    if (e.k === 'ch') { m.lookAt(e.x + (e.nx || 0), e.y + (e.ny || 0), e.z + (e.nz || 0)); m.userData.led.visible = Math.floor(e.t * 8) % 2 === 0; if (Math.floor(e.t * 8) % 2 === 0 && Math.floor((e.t + dt) * 8) % 2 !== 0) sound.beep(1700, 0.04, 0.2); }
    if (e.k === 'gr') m.rotation.x += dt * 8;
  }
  for (const [id, m] of entMeshes) if (!seen.has(id)) { sb.scene.remove(m); entMeshes.delete(id); }
  // bombe
  const b = S.bomb;
  if (b && (b.st === 'planted')) { bombMesh.visible = true; bombMesh.position.set(b.x, b.y, b.z); const rate = b.t < 6 ? 8 : b.t < 15 ? 4 : 2; const on = Math.floor(performance.now() / 1000 * rate) % 2 === 0; bombMesh.userData.led.visible = on; bombMesh.userData.light.intensity = on ? 3 : 0; if (on && !bombMesh.userData.was) sound.beep(b.t < 6 ? 1900 : 1500, 0.05, 0.22); bombMesh.userData.was = on; }
  else bombMesh.visible = false;
  // zones d'objectif
  for (const m of siteMarks) m.visible = (S.phase === 'action' || S.phase === 'prep') && S.site && m.userData.site === S.site.id && (b.st === 'none' || !b.st);
  // drone
  const me = S.me;
  if (me && me.dr) { droneMesh.visible = false; } else droneMesh.visible = false;
}

// ---------------------------------------------------------------- boucle de rendu
let last = performance.now(), fpsAcc = 0, fpsN = 0, lowFps = 0, lobbyT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 1) { const f = fpsN / fpsAcc; if (SET.fps) $('fps').textContent = f.toFixed(0) + ' fps · ' + S.rtt.toFixed(0) + ' ms'; adaptQuality(f); fpsAcc = 0; fpsN = 0; }
  if (S.inGame && S.me) {
    // souris
    const [dx, dy] = input.take();
    if (input.enabled) {
      const adsFov = S.me.w ? WEAPONS[S.me.w[S.me.sl]].adsFov : 1;
      const sens = 0.0022 * SET.sens * (1 - S.ads * (1 - adsFov * (1 - 0 + 0)) * (1 - SET.ads)) * (S.sensMul || 1);
      S.yaw -= dx * sens; S.pitch = clamp(S.pitch - dy * sens, -1.45, 1.45);
    }
    simAcc += dt; let n = 0; while (simAcc >= DT && n++ < 8) { simStep(); simAcc -= DT; }
    // recul
    S.punch *= Math.exp(-dt * 7); S.punchYaw *= Math.exp(-dt * 7);
    S.errOff.multiplyScalar(Math.exp(-dt * 12));
    const alive = S.me.al && !S.me.dr; const w = S.me.w ? WEAPONS[S.me.w[S.me.sl]] : null;
    aimAssist(dt, input.fire && alive);
    S.ads = lerp(S.ads, S.adsWant && alive ? 1 : 0, Math.min(1, dt * 12));
    sb.errored = false;
    updateRemotes(dt); updateEnts(dt);
    placeCamera(dt);
    updateViewModel(dt);
    updateHUD(dt);
  } else if (S.inGame) { updateRemotes(dt); }
  else { lobbyCamera(dt); }
  fx.update(dt);
  sb.updateLights(camera.position, dt);
  sb.followSun(camera.position);
  if (sb.neon && Q.bloom) { /* clignotement léger de l'enseigne */ const f = 1.5 + Math.sin(now * 0.002) * 0.06 + (Math.sin(now * 0.05) > 0.995 ? -0.5 : 0); sb.neon[0].material.color.setScalar(f); }
  render();
}
function render() {
  if (composer) { composer.render(); }
  else {
    renderer.clear(); renderer.render(sb.scene, camera);
    if (vm.g.visible) { renderer.clearDepth(); renderer.render(vmScene, vmCam); }
  }
}
function placeCamera(dt) {
  const me = S.me; let pos, yaw = S.yaw, pitch = S.pitch + S.punch, fovMul = 1;
  if (me.dr && me.dr) {
    pos = new THREE.Vector3(me.dr.x, me.dr.y, me.dr.z); yaw = me.dr.yw; pitch = me.dr.pt;
  } else if (!me.al) {
    const t = specTarget(); if (t && t.cur) { pos = new THREE.Vector3(t.cur.x, t.cur.y + (t.cr ? PLAYER.eyec : PLAYER.eye), t.cur.z); yaw = t.cur.yw; pitch = t.cur.pt; } else { pos = camPos(); }
  } else {
    pos = camPos(); const w = me.w ? WEAPONS[me.w[me.sl]] : null; fovMul = 1 - S.ads * (1 - (w ? w.adsFov : 1));
  }
  if (S.shakeT > 0) { S.shakeT -= dt; pos.x += (Math.random() - 0.5) * S.shakeT * 0.1; pos.y += (Math.random() - 0.5) * S.shakeT * 0.1; }
  camera.position.copy(pos); camera.rotation.set(pitch, yaw, 0);
  camera.fov = SET.fov * fovMul; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  sound.listener(pos.x, pos.z, yaw);
}
function lobbyCamera(dt) {
  lobbyT += dt * 0.05; const r = 27;
  camera.position.set(-1 + Math.cos(lobbyT) * r, 9 + Math.sin(lobbyT * 0.7) * 2, -12 + Math.sin(lobbyT) * r * 0.9);
  camera.lookAt(0, 2, -11); camera.fov = 60; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  vm.g.visible = false;
  for (const m of siteMarks) m.visible = false;
}
function adaptQuality(f) {
  if (!S.inGame || qName === 'low') return;
  if (f < 24) lowFps++; else lowFps = Math.max(0, lowFps - 1);
  if (lowFps >= 4 && !S.degraded) { S.degraded = true; renderer.setPixelRatio(Math.max(0.6, Q.pr * 0.7)); if (composer) { bloom.enabled = false; composer.setPixelRatio(Math.max(0.6, Q.pr * 0.7)); } sb.sun.castShadow = false; onResize(); toast('Performances faibles : qualité réduite automatiquement'); }
}
function shake(v) { S.shakeT = Math.max(S.shakeT, v * 0.5); }

// ---------------------------------------------------------------- spectateur
function specCandidates() { return [...remote.values()].filter(r => r.alive && r.id !== S.id && S.info.get(r.id)?.tm === S.team && r.vis !== undefined); }
function specTarget() { const c = specCandidates(); if (!c.length) return null; let t = c.find(r => r.id === S.spec); if (!t) { t = c[0]; S.spec = t.id; } return t; }
function cycleSpec(d) { const c = specCandidates(); if (!c.length) return; const i = c.findIndex(r => r.id === S.spec); S.spec = c[(i + d + c.length) % c.length].id; }
addEventListener('mousedown', (e) => { if (S.inGame && S.me && !S.me.al && input.locked) cycleSpec(e.button === 2 ? -1 : 1); });

// ---------------------------------------------------------------- HUD
const hudCache = {};
const setTxt = (id, v) => { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } };
function fmtTime(t) { t = Math.max(0, Math.ceil(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); }
function updateHUD(dt) {
  const me = S.me; if (!me) return;
  const ptLeft = Math.max(0, S.pt - (performance.now() / 1000 - S.ptT));
  let label = S.phase === 'prep' ? 'PRÉPARATION' : S.phase === 'action' ? 'ACTION' : S.phase === 'end' ? 'FIN DE MANCHE' : '';
  let tm = ptLeft;
  if (S.bomb && S.bomb.st === 'planted') { tm = Math.max(0, S.bomb.t - (performance.now() / 1000 - S.ptT)); label = '💣 BOMBE ACTIVE'; }
  setTxt('timer', fmtTime(tm)); setTxt('phase-label', label);
  $('timer').classList.toggle('warn', (S.phase === 'action' && tm < 10) || (S.bomb && S.bomb.st === 'planted' && tm < 10));
  setTxt('sc-atk', String(S.score.atk)); setTxt('sc-def', String(S.score.def));
  const op = OPS[me.op]; setTxt('op-name', op ? `${op.name} — ${op.role}` : '—');
  $('hp-bar').style.width = Math.max(0, me.hp / me.maxhp * 100) + '%'; $('hp-bar').classList.toggle('low', me.hp < 35); setTxt('hp-txt', String(Math.max(0, me.hp)));
  $('vignette').classList.toggle('low', me.hp < 35 && me.al);
  const w = me.w ? WEAPONS[me.w[me.sl]] : null;
  if (w) { setTxt('wep-name', w.name + (me.rl ? ' — rechargement' : '')); setTxt('ammo-mag', String(me.am[me.sl][0])); setTxt('ammo-res', String(me.am[me.sl][1])); $('ammo').classList.toggle('empty', me.am[me.sl][0] === 0); }
  const g = op ? GADGETS[op.gadget] : null;
  if (g) { setTxt('gad-ico', g.icon); setTxt('gad-n', String(me.gad)); $('gad-ico').parentElement.classList.toggle('dim', me.gad <= 0); $('gad-ico').parentElement.title = g.name; }
  setTxt('gad-fl', String(me.fl)); setTxt('gad-sm', String(me.sm));
  $('gad-fl').parentElement.classList.toggle('dim', me.fl <= 0); $('gad-sm').parentElement.classList.toggle('dim', me.sm <= 0);
  $('crosshair').classList.toggle('ads', S.ads > 0.5); $('crosshair').classList.toggle('hide', !me.al || !!me.dr);
  $('drone-ui').classList.toggle('on', !!me.dr); $('spec-ui').classList.toggle('on', !me.al);
  if (!me.al) { const t = specTarget(); $('spec-ui').textContent = t ? `Spectateur : ${S.info.get(t.id)?.n || '?'} — clic pour changer` : 'Toute ton équipe est éliminée'; }
  // flash
  $('flashout').style.opacity = String(clamp(me.bl / 1.5, 0, 1)); if (me.bl > 0.05 && !S.flashSnd) { S.flashSnd = true; sound.flashBang(); } if (me.bl <= 0.05) S.flashSnd = false;
  // plantation / désamorçage
  const u = me.use;
  $('useprog').classList.toggle('on', !!u || !!(S.prog && S.prog.id !== S.id));
  if (u) { setTxt('useprog-label', u.k === 'plant' ? 'PLANTATION…' : 'DÉSAMORÇAGE…'); $('useprog-bar').style.width = u.v * 100 + '%'; }
  else if (S.prog) { setTxt('useprog-label', S.prog.k === 'plant' ? 'Un attaquant plante la bombe…' : 'Un défenseur désamorce…'); $('useprog-bar').style.width = S.prog.v * 100 + '%'; }
  // aide contextuelle
  let hint = '';
  if (S.phase === 'prep') hint = S.team === 'def' ? 'Préparation : <kbd>B</kbd> barricader fenêtres/portes · <kbd>E</kbd> pouvoir · <kbd>O</kbd> opérateur' : (me.dr ? '' : 'Préparation : <kbd>X</kbd> piloter le drone · <kbd>O</kbd> opérateur');
  else if (S.phase === 'action' && S.team === 'atk' && S.bomb.st === 'none' && S.siteObj && me.al && playerInSite()) hint = 'Maintiens <kbd>F</kbd> pour planter la bombe';
  else if (S.phase === 'action' && S.team === 'def' && S.bomb.st === 'planted' && me.al && Math.hypot(S.pred.x - S.bomb.x, S.pred.z - S.bomb.z) < 1.8) hint = 'Maintiens <kbd>F</kbd> pour désamorcer';
  if (hudCache.hint !== hint) { hudCache.hint = hint; $('prep-hint').innerHTML = hint; $('prep-hint').style.display = hint ? 'block' : 'none'; }
  const obj = S.roundInfo ? (S.bomb.st === 'planted' ? (S.team === 'atk' ? 'Protégez la bombe !' : 'Désamorcez la bombe !') : `Objectif : ${S.roundInfo.siteName} (${S.roundInfo.siteSub})`) : '';
  setTxt('objective', obj);
  hudTimers(dt); drawMinimap(); updateMarkers();
}
function playerInSite() { const s = S.siteObj, p = S.pred; return p.x > s.x0 && p.x < s.x1 && p.z > s.z0 && p.z < s.z1 && p.y >= s.y0 - 0.3 && p.y < s.y1; }
let hitT = 0, toastT = 0, bannerT = 0;
function hitmark(kind) { const h = $('hitmark'); h.className = 'on ' + kind; hitT = 0.18; }
function hudTimers(dt) { if (hitT > 0) { hitT -= dt; if (hitT <= 0) $('hitmark').className = ''; } if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').textContent = ''; } if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('screen-banner').classList.add('hidden'); } }
function toast(t, ms = 1800) { $('toast').textContent = t; toastT = ms / 1000; }
function banner(t, s, ms) { $('banner-title').textContent = t; $('banner-sub').textContent = s; $('screen-banner').classList.remove('hidden'); bannerT = ms / 1000; }
function damageIndicator(byId) {
  const r = remote.get(byId); if (!r || !r.cur) return;
  const ang = Math.atan2(-(r.cur.x - S.pred.x), -(r.cur.z - S.pred.z)) - S.yaw; // 0 = devant
  const d = document.createElement('div'); d.className = 'dmg-ind'; d.style.transform = `rotate(${-ang}rad) translateY(-90px)`; $('dmg-ring').appendChild(d); setTimeout(() => d.remove(), 1200);
}
function addKill(e) {
  const d = document.createElement('div'); d.className = 'kf';
  const cls = (t) => t === 'atk' ? 'a' : 'd';
  const wn = WEAPONS[e.w]?.name || (e.w === 'x' ? '💥' : e.w);
  d.innerHTML = `<span class="${cls(e.bt)}">${esc(e.byN || '—')}</span> ${e.h ? '<em>◎</em>' : '➤'} <span class="${cls(e.t)}">${esc(e.n)}</span> <small>${wn}</small>`;
  $('killfeed').appendChild(d); setTimeout(() => d.remove(), 6000);
  while ($('killfeed').children.length > 6) $('killfeed').firstChild.remove();
}
function renderScoreboard() {
  const rows = (tm) => [...S.info.values()].filter(p => p.tm === tm).map(p => `<tr class="${tm}"><td>${esc(p.n)}${p.b ? ' 🤖' : ''}</td><td>${p.k}</td><td>${p.d}</td></tr>`).join('');
  $('scoreboard').innerHTML = `<table><tr><th>JOUEUR</th><th>ÉLIM.</th><th>MORTS</th></tr>${rows('atk')}${rows('def')}</table>`;
}
setInterval(() => { if (S.score_on) renderScoreboard(); }, 500);

// marqueurs 3D → écran
const mkPool = [];
function mk(i) { if (!mkPool[i]) { const d = document.createElement('div'); d.className = 'mk'; $('markers').appendChild(d); mkPool[i] = d; } return mkPool[i]; }
function project(x, y, z) { const v = new THREE.Vector3(x, y, z).project(camera); if (v.z > 1 || v.z < -1) return null; return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight]; }
function updateMarkers() {
  let i = 0; const me = S.me; if (!me) return;
  const put = (cls, html, x, y, z) => { const p = project(x, y, z); if (!p) return; const d = mk(i++); d.className = 'mk ' + cls; d.innerHTML = html; d.style.left = p[0] + 'px'; d.style.top = p[1] + 'px'; d.style.display = 'block'; };
  if (me.al || me.dr || true) {
    for (const r of remote.values()) {
      if (!r.vis || !r.alive || r.id === S.id || !r.cur) continue; const inf = S.info.get(r.id); if (!inf) continue;
      if (inf.tm === S.team) put('mate', esc(inf.n), r.cur.x, r.cur.y + 2.05, r.cur.z);
      else if (r.sp) put('enemy', '◆', r.cur.x, r.cur.y + 2.1, r.cur.z);
    }
    if (S.siteObj && (S.phase === 'action' || S.phase === 'prep') && (S.bomb.st === 'none' || !S.bomb.st)) put('site', S.roundInfo.siteName, S.siteObj.x, S.siteObj.y + 2.2, S.siteObj.z);
    if (S.bomb.st === 'planted') put('bomb', '💣 ' + Math.ceil(Math.max(0, S.bomb.t - (performance.now() / 1000 - S.ptT))), S.bomb.x, S.bomb.y + 0.9, S.bomb.z);
  }
  for (let j = i; j < mkPool.length; j++) mkPool[j].style.display = 'none';
}

// minimap (plan de l'étage courant)
const mm = { ctx: null };
function drawMinimap() {
  const cv = $('minimap'); const c = mm.ctx ||= cv.getContext('2d'); const W = cv.width, H = cv.height, sc = 4.2; // px par mètre
  const p = S.pred, me = S.me; const cx = me.dr ? me.dr.x : p.x, cz = me.dr ? me.dr.z : p.z, cy = (me.dr ? me.dr.y : p.y) + 1.0;
  c.clearRect(0, 0, W, H); c.save(); c.translate(W / 2, H / 2);
  const view = S.yaw; // la carte tourne avec le regard
  c.rotate(view); c.translate(-cx * sc, -cz * sc);
  c.fillStyle = 'rgba(255,255,255,0.05)'; const Z = world.zone; c.fillRect(Z.x0 * sc, Z.z0 * sc, (Z.x1 - Z.x0) * sc, (Z.z1 - Z.z0) * sc);
  const R = W / 2 / sc + 4;
  for (const b of world.boxes) {
    if (!b.alive || b.hidden && b.kind !== 'solid') { if (!b.alive || b.hidden) continue; }
    if (b.hidden) continue;
    if (b.x1 < cx - R || b.x0 > cx + R || b.z1 < cz - R || b.z0 > cz + R) continue;
    if (b.y0 > cy + 0.4 || b.y1 < cy) { if (!(b.kind === 'solid' && b.y1 - b.y0 > 5 && b.y0 < cy)) continue; }
    if (b.kind === 'floor' || b.kind === 'hatch') continue;
    c.fillStyle = b.kind === 'reinf' ? '#f0c030' : b.kind === 'wall' ? '#cfd6e6' : b.kind === 'barricade' ? '#b07030' : b.kind === 'shield' ? '#4aa0ff' : b.kind === 'prop' ? '#6c7486' : '#8d96aa';
    c.fillRect(b.x0 * sc, b.z0 * sc, Math.max(1, (b.x1 - b.x0) * sc), Math.max(1, (b.z1 - b.z0) * sc));
  }
  // objectif
  if (S.siteObj) { const s = S.siteObj; c.strokeStyle = '#ffd24a'; c.lineWidth = 2; c.strokeRect(s.x0 * sc, s.z0 * sc, (s.x1 - s.x0) * sc, (s.z1 - s.z0) * sc); }
  if (S.bomb.st === 'planted') { c.fillStyle = '#f33'; c.beginPath(); c.arc(S.bomb.x * sc, S.bomb.z * sc, 5, 0, 7); c.fill(); }
  // joueurs
  for (const r of remote.values()) {
    if (!r.vis || !r.alive || !r.cur || r.id === S.id) continue; const inf = S.info.get(r.id); if (!inf) continue;
    const mate = inf.tm === S.team; if (!mate && !r.sp) continue;
    c.fillStyle = mate ? '#3db8ff' : '#ff3b3b'; c.beginPath(); c.arc(r.cur.x * sc, r.cur.z * sc, mate ? 4 : 5, 0, 7); c.fill();
    c.strokeStyle = c.fillStyle; c.beginPath(); c.moveTo(r.cur.x * sc, r.cur.z * sc); c.lineTo((r.cur.x - Math.sin(r.cur.yw) * 9) * sc / sc * 1, (r.cur.z - Math.cos(r.cur.yw) * 9)); c.stroke();
  }
  c.restore();
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(W / 2, H / 2 - 7); c.lineTo(W / 2 + 5, H / 2 + 5); c.lineTo(W / 2 - 5, H / 2 + 5); c.closePath(); c.fill();
}

// ---------------------------------------------------------------- interface (écrans, lobby, réglages)
const SCREENS = ['connect', 'lobby', 'settings', 'help', 'pause', 'loadout'];
function showScreen(name) {
  for (const s of SCREENS) $('screen-' + s).classList.toggle('hidden', s !== name);
  if (name === 'lobby') { $('hud').classList.add('hidden'); $('touch').classList.add('hidden'); S.inGame = false; $('screen-match').classList.add('hidden'); renderLobby(); }
}
let prevScreen = 'connect';
function overlay(name) { const open = SCREENS.find(s => !$('screen-' + s).classList.contains('hidden')); prevScreen = open && !['settings', 'help'].includes(open) ? open : (S.inGame ? 'pause' : 'connect'); showScreen(name); }
function closeOverlay() { if (S.inGame) { showScreen(prevScreen === 'pause' ? 'pause' : null); if (prevScreen !== 'pause') { input.enabled = true; } } else showScreen(S.id ? 'lobby' : 'connect'); }

function initUI() {
  $('btn-join').onclick = join; $('in-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  for (const n of ['0', '1']) { $('btn-settings-' + n).onclick = () => overlay('settings'); $('btn-help-' + n).onclick = () => overlay('help'); }
  $('btn-settings-close').onclick = closeOverlay; $('btn-help-close').onclick = closeOverlay;
  $('btn-resume').onclick = () => { showScreen(null); input.enabled = true; input.lock(); };
  $('btn-pause-settings').onclick = () => overlay('settings'); $('btn-pause-help').onclick = () => overlay('help');
  $('btn-leave-match').onclick = () => { send({ t: 'stop' }); showScreen('lobby'); };
  $('btn-team-atk').onclick = () => send({ t: 'team', team: 'atk' }); $('btn-team-def').onclick = () => send({ t: 'team', team: 'def' });
  $('btn-start').onclick = () => send({ t: 'start' });
  $('btn-loadout-close').onclick = () => { showScreen(null); input.enabled = true; input.lock(); };
  const seg = (id, key, fn) => { $(id).querySelectorAll('button').forEach(b => b.onclick = () => fn(b.dataset.v)); };
  seg('seg-mode', 'mode', (v) => send({ t: 'cfg', mode: v })); seg('seg-bots', 'bots', (v) => send({ t: 'cfg', bots: v === '1' }));
  seg('seg-rounds', 'r', (v) => send({ t: 'cfg', rounds: +v })); seg('seg-diff', 'd', (v) => send({ t: 'cfg', diff: v }));
  // réglages
  const bind = (id, key, fmt, num = true) => { const el = $('set-' + id), out = $('v-' + id); el.value = SET[key]; out.textContent = fmt(SET[key]); el.oninput = () => { SET[key] = num ? +el.value : el.value; out.textContent = fmt(SET[key]); saveSet(); if (key === 'vol') sound.setVolume(SET.vol); if (key === 'fov' && camera) { camera.fov = SET.fov; } }; };
  bind('sens', 'sens', (v) => v.toFixed(2) + '×'); bind('ads', 'ads', (v) => v.toFixed(2) + '×'); bind('fov', 'fov', (v) => v + '°'); bind('vol', 'vol', (v) => Math.round(v * 100) + '%');
  sound.setVolume(SET.vol);
  const segSet = (id, key, after) => { const el = $(id); const upd = () => el.querySelectorAll('button').forEach(b => b.classList.toggle('on', String(SET[key]) === b.dataset.v)); upd(); el.querySelectorAll('button').forEach(b => b.onclick = () => { SET[key] = key === 'fps' ? +b.dataset.v : b.dataset.v; saveSet(); upd(); after && after(); }); };
  segSet('set-aim', 'aim'); segSet('set-quality', 'quality', () => toast('Rechargement de la page pour appliquer la qualité…', 2000) || setTimeout(() => location.reload(), 900)); segSet('set-fps', 'fps', () => { if (!SET.fps) $('fps').textContent = ''; });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && S.inGame && !input.locked && $('screen-pause').classList.contains('hidden') && $('screen-settings').classList.contains('hidden') && $('screen-help').classList.contains('hidden') && $('screen-loadout').classList.contains('hidden')) showPause(); });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && S.inGame && $('screen-settings').classList.contains('hidden') && $('screen-help').classList.contains('hidden') && $('screen-loadout').classList.contains('hidden')) { input.enabled = false; showPause(); } });
}
function opCard(op, on, click) { const d = document.createElement('div'); d.className = 'op' + (on ? ' on' : ''); const g = GADGETS[op.gadget]; d.innerHTML = `<div class="av" style="border-color:${op.color};color:${op.color}">${g.icon}</div><b>${op.name}</b><small>${op.role}<br>${g.name} ×${g.n}</small>`; d.title = op.blurb + ' — ' + g.desc; d.onclick = click; return d; }
function renderLoadout(opsEl, wepsEl, side) {
  const me = S.info.get(S.id) || {}; const ops = OP_LIST.filter(k => OPS[k].side === side);
  opsEl.innerHTML = ''; ops.forEach(k => opsEl.appendChild(opCard(OPS[k], me.op === k, () => send({ t: 'load', op: k, wep: OPS[k].primaries.includes(me.w) ? me.w : OPS[k].primaries[0] }))));
  const op = OPS[me.op] || OPS[ops[0]]; wepsEl.innerHTML = '';
  for (const wid of op.primaries) { const w = WEAPONS[wid]; const d = document.createElement('div'); d.className = 'wep' + (me.w === wid ? ' on' : ''); d.innerHTML = `<b>${w.name}</b><small>${w.cls} · ${w.dmg}${w.pellets > 1 ? '×' + w.pellets : ''} dég. · ${w.mag} cartouches</small><div class="statbar"><i style="width:${Math.min(100, w.rpm / 10)}%"></i></div>`; d.onclick = () => send({ t: 'load', op: op.id, wep: wid }); wepsEl.appendChild(d); }
}
function openLoadout() { showScreen('loadout'); input.unlock(); renderLoadout($('ops2'), $('weps2'), S.team); }
function renderLobby() {
  const L = S.lobby; if (!L) return;
  const host = L.host === S.id;
  for (const tm of ['atk', 'def']) { $('tm-' + tm).innerHTML = L.pl.filter(p => p.tm === tm).map(p => `<div class="pl ${p.id === S.id ? 'me' : ''}"><span>${esc(p.n)}${p.b ? ' 🤖' : ''}${p.id === L.host ? ' ★' : ''}</span><i>${p.op ? OPS[p.op].name : ''}</i></div>`).join('') || '<div class="pl"><i>— vide (bots) —</i></div>'; }
  const setSeg = (id, v, dis) => { const el = $(id); el.classList.toggle('off', dis); el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === String(v))); };
  setSeg('seg-mode', L.cfg.mode, !host); setSeg('seg-bots', L.cfg.bots ? 1 : 0, !host); setSeg('seg-rounds', L.cfg.rounds, !host); setSeg('seg-diff', L.cfg.diff, !host);
  const midgame = L.ph !== 'lobby';
  $('btn-start').disabled = !host || midgame; $('btn-start').textContent = host ? (midgame ? 'PARTIE EN COURS…' : 'LANCER LA PARTIE') : "EN ATTENTE DE L'HÔTE…";
  $('lobby-note').textContent = midgame ? 'Une partie est en cours : tu rejoindras à la manche suivante si une place de bot est libre.' : `${L.pl.filter(p => !p.b).length} joueur(s) connecté(s). Les bots complètent les équipes (${L.cfg.mode}).`;
  const me = S.info.get(S.id); const side = me && me.tm !== 'spec' ? me.tm : 'atk';
  renderLoadout($('ops'), $('weps'), side);
}

boot().catch((e) => { console.error(e); $('conn-status').textContent = 'Erreur au chargement : ' + e.message; });
window.G = { S, world: () => world, sb: () => sb, remote, vm, camera: () => camera, send };
