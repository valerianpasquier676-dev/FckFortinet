'use strict';
// Faux clients WebSocket : joue une partie complète via le vrai serveur et vérifie la cohérence.
// Usage : node test/fake-clients.js [humains=5] [bots=10] [secondes=120] [port=3939]
// Le serveur doit tourner avec FA_DEBUG=1 (pour l'or de test) et idéalement FA_SPEED=4.
const net = require('net');
const crypto = require('crypto');
const FA = require('../public/shared.js');
const [nh = 5, nb = 10, secs = 120, port = 3939] = process.argv.slice(2).map(Number);

class Bot {
  constructor(name, token) {
    this.name = name; this.token = token || null; this.buf = Buffer.alloc(0); this.owner = null; this.msgs = {}; this.bytes = 0;
    this.pid = 0; this.host = false; this.errs = []; this.lastK = -1; this.badOrder = 0; this.players = new Map(); this.my = null; this.phase = 'lobby'; this.closed = false;
  }
  connect() {
    return new Promise((res, rej) => {
      const s = this.sock = net.connect(port, '127.0.0.1');
      const key = crypto.randomBytes(16).toString('base64');
      s.on('connect', () => s.write(`GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
      let up = false;
      s.on('data', d => {
        this.buf = Buffer.concat([this.buf, d]);
        if (!up) { const i = this.buf.indexOf('\r\n\r\n'); if (i < 0) return; up = true; this.buf = this.buf.subarray(i + 4); res(); }
        this.parse();
      });
      s.on('error', rej); s.on('close', () => { this.closed = true; });
    });
  }
  parse() {
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      if (b.length < off + len) return;
      const op = b[0] & 15; const payload = b.subarray(off, off + len); this.buf = b.subarray(off + len);
      if (op === 1) { this.bytes += len; try { this.onMsg(JSON.parse(payload.toString('utf8'))); } catch (e) { this.errs.push('JSON ' + e.message); } }
    }
  }
  send(o) {
    if (this.closed) return;
    const p = Buffer.from(JSON.stringify(o)); const mask = crypto.randomBytes(4);
    let head; if (p.length < 126) head = Buffer.from([0x81, 0x80 | p.length]); else head = Buffer.from([0x81, 0x80 | 126, p.length >> 8, p.length & 255]);
    const m = Buffer.alloc(p.length); for (let i = 0; i < p.length; i++) m[i] = p[i] ^ mask[i & 3];
    this.sock.write(Buffer.concat([head, mask, m]));
  }
  onMsg(m) {
    this.msgs[m.t] = (this.msgs[m.t] || 0) + 1;
    switch (m.t) {
      case 'hello': this.token = m.token; this.host = m.host; this.id = m.id; break;
      case 'lobby': { const me = m.clients.find(c => c.id === this.id); if (me) this.host = me.host; this.lobby = m; break; }
      case 'start': if (this.compare && this.owner) this.prevOwner = this.owner; this.pid = m.pid; this.w = m.w; this.h = m.h; this.phase = m.phase; this.owner = new Uint16Array(m.w * m.h); this.checksum = m.checksum; this.map = FA.genMap(m.seed, m.w, m.h, m.style); if (this.map.checksum !== m.checksum) this.errs.push('checksum carte différent'); break;
      case 'snap': {
        this.snapOwner = new Uint16Array(m.rle.reduce((a, v, i) => a + (i % 2 ? v : 0), 0)); let i = 0;
        for (let k = 0; k < m.rle.length; k += 2) { this.snapOwner.fill(m.rle[k], i, i + m.rle[k + 1]); i += m.rle[k + 1]; }
        if (this.compare && this.prevOwner) { let diff = 0; for (let q = 0; q < this.prevOwner.length; q++) if (this.prevOwner[q] !== this.snapOwner[q]) diff++; this.diff = diff; this.compare = false; }
        this.owner = this.snapOwner.slice(); this.players = new Map(m.players.map(p => [p.id, p])); this.structs = m.structs; this.tick = m.tick; this.lastK = m.tick; this.phase = m.phase;
        break;
      }
      case 'u': {
        if (m.k < this.lastK) this.badOrder++; this.lastK = m.k;
        if (m.tc && this.owner) { const tc = m.tc; let i = 0; while (i < tc.length) { const o = tc[i], n = tc[i + 1]; for (let k = 0; k < n; k++) this.owner[tc[i + 2 + k]] = o; i += 2 + n; } }
        if (m.ps) for (const p of m.ps) this.players.set(p.id, p);
        if (m.ev) for (const e of m.ev) { this.evCount = (this.evCount || 0) + 1; this.evKinds = this.evKinds || {}; this.evKinds[e.e + (e.k ? ':' + e.k : '')] = (this.evKinds[e.e + (e.k ? ':' + e.k : '')] || 0) + 1; if (e.e === 'over') this.over = e.over; }
        break;
      }
      case 'me': this.my = m; break;
      case 'phase': this.phase = m.phase; break;
      case 'err': this.errs.push(m.txt); break;
    }
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rnd = (n) => (Math.random() * n) | 0;

async function main() {
  const bots = [];
  for (let i = 0; i < nh; i++) { const b = new Bot('Fake' + (i + 1)); await b.connect(); b.send({ t: 'join', name: b.name, color: i }); bots.push(b); await sleep(60); }
  await sleep(300);
  const host = bots.find(b => b.host); if (!host) throw new Error('pas d\'hôte');
  host.send({ t: 'settings', s: { size: 'medium', style: 'archipel', bots: nb, diff: 2, seed: 4242 } });
  await sleep(200); host.send({ t: 'start' });
  await sleep(800);
  for (const b of bots) b.send({ t: 'auto' });
  console.log(`Partie lancée : ${nh} faux joueurs + ${nb} bots, ${secs}s réelles`);
  const t0 = Date.now(); let reconnected = false, spectator = null, resynced = false, lastStatus = 0;
  const perfs = [];
  while (Date.now() - t0 < secs * 1000) {
    await sleep(400);
    for (const b of bots) {
      if (b.closed || b.phase !== 'play' || !b.my || !b.my.alive) continue;
      const k = rnd(14);
      const O = b.owner, w = b.w, h = b.h;
      if (k < 4) { // attaque aléatoire
        const x = rnd(w), y = rnd(h); if (b.map.ter[y * w + x]) b.send({ t: 'attack', x, y, pct: 10 + rnd(60) });
      } else if (k === 4) { b.send({ t: 'ratio', v: Math.random() }); }
      else if (k === 5 || k === 6) { // construction
        const type = FA.STRUCT_ORDER[rnd(FA.STRUCT_ORDER.length)];
        for (let q = 0; q < 40; q++) { const x = rnd(w), y = rnd(h); if (O[y * w + x] === b.pid) { b.send({ t: 'build', type, x, y }); break; } }
      } else if (k === 7) b.send({ t: 'cheat', gold: 20000 });
      else if (k === 8 || k === 9) { // arme
        const type = FA.WEAPON_ORDER[rnd(FA.WEAPON_ORDER.length)];
        b.send({ t: 'launch', type, x: rnd(w), y: rnd(h) });
      } else if (k === 10) { const ps = [...b.players.values()].filter(p => p.alive && p.id !== b.pid); if (ps.length) b.send({ t: 'ally', to: ps[rnd(ps.length)].id, act: ['request', 'accept', 'break'][rnd(3)] }); }
      else if (k === 11) { const x = rnd(w), y = rnd(h); b.send({ t: 'boat', x, y, pct: 30 }); }
      else if (k === 12) b.send({ t: 'warship' });
      else if (k === 13) { const ps = [...b.players.values()].filter(p => p.alive && p.id !== b.pid); if (ps.length) b.send({ t: ['donate', 'embargo'][rnd(2)], to: ps[rnd(ps.length)].id, kind: 'gold', pct: 10, on: true }); }
    }
    const el = (Date.now() - t0) / 1000;
    // reconnexion d'un joueur
    if (!reconnected && el > secs * 0.25) {
      reconnected = true; const v = bots[1]; const pidBefore = v.pid, tok = v.token;
      v.sock.destroy(); await sleep(500);
      const nbot = new Bot(v.name, tok); await nbot.connect(); nbot.send({ t: 'join', name: v.name, token: tok });
      await sleep(800); bots[1] = nbot;
      console.log(`Reconnexion de ${v.name} : pid ${pidBefore} -> ${nbot.pid} ${nbot.pid === pidBefore ? 'OK' : 'ÉCHEC'}, snap reçu: ${!!nbot.snapOwner}`);
      if (nbot.pid !== pidBefore || !nbot.snapOwner) process.exitCode = 1;
    }
    // spectateur tardif
    if (!spectator && el > secs * 0.4) {
      spectator = new Bot('Spectateur'); await spectator.connect(); spectator.send({ t: 'join', name: 'Spectateur' }); await sleep(800);
      console.log(`Spectateur tardif : pid=${spectator.pid} phase=${spectator.phase} snap=${!!spectator.snapOwner}`);
      if (spectator.pid !== 0 || !spectator.snapOwner) process.exitCode = 1;
    }
    // resynchronisation : l'état cumulé doit égaler le snapshot
    if (!resynced && el > secs * 0.6) {
      resynced = true; const v = bots[0]; v.compare = true; v.send({ t: 'resync' }); await sleep(900);
      console.log(`Cohérence des mises à jour incrémentielles : ${v.diff === 0 ? 'OK (0 case différente)' : 'ÉCHEC : ' + v.diff + ' cases différentes'}`);
      if (v.diff !== 0) process.exitCode = 1;
    }
    if (Date.now() - lastStatus > 15000) {
      lastStatus = Date.now();
      const st = await fetch(`http://127.0.0.1:${port}/status`).then(r => r.json());
      perfs.push(st);
      console.log(`  t=${el.toFixed(0)}s tick=${st.tick} vivants=${st.alive}/${st.players} tick(moy/récent/pire)=${st.tickAvgMs}/${st.tickRecentMs}/${st.tickWorstMs}ms mem=${st.mem}Mo`, st.over ? 'FIN: ' + st.over.reason : '');
      if (st.phase === 'over' || st.phase === 'lobby') break;
    }
  }
  const st = await fetch(`http://127.0.0.1:${port}/status`).then(r => r.json());
  console.log('Statut final :', JSON.stringify(st));
  let tot = 0;
  for (const b of bots) { tot += b.bytes; if (b.badOrder) { console.log(b.name, 'ticks désordonnés:', b.badOrder); process.exitCode = 1; } }
  const b0 = bots[0];
  console.log('Messages reçus (joueur 1) :', JSON.stringify(b0.msgs));
  console.log('Événements vus :', JSON.stringify(b0.evKinds));
  console.log(`Débit moyen par client : ${(tot / bots.length / (secs)).toFixed(0)} o/s`);
  const errs = {}; for (const b of bots) for (const e of b.errs) errs[e] = (errs[e] || 0) + 1;
  console.log('Réponses d\'erreur (normales, validations du serveur) :', JSON.stringify(errs).slice(0, 400));
  const jsonErr = bots.some(b => b.errs.some(e => /JSON|checksum/.test(e)));
  if (jsonErr) { console.log('ÉCHEC: JSON/checksum'); process.exitCode = 1; }
  if (perfs.length >= 3) {
    const a = perfs[1].tickRecentMs, z = perfs[perfs.length - 1].tickRecentMs;
    console.log(`Dérive de performance : ${a}ms -> ${z}ms (mémoire ${perfs[1].mem} -> ${perfs[perfs.length - 1].mem} Mo)`);
  }
  for (const b of bots) b.sock.destroy(); if (spectator) spectator.sock.destroy();
  setTimeout(() => process.exit(process.exitCode || 0), 300);
}
main().catch(e => { console.error('ÉCHEC', e); process.exit(1); });
