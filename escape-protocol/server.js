// Escape Protocol — serveur de jeu (HTTP + HTTPS + WebSocket). Lancer : node server.js
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { TILE as T, MAX_PLAYERS, PLAYER, PLAYER_COLORS, ENEMY_ORDER, LOOT, PICKUPS, UPGRADES, DIFFICULTY, ECONOMY, emptyUpgrades } from './public/js/shared.js';
import { generateLevel } from './server/gen.js';
import { makeBots, updateBots, stunBot, koBot, alertAt, wake, hasLOS, blocksSight, tileOf, S } from './server/ai.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const HTTP_PORT = +process.env.PORT || 3001, HTTPS_PORT = +process.env.HTTPS_PORT || 3443;
const LOOT_BY_ID = Object.fromEntries(LOOT.map(l => [l.id, l]));
const TICK = 1 / 20;

// =============================================================================================== état global
const G = {
  phase: 'lobby',                       // lobby | playing | shop | gameover
  settings: { difficulty: 'normal', mode: 'normal', voiceNoise: true },
  players: new Map(), nextId: 1, hostId: null,
  levelNo: 1, wallet: 0, upgrades: emptyUpgrades(), stunBonus: 0,
  L: null, noises: [], evq: [], diff: DIFFICULTY.normal,
};
const maxHp = () => PLAYER.maxHp + 20 * G.upgrades.health;
const ammoMax = () => 6 + 2 * G.upgrades.arsenal;
const alivePlayers = () => [...G.players.values()].filter(p => p.inLevel && p.alive);

// =============================================================================================== réseau
function sendTo(p, m) { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(m)); }
function bcast(m, except = null) { const s = JSON.stringify(m); for (const p of G.players.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(s); }
G.ev = (e) => G.evq.push({ t: 'ev', ...e });
const flushEvents = () => { for (const e of G.evq) bcast(e); G.evq.length = 0; };

const rosterInfo = () => [...G.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, host: p.id === G.hostId, ready: p.ready, late: p.late, alive: p.alive }));
const rosterMsg = (t = 'roster') => ({ t, players: rosterInfo(), host: G.hostId, settings: G.settings });
const statsList = () => [...G.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, ...p.stats }));

function addPlayer(ws, name) {
  if (G.players.size >= MAX_PLAYERS) { ws.send(JSON.stringify({ t: 'full' })); ws.close(); return null; }
  const used = new Set([...G.players.values()].map(p => p.color));
  const color = PLAYER_COLORS.find(c => !used.has(c)) || PLAYER_COLORS[0];
  const p = {
    id: G.nextId++, ws, name: String(name || 'Joueur').replace(/[<>&"]/g, '').trim().slice(0, 16) || 'Joueur', color, ready: false,
    late: G.phase !== 'lobby', inLevel: false, alive: false, hp: 100, x: 0, y: PLAYER.height, z: 0, yaw: 0, pitch: 0, c: 0, f: 1, vx: 0, vz: 0, spd: 0, lastSt: 0, carry: -1,
    speaking: false, item: null, ammo: 0, lastShot: 0, head: null, crumbT: 0, stats: { banked: 0, levers: 0, deaths: 0, dmg: 0, style: 0 },
    yawHist: [], lastYaw: null, combo: 0, comboT: -99,
    sw: 0, invuln: 0, lastHurt: -99, regenAcc: 0, lastHpSent: 100,
  };
  G.players.set(p.id, p);
  if (G.hostId == null) G.hostId = p.id;
  return p;
}

function removePlayer(p) {
  if (!G.players.has(p.id)) return;
  if (p.carry >= 0) dropLoot(p);
  G.players.delete(p.id);
  if (G.hostId === p.id) G.hostId = G.players.size ? [...G.players.keys()][0] : null;
  if (!G.players.size) { G.settings = { difficulty: 'normal', mode: 'normal', voiceNoise: true }; resetToLobby(); return; }
  bcast(rosterMsg());
  if (G.phase === 'playing') checkGameOver();
}

// =============================================================================================== niveaux
function startGame() {
  G.levelNo = 1; G.wallet = 0; G.upgrades = emptyUpgrades();
  for (const p of G.players.values()) p.stats = { banked: 0, levers: 0, deaths: 0, dmg: 0, style: 0 };
  startLevel(1);
}

function resetToLobby() {
  G.phase = 'lobby'; G.L = null; G.levelNo = 1;
  for (const p of G.players.values()) { p.ready = false; p.late = false; p.inLevel = false; p.alive = false; p.carry = -1; p.item = null; p.ammo = 0; p.head = null; }
  bcast({ t: 'lobby' }); bcast(rosterMsg());
}

function makeContracts(no) {
  const mm = Math.floor((300 + no * 30) / 60), ss = (300 + no * 30) % 60;
  const pool = [
    { kind: 'speed', desc: `Sortir en moins de ${mm}:${String(ss).padStart(2, '0')}`, reward: 450, target: 300 + no * 30 },
    { kind: 'nodeath', desc: 'Personne ne meurt', reward: 350, target: 1 },
    { kind: 'loot', desc: 'Rapporter 5 objets au camion', reward: 300, target: 5 },
    { kind: 'ko', desc: 'Mettre un ennemi KO', reward: 400, target: 1 },
    { kind: 'stun', desc: 'Étourdir 3 ennemis à la lampe', reward: 250, target: 3 },
    { kind: 'surplus', desc: 'Vendre 30% de butin EN PLUS du quota', reward: 500, target: 1 },
  ];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, 3).map((c, i) => ({ id: i, progress: 0, done: false, failed: false, ...c }));
}

function startLevel(no) {
  G.levelNo = no; G.diff = DIFFICULTY[G.settings.difficulty] || DIFFICULTY.normal;
  const participants = [...G.players.values()];
  const gen = generateLevel(no, participants.length);
  const nBots = G.settings.mode === 'chaos' ? 6 : Math.max(1, Math.min(6, 1 + Math.ceil(no * 0.75) + G.diff.botCount));
  const L = {
    ...gen, t: 0, alarm: false, exitOpen: false, bank: 0, decoys: [], crumbs: [], flashes: [], nextDecoy: 1, contracts: makeContracts(no), exitOpenSent: false,
    loot: new Map(gen.loot.map(l => [l.id, { ...l, cond: 1, by: null, banked: false, lastBy: null }])),
    pickups: new Map(gen.pickups.map(k => [k.id, { ...k }])),
    deaths: 0,
  };
  L.bots = makeBots(G, ENEMY_ORDER.slice(0, nBots), gen.botSpawns);
  G.L = L; G.phase = 'playing'; G.noises = []; G.stunBonus = 0.8 * G.upgrades.flashkit;

  // kit de départ des améliorations : « Arsenal » = pistolet, « Kit anti-monstres » = grenade flash (une case d'objet seulement :
  // si on a les deux, la grenade est posée près du camion, une par joueur)
  if (G.upgrades.flashkit > 0 && G.upgrades.arsenal > 0) {
    participants.forEach((p, i) => { const k = L.pickups.size + 100 + i; L.pickups.set(k, { id: k, kind: 'flashbang', x: L.start.x * T + (i - (participants.length - 1) / 2) * 1.6, z: L.start.z * T + 5.5 }); });
  }

  const offs = [[-3, -3], [3, -3], [-3, 3], [3, 3], [0, -3], [0, 3]];
  const spawn = [];
  participants.forEach((p, i) => {
    const o = offs[i % offs.length];
    p.late = false; p.inLevel = true; p.alive = true; p.hp = maxHp(); p.carry = -1; p.head = null; p.item = null; p.ammo = 0; p.c = 0; p.f = 1; p.spd = 0; p.speaking = false;
    p.sw = G.upgrades.secondwind; p.invuln = 0; p.lastHurt = -99; p.regenAcc = 0; p.lastHpSent = p.hp;
    if (G.upgrades.arsenal > 0) { p.item = 'pistol'; p.ammo = ammoMax(); }
    else if (G.upgrades.flashkit > 0) p.item = 'flashbang';
    p.x = L.start.x * T + o[0]; p.z = L.start.z * T + o[1]; p.y = PLAYER.height; p.crumbT = 0; p.lastSt = 0;
    spawn.push({ id: p.id, x: p.x, z: p.z, hp: p.hp });
  });
  const msg = {
    t: 'level', no, w: L.w, h: L.h, grid: L.grid.map(r => r.join('')), seed: L.seed, truck: L.truck, start: L.start, exit: L.exit, exitApproach: L.exitApproach, exitOpen: false,
    levers: L.levers.map(l => ({ ...l })), loot: [...L.loot.values()].map(l => ({ id: l.id, type: l.type, x: +l.x.toFixed(2), z: +l.z.toFixed(2), value: l.value })),
    pickups: [...L.pickups.values()].map(k => ({ id: k.id, kind: k.kind, x: k.x, z: k.z })),
    bots: L.bots.map(b => ({ id: b.id, key: b.key })), spawn, upgrades: G.upgrades, maxHp: maxHp(), settings: G.settings, wallet: G.wallet, bank: 0, quota: L.quota,
    contracts: L.contracts, late: false,
  };
  bcast(msg); bcast(rosterMsg());
  for (const p of participants) if (p.item) sendTo(p, { t: 'self', item: p.item, ammo: p.ammo });     // le client remet son objet à zéro à l'arrivée du niveau
  console.log(`[niveau ${no}] ${L.w}x${L.h} · ${participants.length} joueur(s) · ${nBots} ennemi(s) · ${L.levers.length} leviers · quota ${L.quota} €`);
}

// =============================================================================================== règles
const inTruck = (x, z) => { const tx = tileOf(x), tz = tileOf(z), t = G.L.truck; return tx >= t.x0 && tx <= t.x1 && tz >= t.z0 && tz <= t.z1; };
const contractsMsg = () => ({ t: 'contracts', list: G.L.contracts });

function bumpContract(kind, n = 1) {
  let changed = false;
  for (const c of G.L.contracts) {
    if (c.kind !== kind || c.done || c.failed) continue;
    c.progress = Math.min(c.target, c.progress + n); changed = true;
    if (c.progress >= c.target) { c.done = true; c.paid = true; G.wallet += c.reward; G.ev({ e: 'contract', desc: c.desc, reward: c.reward }); }
  }
  if (changed) bcast(contractsMsg());
}

G.onStun = (b, kind, by) => { if (kind === 'flash' && by != null) bumpContract('stun'); };
G.onKo = (b, by, bounty) => { G.wallet += bounty; bumpContract('ko'); };

G.hurt = (p, bot) => {
  if (p.invuln > G.L.t) return;
  const dmg = Math.max(1, Math.round(bot.def.dmg * G.diff.dmg * (1 - 0.10 * G.upgrades.armor)));
  p.lastHurt = G.L.t; p.hp = Math.max(0, p.hp - dmg); p.stats.dmg += dmg;
  G.ev({ e: 'hit', bot: bot.id, pid: p.id, fx: +bot.x.toFixed(2), fz: +bot.z.toFixed(2), dmg });
  if (p.hp <= 0 && p.sw > 0) {                          // « Second souffle » : le coup fatal te laisse debout
    p.sw--; p.hp = Math.round(maxHp() * 0.35); p.invuln = G.L.t + 2.0;
    G.ev({ e: 'secondwind', pid: p.id, left: p.sw });
  }
  p.lastHpSent = p.hp; sendTo(p, { t: 'self', hp: p.hp });
  if (p.hp <= 0) killPlayer(p);
};

function killPlayer(p) {
  if (!p.alive) return;
  if (p.carry >= 0) dropLoot(p);
  p.alive = false; p.stats.deaths++; p.head = { x: p.x, z: p.z, prog: 0, last: -9 };
  p.item = null; p.ammo = 0; p.speaking = false; G.L.deaths++;
  G.ev({ e: 'death', pid: p.id });
  for (const c of G.L.contracts) if (c.kind === 'nodeath' && !c.done) c.failed = true;
  bcast(contractsMsg()); bcast(rosterMsg());
  checkGameOver();
}

function checkGameOver() {
  if (G.phase !== 'playing') return;
  if (G.players.size && !alivePlayers().length) {
    G.phase = 'gameover';
    bcast({ t: 'gameover', level: G.levelNo, stats: statsList() });
  }
}

function revivePlayer(p) {
  p.alive = true; p.hp = Math.round(maxHp() * Math.min(1, 0.5 + 0.15 * G.upgrades.medic)); const h = p.head; p.x = h.x; p.z = h.z; p.head = null;
  p.invuln = G.L.t + 1.5; p.sw = Math.max(p.sw, 0); p.lastHpSent = p.hp;
  G.ev({ e: 'revive', pid: p.id, x: h.x, z: h.z });
  sendTo(p, { t: 'self', hp: p.hp }); bcast(rosterMsg());
}

function dropLoot(p, x = p.x, z = p.z) {
  const l = G.L && G.L.loot.get(p.carry); p.carry = -1; if (!l) return;
  l.by = null; l.x = x; l.z = z; l.lastBy = p.id;
  G.ev({ e: 'loot_drop', id: l.id, x: +x.toFixed(2), z: +z.toFixed(2), cond: l.cond, by: p.id });
}

function checkExit() {
  const L = G.L; if (L.exitOpen) return;
  if (L.levers.every(l => l.active) && L.bank >= L.quota) {
    L.exitOpen = true; L.grid[L.exit.z][L.exit.x] = 0; G.ev({ e: 'exit_open' });
    // la ruée : les chasseurs, l'intercepteur et le gardien se postent autour de la sortie
    for (const b of L.bots) { wake(G, b); if (['guardian', 'interceptor', 'hunter'].includes(b.role) && (b.state === S.PATROL || b.state === S.SEARCH)) { b.path = []; b.pi = 0; setBotPatrol(b); } }
    G.ev({ e: 'rush' });
  }
}
const setBotPatrol = (b) => { b.state = S.PATROL; b.stateT = 0; };

function deposit(l, byId) {
  const L = G.L, amount = Math.round(l.value * l.cond); l.banked = true; L.bank += amount;
  const p = G.players.get(byId); if (p) { p.stats.banked += amount; if (p.carry === l.id) p.carry = -1; }
  G.ev({ e: 'deposit', id: l.id, by: byId, amount, bank: L.bank });
  bumpContract('loot'); checkExit();
}

function completeLevel() {
  const L = G.L, alive = alivePlayers().length;
  G.phase = 'shop';
  // revente du butin au camion : butin vendu + surplus au-delà du quota (+25%) + « Négociateur » + bonus d'équipe
  const bonus = ECONOMY.levelBonus * G.levelNo + ECONOMY.aliveBonus * alive;
  const surplus = Math.round(Math.max(0, L.bank - L.quota) * ECONOMY.surplusBonus);
  const dealer = Math.round(L.bank * 0.10 * G.upgrades.dealer);
  let wallet = G.wallet + L.bank + surplus + dealer + bonus;
  for (const c of L.contracts) {
    if (c.kind === 'speed') { if (L.t <= c.target) { c.done = true; wallet += c.reward; } else c.failed = true; }
    else if (c.kind === 'nodeath') { if (!c.failed) { c.done = true; wallet += c.reward; } }
    else if (c.kind === 'surplus') { if (L.bank >= L.quota * 1.3) { c.done = true; wallet += c.reward; } else c.failed = true; }
  }
  G.wallet = wallet;
  bcast({ t: 'complete', level: G.levelNo, bank: L.bank, quota: L.quota, surplus, dealer, bonus, stats: statsList(), wallet: G.wallet, upgrades: G.upgrades, contracts: L.contracts });
  console.log(`[niveau ${G.levelNo}] terminé · butin ${L.bank} €/${L.quota} € · surplus +${surplus} · négo +${dealer} · temps ${Math.round(L.t)} s`);
}

// =============================================================================================== messages client
function dirOf(yaw) { return { x: -Math.sin(yaw), z: -Math.cos(yaw) }; }

function handle(p, m) {
  const L = G.L, playing = G.phase === 'playing' && L && p.inLevel;
  switch (m.t) {
    case 'ready': if (G.phase === 'lobby') { p.ready = !!m.v; bcast(rosterMsg()); } break;
    case 'settings':
      if (p.id !== G.hostId || G.phase !== 'lobby') break;
      if (DIFFICULTY[m.difficulty]) G.settings.difficulty = m.difficulty;
      if (m.mode === 'normal' || m.mode === 'chaos') G.settings.mode = m.mode;
      G.settings.voiceNoise = !!m.voiceNoise; bcast(rosterMsg()); break;
    case 'start': if (p.id === G.hostId && G.phase === 'lobby') startGame(); break;
    case 'next': if (p.id === G.hostId && G.phase === 'shop') startLevel(G.levelNo + 1); break;
    case 'lobby': if (p.id === G.hostId && G.phase !== 'lobby') resetToLobby(); break;
    case 'chat': { const text = String(m.text || '').trim().slice(0, 200); if (text) bcast({ t: 'chat', from: p.id, text }); break; }
    case 'rtc': { const to = G.players.get(m.to); if (to && m.data) sendTo(to, { t: 'rtc', from: p.id, data: m.data }); break; }
    case 'speaking': p.speaking = !!m.v; break;
    case 'noise': if (playing && p.alive && G.settings.voiceNoise) { const lvl = Math.max(0, Math.min(1, +m.lvl || 0)); G.noises.push({ x: p.x, z: p.z, r: 5 + lvl * 22, pid: p.id }); } break;
    case 'buy': {
      if (G.phase !== 'shop') break; const u = UPGRADES[m.key]; if (!u) break;
      const lvl = G.upgrades[m.key], cost = u.base * (1 + lvl);
      if (lvl < u.max && G.wallet >= cost) { G.wallet -= cost; G.upgrades[m.key]++; bcast({ t: 'shop', wallet: G.wallet, upgrades: G.upgrades, bought: true }); }
      else sendTo(p, { t: 'shop', wallet: G.wallet, upgrades: G.upgrades, bought: false });
      break;
    }
    case 'st': {
      if (!playing || !p.alive) break;
      const now = performance.now() / 1000, dt = now - p.lastSt;
      let x = +m.x, z = +m.z; if (!Number.isFinite(x) || !Number.isFinite(z)) break;
      x = Math.max(0, Math.min((L.w - 1) * T, x)); z = Math.max(0, Math.min((L.h - 1) * T, z));
      if (p.lastSt && dt > 0.015 && dt < 0.5) { const d = Math.hypot(x - p.x, z - p.z); p.spd = 0.55 * p.spd + 0.45 * Math.min(25, d / dt); p.vx = 0.5 * p.vx + 0.5 * (x - p.x) / dt; p.vz = 0.5 * p.vz + 0.5 * (z - p.z) / dt; }
      // rotation cumulée sur ~1,3 s : sert à détecter les 360°
      const yawNew = +m.yaw || 0;
      if (p.lastYaw != null) { let d = yawNew - p.lastYaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; p.yawHist.push({ t: now, d }); }
      p.lastYaw = yawNew; while (p.yawHist.length && now - p.yawHist[0].t > 1.3) p.yawHist.shift();
      p.lastSt = now; p.x = x; p.z = z; p.y = +m.y || PLAYER.height; p.yaw = +m.yaw || 0; p.pitch = +m.pitch || 0; p.c = m.c ? 1 : 0; p.f = m.f ? 1 : 0;
      break;
    }
    case 'interact': if (playing && p.alive) interact(p, m); break;
    case 'drop': if (playing && p.alive && p.carry >= 0) dropLoot(p); break;
    case 'throw': if (playing && p.alive && p.carry >= 0) throwLoot(p, m); break;
    case 'use': if (playing && p.alive) useItem(p); break;
    case 'shoot': if (playing && p.alive) shoot(p, m); break;
  }
}

function interact(p, m) {
  const L = G.L;
  if (m.kind === 'lever') {
    const lv = L.levers[m.id]; if (!lv || lv.active || Math.hypot(lv.x * T - p.x, lv.z * T - p.z) > 4.2) return;
    lv.active = true; p.stats.levers++; G.ev({ e: 'lever', id: lv.id, by: p.id });
    if (!L.alarm) { L.alarm = true; for (const b of L.bots) wake(G, b); }
    for (const b of L.bots) if (b.role === 'guardian' && b.state !== S.KO) { alertAt(G, lv.x * T, lv.z * T, null, true); break; }
    alertAt(G, lv.x * T, lv.z * T, null, true); checkExit();
  } else if (m.kind === 'loot') {
    const l = L.loot.get(m.id); if (!l || l.banked || l.by != null || p.carry >= 0 || Math.hypot(l.x - p.x, l.z - p.z) > 4) return;
    l.by = p.id; l.lastBy = p.id; p.carry = l.id; G.ev({ e: 'loot_pick', id: l.id, by: p.id });
  } else if (m.kind === 'pickup') {
    const k = L.pickups.get(m.id); if (!k || Math.hypot(k.x - p.x, k.z - p.z) > 3.8) return;
    if (['boombox', 'flashbang', 'pistol'].includes(k.kind) && p.item) return;
    L.pickups.delete(k.id); G.ev({ e: 'pickup', id: k.id, kind: k.kind, by: p.id });
    if (k.kind === 'medkit') { p.hp = Math.min(maxHp(), p.hp + 55); sendTo(p, { t: 'self', hp: p.hp }); }
    else if (k.kind === 'boombox' || k.kind === 'flashbang') { p.item = k.kind; sendTo(p, { t: 'self', item: p.item, ammo: 0 }); }
    else if (k.kind === 'pistol') { p.item = 'pistol'; p.ammo = ammoMax(); sendTo(p, { t: 'self', item: 'pistol', ammo: p.ammo }); }
  } else if (m.kind === 'revive') {
    const t = G.players.get(m.id); if (!t || t.alive || !t.head || !t.inLevel || t === p) return;
    if (Math.hypot(t.head.x - p.x, t.head.z - p.z) > 3.8) return;
    t.head.prog += 0.065 * (1 + 0.35 * G.upgrades.medic); t.head.last = L.t;
    if (t.head.prog >= 1) revivePlayer(t);
  }
}

// ---- TRICKSHOTS : des coups de style rapportent de l'argent ; enchaînés en moins de 10 s, ils se multiplient (x2, x3, x4)
const spinOf = (p) => {            // plus grand tour accompli dans UN seul sens sur ~1,3 s (un petit mouvement de visée en sens inverse ne gâche pas le 360)
  const now = performance.now() / 1000; let pos = 0, neg = 0;
  for (const h of p.yawHist) if (now - h.t <= 1.3) { if (h.d > 0) pos += h.d; else neg -= h.d; }
  return Math.max(pos, neg);
};
function trick(p, name, base) {
  const L = G.L; if (!p || !L) return;
  p.combo = (L.t - p.comboT < 10) ? p.combo + 1 : 1; p.comboT = L.t;
  const mult = Math.min(4, p.combo), bonus = base * mult;
  G.wallet += bonus; p.stats.style += bonus;
  G.ev({ e: 'trick', pid: p.id, name, bonus, mult });
}
G.onChargeMiss = (b, pid) => { const p = G.players.get(pid); if (p && p.alive) trick(p, 'TORÉADOR — charge esquivée !', 200); };

function raymarch(L, x, z, dx, dz, maxLen, step = 0.25, hitBots = true, radius = 0.85) {
  let px = x, pz = z, hit = null;
  for (let d = step; d <= maxLen; d += step) {
    const nx = x + dx * d, nz = z + dz * d;
    if (blocksSight(L, tileOf(nx), tileOf(nz))) break;
    px = nx; pz = nz;
    if (hitBots) { const b = L.bots.find(b => b.state !== S.DORMANT && b.state !== S.KO && Math.hypot(b.x - nx, b.z - nz) < radius); if (b) { hit = b; break; } }
  }
  return { x: px, z: pz, hit };
}

function throwLoot(p, m) {
  const L = G.L, l = L.loot.get(p.carry); if (!l) return;
  const dir = dirOf(+m.yaw || p.yaw), r = raymarch(L, p.x, p.z, dir.x, dir.z, 11, 0.3, true, 1.0);
  const fromOutside = !inTruck(p.x, p.z), thrown = Math.hypot(r.x - p.x, r.z - p.z);
  l.by = null; l.lastBy = p.id; p.carry = -1; l.x = r.x; l.z = r.z; l.cond = Math.max(0.25, +(l.cond - (r.hit ? 0.15 : 0.1)).toFixed(2));
  G.ev({ e: 'throw', id: l.id, x: +l.x.toFixed(2), z: +l.z.toFixed(2), cond: l.cond, by: p.id, hit: r.hit ? r.hit.id : -1 });
  G.noises.push({ x: l.x, z: l.z, r: 13, pid: p.id });
  if (fromOutside && inTruck(l.x, l.z) && thrown >= 6) trick(p, 'PANIER ! — butin lancé dans le camion', 250);
  if (r.hit) { if (thrown >= 5) trick(p, 'BOWLING — monstre cueilli au butin', 120); stunBot(G, r.hit, 'throw', p.id, 2.6); }
}

function shoot(p, m) {
  const L = G.L, now = performance.now();
  if (p.item !== 'pistol' || p.ammo <= 0 || now - p.lastShot < 280) return;
  p.lastShot = now; p.ammo--; if (p.ammo <= 0) { p.item = null; p.ammo = 0; }
  sendTo(p, { t: 'self', item: p.item, ammo: p.ammo });
  const dir = dirOf(+m.yaw || p.yaw), r = raymarch(L, p.x, p.z, dir.x, dir.z, 30, 0.25, true, 0.9);
  G.ev({ e: 'shot', by: p.id, x: +p.x.toFixed(2), z: +p.z.toFixed(2), ex: +r.x.toFixed(2), ez: +r.z.toFixed(2), hit: r.hit ? r.hit.id : -1 });
  G.noises.push({ x: p.x, z: p.z, r: 22, pid: p.id });
  if (r.hit) {
    const b = r.hit, far = Math.hypot(b.x - p.x, b.z - p.z);
    if (spinOf(p) >= 5.8) trick(p, '360° NO-SCOPE', 300);
    if (far >= 20) trick(p, 'SNIPER — tir à ' + Math.round(far) + ' m', 200);
    if (b.blind >= 0.5 || b.stunT > 0) trick(p, 'COMBO LAMPE → BALLE', 150);
    b.koHp--;
    if (b.koHp <= 0) koBot(G, b, p.id); else stunBot(G, b, 'shot', p.id, 1.4);
  }
}

function useItem(p) {
  const L = G.L;
  if (p.item === 'boombox') {
    const id = L.nextDecoy++, dur = 14; L.decoys.push({ id, x: p.x, z: p.z, until: L.t + dur });
    G.ev({ e: 'decoy', id, x: +p.x.toFixed(2), z: +p.z.toFixed(2), dur });
    p.item = null; sendTo(p, { t: 'self', item: null });
  } else if (p.item === 'flashbang') {
    const dir = dirOf(p.yaw), r = raymarch(L, p.x, p.z, dir.x, dir.z, 8, 0.3, false), fuse = 1.1;
    L.flashes.push({ at: L.t + fuse, x: r.x, z: r.z, by: p.id });
    G.ev({ e: 'flash_throw', fx: +p.x.toFixed(2), fz: +p.z.toFixed(2), x: +r.x.toFixed(2), z: +r.z.toFixed(2), fuse });
    p.item = null; sendTo(p, { t: 'self', item: null });
  }
}

// =============================================================================================== boucle de simulation
let lastTick = performance.now();
setInterval(() => {
  const nowMs = performance.now(), dt = Math.min(0.2, (nowMs - lastTick) / 1000); lastTick = nowMs;
  if (G.phase !== 'playing' || !G.L) return;
  const L = G.L; L.t += dt;
  const shoes = 1 - 0.2 * G.upgrades.shoes, now = performance.now() / 1000;

  for (const p of alivePlayers()) {
    if (now - p.lastSt > 0.4) p.spd *= 0.8;
    let r = p.spd > 9.5 ? 15 : p.spd > 1.8 ? 8 : 0; if (p.c) r *= 0.35;
    if (r > 0) G.noises.push({ x: p.x, z: p.z, r: r * shoes, pid: p.id });
    p.crumbT -= dt; if (p.crumbT <= 0 && p.spd > 1) { p.crumbT = 0.5; L.crumbs.push({ x: p.x, z: p.z, t: L.t, pid: p.id }); if (L.crumbs.length > 240) L.crumbs.shift(); }
    // « Régénération » : on regagne des PV tant qu'on n'a pas été touché depuis 6 s
    if (G.upgrades.regen > 0 && p.hp < maxHp() && L.t - p.lastHurt > 6) {
      p.regenAcc += dt * (0.8 + 0.7 * G.upgrades.regen); p.hp = Math.min(maxHp(), p.hp + Math.floor(p.regenAcc)); p.regenAcc %= 1;
      if (Math.abs(p.hp - p.lastHpSent) >= 2 || p.hp === maxHp()) { p.lastHpSent = p.hp; sendTo(p, { t: 'self', hp: Math.round(p.hp) }); }
    }
  }
  // têtes à ressusciter : la progression retombe si personne n'insiste
  for (const p of G.players.values()) if (p.head && L.t - p.head.last > 0.4) p.head.prog = Math.max(0, p.head.prog - 0.35 * dt);

  updateBots(G, dt); G.noises = [];
  if (G.phase !== 'playing') { flushEvents(); return; }

  // dépôt automatique au camion (porté ou posé dedans)
  for (const l of L.loot.values()) {
    if (l.banked) continue;
    if (l.by != null) { const p = G.players.get(l.by); if (p && p.alive && inTruck(p.x, p.z)) deposit(l, p.id); }
    else if (inTruck(l.x, l.z)) deposit(l, l.lastBy);
  }
  // enceintes expirées, grenades flash
  L.decoys = L.decoys.filter(d => d.until > L.t);
  for (const f of L.flashes.filter(f => f.at <= L.t)) {
    G.ev({ e: 'flash', x: +f.x.toFixed(2), z: +f.z.toFixed(2) });
    let caught = 0;
    for (const b of L.bots) { const d = Math.hypot(b.x - f.x, b.z - f.z); if (d < 14 && (d < 3 || hasLOS(L, f.x, f.z, b.x, b.z))) { stunBot(G, b, 'bang', f.by, 4.5); if (b.stunT > 0) caught++; } }
    const thrower = G.players.get(f.by);
    if (caught >= 3) trick(thrower, 'STRIKE ! ' + caught + ' monstres d\'un coup', 300); else if (caught === 2) trick(thrower, 'DOUBLE FLASH', 120);
    G.noises.push({ x: f.x, z: f.z, r: 20, pid: f.by });
  }
  L.flashes = L.flashes.filter(f => f.at > L.t);
  // contrat chrono : échoue quand le temps est écoulé
  for (const c of L.contracts) if (c.kind === 'speed' && !c.failed && !c.done && L.t > c.target) { c.failed = true; bcast(contractsMsg()); }

  // sortie : tout le monde (vivant) dans la case de la porte
  if (L.exitOpen) {
    const al = alivePlayers();
    if (al.length && al.every(p => Math.abs(p.x - L.exit.x * T) < T / 2 + 0.2 && Math.abs(p.z - L.exit.z * T) < T / 2)) { completeLevel(); flushEvents(); return; }
  }

  // snapshot
  const r2 = (v) => Math.round(v * 100) / 100;
  const snap = {
    t: 'snap',
    p: [...G.players.values()].filter(p => p.inLevel).map(p => [p.id, r2(p.x), r2(p.y), r2(p.z), +p.yaw.toFixed(3), +p.pitch.toFixed(3), p.c, p.f, Math.round(p.hp), p.alive ? 1 : 0, p.carry, p.speaking ? 1 : 0]),
    b: L.bots.map(b => [b.id, r2(b.x), r2(b.z), +b.heading.toFixed(2), b.state, b.frozen ? 1 : 0, +b.speed.toFixed(1), +b.blind.toFixed(2)]),
    h: [...G.players.values()].filter(p => p.head).map(p => [p.id, r2(p.head.x), r2(p.head.z), +p.head.prog.toFixed(2)]),
  };
  flushEvents(); bcast(snap);
}, TICK * 1000);

// =============================================================================================== HTTP / HTTPS / WebSocket
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.glb': 'model/gltf-binary' };
const lanIps = () => Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
let httpsActive = false;

function onRequest(req, res) {
  const u = new URL(req.url, 'http://x'); let p = decodeURIComponent(u.pathname);
  if (p === '/info') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ips: lanIps(), httpPort: HTTP_PORT, httpsPort: httpsActive ? HTTPS_PORT : null })); return; }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); res.end('403'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('404'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

function attachWs(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
  wss.on('connection', (ws) => {
    let me = null; ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (data) => {
      let m; try { m = JSON.parse(data.toString()); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      if (!me) {
        if (m.t !== 'join') return;
        me = addPlayer(ws, m.name); if (!me) return;
        sendTo(me, { t: 'welcome', id: me.id, color: me.color, players: rosterInfo(), host: G.hostId, settings: G.settings, phase: G.phase });
        bcast(rosterMsg(), me); console.log(`+ ${me.name} (${G.players.size}/${MAX_PLAYERS})`);
        return;
      }
      try { handle(me, m); } catch (e) { console.error('erreur message', m.t, e); }
    });
    ws.on('close', () => { if (me) { console.log(`- ${me.name}`); removePlayer(me); } });
    ws.on('error', () => {});
  });
  setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 20000);
}

async function loadCert() {
  const dir = path.join(ROOT, 'cert'), kf = path.join(dir, 'key.pem'), cf = path.join(dir, 'cert.pem');
  if (fs.existsSync(kf) && fs.existsSync(cf)) return { key: fs.readFileSync(kf), cert: fs.readFileSync(cf) };
  const sp = (await import('selfsigned')).default;
  const altNames = [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, ...lanIps().map(ip => ({ type: 7, ip }))];
  const pems = await sp.generate([{ name: 'commonName', value: 'escape-protocol' }], { days: 825, keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames }] });
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(kf, pems.private); fs.writeFileSync(cf, pems.cert);
  return { key: pems.private, cert: pems.cert };
}

if (process.env.EP_TEST) globalThis.__EP = { G, trick };      // uniquement pour les tests automatisés (désactivé en jeu normal)

const httpServer = http.createServer(onRequest);
attachWs(httpServer);
httpServer.listen(HTTP_PORT, '0.0.0.0', async () => {
  console.log(`\n  ESCAPE PROTOCOL — serveur démarré\n  HTTP  : ${['http://localhost:' + HTTP_PORT, ...lanIps().map(ip => `http://${ip}:${HTTP_PORT}`)].join('  ·  ')}`);
  try {
    const cert = await loadCert(); const hs = https.createServer(cert, onRequest); attachWs(hs);
    hs.listen(HTTPS_PORT, '0.0.0.0', () => { httpsActive = true; console.log(`  HTTPS : ${lanIps().map(ip => `https://${ip}:${HTTPS_PORT}`).join('  ·  ')}  (nécessaire pour le micro ; accepter l'avertissement du certificat)\n`); });
  } catch (e) { console.warn('  HTTPS indisponible :', e.message); }
});
