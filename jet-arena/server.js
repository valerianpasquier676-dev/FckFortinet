'use strict';
// Jet Arena - serveur de combat aérien LAN (aucune dépendance, juste Node.js)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const S = require('./public/shared.js');

const PORT = Number(process.env.PORT) || 3838;
const PUBLIC = path.join(__dirname, 'public');

// ---------------------------------------------------------------- Constantes
const STEP = 1 / 60;
const MAX_PLAYERS = 16, MAX_BOTS = 8;
const COLORS = 12;
const HIT_R = 11;                 // rayon de collision d'un avion (m)
const BULLET_SPEED = 900, BULLET_LIFE = 1.6, BULLET_DMG = 7, GUN_CD = 0.055;
const MSL_MAX = 4, MSL_REGEN = 10, MSL_SPEED = 430, MSL_TURN = 1.7, MSL_LIFE = 9, MSL_RADIUS = 60;
const LOCK_RANGE = 3800, LOCK_COS = Math.cos(0.33), LOCK_TIME = 1.4;
const RESPAWN_MS = 2500, INVULN = 3.5, OVER_MS = 9000;
const DIFF = {
  easy:   { noise: 0.7,  cos: 0.996,  range: 850,  msl: 0.008, ev: 0.004, gain: 0.7 },
  normal: { noise: 0.35, cos: 0.9975, range: 1150, msl: 0.03,  ev: 0.02,  gain: 1 },
  hard:   { noise: 0.12, cos: 0.9985, range: 1400, msl: 0.06,  ev: 0.06,  gain: 1.15 },
};
let difficulty = 'normal';
const localAddrs = new Set(['127.0.0.1', '::1']);
for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) localAddrs.add(a.address);
const BOT_NAMES = ['Faucon', 'Corbeau', 'Vipère', 'Spectre', 'Tempête', 'Fantôme', 'Éclair', 'Mirage'];

// ---------------------------------------------------------------- Maths (quaternions [x,y,z,w])
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
const r4 = v => Math.round(v * 10000) / 10000;
function qmul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
function qaxis(ax, ay, az, ang) { const s = Math.sin(ang / 2); return [ax * s, ay * s, az * s, Math.cos(ang / 2)]; }
function qnorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
function qrot(q, v) {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}
const qconj = q => [-q[0], -q[1], -q[2], q[3]];
const FWD = [0, 0, -1], RIGHT = [1, 0, 0], UP = [0, 1, 0];
const len3 = v => Math.hypot(v[0], v[1], v[2]);
const norm3 = v => { const l = len3(v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// ---------------------------------------------------------------- État
const players = new Map();
let bullets = [], missiles = [];
let events = [];
let nextId = 1, nextMsl = 1;
let simT = 0;               // temps de simulation (ms)
let phase = 0, phaseEnd = 0, winner = '';

function pickColor() {
  const used = new Set([...players.values()].map(p => p.color));
  for (let i = 0; i < COLORS; i++) if (!used.has(i)) return i;
  return Math.floor(Math.random() * COLORS);
}
function cleanName(s) {
  s = String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16);
  return s || 'Pilote';
}

function newPlayer(name, bot, conn) {
  const p = {
    id: nextId++, name, bot, conn, color: pickColor(),
    x: 0, y: 1000, z: 0, q: [0, 0, 0, 1], speed: 150, throttle: 0.6,
    hp: 100, alive: false, kills: 0, deaths: 0,
    in: { p: 0, r: 0, y: 0, th: 0.6, f: 0, m: 0, as: 1, sm: 0 },
    lastM: 0, cd: 0, mcd: 0, msl: MSL_MAX, mslT: 0, inv: 0, respawnAt: 0, firing: false, warn: 0,
    lockT: 0, lockP: 0, lastHit: null, outT: 0,
    ai: { tgt: 0, tt: 0, noise: 0, nt: 0, evade: 0, evDir: 1, sp: 0 },
  };
  players.set(p.id, p);
  spawn(p);
  return p;
}

function spawn(p) {
  // on choisit, parmi quelques points, celui le plus éloigné des autres avions
  let bx = 0, bz = 0, bd = -1;
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2, r = S.BOUND * (0.3 + Math.random() * 0.45);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    let md = 1e12;
    for (const q of players.values()) if (q !== p && q.alive) md = Math.min(md, Math.hypot(q.x - x, q.z - z));
    if (md > bd) { bd = md; bx = x; bz = z; }
  }
  p.x = bx; p.z = bz;
  p.y = Math.max(900, S.groundHeight(p.x, p.z) + 500);
  const th = Math.atan2(p.x, p.z) + (Math.random() - 0.5) * 0.8; // cap approximatif vers le centre
  p.q = [0, Math.sin(th / 2), 0, Math.cos(th / 2)];
  p.speed = 160; p.throttle = 0.6; p.in.th = 0.6;
  p.hp = 100; p.alive = true; p.inv = INVULN; p.cd = 0; p.msl = MSL_MAX; p.mslT = 0;
  p.lockT = 0; p.lockP = 0; p.lastHit = null; p.outT = 0; p.firing = false;
}

// ---------------------------------------------------------------- Physique de vol (arcade)
function flight(p, dt) {
  const inp = p.in;
  const num = v => (Number.isFinite(v) ? v : 0);
  const ctl = clamp(p.speed / 95, 0.4, 1);
  let pit = clamp(num(inp.p), -1, 1), rol = clamp(num(inp.r), -1, 1), yaw = clamp(num(inp.y), -1, 1);
  const simple = !!inp.sm && !p.bot;
  const tgtTh = clamp(num(inp.th), simple ? 0.3 : 0, 1);
  if (simple) {
    // protection du relief : on cabre et on met les ailes à plat si le sol arrive dans moins de 2 s
    const f0 = qrot(p.q, FWD);
    let danger = false;
    for (const k of [0.6, 1.2, 1.9]) {
      const d = p.speed * k;
      if (p.y + f0[1] * d < S.groundHeight(p.x + f0[0] * d, p.z + f0[2] * d) + 70) { danger = true; break; }
    }
    if (danger && f0[1] < 0.5) {
      const rt = qrot(p.q, RIGHT);
      pit = 1; rol = clamp(rt[1] * 3, -1, 1); yaw = 0;
    }
  }
  p.throttle += clamp(tgtTh - p.throttle, -dt * 0.9, dt * 0.9);

  let q = p.q;
  let fwd = qrot(q, FWD);
  // stall : sous 80 m/s le nez retombe et l'avion s'affaisse
  const stall = simple ? 0 : clamp((80 - p.speed) / 80, 0, 1);
  q = qmul(q, qaxis(1, 0, 0, (pit * 1.15 * ctl - stall * 0.9) * dt));
  q = qmul(q, qaxis(0, 0, 1, -rol * 2.9 * ctl * dt));
  q = qmul(q, qaxis(0, 1, 0, -yaw * 0.5 * ctl * dt));

  if (inp.as) {
    const right = qrot(q, RIGHT), up = qrot(q, UP);
    // virage coordonné : l'inclinaison fait tourner le nez
    q = qmul(qaxis(0, 1, 0, right[1] * 0.55 * ctl * dt), q);
    // remise à plat quand le manche est au neutre
    if (Math.abs(rol) < 0.04 && up[1] > 0.15) q = qmul(q, qaxis(0, 0, 1, -right[1] * 1.6 * dt));
  }
  p.q = q = qnorm(q);
  fwd = qrot(q, FWD);

  const target = 70 + p.throttle * 215;
  p.speed = clamp(p.speed + ((target - p.speed) * 0.45 - 9.81 * fwd[1] * 0.9) * dt, simple ? 85 : 18, 345);
  p.x += fwd[0] * p.speed * dt;
  p.y += fwd[1] * p.speed * dt - stall * 55 * dt;
  p.z += fwd[2] * p.speed * dt;
  return fwd;
}

// ---------------------------------------------------------------- IA des bots
function botThink(p, dt) {
  const ai = p.ai, inp = p.in, D = DIFF[difficulty] || DIFF.normal;
  const fwd = qrot(p.q, FWD);
  inp.f = 0; inp.as = 1; inp.r = 0; inp.y = 0; inp.p = 0;

  // sol / relief devant
  let danger = p.y < 220;
  for (const k of [300, 700, 1200]) {
    const ax = p.x + fwd[0] * k, az = p.z + fwd[2] * k, ay = p.y + fwd[1] * k;
    if (ay < S.groundHeight(ax, az) + 140) { danger = true; break; }
  }
  if (danger) { inp.p = 1; inp.th = 1; return; }

  ai.nt -= dt;
  if (ai.nt <= 0) { ai.nt = 0.6 + Math.random() * 0.8; ai.noise = (Math.random() - 0.5) * D.noise; }
  ai.tt -= dt;
  if (ai.tt <= 0 || !players.get(ai.tgt) || !players.get(ai.tgt).alive) {
    ai.tt = 2;
    let best = 0, bd = 1e12;
    for (const q of players.values()) {
      if (q === p || !q.alive) continue;
      const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2;
      if (d < bd) { bd = d; best = q.id; }
    }
    ai.tgt = best;
  }

  // missile entrant : manœuvre d'évitement
  if (ai.evade > 0) {
    ai.evade -= dt; inp.p = 1; inp.r = ai.evDir; inp.as = 0; inp.th = 1; return;
  }
  for (const m of missiles) {
    if (m.target === p.id && (m.x - p.x) ** 2 + (m.y - p.y) ** 2 + (m.z - p.z) ** 2 < 1100 ** 2 && Math.random() < D.ev) {
      ai.evade = 1.2 + Math.random(); ai.evDir = Math.random() < 0.5 ? -1 : 1; break;
    }
  }

  const t = players.get(ai.tgt);
  let dx, dy, dz, dist = 0;
  const outside = Math.hypot(p.x, p.z) > S.BOUND * 0.85;
  if (outside || !t) {
    dx = -p.x; dy = 900 - p.y; dz = -p.z;
  } else {
    dist = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z);
    const tl = dist / (BULLET_SPEED + p.speed), tf = qrot(t.q, FWD);
    dx = t.x + tf[0] * t.speed * tl - p.x; dy = t.y + tf[1] * t.speed * tl - p.y; dz = t.z + tf[2] * t.speed * tl - p.z;
  }
  const d = norm3([dx, dy, dz]);
  const l = qrot(qconj(p.q), d); // repère local : avant = -z, droite = +x, haut = +y
  const cosA = -l[2];
  const bankWant = clamp(l[0] * 2.2, -1, 1) * 1.0;
  const right = qrot(p.q, RIGHT), bank = -Math.asin(clamp(right[1], -1, 1));
  inp.r = clamp((bankWant - bank) * 3 * D.gain, -1, 1);
  inp.y = clamp((l[0] * 2 + ai.noise) * D.gain, -1, 1);
  inp.p = clamp((l[1] * 3 + ai.noise * 0.5) * D.gain, -1, 1);
  // évitement des collisions avec les autres avions
  for (const q of players.values()) {
    if (q === p || !q.alive || q.id === ai.tgt && dist > 160) continue;
    const rel = qrot(qconj(p.q), [q.x - p.x, q.y - p.y, q.z - p.z]);
    if (rel[2] < 0 && -rel[2] < 240 && Math.abs(rel[0]) < 60 && Math.abs(rel[1]) < 60) {
      inp.y = rel[0] > 0 ? -1 : 1; inp.p = rel[1] > 0 ? -0.6 : 0.6; inp.th = 0.7; break;
    }
  }
  if (cosA < 0) { inp.p = 1; inp.y = l[0] >= 0 ? 1 : -1; }  // cible derrière : grand virage
  inp.th = !t || dist > 1500 ? 1 : dist < 450 ? 0.5 : 0.85;
  if (t && dist < D.range && cosA > D.cos && p.inv <= 0) inp.f = 1;
  if (t && p.inv <= 0 && p.lockP >= 1 && p.msl > 0 && dist > 500 && Math.random() < D.msl) inp.m = (inp.m || 0) + 1;
}

// ---------------------------------------------------------------- Combat
function creditKill(victim, killer, cause) {
  if (!victim.alive) return;
  victim.alive = false; victim.deaths++; victim.respawnAt = simT + RESPAWN_MS; victim.firing = false;
  if (killer && killer !== victim) killer.kills++;
  events.push(['k', killer ? killer.id : 0, victim.id, cause, r1(victim.x), r1(victim.y), r1(victim.z)]);
  events.push(['x', r1(victim.x), r1(victim.y), r1(victim.z), 2]);
  if (killer && killer.kills >= S.KILL_LIMIT && phase === 0) {
    phase = 1; phaseEnd = simT + OVER_MS; winner = killer.name; bullets = []; missiles = [];
  }
}

function damage(victim, amount, killer, cause) {
  if (!victim.alive || victim.inv > 0) return;
  victim.hp -= amount;
  if (killer && killer !== victim) victim.lastHit = { id: killer.id, t: simT };
  if (victim.hp <= 0) { victim.hp = 0; creditKill(victim, killer, cause); }
}

function crashKiller(p) {
  if (p.lastHit && simT - p.lastHit.t < 8000) return players.get(p.lastHit.id) || null;
  return null;
}

function fireGun(p, fwd) {
  const sp = BULLET_SPEED + p.speed;
  const j = 0.003;
  let d = norm3([fwd[0] + (Math.random() - 0.5) * j, fwd[1] + (Math.random() - 0.5) * j, fwd[2] + (Math.random() - 0.5) * j]);
  if (p.in.sm && !p.bot) {
    // aide à la visée : si un ennemi est proche de la ligne de mire, les balles se dirigent vers sa position anticipée
    let best = null, bc = 0.9945;   // ~6°
    for (const q of players.values()) {
      if (q === p || !q.alive) continue;
      const v = [q.x - p.x, q.y - p.y, q.z - p.z], dd = len3(v);
      if (dd > 1400 || dd < 30) continue;
      const c = (v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2]) / dd;
      if (c > bc) { bc = c; best = { q, dd }; }
    }
    if (best) {
      const tf = qrot(best.q.q, FWD), tl = best.dd / sp;
      const want = norm3([best.q.x + tf[0] * best.q.speed * tl - p.x, best.q.y + tf[1] * best.q.speed * tl - p.y, best.q.z + tf[2] * best.q.speed * tl - p.z]);
      d = norm3([d[0] * 0.35 + want[0] * 0.65, d[1] * 0.35 + want[1] * 0.65, d[2] * 0.35 + want[2] * 0.65]);
    }
  }
  const b = { owner: p.id, x: p.x + d[0] * 12, y: p.y + d[1] * 12, z: p.z + d[2] * 12, vx: d[0] * sp, vy: d[1] * sp, vz: d[2] * sp, life: BULLET_LIFE };
  bullets.push(b);
  events.push(['s', p.id, r1(b.x), r1(b.y), r1(b.z), Math.round(b.vx), Math.round(b.vy), Math.round(b.vz)]);
}

function fireMissile(p, fwd) {
  p.msl--; p.mcd = 0.8;
  const locked = (p.lockP >= 1 || (p.in.sm && !p.bot)) && p.lockT && players.get(p.lockT) && players.get(p.lockT).alive;
  missiles.push({
    id: nextMsl++, owner: p.id, target: locked ? p.lockT : 0,
    x: p.x + fwd[0] * 10, y: p.y + fwd[1] * 10 - 2, z: p.z + fwd[2] * 10,
    d: fwd.slice(), v: p.speed + 40, life: MSL_LIFE, age: 0,
  });
  events.push(['m', p.id, locked ? p.lockT : 0]);
}

function explodeMissile(m, now) {
  events.push(['x', r1(m.x), r1(m.y), r1(m.z), 1]);
  const owner = players.get(m.owner);
  for (const q of players.values()) {
    if (!q.alive) continue;
    const d = Math.hypot(q.x - m.x, q.y - m.y, q.z - m.z);
    if (d < MSL_RADIUS) damage(q, Math.round(80 * (1 - d / MSL_RADIUS) + 20), owner, 'missile');
  }
}

function updateLock(p, fwd, dt) {
  const easy = p.in.sm && !p.bot;
  let best = 0, bestCos = easy ? Math.cos(0.52) : LOCK_COS;
  if (p.msl > 0) {
    for (const q of players.values()) {
      if (q === p || !q.alive || q.inv > 0) continue;
      const v = [q.x - p.x, q.y - p.y, q.z - p.z], d = len3(v);
      if (d > LOCK_RANGE || d < 150) continue;
      const c = (v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2]) / d;
      if (c < bestCos) continue;
      let clear = true;
      for (let i = 1; i < 10; i++) {
        const k = i / 10;
        if (p.y + v[1] * k < S.groundHeight(p.x + v[0] * k, p.z + v[2] * k)) { clear = false; break; }
      }
      if (clear) { best = q.id; bestCos = c; }
    }
  }
  if (best && best === p.lockT) p.lockP = Math.min(1, p.lockP + dt / (easy ? 0.6 : LOCK_TIME));
  else { p.lockT = best; p.lockP = 0; }
}

// ---------------------------------------------------------------- Boucle
function resetRound() {
  phase = 0; winner = ''; bullets = []; missiles = [];
  for (const p of players.values()) { p.kills = 0; p.deaths = 0; p.alive = false; }
  for (const p of players.values()) spawn(p);
}

function step(dt) {
  simT += dt * 1000;
  if (phase === 1) { if (simT >= phaseEnd) resetRound(); return; }

  for (const p of players.values()) {
    if (!p.alive) { if (simT >= p.respawnAt) spawn(p); continue; }
    if (p.bot) botThink(p, dt);
    const fwd = flight(p, dt);
    if (p.inv > 0) p.inv -= dt;

    // limite de la carte
    const rr = Math.hypot(p.x, p.z);
    p.warn = rr > S.BOUND ? 1 : 0;
    if (p.warn) { p.outT += dt; if (p.outT > 4) damage(p, 14 * dt * 4, null, 'zone'); } else p.outT = 0;

    // sol / mer
    if (p.y < S.groundHeight(p.x, p.z) + 3) { creditKill(p, crashKiller(p), 'crash'); continue; }

    // armes
    p.cd -= dt; p.mcd -= dt;
    p.firing = !!p.in.f;
    if (p.in.f) { while (p.cd <= 0) { p.cd += GUN_CD; fireGun(p, fwd); } } else p.cd = Math.max(p.cd, 0);
    if (p.msl < MSL_MAX) { p.mslT += dt; if (p.mslT >= MSL_REGEN) { p.mslT = 0; p.msl++; } }
    if (p.in.m !== p.lastM) { p.lastM = p.in.m; if (p.msl > 0 && p.mcd <= 0) fireMissile(p, fwd); }
    updateLock(p, fwd, dt);
  }

  // collisions entre avions
  const list = [...players.values()].filter(q => q.alive);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.inv > 0 || b.inv > 0) continue;
      if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 < (HIT_R * 1.3) ** 2) {
        creditKill(a, b, 'ram'); creditKill(b, a, 'ram');
      }
    }
  }

  // balles
  const keep = [];
  for (const b of bullets) {
    const ox = b.x, oy = b.y, oz = b.z;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.life -= dt;
    if (b.life <= 0 || b.y < 0) continue;
    let hit = false;
    const dx = b.x - ox, dy = b.y - oy, dz = b.z - oz, dd = dx * dx + dy * dy + dz * dz || 1;
    for (const q of players.values()) {
      if (!q.alive || q.id === b.owner) continue;
      const t = clamp(((q.x - ox) * dx + (q.y - oy) * dy + (q.z - oz) * dz) / dd, 0, 1);
      const cx = ox + dx * t - q.x, cy = oy + dy * t - q.y, cz = oz + dz * t - q.z;
      if (cx * cx + cy * cy + cz * cz < HIT_R * HIT_R) {
        hit = true;
        if (q.inv <= 0) {
          events.push(['h', r1(b.x), r1(b.y), r1(b.z), q.id]);
          damage(q, BULLET_DMG, players.get(b.owner), 'gun');
        }
        break;
      }
    }
    if (!hit) keep.push(b);
  }
  bullets = keep;

  // missiles
  const mk = [];
  for (const m of missiles) {
    m.age += dt; m.life -= dt;
    m.v = Math.min(MSL_SPEED, m.v + 260 * dt);
    const t = m.target ? players.get(m.target) : null;
    if (t && t.alive) {
      const want = norm3([t.x - m.x, t.y - m.y, t.z - m.z]);
      const cosA = clamp(m.d[0] * want[0] + m.d[1] * want[1] + m.d[2] * want[2], -1, 1);
      const ang = Math.acos(cosA), k = ang > 1e-4 ? Math.min(1, (MSL_TURN * dt) / ang) : 1;
      m.d = norm3([m.d[0] + (want[0] - m.d[0]) * k, m.d[1] + (want[1] - m.d[1]) * k, m.d[2] + (want[2] - m.d[2]) * k]);
    } else m.target = 0;
    m.x += m.d[0] * m.v * dt; m.y += m.d[1] * m.v * dt; m.z += m.d[2] * m.v * dt;
    let boom = m.life <= 0 || m.y < S.groundHeight(m.x, m.z) + 1;
    if (!boom) {
      for (const q of players.values()) {
        if (!q.alive || (q.id === m.owner && m.age < 1.2)) continue;
        if ((q.x - m.x) ** 2 + (q.y - m.y) ** 2 + (q.z - m.z) ** 2 < 30 * 30) { boom = true; break; }
      }
    }
    if (boom) explodeMissile(m); else mk.push(m);
  }
  missiles = mk;
}

function snapshot() {
  const pl = [];
  for (const p of players.values()) {
    const fl = (p.alive ? 1 : 0) | (p.inv > 0 ? 2 : 0) | (p.warn ? 4 : 0) | (p.firing && p.alive ? 8 : 0);
    pl.push([p.id, r1(p.x), r1(p.y), r1(p.z), r4(p.q[0]), r4(p.q[1]), r4(p.q[2]), r4(p.q[3]),
      r1(p.speed), r2(p.throttle), Math.round(p.hp), fl, p.kills, p.deaths,
      p.alive ? 0 : Math.max(0, Math.round(p.respawnAt - simT)), p.msl, p.lockT, r2(p.lockP)]);
  }
  const msg = {
    t: 's', p: pl,
    m: missiles.map(m => [m.id, r1(m.x), r1(m.y), r1(m.z), r2(m.d[0]), r2(m.d[1]), r2(m.d[2]), m.owner, m.target]),
    ev: events, ph: phase,
  };
  if (phase === 1) { msg.w = winner; msg.ro = Math.max(0, Math.round(phaseEnd - simT)); }
  events = [];
  return JSON.stringify(msg);
}

function rosterMsg() {
  return JSON.stringify({ t: 'roster', list: [...players.values()].map(p => ({ id: p.id, n: p.name, c: p.color, b: p.bot ? 1 : 0 })) });
}

function broadcast(str, force) {
  for (const p of players.values()) {
    if (!p.conn) continue;
    if (!force && p.conn.socket.writableLength > 512 * 1024) continue;
    p.conn.send(str);
  }
}

let last = Date.now(), acc = 0, stepN = 0;
setInterval(() => {
  const now = Date.now();
  acc = Math.min(0.25, acc + (now - last) / 1000); last = now;
  if (players.size === 0) { acc = 0; return; }
  while (acc >= STEP) {
    step(STEP); acc -= STEP; stepN++;
    if (stepN % 2 === 0) broadcast(snapshot(), false);
  }
}, 8);

// ---------------------------------------------------------------- Messages clients
function applyMap(m) {
  const map = S.setMap(m);
  resetRound();
  broadcast(JSON.stringify({ t: 'map', map, half: S.HALF, bound: S.BOUND }), true);
  console.log(`Carte : ${map.biome} / ${map.size} / graine ${map.seed}`);
}
S.setMap({ seed: 1 + Math.floor(Math.random() * 999998), biome: 'islands', size: 'medium' });

function setBots(n) {
  n = clamp(Math.floor(Number(n) || 0), 0, MAX_BOTS);
  let bots = [...players.values()].filter(q => q.bot);
  while (bots.length < n && players.size < MAX_PLAYERS) {
    const used = new Set(bots.map(b => b.name));
    const name = BOT_NAMES.map(x => 'Bot ' + x).find(x => !used.has(x)) || 'Bot';
    bots.push(newPlayer(name, true, null));
  }
  while (bots.length > n) players.delete(bots.pop().id);
  broadcast(rosterMsg(), true);
}

function onMessage(conn, text) {
  let m;
  try { m = JSON.parse(text); } catch { return; }
  if (!m || typeof m !== 'object') return;
  const p = conn.player;
  if (m.t === 'join') {
    if (p) return;
    if (players.size >= MAX_PLAYERS) { conn.send(JSON.stringify({ t: 'full' })); return; }
    const firstHuman = ![...players.values()].some(q => q.conn);
    conn.host = localAddrs.has(conn.addr);
    if (conn.host && firstHuman) {
      if (DIFF[m.diff]) difficulty = m.diff;
      if (m.map) { const mp = S.setMap(m.map); resetRound(); console.log(`Carte : ${mp.biome} / ${mp.size} / graine ${mp.seed}`); }
    }
    conn.player = newPlayer(cleanName(m.name), false, conn);
    conn.send(JSON.stringify({ t: 'welcome', id: conn.player.id, host: conn.host, diff: difficulty,
      world: { half: S.HALF, bound: S.BOUND, killLimit: S.KILL_LIMIT, mslMax: MSL_MAX, map: S.MAP } }));
    if (firstHuman && m.bots !== undefined) setBots(m.bots); else broadcast(rosterMsg(), true);
    console.log(`+ ${conn.player.name} (${conn.addr}) — ${[...players.values()].filter(q => q.conn).length} joueur(s)`);
  } else if (!p) {
    return;
  } else if (m.t === 'in') {
    const num = v => (Number.isFinite(v) ? v : 0);
    p.in.p = clamp(num(m.p), -1, 1); p.in.r = clamp(num(m.r), -1, 1); p.in.y = clamp(num(m.y), -1, 1);
    p.in.th = clamp(num(m.th), 0, 1); p.in.sm = m.sm ? 1 : 0; p.in.f = m.f ? 1 : 0; p.in.m = num(m.m) | 0; p.in.as = m.as ? 1 : 0;
  } else if (m.t === 'ping') {
    conn.send(JSON.stringify({ t: 'pong', c: m.c }));
  } else if (m.t === 'newmap') {
    if (!conn.host) return;            // seul le joueur sur l'ordinateur du serveur peut changer la carte
    if (DIFF[m.diff]) difficulty = m.diff;
    applyMap(m.map);
  } else if (m.t === 'bot') {
    const n = [...players.values()].filter(q => q.bot).length;
    setBots(n + (m.d > 0 ? 1 : -1));
  }
}

function onClose(conn) {
  if (conn.closed) return;
  conn.closed = true;
  if (!conn.player) return;
  players.delete(conn.player.id);
  console.log(`- ${conn.player.name}`);
  if (![...players.values()].some(q => q.conn)) { players.clear(); bullets = []; missiles = []; phase = 0; }
  else broadcast(rosterMsg(), true);
}

// ---------------------------------------------------------------- WebSocket minimal (RFC 6455)
class Conn {
  constructor(socket, addr) {
    this.socket = socket; this.addr = addr;
    this.buf = Buffer.alloc(0); this.frags = []; this.player = null; this.closed = false;
    socket.setNoDelay(true); socket.setKeepAlive(true, 15000);
    socket.on('data', d => this.feed(d));
    socket.on('close', () => onClose(this));
    socket.on('error', () => { socket.destroy(); onClose(this); });
  }
  feed(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = !!(b[0] & 0x80), op = b[0] & 0x0f, masked = !!(b[1] & 0x80);
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      if (len > 1 << 20) { this.socket.destroy(); return; }
      const total = off + (masked ? 4 : 0) + len;
      if (b.length < total) return;
      const payload = Buffer.from(b.subarray(off + (masked ? 4 : 0), total));
      if (masked) { const mk = b.subarray(off, off + 4); for (let i = 0; i < payload.length; i++) payload[i] ^= mk[i & 3]; }
      this.buf = b.subarray(total);
      if (op === 0x8) { this.socket.end(); return; }
      if (op === 0x9) { this.raw(0x8a, payload); continue; }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x0) {
        this.frags.push(payload);
        if (fin) { const text = Buffer.concat(this.frags).toString('utf8'); this.frags = []; onMessage(this, text); }
      }
    }
  }
  raw(first, payload) {
    if (this.socket.destroyed) return;
    const n = payload.length;
    let head;
    if (n < 126) head = Buffer.from([first, n]);
    else if (n < 65536) head = Buffer.from([first, 126, n >> 8, n & 255]);
    else { head = Buffer.alloc(10); head[0] = first; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    this.socket.write(Buffer.concat([head, payload]));
  }
  send(str) { this.raw(0x81, Buffer.from(str)); }
}

// ---------------------------------------------------------------- HTTP statique
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json',
};
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (url === '/') url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Interdit'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Introuvable'); }
    const vendor = url.startsWith('/vendor/');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': vendor ? 'max-age=86400' : 'no-cache' });
    res.end(data);
  });
});
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  new Conn(socket, (req.socket.remoteAddress || '').replace('::ffff:', ''));
});
server.on('error', e => {
  console.error(`\n  Impossible d'ouvrir le port ${PORT} (${e.code}). Essaie un autre port :  set PORT=4040 && node server.js\n`);
  process.exit(1);
});
server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  ✈  JET ARENA — serveur lancé\n');
  console.log(`  Toi (cet ordi) :   http://localhost:${PORT}`);
  const skip = /vmware|virtualbox|vethernet|wsl|docker|loopback|bluetooth/i;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (skip.test(name)) continue;
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`  Tes amis (${name}) :  http://${a.address}:${PORT}`);
  }
  console.log('\n  Ctrl+C pour arrêter.\n');
});
