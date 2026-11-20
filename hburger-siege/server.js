// H BURGER SIEGE — serveur autoritatif (Node.js sans dépendance) : HTTP statique + WebSocket maison (RFC 6455)
import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { World } from './public/shared/world.js';
import { Game } from './server/game.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = parseInt(process.env.PORT || process.argv[2] || '4040', 10);

const map = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'map.json'), 'utf8'));
const world = new World(map);
const game = new Game(world, (p, obj) => { if (p.conn && !p.conn.closed) p.conn.send(JSON.stringify(obj)); });
console.log(`Carte chargée : ${world.boxes.length} volumes, ${world.openings.length} ouvertures, ${world.decor.length} décors.`);

// ---------------------------------------------------------------- WebSocket minimal
class Conn {
  constructor(socket, addr) {
    this.socket = socket; this.addr = addr; this.buf = Buffer.alloc(0); this.frags = []; this.player = null; this.closed = false;
    socket.setNoDelay(true); socket.setKeepAlive(true, 15000);
    socket.on('data', d => this.feed(d));
    socket.on('close', () => this.close());
    socket.on('error', () => { socket.destroy(); this.close(); });
  }
  close() {
    if (this.closed) return; this.closed = true;
    if (this.player) { console.log(`- ${this.player.name} a quitté`); const p = this.player; p.conn = null; game.removePlayer(p.id); }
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
        if (fin) { const text = Buffer.concat(this.frags).toString('utf8'); this.frags = []; this.onMessage(text); }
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
  onMessage(text) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'join') {
      if (this.player) return;
      if (game.humans().length >= 6) { this.send(JSON.stringify({ t: 'full' })); return; }
      const p = game.addPlayer(this, m.name);
      this.player = p;
      game.fixLoadout(p);
      console.log(`+ ${p.name} (${this.addr})`);
      this.send(JSON.stringify({ t: 'welcome', id: p.id, dead: world.deadBoxes(), reinf: world.reinfBoxes(), op: world.openingState(), ph: game.phase, sites: world.sites.map(s => ({ id: s.id, name: s.name, sub: s.sub })) }));
      game.broadcastLobby();
      return;
    }
    if (this.player) game.handle(this.player, m);
  }
}

// ---------------------------------------------------------------- HTTP
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/') url = '/index.html';
  if (url === '/status') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ phase: game.phase, players: game.humans().length, round: game.round })); }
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
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  new Conn(socket, (req.socket.remoteAddress || '').replace('::ffff:', ''));
});

// ---------------------------------------------------------------- boucle de simulation (60 Hz, accumulateur temps réel)
let last = process.hrtime.bigint();
setInterval(() => {
  const now = process.hrtime.bigint();
  const dt = Number(now - last) / 1e9; last = now;
  try { game.update(Math.min(dt, 0.25)); } catch (e) { console.error('Erreur de simulation :', e); }
}, 8);

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  ★ H BURGER SIEGE — serveur lancé\n');
  console.log(`  Sur cet ordinateur :  http://localhost:${PORT}`);
  const skip = /vmware|virtualbox|vethernet|wsl|docker|loopback|bluetooth/i;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (skip.test(name)) continue;
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`  Tes amis (${name}) :  http://${a.address}:${PORT}`);
  }
  console.log('\n  Ctrl+C pour arrêter.\n');
});
server.on('error', (e) => { if (e.code === 'EADDRINUSE') console.error(`Le port ${PORT} est déjà utilisé. Lance avec : node server.js <autre port>`); else console.error(e); process.exit(1); });
