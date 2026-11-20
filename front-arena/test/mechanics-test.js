'use strict';
// Tests déterministes des mécaniques (sans réseau) : node test/mechanics-test.js
const { Game } = require('../sim.js');
const AI = require('../ai.js');
const FA = require('../public/shared.js');
let fails = 0;
const ok = (c, msg, extra) => { console.log((c ? 'PASS' : 'FAIL') + ' ' + msg + (extra !== undefined ? '  ' + extra : '')); if (!c) fails++; };
const run = (g, n) => { for (let i = 0; i < n; i++) { g.step(); g.flushChanges(); g.ev.length = 0; } };
const evs = (g, n) => { const out = []; for (let i = 0; i < n; i++) { g.step(); g.flushChanges(); out.push(...g.ev); g.ev.length = 0; } return out; };

function mk(seed, size, style, nPl) {
  const g = new Game({ seed, size: size || 'medium', style: style || 'continents', diff: 1 });
  g.ai = AI;
  const ps = [];
  for (let i = 0; i < nPl; i++) ps.push(g.addPlayer('J' + (i + 1), FA.COLORS[i], null));
  return { g, ps };
}
function spawnAt(g, P, x, y) { const r = g.spawnPlayer(P, x, y); if (r.err) throw new Error(r.err + ' ' + x + ',' + y); }
function findLand(g, minD, avoid) {
  for (let k = 0; k < 20000; k++) {
    const x = 5 + (g.rnd() * (g.w - 10) | 0), y = 5 + (g.rnd() * (g.h - 10) | 0), i = y * g.w + x;
    if (g.ter[i] !== 1 || g.map.landSizes[g.map.landComp[i]] < 1500) continue;
    if (avoid && avoid.some(a => Math.hypot(a[0] - x, a[1] - y) < minD)) continue;
    return [x, y];
  }
  throw new Error('pas de terre');
}
function findNear(g, p, dmin, dmax) {
  for (let k = 0; k < 50000; k++) {
    const x = p[0] + ((g.rnd() * 2 - 1) * dmax | 0), y = p[1] + ((g.rnd() * 2 - 1) * dmax | 0);
    if (x < 3 || y < 3 || x >= g.w - 3 || y >= g.h - 3) continue;
    const d = Math.hypot(x - p[0], y - p[1]); if (d < dmin || d > dmax) continue;
    const i = y * g.w + x; if (g.ter[i] === 1 && g.map.landComp[i] === g.map.landComp[p[1] * g.w + p[0]]) return [x, y];
  }
  throw new Error('pas de voisin');
}
function ownedCount(g, id) { let n = 0; for (let i = 0; i < g.owner.length; i++) if (g.owner[i] === id) n++; return n; }

// ------------------------------------------------------------ 1. carte, spawn, économie
{
  const { g, ps } = mk(11, 'medium', 'continents', 2);
  const [A, B] = ps;
  const pa = findLand(g, 0), pb = findLand(g, 30, [pa]);
  spawnAt(g, A, ...pa); spawnAt(g, B, ...pb);
  g.startPlay();
  ok(A.tiles > 30 && A.tiles === ownedCount(g, A.id), 'apparition : territoire de départ', A.tiles);
  const pop0 = A.troops + A.workers;
  run(g, 300);
  ok(A.troops + A.workers > pop0 * 1.2, 'la population croît', Math.round(A.troops + A.workers));
  ok(A.gold > 900 && A.inc > 0, 'revenu d\'or', A.gold.toFixed(0) + ' (+' + A.inc.toFixed(1) + '/s)');
  // curseur soldats/ouvriers
  A.ratio = 0.9; B.ratio = 0.1; run(g, 400);
  ok(A.troops / (A.troops + A.workers) > 0.7 && B.troops / (B.troops + B.workers) < 0.3, 'curseur attaquants/ouvriers',
    (A.troops / (A.troops + A.workers)).toFixed(2) + ' / ' + (B.troops / (B.troops + B.workers)).toFixed(2));
  ok(A.inc < B.inc, 'moins de soldats = plus d\'or', A.inc.toFixed(1) + ' < ' + B.inc.toFixed(1));
  // expansion
  const t0 = A.tiles;
  const tt = (() => { for (const i of A.border) for (const j of [i - 1, i + 1, i - g.w, i + g.w]) if (g.ter[j] && !g.owner[j]) return j; })();
  const r = g.cmdAttack(A, tt % g.w, (tt / g.w) | 0, 50);
  ok(r.ok, 'attaque sur terrain neutre acceptée');
  run(g, 200);
  ok(A.tiles > t0 + 30, 'expansion tuile par tuile', t0 + ' -> ' + A.tiles);
  ok(A.tiles === ownedCount(g, A.id), 'compteur de tuiles cohérent');
  // ville : population max
  A.gold = 1e6; const mx0 = (run(g, 10), A.maxPop);
  let c = 0; for (let k = 0; k < 400 && c < 1; k++) { const i = g.randomOwnedTile(A, true); if (i >= 0 && g.cmdBuild(A, 'city', i % g.w, (i / g.w) | 0).ok) c++; }
  run(g, 700); run(g, 10);
  ok(A.maxPop >= mx0 + FA.CITY_POP * 0.9, 'la ville augmente la population max', Math.round(mx0) + ' -> ' + Math.round(A.maxPop));
  ok(A.cnt.city === 1 && FA.structCost('city', 1) > FA.structCost('city', 0), 'coût croissant avec le nombre possédé', FA.structCost('city', 0) + ' -> ' + FA.structCost('city', 1));
}

// ------------------------------------------------------------ 2. combat, poste de défense, alliances, dons
{
  const { g, ps } = mk(5, 'small', 'pangee', 3);
  const [A, B, C] = ps;
  const pa = findLand(g, 0); const pb = findNear(g, pa, 13, 18);
  spawnAt(g, A, ...pa); spawnAt(g, B, ...pb);
  spawnAt(g, C, ...findLand(g, 14, [pa, pb]));
  g.startPlay();
  // agrandit A et B jusqu'à contact
  A.troops = B.troops = 300000; A.workers = B.workers = 1000; A.gold = B.gold = 1e6;
  for (const P of [A, B]) { for (let k = 0; k < 8; k++) { const t = (() => { for (const i of P.border) for (const j of [i - 1, i + 1, i - g.w, i + g.w]) if (g.ter[j] && !g.owner[j]) return j; })(); if (t == null) break; g.cmdAttack(P, t % g.w, (t / g.w) | 0, 100); run(g, 40); } }
  run(g, 600);
  const contacts = new Set(); for (const i of A.border) for (const j of [i - 1, i + 1, i - g.w, i + g.w]) if (g.owner[j] === B.id) contacts.add(j);
  ok(contacts.size > 0, 'A et B se touchent', contacts.size + ' cases de contact');
  if (contacts.size) {
    const j = [...contacts][0];
    const a0 = A.tiles, b0 = B.tiles, bt0 = B.troops;
    A.troops = 200000; B.troops = 40000;
    const r = g.cmdAttack(A, j % g.w, (j / g.w) | 0, 80);
    run(g, 3); const bTr = B.troops; run(g, 97);
    ok(A.tiles > a0 && B.tiles < b0, 'conquête de territoire adverse', `A ${a0}->${A.tiles}  B ${b0}->${B.tiles}`);
    ok(bTr < 40000, 'le défenseur perd des soldats', Math.round(bTr));
  }
  // poste de défense
  const mkAttackRate = withPost => {
    const q = mk(5, 'small', 'pangee', 2); const [X, Y] = q.ps; const h = q.g; h.rand = FA.rng(99);
    spawnAt(h, X, ...pa); spawnAt(h, Y, ...pb); h.startPlay();
    X.troops = Y.troops = 80000; X.workers = Y.workers = 1000; X.gold = Y.gold = 1e6;
    for (const P of [X, Y]) for (let k = 0; k < 6; k++) { const t = (() => { for (const i of P.border) for (const jj of [i - 1, i + 1, i - h.w, i + h.w]) if (h.ter[jj] && !h.owner[jj]) return jj; })(); if (t == null) break; h.cmdAttack(P, t % h.w, (t / h.w) | 0, 100); run(h, 40); }
    run(h, 500);
    let jj = null; for (const i of X.border) for (const k of [i - 1, i + 1, i - h.w, i + h.w]) if (h.owner[k] === Y.id) jj = k;
    if (jj == null) return null;
    if (withPost) { const jx = jj % h.w, jy = (jj / h.w) | 0; for (let r = 2; r <= 9 && Y.cnt.defense < 3; r++) for (let dx = -r; dx <= r && Y.cnt.defense < 3; dx++) for (let dy = -r; dy <= r && Y.cnt.defense < 3; dy++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; const px = jx + dx, py = jy + dy; if (h.inb(px, py)) h.cmdBuild(Y, 'defense', px, py); } run(h, 100); h.rebuildDefense(); }
    X.troops = 300000; Y.troops = 50000; Y.workers = 1000; h.cmdAttack(X, jj % h.w, (jj / h.w) | 0, 50);
    const at = [...h.attacks.values()].find(a => a.a === X.id && a.t === Y.id); const pool = at.troops; run(h, 80);
    return { taken: at.taken, spent: pool - at.troops, posts: Y.cnt.defense };
  };
  const free = mkAttackRate(false), post = mkAttackRate(true);
  if (free && post) ok(post.taken < free.taken && post.spent / Math.max(1, post.taken) > free.spent / Math.max(1, free.taken), 'poste de défense : conquête ralentie et plus coûteuse', `sans: ${free.taken} cases (${(free.spent / Math.max(1, free.taken)).toFixed(0)}/case), avec ${post.posts} poste(s): ${post.taken} cases (${(post.spent / Math.max(1, post.taken)).toFixed(0)}/case)`);
  // alliance & don
  B.alive && (A.gold = 1000, B.gold = 0);
  const r1 = g.cmdAlly(A, B.id, 'request'); const r2 = g.cmdAlly(B, A.id, 'accept');
  ok(A.allies.has(B.id) && B.allies.has(A.id), 'alliance proposée puis acceptée');
  const j2 = [...A.border].find(i => [i - 1, i + 1, i - g.w, i + g.w].some(k => g.owner[k] === B.id));
  if (j2) { const tt = [j2 - 1, j2 + 1, j2 - g.w, j2 + g.w].find(k => g.owner[k] === B.id); ok(!!g.cmdAttack(A, tt % g.w, (tt / g.w) | 0, 50).err, 'impossible d\'attaquer un allié'); }
  g.cmdDonate(A, B.id, 'gold', 50); ok(B.gold >= 450 && A.gold <= 550, 'don d\'or à un allié', A.gold + ' / ' + B.gold);
  const tp = A.troops; g.cmdDonate(A, B.id, 'troops', 50); ok(A.troops < tp * 0.6, 'don de soldats');
  g.cmdAlly(A, B.id, 'break'); ok(!A.allies.has(B.id) && A.traitor > g.tick, 'rupture d\'alliance (traître)');
}

// ------------------------------------------------------------ 3. armes, SAM, MIRV
{
  const { g, ps } = mk(21, 'medium', 'continents', 2);
  const [A, B] = ps;
  const pa = findLand(g, 0), pb = findLand(g, 40, [pa]);
  spawnAt(g, A, ...pa); spawnAt(g, B, ...pb);
  g.startPlay();
  A.gold = B.gold = 1e7; A.troops = B.troops = 50000; A.workers = B.workers = 50000;
  // B grandit
  for (let k = 0; k < 6; k++) { const t = (() => { for (const i of B.border) for (const j of [i - 1, i + 1, i - g.w, i + g.w]) if (g.ter[j] && !g.owner[j]) return j; })(); if (t == null) break; B.troops = 60000; g.cmdAttack(B, t % g.w, (t / g.w) | 0, 100); run(g, 40); }
  for (const a of [...g.attacks.values()]) g.endAttack(a);
  run(g, 100);
  const place = (P, type, x, y) => { const r = g.cmdBuild(P, type, x, y); if (!r.ok) throw new Error(type + ' ' + r.err); return r.id; };
  // silo pour A
  let si = null; for (let k = 0; k < 500 && !si; k++) { const i = g.randomOwnedTile(A, true); if (i >= 0) { const r = g.cmdBuild(A, 'silo', i % g.w, (i / g.w) | 0); if (r.ok) si = g.structs.get(r.id); } }
  ok(!!si, 'silo construit');
  const ra = g.cmdLaunch(A, 'atom', B.label.x, B.label.y);
  ok(!!ra.err, 'impossible de lancer sans silo prêt', ra.err);
  run(g, 200);
  // cible B : place une ville + une usine sur son territoire
  const tx = B.label.x, ty = B.label.y;
  const cityId = place(B, 'city', tx, ty);
  run(g, 100);
  B.troops = 100000; B.workers = 100000;
  const popB = B.troops + B.workers, tilesB = B.tiles;
  const cost0 = g.weaponCostFor(A, 'atom');
  const g0 = A.gold;
  const ra2 = g.cmdLaunch(A, 'atom', tx + 0.5, ty + 0.5);
  ok(ra2.ok, 'bombe atomique lancée', ra2.err); ok(A.gold === g0 - cost0, 'coût déduit', cost0);
  const ml = [...g.missiles.values()][0];
  ok(ml && ml.dur > 40, 'missile en vol avec temps de trajet', ml && ml.dur + ' ticks');
  let popBefore = 0, popAfter = 0, exploded = false;
  for (let i = 0; i < ml.dur + 5 && !exploded; i++) { popBefore = B.troops + B.workers; g.step(); g.flushChanges(); if (g.ev.some(e => e.e === 'x' && e.k === 'atom')) { exploded = true; popAfter = B.troops + B.workers; } g.ev.length = 0; }
  ok(exploded, 'explosion atomique');
  ok(popAfter < popBefore * 0.99, 'population tuée', Math.round(popBefore) + ' -> ' + Math.round(popAfter));
  ok(!g.structs.has(cityId), 'ville détruite par la bombe');
  ok(B.tiles < tilesB, 'cratère : territoire perdu', tilesB + ' -> ' + B.tiles);
  ok(g.zones.some(z => z.kind === 'fall'), 'zone de retombées radioactives');
  // retombées ralentissent la croissance
  // hydrogène plus grand
  A.gold = 1e7; run(g, 160);
  const t1 = B.tiles; const rb = g.cmdLaunch(A, 'hydrogen', tx + 0.5, ty + 0.5); ok(rb.ok, 'bombe à hydrogène lancée', rb.err);
  const ev2 = evs(g, [...g.missiles.values()][0].dur + 5);
  const xh = ev2.find(e => e.e === 'x' && e.k === 'hydrogen');
  ok(xh && xh.r > FA.WEAPONS.atom.r * 2, 'rayon hydrogène > 2× atomique', xh && xh.r);
  // SAM : défense anti-missile
  let samId = null; for (let k = 0; k < 800 && !samId; k++) { const i = g.randomOwnedTile(B, false); if (i >= 0 && B.tiles > 50) { const r = g.cmdBuild(B, 'sam', i % g.w, (i / g.w) | 0); if (r.ok) samId = r.id; } }
  ok(!!samId, 'SAM construit');
  run(g, 120);
  const sam = g.structs.get(samId);
  let tried = 0, hits = 0, stopped = 0;
  if (sam) {
    for (let k = 0; k < 24; k++) {
      A.gold = 1e7; A.cnt.silo; for (const s of g.structs.values()) if (s.type === 'silo' && s.o === A.id) s.cd = 0;
      const r = g.cmdLaunch(A, 'atom', sam.x + 0.5, sam.y + 0.5); if (!r.ok) continue; tried++;
      const e = evs(g, 260); if (e.some(q => q.e === 'int')) stopped++;
      if (!g.structs.has(samId)) { const i = g.randomOwnedTile(B, false); const rr = g.cmdBuild(B, 'sam', i % g.w, (i / g.w) | 0); if (rr.ok) { samId = rr.id; run(g, 120); } else break; }
      const s2 = g.structs.get(samId); if (!s2) break; sam.x = s2.x; sam.y = s2.y;
    }
  }
  ok(g.stats.intercepts > 0, 'le SAM intercepte des missiles', `${g.stats.intercepts} interceptés sur ${tried} tirs`);
  ok(g.stats.intercepts < tried, 'mais pas tous (taux < 100 %)');
  // MIRV
  for (const s of g.structs.values()) if (s.type === 'silo' && s.o === A.id) s.cd = 0;
  A.gold = 1e7;
  if (g.phase !== 'play') console.log('DBG phase', g.phase, g.over && g.over.reason, A.alive, B.alive, A.tiles, B.tiles);
  const rm = g.cmdLaunch(A, 'mirv', B.label.x + 0.5, B.label.y + 0.5); ok(rm.ok, 'MIRV lancé', rm.err);
  const warheads = []; let sep = false, xs = 0;
  for (let i = 0; i < 400; i++) { g.step(); g.flushChanges(); for (const e of g.ev) { if (e.e === 'sep') sep = true; if (e.e === 'ml' && e.k === 'warhead') warheads.push(e); if (e.e === 'x' && e.k === 'warhead') xs++; } g.ev.length = 0; }
  ok(sep && warheads.length === FA.WEAPONS.mirv.warheads, 'MIRV : séparation en ogives', warheads.length + ' ogives');
  ok(xs > 0, 'ogives explosent', xs + ' explosions');
  // armes nouvelles
  const startPop = () => B.troops + B.workers;
  for (const s of g.structs.values()) if (s.type === 'silo' && s.o === A.id) s.cd = 0;
  // EMP : désactive
  let sam2 = null; for (let k = 0; k < 800 && !sam2; k++) { const i = g.randomOwnedTile(B, false); if (i >= 0) { const r = g.cmdBuild(B, 'sam', i % g.w, (i / g.w) | 0); if (r.ok) sam2 = g.structs.get(r.id); } }
  if (sam2) {
    run(g, 130); A.gold = 1e7; for (const s of g.structs.values()) if (s.type === 'silo' && s.o === A.id) s.cd = 0;
    // retire les autres SAM de B pour un test propre
    for (const s of [...g.structs.values()]) if (s.type === 'sam' && s.o === B.id && s !== sam2) g.destroyStruct(s);
    sam2.cd = g.tick + 100000; const re = g.cmdLaunch(A, 'emp', sam2.x + 0.5, sam2.y + 0.5); ok(re.ok, 'EMP lancée', re.err);
    evs(g, [...g.missiles.values()][0].dur + 3);
    ok(sam2.dis > g.tick, 'EMP : structures désactivées', Math.round((sam2.dis - g.tick) / 10) + ' s');
  }
  // neutrons : tue sans détruire
  for (const s of g.structs.values()) if (s.type === 'silo' && s.o === A.id) s.cd = 0;
  A.gold = 1e7; const cid = [...g.structs.values()].find(s => s.o === B.id && s.type !== 'sam');
  B.troops = 100000; B.workers = 100000;
  const nti = g.randomOwnedTile(B, true); const ntx = (nti % g.w) - 4, nty = ((nti / g.w) | 0) - 4; const cn = place(B, 'city', ntx + 4, nty + 4); run(g, 70);
  for (const s of g.structs.values()) if (s.type === 'sam') g.destroyStruct(s);
  const pb0 = startPop(), tb0 = B.tiles;
  g.cmdLaunch(A, 'neutron', ntx + 4.5, nty + 4.5); evs(g, 200);
  ok(startPop() < pb0 * 0.8 && g.structs.has(cn) && B.tiles === tb0, 'neutrons : tue la population, épargne bâtiments et terres', Math.round(pb0) + ' -> ' + Math.round(startPop()));
  // napalm : détruit ville
  for (const s of g.structs.values()) if (s.type === 'silo' && s.o === A.id) s.cd = 0;
  A.gold = 1e7; g.cmdLaunch(A, 'napalm', ntx + 4.5, nty + 4.5); evs(g, 200);
  ok(!g.structs.has(cn), 'napalm : détruit la ville', '');
  ok(g.zones.some(z => z.kind === 'fire'), 'napalm : zone d\'incendie');
  // artillerie (sans silo, à portée d'une structure)
  A.gold = 1e7; const near = [...g.structs.values()].find(s => s.o === A.id);
  const tg = B.label; const dist = Math.hypot(near.x - tg.x, near.y - tg.y);
  const rar = g.cmdLaunch(A, 'artillery', tg.x, tg.y);
  ok(dist > 45 ? !!rar.err : rar.ok, 'artillerie : portée limitée', dist.toFixed(0) + ' cases -> ' + (rar.err || 'ok'));
  // dôme
  A.gold = 1e7; const ownTile = A.label;
  const rd = g.cmdLaunch(A, 'dome', ownTile.x + 0.5, ownTile.y + 0.5); ok(rd.ok, 'dôme déployé', rd.err);
  for (const s of g.structs.values()) if (s.type === 'silo' && s.o === B.id) s.cd = 0;
  const pA = A.troops + A.workers;
  B.gold = 1e7; let bs = null; for (let k = 0; k < 800 && !bs; k++) { const i = g.randomOwnedTile(B, true); if (i >= 0) { const r = g.cmdBuild(B, 'silo', i % g.w, (i / g.w) | 0); if (r.ok) bs = g.structs.get(r.id); } }
  run(g, 160);
  for (const s of [...g.structs.values()]) if (s.type === 'sam' && s.o === A.id) g.destroyStruct(s);
  g.cmdLaunch(B, 'atom', ownTile.x + 0.5, ownTile.y + 0.5);
  const e4 = evs(g, 260);
  ok(e4.some(e => e.e === 'blk') && !e4.some(e => e.e === 'x' && e.k === 'atom'), 'dôme : annule le missile', '');
  // blitz
  A.gold = 1e7; g.cmdLaunch(A, 'blitz', 0, 0); ok(A.blitz > g.tick, 'offensive éclair active');
}

// ------------------------------------------------------------ 4. bateaux, ports, commerce, trains
{
  let found = null;
  for (const seed of [3, 4, 5, 6, 7, 8, 9]) {
    const { g, ps } = mk(seed, 'medium', 'archipel', 2);
    const comps = []; g.map.landSizes.forEach((s, i) => { if (i && s > 800) comps.push(i); });
    if (comps.length >= 2) { found = { g, ps, comps }; break; }
  }
  if (!found) { console.log('SKIP carte sans deux îles'); } else {
    const { g, ps, comps } = found; const [A, B] = ps;
    const pick = c => { for (let k = 0; k < 30000; k++) { const i = (g.rnd() * g.owner.length) | 0; if (g.map.landComp[i] === c && g.ter[i] === 1) return [i % g.w, (i / g.w) | 0]; } };
    spawnAt(g, A, ...pick(comps[0])); spawnAt(g, B, ...pick(comps[1]));
    g.startPlay(); A.troops = 100000; A.gold = B.gold = 1e6; B.troops = 60000; B.workers = 60000; A.workers = 40000;
    // un port pour chaque
    const mkPort = P => { for (let k = 0; k < 2000; k++) { const i = g.randomOwnedTile(P, false); if (i >= 0 && g.map.coast[i]) { const r = g.cmdBuild(P, 'port', i % g.w, (i / g.w) | 0); if (r.ok) return g.structs.get(r.id); } } };
    const pA = mkPort(A), pB = mkPort(B);
    ok(!!pA && !!pB, 'ports construits sur la côte');
    // expansion pour avoir plus de côte : on ne fait rien ; test bateau
    B.troops = 200000; run(g, 3000);
    ok(g.stats.trades > 0, 'commerce entre ports (navires marchands arrivés)', g.stats.trades + ' trajets');
    A.troops = 100000; B.troops = 400000; B.workers = 100000;
    const tileB = B.label;
    // navire de guerre de B contre un transport de A (placé à portée)
    const rw = g.cmdWarship(B); ok(rw.ok, 'navire de guerre acheté', rw.err);
    const rb0 = g.cmdBoat(A, tileB.x, tileB.y, 12);
    ok(rb0.ok, 'transport lancé par la mer', rb0.err);
    if (rw.ok && rb0.ok) {
      run(g, 30);
      const bt = g.units.get(rb0.id), ws = g.units.get(rw.id);
      ws.x = bt.x + 2; ws.y = bt.y; ws.path = null;
      let sunk = false;
      for (let i = 0; i < 80 && !sunk; i++) { g.step(); g.flushChanges(); if (g.ev.some(e => e.e === 'sink')) sunk = true; g.ev.length = 0; }
      ok(sunk && !g.units.has(rb0.id), 'le navire de guerre coule le transport ennemi', 'coulés=' + g.stats.sunk);
    }
    const rb = g.cmdBoat(A, tileB.x, tileB.y, 12);
    ok(rb.ok, 'second transport lancé', rb.err);
    if (rb.ok) {
      const boat = g.units.get(rb.id);
      ok(boat && boat.path.length >= 2 && boat.troops > 3000, 'chemin maritime et troupes à bord', boat.path.length + ' points');
      const t0 = A.tiles;
      for (const u of [...g.units.values()]) if (u.k === 'war') g.units.delete(u.id);
      let landed = false;
      for (let i = 0; i < 1500 && !landed; i++) { g.step(); g.flushChanges(); g.ev.length = 0; if (!g.units.has(rb.id)) landed = true; }
      run(g, 100);
      ok(landed && A.tiles > t0 + 3, 'invasion amphibie : débarquement et conquête', t0 + ' -> ' + A.tiles);
    }
  }
  // trains
  const { g, ps } = mk(12, 'medium', 'continents', 2); const [A, Z] = ps;
  const za = findLand(g, 0); spawnAt(g, A, ...za); spawnAt(g, Z, ...findLand(g, 60, [za])); g.startPlay(); Z.ratio = 0; A.gold = 1e6; A.troops = 300000;
  for (let k = 0; k < 6; k++) { const t = (() => { for (const i of A.border) for (const j of [i - 1, i + 1, i - g.w, i + g.w]) if (g.ter[j] && !g.owner[j]) return j; })(); if (t == null) break; g.cmdAttack(A, t % g.w, (t / g.w) | 0, 100); run(g, 60); }
  run(g, 300);
  let st = 0; for (let k = 0; k < 3000 && st < 3; k++) { const i = g.randomOwnedTile(A, true); if (i >= 0 && g.cmdBuild(A, 'station', i % g.w, (i / g.w) | 0).ok) st++; }
  run(g, 100);
  ok(g.rails.length >= 1, 'gares reliées par des rails', g.rails.length + ' rails');
  const gold0 = A.gold; const inc0 = A.inc; run(g, 1200);
  ok(g.stats.trains > 3, 'les trains circulent', g.stats.trains + ' trains');
}

// ------------------------------------------------------------ 5. IA : partie complète et victoire
{
  const g = new Game({ seed: 3, size: 'small', style: 'continents', diff: 2 });
  g.ai = AI;
  for (let i = 0; i < 6; i++) g.addPlayer('Bot' + i, FA.COLORS[i], { lvl: 2 });
  g.startPlay();
  let n = 0; while (g.phase === 'play' && n++ < 36000) { g.step(); g.flushChanges(); g.ev.length = 0; g.priv.clear(); }
  ok(g.phase === 'over' && g.over, 'les bots terminent une partie', g.over ? g.over.reason + ' à ' + (g.over.tick / 600).toFixed(1) + ' min' : 'non finie');
}
console.log(fails ? `\n${fails} ÉCHEC(S)` : '\nTous les tests passent.');
process.exit(fails ? 1 : 0);
