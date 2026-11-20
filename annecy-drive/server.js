'use strict';
// Annecy Drive - serveur LAN (aucune dépendance : juste Node.js)
//  - sert le jeu (HTTP statique), relaie les positions des voitures (WebSocket maison, RFC 6455),
//  - gère le chat, l'horloge jour/nuit partagée, les courses (checkpoints validés côté serveur) et les records persistés.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT) || 4040;
const PUBLIC = path.join(__dirname, 'public');
const RECORDS_FILE = process.env.RECORDS_FILE || path.join(__dirname, 'records.json');
const MAX_PLAYERS = 24;
const CARS = ['polo', 'z370', 'mini', 'megane', 'rs7'];
const TOD_SPEED = Number(process.env.TOD_SPEED) || 48;     // 1 s réelle = 48 s de jeu (cycle de 30 min)

// ---------------------------------------------------------------- Données de course
let RACES = [];
try { RACES = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'races.json'), 'utf8')); }
catch (e) { console.error('  ! public/data/races.json introuvable : lance d\'abord  node tools/build-map.js  (courses désactivées)'); }
const raceById = Object.fromEntries(RACES.map(r => [r.id, r]));
for (const r of RACES) { r.pathXZ = []; for (let i = 0; i < r.path.length; i += 2) r.pathXZ.push([r.path[i], r.path[i + 1]]); }

// ---------------------------------------------------------------- Records (persistés)
let records = {};     // records[raceId][carId] = [{n: nom, t: secondes, d: date}]
try { records = JSON.parse(fs.readFileSync(RECORDS_FILE, 'utf8')); } catch { records = {}; }
let saveTimer = null;
function saveRecords() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = RECORDS_FILE + '.tmp';
    try { fs.writeFileSync(tmp, JSON.stringify(records, null, 1)); fs.renameSync(tmp, RECORDS_FILE); } catch (e) { console.error('Sauvegarde des records impossible :', e.message); }
  }, 300);
}
function addRecord(raceId, carId, name, t) {
  const list = ((records[raceId] = records[raceId] || {})[carId] = records[raceId][carId] || []);
  list.push({ n: name, t: Math.round(t * 100) / 100, d: new Date().toISOString().slice(0, 10) });
  list.sort((a, b) => a.t - b.t); list.length = Math.min(list.length, 5);
  saveRecords();
  return list[0].n === name && list[0].t === Math.round(t * 100) / 100;
}

// ---------------------------------------------------------------- État
const players = new Map();
let nextId = 1;
let tod = { h0: 15.0, t0: Date.now() };      // heure de jeu (0-24) à l'instant t0
const todNow = () => (tod.h0 + (Date.now() - tod.t0) / 1000 * TOD_SPEED / 3600) % 24;
const num = (v, d = 0, lim = 1e7) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : d);
const r2 = v => Math.round(v * 100) / 100;
function cleanName(s) { s = String(s || '').replace(/[\u0000-\u001f\u007f<>&"]/g, '').trim().slice(0, 16); return s || 'Pilote'; }
function cleanMsg(s) { return String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 200); }
function uniqueName(name, self) {
  let n = name, k = 2;
  while ([...players.values()].some(p => p !== self && p.name.toLowerCase() === n.toLowerCase())) n = name.slice(0, 13) + '_' + k++;
  return n;
}
function send(conn, obj) { if (conn && !conn.closed) conn.send(JSON.stringify(obj)); }
function broadcast(obj, except) { const s = JSON.stringify(obj); for (const p of players.values()) if (p.conn && p !== except && !p.conn.closed) p.conn.send(s); }
const roster = () => ({ t: 'roster', list: [...players.values()].map(p => ({ id: p.id, name: p.name, car: p.car, ds: p.ds, race: p.race ? p.race.raceId : '' })) });
const sys = m => broadcast({ t: 'chat', id: 0, n: '', m, sys: 1 });

// ---------------------------------------------------------------- Courses
const lobbies = new Map();       // raceId -> lobby
function gridSlots(race, n) {
  const P = race.pathXZ, slots = [];
  const at = s => {                            // point et cap à l'abscisse curviligne s (m)
    let acc = 0;
    for (let i = 1; i < P.length; i++) {
      const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      if (acc + d >= s || i === P.length - 1) { const t = d ? Math.min(1, (s - acc) / d) : 0; return { x: P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, z: P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t, psi: Math.atan2(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) }; }
      acc += d;
    }
    return { x: P[0][0], z: P[0][1], psi: 0 };
  };
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / 2), p = at(Math.max(2, 46 - 7 * row)), side = i % 2 ? 1 : -1;
    // décalage latéral (gauche = +x pour psi=0 ; gauche = (cos psi, -sin psi))
    slots.push({ x: r2(p.x + Math.cos(p.psi) * 1.7 * side), z: r2(p.z - Math.sin(p.psi) * 1.7 * side), psi: Math.round(p.psi * 1000) / 1000 });
  }
  return slots;
}
function lobbyView(l) {
  return { t: 'rc', id: l.race.id, state: l.state, host: l.host, n: l.members.size,
    members: [...l.members.values()].map(m => ({ id: m.p.id, name: m.p.name, car: m.p.car, cp: m.cp, fin: m.time, pos: m.pos })),
    joinEnds: l.joinEnds - Date.now(), goAt: l.goAt ? l.goAt - Date.now() : 0 };
}
function pushLobby(l) { for (const m of l.members.values()) send(m.p.conn, lobbyView(l)); }
function openLobby(p, raceId) {
  const race = raceById[raceId]; if (!race) return;
  if (p.race) return send(p.conn, { t: 'chat', id: 0, n: '', m: 'Tu es déjà inscrit à une course (Échap → quitter la course).', sys: 1 });
  let l = lobbies.get(raceId);
  if (l && l.state !== 'lobby') return send(p.conn, { t: 'chat', id: 0, n: '', m: `La course « ${race.name} » est déjà en cours.`, sys: 1 });
  if (!l) {
    l = { race, state: 'lobby', host: p.id, members: new Map(), joinEnds: Date.now() + 20000, goAt: 0, t0: 0, finished: 0, timer: null };
    lobbies.set(raceId, l);
    l.timer = setTimeout(() => startCountdown(l), 20000);
    sys(`${p.name} ouvre la course « ${race.name} » (${(race.len / 1000).toFixed(1)} km) — départ dans 20 s : touche J pour participer.`);
  }
  joinLobby(p, l);
}
function joinLobby(p, l) {
  if (l.state !== 'lobby' || p.race || l.members.size >= 12) return;
  l.members.set(p.id, { p, cp: 0, time: null, pos: 0 });
  p.race = { raceId: l.race.id };
  pushLobby(l); broadcast(roster());
}
function startCountdown(l) {
  clearTimeout(l.timer);
  if (l.state !== 'lobby') return;
  if (!l.members.size) { lobbies.delete(l.race.id); return; }
  l.state = 'countdown'; l.goAt = Date.now() + 6000;
  const slots = gridSlots(l.race, l.members.size);
  [...l.members.values()].forEach((m, i) => { m.slot = slots[i]; send(m.p.conn, { ...lobbyView(l), slot: slots[i] }); });
  l.timer = setTimeout(() => {
    l.state = 'running'; l.t0 = Date.now();
    pushLobby(l);
    l.timer = setTimeout(() => endLobby(l), (l.race.par * 2.5 + 180) * 1000);
  }, 6000);
}
function endLobby(l) {
  clearTimeout(l.timer);
  for (const m of l.members.values()) { if (m.p.race && m.p.race.raceId === l.race.id) m.p.race = null; send(m.p.conn, { t: 'rc', id: l.race.id, state: 'end' }); }
  lobbies.delete(l.race.id); broadcast(roster());
}
function leaveRace(p) {
  if (!p.race) return;
  const l = lobbies.get(p.race.raceId); p.race = null;
  if (!l) return;
  l.members.delete(p.id);
  if (l.host === p.id && l.members.size) l.host = l.members.keys().next().value;
  if (!l.members.size) { clearTimeout(l.timer); lobbies.delete(l.race.id); }
  else { pushLobby(l); if (l.state === 'running' && [...l.members.values()].every(m => m.time !== null)) setTimeout(() => endLobby(l), 12000); }
  send(p.conn, { t: 'rc', id: l.race.id, state: 'end' }); broadcast(roster());
}
function checkpoint(p, i) {
  if (!p.race) return;
  const l = lobbies.get(p.race.raceId); if (!l || l.state !== 'running') return;
  const m = l.members.get(p.id); if (!m || m.time !== null || i !== m.cp) return;
  const c = l.race.cps[i]; if (!c) return;
  if (Math.hypot(p.x - c[0], p.z - c[1]) > 140) return;                     // trop loin de la porte (triche / désynchro)
  m.cp++;
  if (m.cp >= l.race.cps.length) {
    m.time = (Date.now() - l.t0) / 1000; l.finished++; m.pos = l.finished;
    const best = addRecord(l.race.id, p.car, p.name, m.time);
    sys(`🏁 ${p.name} termine « ${l.race.name} » en ${fmt(m.time)} (${l.finished}${l.finished === 1 ? 'er' : 'e'}) avec ${carName(p.car)}${best ? ' — RECORD !' : ''}`);
    broadcast({ t: 'records', data: records });
    if ([...l.members.values()].every(x => x.time !== null)) setTimeout(() => endLobby(l), 12000);
  }
  pushLobby(l);
}
const fmt = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };
const carName = id => ({ polo: 'la Polo', z370: 'la 370Z', mini: 'la Mini', megane: 'la Mégane', rs7: "l'RS7" }[id] || id);

// ---------------------------------------------------------------- Messages
function onMessage(conn, text) {
  let m; try { m = JSON.parse(text); } catch { return; }
  if (!m || typeof m.t !== 'string') return;
  let p = conn.player;
  if (m.t === 'join') {
    if (p) return;
    if (players.size >= MAX_PLAYERS) { send(conn, { t: 'full' }); return conn.socket.end(); }
    p = { id: nextId++, conn, name: '', car: 'polo', x: 0, z: 0, psi: 0, st: null, ds: 0, race: null, lastMsg: 0, msgCount: 0, joinedAt: Date.now() };
    p.name = uniqueName(cleanName(m.name), p);
    p.car = CARS.includes(m.car) ? m.car : 'polo';
    conn.player = p; players.set(p.id, p);
    send(conn, { t: 'welcome', id: p.id, name: p.name, serverTime: Date.now(), tod: { h: todNow(), speed: TOD_SPEED }, records, races: RACES.map(r => ({ id: r.id, open: lobbies.has(r.id) })) });
    broadcast(roster()); sys(`${p.name} a rejoint la partie (${carName(p.car)}).`);
    console.log(`+ ${p.name} (${conn.addr}) — ${players.size} joueur(s)`);
    return;
  }
  if (!p) return;
  const now = Date.now();
  if (now - p.lastMsg > 1000) { p.lastMsg = now; p.msgCount = 0; }
  if (++p.msgCount > 80) return;                    // anti-flood
  switch (m.t) {
    case 's': {       // état de la voiture (≈ 20 Hz)
      p.x = num(m.x, p.x); p.z = num(m.z, p.z); p.psi = num(m.psi, p.psi, 100);
      p.st = [r2(p.x), r2(p.z), r2(p.psi * 100) / 100, r2(num(m.vx, 0, 120)), r2(num(m.vy, 0, 120)), r2(num(m.r, 0, 20)), r2(num(m.sr, 0, 1)), Math.round(num(m.rpm, 0, 12000)), Math.round(num(m.g, 0, 10)), Math.round(num(m.fl, 0, 255)), r2(num(m.y, 0, 2000))];
      if (Number.isFinite(m.ds)) p.ds = Math.max(0, Math.round(m.ds));
      break;
    }
    case 'chat': {
      const msg = cleanMsg(m.m); if (!msg) return;
      if (msg.startsWith('/heure ')) { const h = parseFloat(msg.slice(7).replace(',', '.').replace('h', '.')); if (h >= 0 && h < 24) { tod = { h0: h, t0: now }; broadcast({ t: 'tod', h: h, speed: TOD_SPEED }); sys(`${p.name} règle l'heure sur ${h.toFixed(1).replace('.', 'h')}.`); } return; }
      broadcast({ t: 'chat', id: p.id, n: p.name, m: msg }); break;
    }
    case 'car': if (CARS.includes(m.car) && !p.race) { p.car = m.car; broadcast(roster()); } break;
    case 'name': { const nn = uniqueName(cleanName(m.name), p); if (nn !== p.name) { p.name = nn; broadcast(roster()); } break; }
    case 'rc.open': openLobby(p, String(m.race)); break;
    case 'rc.join': { const l = lobbies.get(String(m.race)); if (l) joinLobby(p, l); break; }
    case 'rc.go': { if (p.race) { const l = lobbies.get(p.race.raceId); if (l && l.host === p.id && l.state === 'lobby') startCountdown(l); } break; }
    case 'rc.cp': checkpoint(p, Math.round(num(m.i, -1))); break;
    case 'rc.quit': leaveRace(p); break;
    case 'ping': send(conn, { t: 'pong', c: m.c, s: Date.now() }); break;
  }
}
function onClose(conn) {
  if (conn.closed) return; conn.closed = true;
  const p = conn.player; if (!p) return;
  leaveRace(p); players.delete(p.id);
  broadcast(roster()); sys(`${p.name} a quitté la partie.`);
  console.log(`- ${p.name} — ${players.size} joueur(s)`);
}
// diffusion des positions à ~20 Hz
setInterval(() => {
  if (players.size < 2) return;
  const all = []; for (const p of players.values()) if (p.st) all.push([p.id, ...p.st]);
  for (const p of players.values()) send(p.conn, { t: 'snap', p: all.filter(a => a[0] !== p.id), ts: Date.now() });
}, 50);

// ---------------------------------------------------------------- WebSocket minimal (RFC 6455)
class Conn {
  constructor(socket, addr) {
    this.socket = socket; this.addr = addr; this.buf = Buffer.alloc(0); this.frags = []; this.player = null; this.closed = false;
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
      if (len > 1 << 16) { this.socket.destroy(); return; }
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
    const n = payload.length; let head;
    if (n < 126) head = Buffer.from([first, n]);
    else if (n < 65536) head = Buffer.from([first, 126, n >> 8, n & 255]);
    else { head = Buffer.alloc(10); head[0] = first; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    this.socket.write(Buffer.concat([head, payload]));
  }
  send(str) { this.raw(0x81, Buffer.from(str)); }
}

// ---------------------------------------------------------------- HTTP statique
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8',
};
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (url === '/') url = '/index.html';
  if (url === '/api/records') { res.writeHead(200, { 'Content-Type': MIME['.json'] }); return res.end(JSON.stringify(records)); }
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Interdit'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Introuvable'); }
    const cacheable = url.startsWith('/vendor/') || url.startsWith('/data/');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cacheable ? 'max-age=3600' : 'no-cache' });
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
  console.error(`\n  Impossible d'ouvrir le port ${PORT} (${e.code}). Essaie un autre port :  set PORT=4141 && node server.js\n`);
  process.exit(1);
});
server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  🚗  ANNECY DRIVE — serveur lancé\n');
  console.log(`  Toi (cet ordi) :   http://localhost:${PORT}`);
  const skip = /vmware|virtualbox|vethernet|wsl|docker|loopback|bluetooth/i;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (skip.test(name)) continue;
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`  Tes amis (${name}) :  http://${a.address}:${PORT}`);
  }
  console.log(`\n  Records enregistrés dans : ${RECORDS_FILE}`);
  console.log('  Ctrl+C pour arrêter.\n');
});
