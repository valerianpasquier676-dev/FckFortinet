'use strict';
// Simulation hors-ligne : N bots jouent une partie complète, affiche l'évolution et la performance.
// Usage : node test/sim-test.js [bots=10] [size=medium] [diff=2] [minutes=25] [seed=1] [style=continents]
const { Game } = require('../sim.js');
const AI = require('../ai.js');
const FA = require('../public/shared.js');
const [nb = 10, size = 'medium', diff = 2, minutes = 25, seed = 1, style = 'continents', tribes = 0] = process.argv.slice(2);
const g = new Game({ seed: +seed, size, style, diff: +diff, limitMin: 0 });
g.ai = AI;
for (let i = 0; i < +nb; i++) g.addPlayer(FA.BOT_NAMES[i % FA.BOT_NAMES.length], FA.COLORS[i % 16], { lvl: +diff });
for (const P of g.plist) g.autoSpawn(P);
console.log('tribus', g.addTribes(Math.round(+tribes * g.map.landCount / 1000)), 'carte', g.w + 'x' + g.h, 'terre', g.map.landCount);
g.startPlay();
const maxTicks = +minutes * 600;
let worst = 0, total = 0, steps = 0;
const t0 = Date.now();
while (g.phase === 'play' && g.tick < maxTicks) {
  const a = process.hrtime.bigint();
  g.step();
  g.flushChanges(); g.ev.length = 0; g.priv.clear();
  const d = Number(process.hrtime.bigint() - a) / 1e6;
  total += d; steps++; if (d > worst) worst = d;
  if (g.tick % 600 === 0) {
    const ps = g.plist.slice().sort((a, b) => b.tiles - a.tiles);
    console.log(`t=${g.tick / 600}min alive=${g.plist.filter(p => p.alive).length} atk=${g.attacks.size} units=${g.units.size} missiles=${g.missiles.size} ` +
      `avgTick=${(total / steps).toFixed(2)}ms worst=${worst.toFixed(1)}ms`);
    console.log('  ' + ps.slice(0, 5).map(p => `${p.name}:${p.tiles}t pop${Math.round((p.troops + p.workers) / 1000)}k au${Math.round(p.gold)} inc${p.incEma.toFixed(0)} c${p.cnt.city}p${p.cnt.port}d${p.cnt.defense}s${p.cnt.station}m${p.cnt.silo}a${p.cnt.sam}`).join(' | '));
    worst = 0;
  }
}
console.log('Fin :', g.phase, g.over ? JSON.stringify({ w: g.over.winners.map(i => g.P[i].name), reason: g.over.reason, min: g.over.tick / 600 }) : 'pas de vainqueur');
console.log('stats', JSON.stringify(g.stats), 'réel', ((Date.now() - t0) / 1000).toFixed(1), 's pour', (g.tick / 600).toFixed(1), 'min simulées');
