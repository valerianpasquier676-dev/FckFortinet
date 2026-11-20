'use strict';
// Faux joueur : se connecte au serveur et roule en boucle le long d'un itinéraire de course (utile pour tester le multijoueur seul).
//   node test/bot.js [nom] [voiture] [course] [port]
const fs = require('fs'), path = require('path');
const [name = 'Bot', car = 'rs7', raceId = 'campus-vieille-ville', port = process.env.PORT || '4040'] = process.argv.slice(2);
const races = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'data', 'races.json'), 'utf8'));
const race = races.find(r => r.id === raceId) || races[0];
const P = []; for (let i = 0; i < race.path.length; i += 2) P.push([race.path[i], race.path[i + 1]]);
const ws = new WebSocket('ws://127.0.0.1:' + port);
let s = 0, dir = 1, speed = 16;
ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name, car }));
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.t === 'welcome') console.log(`${name} connecté (id ${m.id}) sur « ${race.name} »`); };
const seg = 6;   // les points du chemin sont espacés de ~6 m
setInterval(() => {
  s += dir * speed * 0.05 / seg; if (s >= P.length - 2) { s = P.length - 2; dir = -1; } if (s <= 0) { s = 0; dir = 1; }
  const i = Math.floor(s), t = s - i, a = P[i], b = P[i + 1], x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
  let psi = Math.atan2(b[0] - a[0], b[1] - a[1]); if (dir < 0) psi += Math.PI;
  if (ws.readyState === 1) ws.send(JSON.stringify({ t: 's', x, z, psi, vx: speed, vy: 0, r: 0, sr: 0, rpm: 3000 + 500 * Math.sin(s), g: 3, fl: 1, y: 0, ds: Math.round(s) }));
}, 50);
process.on('SIGINT', () => process.exit(0));
