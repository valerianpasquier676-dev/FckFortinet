'use strict';
// Tower Defense coopératif — serveur LAN (aucune dépendance, juste Node.js)
// HTTP statique + WebSocket RFC 6455 minimal + simulation autoritative à 30 Hz (sim.js)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const sim = require('./sim.js');
const T = sim.T;

const PORT = Number(process.env.PORT) || T.PORT;
const PUBLIC = path.join(__dirname, 'public');

// ---------------------------------------------------------------- Boucle de simulation
const STEP_MS = 1000 / T.TICK;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { try { sim.saveNow(); } catch { /* ignoré */ } process.exit(0); });
let last = Date.now(), acc = 0, lobbyAcc = 0;
setInterval(() => {
  const now = Date.now();
  acc = Math.min(0.25, acc + (now - last) / 1000); last = now;
  if (sim.G.players.size === 0) { acc = 0; return; }
  while (acc >= sim.DT) {
    sim.tick(); acc -= sim.DT;
    if (sim.G.phase !== 0 || sim.G.tick % 6 === 0) broadcastSnap();
  }
}, 8);

function broadcastSnap() {
  const str = sim.snapshot();
  for (const p of sim.G.players.values()) {
    if (!p.conn) continue;
    // client lent : on saute des snapshots plutôt que d'accumuler de la latence
    if (p.conn.socket.writableLength > 768 * 1024) continue;
    p.conn.send(str);
  }
}

// ---------------------------------------------------------------- WebSocket minimal
class Conn {
  constructor(socket, addr) {
    this.socket = socket; this.addr = addr;
    this.buf = Buffer.alloc(0); this.frags = []; this.player = null; this.closed = false;
    socket.setNoDelay(true); socket.setKeepAlive(true, 15000);
    socket.on('data', d => this.feed(d));
    socket.on('close', () => this.onClose());
    socket.on('error', () => { socket.destroy(); this.onClose(); });
  }
  onClose() {
    if (this.closed) return;
    this.closed = true;
    if (this.player) sim.leave(this.player);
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
  onMessage(text) {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try {
      if (m.t === 'join') { if (!this.player) this.player = sim.join(this, m); }
      else if (this.player) sim.message(this.player, m);
    } catch (e) { console.error('Erreur message :', e); }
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
  '.png': 'image/png', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json',
};
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (url === '/') url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Interdit'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Introuvable'); }
    const vendor = url.startsWith('/vendor/') || url.startsWith('/models/');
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
  console.log('\n  🏰  TOWER DEFENSE — serveur lancé (coop LAN, 8 joueurs max)\n');
  console.log(`  Toi (cet ordi) :   http://localhost:${PORT}`);
  const skip = /vmware|virtualbox|vethernet|wsl|docker|loopback|bluetooth/i;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (skip.test(name)) continue;
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`  Tes amis (${name}) :  http://${a.address}:${PORT}`);
  }
  console.log('\n  Pare-feu Windows : autorise Node.js sur « Réseau privé » si tes amis ne peuvent pas se connecter.');
  console.log('  Ctrl+C pour arrêter.\n');
});
