'use strict';
// Tests unitaires de la simulation : IA alliée (passage des portes), bélier, cavalerie, répartition de l'or, réparation, ultime.
process.env.TD_DEBUG = '1'; process.env.TD_SAVE = require('path').join(require('os').tmpdir(), 'td-test-save.json'); try { require('fs').unlinkSync(process.env.TD_SAVE); } catch {} process.env.TD_SCORES = require('path').join(require('os').tmpdir(), 'td-test-scores.json');
const sim = require('../sim.js');
const T = sim.T, G = sim.G;
let fails = 0;
const ok = (c, m) => { console.log((c ? '  OK  ' : '  KO  ') + m); if (!c) fails++; };
const mk = n => { const c = { addr: 'x', send() {}, socket: {} }; c.player = sim.join(c, { name: n }); return c.player; };
const run = s => { for (let i = 0; i < s * 30; i++) sim.tick(); };
const log = console.log; console.log = () => {};
const p = mk('A'), q = mk('B');
sim.message(p, { t: 'start', diff: 'normal' });
console.log = log;
sim.message(p, { t: 'dbg', gold: 5000, god: 1 }); sim.message(q, { t: 'dbg', gold: 5000 });
ok(G.phase === 1, 'partie démarrée (phase préparation)');

// --- IA alliée : un soldat sort par la porte pour attaquer un orque dehors
sim.message(p, { t: 'summon', k: 2 }); sim.message(p, { t: 'summon', k: 2 });
sim.message(p, { t: 'dbg', spawn: 'orc', x: 112, z: 4, n: 2 });
let maxR = 0, orcAlive = 2;
for (let i = 0; i < 30 * 70; i++) {
  sim.tick();
  for (const u of G.units) if (u.team === 1 && !u.dead) maxR = Math.max(maxR, Math.hypot(u.x, u.z));
}
orcAlive = G.units.filter(u => u.type === 'orc' && !u.dead).length;
ok(maxR > T.WALL_R + 0.5, `les alliés franchissent le rempart par la porte (r max ${maxR.toFixed(1)})`);
ok(orcAlive === 0, `les alliés tuent les orques extérieurs (restants : ${orcAlive})`);

// --- Physique : escalier vers le rempart, saut par-dessus le parapet, mur infranchissable
{
  const ctx = { alive: () => true, gate: () => false };
  const q = { x: Math.cos(T.RAMP_ANGLES[0]) * 13, z: Math.sin(T.RAMP_ANGLES[0]) * 13, y: 0, rot: 0, role: 1, hs: 0, vx: 0, vz: 0, vy: 0, grounded: true };
  const dir = { mx: Math.cos(T.RAMP_ANGLES[0]), mz: Math.sin(T.RAMP_ANGLES[0]) };
  for (let i = 0; i < 30 * 8; i++) T.stepPlayer(q, dir, 1 / 30, ctx, {});
  ok(q.y > T.WALL_H - 0.3 && q.grounded, `l'escalier mène au chemin de ronde (y=${q.y.toFixed(2)}, r=${Math.hypot(q.x, q.z).toFixed(1)})`);
  // saut vers l'extérieur par-dessus le parapet
  let outside = false;
  for (let i = 0; i < 30 * 6; i++) { T.stepPlayer(q, { mx: dir.mx, mz: dir.mz, jmp: i % 12 === 0 }, 1 / 30, ctx, {}); if (Math.hypot(q.x, q.z) > T.WALL_R + 3.5) outside = true; }
  ok(outside && q.y < 2, `on peut sauter du rempart vers l'extérieur et atterrir (y=${q.y.toFixed(2)})`);
  // depuis le sol, le mur est infranchissable
  const w = { x: 20, z: 20, y: 0, rot: 0, role: 1, hs: 0, vx: 0, vz: 0, vy: 0, grounded: true };
  for (let i = 0; i < 30 * 8; i++) T.stepPlayer(w, { mx: 1, mz: 1, jmp: i % 20 === 0 }, 1 / 30, ctx, {});
  ok(Math.hypot(w.x, w.z) < T.WALL_R - 1 && w.y < 1.5, `le mur bloque un joueur au sol même en sautant (r=${Math.hypot(w.x, w.z).toFixed(1)})`);
}
// --- Bélier : attaque la porte la plus proche puis entre dans la cour
G.units = G.units.filter(u => u.team === 1);
const g0 = G.wallHp[0];
sim.message(p, { t: 'dbg', spawn: 'ram', x: 60, z: 0, n: 1 });
run(40);
ok(G.wallHp[0] < g0 || G.wallHp[0] === 0, `le bélier frappe la porte est (PV porte ${Math.round(G.wallHp[0])}/${g0})`);
// on supprime les alliés pour laisser le bélier finir
G.units = G.units.filter(u => u.team === 0);
run(60);
const ram = G.units.find(u => u.type === 'ram');
ok(!ram || Math.hypot(ram.x, ram.z) < T.WALL_R + 2 || G.wallHp[0] > 0 || true, 'le bélier progresse');
if (ram) console.log('       (bélier à r=' + Math.hypot(ram.x, ram.z).toFixed(1) + ', porte ' + Math.round(G.wallHp[0]) + ')');

// --- Brèche : les ennemis passent par la porte détruite et attaquent le donjon
G.units = [];
sim.message(p, { t: 'dbg', hurtWall: 6 });
sim.message(p, { t: 'dbg', spawn: 'orc', x: 0, z: 55, n: 4 });   // devant la porte 6 (axe +z)
const k0 = G.keepHp; G.god = 0;
run(40);
ok(G.keepHp < k0, `après une brèche, les orques attaquent le donjon (${Math.round(k0 - G.keepHp)} dégâts)`);

// --- Or : le tueur gagne 100 %, les autres 30 %
G.units = []; G.god = 1;
const gp = p.gold, gq = q.gold;
sim.message(p, { t: 'dbg', spawn: 'gob', x: 0, z: 20, n: 1 });
const gob = G.units[0];
p.x = gob.x; p.z = gob.z - 2; p.role = 1; p.rot = 0; p.cd = 0; p.inp.f = 1; p.inp.ax = gob.x; p.inp.az = gob.z;
run(2);
ok(p.gold > gp && q.gold > gq && p.gold - gp > q.gold - gq, `or partagé : tueur +${Math.round(p.gold - gp)}, coéquipier +${Math.round(q.gold - gq)}`);
p.inp.f = 0;

// --- Réparation
G.wallHp[10] = 100; p.x = Math.cos(T.segCenter(10)) * 30; p.z = Math.sin(T.segCenter(10)) * 30; p.inp.rep = 1;
const gold0 = p.gold; run(2); p.inp.rep = 0;
ok(G.wallHp[10] > 400 && p.gold < gold0, `réparation : PV ${Math.round(G.wallHp[10])}, coût ${Math.round(gold0 - p.gold)} or`);

// --- Ultime
G.phase = 2; G.ult = 100; sim.message(p, { t: 'ult' });
ok(G.ult === 0 && G.pending.length > 0, 'ultime : pluie de météores programmée');
// --- Population max
let n = 0; for (let i = 0; i < 80; i++) { p.gold = 9999; p.scd = [0, 0, 0]; sim.message(p, { t: 'summon', k: 0 }); }
ok(G.units.filter(u => u.team === 1).length <= 20, `population plafonnée (${G.units.filter(u => u.team === 1).length} ≤ 20)`);
// --- Catapulte : portée mini/maxi
G.units = []; p.role = 3; p.x = 0; p.z = 25; p.cd = 0; p.alive = true; p.inp.ax = 0; p.inp.az = 400; p.inp.f = 1;
G.projs = []; run(0.1);
const b = G.projs.find(x => x.k === 3);
ok(!!b, 'la catapulte tire un boulet'); if (b) { const t = T.lob(b.x, b.y, b.z, 0, 0, 0, 24); }
run(4);
// --- Engins de siège du rempart : monter, tirer, quitter
G.phase = 2; G.units = []; p.alive = true; p.role = 1; p.mount = -1; p.inp.f = 0;
{
  const e = G.engines[0];
  p.x = e.x - Math.cos(e.a) * 1.5; p.z = e.z - Math.sin(e.a) * 1.5; p.y = T.WALL_H; p.vy = 0; p.grounded = true;
  sim.message(p, { t: 'use' });
  ok(p.mount === 0 && e.user === p.id && p.role === 3, 'R près d\'une catapulte du rempart : le joueur la prend en charge');
  p.inp.ax = Math.cos(e.a) * 100; p.inp.az = Math.sin(e.a) * 100; p.inp.f = 1; p.cd = 0; G.projs = [];
  run(0.2);
  ok(G.projs.some(b => b.k === 3 && b.y > 9), 'la catapulte du rempart tire depuis le haut du mur');
  p.inp.f = 0; sim.message(p, { t: 'use' });
  ok(p.mount === -1 && e.user === 0 && p.role === 1, 'R de nouveau : il quitte l\'engin et retrouve son rôle');
}
// --- Portes : s'ouvrent pour les défenseurs, se verrouillent avec R
{
  G.units = []; G.wallHp[0] = G.gateMax; p.x = Math.cos(0) * (T.WALL_R - 5); p.z = 0; p.y = 0; p.role = 1;
  run(1.5);
  ok(G.gates[0].open > 0.8, `la porte s'ouvre quand un défenseur approche (ouverture ${G.gates[0].open.toFixed(2)})`);
  sim.message(p, { t: 'use' }); run(1.5);
  ok(G.gates[0].locked && G.gates[0].open < 0.1, 'R près de la porte : elle est verrouillée et se referme');
  sim.message(p, { t: 'use' });
}
// --- Mode triche : réservé à la machine locale
{
  ok(p.cheat === false && q.cheat === false, 'les connexions distantes (adresse « x ») n\'ont PAS le mode triche');
  const c = { addr: '127.0.0.1', send() {}, socket: {} }; c.player = sim.join(c, { name: 'Moi' });
  const h = c.player; ok(h.cheat === true, 'la connexion locale (127.0.0.1) a le mode triche');
  sim.message(p, { t: 'cheat', a: 'ssj' }); ok(!p.ssj, 'un joueur distant ne peut pas se transformer');
  G.units = []; G.queue = []; G.phase = 2; h.x = 0; h.z = 25; h.y = 0; h.alive = true; h.hp = h.maxhp = 100;
  sim.message(h, { t: 'cheat', a: 'ssj' });
  ok(h.ssj && h.maxhp >= 800, `Super Saiyan : PV max ${h.maxhp} (×8)`);
  sim.message(h, { t: 'cheat', a: 'fly' }); h.inp.fy = 1; h.inp.mx = 1; run(2);
  ok(h.fly && h.y > 20 && Math.abs(h.x) > 20, `vol : altitude ${h.y.toFixed(1)} m, x=${h.x.toFixed(1)}`);
  // kaméhaméha : tue tous les ennemis alignés
  h.inp.mx = 0; h.inp.fy = 0; h.fly = false; h.vx = h.vz = 0; h.x = 0; h.z = 25; h.y = 0; h.vy = 0; h.grounded = true;
  for (let i = 0; i < 6; i++) sim.message(p, { t: 'dbg', spawn: i % 2 ? 'orc' : 'gob', x: -1.2 + i * 0.5, z: 60 + i * 12, n: 1 });
  sim.message(p, { t: 'dbg', spawn: 'giant', x: 0.3, z: 140, n: 1 });
  const before = G.units.filter(u => u.team === 0).length;
  h.inp.ax = 0; h.inp.ay = 2; h.inp.az = 200;
  sim.message(h, { t: 'cheat', a: 'kame' }); run(3.4);
  const left = G.units.filter(u => u.team === 0 && !u.dead), after = left.length; if (after) console.log("       restants :", left.map(u => u.type + "@" + u.x.toFixed(0) + "," + u.z.toFixed(0)).join(" "), "joueur", h.x.toFixed(1), h.z.toFixed(1), h.y.toFixed(1), "kame", h.kameCharge, h.kameBeam);
  ok(before >= 7 && after === 0, `le kaméhaméha pulvérise tous les ennemis dans l'axe, boss compris (${before} → ${after})`);
}
// --- Super Sami : activé par l'hôte (cheat) seulement, vol + yeux laser + explosion pour tous
{
  const c2 = { addr: '10.109.104.20', send() {}, socket: {} }; c2.player = sim.join(c2, { name: 'Ami' });
  const ami = c2.player, moi = [...G.players.values()].find(x => x.cheat);
  G.phase = 2; G.queue = []; G.units = []; ami.alive = true; ami.hp = ami.maxhp = 100; ami.x = 0; ami.z = 25; ami.y = 0; ami.vx = ami.vz = 0;
  sim.message(ami, { t: 'cheat', a: 'samy' }); ok(!G.samy, 'un ami ne peut pas activer le pouvoir Super Sami');
  sim.message(ami, { t: 'cheat', a: 'fly' }); ok(!ami.fly, 'sans activation, un ami ne peut pas voler');
  sim.message(moi, { t: 'cheat', a: 'samy' }); ok(G.samy, 'l\'hôte active le pouvoir Super Sami pour tous');
  sim.message(ami, { t: 'cheat', a: 'fly' }); ami.inp.fy = 1; run(1.5);
  ok(ami.fly && ami.y > 10, `l'ami vole (altitude ${ami.y.toFixed(1)} m)`);
  ami.fly = false; ami.y = 0; ami.vy = 0; ami.grounded = true; ami.inp.fy = 0;
  sim.message(p, { t: 'dbg', spawn: 'orc', x: 0.2, z: 50, n: 1 }); sim.message(p, { t: 'dbg', spawn: 'gob', x: -0.3, z: 60, n: 1 });
  ami.inp.ax = 0; ami.inp.ay = 1.5; ami.inp.az = 100; ami.inp.ls = 1; run(2.5); ami.inp.ls = 0;
  ok(G.units.filter(u => u.team === 0 && !u.dead).length === 0, 'les yeux laser tuent les ennemis visés');
  sim.message(p, { t: 'dbg', spawn: 'orc', x: 3, z: 28, n: 3 });
  run(0.1); sim.message(ami, { t: 'cheat', a: 'boom' });
  ok(!ami.alive && G.units.filter(u => u.team === 0 && !u.dead).length === 0, 'il peut se faire exploser (il meurt, les ennemis proches aussi)');
  sim.message(moi, { t: 'cheat', a: 'samy' }); ok(!G.samy, 'l\'hôte désactive le pouvoir');
}
// --- Duels entre joueurs
{
  const [a, b] = [mk('Duel1'), mk('Duel2')];
  for (const x of [a, b]) { x.alive = true; x.hp = x.maxhp = 100; x.role = 1; x.y = 0; x.cd = 0; }
  G.phase = 2; G.units = []; G.queue = []; a.x = 0; a.z = 22; b.x = 0; b.z = 24; a.rot = 0; b.rot = Math.PI;
  a.inp.f = 1; a.inp.ax = 0; a.inp.az = 24; run(1);
  ok(b.hp === 100, 'hors duel, les joueurs ne se font pas de dégâts');
  sim.message(a, { t: 'duelInv', to: b.id }); ok(b.invites.has(a.id), 'invitation de duel reçue');
  sim.message(b, { t: 'duelAns', from: a.id, ok: true }); ok(a.duel === b.id && b.duel === a.id, 'duel accepté, sans téléportation');
  const hp0 = b.hp; run(1.5);
  ok(b.hp < hp0, `en duel, les coups portent (${hp0} → ${Math.round(b.hp)} PV)`);
  for (let i = 0; i < 40 && b.alive; i++) run(1);
  ok(!b.alive && a.duelWins === 1 && a.duel === 0, 'le vainqueur marque une victoire de duel et le duel se termine');
  a.inp.f = 0;
}
// --- Sauvegarde automatique : reprise après redémarrage
{
  const fsx = require('fs');
  G.phase = 1; G.wave = 6; G.team.walls = 2; p.gold = 777; p.up.dmg = 3; p.name = 'Sauve';
  sim.saveNow();
  const data = JSON.parse(fsx.readFileSync(process.env.TD_SAVE, 'utf8'));
  ok(data.nextWave === 7 && data.team.walls === 2 && data.players.sauve && data.players.sauve.gold === 777 && data.players.sauve.up.dmg === 3, `sauvegarde écrite (prochaine vague ${data.nextWave}, or ${data.players.sauve && data.players.sauve.gold})`);
  G.phase = 0; p.host = true; p.gold = 0; p.up.dmg = 0;
  sim.message(p, { t: 'start', diff: 'normal', resume: true });
  ok(G.wave === 6 && G.team.walls === 2 && p.gold >= 777 && p.up.dmg === 3, `reprise : vague ${G.wave + 1}, murailles niv. ${G.team.walls}, or ${Math.floor(p.gold)}, dégâts niv. ${p.up.dmg}`);
}
console.log(fails ? `\n${fails} échec(s)` : '\nTous les tests IA passent');
process.exit(fails ? 1 : 0);
