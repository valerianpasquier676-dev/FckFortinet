// Tests de logique en processus : manches, bombe, destruction, bots (sans réseau)
import fs from 'fs';
import { World } from '../public/shared/world.js';
import { Game } from '../server/game.js';
import { DT, PHASE, RULES } from '../public/shared/defs.js';
const map = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) fails++; };
const mk = (mode, humans) => {
  const world = new World(map); const log = [];
  const g = new Game(world, (p, o) => { if (o.t === 'ev' || o.t === 'round' || o.t === 'match') log.push(o); });
  const hs = [];
  for (let i = 0; i < humans; i++) { const p = g.addPlayer({ closed: false, send() {} }, 'H' + i); p.team = i % 2 ? 'def' : 'atk'; p.squad = p.team; g.fixLoadout(p); hs.push(p); }
  g.cfg.mode = mode; g.cfg.bots = true;
  return { world, g, hs, log };
};
const run = (g, secs, f) => { for (let i = 0; i < secs * 60; i++) { g.update(DT); if (f) f(i); } };

console.log('Test 1 : 1v1 humain(atk) vs bot, manche complète');
{
  const { g, hs } = mk('1v1', 1);
  g.startMatch(hs[0]);
  ok(g.phase === PHASE.PREP, 'phase PREP après démarrage');
  ok(g.players.size === 2, '2 joueurs (1 humain + 1 bot)');
  run(g, RULES.prepTime + 1);
  ok(g.phase === PHASE.ACTION, 'phase ACTION après préparation');
  ok(g.nav && g.nav.nodes.length > 1000, 'grille de navigation construite : ' + g.nav.nodes.length + ' nœuds');
  const bot = [...g.players.values()].find(p => p.isBot);
  ok(bot.x > -10 && bot.x < 11 && bot.z > -24 && bot.z < 1, 'bot défenseur dans le H Burger (' + bot.x.toFixed(1) + ',' + bot.z.toFixed(1) + ')');
  run(g, RULES.actionTime + 8);
  ok(g.round >= 2 || g.phase === PHASE.END, 'manche terminée → suivante (round=' + g.round + ', score ' + JSON.stringify(g.score) + ')');
}
console.log('Test 2 : plantage de la bombe puis explosion');
{
  const { g, hs } = mk('1v1', 1);
  g.startMatch(hs[0]);
  run(g, RULES.prepTime + 1);
  const a = hs[0], site = g.sitePick;
  const bot = [...g.players.values()].find(p => p.isBot);
  bot.isBot = false; bot.conn = { closed: false, send() {} }; bot.x = -3; bot.z = -22; bot.y = 0; bot.hp = 100; // défenseur figé
  a.x = site.x; a.y = site.y; a.z = site.z; a.og = true;
  g.onAct(a, { k: 'use' });
  ok(a.useKind === 'plant', 'plantation démarrée');
  run(g, RULES.plantTime + 0.5);
  ok(g.bomb.st === 'planted', 'bombe plantée');
  run(g, RULES.fuseTime + 1);
  ok(g.phase === PHASE.END && g.lastWinner === 'atk' && g.lastReason === 'bombe', 'explosion → victoire attaquants (' + g.lastReason + ')');
}
console.log('Test 3 : désamorçage');
{
  const { g, hs } = mk('1v1', 2);
  g.startMatch(hs[0]);
  run(g, RULES.prepTime + 1);
  const a = hs.find(h => h.team === 'atk'), d = hs.find(h => h.team === 'def'), site = g.sitePick;
  a.x = site.x; a.y = site.y; a.z = site.z; a.og = true; d.x = site.x + 0.5; d.y = site.y; d.z = site.z + 0.5; d.og = true;
  g.onAct(a, { k: 'use' }); run(g, RULES.plantTime + 0.3);
  ok(g.bomb.st === 'planted', 'bombe plantée');
  g.onAct(d, { k: 'use' }); ok(d.useKind === 'defuse', 'désamorçage démarré');
  run(g, RULES.defuseTime + 0.3);
  ok(g.phase === PHASE.END && g.lastWinner === 'def' && g.lastReason === 'désamorçage', 'désamorçage → victoire défenseurs');
}
console.log('Test 4 : destruction (brèche, murs renforcés, tirs)');
{
  const { g, hs, world } = mk('1v1', 2);
  g.startMatch(hs[0]); run(g, RULES.prepTime + 1);
  const a = hs.find(h => h.team === 'atk');
  const soft = world.boxes.find(b => b.kind === 'wall' && b.x0 > 0.3 && b.x1 < 0.7 && b.z0 < -15 && b.z1 > -17.5);
  const reinf = world.boxes.find(b => b.kind === 'reinf' && b.z0 < -22.8 && b.z1 > -23.2 && b.x0 < -2 && b.x1 > -4);
  ok(!!soft && !!reinf, 'murs de test trouvés');
  g.explode((soft.x0 + soft.x1) / 2, 1.2, (soft.z0 + soft.z1) / 2, 1.9, { hard: false });
  ok(!soft.alive, 'mur ordinaire détruit par explosion');
  g.explode((reinf.x0 + reinf.x1) / 2, 1.2, (reinf.z0 + reinf.z1) / 2, 1.9, { hard: false });
  ok(reinf.alive, 'mur renforcé résiste à une explosion normale');
  g.explode((reinf.x0 + reinf.x1) / 2, 1.2, (reinf.z0 + reinf.z1) / 2, 1.9, { hard: true });
  ok(!reinf.alive, 'mur renforcé détruit par la brèche dure');
  const hatch = world.boxes.find(b => b.kind === 'hatch');
  for (let i = 0; i < 30 && hatch.alive; i++) g.hurtBox(hatch, 30, false, a);
  ok(!hatch.alive, 'trappe détruite par les tirs');
  world.resetRound(); ok(soft.alive && reinf.alive && hatch.alive, 'monde restauré à la manche suivante');
}
console.log('Test 5 : tir joueur → joueur, tête létale');
{
  const { g, hs } = mk('1v1', 2);
  g.startMatch(hs[0]); run(g, RULES.prepTime + 1);
  const a = hs.find(h => h.team === 'atk'), d = hs.find(h => h.team === 'def');
  for (const q of [a, d]) { q.hp = 100; q.alive = true; q.cr = 0; q.vx = q.vz = 0; q.q.length = 0; }
  a.x = -15; a.y = 0; a.z = 10; a.yaw = 0; a.pitch = 0;
  d.x = -15; d.y = 0; d.z = 0;
  a.weps = ['ar4', 'px9']; a.slot = 0; a.ammo[0] = { mag: 30, res: 90 }; a.swapT = 0; a.fireCd = 0;
  const ey = 1.62, hy = 1.8 - 0.13; const fb = Math.atan2(hy - ey, 10);
  g.applyRec(a, { s: 1, mx: 0, mz: 0, yaw: 0, pitch: fb, fl: 4, lag: 0 });
  ok(d.hp < 100, 'cible touchée (hp=' + d.hp + ')');
  let tries = 0; while (d.alive && tries++ < 30) { a.fireCd = 0; a.prevFire = false; a.ammo[0].mag = 30; g.applyRec(a, { s: 2, mx: 0, mz: 0, yaw: 0, pitch: fb, fl: 4, lag: 0 }); }
  ok(!d.alive, 'cible éliminée en ' + tries + ' tirs');
}
console.log('Test 6 : 3v3 avec bots, plusieurs manches + déconnexion');
{
  const { g, hs } = mk('3v3', 2);
  g.startMatch(hs[0]);
  ok(g.players.size === 6, '6 joueurs');
  const t0 = Date.now();
  run(g, RULES.prepTime + RULES.actionTime + 30);
  console.log('    (simulé en', Date.now() - t0, 'ms ; round', g.round, 'phase', g.phase, 'score', JSON.stringify(g.score), ')');
  ok(g.round >= 2, 'au moins 2 manches jouées');
  g.removePlayer(hs[1].id);
  run(g, 5); ok(true, 'déconnexion en cours de manche sans erreur');
  const kills = [...g.players.values()].reduce((s, p) => s + p.kills, 0);
  ok(kills > 0, 'les bots se sont éliminés (' + kills + ' éliminations)');
}
console.log(fails ? `\n${fails} ÉCHEC(S)` : '\nTous les tests passent.');
process.exit(fails ? 1 : 0);
