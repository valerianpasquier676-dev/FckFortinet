// Génération d'un niveau : labyrinthe, camion de dépôt, sortie, leviers, butin, objets, points d'apparition des ennemis.
// Grille : 0 = sol, 1 = mur, 2 = trou (on y passe accroupi), 3 = porte de sortie fermée.
import { LOOT, ECONOMY, mapSizeForLevel } from './../public/js/shared.js';

export function mulberry32(a) {
  return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** distances BFS (en cases) depuis (sx,sz) sur les cases de sol */
export function bfsDist(grid, w, h, sx, sz) {
  const dist = new Int32Array(w * h).fill(-1), q = [sz * w + sx]; dist[q[0]] = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i], cx = c % w, cz = (c / w) | 0;
    for (const [dx, dz] of DIRS) {
      const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      if (grid[nz][nx] !== 0) continue;
      const ni = nz * w + nx; if (dist[ni] !== -1) continue; dist[ni] = dist[c] + 1; q.push(ni);
    }
  }
  return dist;
}

export function generateLevel(no, nPlayers) {
  const seed = (Math.random() * 2 ** 31) | 0, rng = mulberry32(seed);
  const N = mapSizeForLevel(no, nPlayers), w = N, h = N;
  const grid = Array.from({ length: h }, () => new Array(w).fill(1));

  // --- labyrinthe parfait (parcours en profondeur) sur les cases impaires
  const stack = [[1, 1]]; grid[1][1] = 0;
  while (stack.length) {
    const [cx, cz] = stack[stack.length - 1];
    const opts = DIRS.map(([dx, dz]) => [cx + dx * 2, cz + dz * 2, dx, dz]).filter(([nx, nz]) => nx > 0 && nz > 0 && nx < w - 1 && nz < h - 1 && grid[nz][nx] === 1);
    if (!opts.length) { stack.pop(); continue; }
    const [nx, nz, dx, dz] = opts[Math.floor(rng() * opts.length)];
    grid[cz + dz][cx + dx] = 0; grid[nz][nx] = 0; stack.push([nx, nz]);
  }

  // --- boucles (plusieurs chemins) et trous à ramper
  const cand = [];
  for (let z = 1; z < h - 1; z++) for (let x = 1; x < w - 1; x++) {
    if (grid[z][x] !== 1) continue;
    const horiz = grid[z][x - 1] === 0 && grid[z][x + 1] === 0 && grid[z - 1][x] === 1 && grid[z + 1][x] === 1;
    const vert = grid[z - 1][x] === 0 && grid[z + 1][x] === 0 && grid[z][x - 1] === 1 && grid[z][x + 1] === 1;
    if (horiz || vert) cand.push([x, z]);
  }
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  const nOpen = Math.floor(cand.length * 0.16), nHole = Math.floor(cand.length * 0.05);
  cand.slice(0, nOpen).forEach(([x, z]) => { grid[z][x] = 0; });
  cand.slice(nOpen, nOpen + nHole).forEach(([x, z]) => { grid[z][x] = 2; });

  // --- camion (zone de dépôt 3x3 dans le coin) = point de départ
  const truck = { x0: 1, z0: 1, x1: 3, z1: 3 };
  for (let z = truck.z0; z <= truck.z1; z++) for (let x = truck.x0; x <= truck.x1; x++) grid[z][x] = 0;
  const start = { x: 2, z: 2 };

  // --- sortie : sur le bord droit, du côté opposé au camion
  const exitCells = []; for (let z = Math.floor(h / 2) | 1; z < h - 1; z += 2) exitCells.push(z);
  const ez = exitCells[Math.floor(rng() * exitCells.length)] ?? (h - 2);
  const exit = { x: w - 1, z: ez }, exitApproach = { x: w - 2, z: ez };
  grid[ez][w - 1] = 3; grid[ez][w - 2] = 0;

  const dist = bfsDist(grid, w, h, start.x, start.z);
  const inTruck = (x, z) => x >= truck.x0 - 1 && x <= truck.x1 + 1 && z >= truck.z0 - 1 && z <= truck.z1 + 1;
  const floors = [];
  for (let z = 1; z < h - 1; z++) for (let x = 1; x < w - 1; x++) if (grid[z][x] === 0 && dist[z * w + x] > 0 && !inTruck(x, z)) {
    const walls = DIRS.filter(([dx, dz]) => grid[z + dz][x + dx] !== 0).length;
    floors.push({ x, z, d: dist[z * w + x], deadEnd: walls >= 3 });
  }
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const used = [];
  const farFrom = (c, minD) => used.every(u => Math.hypot(u.x - c.x, u.z - c.z) >= minD);

  // --- leviers : loin du camion, espacés entre eux
  const nLevers = Math.min(3 + Math.floor((no - 1) / 2), 6);
  const levers = [];
  const lvCands = shuffle(floors.filter(c => c.d > 9)).sort((a, b) => (b.deadEnd - a.deadEnd) * 0.5 + (rng() - 0.5));
  for (const c of lvCands) { if (levers.length >= nLevers) break; if (!levers.every(l => Math.hypot(l.x - c.x, l.z - c.z) >= 7)) continue; levers.push({ id: levers.length, x: c.x, z: c.z, active: false }); used.push(c); }
  for (let i = 0; levers.length < nLevers && i < lvCands.length; i++) { const c = lvCands[i]; if (!levers.some(l => l.x === c.x && l.z === c.z)) { levers.push({ id: levers.length, x: c.x, z: c.z, active: false }); } }

  // --- butin
  const nLoot = Math.min(9 + no * 2, 26);
  const lootCands = shuffle(floors.slice()).sort((a, b) => (b.deadEnd - a.deadEnd) * 0.35 + (rng() - 0.5) + (b.d - a.d) * 0.002);
  const loot = [];
  for (const c of lootCands) {
    if (loot.length >= nLoot) break;
    if (loot.some(l => Math.hypot(l.tx - c.x, l.tz - c.z) < 2)) continue;
    // plus on est loin, plus c'est cher
    const wgt = LOOT.map((l, i) => (l.value >= 1800 ? 0 : Math.max(0.15, 1 - Math.abs(i / (LOOT.length - 3) - Math.min(1, c.d / 60)) * 1.4)));   // le butin rare est posé à part (ci-dessous)
    let r = rng() * wgt.reduce((a, b) => a + b, 0), k = 0; for (; k < wgt.length - 1; k++) { r -= wgt[k]; if (r <= 0) break; }
    const def = LOOT[k];
    loot.push({ id: loot.length, type: def.id, x: c.x * 4 + (rng() - 0.5) * 1.6, z: c.z * 4 + (rng() - 0.5) * 1.6, value: def.value, tx: c.x, tz: c.z });
  }
  // butin rare (coffre / couronne) : planqué le plus loin possible dans un cul-de-sac, à partir du niveau 2
  if (no >= 2 && loot.length) {
    const rare = [LOOT.find(l => l.id === 'coffre')];
    if (no >= 4) rare.push(LOOT.find(l => l.id === 'couronne'));
    const far = floors.filter(c => c.deadEnd && c.d > 14 && !loot.some(l => Math.hypot(l.tx - c.x, l.tz - c.z) < 2)).sort((a, b) => b.d - a.d);
    rare.forEach((def, i) => {
      const c = far[i * 3] || far[i]; if (!c) return;
      loot.push({ id: loot.length, type: def.id, x: c.x * 4, z: c.z * 4, value: def.value, tx: c.x, tz: c.z });
    });
  }
  const total = loot.reduce((s, l) => s + l.value, 0);
  const quota = Math.max(500, Math.round(total * ECONOMY.quotaShare(no) / 50) * 50);

  // --- objets utiles
  const pk = ['battery', 'battery', 'battery', 'medkit', 'medkit', 'soda', 'soda', 'boombox', 'flashbang', 'flashbang', 'pistol'];
  if (no >= 3) pk.push('battery', 'medkit', 'pistol');
  const pickups = [];
  for (const c of shuffle(floors.slice())) { if (pickups.length >= pk.length) break; if (pickups.some(p => Math.hypot(p.tx - c.x, p.tz - c.z) < 3)) continue; pickups.push({ id: pickups.length, kind: pk[pickups.length], x: c.x * 4, z: c.z * 4, tx: c.x, tz: c.z }); }

  // --- apparitions des ennemis : cases lointaines
  const botSpawns = shuffle(floors.filter(c => c.d > Math.max(16, N * 0.9))).slice(0, 12).map(c => ({ x: c.x, z: c.z }));
  if (botSpawns.length < 6) for (const c of shuffle(floors.slice()).sort((a, b) => b.d - a.d)) { if (botSpawns.length >= 6) break; botSpawns.push({ x: c.x, z: c.z }); }

  return {
    seed, w, h, grid, truck, start, exit, exitApproach, levers, loot: loot.map(({ tx, tz, ...l }) => l), pickups: pickups.map(({ tx, tz, ...p }) => p), quota, botSpawns,
    floorTiles: floors.map(c => ({ x: c.x, z: c.z })),
  };
}
