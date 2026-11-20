'use strict';
// Vérifie la liaison routière Annecy-le-Vieux <-> Annecy : itinéraires calculés dans le graphe OSM (stats.json),
// continuité des chemins de course et appartenance de chaque point à une vraie route de map.json.
const fs = require('fs'), path = require('path');
const D = path.join(__dirname, '..', 'public', 'data');
const map = JSON.parse(fs.readFileSync(path.join(D, 'map.json'), 'utf8')), races = JSON.parse(fs.readFileSync(path.join(D, 'races.json'), 'utf8')), stats = JSON.parse(fs.readFileSync(path.join(D, 'stats.json'), 'utf8'));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) fails++; };
console.log('Graphe routier (OpenStreetMap) :', stats.graphNodes, 'noeuds,', stats.mainComponent, 'dans la composante principale,', stats.roadKm, 'km de routes');
for (const [k, v] of Object.entries(stats.links)) ok(!!v, `itinéraire ${k} : ${v ? v.km.toFixed(2) + ' km (' + v.nodes + ' noeuds)' : 'AUCUN'}`);
const pois = Object.fromEntries(map.pois.map(p => [p.id, p]));
const CELL = 50, grid = new Map();
for (const r of map.roads) { const p = r[5]; for (let i = 0; i + 3 < p.length; i += 2) { const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]), n = Math.max(1, Math.ceil(L / 25)), seen = new Set(); for (let s = 0; s <= n; s++) { const x = p[i] + (p[i + 2] - p[i]) * s / n, z = p[i + 1] + (p[i + 3] - p[i + 1]) * s / n, k = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL); if (seen.has(k)) continue; seen.add(k); (grid.get(k) || grid.set(k, []).get(k)).push([p[i], p[i + 1], p[i + 2], p[i + 3]]); } } }
const dist = (x, z) => { let b = 1e9; const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL); for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) for (const [ax, az, bx, bz] of grid.get((ci + a) * 4096 + cj + c) || []) { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); b = Math.min(b, Math.hypot(ax + dx * t - x, az + dz * t - z)); } return b; };
for (const r of races) {
  let maxGap = 0, maxOff = 0; const p = r.path;
  for (let i = 2; i < p.length; i += 2) maxGap = Math.max(maxGap, Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  for (let i = 0; i < p.length; i += 8) maxOff = Math.max(maxOff, dist(p[i], p[i + 1]));
  ok(maxGap < 8 && maxOff < 3, `course « ${r.name} » : ${(r.len / 1000).toFixed(1)} km, chemin continu (pas max ${maxGap.toFixed(1)} m), écart max à une route OSM ${maxOff.toFixed(1)} m`);
}
const r1 = races.find(r => r.id === 'campus-vieille-ville'), a = pois.iut, b = pois.palais;
ok(Math.hypot(r1.path[0] - a.sx, r1.path[1] - a.sz) < 60 && Math.hypot(r1.path[r1.path.length - 2] - b.sx, r1.path[r1.path.length - 1] - b.sz) < 160, 'la course Campus → Vieille ville relie bien l\'IUT d\'Annecy (Annecy-le-Vieux) au Palais de l\'Isle (Annecy)');
console.log(fails ? `\n${fails} échec(s)` : '\nLiaison routière vérifiée'); process.exitCode = fails ? 1 : 0;
