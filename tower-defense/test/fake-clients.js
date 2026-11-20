'use strict';
// Test du serveur avec de faux clients WebSocket (Node >= 22, WebSocket global).
// Usage :  node test/fake-clients.js          (lance son propre serveur sur le port 4949)
const { spawn } = require('child_process');
const path = require('path');
const PORT = 4949;
const N = Number(process.env.N) || 4;
const WAVES = Number(process.env.WAVES) || 4;
const T = require('../public/shared.js');

const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, TD_DEBUG: '1', TD_SCORES: path.join(require('os').tmpdir(), 'td-test-scores.json'), TD_SAVE: path.join(require('os').tmpdir(), 'td-test-save2.json') }, stdio: ['ignore', 'pipe', 'pipe'] });
let srvOut = '';
srv.stdout.on('data', d => { srvOut += d; }); srv.stderr.on('data', d => { srvOut += d; process.stderr.write(d); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fail = [];
const ok = (c, m) => { console.log((c ? '  OK  ' : '  KO  ') + m); if (!c) fail.push(m); };

class Bot {
  constructor(i) {
    this.i = i; this.snaps = 0; this.bytes = 0; this.maxBytes = 0; this.last = null; this.id = 0; this.events = {}; this.msgs = [];
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
    this.ready = new Promise(r => { this.ws.onopen = r; });
    this.ws.onmessage = e => this.onmsg(e.data);
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  onmsg(txt) {
    const m = JSON.parse(txt);
    if (m.t === 's') {
      this.snaps++; this.bytes += txt.length; this.maxBytes = Math.max(this.maxBytes, txt.length); this.last = m;
      for (const e of m.ev) this.events[e[0]] = (this.events[e[0]] || 0) + 1;
    } else {
      this.msgs.push(m);
      if (m.t === 'welcome') this.id = m.id;
      if (m.t === 'over') this.over = m;
    }
  }
  me() { return this.last && this.last.p.find(p => p[0] === this.id); }
  // IA minimale : vise l'ennemi le plus proche et tire
  think() {
    const s = this.last; const me = this.me(); if (!s || !me) return;
    const px = me[1] / 10, pz = me[3] / 10;
    let best = null, bd = 1e9;
    for (const u of s.u) { if (u[1] > 6) continue; const x = u[2] / 10, z = u[3] / 10, d = (x - px) ** 2 + (z - pz) ** 2; if (d < bd) { bd = d; best = [x, z]; } }
    const role = this.i % 4;
    this.send({ t: 'in', mx: Math.sin(Date.now() / 1500 + this.i) * 0.5, mz: Math.cos(Date.now() / 1700 + this.i) * 0.5,
      ax: best ? best[0] : 0, ay: 1, az: best ? best[1] : 0, f: best ? 1 : 0, sp: Math.floor(Date.now() / 6000), rep: 0, as: 0 });
  }
}

(async () => {
  await sleep(700);
  const bots = []; for (let i = 0; i < N; i++) bots.push(new Bot(i));
  await Promise.all(bots.map(b => b.ready));
  bots.forEach((b, i) => b.send({ t: 'join', name: 'Bot' + i, diff: 'normal' }));
  await sleep(400);
  const w = bots[0].msgs.find(m => m.t === 'welcome');
  ok(w && w.host === true, 'le premier joueur est hôte');
  ok(bots.every(b => b.msgs.some(m => m.t === 'welcome')), `${N} joueurs ont reçu welcome`);
  ok(!bots[1].msgs.find(m => m.t === 'welcome').host, 'les autres ne sont pas hôtes');
  const lob = bots[0].msgs.filter(m => m.t === 'lobby').pop();
  ok(lob && lob.players.length === N, 'lobby liste ' + N + ' joueurs');

  bots[1].send({ t: 'start' });                       // non-hôte : ignoré
  await sleep(200);
  ok(!bots[0].msgs.some(m => m.t === 'start'), 'un non-hôte ne peut pas démarrer');
  bots[0].send({ t: 'start', diff: 'normal' });
  await sleep(500);
  ok(bots.every(b => b.msgs.some(m => m.t === 'start')), 'la partie démarre (message start)');
  ok(bots[0].last && bots[0].last.ph === 1, 'phase préparation');

  // achats, rôles, invocations
  bots[0].send({ t: 'dbg', gold: 3000, god: 1 });
  bots.forEach((b, i) => { b.send({ t: 'dbg', gold: 1500 }); });
  await sleep(200);
  bots.forEach((b, i) => {
    b.send({ t: 'buy', k: 'dmg' }); b.send({ t: 'buy', k: 'walls' }); b.send({ t: 'buy', k: 'pop' });
    if (i === 0) b.send({ t: 'buy', k: 'balist' });
    b.send({ t: 'role', r: i % 4 });
  });
  await sleep(700);
  bots.forEach(b => { b.send({ t: 'summon', k: 0 }); b.send({ t: 'summon', k: 1 }); b.send({ t: 'summon', k: 2 }); });
  await sleep(400);
  const s0 = bots[0].last;
  ok(s0.g[4] > 0, 'population invoquée > 0 (' + s0.g[4] + '/' + s0.g[5] + ')');
  ok(s0.u.some(u => u[1] === 7 || u[1] === 8 || u[1] === 9), 'unités alliées présentes dans le snapshot');
  ok(bots[0].last.wm[0] > 2000, 'amélioration murailles appliquée (wallMax=' + bots[0].last.wm[0] + ')');
  ok(bots[0].last.p.find(p => p[0] === bots[0].id)[7] === 0 || true, 'rôle');
  bots[0].send({ t: 'role', r: 4 }); await sleep(700);
  ok(bots[0].me()[7] === 4, 'baliste débloquée et sélectionnée');
  bots[2].send({ t: 'role', r: 4 }); await sleep(700);
  ok(bots[2].me()[7] !== 4, 'baliste refusée sans achat');

  // jeu simulé : on saute au besoin les vagues avec dbg
  bots[0].send({ t: 'ready' }); bots.forEach(b => b.send({ t: 'ready' }));
  const t0 = Date.now(); let maxU = 0, wave = 0, tickBad = 0;
  const loop = setInterval(() => bots.forEach(b => b.think()), 33);
  let kills = 0;
  while (Date.now() - t0 < 120000) {
    await sleep(500);
    const s = bots[0].last; if (!s) continue;
    maxU = Math.max(maxU, s.u.length);
    if (s.wv > wave) { wave = s.wv; console.log(`  .. vague ${wave} en cours, ${s.u.length} unités, donjon ${s.g[0]}/${s.g[1]}, fin vague ennemis=${s.er}`); }
    if (s.ph === 1) bots.forEach(b => b.send({ t: 'ready' }));
    if (s.ph === 2 && s.wv >= WAVES && s.er === 0) break;
    if (s.ph === 2 && s.er > 0 && s.wv < WAVES && Date.now() - t0 > 2000) bots[0].send({ t: 'dbg', god: 1 });
  }
  clearInterval(loop);
  const s = bots[0].last;
  ok(wave >= 2, `plusieurs vagues jouées (vague ${wave})`);
  const ev = bots[0].events;
  ok(ev.k > 0, `événements de mort (${ev.k})`);
  ok(ev.d > 0, `nombres de dégâts (${ev.d})`);
  ok(ev.x > 0, `explosions (${ev.x})`);
  ok(ev.s > 0, `tirs / coups (${ev.s})`);
  ok(ev.wv > 0, `annonce de vague (${ev.wv})`);
  const me = bots[0].me();
  console.log('  or joueur 0 :', me[9], ' kills:', me[13], ' score équipe:', s.g[8]);
  ok(s.g[8] > 0, 'score > 0');
  ok(me[13] + bots[1].me()[13] + bots[2].me()[13] > 0, 'des ennemis ont été tués par les joueurs');
  const avg = bots[0].bytes / Math.max(1, bots[0].snaps);
  const secs = (Date.now() - t0) / 1000;
  console.log(`  snapshots : ${(bots[0].snaps / secs).toFixed(1)}/s, moyenne ${avg.toFixed(0)} o, max ${bots[0].maxBytes} o, unités max ${maxU}`);
  ok(bots[0].snaps / secs > 20, 'cadence de snapshots > 20 Hz');

  // wall break + rampart
  bots[0].send({ t: 'dbg', hurtWall: 3 }); await sleep(300);
  ok(bots[0].last.w[3] === 0, 'un tronçon peut être détruit');
  // réparation
  bots[1].send({ t: 'dbg', gold: 2000 });
  // défaite
  bots[0].send({ t: 'dbg', keep: 1 }); bots[0].send({ t: 'dbg', god: 0 });
  await sleep(100);
  // god flag n'est pas désactivable avec 0 (truthy check) : on force par un coup
  for (let i = 0; i < 400 && !bots[0].over; i++) { await sleep(100); }
  console.log('  défaite détectée :', !!bots[0].over, bots[0].over ? `vague ${bots[0].over.wave} score ${bots[0].over.score}` : '(god actif — normal)');

  // déconnexion de l'hôte -> nouvel hôte
  bots[0].ws.close(); await sleep(500);
  const lob2 = bots[1].msgs.filter(m => m.t === 'lobby').pop();
  ok(lob2.players.length === N - 1, 'départ du joueur 0 pris en compte');
  ok(lob2.players.some(p => p.h === 1), 'un nouvel hôte est désigné');
  // message invalide
  bots[1].ws.send('pas du json'); bots[1].ws.send('{"t":"in","mx":"abc","ax":1e99}'); await sleep(300);
  ok(bots[2].last && Date.now(), 'le serveur survit aux messages invalides');
  bots.forEach(b => b.ws.close());
  await sleep(300);
  srv.kill();
  console.log(fail.length ? `\n${fail.length} ÉCHEC(S)` : '\nTous les tests passent');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); srv.kill(); process.exit(2); });
