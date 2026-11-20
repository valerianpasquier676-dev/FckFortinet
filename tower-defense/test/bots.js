'use strict';
// Ajoute N faux joueurs à un serveur déjà lancé (pour tester la charge avec un vrai navigateur en plus).
// Usage :  node test/bots.js [N] [port]
const N = Number(process.argv[2]) || 7, PORT = Number(process.argv[3]) || 3939;
const bots = [];
for (let i = 0; i < N; i++) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`), b = { ws, id: 0, last: null, i };
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name: 'Bot' + (i + 1) }));
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'welcome') b.id = m.id;
    if (m.t === 's') b.last = m;
  };
  bots.push(b);
}
setInterval(() => {
  for (const b of bots) {
    const s = b.last; if (!s || b.ws.readyState !== 1) continue;
    const me = s.p.find(p => p[0] === b.id); if (!me) continue;
    if (s.ph === 1 && !me[15]) b.ws.send(JSON.stringify({ t: 'ready' }));
    if (s.ph === 1 && me[9] > 150) { b.ws.send(JSON.stringify({ t: 'summon', k: b.i % 3 })); b.ws.send(JSON.stringify({ t: 'role', r: b.i % 4 })); }
    const px = me[1] / 10, pz = me[3] / 10;
    let best = null, bd = 1e9;
    for (const u of s.u) { if (u[1] > 6) continue; const x = u[2] / 10, z = u[3] / 10, d = (x - px) ** 2 + (z - pz) ** 2; if (d < bd) { bd = d; best = [x, z]; } }
    b.ws.send(JSON.stringify({ t: 'in', mx: Math.sin(Date.now() / 2000 + b.i) * 0.4, mz: Math.cos(Date.now() / 2300 + b.i) * 0.4, ax: best ? best[0] : 0, ay: 1, az: best ? best[1] : 0, f: best ? 1 : 0, sp: Math.floor(Date.now() / 7000), rep: 0, as: 0 }));
  }
}, 40);
console.log(`${N} faux joueurs connectés sur le port ${PORT}`);
