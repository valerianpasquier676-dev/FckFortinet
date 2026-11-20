'use strict';
// Test réseau avec de faux clients (WebSocket Node) : connexion, instantanés, chat, heure, course complète, records persistés.
// Usage : node test/net-test.js
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const PORT = 4300 + Math.floor(Math.random() * 500);
const REC = path.join(os.tmpdir(), 'annecy-drive-test-records-' + process.pid + '.json');
try { fs.unlinkSync(REC); } catch {}
const races = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'data', 'races.json'), 'utf8'));
let fails = 0;
const ok = (c, msg) => { console.log((c ? '  ✔ ' : '  ✘ ') + msg); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function startServer() {
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), RECORDS_FILE: REC }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stderr.on('data', d => process.stderr.write(d));
  return new Promise(res => p.stdout.on('data', d => { if (String(d).includes('serveur lancé')) res(p); }));
}
class Client {
  constructor(name, car) { this.name = name; this.car = car; this.msgs = []; this.ws = null; this.id = 0; }
  connect() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket('ws://127.0.0.1:' + PORT);
      this.ws.onopen = () => this.ws.send(JSON.stringify({ t: 'join', name: this.name, car: this.car }));
      this.ws.onmessage = ev => { const m = JSON.parse(ev.data); this.msgs.push(m); if (m.t === 'welcome') { this.id = m.id; this.welcome = m; res(); } };
      this.ws.onerror = e => rej(new Error('ws error'));
    });
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  state(x, z, psi = 0, vx = 10) { this.send({ t: 's', x, z, psi, vx, vy: 0, r: 0, sr: 0, rpm: 3000, g: 3, fl: 1, y: 0, ds: 0 }); }
  last(t) { for (let i = this.msgs.length - 1; i >= 0; i--) if (this.msgs[i].t === t) return this.msgs[i]; return null; }
  all(t) { return this.msgs.filter(m => m.t === t); }
  async waitFor(pred, ms = 5000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = this.msgs.find(pred); if (m) return m; await sleep(30); } return null; }
}

(async () => {
  console.log(`Serveur de test sur le port ${PORT}`);
  let srv = await startServer();
  const A = new Client('Alice', 'z370'), B = new Client('Bob', 'rs7'), C = new Client('Chloé', 'polo');
  await A.connect(); await B.connect(); await C.connect();
  console.log('Connexions');
  ok(A.id && B.id && C.id && new Set([A.id, B.id, C.id]).size === 3, 'trois joueurs connectés avec des identifiants distincts');
  ok(A.welcome.tod && A.welcome.races.length >= 5, 'bienvenue : heure du jeu + liste des courses');
  await sleep(150);
  const r = C.last('roster'); ok(r && r.list.length === 3, 'liste des joueurs (3) diffusée');
  console.log('Positions / instantanés');
  const start = races.find(x => x.id === 'campus-vieille-ville');
  A.state(start.path[0], start.path[1], 1.0, 20); B.state(start.path[0] + 10, start.path[1], 0.5, 30);
  C.state(0, 0);
  await sleep(250);
  const snapB = B.last('snap'); const seenA = snapB && snapB.p.find(a => a[0] === A.id);
  ok(!!seenA && Math.abs(seenA[1] - start.path[0]) < 0.1 && seenA[10] === 1, 'Bob reçoit la position et les feux d\'Alice');
  ok(!(snapB.p.some(a => a[0] === B.id)), 'on ne renvoie pas son propre état au joueur');
  console.log('Chat / heure');
  A.send({ t: 'chat', m: 'Salut <b>tout le monde</b>' });
  const chat = await B.waitFor(m => m.t === 'chat' && m.n === 'Alice');
  ok(chat && !chat.m.includes('<'), 'chat relayé et assaini');
  B.send({ t: 'chat', m: '/heure 22' });
  const tod = await A.waitFor(m => m.t === 'tod'); ok(tod && tod.h === 22, 'commande /heure 22 propagée à tous');
  console.log('Course « ' + start.name + ' » (' + start.cps.length + ' points)');
  A.send({ t: 'rc.open', race: start.id });
  await sleep(100); B.send({ t: 'rc.join', race: start.id });
  const lob = await B.waitFor(m => m.t === 'rc' && m.state === 'lobby'); ok(!!lob, 'lobby ouvert, Bob inscrit');
  A.send({ t: 'rc.go' });
  const cd = await A.waitFor(m => m.t === 'rc' && m.state === 'countdown' && m.slot);
  ok(cd && Math.hypot(cd.slot.x - start.path[0], cd.slot.z - start.path[1]) < 80, 'compte à rebours + place sur la grille (près du départ)');
  const run = await A.waitFor(m => m.t === 'rc' && m.state === 'running', 9000); ok(!!run, 'départ de la course (running)');
  // C n'est pas inscrit : un faux point de passage est ignoré
  C.send({ t: 'rc.cp', i: 0 });
  // Alice roule (téléportée de checkpoint en checkpoint) ; Bob triche (position loin du checkpoint)
  for (let i = 0; i < start.cps.length; i++) {
    A.state(start.cps[i][0], start.cps[i][1], 0, 15); await sleep(70);
    A.send({ t: 'rc.cp', i });
    if (i === 0) B.send({ t: 'rc.cp', i: 0 });          // Bob est resté au départ : rejeté
    await sleep(30);
  }
  await sleep(200);
  const view = A.last('rc'); const ma = view.members.find(m => m.id === A.id), mb = view.members.find(m => m.id === B.id);
  ok(ma && ma.fin != null && ma.pos === 1, `Alice termine 1re (temps serveur ${ma && ma.fin ? ma.fin.toFixed(2) : '?'} s)`);
  ok(mb && mb.cp === 0 && mb.fin == null, 'le point de passage de Bob (trop loin) est refusé');
  const rec = A.last('records'); ok(rec && rec.data[start.id] && rec.data[start.id].z370 && rec.data[start.id].z370[0].n === 'Alice', 'record enregistré pour la 370Z et diffusé');
  await sleep(500);
  ok(fs.existsSync(REC) && JSON.parse(fs.readFileSync(REC, 'utf8'))[start.id].z370[0].n === 'Alice', 'records.json écrit sur le disque');
  console.log('Redémarrage du serveur : persistance');
  for (const c of [A, B, C]) c.ws.close();
  srv.kill(); await sleep(500); srv = await startServer();
  const D = new Client('Dan', 'mini'); await D.connect();
  ok(D.welcome.records[start.id] && D.welcome.records[start.id].z370[0].n === 'Alice', 'les records survivent au redémarrage');
  D.ws.close(); srv.kill();
  try { fs.unlinkSync(REC); } catch {}
  console.log(fails ? `\n${fails} échec(s)` : '\nTous les tests réseau passent');
  await sleep(400); process.exitCode = fails ? 1 : 0;
})().catch(e => { console.error(e); process.exit(2); });
