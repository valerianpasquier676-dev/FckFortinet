import fs from 'fs';
import { World } from '../public/shared/world.js';
import { Game } from '../server/game.js';
import { DT, RULES } from '../public/shared/defs.js';
const map = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
const world = new World(map);
const g = new Game(world, () => {});
const h = g.addPlayer({ closed: false, send() {} }, 'H'); h.team = 'atk'; h.squad = 'atk'; g.fixLoadout(h);
g.cfg.mode = process.argv[2] || '3v3'; g.startMatch(h);
h.isBot = true; // pilotage par bot pour l'observation
for (let i = 0; i < 60 * 400; i++) {
  g.update(DT);
  if (i % 600 === 0 || (g.phase === 'end' && i % 60 === 0 && false)) {
    console.log(`t=${(i / 60).toFixed(0)}s phase=${g.phase} rd=${g.round} site=${g.sitePick?.id} bomb=${g.bomb.st} score=${JSON.stringify(g.score)}`);
    for (const p of g.players.values()) console.log(`   ${p.name.padEnd(8)} ${p.team} ${p.opChoice} alive=${p.alive} hp=${p.hp|0} (${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}) k=${p.kills} state=${p.bot?.goalK} path=${p.bot?.path?.length} noPath=${p.bot?.noPath}`);
  }
}
