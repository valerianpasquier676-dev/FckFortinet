'use strict';
// Tower Defense — simulation autoritative (vagues, IA ennemie / alliée, combat, boutique).
// Aucun accès réseau ici : server.js appelle join / message / leave / tick / snapshot.
const fs = require('fs');
const path = require('path');
const T = require('./public/shared.js');
const os = require('os');
// mode triche : réservé aux connexions venant de CETTE machine (l'ordinateur qui héberge le serveur)
const LOCAL_ADDRS = new Set(['127.0.0.1', '::1']);
for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) LOCAL_ADDRS.add(a.address);

const DT = 1 / T.TICK;
const { clamp } = T;
const UN = T.UNITS;
const TAU = Math.PI * 2;
const q10 = v => Math.round(v * 10);
const q100 = v => Math.round(v * 100);
const SCORE_FILE = process.env.TD_SCORES || path.join(__dirname, 'scores.json');
const SAVE_FILE = process.env.TD_SAVE || path.join(__dirname, 'save.json');
const PVP = 0.5;                                   // échelle des dégâts entre joueurs en duel
const MAX_ENEMIES = 340;
const CELL = 6;
const COLORS = ['#ff5d5d', '#ffb347', '#ffe14d', '#7be36b', '#4fd6c8', '#5aa7ff', '#a58bff', '#ff7ad9'];

// ---------------------------------------------------------------- État
const G = {
  phase: 0, wave: 0, t: 0, tick: 0, nextId: 1,
  players: new Map(), units: [], projs: [], zones: [], pending: [], events: [],
  diff: 'normal', team: { walls: 0, keep: 0, pop: 0 },
  wallHp: new Array(T.WALL_N).fill(0), wallMax: 2000, gateMax: 3000, keepHp: 6000, keepMax: 6000,
  prepT: 0, waveT: 0, queue: [], ult: 0, healCd: 0, tod: 0.38, weather: 0,
  score: 0, kills: 0, overAt: 0, gates: [], engines: [], samy: false, saveData: null, savedPlayers: {}, best: { wave: 0, score: 0, names: '' }, spawnPts: [], slots: new Set(),
};
try { Object.assign(G.best, JSON.parse(fs.readFileSync(SCORE_FILE, 'utf8'))); } catch { /* pas encore de score */ }
try {
  const sv = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
  if (sv && sv.v === 1 && Number.isFinite(sv.nextWave) && Array.isArray(sv.wallHp)) G.saveData = sv;
} catch { /* pas de sauvegarde */ }
const keyOf = n => String(n).trim().toLowerCase();

let eGrid = new Map(), aGrid = new Map();   // grilles spatiales ennemis / alliés
let dCount = 0;
const ev = (...a) => {
  if (a[0] === 'd' && dCount++ > 45) return;      // limite les nombres de dégâts par tick (bande passante)
  if (G.events.length < 400) G.events.push(a);
};
const wallAlive = i => G.wallHp[i] > 0;
const gateOpen = i => !!G.gates[(i / T.GATE_EVERY) | 0] && G.gates[(i / T.GATE_EVERY) | 0].open > 0.8;
const CTX = { alive: wallAlive, gate: gateOpen };
const segMax = i => (T.isGate(i) ? G.gateMax : G.wallMax);
const D = () => T.DIFFS[G.diff] || T.DIFFS.normal;
const ground = (x, z) => T.terrainHeight(x, z);
const cleanName = s => (String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 14) || 'Héros');

function cellKey(cx, cz) { return (cx + 512) * 1024 + (cz + 512); }
function buildGrid(list) {
  const g = new Map();
  for (const u of list) {
    const k = cellKey(Math.floor(u.x / CELL), Math.floor(u.z / CELL));
    let a = g.get(k); if (!a) g.set(k, a = []);
    a.push(u);
  }
  return g;
}
function near(grid, x, z, r) {
  const out = [];
  const c0 = Math.floor((x - r) / CELL), c1 = Math.floor((x + r) / CELL), d0 = Math.floor((z - r) / CELL), d1 = Math.floor((z + r) / CELL);
  for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
    const a = grid.get(cellKey(cx, cz));
    if (a) for (const u of a) out.push(u);
  }
  return out;
}

// ---------------------------------------------------------------- Équilibrage
function recalcStructures(keepFull) {
  G.wallMax = Math.round(2000 * (1 + 0.25 * G.team.walls));
  G.gateMax = Math.round(3000 * (1 + 0.25 * G.team.walls));
  const km = Math.round(6000 * (1 + 0.2 * G.team.keep));
  if (keepFull) G.keepHp = km; else G.keepHp += km - G.keepMax;
  G.keepMax = km;
}
function popCap() { return 20 + 4 * G.team.pop; }
function popUsed() { let n = 0; for (const u of G.units) if (u.team === 1 && !u.dead) n += UN[u.type].pop || 1; return n; }
const hpScale = () => (1 + 0.09 * (G.wave - 1)) * D().hp;
const dmgScale = () => (1 + 0.03 * (G.wave - 1)) * D().dmg;

function maxHpOf(p) { return Math.round((100 + 25 * p.up.hp) * (p.role === 2 ? 1.5 : 1) * (p.ssj ? 8 : 1)); }
function pMods(p) { return { spd: (1 + 0.04 * p.up.horse * (p.role === 2 ? 1 : 0)) * (p.ssj ? 1.7 : 1) }; }

// ---------------------------------------------------------------- Joueurs
function newPlayer(conn, name) {
  const used = new Set([...G.players.values()].map(p => p.color));
  let color = 0; while (used.has(color) && color < 7) color++;
  const p = {
    id: G.nextId++, conn, name, color, host: false, role: 0,
    x: 0, y: 0, z: 14, rot: 0, vx: 0, vz: 0, hs: 0, hp: 100, maxhp: 100, alive: true, respawnAt: 0,
    gold: 0, kills: 0, dmgDealt: 0, deaths: 0, ready: false,
    up: { dmg: 0, rate: 0, hp: 0, fire: 0, balist: 0, cata: 0, horse: 0 },
    inp: { mx: 0, mz: 0, ax: 0, ay: 0, az: 0, f: 0, sp: 0, rep: 0, as: 0, jp: 0, fy: 0, ls: 0 },
    cd: 0, spCd: 0, spT: 0, atkT: 0, combo: 0, lastSp: 0, scd: [0, 0, 0], swCd: 0, repT: 0,
    vy: 0, grounded: true, lastJp: 0, mount: -1, prevRole: 0, landV: 0,
    cheat: false, fly: false, ssj: false, kameCharge: 0, kameBeam: 0, beam: null,
    duel: 0, duelWins: 0, invites: new Map(), laser: null,
  };
  G.players.set(p.id, p);
  return p;
}
function yardPos(i, jitter) {
  for (let t = 0; t < 40; t++) {
    const a = (i / 8) * TAU + 0.4 + t * 0.21 + (jitter ? Math.random() * 6 : 0), x = Math.cos(a) * 22, z = Math.sin(a) * 22;
    if (!T.COLLIDERS.some(c => Math.hypot(x - c[0], z - c[1]) < c[2] + 2) && !T.RAMP_ANGLES.some(r => Math.abs(T.angDiff(((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), r)) < 0.22)) return [x, z];
  }
  return [0, 22];
}
function placePlayer(p, i) {
  const [x0, z0] = yardPos(i, false);
  p.x = x0; p.z = z0; p.y = 0; p.vx = p.vz = p.hs = p.vy = 0; p.grounded = true; p.mount = -1;
  p.rot = Math.atan2(-p.x, -p.z);
}
function setRole(p, r) {
  r = r | 0;
  if (r < 0 || r >= T.ROLES.length || r === p.role) return;
  if (r === 4 && !p.up.balist) return;
  if (p.swCd > 0) return;
  if (p.mount >= 0) dismount(p);
  p.role = r; p.swCd = 0.5; p.cd = 0.35; p.hs = 0; p.vx = p.vz = 0;
  const f = maxHpOf(p) / p.maxhp; p.hp = Math.min(maxHpOf(p), Math.round(p.hp * f)); p.maxhp = maxHpOf(p);
}
// engins de siège du rempart (catapultes / balistes) : un joueur peut les servir
function mount(p, i) {
  const e = G.engines[i];
  p.mount = i; e.user = p.id; p.prevRole = p.role; p.role = e.k === 'cata' ? 3 : 4;
  p.x = e.x; p.z = e.z; p.y = e.y; p.vx = p.vz = p.hs = p.vy = 0; p.grounded = true; p.cd = 0.4;
  ev('msg', p.name + (e.k === 'cata' ? ' prend la catapulte du rempart' : ' prend la baliste du rempart'));
}
function dismount(p) {
  if (p.mount < 0) return;
  const e = G.engines[p.mount]; e.user = 0;
  p.role = p.prevRole; p.mount = -1; p.swCd = 0.4;
  p.x = e.x - Math.cos(e.a) * 1.9; p.z = e.z - Math.sin(e.a) * 1.9; p.y = e.y; p.vy = 0; p.grounded = true;
}
function useAction(p) {
  if (!p.alive) return;
  if (p.mount >= 0) return dismount(p);
  let best = -1, bd = 3.6;
  G.engines.forEach((e, i) => { if (e.user) return; const d = Math.hypot(e.x - p.x, e.z - p.z); if (d < bd && Math.abs(p.y - e.y) < 2.5) { bd = d; best = i; } });
  if (best >= 0) return mount(p, best);
  for (let j = 0; j < 4; j++) {
    const a = T.segCenter(j * T.GATE_EVERY), d = Math.hypot(Math.cos(a) * T.WALL_R - p.x, Math.sin(a) * T.WALL_R - p.z);
    if (d < 9 && wallAlive(j * T.GATE_EVERY)) {
      G.gates[j].locked = !G.gates[j].locked;
      ev('msg', p.name + (G.gates[j].locked ? ' verrouille une porte' : ' déverrouille une porte'));
      return;
    }
  }
  say(p, 'Rien à utiliser ici (engin de siège ou porte à proximité)');
}
function updateGates() {
  for (let j = 0; j < 4; j++) {
    const g = G.gates[j], i = j * T.GATE_EVERY, a = T.segCenter(i), gx = Math.cos(a) * T.WALL_R, gz = Math.sin(a) * T.WALL_R;
    if (!wallAlive(i)) { g.open = 1; continue; }
    let friend = false, foe = false;
    for (const p of G.players.values()) if (p.alive && p.y < 4 && Math.hypot(p.x - gx, p.z - gz) < 7.5) { friend = true; break; }
    if (!friend) for (const u of near(aGrid, gx, gz, 7.5)) if (!u.dead && !u.wall && Math.hypot(u.x - gx, u.z - gz) < 7.5) { friend = true; break; }
    for (const e of near(eGrid, gx, gz, 7)) if (!e.dead && Math.hypot(e.x - gx, e.z - gz) < 6.5) { foe = true; break; }   // un ennemi à la porte : elle reste close
    const want = !g.locked && friend && !foe;
    g.open = clamp(g.open + (want ? 1 : -1) * DT * 2.2, 0, 1);
  }
}

function hurtPlayer(p, dmg) {
  if (!p.alive || G.phase !== 2 && G.phase !== 1) return;
  if (p.ssj) dmg *= 0.15;
  p.hp -= dmg;
  ev('d', q10(p.x), q10(p.y + 2), q10(p.z), Math.round(dmg), 1);
  if (p.hp <= 0) {
    p.hp = 0; p.alive = false; p.deaths++; p.respawnAt = G.t + 5 + Math.min(8, G.wave * 0.4); p.hs = 0;
    ev('pd', p.id, q10(p.x), q10(p.y), q10(p.z));
    const foe = p.duel ? G.players.get(p.duel) : null;
    if (foe && foe.duel === p.id) { foe.duelWins++; foe.duel = 0; p.duel = 0; ev('msg', `⚔ ${foe.name} remporte le duel contre ${p.name} (${foe.duelWins} victoire${foe.duelWins > 1 ? 's' : ''})`); }
    else { p.duel = 0; ev('msg', `${p.name} est tombé au combat`); }
  }
}
function endDuel(p, why) {
  const foe = p.duel ? G.players.get(p.duel) : null;
  if (foe && foe.duel === p.id) { foe.duel = 0; ev('msg', '⚔ Duel terminé' + (why ? ' (' + why + ')' : '') + ' : ' + p.name + ' / ' + foe.name); }
  p.duel = 0;
}
function healPlayerFull(p) { p.maxhp = maxHpOf(p); p.hp = p.maxhp; }

// ---------------------------------------------------------------- Dégâts
function award(owner, u) {
  const d = UN[u.type];
  const g = Math.round(d.gold * (1 + G.wave * 0.04) * D().gold);
  G.score += Math.round(d.gold * 2 + d.cost * 3);
  G.kills++;
  G.ult = Math.min(100, G.ult + d.cost * 0.9);
  for (const p of G.players.values()) p.gold += p === owner ? g : Math.round(g * 0.3);
  if (owner) owner.kills++;
}
function killUnit(u, owner) {
  if (u.dead) return;
  u.dead = true;
  if (u.slot !== undefined) G.slots.delete(u.slot);
  ev('k', u.id, UN[u.type].i, q10(u.x), q10(u.z), q100(u.rot), u.team);
  if (u.team === 0) award(owner, u);
}
function hurtUnit(u, dmg, owner, noNum) {
  if (u.dead) return;
  u.hp -= dmg;
  u.hitT = 0.12;
  if (owner) owner.dmgDealt += dmg;
  if (!noNum && (owner || u.team === 1)) ev('d', q10(u.x), q10(ground(u.x, u.z) + UN[u.type].h + (u.wall ? T.WALL_H : 0)), q10(u.z), Math.round(dmg), u.team === 1 ? 1 : 0);
  if (u.hp <= 0) killUnit(u, owner);
}
function hurtWall(i, dmg) {
  if (G.wallHp[i] <= 0) return;
  G.wallHp[i] -= dmg;
  if (G.wallHp[i] <= 0) {
    G.wallHp[i] = 0;
    const a = T.segCenter(i);
    ev('w', i, q10(Math.cos(a) * T.WALL_R), q10(Math.sin(a) * T.WALL_R));
    ev('msg', T.isGate(i) ? '⚠ Une porte est tombée !' : '⚠ Brèche dans le rempart !');
    // les unités postées sur ce tronçon tombent
    for (const u of G.units) if (u.wall && !u.dead && T.segOf(u.x, u.z) === i) { u.wall = false; hurtUnit(u, 99999, null, true); }
  }
}
function hurtKeep(dmg) {
  if (G.phase !== 2 && G.phase !== 1) return;
  if (G.god) return;
  G.keepHp -= dmg;
  if (G.keepHp <= 0) { G.keepHp = 0; gameOver(); }
}

function explode(x, z, radius, dmg, owner, kind, y) {
  const gy = y !== undefined ? y : ground(x, z);
  ev('x', q10(x), q10(gy), q10(z), q10(radius), kind);
  for (const u of near(eGrid, x, z, radius + 3)) {
    if (u.dead) continue;
    const d = Math.hypot(u.x - x, u.z - z) - UN[u.type].r;
    if (d > radius) continue;
    const f = 1 - 0.55 * clamp(d / radius, 0, 1);
    hurtUnit(u, dmg * f * (UN[u.type].boss ? 0.8 : 1), owner);
    u.kx = (u.x - x) / (d + 1) * (UN[u.type].boss ? 1 : 3); u.kz = (u.z - z) / (d + 1) * (UN[u.type].boss ? 1 : 3);
  }
  if (owner && owner.duel) {
    const foe = duelFoe(owner);
    if (foe) { const d = Math.hypot(foe.x - x, foe.z - z) - 0.5; if (d < radius && Math.abs(foe.y - gy) < radius) hurtPlayer(foe, Math.min(300, dmg * (1 - 0.55 * clamp(d / radius, 0, 1)) * PVP)); }
  }
}
function duelFoe(p) {
  if (!p.duel) return null;
  const f = G.players.get(p.duel);
  return f && f.alive && f.duel === p.id ? f : null;
}

// ---------------------------------------------------------------- Vagues
function pickSpawnPoints(n) {
  const base = Math.random() * TAU, k = Math.min(6, 2 + Math.floor(G.wave / 3));
  const pts = [];
  for (let i = 0; i < k; i++) pts.push(base + i * (TAU / k) + (Math.random() - 0.5) * 0.4);
  return pts;
}
function composeWave(n, np) {
  const mult = (0.7 + 0.35 * np) * D().cnt;
  const L = [];
  const add = (t, c) => { for (let i = 0; i < Math.round(c); i++) L.push(t); };
  add('gob', (6 + n * 2.2) * mult);
  if (n >= 2) add('orc', (n - 1) * 1.5 * mult);
  if (n >= 3) add('oarch', (n - 2) * 1.2 * mult);
  if (n >= 4) add('ram', Math.max(1, (n - 3) * 0.45 * mult));
  if (n >= 5) add('cav', (n - 4) * 0.9 * mult);
  if (n % 3 === 0) add('chief', 1 + Math.floor(n / 9));
  if (n % 5 === 0) add('giant', 1 + Math.floor(n / 15));
  return L.slice(0, 420);
}
function startWave() {
  G.wave++;
  G.phase = 2; G.waveT = 0;
  const np = [...G.players.values()].length;
  const list = composeWave(G.wave, np);
  const spread = 18 + G.wave * 1.6;
  const pts = G.spawnPts = pickSpawnPoints();
  const bosses = list.filter(t => UN[t].boss), rest = list.filter(t => !UN[t].boss);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  G.queue = [];
  rest.forEach((t, i) => G.queue.push({ t: (i / rest.length) * spread * (t === 'ram' ? 0.4 : 1), type: t, pt: i % pts.length }));
  bosses.forEach((t, i) => G.queue.push({ t: spread * 0.8 + i * 3, type: t, pt: i % pts.length }));
  G.queue.sort((a, b) => a.t - b.t);
  G.weather = G.wave > 1 && Math.random() < 0.35 ? (Math.random() < 0.5 ? 1 : 2) : 0;
  const bossName = bosses.length ? UN[bosses[bosses.length - 1]].n : '';
  ev('wv', G.wave, bossName, G.weather);
}
function spawnEnemy(type, ptIdx) {
  const d = UN[type];
  const a = G.spawnPts[ptIdx % G.spawnPts.length] + (Math.random() - 0.5) * 0.12;
  const r = T.SPAWN_R + (Math.random() - 0.5) * 8;
  const u = mkUnit(type, Math.cos(a) * r, Math.sin(a) * r, 0);
  u.rot = Math.atan2(-u.x, -u.z);
  u.hp = u.maxhp = Math.round(d.hp * hpScale() * (d.boss ? 1 : 1));
  G.units.push(u);
  return u;
}
function mkUnit(type, x, z, team) {
  const d = UN[type];
  return {
    id: G.nextId++, type, team, x, z, rot: 0, hp: d.hp, maxhp: d.hp, cdT: Math.random() * d.cd, atkT: 0, hitT: 0, tt: Math.random() * 0.4,
    tref: null, wall: false, dead: false, kx: 0, kz: 0, blk: -1, trT: 0, vx: 0, vz: 0,
  };
}

function endWave() {
  G.phase = 1; G.prepT = 26;
  const bonus = 40 + G.wave * 12;
  for (const p of G.players.values()) { p.gold += bonus; p.ready = false; if (p.alive) p.hp = Math.min(p.maxhp, p.hp + p.maxhp * 0.5); }
  G.ult = Math.min(100, G.ult + 20);
  G.keepHp = Math.min(G.keepMax, G.keepHp + G.keepMax * 0.06);
  for (let i = 0; i < T.WALL_N; i++) if (G.wallHp[i] > 0) G.wallHp[i] = Math.min(segMax(i), G.wallHp[i] + segMax(i) * 0.1);
  G.score += G.wave * 150;
  ev('wc', G.wave, bonus);
  saveGame();
  if (G.wave > G.best.wave || (G.wave === G.best.wave && G.score > G.best.score)) {
    G.best = { wave: G.wave, score: G.score, names: [...G.players.values()].map(p => p.name).join(', ') };
    try { fs.writeFileSync(SCORE_FILE, JSON.stringify(G.best)); } catch { /* non bloquant */ }
  }
}

function gameOver() {
  if (G.phase === 3) return;
  clearSave();
  G.phase = 3; G.overAt = G.t + 30; G.queue = [];
  if (G.wave > G.best.wave || (G.wave === G.best.wave && G.score > G.best.score)) {
    G.best = { wave: G.wave, score: G.score, names: [...G.players.values()].map(p => p.name).join(', ') };
    try { fs.writeFileSync(SCORE_FILE, JSON.stringify(G.best)); } catch { /* non bloquant */ }
  }
  ev('x', 0, 20, 0, 140, 4);
  const stats = [...G.players.values()].map(p => ({ id: p.id, n: p.name, c: p.color, k: p.kills, d: Math.round(p.dmgDealt), dd: p.deaths }));
  broadcastRaw({ t: 'over', wave: G.wave, score: G.score, kills: G.kills, best: G.best, stats });
}

function packPlayer(p) { return { n: p.name, up: { ...p.up }, gold: Math.floor(p.gold), kills: p.kills, dmg: Math.round(p.dmgDealt), deaths: p.deaths, duelWins: p.duelWins || 0 }; }
function applySaved(p) {
  const sv = G.savedPlayers[keyOf(p.name)];
  if (!sv) return false;
  p.up = { dmg: 0, rate: 0, hp: 0, fire: 0, balist: 0, cata: 0, horse: 0, ...sv.up };
  p.gold = sv.gold | 0; p.kills = sv.kills | 0; p.dmgDealt = sv.dmg | 0; p.deaths = sv.deaths | 0; p.duelWins = sv.duelWins | 0;
  healPlayerFull(p);
  return true;
}
// sauvegarde automatique de la partie en cours (vague, améliorations, or, remparts…) : reprise possible après un redémarrage du serveur
function saveGame() {
  if (G.phase !== 1 && G.phase !== 2) return;
  for (const p of G.players.values()) G.savedPlayers[keyOf(p.name)] = packPlayer(p);
  const data = {
    v: 1, savedAt: Date.now(), diff: G.diff, nextWave: G.phase === 2 ? G.wave : G.wave + 1, score: G.score, kills: G.kills, tod: G.tod,
    team: G.team, keepHp: Math.round(G.keepHp), wallHp: G.wallHp.map(Math.round), players: G.savedPlayers,
  };
  G.saveData = data;
  try { fs.writeFileSync(SAVE_FILE + '.tmp', JSON.stringify(data)); fs.renameSync(SAVE_FILE + '.tmp', SAVE_FILE); } catch (e) { console.error('Sauvegarde impossible :', e.message); }
}
function clearSave() {
  G.saveData = null; G.savedPlayers = {};
  try { fs.unlinkSync(SAVE_FILE); } catch { /* absent */ }
}
function resetGame() {
  G.units = []; G.projs = []; G.zones = []; G.pending = []; G.queue = []; G.slots = new Set();
  G.team = { walls: 0, keep: 0, pop: 0 };
  recalcStructures(true);
  for (let i = 0; i < T.WALL_N; i++) G.wallHp[i] = segMax(i);
  G.gates = [0, 1, 2, 3].map(() => ({ open: 0, locked: false }));
  G.engines = T.ENGINES.map(e => ({ k: e.k, x: e.x, z: e.z, y: e.y, a: e.a, rot: e.rot, rot0: e.rot, user: 0 }));
  G.wave = 0; G.ult = 0; G.healCd = 0; G.score = 0; G.kills = 0; G.weather = 0; G.tod = 0.36;
}
function startGame(diff, resume) {
  const sv = resume ? G.saveData : null;
  if (sv && T.DIFFS[sv.diff]) G.diff = sv.diff; else if (T.DIFFS[diff]) G.diff = diff;
  resetGame();
  G.savedPlayers = {};
  if (sv) {
    G.team = { walls: 0, keep: 0, pop: 0, ...sv.team }; recalcStructures(true);
    G.keepHp = clamp(sv.keepHp, 1, G.keepMax);
    for (let i = 0; i < T.WALL_N; i++) G.wallHp[i] = clamp(sv.wallHp[i] || 0, 0, segMax(i));
    G.wave = Math.max(0, sv.nextWave - 1); G.score = sv.score | 0; G.kills = sv.kills | 0; G.tod = Number.isFinite(sv.tod) ? sv.tod : 0.36;
    G.savedPlayers = sv.players || {};
  }
  let i = 0;
  for (const p of G.players.values()) {
    p.up = { dmg: 0, rate: 0, hp: 0, fire: 0, balist: 0, cata: 0, horse: 0 };
    p.role = 0; p.gold = 120; p.kills = 0; p.dmgDealt = 0; p.deaths = 0; p.ready = false; p.alive = true; p.duel = 0; p.fly = false; p.laser = null;
    p.cd = p.spCd = p.spT = 0; p.scd = [0, 0, 0];
    healPlayerFull(p);
    if (sv) applySaved(p);
    placePlayer(p, i++);
    sendMe(p);
  }
  G.phase = 1; G.prepT = sv ? 30 : 22;
  if (sv) ev('msg', '💾 Partie reprise : prochaine vague ' + sv.nextWave);
  saveGame();
  broadcastRaw({ t: 'start', diff: G.diff });
  broadcastLobby();
}
function toLobby() {
  G.phase = 0; resetGame();
  for (const p of G.players.values()) { p.ready = false; p.alive = true; }
  broadcastLobby();
}

// ---------------------------------------------------------------- IA
const rampartSlots = 48;
function freeSlot(nearAng) {
  let best = -1, bd = 9;
  for (let k = 0; k < rampartSlots; k++) {
    if (G.slots.has(k)) continue;
    const a = k * (TAU / rampartSlots);
    if (!wallAlive(T.segOf(Math.cos(a), Math.sin(a)))) continue;
    const d = Math.abs(T.angDiff(a, nearAng));
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}

function nearestAlive(grid, x, z, r, filter) {
  let best = null, bd = r * r;
  for (const u of near(grid, x, z, r)) {
    if (u.dead || (filter && !filter(u))) continue;
    const d = (u.x - x) ** 2 + (u.z - z) ** 2;
    if (d < bd) { bd = d; best = u; }
  }
  return best;
}

function retargetEnemy(u) {
  const d = UN[u.type];
  u.tref = null;
  if (d.siege) return;
  let best = null, bd = d.agg * d.agg;
  const ranged = !!d.ranged;
  for (const p of G.players.values()) {
    if (!p.alive) continue;
    if (!ranged && p.y > 3) continue;
    const q = (p.x - u.x) ** 2 + (p.z - u.z) ** 2;
    if (q < bd) { bd = q; best = p; }
  }
  const a = nearestAlive(aGrid, u.x, u.z, Math.sqrt(bd), x => ranged || !x.wall);
  if (a) { const q = (a.x - u.x) ** 2 + (a.z - u.z) ** 2; if (q < bd) best = a; }
  u.tref = best;
}

function breachGoal(u) {
  // pathfinding simple : si le rempart devant est intact mais qu'une brèche (ou porte détruite) est proche, on passe par là
  const r = Math.hypot(u.x, u.z);
  if (r < T.WALL_R + 1) return -1;
  const mySeg = T.segOf(u.x, u.z);
  if (!wallAlive(mySeg)) return -1;
  let best = -1, bd = 5;
  for (let i = 0; i < T.WALL_N; i++) {
    if (wallAlive(i)) continue;
    let dd = Math.abs(i - mySeg); dd = Math.min(dd, T.WALL_N - dd);
    if (dd < bd) { bd = dd; best = i; }
  }
  return best;
}
// itinéraire d'un allié qui doit traverser le rempart : par la porte (ou brèche) la plus proche
function viaGate(u, g) {
  const ru = Math.hypot(u.x, u.z), rg = Math.hypot(g[0], g[1]);
  const inside = ru < T.WALL_R - 0.5, gInside = rg < T.WALL_R - 0.5;
  if (inside === gInside) return g;
  let best = -1, bd = 1e9;
  for (let i = 0; i < T.WALL_N; i++) {
    if (wallAlive(i) && !T.isGate(i)) continue;
    const a = T.segCenter(i), cx = Math.cos(a) * T.WALL_R, cz = Math.sin(a) * T.WALL_R;
    const d = Math.hypot(u.x - cx, u.z - cz) + Math.hypot(g[0] - cx, g[1] - cz);
    if (d < bd) { bd = d; best = i; }
  }
  if (best < 0) return g;
  const a = T.segCenter(best), cx = Math.cos(a) * T.WALL_R, cz = Math.sin(a) * T.WALL_R;
  const near = Math.hypot(u.x - cx, u.z - cz) < 9;
  const side = (near ? !inside : inside) ? -6 : 6;
  return [Math.cos(a) * (T.WALL_R + side), Math.sin(a) * (T.WALL_R + side)];
}
function nearestGate(u) {
  let best = -1, bd = 1e9;
  for (let i = 0; i < T.WALL_N; i += T.GATE_EVERY) {
    const a = T.segCenter(i), d = Math.hypot(Math.cos(a) * T.WALL_R - u.x, Math.sin(a) * T.WALL_R - u.z);
    const w = wallAlive(i) ? 0 : 20;       // une porte détruite reste un passage mais moins attractive
    if (d + w < bd) { bd = d + w; best = i; }
  }
  return best;
}

function enemyAttackUnitOrPlayer(u, t, d, ds) {
  const dmg = d.dmg * ds * (d.siege ? 0.25 : 1);
  u.cdT = d.cd; u.atkT = 0.45;
  u.rot = Math.atan2(t.x - u.x, t.z - u.z);
  if (d.aoe) {
    ev('x', q10(t.x), q10(ground(t.x, t.z)), q10(t.z), q10(d.aoe * 0.7), 5);
    for (const p of G.players.values()) if (p.alive && p.y < 3 && Math.hypot(p.x - t.x, p.z - t.z) < d.aoe) hurtPlayer(p, dmg);
    for (const a of near(aGrid, t.x, t.z, d.aoe)) if (!a.dead && !a.wall && Math.hypot(a.x - t.x, a.z - t.z) < d.aoe) hurtUnit(a, dmg);
  } else if (t.conn !== undefined) hurtPlayer(t, dmg);
  else hurtUnit(t, dmg);
}

function updateEnemy(u) {
  const d = UN[u.type], ds = dmgScale();
  u.cdT -= DT; u.atkT -= DT; u.hitT -= DT; u.trT -= DT; u.tt -= DT;
  if (u.tt <= 0) { u.tt = 0.4 + Math.random() * 0.3; retargetEnemy(u); }
  let t = u.tref;
  if (t && (t.dead || t.alive === false)) { t = u.tref = null; }
  let gx = 0, gz = 0, stop = 0, structure = null;
  const r = Math.hypot(u.x, u.z);
  if (t) {
    gx = t.x; gz = t.z;
    const tr = t.conn !== undefined ? 0.5 : UN[t.type].r;
    stop = d.ranged ? d.rng * 0.82 : d.rng * 0.6 + tr * 0.5;
    if (t.wall && !d.ranged) { u.tref = null; t = null; }
  }
  if (!t) {
    if (d.siege) {
      const g = nearestGate(u), a = T.segCenter(g);
      if (r > T.WALL_R + 1.5 && wallAlive(g)) { gx = Math.cos(a) * (T.WALL_R + 4); gz = Math.sin(a) * (T.WALL_R + 4); stop = 0.5; structure = 'wall'; }
      else { gx = 0; gz = 0; stop = T.KEEP_R + d.rng * 0.5; structure = 'keep'; }
      if (r < T.WALL_R - 3) { gx = 0; gz = 0; stop = T.KEEP_R + d.rng * 0.5; structure = 'keep'; }
    } else {
      const b = breachGoal(u);
      if (b >= 0 && r > T.WALL_R + 0.5) {
        const a = T.segCenter(b); gx = Math.cos(a) * (T.WALL_R - 4); gz = Math.sin(a) * (T.WALL_R - 4); stop = 0.5;
      } else { gx = 0; gz = 0; stop = T.KEEP_R + d.rng * 0.5; }
      structure = r < T.WALL_R - 2 ? 'keep' : 'wall';
    }
  }
  let dx = gx - u.x, dz = gz - u.z, dist = Math.hypot(dx, dz) || 1;
  // déplacement
  let sp = d.spd;
  let mvx = 0, mvz = 0;
  if (dist > stop) { mvx = dx / dist * sp; mvz = dz / dist * sp; }
  // séparation
  let sx = 0, sz = 0;
  for (const v of near(eGrid, u.x, u.z, d.r + 2)) {
    if (v === u || v.dead) continue;
    const vr = UN[v.type].r, ex = u.x - v.x, ez = u.z - v.z, m = (d.r + vr) * 0.95, dd2 = ex * ex + ez * ez;
    if (dd2 < m * m && dd2 > 0.0001) { const dd = Math.sqrt(dd2); const f = (m - dd) / m; sx += ex / dd * f; sz += ez / dd * f; }
  }
  mvx += sx * 5; mvz += sz * 5;
  mvx += u.kx; mvz += u.kz; u.kx *= 0.85; u.kz *= 0.85;
  const px = u.x, pz = u.z;
  u.x += mvx * DT; u.z += mvz * DT;
  const moving = Math.hypot(mvx, mvz) > 0.3;
  if (moving && u.atkT <= 0) u.rot = Math.atan2(mvx, mvz);
  u.blk = collideEnemy(u, px, pz, d.r);

  // attaque
  if (u.cdT > 0) return;
  if (t) {
    const td = Math.hypot(t.x - u.x, t.z - u.z) - (t.conn !== undefined ? 0.5 : UN[t.type].r);
    if (td <= d.rng && (d.ranged || t.conn === undefined || Math.abs(t.y - ground(u.x, u.z)) < 2.8)) {
      if (d.ranged) {
        const speed = 40, from = [u.x, ground(u.x, u.z) + 1.5, u.z];
        const ty = (t.conn !== undefined ? t.y : ground(t.x, t.z) + (t.wall ? T.WALL_H : 0)) + 1.2;
        const lead = Math.hypot(t.x - u.x, t.z - u.z) / speed;
        const v = T.aimShot(from[0], from[1], from[2], t.x + (t.vx || 0) * lead * 0.6, ty, t.z + (t.vz || 0) * lead * 0.6, speed, T.PROJ[4].g);
        G.projs.push({ id: G.nextId++, k: 4, x: from[0], y: from[1], z: from[2], vx: v.vx, vy: v.vy, vz: v.vz, dmg: d.dmg * ds, own: 0, life: 3, hit: null });
        u.cdT = d.cd; u.atkT = 0.4; u.rot = Math.atan2(t.x - u.x, t.z - u.z);
      } else enemyAttackUnitOrPlayer(u, t, d, ds);
      return;
    }
  }
  // attaque d'une structure
  const sm = d.sm * ds;
  if (u.blk >= 0 && wallAlive(u.blk) && (!t || dist > d.rng * 2)) {
    u.cdT = d.cd; u.atkT = 0.45;
    const a = T.segCenter(u.blk); u.rot = Math.atan2(Math.cos(a) * T.WALL_R - u.x, Math.sin(a) * T.WALL_R - u.z);
    hurtWall(u.blk, d.dmg * sm);
    ev('d', q10(u.x), q10(ground(u.x, u.z) + 3), q10(u.z), Math.round(d.dmg * sm), 2);
    return;
  }
  if (!t && structure === 'keep' && r - T.KEEP_R <= d.rng + d.r) {
    u.cdT = d.cd; u.atkT = 0.45; u.rot = Math.atan2(-u.x, -u.z);
    hurtKeep(d.dmg * sm * 1.2);
    if (Math.random() < 0.4) ev('d', q10(u.x * 0.8), q10(6 + Math.random() * 8), q10(u.z * 0.8), Math.round(d.dmg * sm * 1.2), 2);
    return;
  }
  // archers ennemis sans cible : tirent sur le rempart quand ils sont à portée
  if (!t && d.ranged && r < T.WALL_R + d.rng * 0.9 && r > T.WALL_R) {
    const seg = T.segOf(u.x, u.z);
    if (wallAlive(seg)) {
      u.cdT = d.cd; u.atkT = 0.4;
      const a = T.segCenter(seg); u.rot = Math.atan2(Math.cos(a) * T.WALL_R - u.x, Math.sin(a) * T.WALL_R - u.z);
      hurtWall(seg, d.dmg * sm);
    }
  }
}

// collision ennemis : rempart, donjon, bâtiments. Retourne le tronçon qui bloque (ou -1)
function collideEnemy(u, px, pz, rad) {
  let blk = -1;
  let r = Math.hypot(u.x, u.z);
  const lo = T.WALL_R - T.WALL_HALF - rad - 0.3, hi = T.WALL_R + T.WALL_HALF + rad + 0.35;   // marge : les modèles ne « fusionnent » pas avec le mur
  if (r > lo && r < hi) {
    const seg = T.segOf(u.x, u.z);
    let passes = false;
    if (T.isGate(seg) && gateOpen(seg)) { const a = T.segCenter(seg), lat = Math.abs(-Math.sin(a) * u.x + Math.cos(a) * u.z); passes = lat < T.GATE_HALF - rad * 0.5; }
    if (wallAlive(seg) && !passes) {
      const pr = Math.hypot(px, pz), rr = pr < T.WALL_R ? lo : hi;
      u.x *= rr / r; u.z *= rr / r; r = rr; blk = seg;
    }
  } else if (r >= hi && r < hi + 0.6) {
    // collé contre le mur : on garde le tronçon visé pour pouvoir l'attaquer
    const seg = T.segOf(u.x, u.z);
    if (wallAlive(seg)) blk = seg;
  }
  const kr = T.KEEP_R + rad;
  if (r < kr) { u.x *= kr / (r || 1); u.z *= kr / (r || 1); }
  for (const c of T.COLLIDERS) {
    const dx = u.x - c[0], dz = u.z - c[1], dd = Math.hypot(dx, dz), m = c[2] + rad;
    if (dd < m && dd > 0.001) { u.x = c[0] + dx / dd * m; u.z = c[1] + dz / dd * m; }
  }
  return blk;       // les unités PNJ traversent les escaliers (pas de blocage) : seuls les joueurs les contournent
}

function updateAlly(u) {
  const d = UN[u.type], ds = 1;
  u.cdT -= DT; u.atkT -= DT; u.hitT -= DT; u.tt -= DT;
  if (u.type === 'sarch') {
    // archer posté sur le rempart
    if (u.tt <= 0) {
      u.tt = 0.3 + Math.random() * 0.2;
      u.tref = nearestAlive(eGrid, u.x, u.z, d.rng, null);
    }
    const t = u.tref;
    if (t && !t.dead && u.cdT <= 0 && Math.hypot(t.x - u.x, t.z - u.z) <= d.rng + 1) {
      const from = [u.x, T.WALL_H + 1.5, u.z], speed = 70;
      const ty = ground(t.x, t.z) + UN[t.type].h * 0.6, lead = Math.hypot(t.x - u.x, t.z - u.z) / speed;
      const v = T.aimShot(from[0], from[1], from[2], t.x + (t.vx || 0) * lead, ty, t.z + (t.vz || 0) * lead, speed, T.PROJ[0].g);
      G.projs.push({ id: G.nextId++, k: 0, x: from[0], y: from[1], z: from[2], vx: v.vx, vy: v.vy, vz: v.vz, dmg: d.dmg * (1 + 0.05 * G.wave), own: 0, life: 3, hit: null });
      u.cdT = d.cd; u.atkT = 0.35; u.rot = Math.atan2(t.x - u.x, t.z - u.z);
    }
    return;
  }
  if (u.tt <= 0) {
    u.tt = 0.3 + Math.random() * 0.2;
    const leash = u.type === 'knight' ? 110 : 70;
    // les défenseurs volent au secours de tout ennemi qui approche de la forteresse (distance mesurée depuis le donjon)
    u.tref = nearestAlive(eGrid, u.x, u.z, leash + 25, e => Math.hypot(e.x, e.z) < leash);
  }
  let t = u.tref;
  if (t && t.dead) t = u.tref = null;
  let gx, gz, stop;
  if (t) { gx = t.x; gz = t.z; stop = d.rng * 0.6 + UN[t.type].r * 0.5; }
  else {
    const a = u.post, rr = u.type === 'knight' ? 26 : 21;
    gx = Math.cos(a) * rr; gz = Math.sin(a) * rr; stop = 1.5;
  }
  [gx, gz] = viaGate(u, [gx, gz]);
  const dx = gx - u.x, dz = gz - u.z, dist = Math.hypot(dx, dz) || 1;
  let mvx = 0, mvz = 0;
  if (dist > stop) { mvx = dx / dist * d.spd; mvz = dz / dist * d.spd; }
  for (const v of near(aGrid, u.x, u.z, d.r + 2)) {
    if (v === u || v.dead || v.wall) continue;
    const ex = u.x - v.x, ez = u.z - v.z, m = (d.r + UN[v.type].r) * 0.95, dd2 = ex * ex + ez * ez;
    if (dd2 < m * m && dd2 > 0.0001) { const dd = Math.sqrt(dd2), f = (m - dd) / m; mvx += ex / dd * f * 5; mvz += ez / dd * f * 5; }
  }
  mvx += u.kx; mvz += u.kz; u.kx *= 0.85; u.kz *= 0.85;
  const px = u.x, pz = u.z;
  u.x += mvx * DT; u.z += mvz * DT; u.vx = mvx; u.vz = mvz;
  if (Math.hypot(mvx, mvz) > 0.3 && u.atkT <= 0) u.rot = Math.atan2(mvx, mvz);
  // les alliés traversent les portes et les brèches
  const tmp = { x: u.x, z: u.z, y: 0, noRamp: true };
  T.collide(tmp, px, pz, CTX, d.r);
  u.x = tmp.x; u.z = tmp.z;
  if (t && u.cdT <= 0 && Math.hypot(t.x - u.x, t.z - u.z) - UN[t.type].r <= d.rng) {
    u.cdT = d.cd; u.atkT = 0.4; u.rot = Math.atan2(t.x - u.x, t.z - u.z);
    hurtUnit(t, d.dmg * (1 + 0.05 * G.wave) * ds, null, true);
  }
}

// ---------------------------------------------------------------- Projectiles
function fireProj(p, k, from, v, dmg, extra) {
  const pr = Object.assign({ id: G.nextId++, k, x: from[0], y: from[1], z: from[2], vx: v.vx, vy: v.vy, vz: v.vz, dmg, own: p ? p.id : 0, life: 4, hit: null }, extra || {});
  G.projs.push(pr);
  return pr;
}

function updateProjs() {
  const keep = [];
  for (const pr of G.projs) {
    const info = T.PROJ[pr.k];
    pr.life -= DT;
    const sp = Math.hypot(pr.vx, pr.vy, pr.vz), steps = Math.max(1, Math.ceil(sp * DT / 1.0));
    const owner = pr.own ? G.players.get(pr.own) : null;
    let dead = pr.life <= 0, impact = false;
    for (let s = 0; s < steps && !dead; s++) {
      const f = DT / steps;
      pr.vy -= info.g * f;
      pr.x += pr.vx * f; pr.y += pr.vy * f; pr.z += pr.vz * f;
      const gy = ground(pr.x, pr.z);
      if (pr.k === 0 || pr.k === 1 || pr.k === 2) {
        for (const u of near(eGrid, pr.x, pr.z, 4)) {
          if (u.dead || (pr.hit && pr.hit.includes(u.id))) continue;
          const d = UN[u.type];
          if (Math.hypot(u.x - pr.x, u.z - pr.z) > d.r + info.r + 0.2) continue;
          const uy = ground(u.x, u.z);
          if (pr.y < uy - 0.3 || pr.y > uy + d.h + 0.5) continue;
          hurtUnit(u, pr.dmg, owner);
          if (pr.k === 1) { explode(pr.x, pr.z, 2.6, pr.dmg * 0.6, owner, 2, pr.y); dead = true; impact = true; break; }
          if (pr.k === 2 && pr.pierce > 0) { pr.pierce--; (pr.hit || (pr.hit = [])).push(u.id); pr.dmg *= 0.92; continue; }
          dead = true; break;
        }
        if (!dead && owner && owner.duel) {
          const foe = duelFoe(owner);
          if (foe && Math.hypot(foe.x - pr.x, foe.z - pr.z) < 0.9 && pr.y > foe.y - 0.2 && pr.y < foe.y + 2.3) {
            hurtPlayer(foe, pr.dmg * PVP); dead = true;
            if (pr.k === 1) explode(pr.x, pr.z, 2.6, pr.dmg * 0.6, owner, 2, pr.y);
          }
        }
        if (!dead && pr.y <= gy + 0.1) { dead = true; if (pr.k === 1) { explode(pr.x, pr.z, 2.6, pr.dmg * 0.6, owner, 2, pr.y); } else ev('ig', q10(pr.x), q10(gy), q10(pr.z), 0); }
      } else if (pr.k === 4) {
        for (const p of G.players.values()) {
          if (!p.alive || Math.hypot(p.x - pr.x, p.z - pr.z) > 0.8) continue;
          if (pr.y < p.y - 0.2 || pr.y > p.y + 2.2) continue;
          hurtPlayer(p, pr.dmg); dead = true; break;
        }
        if (!dead) for (const a of near(aGrid, pr.x, pr.z, 3)) {
          if (a.dead) continue;
          const d = UN[a.type], base = a.wall ? T.WALL_H : ground(a.x, a.z);
          if (Math.hypot(a.x - pr.x, a.z - pr.z) > d.r + 0.4 || pr.y < base - 0.2 || pr.y > base + d.h + 0.4) continue;
          hurtUnit(a, pr.dmg); dead = true; break;
        }
        if (!dead && pr.y <= gy + 0.1) { dead = true; ev('ig', q10(pr.x), q10(gy), q10(pr.z), 0); }
      } else if (pr.k === 3 || pr.k === 5) {
        if (pr.y <= gy + 0.2) {
          dead = true; impact = true;
          const rad = pr.rad || 6, big = pr.k === 5;
          explode(pr.x, pr.z, rad, pr.dmg, owner, big ? 1 : 0, gy);
          if (pr.fire) G.zones.push({ x: pr.x, z: pr.z, r: rad * 0.8, t: 5, dps: 28 * (pr.dmg / 170), own: pr.own });
        }
      }
      if (Math.hypot(pr.x, pr.z) > 320) dead = true;
    }
    if (!dead) keep.push(pr);
  }
  G.projs = keep;
}

// ---------------------------------------------------------------- Joueurs : actions
function aimPoint(p) {
  let { ax, ay, az } = p.inp;
  if (p.inp.as || true) {
    // aide à la visée : se colle à un ennemi proche du point visé
    const rad = p.inp.as ? 7 : 2.4;
    let best = null, bd = rad * rad;
    for (const u of near(eGrid, ax, az, rad + 3)) {
      if (u.dead) continue;
      const d = (u.x - ax) ** 2 + (u.z - az) ** 2;
      if (d < bd) { bd = d; best = u; }
    }
    if (best) { ax = best.x; az = best.z; ay = ground(best.x, best.z) + UN[best.type].h * 0.55; }
  }
  return [ax, ay, az];
}
function meleeHit(p, range, halfArc, dmg, kb) {
  let n = 0;
  const cosA = Math.cos(halfArc), fx = Math.sin(p.rot), fz = Math.cos(p.rot);
  for (const u of near(eGrid, p.x, p.z, range + 4)) {
    if (u.dead) continue;
    const d = UN[u.type], dx = u.x - p.x, dz = u.z - p.z, dist = Math.hypot(dx, dz);
    if (dist - d.r > range || Math.abs(p.y - ground(u.x, u.z)) > 3.4) continue;
    if (dist > 0.8 && (dx * fx + dz * fz) / dist < cosA) continue;
    hurtUnit(u, dmg, p);
    u.kx += dx / (dist + 0.1) * kb * (d.boss ? 0.15 : d.siege ? 0.25 : 1); u.kz += dz / (dist + 0.1) * kb * (d.boss ? 0.15 : d.siege ? 0.25 : 1);
    n++;
  }
  const foe = duelFoe(p);
  if (foe) {
    const dx = foe.x - p.x, dz = foe.z - p.z, dist = Math.hypot(dx, dz);
    if (dist - 0.5 <= range && Math.abs(foe.y - p.y) < 2.5 && (dist < 0.8 || (dx * fx + dz * fz) / dist >= cosA)) { hurtPlayer(foe, Math.min(250, dmg * PVP)); n++; }
  }
  return n;
}

function playerAct(p) {
  const inp = p.inp, up = p.up, role = T.ROLES[p.role];
  const dmgMul = (1 + 0.15 * up.dmg) * (p.ssj ? 6 : 1), rate = (1 + 0.1 * up.rate) * (p.ssj ? 2 : 1);
  const ap = aimPoint(p);
  // orientation vers la visée (sauf cavalier qui suit son cap)
  if (p.role !== 2 && (Math.abs(ap[0] - p.x) > 0.3 || Math.abs(ap[2] - p.z) > 0.3)) p.rot = Math.atan2(ap[0] - p.x, ap[2] - p.z);
  const eye = [p.x + Math.sin(p.rot) * 0.6, p.y + (p.role === 2 ? 2.4 : 1.55), p.z + Math.cos(p.rot) * 0.6];

  if (inp.f && p.cd <= 0) {
    if (p.role === 0) {
      const kind = up.fire ? 1 : 0, v = T.aimShot(eye[0], eye[1], eye[2], ap[0], ap[1], ap[2], 95, T.PROJ[0].g);
      fireProj(p, kind, eye, v, role.dmg * dmgMul);
      p.cd = role.cd / rate; p.atkT = 0.3; ev('s', 0, p.id, q10(eye[0]), q10(eye[1]), q10(eye[2]));
    } else if (p.role === 1) {
      p.combo = (p.combo + 1) % 3;
      const big = p.combo === 2;
      const n = meleeHit(p, 3.7, 1.3, role.dmg * dmgMul * (big ? 1.6 : 1), big ? 7 : 3);
      p.cd = role.cd / rate * (big ? 1.2 : 1); p.atkT = 0.35; ev('s', 1, p.id, q10(p.x), q10(p.y), q10(p.z), p.combo, n);
    } else if (p.role === 2) {
      const n = meleeHit(p, 5, 1.55, role.dmg * dmgMul * (1 + 0.15 * up.horse), 5);
      p.cd = role.cd / rate; p.atkT = 0.35; ev('s', 4, p.id, q10(p.x), q10(p.y), q10(p.z), 0, n);
    } else if (p.role === 3) {
      shootCata(p, ap, 1);
      p.cd = role.cd / rate * (p.mount >= 0 ? 0.75 : 1);
    } else if (p.role === 4) {
      const v = T.aimShot(eye[0], eye[1], eye[2], ap[0], ap[1], ap[2], 140, T.PROJ[2].g);
      fireProj(p, 2, eye, v, role.dmg * dmgMul * (p.mount >= 0 ? 1.2 : 1), { pierce: 6, life: 3 });
      p.cd = role.cd / rate; p.atkT = 0.4; ev('s', 3, p.id, q10(eye[0]), q10(eye[1]), q10(eye[2]));
    }
  }
  // capacité spéciale (touche Q)
  if (inp.sp !== p.lastSp) {
    p.lastSp = inp.sp;
    if (p.spCd <= 0 && p.alive) {
      p.spCd = T.SPECIAL_CD[p.role];
      if (p.role === 0) {
        for (let i = -3; i <= 3; i++) {
          const a = p.rot + i * 0.07, tx = eye[0] + Math.sin(a) * 40, tz = eye[2] + Math.cos(a) * 40;
          const v = T.aimShot(eye[0], eye[1], eye[2], tx, ap[1], tz, 90, T.PROJ[0].g);
          fireProj(p, up.fire ? 1 : 0, eye, v, role.dmg * dmgMul * 0.7);
        }
        p.atkT = 0.4; ev('s', 7, p.id, q10(eye[0]), q10(eye[1]), q10(eye[2]));
      } else if (p.role === 1) {
        const n = meleeHit(p, 5.4, Math.PI, role.dmg * dmgMul * 1.8, 9);
        p.atkT = 0.7; ev('s', 6, p.id, q10(p.x), q10(p.y), q10(p.z), 0, n);
      } else if (p.role === 2) {
        p.spT = 3; ev('s', 8, p.id, q10(p.x), q10(p.y), q10(p.z));
      } else if (p.role === 3) {
        shootCata(p, ap, 2); p.cd = Math.max(p.cd, 1.5);
      } else if (p.role === 4) {
        for (let i = -1; i <= 1; i++) {
          const a = p.rot + i * 0.06, tx = eye[0] + Math.sin(a) * 60, tz = eye[2] + Math.cos(a) * 60;
          const v = T.aimShot(eye[0], eye[1], eye[2], tx, ap[1], tz, 140, T.PROJ[2].g);
          fireProj(p, 2, eye, v, role.dmg * dmgMul * 0.8, { pierce: 5, life: 3 });
        }
        p.atkT = 0.5; ev('s', 3, p.id, q10(eye[0]), q10(eye[1]), q10(eye[2]));
      }
    }
  }
  // piétinement du cavalier
  if (p.role === 2 && p.hs > 7) {
    const fx = Math.sin(p.rot), fz = Math.cos(p.rot), gal = p.spT > 0 ? 2 : 1;
    for (const u of near(eGrid, p.x + fx * 1.2, p.z + fz * 1.2, 4)) {
      if (u.dead || u.trT > 0) continue;
      const d = UN[u.type], dx = u.x - p.x, dz = u.z - p.z, dist = Math.hypot(dx, dz);
      if (dist - d.r > 1.8 || (dx * fx + dz * fz) / (dist + 0.01) < 0.2 || p.y > ground(u.x, u.z) + 1.5) continue;
      u.trT = 0.4;
      hurtUnit(u, (16 + p.hs) * gal * dmgMul * (1 + 0.2 * up.horse) * (d.boss ? 0.25 : 1), p);
      const k = d.boss ? 1 : 8; u.kx += fx * k + dx / (dist + 0.1) * 2; u.kz += fz * k + dz / (dist + 0.1) * 2;
    }
  }
  // réparation (touche E)
  if (inp.rep && p.alive) repair(p);
}

function shootCata(p, ap, mode) {
  const up = p.up;
  let tx = ap[0], tz = ap[2];
  const eng = p.mount >= 0, dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz) || 1, dc = clamp(d, eng ? 14 : 12, eng ? 150 : 110);
  tx = p.x + dx / d * dc; tz = p.z + dz / d * dc;
  const ty = ground(tx, tz);
  const from = [p.x, p.y + 2.4, p.z];
  const v = T.lob(from[0], from[1], from[2], tx, ty, tz, T.PROJ[3].g);
  const big = mode === 2;
  fireProj(p, 3, from, v, T.ROLES[3].dmg * (1 + 0.15 * up.dmg) * (1 + 0.12 * up.cata) * (big ? 1.6 : 1) * (eng ? 1.25 : 1),
    { rad: (6 + 0.8 * up.cata + (eng ? 1.2 : 0)) * (big ? 1.5 : 1), fire: big, life: 6 });
  p.atkT = 0.5; ev('s', 2, p.id, q10(from[0]), q10(from[1]), q10(from[2]), big ? 1 : 0);
}

function repair(p) {
  // tronçon le plus proche du joueur (rayon 11) ou donjon
  const r = Math.hypot(p.x, p.z);
  let seg = -1, bd = 1e9;
  for (let i = 0; i < T.WALL_N; i++) {
    const a = T.segCenter(i), d = Math.hypot(Math.cos(a) * T.WALL_R - p.x, Math.sin(a) * T.WALL_R - p.z);
    if (d < bd) { bd = d; seg = i; }
  }
  if (bd < 11) {
    if (G.wallHp[seg] >= segMax(seg)) return;
    const amt = Math.min(segMax(seg) - G.wallHp[seg], 240 * DT), cost = amt / 25;
    if (p.gold < cost) return;
    p.gold -= cost;
    if (G.wallHp[seg] <= 0) G.wallHp[seg] = segMax(seg) * 0.08;
    G.wallHp[seg] += amt; p.repT += DT;
    if (p.repT > 0.25) { p.repT = 0; ev('rp', q10(p.x), q10(p.y + 1), q10(p.z), seg); }
  } else if (r < T.KEEP_R + 9) {
    if (G.keepHp >= G.keepMax) return;
    const amt = Math.min(G.keepMax - G.keepHp, 320 * DT), cost = amt / 30;
    if (p.gold < cost) return;
    p.gold -= cost; G.keepHp += amt; p.repT += DT;
    if (p.repT > 0.25) { p.repT = 0; ev('rp', q10(p.x), q10(p.y + 1), q10(p.z), -1); }
  }
}

function summon(p, idx) {
  const k = T.SUMMONS[idx];
  if (!k || !p.alive || (G.phase !== 1 && G.phase !== 2)) return;
  const d = UN[k];
  if (p.scd[idx] > 0) return say(p, 'Invocation en recharge');
  if (p.gold < d.cost) return say(p, 'Pas assez d\'or');
  if (popUsed() + d.pop > popCap()) return say(p, 'Population maximale atteinte');
  let u;
  if (k === 'sarch') {
    const slot = freeSlot(Math.atan2(p.z, p.x));
    if (slot < 0) return say(p, 'Remparts complets');
    const a = slot * (TAU / rampartSlots);
    u = mkUnit(k, Math.cos(a) * (T.WALL_R + 0.3), Math.sin(a) * (T.WALL_R + 0.3), 1);
    u.wall = true; u.slot = slot; G.slots.add(slot);
  } else {
    const a = Math.random() * TAU, r = 10 + Math.random() * 10;
    u = mkUnit(k, Math.cos(a) * r, Math.sin(a) * r, 1);
  }
  u.hp = u.maxhp = Math.round(d.hp * (1 + 0.04 * G.wave));
  u.post = Math.random() * TAU;
  G.units.push(u);
  p.gold -= d.cost; p.scd[idx] = d.scd;
  ev('m', d.i, q10(u.x), q10(u.z), p.id);
  ev('msg', `${p.name} invoque : ${d.n}`);
}
function say(p, text) { if (p.conn) p.conn.send(JSON.stringify({ t: 'toast', m: text })); }

function ultimate(p) {
  if (G.phase !== 2 || G.ult < 100 || !p.alive) return G.phase === 2 ? say(p, 'Ultime pas prêt') : undefined;
  G.ult = 0;
  const ap = [p.inp.ax, p.inp.ay, p.inp.az];
  const cx = ap[0], cz = ap[2];
  ev('ul', q10(cx), q10(cz), p.id);
  ev('msg', `☄ ${p.name} déchaîne la Pluie de feu !`);
  for (let i = 0; i < 22; i++) G.pending.push({ t: G.t + 0.3 + i * 0.22, cx, cz, own: p.id });
}
function healSpell(p) {
  if (G.healCd > 0) return say(p, `Soin en recharge (${Math.ceil(G.healCd)} s)`);
  if (p.gold < 100) return say(p, 'Il faut 100 or');
  if (G.phase !== 1 && G.phase !== 2) return;
  p.gold -= 100; G.healCd = 40;
  for (const q of G.players.values()) if (q.alive) q.hp = Math.min(q.maxhp, q.hp + q.maxhp * 0.6);
  for (const u of G.units) if (u.team === 1) u.hp = Math.min(u.maxhp, u.hp + u.maxhp * 0.6);
  G.keepHp = Math.min(G.keepMax, G.keepHp + G.keepMax * 0.1);
  for (let i = 0; i < T.WALL_N; i++) if (G.wallHp[i] > 0) G.wallHp[i] = Math.min(segMax(i), G.wallHp[i] + segMax(i) * 0.15);
  ev('hl', p.id);
  ev('msg', `✨ ${p.name} lance la Bénédiction`);
}

function buy(p, k) {
  const u = T.UPGRADES.find(x => x.k === k);
  if (!u) return;
  const lvl = u.team ? G.team[k] : (u.once ? 0 : p.up[k]);
  if (!u.once && lvl >= u.max) return;
  const cost = T.upCost(u, lvl);
  if (p.gold < cost) return say(p, 'Pas assez d\'or');
  if (k === 'balist' && p.up.balist) return;
  p.gold -= cost;
  if (u.team) {
    G.team[k]++;
    if (k === 'walls') {
      const oldMax = [G.wallMax, G.gateMax];
      recalcStructures(false);
      for (let i = 0; i < T.WALL_N; i++) if (G.wallHp[i] > 0) G.wallHp[i] += (T.isGate(i) ? G.gateMax - oldMax[1] : G.wallMax - oldMax[0]);
    } else if (k === 'keep') recalcStructures(false);
  } else if (k === 'rep') {
    for (let i = 0; i < T.WALL_N; i++) G.wallHp[i] = Math.max(G.wallHp[i], segMax(i) * 0.6);
  } else if (k === 'kheal') G.keepHp = Math.min(G.keepMax, G.keepHp + 1500);
  else {
    p.up[k]++;
    if (k === 'hp') { p.maxhp = maxHpOf(p); p.hp = Math.min(p.maxhp, p.hp + 25); }
  }
  ev('b', p.id, k);
  sendMe(p);
}
function sendMe(p) {
  if (p.conn) p.conn.send(JSON.stringify({ t: 'me', up: p.up, team: G.team }));
}

// ---------------------------------------------------------------- Boucle
// ---- mode triche : vol, Super Saiyan, kaméhaméha (réservé à la machine hôte)
function samyAllowed(p) { return p.cheat || G.samy; }
function cheatAction(p, a) {
  if (a === 'samy') {
    if (!p.cheat) return;
    G.samy = !G.samy;
    if (!G.samy) for (const q of G.players.values()) if (!q.cheat) { q.fly = false; q.laser = null; }
    ev('samy', G.samy ? 1 : 0);
    ev('msg', G.samy ? '✨ SUPER SAMI pour tous ! J : voler · K : yeux laser · O : explosion' : 'Le pouvoir Super Sami est désactivé');
    return;
  }
  if (!p.alive) return;
  if (a === 'boom' && samyAllowed(p)) { boomSelf(p); return; }
  if (a === 'fly' && samyAllowed(p) && !p.cheat) {
    if (p.mount >= 0) dismount(p);
    p.fly = !p.fly; p.vy = 0; if (p.fly) { p.grounded = false; p.y += 2.5; }
    ev('msg', p.fly ? '🕊 ' + p.name + ' s\'envole' : p.name + ' se pose');
    return;
  }
  if (!p.cheat) return;
  if (a === 'fly') {
    if (p.mount >= 0) dismount(p);
    p.fly = !p.fly; p.vy = 0;
    if (p.fly) { p.grounded = false; p.y += 2.5; }
    ev('msg', p.fly ? '🕊 ' + p.name + ' s\'envole' : p.name + ' se pose');
  } else if (a === 'ssj') {
    p.ssj = !p.ssj; p.maxhp = maxHpOf(p); p.hp = p.maxhp;
    ev('ssj', p.id, p.ssj ? 1 : 0);
    ev('msg', p.ssj ? '⚡ ' + p.name + ' devient Super Saiyan !' : p.name + ' reprend sa forme normale');
  } else if (a === 'kame' && p.kameCharge <= 0 && p.kameBeam <= 0) {
    p.kameCharge = 0.9; ev('kc', p.id);
  }
}
function boomSelf(p) {
  explode(p.x, p.z, 18, 2500, p, 1, p.y);
  ev('msg', '💥 ' + p.name + ' se fait exploser !');
  const sv = p.ssj; p.ssj = false; p.fly = false; p.laser = null;
  hurtPlayer(p, 1e9);
  p.ssj = sv;
}
// yeux laser : rayon fin tenu tant que la touche est enfoncée
function laserTick(p) {
  if (!p.inp.ls || !samyAllowed(p) || p.kameCharge > 0 || p.kameBeam > 0) { p.laser = null; return; }
  const ap = [p.inp.ax, p.inp.ay, p.inp.az];
  const ox = p.x + Math.sin(p.rot) * 0.35, oy = p.y + 1.62, oz = p.z + Math.cos(p.rot) * 0.35;
  let dx = ap[0] - ox, dy = ap[1] - oy, dz = ap[2] - oz; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  let len = 140;
  for (let t = 2; t < 140; t += 1.5) { const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t; if (y < ground(x, z)) { len = t; break; } }
  p.laser = { ox, oy, oz, dx, dy, dz, len };
  const hit = new Set();
  for (let t = 0; t <= len; t += 5) {
    const x = ox + dx * t, z = oz + dz * t;
    for (const u of near(eGrid, x, z, 6)) {
      if (u.dead || hit.has(u)) continue;
      const d = UN[u.type], ux = u.x - ox, uy = ground(u.x, u.z) + d.h * 0.5 - oy, uz = u.z - oz;
      const sT = clamp(ux * dx + uy * dy + uz * dz, 0, len);
      if (Math.hypot(ox + dx * sT - u.x, oy + dy * sT - (uy + oy), oz + dz * sT - u.z) < 1.0 + d.r) { hit.add(u); hurtUnit(u, 10, p, true); }
    }
  }
  const foe = duelFoe(p);
  if (foe) { const ux = foe.x - ox, uy = foe.y + 1 - oy, uz = foe.z - oz, sT = clamp(ux * dx + uy * dy + uz * dz, 0, len); if (Math.hypot(ox + dx * sT - foe.x, oy + dy * sT - (foe.y + 1), oz + dz * sT - foe.z) < 1.1) hurtPlayer(foe, 2.5); }
  if (G.tick % 6 === 0 && len < 140) ev('ig', q10(ox + dx * len), q10(oy + dy * len), q10(oz + dz * len), 0);
}

function kameTick(p) {
  if (p.kameCharge > 0) {
    p.kameCharge -= DT;
    if (p.kameCharge <= 0) { p.kameBeam = 2.2; ev('kb', p.id); }
    return;
  }
  p.kameBeam -= DT;
  if (p.kameBeam <= 0) { p.kameBeam = 0; p.beam = null; return; }
  const ap = [p.inp.ax, p.inp.ay, p.inp.az];
  const ox = p.x + Math.sin(p.rot) * 0.9, oy = p.y + 1.3, oz = p.z + Math.cos(p.rot) * 0.9;
  let dx = ap[0] - ox, dy = ap[1] - oy, dz = ap[2] - oz; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  const len = 420;          // le faisceau traverse tout
  let hit = len;
  for (let t = 2; t < 420; t += 2) { const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t; if (y < ground(x, z)) { hit = t; break; } }
  const w = p.ssj ? 10 : 6;
  p.beam = { ox, oy, oz, dx, dy, dz, w, len, hit };
  // tout ce qui touche le faisceau est pulvérisé
  for (let t = 0; t <= len; t += 7) {
    const x = ox + dx * t, z = oz + dz * t;
    for (const u of near(eGrid, x, z, w + 10)) {
      if (u.dead) continue;
      const d = UN[u.type], ux = u.x - ox, uy = ground(u.x, u.z) + d.h * 0.5 - oy, uz = u.z - oz;
      const s = clamp(ux * dx + uy * dy + uz * dz, 0, len), cx = ox + dx * s - u.x, cy = oy + dy * s - (uy + oy), cz = oz + dz * s - u.z;
      if (Math.hypot(cx, cy, cz) < w / 2 + d.r + 1.5) hurtUnit(u, 1e8, p, true);
    }
  }
  const kf = duelFoe(p);
  if (kf && G.tick % 3 === 0) { const ux = kf.x - ox, uy = kf.y + 1 - oy, uz = kf.z - oz, sT = clamp(ux * dx + uy * dy + uz * dz, 0, len); if (Math.hypot(ox + dx * sT - kf.x, oy + dy * sT - (kf.y + 1), oz + dz * sT - kf.z) < w / 2 + 1) hurtPlayer(kf, 45); }
  if (G.tick % 5 === 0) explode(ox + dx * hit, oz + dz * hit, p.ssj ? 17 : 12, 1e6, p, 1, oy + dy * hit);
}

function updatePlayer(p) {
  p.cd -= DT; p.spCd -= DT; p.spT -= DT; p.atkT -= DT; p.swCd -= DT;
  for (let i = 0; i < 3; i++) p.scd[i] -= DT;
  if (!p.alive) {
    p.kameCharge = p.kameBeam = 0; p.beam = null; p.fly = false; p.laser = null;
    if (p.mount >= 0) dismount(p);
    if (G.t >= p.respawnAt) {
      p.alive = true; p.maxhp = maxHpOf(p); p.hp = p.maxhp;
      const [x0, z0] = yardPos(0, true); p.x = x0; p.z = z0; p.y = 0; p.vy = 0; p.grounded = true;
      ev('pr', p.id);
    }
    return;
  }
  const mods = pMods(p);
  if (p.spT > 0 && p.role === 2) mods.spd *= 1.5;
  const jmp = p.inp.jp !== p.lastJp; p.lastJp = p.inp.jp;
  if (p.fly && !samyAllowed(p)) p.fly = false;
  const casting = p.kameCharge > 0 || p.kameBeam > 0;
  if (casting) kameTick(p);
  const imx = casting ? 0 : p.inp.mx, imz = casting ? 0 : p.inp.mz;
  if (p.fly && p.mount < 0) {
    T.stepFly(p, { mx: imx, mz: imz, fy: casting ? 0 : p.inp.fy }, DT, mods);
  } else if (p.mount >= 0) {
    const e = G.engines[p.mount];
    p.x = e.x; p.z = e.z; p.y = e.y; p.vx = p.vz = p.hs = 0;
  } else {
    T.stepPlayer(p, { mx: imx, mz: imz, jmp: jmp && !casting }, DT, CTX, mods);
    if (p.landV < -17 && p.alive && !p.ssj) hurtPlayer(p, Math.round((-p.landV - 16) * 5));
    if (p.y < -3) p.y = 0;
  }
  playerAct(p);
  laserTick(p);
  if (p.mount >= 0) { const e = G.engines[p.mount]; e.rot = e.rot0 + clamp(T.angDiff(p.rot, e.rot0), -1.9, 1.9); }
}

function tick() {
  G.t += DT; G.tick++;
  G.tod = (G.tod + DT / 420) % 1;
  if (G.phase === 0) return;
  if (G.healCd > 0) G.healCd -= DT;

  if (G.phase === 3) {
    if (G.t >= G.overAt) toLobby();
    return;
  }
  if (G.phase === 1) {
    G.prepT -= DT;
    const hum = [...G.players.values()];
    if (hum.length && hum.every(p => p.ready) && G.prepT > 3) G.prepT = 3;
    if (G.prepT <= 0) startWave();
  } else if (G.phase === 2) {
    G.waveT += DT;
    let alive = 0; for (const u of G.units) if (u.team === 0 && !u.dead) alive++;
    while (G.queue.length && G.queue[0].t <= G.waveT && alive < MAX_ENEMIES) { const q = G.queue.shift(); spawnEnemy(q.type, q.pt); alive++; }
    if (!G.queue.length && alive === 0) endWave();
  }

  const en = [], al = [];
  for (const u of G.units) (u.team === 0 ? en : al).push(u);
  eGrid = buildGrid(en); aGrid = buildGrid(al);

  updateGates();
  if (G.tick % 300 === 0) saveGame();
  for (const p of G.players.values()) updatePlayer(p);
  for (const u of en) updateEnemy(u);
  for (const u of al) updateAlly(u);
  // enemis morts pendant ce tick : nettoyage des grilles non nécessaire (filtre u.dead)
  updateProjs();

  // météores programmés
  for (let i = G.pending.length - 1; i >= 0; i--) {
    const m = G.pending[i];
    if (G.t < m.t) continue;
    G.pending.splice(i, 1);
    const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 13;
    const tx = m.cx + Math.cos(a) * r, tz = m.cz + Math.sin(a) * r, ty = ground(tx, tz), tt = 1.1;
    const sx = tx - 30, sz = tz - 18, sy = ty + 95;
    G.projs.push({ id: G.nextId++, k: 5, x: sx, y: sy, z: sz, vx: (tx - sx) / tt, vy: (ty - sy) / tt, vz: (tz - sz) / tt, dmg: 320, rad: 6, own: m.own, life: 4, hit: null });
  }
  // zones de feu
  for (let i = G.zones.length - 1; i >= 0; i--) {
    const z = G.zones[i]; z.t -= DT;
    if (z.t <= 0) { G.zones.splice(i, 1); continue; }
    const owner = G.players.get(z.own);
    for (const u of near(eGrid, z.x, z.z, z.r + 3)) if (!u.dead && Math.hypot(u.x - z.x, u.z - z.z) < z.r) hurtUnit(u, z.dps * DT, owner, true);
  }
  // morts
  if (G.units.some(u => u.dead)) G.units = G.units.filter(u => !u.dead);
  // défaite : donjon
  if (G.keepHp <= 0 && G.phase !== 3) gameOver();
}

// ---------------------------------------------------------------- Réseau (appelé par server.js)
function broadcastRaw(obj) { const s = JSON.stringify(obj); for (const p of G.players.values()) if (p.conn) p.conn.send(s); }
function lobbyMsg() {
  return {
    t: 'lobby', phase: G.phase, diff: G.diff, best: G.best,
    save: G.saveData ? { wave: G.saveData.nextWave, score: G.saveData.score, diff: G.saveData.diff, at: G.saveData.savedAt, names: Object.values(G.saveData.players || {}).map(q => q.n).join(', ') } : null,
    players: [...G.players.values()].map(p => ({ id: p.id, n: p.name, c: p.color, h: p.host ? 1 : 0, r: p.ready ? 1 : 0 })),
  };
}
function broadcastLobby() { broadcastRaw(lobbyMsg()); }

function join(conn, m) {
  if (G.players.size >= T.MAX_PLAYERS) { conn.send(JSON.stringify({ t: 'full' })); return null; }
  const p = newPlayer(conn, cleanName(m.name));
  p.cheat = LOCAL_ADDRS.has(conn.addr || '');
  if (![...G.players.values()].some(q => q !== p && q.host)) p.host = true;
  if (p.host && T.DIFFS[m.diff]) G.diff = m.diff;
  if (G.phase === 0 && G.players.size === 1) resetGame();
  placePlayer(p, G.players.size - 1);
  const restored = (G.phase === 1 || G.phase === 2) && applySaved(p);
  if (!restored) p.gold = G.phase === 0 ? 0 : 120 + G.wave * 60;
  healPlayerFull(p);
  conn.send(JSON.stringify({
    t: 'welcome', id: p.id, host: p.host, colors: COLORS, phase: G.phase, cheat: p.cheat, samy: G.samy,
    cfg: { diffs: Object.fromEntries(Object.entries(T.DIFFS).map(([k, v]) => [k, v.n])) },
  }));
  sendMe(p);
  broadcastLobby();
  console.log(`+ ${p.name} (${conn.addr}) — ${G.players.size} joueur(s)`);
  return p;
}
function leave(p) {
  if (!p || !G.players.has(p.id)) return;
  if (p.mount >= 0) dismount(p);
  if (p.duel) endDuel(p, 'déconnexion');
  if (G.phase === 1 || G.phase === 2) G.savedPlayers[keyOf(p.name)] = packPlayer(p);
  G.players.delete(p.id);
  console.log(`- ${p.name}`);
  if (p.host) { const n = [...G.players.values()][0]; if (n) n.host = true; }
  if (G.players.size === 0) { saveGame(); G.phase = 0; resetGame(); return; }
  broadcastLobby();
}

function message(p, m) {
  const num = (v, a, b) => clamp(Number.isFinite(v) ? v : 0, a, b);
  switch (m.t) {
    case 'in': {
      const i = p.inp;
      i.mx = num(m.mx, -1, 1); i.mz = num(m.mz, -1, 1);
      i.ax = num(m.ax, -400, 400); i.ay = num(m.ay, -50, 200); i.az = num(m.az, -400, 400);
      i.f = m.f ? 1 : 0; i.sp = m.sp | 0; i.rep = m.rep ? 1 : 0; i.as = m.as ? 1 : 0; i.jp = m.jp | 0; i.fy = num(m.fy, -1, 1); i.ls = m.ls ? 1 : 0;
      break;
    }
    case 'role': if (G.phase === 1 || G.phase === 2) setRole(p, m.r); break;
    case 'cheat': cheatAction(p, String(m.a)); break;
    case 'use': if (G.phase === 1 || G.phase === 2) useAction(p); break;
    case 'summon': summon(p, m.k | 0); break;
    case 'ult': ultimate(p); break;
    case 'heal': healSpell(p); break;
    case 'buy': if (G.phase === 1 || G.phase === 2) buy(p, String(m.k)); break;
    case 'ready': if (G.phase === 1) { p.ready = !p.ready; broadcastLobby(); } break;
    case 'diff': if (p.host && G.phase === 0 && T.DIFFS[m.d]) { G.diff = m.d; broadcastLobby(); } break;
    case 'start': if (p.host && G.phase === 0) { startGame(m.diff, !!m.resume); } break;
    case 'duelInv': {
      const t = G.players.get(m.to | 0);
      if (!t || t === p || !p.alive || !t.alive || (G.phase !== 1 && G.phase !== 2)) return say(p, 'Défi impossible');
      if (p.duel || t.duel) return say(p, 'Un des deux combat déjà en duel');
      t.invites.set(p.id, G.t + 30);
      if (t.conn) t.conn.send(JSON.stringify({ t: 'invite', from: p.id, name: p.name }));
      say(p, 'Défi envoyé à ' + t.name);
      break;
    }
    case 'duelAns': {
      const f = G.players.get(m.from | 0), exp = p.invites.get(m.from | 0);
      if (!f || !exp || exp < G.t) return say(p, 'Invitation expirée');
      p.invites.delete(m.from | 0);
      if (!m.ok) { say(f, p.name + ' refuse le duel'); break; }
      if (f.duel || p.duel || !f.alive || !p.alive) return say(p, 'Duel impossible');
      f.duel = p.id; p.duel = f.id;
      ev('msg', '⚔ DUEL : ' + f.name + ' contre ' + p.name + ' !');
      break;
    }
    case 'duelEnd': if (p.duel) endDuel(p, p.name + ' abandonne'); break;
    case 'lobby': if (p.host && G.phase === 3) toLobby(); break;
    case 'name': p.name = cleanName(m.n); broadcastLobby(); break;
    case 'dbg': if (process.env.TD_DEBUG) { if (m.gold) p.gold += m.gold; if (m.wave) { G.wave = m.wave - 1; if (G.phase === 1) G.prepT = 0; } if (m.ult) G.ult = 100; if (m.god !== undefined) G.god = m.god ? 1 : 0; if (m.keep !== undefined) G.keepHp = m.keep; if (m.tod !== undefined) G.tod = m.tod; if (m.hurtWall !== undefined) hurtWall(m.hurtWall, 99999); if (m.tp) { p.x = m.tp[0]; p.z = m.tp[1]; p.y = m.ty || 0; p.vy = 0; p.grounded = false; } if (m.spawn && UN[m.spawn]) { for (let i = 0; i < (m.n || 1); i++) { G.spawnPts = G.spawnPts.length ? G.spawnPts : [0]; const u = mkUnit(m.spawn, (m.x || 60) + i * 3, (m.z || 0) + (i % 2) * 3, UN[m.spawn].team); u.hp = u.maxhp = Math.round(UN[m.spawn].hp * hpScale()); u.post = Math.random() * TAU; G.units.push(u); } } } break;
    case 'ping': p.conn.send(JSON.stringify({ t: 'pong', c: m.c })); break;
    default: break;
  }
}

// ---------------------------------------------------------------- Snapshot
function snapshot() {
  const pl = [];
  for (const p of G.players.values()) {
    const fl = (p.alive ? 1 : 0) | (p.atkT > 0 ? 2 : 0) | (p.mount >= 0 ? 4 : 0) | (p.spT > 0 ? 8 : 0) | (p.grounded ? 0 : 16) | (p.kameCharge > 0 ? 32 : 0) | (p.kameBeam > 0 ? 64 : 0) | (p.ssj ? 128 : 0) | (p.fly ? 256 : 0) | (p.laser ? 512 : 0) | (p.duel ? 1024 : 0);
    pl.push([p.id, q10(p.x), q10(p.y), q10(p.z), q100(p.rot), Math.round(p.hp), p.maxhp, p.role, fl, Math.floor(p.gold), q10(Math.max(0, p.spCd)), q10(Math.max(0, p.cd)), q10(p.hs), p.kills,
      p.alive ? 0 : q10(Math.max(0, p.respawnAt - G.t)), p.ready ? 1 : 0, ...p.scd.map(v => q10(Math.max(0, v))), p.duel || 0, p.duelWins || 0]);
  }
  const un = [];
  for (const u of G.units) {
    if (u.dead) continue;
    un.push([u.id, UN[u.type].i, q10(u.x), q10(u.z), q100(u.rot), Math.max(1, Math.round(u.hp / u.maxhp * 100)), (u.atkT > 0 ? 1 : 0) | (u.wall ? 2 : 0) | (u.hitT > 0 ? 4 : 0)]);
  }
  const pj = G.projs.map(p => [p.id, p.k, q10(p.x), q10(p.y), q10(p.z), q10(p.vx), q10(p.vy), q10(p.vz), p.fire ? 1 : 0]);
  let left = G.queue.length; for (const u of G.units) if (u.team === 0 && !u.dead) left++;
  const msg = {
    t: 's', k: G.tick, ph: G.phase, wv: G.wave, pt: Math.max(0, Math.round(G.prepT * 10)), er: left,
    g: [Math.round(G.keepHp), G.keepMax, Math.round(G.ult), Math.round(G.healCd * 10), popUsed(), popCap(), Math.round(G.tod * 10000), G.weather, G.score, G.kills],
    w: G.wallHp.map(Math.round), wm: [G.wallMax, G.gateMax],
    gt: G.gates.map(g => (g.open > 0.8 ? 1 : 0) | (g.locked ? 2 : 0) | (Math.round(g.open * 100) << 2)), en: G.engines.map(e => [e.user, q100(e.rot)]),
    bm: [...G.players.values()].filter(p => p.kameBeam > 0 && p.beam).map(p => [p.id, q10(p.beam.ox), q10(p.beam.oy), q10(p.beam.oz), Math.round(p.beam.dx * 1000), Math.round(p.beam.dy * 1000), Math.round(p.beam.dz * 1000), q10(p.beam.w), q10(p.beam.len)]),
    sm: G.samy ? 1 : 0,
    lz: [...G.players.values()].filter(p => p.laser).map(p => [p.id, q10(p.laser.ox), q10(p.laser.oy), q10(p.laser.oz), Math.round(p.laser.dx * 1000), Math.round(p.laser.dy * 1000), Math.round(p.laser.dz * 1000), q10(p.laser.len)]),
    p: pl, u: un, j: pj, z: G.zones.map(z => [q10(z.x), q10(z.z), q10(z.r)]), ev: G.events,
  };
  G.events = []; dCount = 0;
  return JSON.stringify(msg);
}

module.exports = { G, T, join, leave, message, tick, snapshot, lobbyMsg, DT, saveNow: saveGame };
