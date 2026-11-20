'use strict';
// Front Arena - serveur de jeu LAN (aucune dépendance, juste Node.js)
// HTTP statique + WebSocket maison (RFC 6455) + simulation autoritative à 10 ticks/s.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const FA = require('./public/shared.js');
const { Game } = require('./sim.js');
const AI = require('./ai.js');

const PORT = Number(process.env.PORT) || 3939;
const PUBLIC = path.join(__dirname, 'public');
const SPAWN_MS = 25000;
const MAX_HUMANS = 12;
const MAX_BOTS = 24;

// ---------------------------------------------------------------- État du serveur
let phase = 'lobby';                 // lobby | spawn | play | over
let settings = { size: 'giant', style: 'continents', bots: 10, diff: 1, limitMin: 0, seed: 0, tribes: 'many' };
let game = null;
let spawnEnd = 0, lastSpawnAt = 0, overAt = 0, emptySince = 0;
const clients = new Map();           // id -> cl
const tokens = new Map();            // token -> cl
let nextClient = 1;
const perf = { ticks: 0, total: 0, worst: 0, window: [] };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = v => (Number.isFinite(+v) ? +v : 0);

function cleanName(s) {
  s = String(s || '').replace(/[\u0000-\u001f\u007f<>&"']/g, '').trim().slice(0, 16);
  return s || 'Joueur';
}
function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const x = v => Math.round(v * 255).toString(16).padStart(2, '0');
  return '#' + x(f(0)) + x(f(8)) + x(f(4));
}
function colorFor(i) { return i < FA.COLORS.length ? FA.COLORS[i] : hslHex((i * 137.5) % 360, 62 + (i % 3) * 8, 48 + (i % 4) * 6); }

function send(cl, obj) {
  if (!cl.conn || cl.conn.closed) return;
  const s = typeof obj === 'string' ? obj : JSON.stringify(obj);
  cl.conn.send(s);
}
function broadcast(obj) {
  const s = typeof obj === 'string' ? obj : JSON.stringify(obj);
  for (const cl of clients.values()) {
    if (!cl.conn || cl.conn.closed) continue;
    if (cl.conn.socket.writableLength > 768 * 1024) { cl.behind = true; continue; }
    if (cl.behind) continue;
    cl.conn.send(s);
  }
}
function hostClient() { for (const cl of clients.values()) if (cl.host) return cl; return null; }
function ensureHost() {
  let h = hostClient();
  if (h && h.conn && !h.conn.closed) return;
  if (h) h.host = false;
  for (const cl of clients.values()) if (cl.conn && !cl.conn.closed) { cl.host = true; return; }
}
function lobbyMsg() {
  return {
    t: 'lobby', phase, settings,
    clients: [...clients.values()].filter(c => c.conn && !c.conn.closed).map(c => ({ id: c.id, name: c.name, color: c.color, host: !!c.host })),
    sizes: Object.fromEntries(Object.entries(FA.SIZES).map(([k, v]) => [k, v.name])),
    styles: Object.fromEntries(Object.entries(FA.STYLES).map(([k, v]) => [k, v.name])),
    tribes: FA.TRIBES.name,
  };
}
function sendLobby() { broadcast(lobbyMsg()); }

// ---------------------------------------------------------------- Partie
function startGame() {
  const seed = settings.seed || ((Math.random() * 2 ** 31) | 0) || 1;
  game = new Game({ seed, size: settings.size, style: settings.style, diff: settings.diff, limitMin: settings.limitMin });
  game.ai = AI;
  game.settings = { ...settings, seed };
  const humans = [...clients.values()].filter(c => c.conn && !c.conn.closed);
  let ci = 0;
  const used = new Set();
  for (const cl of humans) {
    let col = cl.color;
    if (used.has(col)) { col = 0; while (used.has(col)) col++; }
    used.add(col);
    const P = game.addPlayer(cl.name, colorFor(col), null);
    cl.pid = P.id; cl.spectator = false;
  }
  for (let i = 0; i < settings.bots; i++) {
    let col = 0; while (used.has(col)) col++; used.add(col);
    const P = game.addPlayer(FA.BOT_NAMES[i % FA.BOT_NAMES.length] + (i >= FA.BOT_NAMES.length ? ' ' + (1 + Math.floor(i / FA.BOT_NAMES.length)) : ''), colorFor(col), { lvl: settings.diff });
    game.autoSpawn(P);
  }
  const nTribes = Math.round(FA.TRIBES[settings.tribes] * game.map.landCount / 1000);
  const made = nTribes ? game.addTribes(nTribes) : 0;
  console.log(made + ' tribus');
  for (const cl of clients.values()) if (!humans.includes(cl)) { cl.pid = 0; cl.spectator = true; }
  phase = 'spawn'; spawnEnd = Date.now() + SPAWN_MS; lastSpawnAt = 0; overAt = 0; emptySince = 0;
  perf.ticks = 0; perf.total = 0; perf.worst = 0;
  console.log(`Partie : ${humans.length} humain(s), ${settings.bots} bot(s), carte ${settings.size}/${settings.style}, graine ${seed}, difficulté ${FA.DIFFS[settings.diff]}`);
  for (const cl of clients.values()) sendStart(cl);
}
function startMsg(cl) {
  const g = game;
  return {
    t: 'start', seed: g.seed, size: g.sizeKey, style: g.styleKey, w: g.w, h: g.h, checksum: g.map.checksum,
    pid: cl.pid || 0, phase, spawnLeft: Math.max(0, spawnEnd - Date.now()), limit: g.limitTicks, diff: g.diff,
  };
}
function sendStart(cl) {
  if (!game) return;
  cl.behind = false;
  send(cl, startMsg(cl));
  send(cl, { t: 'snap', ...game.fullState(), phase });
  const P = cl.pid && game.P[cl.pid];
  if (P) send(cl, { t: 'me', ...game.meState(P) });
}
function endToLobby() {
  phase = 'lobby'; game = null;
  for (const cl of clients.values()) { cl.pid = 0; cl.spectator = false; }
  for (const [tk, cl] of tokens) if (!cl.conn || cl.conn.closed) { tokens.delete(tk); clients.delete(cl.id); }
  ensureHost();
  sendLobby();
}
function beginPlay() {
  phase = 'play';
  game.startPlay();
  console.log('La partie est lancée.');
  broadcast({ t: 'phase', phase: 'play' });
}

function tickOnce() {
  const g = game;
  if (!g) return;
  const t0 = process.hrtime.bigint();
  if (phase === 'spawn') {
    const humans = [...clients.values()].filter(c => c.pid && c.conn && !c.conn.closed);
    const allSpawned = humans.length > 0 && humans.every(c => game.P[c.pid].spawned) && lastSpawnAt && Date.now() - lastSpawnAt > 4000;
    const noHuman = humans.length === 0;
    if (Date.now() >= spawnEnd || allSpawned || noHuman) beginPlay();
  } else if (phase === 'play') {
    // joueurs humains déconnectés : l'IA prend le relais
    for (const P of g.plist) if (P.human) P.auto = !P.connected;
    g.step();
  }
  // diffusion
  const tc = g.flushChanges();
  const ev = g.ev; g.ev = [];
  const msg = { t: 'u', k: g.tick };
  let any = false;
  if (tc) { msg.tc = tc; any = true; }
  if (ev.length) { msg.ev = ev; any = true; }
  if (phase === 'play' && g.tick % 2 === 0) { msg.un = g.unitSnapshot(); any = true; }
  if (g.tick % 10 === 0 || (phase === 'spawn' && tc)) { msg.ps = g.publicPlayers(); any = true; }
  if (phase === 'spawn') msg.sl = Math.max(0, spawnEnd - Date.now());
  if (any) broadcast(msg);
  if (g.priv.size) {
    for (const [pid, evs] of g.priv) for (const cl of clients.values()) if (cl.pid === pid) send(cl, { t: 'pm', ev: evs });
    g.priv.clear();
  }
  if (phase === 'play' ? g.tick % 5 === 0 : g.tick % 5 === 0 || phase === 'spawn') {
    for (const cl of clients.values()) {
      if (!cl.pid || !cl.conn || cl.conn.closed) continue;
      send(cl, { t: 'me', ...g.meState(g.P[cl.pid]) });
    }
  }
  // clients lents : resynchronisation complète
  for (const cl of clients.values()) {
    if (cl.behind && cl.conn && !cl.conn.closed && cl.conn.socket.writableLength < 64 * 1024) { sendStart(cl); }
  }
  if (phase === 'play' && g.phase === 'over') {
    phase = 'over'; overAt = Date.now();
    console.log('Fin de partie : ' + g.over.reason);
    broadcast({ t: 'phase', phase: 'over' });
  }
  if (phase === 'over' && Date.now() - overAt > 120000) endToLobby();
  // plus aucun humain connecté depuis un moment : on arrête
  const connected = [...clients.values()].some(c => c.conn && !c.conn.closed);
  if (!connected) { if (!emptySince) emptySince = Date.now(); else if (Date.now() - emptySince > 45000) { console.log('Plus de joueurs : retour au salon.'); endToLobby(); emptySince = 0; } }
  else emptySince = 0;
  const d = Number(process.hrtime.bigint() - t0) / 1e6;
  perf.ticks++; perf.total += d; if (d > perf.worst) perf.worst = d;
  perf.window.push(d); if (perf.window.length > 100) perf.window.shift();
}

const TICK_MS = FA.TICK_MS / (Number(process.env.FA_SPEED) || 1);   // FA_SPEED : accélération pour les tests
let nextTick = Date.now() + TICK_MS;
function loop() {
  let n = 0;
  const now = Date.now();
  while (nextTick <= now && n < 8) { try { tickOnce(); } catch (e) { console.error('Erreur de tick :', e && e.stack || e); } nextTick += TICK_MS; n++; }
  if (nextTick < now - 1000) nextTick = now + TICK_MS;
  setTimeout(loop, Math.max(1, nextTick - Date.now()));
}

// ---------------------------------------------------------------- Messages des clients
function onMessage(conn, text) {
  let m;
  try { m = JSON.parse(text); } catch (e) { return; }
  if (!m || typeof m.t !== 'string') return;
  const now = Date.now();
  if (!conn.rate || now - conn.rate.t > 1000) conn.rate = { t: now, n: 0 };
  if (++conn.rate.n > 60) return;
  if (m.t === 'ping') { conn.send(JSON.stringify({ t: 'pong', c: m.c })); return; }
  if (m.t === 'join') return onJoin(conn, m);
  const cl = conn.cl;
  if (!cl) return;
  const g = game;
  const P = g && cl.pid ? g.P[cl.pid] : null;
  const reply = r => { if (r && r.err) send(cl, { t: 'err', txt: r.err }); };

  switch (m.t) {
    case 'profile': {
      cl.name = cleanName(m.name); cl.color = clamp(num(m.color) | 0, 0, 15);
      if (phase === 'lobby') sendLobby();
      break;
    }
    case 'settings': {
      if (!cl.host || phase !== 'lobby') return;
      const s = m.s || {};
      if (s.size in FA.SIZES) settings.size = s.size;
      if (s.style in FA.STYLES) settings.style = s.style;
      if (s.bots != null) settings.bots = clamp(num(s.bots) | 0, 0, MAX_BOTS);
      if (s.diff != null) settings.diff = clamp(num(s.diff) | 0, 0, 3);
      if (s.tribes in FA.TRIBES && s.tribes !== 'name') settings.tribes = s.tribes;
      if (s.limitMin != null) settings.limitMin = [0, 10, 15, 20, 30, 45, 60].includes(num(s.limitMin) | 0) ? num(s.limitMin) | 0 : 0;
      if (s.seed != null) settings.seed = clamp(num(s.seed) | 0, 0, 2 ** 31 - 1);
      sendLobby();
      break;
    }
    case 'start': if (cl.host && phase === 'lobby') startGame(); break;
    case 'newgame': if (cl.host && (phase === 'over' || phase === 'play' || phase === 'spawn')) { console.log('Retour au salon (hôte).'); endToLobby(); } break;
    case 'terrain': {
      if (!g) return;
      send(cl, { t: 'terrain', data: Buffer.from(g.ter).toString('base64') });
      break;
    }
    case 'resync': if (g) sendStart(cl); break;
    case 'spawn': {
      if (!g) return;
      if (!(phase === 'spawn' || (phase === 'play' && g.tick < 1200))) return send(cl, { t: 'err', txt: 'Trop tard pour apparaître' });
      let p = P;
      if (!p) {
        if (g.plist.length >= 40) return;
        p = g.addPlayer(cl.name, colorFor(g.plist.length), null);
        cl.pid = p.id; cl.spectator = false;
        if (phase === 'play') { p.spawned = false; }
        sendStart(cl);
      }
      if (p.alive === false) return;
      const r = g.spawnPlayer(p, num(m.x) | 0, num(m.y) | 0);
      reply(r);
      if (r.ok) { lastSpawnAt = Date.now(); if (phase === 'play') { send(cl, { t: 'me', ...g.meState(p) }); } }
      break;
    }
    case 'auto': {
      if (!P || !g || P.spawned) return;
      if (phase === 'spawn' || phase === 'play') { g.autoSpawn(P); lastSpawnAt = Date.now(); }
      break;
    }
    default: {
      if (!P || !g || phase !== 'play') return;
      switch (m.t) {
        case 'ratio': reply(g.cmdRatio(P, num(m.v))); break;
        case 'attack': reply(g.cmdAttack(P, num(m.x), num(m.y), num(m.pct))); break;
        case 'boat': reply(g.cmdBoat(P, num(m.x), num(m.y), num(m.pct))); break;
        case 'cancel': reply(g.cmdCancel(P, num(m.id))); break;
        case 'build': reply(g.cmdBuild(P, String(m.type), num(m.x), num(m.y))); break;
        case 'launch': reply(g.cmdLaunch(P, String(m.type), num(m.x), num(m.y))); break;
        case 'ally': reply(g.cmdAlly(P, num(m.to), String(m.act))); break;
        case 'donate': reply(g.cmdDonate(P, num(m.to), m.kind === 'gold' ? 'gold' : 'troops', num(m.pct))); break;
        case 'embargo': reply(g.cmdEmbargo(P, num(m.to), !!m.on)); break;
        case 'warship': reply(g.cmdWarship(P, m.x == null ? null : num(m.x), m.y == null ? null : num(m.y))); break;
        case 'move': reply(g.cmdMove(P, num(m.id), num(m.x), num(m.y))); break;
        case 'cheat': if (process.env.FA_DEBUG) { P.gold += clamp(num(m.gold), 0, 1e7); if (m.troops) P.troops += clamp(num(m.troops), 0, 1e7); } break;
      }
    }
  }
}

function onJoin(conn, m) {
  let cl = m.token && tokens.get(String(m.token));
  if (cl) {
    if (cl.conn && cl.conn !== conn && !cl.conn.closed) { try { cl.conn.socket.destroy(); } catch (e) { /* rien */ } }
    cl.conn = conn; conn.cl = cl; cl.behind = false;
    if (m.name) cl.name = cleanName(m.name);
    console.log(`~ ${cl.name} (reconnexion)`);
  } else {
    if ([...clients.values()].filter(c => c.conn && !c.conn.closed).length >= 40) { conn.send(JSON.stringify({ t: 'err', txt: 'Serveur plein' })); return; }
    cl = { id: nextClient++, conn, name: cleanName(m.name), color: clamp(num(m.color) | 0, 0, 15), token: crypto.randomBytes(12).toString('hex'), host: false, pid: 0, spectator: false, behind: false };
    clients.set(cl.id, cl); tokens.set(cl.token, cl); conn.cl = cl;
    console.log(`+ ${cl.name} (${conn.addr})`);
  }
  if (cl.pid && game && game.P[cl.pid]) game.P[cl.pid].connected = true;
  ensureHost();
  send(cl, { t: 'hello', id: cl.id, token: cl.token, host: !!cl.host, port: PORT });
  if (game && phase !== 'lobby') sendStart(cl);
  sendLobby();
}

function onClose(conn) {
  if (conn.closed) return;
  conn.closed = true;
  const cl = conn.cl;
  if (!cl || cl.conn !== conn) return;
  console.log(`- ${cl.name}`);
  if (game && cl.pid && game.P[cl.pid]) game.P[cl.pid].connected = false;
  if (phase === 'lobby') { clients.delete(cl.id); tokens.delete(cl.token); }
  ensureHost();
  if (phase === 'lobby') sendLobby();
}

// ---------------------------------------------------------------- WebSocket minimal (RFC 6455)
class Conn {
  constructor(socket, addr) {
    this.socket = socket; this.addr = addr;
    this.buf = Buffer.alloc(0); this.frags = []; this.cl = null; this.closed = false;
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
      const payload = Buffer.from(b.subarray(off + (masked ? 4 : 0), total));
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
          try { onMessage(this, text); } catch (e) { console.error('Erreur message :', e && e.stack || e); }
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
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch (e) { res.writeHead(400); return res.end('Requête invalide'); }
  if (url === '/status') {
    const avg = perf.ticks ? perf.total / perf.ticks : 0;
    const w = perf.window.length ? perf.window.reduce((a, b) => a + b, 0) / perf.window.length : 0;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      phase, clients: [...clients.values()].filter(c => c.conn && !c.conn.closed).length, tick: game ? game.tick : 0,
      players: game ? game.plist.filter(p => !p.tribe).length : 0, tribes: game ? game.plist.filter(p => p.tribe && p.alive).length : 0, alive: game ? game.plist.filter(p => p.alive && !p.tribe).length : 0,
      tickAvgMs: +avg.toFixed(3), tickRecentMs: +w.toFixed(3), tickWorstMs: +perf.worst.toFixed(2),
      stats: game ? game.stats : null, over: game ? game.over && { reason: game.over.reason, winners: game.over.winners } : null,
      mem: Math.round(process.memoryUsage().rss / 1e6),
    }));
  }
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

server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error(`\n  Le port ${PORT} est déjà utilisé (une autre instance tourne ?). Essaie : set PORT=4000 && node server.js\n`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  ⚔  FRONT ARENA — serveur lancé\n');
  console.log(`  Toi (cet ordi) :   http://localhost:${PORT}`);
  const skip = /vmware|virtualbox|vethernet|wsl|docker|loopback|bluetooth/i;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (skip.test(name)) continue;
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  Tes amis (${name}) :  http://${a.address}:${PORT}`);
    }
  }
  console.log('\n  Ctrl+C pour arrêter.\n');
  loop();
});
