'use strict';
// Neon Arena - serveur de jeu LAN (aucune dépendance, juste Node.js)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT) || 3737;
const PUBLIC = path.join(__dirname, 'public');

// ---------------------------------------------------------------- Constantes de jeu
const W = 1800, H = 1100;
const R = 16;                 // rayon des joueurs
const SPEED = 270;            // px/s
const BULLET_SPEED = 820;
const BULLET_LIFE = 1.1;      // s
const DAMAGE = 20;
const FIRE_CD = 0.28, FIRE_CD_RAPID = 0.11;
const RESPAWN_MS = 3000;
const INVULN = 1.5;           // s après respawn
const KILL_LIMIT = 15;
const OVER_MS = 8000;
const MAX_PLAYERS = 16;
const MAX_BOTS = 6;
const TICK = 60;
const COLORS = 12;

const WALLS = [
  { x: 800, y: 480, w: 200, h: 140 },
  { x: 300, y: 200, w: 260, h: 40 }, { x: 300, y: 200, w: 40, h: 220 },
  { x: 1240, y: 200, w: 260, h: 40 }, { x: 1460, y: 200, w: 40, h: 220 },
  { x: 300, y: 860, w: 260, h: 40 }, { x: 300, y: 680, w: 40, h: 220 },
  { x: 1240, y: 860, w: 260, h: 40 }, { x: 1460, y: 680, w: 40, h: 220 },
  { x: 560, y: 420, w: 40, h: 260 }, { x: 1200, y: 420, w: 40, h: 260 },
  { x: 850, y: 200, w: 100, h: 40 }, { x: 850, y: 860, w: 100, h: 40 },
];

const PICKUPS = [
  { x: 900, y: 320, type: 'hp' }, { x: 900, y: 780, type: 'hp' },
  { x: 150, y: 550, type: 'hp' }, { x: 1650, y: 550, type: 'hp' },
  { x: 450, y: 550, type: 'rapid' }, { x: 1350, y: 550, type: 'rapid' },
].map(p => ({ ...p, active: true, back: 0 }));
const PICKUP_RESPAWN = { hp: 10000, rapid: 15000 };
const RAPID_TIME = 8;

const NUKE_RADIUS = 150;     // pouvoir de l'hôte (clic droit / E)
const NUKE_COOLDOWN = 2500;  // ms
const LASER_RANGE = 950, LASER_DMG = 18, LASER_CD = 0.2, LASER_CD_RAPID = 0.1;
const ULT_RADIUS = 220, ULT_DMG = 60, ULT_RATE = 4, ULT_PER_KILL = 25; // ulti (touche B): charge en ~25 s
let mode = 0;                // 0 = 2D (balles), 1 = 3D (lasers) — basculé par l'hôte (touche T)

function isLocalAddr(addr) {
  if (addr === '127.0.0.1' || addr === '::1') return true;
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.address === addr) return true;
  }
  return false;
}

const BOT_NAMES =['Bot Alpha', 'Bot Bravo', 'Bot Charlie', 'Bot Delta', 'Bot Echo', 'Bot Foxtrot'];

// ---------------------------------------------------------------- État
const players = new Map();
let bullets = [];
let events = [];
let nextId = 1, nextBullet = 1;
let phase = 0;            // 0 = en jeu, 1 = manche terminée
let phaseEnd = 0;
let winner = '';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;

function pickColor() {
  const used = new Set([...players.values()].map(p => p.color));
  for (let i = 0; i < COLORS; i++) if (!used.has(i)) return i;
  return Math.floor(Math.random() * COLORS);
}

function cleanName(s) {
  s = String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16);
  return s || 'Joueur';
}

function newPlayer(name, bot, conn) {
  const p = {
    id: nextId++, name, bot, conn,
    color: pickColor(),
    x: 0, y: 0, ang: 0, hp: 100, alive: false,
    kills: 0, deaths: 0,
    in: { mx: 0, my: 0, ang: 0, fire: false },
    cd: 0, rapid: 0, inv: 0, respawnAt: 0, ult: 0,
    ai: { t: 0, strafe: 1, err: 0, wx: W / 2, wy: H / 2, lx: 0, ly: 0, unstick: 0 },
  };
  players.set(p.id, p);
  spawn(p);
  return p;
}

function inWall(x, y, pad) {
  for (const w of WALLS) {
    if (x > w.x - pad && x < w.x + w.w + pad && y > w.y - pad && y < w.y + w.h + pad) return true;
  }
  return false;
}

function spawn(p) {
  let best = null, bestScore = -1;
  for (let i = 0; i < 24; i++) {
    const x = 60 + Math.random() * (W - 120), y = 60 + Math.random() * (H - 120);
    if (inWall(x, y, R + 12)) continue;
    let minD = 1e9;
    for (const q of players.values()) {
      if (q === p || !q.alive) continue;
      minD = Math.min(minD, Math.hypot(q.x - x, q.y - y));
    }
    if (minD > bestScore) { bestScore = minD; best = { x, y }; }
  }
  if (!best) best = { x: 100, y: 100 };
  p.x = best.x; p.y = best.y;
  p.hp = 100; p.alive = true; p.rapid = 0; p.inv = INVULN; p.cd = 0.3;
  p.ai.lx = p.x; p.ai.ly = p.y;
}

function collide(p) {
  p.x = clamp(p.x, R, W - R);
  p.y = clamp(p.y, R, H - R);
  for (let pass = 0; pass < 2; pass++) {
    for (const w of WALLS) {
      const cx = clamp(p.x, w.x, w.x + w.w), cy = clamp(p.y, w.y, w.y + w.h);
      const dx = p.x - cx, dy = p.y - cy, d2 = dx * dx + dy * dy;
      if (d2 >= R * R) continue;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        p.x = cx + (dx / d) * R; p.y = cy + (dy / d) * R;
      } else {
        const l = p.x - w.x, rr = w.x + w.w - p.x, t = p.y - w.y, b = w.y + w.h - p.y;
        const m = Math.min(l, rr, t, b);
        if (m === l) p.x = w.x - R; else if (m === rr) p.x = w.x + w.w + R;
        else if (m === t) p.y = w.y - R; else p.y = w.y + w.h + R;
      }
    }
  }
  p.x = clamp(p.x, R, W - R);
  p.y = clamp(p.y, R, H - R);
}

function los(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  const n = Math.ceil(d / 20);
  for (let i = 1; i < n; i++) {
    if (inWall(a.x + (dx * i) / n, a.y + (dy * i) / n, 2)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- IA des bots
function botThink(p, dt) {
  const ai = p.ai;
  let target = null, bd = 1e9;
  for (const q of players.values()) {
    if (q === p || !q.alive) continue;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; target = q; }
  }
  ai.t -= dt;
  if (ai.t <= 0) {
    ai.t = 0.5 + Math.random() * 0.8;
    ai.strafe = Math.random() < 0.5 ? -1 : 1;
    ai.err = (Math.random() - 0.5) * 0.28;
    const moved = Math.hypot(p.x - ai.lx, p.y - ai.ly);
    ai.unstick = moved < 25 ? 0.7 : 0;
    ai.lx = p.x; ai.ly = p.y;
    if (ai.unstick) ai.ua = Math.random() * Math.PI * 2;
    ai.wx = 80 + Math.random() * (W - 160); ai.wy = 80 + Math.random() * (H - 160);
  }
  let mx = 0, my = 0, fire = false, want = p.ang;
  if (ai.unstick > 0) {
    ai.unstick -= dt;
    mx = Math.cos(ai.ua); my = Math.sin(ai.ua);
  }
  if (target) {
    const dx = target.x - p.x, dy = target.y - p.y;
    const base = Math.atan2(dy, dx);
    want = base + ai.err;
    if (ai.unstick <= 0) {
      const k = bd > 380 ? 1 : bd < 220 ? -0.8 : 0;
      const nx = dx / (bd || 1), ny = dy / (bd || 1);
      mx = nx * k - ny * ai.strafe * 0.8;
      my = ny * k + nx * ai.strafe * 0.8;
    }
    let diff = Math.atan2(Math.sin(want - p.ang), Math.cos(want - p.ang));
    fire = bd < 650 && Math.abs(diff) < 0.2 && los(p, target) && target.inv <= 0;
  } else if (ai.unstick <= 0) {
    const dx = ai.wx - p.x, dy = ai.wy - p.y, d = Math.hypot(dx, dy) || 1;
    mx = dx / d; my = dy / d; want = Math.atan2(dy, dx);
  }
  const diff = Math.atan2(Math.sin(want - p.ang), Math.cos(want - p.ang));
  const turn = clamp(diff, -7 * dt, 7 * dt);
  p.in.ang = p.ang + turn;
  p.in.mx = mx * 0.85; p.in.my = my * 0.85;
  p.in.fire = fire;
  if (p.ult >= 100 && bd < ULT_RADIUS - 40) doUlt(p, Date.now());
}

// ---------------------------------------------------------------- Boucle de jeu
function addBullet(p) {
  const spread = p.rapid > 0 ? (Math.random() - 0.5) * 0.08 : 0;
  const a = p.ang + spread;
  const c = Math.cos(a), s = Math.sin(a);
  bullets.push({
    id: nextBullet++, owner: p.id,
    x: p.x + c * (R + 4), y: p.y + s * (R + 4),
    vx: c * BULLET_SPEED, vy: s * BULLET_SPEED, life: BULLET_LIFE,
  });
  events.push({ e: 's', x: r1(p.x), y: r1(p.y), a: r2(a), id: p.id });
}

function rayRect(ox, oy, dx, dy, w) {
  let tmin = 0, tmax = Infinity;
  for (const [o, d, lo, hi] of [[ox, dx, w.x, w.x + w.w], [oy, dy, w.y, w.y + w.h]]) {
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return Infinity; continue; }
    let t1 = (lo - o) / d, t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  }
  return tmin <= tmax ? tmin : Infinity;
}

// mode 3D: tir laser instantané (hitscan)
function fireLaser(p, now) {
  const dx = Math.cos(p.ang), dy = Math.sin(p.ang);
  const ox = p.x + dx * (R + 2), oy = p.y + dy * (R + 2);
  let dist = LASER_RANGE;
  if (dx > 1e-9) dist = Math.min(dist, (W - ox) / dx); else if (dx < -1e-9) dist = Math.min(dist, -ox / dx);
  if (dy > 1e-9) dist = Math.min(dist, (H - oy) / dy); else if (dy < -1e-9) dist = Math.min(dist, -oy / dy);
  for (const w of WALLS) dist = Math.min(dist, rayRect(ox, oy, dx, dy, w));
  let victim = null;
  const rr = (R + 3) ** 2;
  for (const q of players.values()) {
    if (q === p || !q.alive) continue;
    const cx = q.x - ox, cy = q.y - oy, t = cx * dx + cy * dy;
    if (t < 0 || t > dist) continue;
    const perp2 = cx * cx + cy * cy - t * t;
    if (perp2 >= rr) continue;
    const th = Math.max(0, t - Math.sqrt(rr - perp2));
    if (th < dist) { dist = th; victim = q; }
  }
  const ex = ox + dx * dist, ey = oy + dy * dist;
  events.push({ e: 'L', x: r1(ox), y: r1(oy), x2: r1(ex), y2: r1(ey), id: p.id });
  if (victim && victim.inv <= 0) {
    victim.hp -= LASER_DMG;
    events.push({ e: 'h', x: r1(ex), y: r1(ey), v: victim.id });
    if (victim.hp <= 0) kill(victim, p, now);
  } else if (!victim) events.push({ e: 'w', x: r1(ex), y: r1(ey) });
}

// ultime (touche B): onde de choc autour du joueur
function doUlt(p, now) {
  if (!p.alive || p.ult < 100 || phase !== 0) return false;
  p.ult = 0;
  events.push({ e: 'u', x: r1(p.x), y: r1(p.y), r: ULT_RADIUS, id: p.id });
  for (const q of [...players.values()]) {
    if (q === p || !q.alive) continue;
    const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
    if (d > ULT_RADIUS + R || q.inv > 0) continue;
    const nx = d > 1 ? dx / d : 1, ny = d > 1 ? dy / d : 0;
    q.x += nx * 140; q.y += ny * 140; collide(q);
    q.hp -= ULT_DMG;
    events.push({ e: 'h', x: r1(q.x), y: r1(q.y), v: q.id });
    if (q.hp <= 0) kill(q, p, now);
  }
  return true;
}

function kill(victim, killer, now) {
  victim.alive = false;
  victim.deaths++;
  victim.respawnAt = now + RESPAWN_MS;
  victim.in.fire = false;
  if (killer && killer !== victim) { killer.kills++; killer.ult = Math.min(100, killer.ult + ULT_PER_KILL); }
  events.push({ e: 'k', k: killer ? killer.id : 0, v: victim.id, x: r1(victim.x), y: r1(victim.y) });
  if (killer && killer.kills >= KILL_LIMIT && phase === 0) endRound(killer, now);
}

function endRound(p, now) {
  phase = 1; winner = p.name; phaseEnd = now + OVER_MS;
  bullets = [];
  for (const q of players.values()) q.in.fire = false;
}

function resetRound() {
  phase = 0; winner = '';
  bullets = [];
  for (const p of PICKUPS) p.active = true;
  for (const p of players.values()) { p.kills = 0; p.deaths = 0; p.alive = false; p.ult = 0; }
  for (const p of players.values()) spawn(p);
}

function step(dt, now) {
  if (phase === 1) {
    if (now >= phaseEnd) resetRound();
    return;
  }
  for (const p of players.values()) {
    if (!p.alive) {
      if (now >= p.respawnAt) spawn(p);
      continue;
    }
    if (p.bot) botThink(p, dt);
    let { mx, my } = p.in;
    const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    p.x += mx * SPEED * dt; p.y += my * SPEED * dt;
    collide(p);
    p.ang = p.in.ang;
    p.cd -= dt;
    if (p.rapid > 0) p.rapid -= dt;
    if (p.inv > 0) p.inv -= dt;
    if (p.ult < 100) p.ult = Math.min(100, p.ult + ULT_RATE * dt);
    if (p.in.fire && p.cd <= 0) {
      if (mode === 1) {
        p.cd = p.rapid > 0 ? LASER_CD_RAPID : LASER_CD;
        fireLaser(p, now);
      } else {
        p.cd = p.rapid > 0 ? FIRE_CD_RAPID : FIRE_CD;
        addBullet(p);
      }
    }
  }

  // balles
  const alive = [];
  for (const b of bullets) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.life <= 0 || b.x < 0 || b.x > W || b.y < 0 || b.y > H) continue;
    if (inWall(b.x, b.y, 0)) { events.push({ e: 'w', x: r1(b.x), y: r1(b.y) }); continue; }
    let hit = false;
    for (const q of players.values()) {
      if (!q.alive || q.id === b.owner) continue;
      if ((q.x - b.x) ** 2 + (q.y - b.y) ** 2 < (R + 4) ** 2) {
        hit = true;
        if (q.inv <= 0) {
          q.hp -= DAMAGE;
          events.push({ e: 'h', x: r1(b.x), y: r1(b.y), v: q.id });
          if (q.hp <= 0) kill(q, players.get(b.owner), now);
        }
        break;
      }
    }
    if (!hit) alive.push(b);
  }
  bullets = alive;

  // bonus
  for (const pk of PICKUPS) {
    if (!pk.active) { if (now >= pk.back) pk.active = true; continue; }
    for (const p of players.values()) {
      if (!p.alive) continue;
      if ((p.x - pk.x) ** 2 + (p.y - pk.y) ** 2 > (R + 14) ** 2) continue;
      if (pk.type === 'hp') { if (p.hp >= 100) continue; p.hp = Math.min(100, p.hp + 40); }
      else p.rapid = RAPID_TIME;
      pk.active = false; pk.back = now + PICKUP_RESPAWN[pk.type];
      events.push({ e: 'p', x: pk.x, y: pk.y, t: pk.type, id: p.id });
      break;
    }
  }
}

function snapshot(now) {
  const pl = [];
  for (const p of players.values()) {
    const fl = (p.alive ? 1 : 0) | (p.rapid > 0 ? 2 : 0) | (p.inv > 0 ? 4 : 0);
    pl.push([p.id, r1(p.x), r1(p.y), r2(p.ang), p.hp, fl, p.kills, p.deaths,
      p.alive ? 0 : Math.max(0, p.respawnAt - now), Math.floor(p.ult)]);
  }
  const msg = {
    t: 's',
    p: pl,
    b: bullets.map(b => [r1(b.x), r1(b.y), Math.round(b.vx), Math.round(b.vy), b.owner]),
    pk: PICKUPS.map(p => (p.active ? 1 : 0)),
    ev: events,
    ph: phase,
    md: mode,
  };
  if (phase === 1) { msg.w = winner; msg.ro = Math.max(0, phaseEnd - now); }
  events = [];
  return JSON.stringify(msg);
}

function rosterMsg() {
  return JSON.stringify({
    t: 'roster',
    list: [...players.values()].map(p => ({ id: p.id, n: p.name, c: p.color, b: p.bot ? 1 : 0 })),
  });
}

function broadcast(str, force) {
  for (const p of players.values()) {
    if (!p.conn) continue;
    if (!force && p.conn.socket.writableLength > 512 * 1024) continue; // client trop lent: on saute la frame
    p.conn.send(str);
  }
}

let last = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (players.size === 0) return;
  step(dt, now);
  broadcast(snapshot(now), false);
}, 1000 / TICK);

// ---------------------------------------------------------------- Messages clients
function onMessage(conn, text) {
  let m;
  try { m = JSON.parse(text); } catch { return; }
  if (!m || typeof m !== 'object') return;
  const p = conn.player;

  if (m.t === 'join') {
    if (p) return;
    if (players.size >= MAX_PLAYERS) { conn.send(JSON.stringify({ t: 'full' })); return; }
    conn.player = newPlayer(cleanName(m.name), false, conn);
    conn.player.admin = isLocalAddr(conn.addr); // pouvoirs réservés à celui qui héberge (cet ordi)
    conn.send(JSON.stringify({
      t: 'welcome', id: conn.player.id, admin: conn.player.admin,
      world: { w: W, h: H, r: R, walls: WALLS, pickups: PICKUPS.map(({ x, y, type }) => ({ x, y, type })), killLimit: KILL_LIMIT },
    }));
    broadcast(rosterMsg(), true);
    console.log(`+ ${conn.player.name} (${conn.addr}) — ${[...players.values()].filter(q => !q.bot).length} joueur(s)`);
  } else if (!p) {
    return;
  } else if (m.t === 'in') {
    const num = v => (Number.isFinite(v) ? v : 0);
    p.in.mx = clamp(num(m.mx), -1, 1);
    p.in.my = clamp(num(m.my), -1, 1);
    p.in.ang = num(m.ang);
    p.in.fire = !!m.fire;
  } else if (m.t === 'ult') {
    doUlt(p, Date.now());
  } else if (m.t === 'mode') {
    if (!p.admin) return;
    mode = mode ? 0 : 1;
    bullets = [];
    events.push({ e: 'm', md: mode });
  } else if (m.t === 'nuke') {
    // pouvoir de l'hôte: tout joueur dans la zone meurt
    const now = Date.now();
    if (!p.admin || phase !== 0 || now < (p.nukeAt || 0) || !p.alive) return;
    if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) return;
    p.nukeAt = now + NUKE_COOLDOWN;
    const x = clamp(m.x, 0, W), y = clamp(m.y, 0, H);
    events.push({ e: 'n', x: r1(x), y: r1(y), r: NUKE_RADIUS });
    for (const q of [...players.values()]) {
      if (q === p || !q.alive) continue;
      if ((q.x - x) ** 2 + (q.y - y) ** 2 <= (NUKE_RADIUS + R) ** 2) kill(q, p, now);
    }
  } else if (m.t === 'ping') {
    conn.send(JSON.stringify({ t: 'pong', c: m.c }));
  } else if (m.t === 'bot') {
    if (m.d > 0) {
      const bots = [...players.values()].filter(q => q.bot);
      if (bots.length < MAX_BOTS && players.size < MAX_PLAYERS) {
        const used = new Set(bots.map(b => b.name));
        const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot';
        newPlayer(name, true, null);
        broadcast(rosterMsg(), true);
      }
    } else {
      const bots = [...players.values()].filter(q => q.bot);
      if (bots.length) { players.delete(bots[bots.length - 1].id); broadcast(rosterMsg(), true); }
    }
  }
}

function onClose(conn) {
  if (conn.closed) return;
  conn.closed = true;
  if (conn.player) {
    players.delete(conn.player.id);
    console.log(`- ${conn.player.name}`);
    broadcast(rosterMsg(), true);
    if (![...players.values()].some(q => q.conn)) {
      // plus aucun humain: on retire les bots
      for (const q of [...players.values()]) if (q.bot) players.delete(q.id);
    }
  }
}

// ---------------------------------------------------------------- WebSocket minimal (RFC 6455)
class Conn {
  constructor(socket, addr) {
    this.socket = socket; this.addr = addr;
    this.buf = Buffer.alloc(0); this.frags = []; this.player = null; this.closed = false;
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 15000);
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
      let payload = Buffer.from(b.subarray(off + (masked ? 4 : 0), total));
      if (masked) { const mk = b.subarray(off, off + 4); for (let i = 0; i < payload.length; i++) payload[i] ^= mk[i & 3]; }
      this.buf = b.subarray(total);
      if (op === 0x8) { this.socket.end(); return; }
      if (op === 0x9) { this.raw(0x8a, payload); continue; }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x0) {
        this.frags.push(payload);
        if (fin) {
          const text = Buffer.concat(this.frags).toString('utf8');
          this.frags = [];
          onMessage(this, text);
        }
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

// ---------------------------------------------------------------- HTTP (fichiers statiques)
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/') url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Interdit'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Introuvable'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  new Conn(socket, (req.socket.remoteAddress || '').replace('::ffff:', ''));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  ⚡ NEON ARENA — serveur lancé\n');
  console.log(`  Toi (cet ordi) :   http://localhost:${PORT}`);
  const skip = /vmware|virtualbox|vethernet|wsl|docker|loopback|bluetooth/i;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (skip.test(name)) continue;
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  Tes amis (${name}) :  http://${a.address}:${PORT}`);
    }
  }
  console.log('\n  Ctrl+C pour arrêter.\n');
});
