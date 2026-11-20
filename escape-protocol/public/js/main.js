import * as THREE from 'three';
import { TILE as T, WALL_H, PLAYER, ENEMIES, ENEMY_ORDER, LOOT, PICKUPS, UPGRADES, emptyUpgrades } from './shared.js';
import { World, tileOf, glowTextures } from './world.js';
import { Avatar, BotView, HeadView, DecoyView, ViewModel, makeLootMesh, makePickupMesh, glowSprite } from './entities.js';
import { Sfx } from './audio.js';
import { Voice } from './voice.js';
import { makeFlashlightCookie, makeGrainDataURL } from './textures.js';
import { buildFace } from './faces.js';

const $ = (id) => document.getElementById(id);
const LOOT_BY_ID = Object.fromEntries(LOOT.map(l => [l.id, l]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// =====================================================================================  ÉTAT
const S = {
  phase: 'menu', myId: null, myColor: '#fff', host: null, roster: [], settings: { difficulty: 'normal', mode: 'normal', voiceNoise: true },
  level: null, upgrades: emptyUpgrades(), wallet: 0, maxHp: 100,
  players: new Map(), bots: new Map(), loot: new Map(), pickups: new Map(), heads: new Map(), decoys: [], levers: [], fx: [], contracts: [], levelStart: 0, bank: 0, quota: 0, exitOpen: false, ready: false,
};
const me = {
  x: 0, z: 0, y: PLAYER.height, yaw: 0, pitch: 0, vx: 0, vz: 0, kx: 0, kz: 0, hp: 100, alive: true, stamina: 100, maxStamina: 100, exhausted: false, regenT: 0,
  battery: 100, flash: true, crouch: false, carryId: -1, item: null, soda: 0, bob: 0, stepAcc: 0, shake: 0, specIdx: 0, lastSend: 0, lastNoise: 0, threat: 0, hbT: 0, interactT: 0, ammo: 0, lastAct: 0, flashAmt: 0, aimBlind: 0, speaking: false, micOn: true, fov: 82, batWarn: 0, flick: 1,
};
const keys = {};
const DEBUG = location.search.includes('debug');
let world = null, ws = null, voice = null, typing = false;
const sfx = new Sfx();

// =====================================================================================  RENDU
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3;          // (1.15 avant) : carte un peu plus claire
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.id = 'gl'; document.body.prepend(renderer.domElement);
$('grain').style.backgroundImage = `url(${makeGrainDataURL()})`;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020203);
scene.fog = new THREE.FogExp2(0x030305, 0.044);
const camera = new THREE.PerspectiveCamera(82, innerWidth / innerHeight, 0.08, 140);
camera.rotation.order = 'YXZ'; scene.add(camera);
scene.add(new THREE.AmbientLight(0x5a6688, 0.85));              // (0x4a5470 / 0.55 avant) : lumière ambiante plus présente partout

// lampe torche : projecteur avec ombres + "cookie" (disque, anneau, taches) + léger retard de suivi
const cookie = makeFlashlightCookie();
const rig = new THREE.Group(); scene.add(rig);
const TORCH_POWER = 62;                                              // 46 avant
const torch = new THREE.SpotLight(0xfff0d2, TORCH_POWER, 56, 0.68, 0.7, 1.0);     // portée 44 -> 56, cercle plus large (angle 0.52 -> 0.68), bord plus doux
torch.castShadow = true; torch.map = cookie; torch.shadow.mapSize.set(1024, 1024); torch.shadow.camera.near = 0.25; torch.shadow.camera.far = 58; torch.shadow.bias = -0.0005; torch.shadow.normalBias = 0.04; torch.shadow.radius = 4;
torch.position.set(0.16, -0.1, -0.15); torch.target.position.set(0, 0, -12); rig.add(torch, torch.target);
const viewModel = new ViewModel(camera);

// ---- qualité graphique (haute : ombres + cookie de lampe ; moyenne : ombres légères ; basse : sans ombres, résolution réduite)
const QUALS = ['haute', 'moyenne', 'basse'];
let quality = localStorage.getItem('quality'); if (!QUALS.includes(quality)) quality = 'haute';
function applyQuality(q) {
  quality = q; localStorage.setItem('quality', q);
  const dpr = window.devicePixelRatio || 1;
  renderer.setPixelRatio(q === 'haute' ? Math.min(dpr, 1.75) : q === 'moyenne' ? Math.min(dpr, 1.0) : 0.7);
  renderer.setSize(innerWidth, innerHeight);
  torch.castShadow = q !== 'basse'; torch.shadow.mapSize.set(q === 'haute' ? 1024 : 512, q === 'haute' ? 1024 : 512);
  if (torch.shadow.map) { torch.shadow.map.dispose(); torch.shadow.map = null; }
  dust.visible = q !== 'basse';
  scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
  const b = document.getElementById('btn-quality'); if (b) b.textContent = 'Qualité graphique : ' + q;
}

// poussière dans le faisceau
const DUST = 280, dustPos = new Float32Array(DUST * 3), dustVel = [];
for (let i = 0; i < DUST; i++) { dustPos[i * 3] = (Math.random() - 0.5) * 24; dustPos[i * 3 + 1] = Math.random() * 4.2; dustPos[i * 3 + 2] = (Math.random() - 0.5) * 24; dustVel.push([(Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.12]); }
const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ size: 0.07, map: glowTextures().w, color: 0xc8d0e8, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
dust.frustumCulled = false; scene.add(dust);

// guidage au sol (flèches animées)
const arrowShape = new THREE.Shape(); arrowShape.moveTo(0, 0.55); arrowShape.lineTo(0.5, -0.35); arrowShape.lineTo(0, -0.1); arrowShape.lineTo(-0.5, -0.35); arrowShape.closePath();
const arrowGeo = new THREE.ShapeGeometry(arrowShape); arrowGeo.rotateX(-Math.PI / 2);
const guideMat = new THREE.MeshBasicMaterial({ color: 0x55eeff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
const guide = new THREE.InstancedMesh(arrowGeo, guideMat, 100); guide.frustumCulled = false; guide.count = 0; scene.add(guide);
let guidePath = [], guideTimer = 0;

// =====================================================================================  FOND DE LOBBY (têtes 3D extrudées)
const lobbyScene = new THREE.Scene(); lobbyScene.background = new THREE.Color(0x050507); lobbyScene.fog = new THREE.FogExp2(0x050507, 0.035);
const lobbyCam = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 100); lobbyCam.position.set(0, 1.2, 8);
lobbyScene.add(new THREE.AmbientLight(0x707590, 1.3));
const lk = new THREE.DirectionalLight(0xfff0dd, 2.4); lk.position.set(2, 4, 7); lobbyScene.add(lk);
const lr = new THREE.DirectionalLight(0xff2a2a, 2.2); lr.position.set(-6, 1, -3); lobbyScene.add(lr);
const lobbyHeads = [];
(async () => {
  for (let i = 0; i < ENEMY_ORDER.length; i++) {
    const def = ENEMIES[ENEMY_ORDER[i]];
    try {
      const { group } = await buildFace('/assets/faces/' + def.img, { height: 5.2, depth: 1.2, res: 110 });
      const a = (i / (ENEMY_ORDER.length - 1) - 0.5) * 1.9;
      group.position.set(Math.sin(a) * 11, 0.2 + Math.cos(i * 2.1) * 1.2 + (i % 2 ? 1.4 : -0.8), -6 - Math.cos(a) * 4 - (i % 2) * 4);
      group.userData.base = group.position.clone(); group.userData.i = i; lobbyScene.add(group); lobbyHeads.push(group);
    } catch (e) { console.warn(e); }
  }
})();
let mouseN = { x: 0, y: 0 };
addEventListener('mousemove', (e) => { if (!document.pointerLockElement) { mouseN.x = e.clientX / innerWidth - 0.5; mouseN.y = e.clientY / innerHeight - 0.5; } });

// =====================================================================================  UI helpers
function showScreen(name) {
  for (const id of ['menu', 'lobby', 'shop', 'gameover']) $(id).classList.toggle('hidden', id !== name);
  $('hud').classList.toggle('hidden', name !== null);
}
function toast(text, color = '#ff3b3b') {
  const d = document.createElement('div'); d.className = 'toast'; d.style.borderLeftColor = color; d.innerHTML = text; $('toasts').appendChild(d);
  setTimeout(() => d.remove(), 4300); while ($('toasts').children.length > 5) $('toasts').firstChild.remove();
}
function feed(html, sys = false) {
  const d = document.createElement('div'); if (sys) d.className = 'sys'; d.innerHTML = html;
  const f = $('feed'); f.appendChild(d); setTimeout(() => d.remove(), 12000); while (f.children.length > 7) f.firstChild.remove();
  const cl = $('chatlog'); if (cl) { const c = d.cloneNode(true); c.style.animation = 'none'; cl.appendChild(c); cl.scrollTop = 1e6; }
}
const infoOf = (id) => S.players.get(id)?.info || S.roster.find(p => p.id === id) || { name: '?', color: '#fff' };
const nameTag = (id) => { const i = infoOf(id); return `<b style="color:${i.color}">${esc(i.name)}</b>`; };

// =====================================================================================  RÉSEAU
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }

async function join() {
  const name = $('name').value.trim() || 'Joueur'; localStorage.setItem('pseudo', name);
  $('btn-join').disabled = true; $('menu-err').textContent = '';
  sfx.init();
  voice = new Voice({ send, sfx, hasLOS: (a, b, c, d) => (world ? world.hasLOS(a, b, c, d) : true) });
  if ($('use-mic').checked) {
    const st = await voice.init();
    if (st === 'insecure') { $('mic-note').classList.remove('hidden'); $('mic-note').innerHTML = micNoteInsecure(); }
    else if (st === 'denied') { $('mic-note').classList.remove('hidden'); $('mic-note').textContent = 'Micro refusé : tu pourras entendre les autres mais pas leur parler.'; }
  }
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  ws = new WebSocket(proto + location.host + '/ws');
  ws.onopen = () => send({ t: 'join', name });
  ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => { if (S.phase !== 'menu') { S.phase = 'menu'; cleanupLevel(); voice && voice.dropAll(); showScreen('menu'); $('btn-join').disabled = false; $('menu-err').textContent = 'Connexion au serveur perdue.'; document.exitPointerLock(); } };
  ws.onerror = () => { $('menu-err').textContent = 'Impossible de joindre le serveur.'; $('btn-join').disabled = false; };
}
function micNoteInsecure() {
  const hp = window.__info?.httpsPort;
  const url = hp ? `https://${location.hostname}:${hp}` : null;
  return `Le micro est bloqué en HTTP (sauf sur localhost).` + (url ? ` Ouvre <a href="${url}">${url}</a> (accepte l'avertissement du certificat) puis rejoins la partie.` : ' Utilise l\'adresse HTTPS affichée dans la console du serveur.');
}

function onMessage(m) {
  switch (m.t) {
    case 'full': $('menu-err').textContent = 'Partie pleine (6 joueurs max).'; $('btn-join').disabled = false; break;
    case 'welcome': S.myId = m.id; S.myColor = m.color; S.phase = 'lobby'; applyRoster(m); if (m.phase === 'lobby') showScreen('lobby'); else { showScreen('lobby'); feed('Une partie est en cours : tu rejoindras au prochain niveau.', true); } break;
    case 'roster': applyRoster(m); break;
    case 'lobby': S.phase = 'lobby'; cleanupLevel(); showScreen('lobby'); document.exitPointerLock(); S.ready = false; updateLobby(); break;
    case 'level': onLevel(m); break;
    case 'snap': onSnap(m); break;
    case 'ev': onEvent(m); break;
    case 'self': if (m.hp != null) me.hp = m.hp; if (m.ammo !== undefined) me.ammo = m.ammo; if (m.item !== undefined) { me.item = m.item; updateItemSlot(); } break;
    case 'contracts': S.contracts = m.list; renderContracts(); break;
    case 'chat': feed(`${nameTag(m.from)}: ${esc(m.text)}`); sfx.chat(); break;
    case 'rtc': voice && voice.onSignal(m.from, m.data); break;
    case 'complete': onComplete(m); break;
    case 'shop': S.wallet = m.wallet; S.upgrades = m.upgrades; renderShop(); if (m.bought) sfx.buy(); break;
    case 'gameover': onGameOver(m); break;
  }
}

function applyRoster(m) {
  S.roster = m.players; S.host = m.host; if (m.settings) S.settings = m.settings;
  const ids = new Set(m.players.map(p => p.id));
  for (const p of m.players) {
    const e = S.players.get(p.id);
    if (e) { e.info = p; } else S.players.set(p.id, { info: p, avatar: null, x: 0, z: 0, y: 1.7, yaw: 0, pitch: 0, alive: p.alive, hp: 100, carry: -1, speaking: false, crouch: 0, fl: 1 });
  }
  for (const [id, e] of [...S.players]) if (!ids.has(id)) { e.avatar && e.avatar.dispose(); S.players.delete(id); }
  voice && S.myId != null && voice.sync(m.players, S.myId);
  updateLobby(); renderTeam();
}

// =====================================================================================  LOBBY
function updateLobby() {
  const isHost = S.host === S.myId;
  $('roster').innerHTML = S.roster.map(p => `<div class="pl ${p.id === S.myId ? 'me' : ''}"><span class="dot" style="color:${p.color};background:${p.color}"></span><span class="nm">${esc(p.name)}</span>${p.host ? '<span class="tag">👑 hôte</span>' : ''}${p.late ? '<span class="tag">spectateur</span>' : ''}<span class="${p.ready ? 'ready' : 'notready'}">${p.ready ? '✔ prêt' : '… attend'}</span></div>`).join('');
  $('btn-start').disabled = !isHost;
  $('btn-start').textContent = isHost ? "Lancer l'expédition" : "L'hôte lance la partie";
  $('btn-ready').textContent = S.ready ? 'Pas prêt' : 'Je suis prêt';
  for (const id of ['set-diff', 'set-mode', 'set-voice']) $(id).disabled = !isHost;
  $('set-diff').value = S.settings.difficulty; $('set-mode').value = S.settings.mode; $('set-voice').checked = !!S.settings.voiceNoise;
  const n = S.roster.length, ready = S.roster.filter(p => p.ready).length;
  $('lobby-sub').textContent = `${n} joueur${n > 1 ? 's' : ''} connecté${n > 1 ? 's' : ''} · ${ready} prêt${ready > 1 ? 's' : ''}`;
  $('start-hint').textContent = isHost ? (ready === n ? 'Tout le monde est prêt !' : "Tu peux lancer quand tu veux — les autres n'ont pas besoin d'être prêts.") : "En attente de l'hôte…";
}
$('btn-ready').onclick = () => { S.ready = !S.ready; send({ t: 'ready', v: S.ready }); updateLobby(); };
$('btn-start').onclick = () => send({ t: 'start' });
for (const id of ['set-diff', 'set-mode', 'set-voice']) $(id).onchange = () => send({ t: 'settings', difficulty: $('set-diff').value, mode: $('set-mode').value, voiceNoise: $('set-voice').checked });
$('lobby-chat').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && e.target.value.trim()) { send({ t: 'chat', text: e.target.value }); e.target.value = ''; } });
$('enemies').innerHTML = ENEMY_ORDER.map(k => { const d = ENEMIES[k]; return `<div class="en"><img src="/assets/faces/${d.img}" alt=""><b style="color:${d.color}">${d.name}</b>${d.tag}</div>`; }).join('');
$('name').value = localStorage.getItem('pseudo') || '';
$('btn-join').onclick = join;
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
fetch('/info').then(r => r.json()).then(info => {
  window.__info = info;
  const urls = info.ips.map(ip => `https://${ip}:${info.httpsPort}`);
  $('join-info').innerHTML = `Tes amis rejoignent avec : ${urls.map(u => `<b>${u}</b>`).join(' · ')} <span style="opacity:.7">(le HTTPS active le micro ; accepter l'avertissement du certificat)</span>`;
  if (location.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(location.hostname)) { $('mic-note').classList.remove('hidden'); $('mic-note').innerHTML = micNoteInsecure(); }
}).catch(() => {});

// =====================================================================================  NIVEAU
function cleanupLevel() {
  if (world) { world.dispose(); world = null; }
  for (const e of S.players.values()) { e.avatar && e.avatar.dispose(); e.avatar = null; }
  for (const b of S.bots.values()) b.dispose(); S.bots.clear();
  for (const l of S.loot.values()) scene.remove(l.mesh); S.loot.clear();
  for (const k of S.pickups.values()) scene.remove(k.mesh); S.pickups.clear();
  for (const h of S.heads.values()) h.view.dispose(); S.heads.clear();
  for (const d of S.decoys) d.dispose(); S.decoys = [];
  for (const f of S.fx) scene.remove(f.mesh); S.fx = [];
  sfx.clearHums(); guide.count = 0; guidePath = [];
}

function onLevel(m) {
  cleanupLevel();
  S.level = m; S.phase = 'playing'; S.upgrades = m.upgrades; S.maxHp = m.maxHp; S.settings = m.settings; S.wallet = m.wallet;
  S.bank = m.bank; S.quota = m.quota; S.exitOpen = m.exitOpen; S.levers = m.levers.map(l => ({ ...l }));
  S.contracts = m.contracts || []; S.levelStart = performance.now();
  showScreen(null);
  world = new World(scene, m);
  scene.fog.density = 0.043 - Math.min(0.01, m.no * 0.0016);
  for (const l of m.loot) { const mesh = makeLootMesh(l.type); mesh.position.set(l.x, 0.4, l.z); scene.add(mesh); S.loot.set(l.id, { ...l, mesh, banked: false }); }
  for (const k of m.pickups) { const mesh = makePickupMesh(k.kind); mesh.position.set(k.x, 0.5, k.z); scene.add(mesh); S.pickups.set(k.id, { ...k, mesh }); }
  m.bots.forEach((b, i) => S.bots.set(b.id, new BotView(scene, b, sfx, i)));
  const sp = m.spawn.find(s => s.id === S.myId);
  me.maxStamina = 100 * (1 + 0.25 * m.upgrades.stamina);
  me.x = sp ? sp.x : m.start.x * T; me.z = sp ? sp.z : m.start.z * T; me.hp = sp ? sp.hp : S.maxHp;
  me.alive = !m.late; me.stamina = me.maxStamina; me.battery = 100; me.flash = true; me.carryId = -1; me.item = null; me.ammo = 0; me.soda = 0; me.exhausted = false; me.kx = me.kz = 0; me.vx = me.vz = 0;
  me.yaw = Math.random() * Math.PI * 2; me.pitch = 0; me.shake = 0; me.specIdx = 0; me.crouch = false;
  camera.position.set(me.x, PLAYER.height, me.z); me.y = PLAYER.height;
  m.levers.forEach(l => l.active && world.setLever(l.id, true, true));
  updateObjectives(); updateItemSlot(); renderTeam(); renderContracts();
  $('spec').classList.toggle('hidden', me.alive);
  toast(`NIVEAU ${m.no} — ${S.levers.length} leviers à activer`, '#ffd02b');
  if (m.no === 1) feed('Trouve les leviers, rapporte du butin au camion (zone verte), puis sors.', true);
  if (!document.pointerLockElement) $('pause').classList.remove('hidden');
  window.__game = { S, me, world, scene, camera, keys, sfx, voice, torch, send };
}

function updateObjectives() {
  const done = S.levers.filter(l => l.active).length, tot = S.levers.length;
  $('o-level').textContent = `NIVEAU ${S.level ? S.level.no : 1}  ·  ${S.settings.difficulty.toUpperCase()}${S.settings.mode === 'chaos' ? '  ·  CHAOS' : ''}`;
  $('o-levers').innerHTML = `⚡ LEVIERS <span class="${done === tot ? 'ok' : ''}">${done}/${tot}</span>`;
  $('o-loot').innerHTML = `💰 BUTIN <span class="${S.bank >= S.quota ? 'ok' : ''}">${S.bank} / ${S.quota} €</span>`;
  let txt;
  if (S.exitOpen) { const n = [...S.players.values()].filter(p => p.alive).length; txt = '<span class="ok">LA SORTIE EST OUVERTE ! Suis les flèches — tout le monde doit y être.</span>'; }
  else if (done < tot && S.bank < S.quota) txt = 'Active les leviers et rapporte du butin au camion.';
  else if (done < tot) txt = 'Quota atteint ! Il reste des leviers à activer.';
  else txt = 'Leviers OK ! Il manque du butin pour déverrouiller la sortie.';
  $('o-text').innerHTML = txt;
}

function updateItemSlot() {
  const parts = [];
  if (me.carryId >= 0) { const l = S.loot.get(me.carryId); if (l) parts.push(`📦 ${LOOT_BY_ID[l.type].name} <span style="color:#ffd02b">${Math.round(l.value * (l.cond ?? 1))} €</span> <span class="key">G</span> lâcher · <span class="key">clic droit</span> lancer`); }
  if (me.item === 'boombox') parts.push(`🔊 Enceinte leurre <span class="key">R</span> poser`);
  if (me.item === 'flashbang') parts.push(`💥 Grenade flash <span class="key">R</span> lancer`);
  if (me.item === 'pistol') parts.push(`🔫 Pistolet ×${me.ammo} <span class="key">clic gauche</span>`);
  if (me.soda > 0) parts.push(`⚡ Boost ${Math.ceil(me.soda)}s`);
  $('itemslot').innerHTML = parts.join('<br>');
}

function renderTeam() {
  if (S.phase !== 'playing') return;
  $('team').innerHTML = [...S.players.values()].map(p => {
    const you = p.info.id === S.myId, hp = you ? me.hp : p.hp, alive = you ? me.alive : p.alive;
    const speak = (you ? me.speaking : p.speaking) ? '🎙' : '';
    return `<div class="m ${alive ? '' : 'dead'}"><span class="dot" style="color:${p.info.color};background:${p.info.color};width:10px;height:10px"></span><span>${esc(p.info.name)}${you ? ' (toi)' : ''}</span>${alive ? `<span class="bar"><i style="width:${clamp(hp / S.maxHp * 100, 0, 100)}%"></i></span>` : '<span>☠</span>'}${p.carry >= 0 || (you && me.carryId >= 0) ? '📦' : ''}${speak}</div>`;
  }).join('');
}

// =====================================================================================  SNAPSHOTS & ÉVÉNEMENTS
function onSnap(m) {
  if (S.phase !== 'playing' || !world) return;
  const carried = new Set();
  for (const a of m.p) {
    const [id, x, y, z, yaw, pitch, cr, fl, hp, alive, carry, speaking] = a;
    const e = S.players.get(id); if (!e) continue;
    e.x = x; e.z = z; e.y = y; e.yaw = yaw; e.pitch = pitch; e.hp = hp; e.alive = !!alive; e.carry = carry; e.speaking = !!speaking;
    if (carry >= 0) carried.add(carry);
    if (id === S.myId) {
      me.hp = hp; me.serverAlive = !!alive; me.carryId = carry; me.speakingSrv = !!speaking;
      if (!alive && me.alive) die(); else if (alive && !me.alive && !S.level.late) { /* revive géré par événement */ }
      continue;
    }
    if (!e.avatar && alive) e.avatar = new Avatar(scene, e.info);
    if (e.avatar) { e.avatar.setTarget(x, y, z, yaw, pitch, cr, fl, speaking); e.avatar.setCarry(carry >= 0 && S.loot.get(carry) ? S.loot.get(carry).type : null); e.avatar.group.visible = !!alive; }
  }
  for (const l of S.loot.values()) { const by = [...S.players.values()].find(p => p.carry === l.id); l.by = by ? by.info.id : null; l.mesh.visible = !l.by && !l.banked; }
  for (const b of m.b) { const v = S.bots.get(b[0]); if (v) v.setTarget(b[1], b[2], b[3], b[4], b[5], b[6], b[7]); }
  // têtes à ressusciter
  const seen = new Set();
  for (const [pid, x, z, prog] of m.h) {
    seen.add(pid); let h = S.heads.get(pid);
    if (!h) { h = { view: new HeadView(scene, infoOf(pid)), x, z, prog }; S.heads.set(pid, h); }
    h.x = x; h.z = z; h.prog = prog;
  }
  for (const [pid, h] of [...S.heads]) if (!seen.has(pid)) { h.view.dispose(); S.heads.delete(pid); }
}

function botPos(id) { const b = S.bots.get(id); return b ? { x: b.x, z: b.z } : { x: me.x, z: me.z }; }

function onEvent(m) {
  switch (m.e) {
    case 'lever': {
      const l = S.levers[m.id]; if (!l) break; l.active = true; world.setLever(m.id, true);
      sfx.lever(l.x * T, l.z * T); toast(`${nameTag(m.by)} a activé un levier ! (${S.levers.filter(x => x.active).length}/${S.levers.length})`, '#3dff8a');
      feed('⚠ Le bruit a alerté les ennemis…', true); updateObjectives(); break;
    }
    case 'exit_open': S.exitOpen = true; world.setExitOpen(true); sfx.exitOpen(); toast('LA SORTIE EST OUVERTE !', '#55eeff'); updateObjectives(); break;
    case 'loot_pick': { const l = S.loot.get(m.id); if (l) { l.by = m.by; l.mesh.visible = false; } if (m.by === S.myId) { me.carryId = m.id; sfx.lootPick(); updateItemSlot(); } break; }
    case 'loot_drop': { const l = S.loot.get(m.id); if (l) { l.x = m.x; l.z = m.z; l.cond = m.cond; l.by = null; l.mesh.position.set(m.x, 0.4, m.z); l.mesh.visible = true; } if (m.by === S.myId || me.carryId === m.id) { me.carryId = -1; updateItemSlot(); } sfx.drop(); break; }
    case 'deposit': {
      const l = S.loot.get(m.id); if (l) { l.banked = true; scene.remove(l.mesh); }
      S.bank = m.bank; if (m.by === S.myId) { me.carryId = -1; updateItemSlot(); }
      sfx.deposit(m.amount); toast(`${nameTag(m.by)} dépose <span style="color:#ffd02b">+${m.amount} €</span>`, '#ffd02b'); updateObjectives(); break;
    }
    case 'pickup': {
      const k = S.pickups.get(m.id); if (k) { scene.remove(k.mesh); S.pickups.delete(m.id); }
      if (m.by === S.myId) {
        sfx.pickup(); const msg = PICKUPS[m.kind].msg;
        if (m.kind === 'battery') me.battery = Math.min(100, me.battery + 55);
        if (m.kind === 'soda') { me.soda = 12; me.stamina = me.maxStamina; me.exhausted = false; sfx.drink(); }
        toast(msg, PICKUPS[m.kind].color); updateItemSlot();
      }
      break;
    }
    case 'decoy': { const d = new DecoyView(scene, m); S.decoys.push(d); sfx.decoy(m.id, m.x, m.z, m.dur); feed('🔊 Enceinte leurre posée !', true); break; }
    case 'hit': {
      const bot = S.bots.get(m.bot);
      if (m.pid === S.myId) {
        me.shake = 1; $('dmg').style.transition = 'none'; $('dmg').style.opacity = '1'; requestAnimationFrame(() => { $('dmg').style.transition = 'opacity 1.1s'; $('dmg').style.opacity = '0'; });
        const dx = me.x - m.fx, dz = me.z - m.fz, d = Math.hypot(dx, dz) || 1; me.kx = dx / d * 14; me.kz = dz / d * 14;
        sfx.hurt(); sfx.scream();
        if (bot) { $('jumpimg').src = '/assets/faces/' + bot.def.img; const j = $('jump'); j.classList.remove('go'); void j.offsetWidth; j.classList.add('go'); toast(`<b style="color:${bot.def.color}">${bot.def.name}</b> t'a touché ! -${m.dmg} PV`, bot.def.color); }
      } else sfx.hurt();
      break;
    }
    case 'death': {
      toast(`${nameTag(m.pid)} est mort ☠ — ramenez sa tête !`, '#ff3b3b'); sfx.death();
      const e = S.players.get(m.pid); if (e) { e.alive = false; e.avatar && (e.avatar.group.visible = false); }
      renderTeam(); break;
    }
    case 'revive': {
      toast(`${nameTag(m.pid)} est de retour !`, '#3dff8a'); sfx.revive();
      const e = S.players.get(m.pid); if (e) e.alive = true;
      if (m.pid === S.myId) { me.alive = true; me.x = m.x; me.z = m.z; me.battery = Math.max(me.battery, 60); $('spec').classList.add('hidden'); feed('Tu as été ressuscité !', true); }
      renderTeam(); break;
    }
    case 'bot': {
      const b = S.bots.get(m.id); if (!b) break; const p = { x: b.x, z: b.z };
      if (m.kind === 'chase') { sfx.botStinger(p.x, p.z, 'chase'); if (m.pid === S.myId) toast(`<b style="color:${b.def.color}">${b.def.name}</b> te repère !`, b.def.color); }
      else if (m.kind === 'windup' || m.kind === 'charge' || m.kind === 'radio') { sfx.botStinger(p.x, p.z, m.kind); if (m.kind === 'radio') toast(`<b style="color:${b.def.color}">${b.def.name}</b> appelle les autres par radio !`, b.def.color); if (m.kind === 'windup') toast(`<b style="color:${b.def.color}">${b.def.name}</b> prépare une CHARGE !`, '#ff8a3d'); }
      break;
    }
    case 'stun': {
      const b = S.bots.get(m.id); if (!b) break; sfx.stunSting(b.x, b.z);
      const how = { flash: 'à la lampe', throw: 'avec un objet', shot: 'd\'une balle', bang: 'avec une flash' }[m.kind] || '';
      toast(`${m.by != null ? nameTag(m.by) + ' a étourdi ' : ''}<b style="color:${b.def.color}">${b.def.name}</b> ${how} 💫`, '#ffe14d'); break;
    }
    case 'ko': {
      const b = S.bots.get(m.id); if (b) sfx.koSound(b.x, b.z);
      toast(`${nameTag(m.by)} a mis <b style="color:${b ? b.def.color : '#fff'}">${b ? b.def.name : '?'}</b> KO ! <span style="color:#ffd02b">+${m.bounty} €</span>`, '#ff9a3d'); S.wallet += m.bounty; break;
    }
    case 'shot': {
      if (m.by !== S.myId) sfx.shot(m.x, m.z);
      addTracer(m.x, m.z, m.ex, m.ez);
      if (m.by === S.myId && m.hit >= 0) { const c = $('crosshair'); c.classList.add('hit'); setTimeout(() => c.classList.remove('hit'), 120); }
      break;
    }
    case 'throw': {
      const l = S.loot.get(m.id); if (l) { l.x = m.x; l.z = m.z; l.cond = m.cond; l.by = null; l.mesh.position.set(m.x, 0.4, m.z); l.mesh.visible = true; }
      if (m.by === S.myId || me.carryId === m.id) { me.carryId = -1; updateItemSlot(); }
      if (m.by !== S.myId) sfx.whoosh(); if (m.hit >= 0) sfx.drop();
      break;
    }
    case 'flash_throw': {
      sfx.whoosh();
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), new THREE.MeshBasicMaterial({ color: 0xdddddd }));
      addFx(g, m.fuse, (f, u) => { g.position.set(m.fx + (m.x - m.fx) * Math.min(1, u * 1.6), 0.15 + Math.sin(Math.min(1, u * 1.6) * Math.PI) * 1.1 + (1 - Math.min(1, u * 1.6)) * 1.1, m.fz + (m.z - m.fz) * Math.min(1, u * 1.6)); });
      break;
    }
    case 'flash': {
      sfx.flashBang(m.x, m.z);
      const s = glowSprite('w', 16, 1); s.position.set(m.x, 1.5, m.z);
      addFx(s, 0.7, (f, u) => { s.material.opacity = 1 - u; s.scale.setScalar(10 + u * 8); });
      if (me.alive || true) {
        const d = Math.hypot(camera.position.x - m.x, camera.position.z - m.z);
        if (d < 16 && (d < 3 || world.hasLOS(m.x, m.z, camera.position.x, camera.position.z))) {
          const dx = m.x - camera.position.x, dz = m.z - camera.position.z, dd = Math.hypot(dx, dz) || 1, dot = (-Math.sin(me.yaw) * dx - Math.cos(me.yaw) * dz) / dd;
          me.flashAmt = Math.max(me.flashAmt, clamp(1 - d / 16, 0.25, 1) * (dot > -0.3 ? 1 : 0.4)); sfx.flashHit();
        }
      }
      break;
    }
    case 'trick': {
      S.wallet += m.bonus; sfx.contract(); if (m.mult > 1) setTimeout(() => sfx.contract(), 120 * m.mult);
      const pop = document.createElement('div'); pop.className = 'trickpop' + (m.mult >= 3 ? ' big' : '');
      pop.innerHTML = `<div class="tn">★ ${esc(m.name)} ★</div><div class="tb">${nameTag(m.pid)} <span class="money">+${m.bonus} €</span>${m.mult > 1 ? ` <span class="cmb">COMBO ×${m.mult}</span>` : ''}</div>`;
      document.body.appendChild(pop); setTimeout(() => pop.remove(), 2300);
      if (m.pid === S.myId) { me.flashAmt = Math.max(me.flashAmt, 0.12); }
      break;
    }
    case 'secondwind': {
      toast(`💥 ${nameTag(m.pid)} encaisse un coup fatal et SE RELÈVE ! <span style="color:#ffd02b">(second souffle : ${m.left} restant${m.left > 1 ? 's' : ''})</span>`, '#ff9a3d'); sfx.revive();
      if (m.pid === S.myId) { me.flashAmt = Math.max(me.flashAmt, 0.5); me.shake = 1; }
      break;
    }
    case 'rush': toast('🚨 La sortie est ouverte : les ennemis se ruent dessus !', '#ff5a3d'); feed('Les chasseurs se postent autour de la sortie. Passez en force, en discrétion… ou en grenade.', true); break;
    case 'contract': sfx.contract(); toast(`📜 Contrat réussi : ${esc(m.desc)} <span style="color:#ffd02b">+${m.reward} €</span>`, '#ffd02b'); S.wallet += m.reward; break;
    case 'bonk': { const p = botPos(m.id); sfx.bonk(p.x, p.z); const b = S.bots.get(m.id); b && toast(`<b style="color:${b.def.color}">${b.def.name}</b> s'est pris le mur ! 😵`, '#bbb'); break; }
  }
}

function die() {
  me.alive = false; me.serverAlive = false; $('spec').classList.remove('hidden');
  toast('TU ES MORT ☠ — tes potes peuvent te ressusciter (E sur ta tête)', '#ff3b3b'); renderTeam();
}

// ---- fin de niveau / boutique / game over
function statsTable(stats, withDead = true) {
  return `<tr><th>Joueur</th><th>Butin</th><th>Leviers</th><th>Morts</th><th>Dégâts</th></tr>` + stats.map(s => `<tr><td><span class="dot" style="display:inline-block;color:${s.color};background:${s.color};width:10px;height:10px"></span> ${esc(s.name)}</td><td>${s.banked} €</td><td>${s.levers}</td><td>${s.deaths}</td><td>${s.dmg}</td></tr>`).join('');
}
function onComplete(m) {
  S.phase = 'shop'; S.wallet = m.wallet; S.upgrades = m.upgrades; document.exitPointerLock(); $('pause').classList.add('hidden');
  showScreen('shop'); sfx.exitOpen();
  const part = (label, v) => v > 0 ? ` · ${label} <span class="money">+${v} €</span>` : '';
  $('shop-sub').innerHTML = `Niveau ${m.level} terminé · butin revendu <span class="money">${m.bank} €</span> <span style="opacity:.6">(quota ${m.quota ?? '?'} €)</span>` +
    part('surplus de revente', m.surplus || 0) + part('négociateur', m.dealer || 0) + part('bonus d\'équipe', m.bonus);
  $('shop-stats').innerHTML = statsTable(m.stats);
  const ct = m.contracts || [], earned = ct.filter(c => c.done).reduce((s, c) => s + c.reward, 0);
  $('shop-contracts').innerHTML = ct.map(c => `<div style="color:${c.done ? '#3dff8a' : '#a55'}">${c.done ? '✔' : '✘'} ${esc(c.desc)} <b>${c.done ? '+' + c.reward + ' €' : ''}</b></div>`).join('') + `<div style="margin-top:6px">Total contrats : <span class="money" style="font-size:16px">+${earned} €</span></div>`;
  renderShop();
}
function renderShop() {
  const isHost = S.host === S.myId;
  $('wallet').textContent = `${S.wallet} €`;
  $('upgrades').innerHTML = Object.entries(UPGRADES).map(([k, u]) => {
    const lvl = S.upgrades[k], maxed = lvl >= u.max, cost = u.base * (1 + lvl);
    return `<div class="up"><div class="d"><b>${u.name}</b>${u.desc}</div><div class="pips">${'●'.repeat(lvl)}${'○'.repeat(u.max - lvl)}</div><button data-k="${k}" ${maxed || S.wallet < cost ? 'disabled' : ''}>${maxed ? 'MAX' : cost + ' €'}</button></div>`;
  }).join('');
  $('upgrades').querySelectorAll('button').forEach(b => b.onclick = () => send({ t: 'buy', key: b.dataset.k }));
  $('btn-next').disabled = !isHost; $('btn-quit').disabled = !isHost;
  $('shop-wait').textContent = isHost ? 'Tu es l\'hôte : lance le niveau quand tout le monde a fini ses achats.' : 'En attente de l\'hôte… (tu peux acheter des améliorations pour l\'équipe)';
}
$('btn-next').onclick = () => send({ t: 'next' });
$('btn-quit').onclick = () => send({ t: 'lobby' });
function onGameOver(m) {
  S.phase = 'gameover'; document.exitPointerLock(); $('pause').classList.add('hidden'); showScreen('gameover'); sfx.death();
  $('go-sub').textContent = `Vous avez tenu jusqu'au niveau ${m.level}.`;
  $('go-stats').innerHTML = statsTable(m.stats);
  const best = (key, fn) => { const s = [...m.stats].sort((a, b) => b[key] - a[key])[0]; return s && s[key] > 0 ? fn(s) : null; };
  $('go-awards').innerHTML = [
    best('banked', s => `🏆 <b>Pilleur</b> : ${esc(s.name)} (${s.banked} € rapportés)`),
    best('deaths', s => `💀 <b>Pigeon</b> : ${esc(s.name)} (${s.deaths} mort${s.deaths > 1 ? 's' : ''})`),
    best('levers', s => `⚡ <b>Électricien</b> : ${esc(s.name)} (${s.levers} leviers)`),
    best('style', s => `🎪 <b>Showman</b> : ${esc(s.name)} (${s.style} € de trickshots)`),
    best('dmg', s => `🥊 <b>Punching-ball</b> : ${esc(s.name)} (${s.dmg} dégâts encaissés)`),
  ].filter(Boolean).join('<br>');
  const isHost = S.host === S.myId; $('btn-go-lobby').disabled = !isHost; $('go-wait').textContent = isHost ? '' : "En attente de l'hôte…";
}
$('btn-go-lobby').onclick = () => send({ t: 'lobby' });

// ---- effets temporaires (tracés de balles, grenades, éclairs) + contrats
function addFx(mesh, life, upd) { scene.add(mesh); const f = { mesh, age: 0, life, upd }; S.fx.push(f); return f; }
function updateFx(dt) {
  S.fx = S.fx.filter(f => { f.age += dt; if (f.age >= f.life) { scene.remove(f.mesh); return false; } f.upd && f.upd(f, f.age / f.life); return true; });
}
function addTracer(x1, z1, x2, z2) {
  const a = new THREE.Vector3(x1, 1.35, z1), b = new THREE.Vector3(x2, 1.35, z2), dir = b.clone().sub(a), len = dir.length(); if (len < 0.1) return;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, len, 5), new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.copy(a).addScaledVector(dir, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  addFx(m, 0.12, (f, u) => { m.material.opacity = 0.9 * (1 - u); });
}
function renderContracts() {
  const el = $('contracts'); if (!el || !S.contracts) return;
  const left = (c) => { const rest = Math.max(0, c.target - (performance.now() - S.levelStart) / 1000); return `${Math.floor(rest / 60)}:${String(Math.floor(rest % 60)).padStart(2, '0')}`; };
  el.innerHTML = '<div class="ch">📜 CONTRATS BONUS</div>' + S.contracts.map(c => {
    const state = c.done ? 'done' : c.failed ? 'fail' : '';
    let extra = '';
    if (!c.done && !c.failed) { if (c.kind === 'speed') extra = ` <span class="p">${left(c)}</span>`; else if (c.target > 1) extra = ` <span class="p">${c.progress}/${c.target}</span>`; }
    return `<div class="c ${state}">${c.done ? '✔' : c.failed ? '✘' : '○'} ${esc(c.desc)}${extra} <span class="r">+${c.reward} €</span></div>`;
  }).join('');
}

// =====================================================================================  ENTRÉES
function relock() { if (S.phase === 'playing' && !typing && document.body.requestPointerLock) { try { const r = document.body.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch {} } }
$('pause').addEventListener('click', () => { sfx.init(); relock(); });
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === document.body;
  if (S.phase === 'playing') $('pause').classList.toggle('hidden', locked || typing);
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== document.body || !me.alive) return;
  me.yaw -= e.movementX * 0.0022; me.pitch = clamp(me.pitch - e.movementY * 0.0022, -1.45, 1.45);
});
document.addEventListener('contextmenu', (e) => { if (S.phase === 'playing') e.preventDefault(); });
document.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== document.body && !DEBUG) return;
  if (S.phase !== 'playing') return;
  if (!me.alive) { me.specIdx++; return; }
  const now = performance.now(), base = { x: +me.x.toFixed(2), z: +me.z.toFixed(2), yaw: +me.yaw.toFixed(3), pitch: +me.pitch.toFixed(3) };
  if (e.button === 2 || (e.button === 0 && !(me.item === 'pistol' && me.ammo > 0))) {            // lancer le butin porté
    if (me.carryId >= 0 && now - me.lastAct > 500) { me.lastAct = now; send({ t: 'throw', ...base }); sfx.whoosh(); }
  } else if (e.button === 0 && me.item === 'pistol' && me.ammo > 0 && now - me.lastAct > 380) {   // tirer
    me.lastAct = now; send({ t: 'shoot', ...base }); sfx.shot(); viewModel.recoil = 1; me.ammo--; updateItemSlot();
  }
});

document.addEventListener('keydown', (e) => {
  if (typing) {
    if (e.key === 'Enter') { const v = $('chatin').value.trim(); if (v) send({ t: 'chat', text: v }); closeChat(); }
    else if (e.key === 'Escape') closeChat();
    e.stopPropagation(); return;
  }
  if (e.repeat) { keys[e.code] = true; return; }
  keys[e.code] = true;
  if (S.phase !== 'playing') return;
  if (e.code === 'KeyF' && me.alive) { if (me.battery > 0) { me.flash = !me.flash; sfx.click(me.flash); } else sfx.batteryLow(); }
  if (e.code === 'KeyG' && me.alive && me.carryId >= 0) send({ t: 'drop' });
  if (e.code === 'KeyR' && me.alive && me.item) send({ t: 'use' });
  if (e.code === 'KeyE' && me.alive) tryInteract(true);
  if (e.code === 'KeyV') toggleMic();
  if (e.code === 'KeyT') { e.preventDefault(); openChat(); }
  if (e.code === 'Tab') { e.preventDefault(); $('score').classList.remove('hidden'); renderScore(); }
  if (!me.alive && (e.code === 'ArrowRight' || e.code === 'ArrowLeft' || e.code === 'KeyD' || e.code === 'KeyA')) me.specIdx += (e.code === 'ArrowLeft' || e.code === 'KeyA') ? -1 : 1;
});
document.addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'Tab') $('score').classList.add('hidden'); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

function openChat() { typing = true; document.exitPointerLock(); $('chatbox').classList.remove('hidden'); $('feed').style.bottom = '60px'; $('chatin').value = ''; $('chatin').focus(); $('pause').classList.add('hidden'); }
function closeChat() { typing = false; $('chatbox').classList.add('hidden'); $('feed').style.bottom = '22px'; $('chatin').blur(); relock(); }
function toggleMic() {
  if (!voice || voice.status !== 'ok') { toast('Micro indisponible', '#c55'); return; }
  me.micOn = !me.micOn; voice.setMic(me.micOn); toast(me.micOn ? '🎙 Micro activé' : '🔇 Micro coupé', me.micOn ? '#3dff8a' : '#c55');
}
function renderScore() {
  $('score-t').innerHTML = `<tr><th>Joueur</th><th>État</th><th>PV</th></tr>` + [...S.players.values()].map(p => { const you = p.info.id === S.myId; return `<tr><td style="color:${p.info.color}">${esc(p.info.name)}${you ? ' (toi)' : ''}</td><td>${(you ? me.alive : p.alive) ? 'en vie' : '☠ mort'}</td><td>${Math.round(you ? me.hp : p.hp)}</td></tr>`; }).join('');
}

// ---- interactions (E)
function computeTarget() {
  if (!me.alive || !S.level) return null;
  let best = null, bd = 1e9;
  const consider = (d, o) => { if (d < bd) { bd = d; best = o; } };
  S.levers.forEach(l => { if (!l.active) { const d = Math.hypot(l.x * T - me.x, l.z * T - me.z); if (d < 3.2) consider(d, { kind: 'lever', id: l.id, text: 'ACTIVER LE LEVIER  <span class="key">E</span>' }); } });
  if (me.carryId < 0) for (const l of S.loot.values()) if (!l.banked && !l.by) { const d = Math.hypot(l.x - me.x, l.z - me.z); if (d < 3.0) consider(d, { kind: 'loot', id: l.id, text: `RAMASSER : ${LOOT_BY_ID[l.type].name} (${Math.round(l.value * (l.cond ?? 1))} €)  <span class="key">E</span>` }); }
  for (const k of S.pickups.values()) { const d = Math.hypot(k.x - me.x, k.z - me.z); if (d < 2.8 && !(['boombox', 'flashbang', 'pistol'].includes(k.kind) && me.item)) consider(d, { kind: 'pickup', id: k.id, text: `PRENDRE : ${PICKUPS[k.kind].name}  <span class="key">E</span>` }); }
  for (const [pid, h] of S.heads) { const d = Math.hypot(h.x - me.x, h.z - me.z); if (d < 3.0) consider(d - 0.5, { kind: 'revive', id: pid, hold: true, prog: h.prog, text: `MAINTIENS <span class="key">E</span> POUR RESSUSCITER ${esc(infoOf(pid).name)}` }); }
  return best;
}
function tryInteract(pressed) {
  const tg = computeTarget(); if (!tg || tg.hold) return;
  if (performance.now() - me.interactT < 300) return; me.interactT = performance.now();
  send({ t: 'interact', kind: tg.kind, id: tg.id });
}

// =====================================================================================  BOUCLE
let prev = performance.now(), T0 = performance.now(), hudT = 0, miniT = 0, reviveSend = 0, sendT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - prev) / 1000, 0.1); prev = now; const t = (now - T0) / 1000;
  try {
    if (S.phase === 'playing' && world) updatePlaying(dt, t);
    else updateLobbyBackdrop(dt, t);
  } catch (e) { console.error(e); }
  renderer.render(S.phase === 'playing' && world ? scene : lobbyScene, S.phase === 'playing' && world ? camera : lobbyCam);
}

function updateLobbyBackdrop(dt, t) {
  for (const h of lobbyHeads) {
    const i = h.userData.i, b = h.userData.base;
    h.position.set(b.x + Math.sin(t * 0.3 + i) * 0.4, b.y + Math.sin(t * 0.8 + i * 1.7) * 0.25, b.z);
    const tx = (mouseN.x * 2 - (b.x / 14)) * 0.8, ty = mouseN.y * 0.4;
    h.rotation.y = damp(h.rotation.y, clamp(-b.x * 0.05 + tx + Math.sin(t * 0.5 + i) * 0.25, -1.1, 1.1), 3, dt); h.rotation.x = damp(h.rotation.x, ty, 3, dt);
  }
  lobbyCam.position.x = Math.sin(t * 0.12) * 0.8;
}

function updatePlaying(dt, t) {
  const locked = document.pointerLockElement === document.body || DEBUG;

  // ---------------- joueur local
  if (me.alive) { for (const e of S.players.values()) if (e.avatar && e.avatar.spectated) e.avatar.setSpectated(false); updateMovement(dt, t, locked); } else updateSpectator(dt, t);

  // ---------------- entités distantes
  for (const e of S.players.values()) if (e.avatar) { const a = e.avatar, px = a.x, pz = a.z; a.update(dt, t); const mv = Math.hypot(a.x - px, a.z - pz); e.stepAcc = (e.stepAcc || 0) + mv; if (e.stepAcc > 2.7 && e.alive) { e.stepAcc = 0; sfx.stepAt(a.x, a.z, mv / Math.max(dt, 1e-3) > 9.5); } }
  const listener = { x: camera.position.x, z: camera.position.z };
  let threat = 0;
  for (const b of S.bots.values()) {
    b.update(dt, t, nearestPlayerTo(b), listener);
    if (b.state !== 0 && b.state !== 10 && b.state !== 11) { const d = Math.hypot(b.x - listener.x, b.z - listener.z); const ch = b.state === 3 || b.state === 6 || b.state === 7; threat = Math.max(threat, ch ? 1 - d / 30 : 0.7 * (1 - d / 11)); }
  }
  me.threat = damp(me.threat, clamp(threat, 0, 1), 4, dt);
  for (const [pid, h] of S.heads) h.view.set(h.x, h.z, h.prog, t);
  for (const l of S.loot.values()) if (l.mesh.visible) { l.mesh.position.y = 0.42 + Math.sin(t * 2 + l.id) * 0.06; l.mesh.rotation.y += dt * 0.8; if (l.mesh.userData.glow) l.mesh.userData.glow.material.opacity = 0.22 + Math.sin(t * 3 + l.id) * 0.1; }
  for (const k of S.pickups.values()) { k.mesh.position.y = 0.55 + Math.sin(t * 2.4 + k.id) * 0.07; k.mesh.rotation.y += dt * 1.1; }
  for (const d of S.decoys) d.update(t); S.decoys = S.decoys.filter(d => { if (d.done) { d.dispose(); return false; } return true; });
  world.update(t, dt, camera.position);
  updateFx(dt);
  me.flashAmt = Math.max(0, me.flashAmt - dt * 0.45); $('flash').style.opacity = String(me.flashAmt);

  // ---------------- lampe, audio, effets
  updateFlashlight(dt, t);
  sfx.setListener(camera.position, camera.rotation.y);
  heartbeat(dt);
  voiceTick(dt);
  updateDust(dt); updateGuide(dt, t);
  $('threat').style.opacity = String(clamp(me.threat * 0.9, 0, 0.9) * (0.75 + Math.sin(t * 9) * 0.25));

  // ---------------- HUD
  hudT += dt; if (hudT > 0.12) { hudT = 0; updateHUD(); }
  miniT += dt; if (miniT > 0.05) { miniT = 0; drawMinimap(t); }
}

function nearestPlayerTo(b) {
  let best = null, bd = 1e9;
  if (me.alive) { bd = Math.hypot(me.x - b.x, me.z - b.z); best = { x: me.x, z: me.z }; }
  for (const e of S.players.values()) if (e.avatar && e.alive) { const d = Math.hypot(e.avatar.x - b.x, e.avatar.z - b.z); if (d < bd) { bd = d; best = { x: e.avatar.x, z: e.avatar.z }; } }
  return best;
}

// ---------------- déplacements
function updateMovement(dt, t, locked) {
  const up = S.upgrades;
  let fw = 0, st = 0;
  if (locked && !typing) {
    if (keys.KeyW || keys.ArrowUp) fw += 1; if (keys.KeyS || keys.ArrowDown) fw -= 1;
    if (keys.KeyD || keys.ArrowRight) st += 1; if (keys.KeyA || keys.ArrowLeft) st -= 1;
  }
  const wantCrouch = locked && !typing && !!keys.KeyC;
  const inHole = world.isHole(tileOf(me.x), tileOf(me.z));
  me.crouch = wantCrouch || inHole;
  const moving = fw !== 0 || st !== 0;
  const carryW = me.carryId >= 0 && S.loot.get(me.carryId) ? LOOT_BY_ID[S.loot.get(me.carryId).type].weight : 0;
  let speed = PLAYER.walk, run = false;
  if (me.crouch) speed = PLAYER.crouch;
  else if (locked && (keys.ShiftLeft || keys.ShiftRight) && moving && (me.stamina > 0 || me.soda > 0) && !me.exhausted) { speed = PLAYER.run; run = true; }
  if (me.soda > 0) { speed *= 1.22; me.soda -= dt; if (me.soda <= 0) updateItemSlot(); }
  speed *= 1 + 0.05 * (up.speed || 0);                                        // « Jambes de feu »
  speed *= 1 - carryW * (1 - 0.30 * (up.strength || 0));                      // « Gants de force »
  if (run && me.soda <= 0) { me.stamina -= 22 * dt; if (me.stamina <= 0) { me.stamina = 0; me.exhausted = true; } me.regenT = 0.9; }
  else { me.regenT -= dt; if (me.regenT <= 0) me.stamina = Math.min(me.maxStamina, me.stamina + (me.crouch ? 20 : 13) * dt); if (me.exhausted && me.stamina > me.maxStamina * 0.25) me.exhausted = false; }

  const sy = Math.sin(me.yaw), cy = Math.cos(me.yaw);
  const wx = (-sy * fw + cy * st), wz = (-cy * fw - sy * st);
  const wl = Math.hypot(wx, wz) || 1;
  const tvx = moving ? wx / wl * speed : 0, tvz = moving ? wz / wl * speed : 0;
  const acc = moving ? 14 : 18;
  me.vx = damp(me.vx, tvx, acc, dt); me.vz = damp(me.vz, tvz, acc, dt);
  me.kx = damp(me.kx, 0, 5, dt); me.kz = damp(me.kz, 0, 5, dt);
  const pos = { x: me.x + (me.vx + me.kx) * dt, z: me.z + (me.vz + me.kz) * dt };
  world.collide(pos, PLAYER.radius, me.crouch);
  const moved = Math.hypot(pos.x - me.x, pos.z - me.z); me.x = pos.x; me.z = pos.z;
  const sp = moved / Math.max(dt, 1e-3);

  // pas, balancement de caméra
  me.stepAcc += moved; const stride = run ? 3.2 : 2.5;
  if (me.stepAcc > stride) { me.stepAcc = 0; sfx.footstep(run, me.crouch); }
  me.bob += sp * dt * (run ? 1.5 : 1.15);
  const eye = me.crouch ? PLAYER.crouchH : PLAYER.height;
  me.y = damp(me.y, eye, 12, dt);
  const bobAmp = clamp(sp / 8, 0, 1) * (run ? 0.07 : 0.045);
  camera.position.set(me.x, me.y + Math.sin(me.bob * 2.2) * bobAmp, me.z);
  me.shake = Math.max(0, me.shake - dt * 1.8);
  const sh = me.shake * me.shake * 0.08;
  camera.rotation.set(me.pitch + (Math.random() - 0.5) * sh + Math.sin(me.bob * 2.2) * 0.002 * sp, me.yaw + (Math.random() - 0.5) * sh, -st * 0.012 + Math.sin(me.bob * 1.1) * 0.003 * clamp(sp / 8, 0, 1));
  me.fov = damp(me.fov, run ? 92 : me.crouch ? 78 : 83, 8, dt); if (Math.abs(camera.fov - me.fov) > 0.05) { camera.fov = me.fov; camera.updateProjectionMatrix(); }

  // réseau : état à 20 Hz
  sendT += dt; if (sendT >= 0.05) { sendT = 0; send({ t: 'st', x: +me.x.toFixed(2), z: +me.z.toFixed(2), y: +me.y.toFixed(2), yaw: +me.yaw.toFixed(3), pitch: +me.pitch.toFixed(3), c: me.crouch ? 1 : 0, f: me.flash && me.battery > 0 ? 1 : 0 }); }

  // interaction
  const tg = computeTarget(); const pr = $('prompt');
  if (tg && locked) {
    pr.classList.remove('hidden'); $('prompt-t').innerHTML = tg.text;
    const pb = $('prompt-pb'); pb.classList.toggle('hidden', !tg.hold); if (tg.hold) pb.firstChild.style.width = Math.round((tg.prog || 0) * 100) + '%';
    if (tg.hold && keys.KeyE) { reviveSend += dt; if (reviveSend > 0.18) { reviveSend = 0; send({ t: 'interact', kind: 'revive', id: tg.id }); } }
  } else pr.classList.add('hidden');
  viewModel.setCarry(me.carryId >= 0 && S.loot.get(me.carryId) ? S.loot.get(me.carryId).type : null);
  viewModel.group.visible = true;
  viewModel.gun.visible = me.item === 'pistol'; viewModel.recoil = Math.max(0, viewModel.recoil - dt * 6);
  viewModel.gun.position.z = -0.5 + viewModel.recoil * 0.09; viewModel.gun.rotation.x = viewModel.recoil * 0.3;
  // viseur : s'allume quand la lampe aveugle un ennemi
  let ab = 0; const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
  for (const b of S.bots.values()) { if (!b.blind || b.state === 10) continue; const dx = b.x - me.x, dz = b.z - me.z, d = Math.hypot(dx, dz) || 1; if (d < 14 && (fx * dx + fz * dz) / d > 0.94) ab = Math.max(ab, b.blind); }
  me.aimBlind = ab; const ch = $('crosshair'); ch.classList.toggle('lit', ab > 0.05); ch.style.transform = `scale(${1 + ab * 3.2})`;
  viewModel.torch.position.y = -0.22 + Math.sin(me.bob * 2.2) * 0.006 * clamp(sp / 6, 0, 1); viewModel.carry.position.y = -0.32 + Math.sin(me.bob * 2.2 + 1) * 0.01 * clamp(sp / 6, 0, 1);
}

// ---------------- spectateur
function updateSpectator(dt, t) {
  $('prompt').classList.add('hidden'); viewModel.group.visible = false;
  const targets = [...S.players.values()].filter(p => p.info.id !== S.myId && p.alive && p.avatar);
  for (const p of S.players.values()) if (p.avatar) { p.avatar.group.visible = p.alive; p.avatar.setSpectated(false); }
  if (!targets.length) { $('spec').innerHTML = '<b>Tu es mort ☠</b><br>Plus personne à suivre…'; torch.visible = false; return; }
  const tg = targets[((me.specIdx % targets.length) + targets.length) % targets.length], a = tg.avatar;
  a.setSpectated(true);
  camera.position.set(a.x, a.crouch > 0.5 ? 0.95 : 1.65, a.z);
  camera.rotation.set(a.pitch, a.yaw, 0);
  me.x = a.x; me.z = a.z;
  $('spec').innerHTML = `<b>Tu es mort ☠</b> — tu observes <b style="color:${tg.info.color}">${esc(tg.info.name)}</b><br><span class="key">clic</span> / <span class="key">←</span> <span class="key">→</span> changer · un équipier peut te ressusciter en restant sur ta tête`;
}

// ---------------- lampe torche
function updateFlashlight(dt, t) {
  rig.position.copy(camera.position);
  rig.quaternion.slerp(camera.quaternion, 1 - Math.exp(-(me.alive ? 15 : 40) * dt));          // léger retard = sensation de poids
  if (!me.alive) { torch.visible = false; return; }
  const up = S.upgrades;
  if (me.flash && me.battery > 0) me.battery = Math.max(0, me.battery - 0.62 * (1 - 0.25 * up.battery) * dt);
  let k = me.battery > 25 ? 1 : me.battery / 25;
  if (me.battery <= 0 && me.flash) { me.flash = false; sfx.batteryLow(); toast('Batterie vide ! Trouve des piles.', '#ffd02b'); }
  // la lampe vacille quand un ennemi est proche
  const fl = me.threat > 0.35 && Math.random() < me.threat * 0.22 ? 0.1 + Math.random() * 0.4 : 1;
  me.flick = damp(me.flick, fl, 40, dt);
  if (me.battery < 25 && me.battery > 0 && Math.random() < 0.04) me.flick = 0.15;
  const on = me.flash && me.battery > 0;
  torch.visible = on; torch.intensity = TORCH_POWER * k * me.flick;
  viewModel.setLight(on, k * me.flick);
}

// ---------------- audio / voix
function heartbeat(dt) {
  if (me.threat < 0.12 || !me.alive) return;
  me.hbT -= dt; if (me.hbT <= 0) { sfx.heartbeat(me.threat); me.hbT = 1.15 - me.threat * 0.8; }
}
let voiceNoiseT = 0, lastSpeak = false;
function voiceTick(dt) {
  if (!voice) return;
  const state = new Map(); for (const [id, e] of S.players) state.set(id, { x: e.avatar ? e.avatar.x : e.x, z: e.avatar ? e.avatar.z : e.z, alive: e.alive });
  voice.update(camera.position, me.alive, state);
  const lvl = voice.level(); const speaking = lvl > 0.11 && me.micOn;
  me.speaking = speaking;
  if (speaking !== lastSpeak) { lastSpeak = speaking; send({ t: 'speaking', v: speaking }); }
  voiceNoiseT += dt; if (speaking && voiceNoiseT > 0.3) { voiceNoiseT = 0; send({ t: 'noise', lvl }); }
  const m = $('mic'); m.classList.remove('hidden');
  if (voice.status !== 'ok') { m.className = 'off'; m.textContent = voice.status === 'insecure' ? '🎙 micro indisponible (HTTP)' : '🎙 micro désactivé'; }
  else { m.className = !me.micOn ? 'off' : speaking ? 'talk' : ''; m.textContent = !me.micOn ? '🔇 micro coupé (V)' : speaking ? '🎙 tu parles…' : '🎙 micro (V pour couper)'; }
}

function updateDust(dt) {
  const p = dustGeo.attributes.position.array;
  for (let i = 0; i < DUST; i++) {
    const v = dustVel[i]; p[i * 3] += v[0] * dt; p[i * 3 + 1] += v[1] * dt; p[i * 3 + 2] += v[2] * dt;
    for (let a = 0; a < 3; a += 2) { if (p[i * 3 + a] > 12) p[i * 3 + a] -= 24; if (p[i * 3 + a] < -12) p[i * 3 + a] += 24; }
    if (p[i * 3 + 1] > WALL_H - 0.2) p[i * 3 + 1] = 0.2; if (p[i * 3 + 1] < 0.1) p[i * 3 + 1] = WALL_H - 0.3;
  }
  dustGeo.attributes.position.needsUpdate = true; dust.position.set(camera.position.x, 0, camera.position.z);
}

// ---------------- flèches de guidage (sortie si ouverte, sinon camion quand on porte du butin)
function updateGuide(dt, t) {
  let target = null, color = 0x55eeff;
  if (S.exitOpen) target = S.level.exitApproach; else if (me.carryId >= 0) { target = { x: Math.round(world.truckCenter.x / T), z: Math.round(world.truckCenter.z / T) }; color = 0x3dff8a; }
  if (!target || !me.alive) { guide.count = 0; return; }
  guideMat.color.setHex(color);
  guideTimer -= dt;
  if (guideTimer <= 0) { guideTimer = 0.4; guidePath = world.pathTo(tileOf(me.x), tileOf(me.z), target.x, target.z).map(p => ({ x: p.x * T, z: p.z * T })); }
  if (guidePath.length < 2) { guide.count = 0; return; }
  const dummy = new THREE.Object3D(); let n = 0; const spacing = 2.6, off = (t * 2.4) % spacing;
  const segs = []; let total = 0;
  for (let i = 0; i < guidePath.length - 1; i++) { const a = guidePath[i], b = guidePath[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz); segs.push({ a, dx, dz, len, start: total }); total += len; }
  let si = 0;
  for (let d = off; d < total && n < 100; d += spacing) {
    while (si < segs.length - 1 && d > segs[si].start + segs[si].len) si++;
    const sg = segs[si], u = clamp((d - sg.start) / (sg.len || 1), 0, 1), x = sg.a.x + sg.dx * u, z = sg.a.z + sg.dz * u;
    dummy.position.set(x, 0.06, z); dummy.rotation.set(0, Math.atan2(-sg.dx, -sg.dz), 0);
    dummy.scale.setScalar(0.18 + 0.5 * clamp(1 - Math.hypot(x - me.x, z - me.z) / 40, 0, 1)); dummy.updateMatrix(); guide.setMatrixAt(n++, dummy.matrix);
  }
  guide.count = n; guide.instanceMatrix.needsUpdate = true;
}

// ---------------- HUD
function updateHUD() {
  $('bars').classList.toggle('hidden', !me.alive); $('itemslot').classList.toggle('hidden', !me.alive);
  $('hpbar').querySelector('i').style.width = clamp(me.hp / S.maxHp * 100, 0, 100) + '%'; $('hptxt').textContent = `${Math.max(0, Math.round(me.hp))} PV`;
  $('stbar').querySelector('i').style.width = clamp(me.stamina / me.maxStamina * 100, 0, 100) + '%';
  $('stbar').querySelector('i').style.background = me.exhausted ? 'linear-gradient(#ff8888,#aa3333)' : '';
  $('batbar').querySelector('i').style.width = clamp(me.battery, 0, 100) + '%';
  $('batbar').querySelector('i').style.background = me.battery < 25 ? 'linear-gradient(#ff9966,#c83000)' : '';
  updateItemSlot(); renderTeam(); renderContracts();
  const exitN = S.exitOpen && S.level ? [...S.players.values()].filter(p => p.alive).length : 0;
  if (S.exitOpen) updateObjectives();
}

const mm = $('minimap'), mmx = mm.getContext('2d');
function drawMinimap(t) {
  const s = 200, cell = 15, px = me.x / T, pz = me.z / T;
  mmx.fillStyle = '#050508'; mmx.fillRect(0, 0, s, s);
  const range = Math.ceil(s / 2 / cell) + 1, g = world.grid, tr = S.level.truck;
  for (let z = Math.floor(pz) - range; z <= Math.ceil(pz) + range; z++) for (let x = Math.floor(px) - range; x <= Math.ceil(px) + range; x++) {
    if (x < 0 || z < 0 || x >= world.w || z >= world.h) continue;
    const sx = (x - 0.5 - px) * cell + s / 2, sz = (z - 0.5 - pz) * cell + s / 2, v = g[z][x];
    if (v === 1) { mmx.fillStyle = '#3d3d4a'; mmx.fillRect(sx, sz, cell, cell); }
    else if (v === 2) { mmx.fillStyle = '#4a3f12'; mmx.fillRect(sx, sz, cell, cell); mmx.strokeStyle = '#e6b800'; mmx.strokeRect(sx + 2, sz + 2, cell - 4, cell - 4); }
    else if (v === 3) { mmx.fillStyle = '#6a1010'; mmx.fillRect(sx, sz, cell, cell); }
    else { mmx.fillStyle = (x >= tr.x0 && x <= tr.x1 && z >= tr.z0 && z <= tr.z1) ? '#0e3a22' : '#12121a'; mmx.fillRect(sx, sz, cell, cell); }
    if (x === S.level.exit.x && z === S.level.exit.z && S.exitOpen) { mmx.fillStyle = '#55eeff'; mmx.fillRect(sx + 2, sz + 2, cell - 4, cell - 4); }
  }
  const P = (wx, wz) => [(wx / T - px) * cell + s / 2, (wz / T - pz) * cell + s / 2];
  for (const l of S.levers) { const [x, y] = P(l.x * T, l.z * T); mmx.fillStyle = l.active ? '#3dff8a' : '#ffd02b'; mmx.beginPath(); mmx.arc(x, y, 4.5, 0, 7); mmx.fill(); }
  for (const l of S.loot.values()) if (!l.banked && !l.by) { const [x, y] = P(l.x, l.z); if (Math.abs(x - s / 2) < s / 2 && Math.abs(y - s / 2) < s / 2) { mmx.fillStyle = '#ffd02b'; mmx.fillRect(x - 2, y - 2, 4, 4); } }
  for (const [pid, h] of S.heads) { const [x, y] = P(h.x, h.z); mmx.fillStyle = '#fff'; mmx.font = '12px sans-serif'; mmx.fillText('☠', x - 6, y + 4); }
  for (const e of S.players.values()) if (e.info.id !== S.myId && e.alive) { const [x, y] = P(e.avatar ? e.avatar.x : e.x, e.avatar ? e.avatar.z : e.z); mmx.fillStyle = e.info.color; mmx.beginPath(); mmx.arc(x, y, 4, 0, 7); mmx.fill(); }
  for (const b of S.bots.values()) {
    if (b.state === 0 || b.state === 11) continue; const [x, y] = P(b.x, b.z);
    if (Math.hypot(x - s / 2, y - s / 2) > s / 2 + 6) continue;
    const ch = b.state === 3 || b.state === 6 || b.state === 7;
    mmx.fillStyle = b.state === 10 ? '#888' : ch ? (Math.sin(t * 14) > 0 ? '#ff2222' : '#ff9999') : '#c01818'; mmx.beginPath(); mmx.arc(x, y, ch ? 5.5 : 4.5, 0, 7); mmx.fill(); mmx.strokeStyle = b.def.color; mmx.lineWidth = 1.5; mmx.stroke();
  }
  mmx.save(); mmx.translate(s / 2, s / 2); mmx.rotate(-camera.rotation.y); mmx.fillStyle = me.alive ? '#fff' : '#888'; mmx.beginPath(); mmx.moveTo(0, -8); mmx.lineTo(5.5, 6); mmx.lineTo(0, 3); mmx.lineTo(-5.5, 6); mmx.fill(); mmx.restore();
}

document.getElementById('btn-quality').onclick = (e) => { e.stopPropagation(); applyQuality(QUALS[(QUALS.indexOf(quality) + 1) % QUALS.length]); };
applyQuality(quality);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); lobbyCam.aspect = innerWidth / innerHeight; lobbyCam.updateProjectionMatrix();
});
showScreen('menu');
requestAnimationFrame(frame);
