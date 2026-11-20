'use strict';
// Prétraitement : tools/raw/*.json (OpenStreetMap + altitudes) -> public/data/map.json et races.json
//   node tools/build-map.js
// Données © les contributeurs d'OpenStreetMap (ODbL) ; altitudes EU-DEM 25 m (Copernicus) via OpenTopoData.
const fs = require('fs'), path = require('path');
const { BBOX, toXZ } = require('./geo');
const RAW = path.join(__dirname, 'raw'), OUT = path.join(__dirname, '..', 'public', 'data');
fs.mkdirSync(OUT, { recursive: true });
const rd = n => { const j = JSON.parse(fs.readFileSync(path.join(RAW, n + '.json'), 'utf8')); return j.elements || j; };
const r1 = v => Math.round(v * 10) / 10;
const pts = geom => geom.map(p => toXZ(p.lat, p.lon));
const flat = arr => { const o = []; for (const [x, z] of arr) o.push(r1(x), r1(z)); return o; };
const [X0, Z0] = toXZ(BBOX.n, BBOX.w), [X1, Z1] = toXZ(BBOX.s, BBOX.e);   // coin nord-ouest, coin sud-est
const WATER_LEVEL = 446.9;                                                   // altitude du lac d'Annecy (m)
const hash = n => { n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0; n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; };

// ------------------------------------------------------------------ Altitudes
const E = rd('elev');
const elev = { x0: r1(E.x0), z0: r1(E.z0), step: E.step, nx: E.nx, nz: E.nz, h: E.h.map(v => Math.round((v - WATER_LEVEL) * 10) / 10) };
function rawH(i, j) { i = Math.max(0, Math.min(E.nx - 1, i)); j = Math.max(0, Math.min(E.nz - 1, j)); return elev.h[j * E.nx + i]; }
function groundH(x, z) {   // bilinéaire (suffit pour le recalage des routes et POI)
  const fx = (x - E.x0) / E.step, fz = (z - E.z0) / E.step, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
  return (rawH(i, j) * (1 - tx) + rawH(i + 1, j) * tx) * (1 - tz) + (rawH(i, j + 1) * (1 - tx) + rawH(i + 1, j + 1) * tx) * tz;
}

// ------------------------------------------------------------------ Routes
const CLS = { motorway: 0, trunk: 0, motorway_link: 0, trunk_link: 0, primary: 1, primary_link: 1, secondary: 2, secondary_link: 2, tertiary: 3, tertiary_link: 3, unclassified: 4, residential: 4, living_street: 5, pedestrian: 5, service: 6 };
const WIDTH = [11, 8.6, 7.4, 6.6, 5.8, 4.6, 3.8];
const SPEED = [70, 50, 50, 40, 30, 15, 15];      // vitesses de calcul d'itinéraire (km/h)
const names = [], nameIdx = new Map();
const nm = s => { if (!s) return -1; if (!nameIdx.has(s)) { nameIdx.set(s, names.length); names.push(s); } return nameIdx.get(s); };
const roads = [], graphWays = [];
for (const w of rd('roads').filter(e => e.type === 'way' && e.geometry && e.geometry.length > 1)) {
  const t = w.tags, cls = CLS[t.highway];
  if (cls === undefined || t.area === 'yes') continue;
  let p = pts(w.geometry), ids = w.geometry.map(g => g.lat.toFixed(7) + ',' + g.lon.toFixed(7));
  let width = WIDTH[cls];
  if (t.width && parseFloat(t.width) > 1) width = parseFloat(t.width);
  else if (t.lanes) { const ln = parseInt(t.lanes, 10); if (ln > 0) width = Math.max(width, ln * 3.1 + 0.4); }
  width = Math.max(3, Math.min(18, width));
  let ow = 0;
  if (t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true' || t.junction === 'roundabout' || t.highway === 'motorway' || t.highway === 'motorway_link') ow = 1;
  else if (t.oneway === '-1') { ow = 1; p = p.slice().reverse(); ids = ids.slice().reverse(); }
  let flags = 0;
  if (t.bridge && t.bridge !== 'no') flags |= 1;
  if (t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage') flags |= 2;
  if (t.junction === 'roundabout') flags |= 4;
  const restricted = (t.access === 'no' || t.access === 'private' || t.service === 'parking_aisle' && false);
  if (restricted) flags |= 8;
  if (t.highway === 'pedestrian' || t.highway === 'living_street') flags |= 16;      // zone piétonne : non utilisée pour les courses
  if (p.every(q => q[0] < X0 - 30 || q[0] > X1 + 30 || q[1] < Z0 - 30 || q[1] > Z1 + 30)) continue;
  roads.push([cls, r1(width), ow, flags, nm(t.name || t.ref), flat(p)]);
  graphWays.push({ ids, p, cls, ow, flags });
}

// ------------------------------------------------------------------ Graphe routier + A* (courses)
const gnodes = new Map();       // id -> {id,x,z,adj:[{to,len,cost,poly}]}
function gn(id, p) { let n = gnodes.get(id); if (!n) { n = { id, x: p[0], z: p[1], adj: [] }; gnodes.set(id, n); } return n; }
for (const w of graphWays) {
  if (w.flags & (8 | 16)) continue;
  for (let i = 0; i + 1 < w.ids.length; i++) {
    const a = gn(w.ids[i], w.p[i]), b = gn(w.ids[i + 1], w.p[i + 1]);
    const len = Math.hypot(a.x - b.x, a.z - b.z), cost = len / (SPEED[w.cls] / 3.6) * (w.cls === 6 ? 2.2 : 1);
    a.adj.push({ to: b, len, cost });
    if (!w.ow) b.adj.push({ to: a, len, cost });
  }
}
// composantes fortement connexes (Tarjan itératif) -> "même zone atteignable dans les deux sens"
function scc() {
  let idx = 0; const index = new Map(), low = new Map(), on = new Set(), st = [], comp = new Map(); let cc = 0;
  for (const root of gnodes.values()) {
    if (index.has(root)) continue;
    const work = [[root, 0]]; index.set(root, idx); low.set(root, idx); idx++; st.push(root); on.add(root);
    while (work.length) {
      const top = work[work.length - 1], [v, i] = top;
      if (i < v.adj.length) {
        top[1]++; const w = v.adj[i].to;
        if (!index.has(w)) { index.set(w, idx); low.set(w, idx); idx++; st.push(w); on.add(w); work.push([w, 0]); }
        else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
      } else {
        if (low.get(v) === index.get(v)) { let w; do { w = st.pop(); on.delete(w); comp.set(w, cc); } while (w !== v); cc++; }
        work.pop();
        if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u), low.get(v))); }
      }
    }
  }
  return comp;
}
const comp = scc();
const compSize = new Map(); for (const c of comp.values()) compSize.set(c, (compSize.get(c) || 0) + 1);
const mainComp = [...compSize.entries()].sort((a, b) => b[1] - a[1])[0][0];
const mainNodes = [...gnodes.values()].filter(n => comp.get(n) === mainComp);
console.log(`Graphe routier : ${gnodes.size} noeuds, composante principale (fortement connexe) = ${mainNodes.length} noeuds`);
function nearestNode(x, z) { let b = null, bd = 1e18; for (const n of mainNodes) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; b = n; } } return { n: b, d: Math.sqrt(bd) }; }
function astar(a, b) {
  const g = new Map([[a, 0]]), prev = new Map(), open = [[0, a]], done = new Set(), vmax = 70 / 3.6;
  while (open.length) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [, cur] = open.splice(bi, 1)[0];
    if (cur === b) { const path = [b]; let c = b; while (prev.has(c)) { c = prev.get(c); path.push(c); } return path.reverse(); }
    if (done.has(cur)) continue; done.add(cur);
    for (const e of cur.adj) {
      const ng = g.get(cur) + e.cost;
      if (ng < (g.has(e.to) ? g.get(e.to) : 1e18)) { g.set(e.to, ng); prev.set(e.to, cur); open.push([ng + Math.hypot(e.to.x - b.x, e.to.z - b.z) / vmax, e.to]); }
    }
  }
  return null;
}

// ------------------------------------------------------------------ Points d'intérêt (coordonnées vérifiées via Nominatim / Overpass)
const POI_DEF = [
  // campus d'Annecy-le-Vieux
  ['iut', "IUT d'Annecy", 45.92048, 6.15325, 'campus', 1],
  ['tetras', 'Bâtiment Tétras', 45.91950, 6.15640, 'campus', 1],
  ['iae', 'IAE Savoie Mont Blanc', 45.91871, 6.15777, 'campus', 1],
  ['polytech', 'Polytech Annecy-Chambéry', 45.91967, 6.15787, 'campus', 1],
  ['ru', 'Restaurant universitaire', 45.91938, 6.15709, 'campus', 1],
  ['pesse', 'Château de la Pesse', 45.91716, 6.15595, 'histoire', 1],
  ['mairie_alv', "Mairie d'Annecy-le-Vieux", 45.91914, 6.14190, 'ville', 1],
  ['port_alv', "Port d'Annecy-le-Vieux", 45.90474, 6.15256, 'lac', 0],
  // Annecy centre
  ['palais', "Palais de l'Isle", 45.89857, 6.12706, 'histoire', 1],
  ['chateau', "Château d'Annecy", 45.89755, 6.12619, 'histoire', 1],
  ['amours', 'Pont des Amours', 45.90020, 6.13136, 'lac', 0],
  ['europe', "Jardins de l'Europe", 45.89924, 6.13133, 'lac', 0],
  ['paquier', 'Le Pâquier', 45.90370, 6.13456, 'lac', 0],
  ['bonlieu', 'Bonlieu', 45.90175, 6.12849, 'ville', 1],
  ['gare', "Gare d'Annecy", 45.90202, 6.12071, 'ville', 1],
  ['stmaurice', 'Église Saint-Maurice', 45.89932, 6.12789, 'histoire', 1],
  ['port', "Port d'Annecy", 45.89524, 6.13509, 'lac', 0],
  ['imperial', 'Impérial Palace', 45.90365, 6.14465, 'lac', 1],
  ['visitation', 'Basilique de la Visitation', 45.89263, 6.12776, 'histoire', 1],
];
const POIS = POI_DEF.map(([id, name, lat, lon, kind, lm]) => { const [x, z] = toXZ(lat, lon); return { id, name, x: r1(x), z: r1(z), kind, lm, y: r1(groundH(x, z)) }; });
const poiById = Object.fromEntries(POIS.map(p => [p.id, p]));
// point d'apparition = point de route le plus proche + cap de la route
function snapRoad(x, z, onlyRoutable) {
  let best = null, bd = 1e18;
  for (const w of graphWays) {
    if (onlyRoutable && (w.flags & (8 | 16))) continue;
    if (w.cls === 6) continue;
    for (let i = 0; i + 1 < w.p.length; i++) {
      const [ax, az] = w.p[i], [bx, bz] = w.p[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t, d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < bd) { bd = d; best = { x: px, z: pz, dx, dz }; }
    }
  }
  return { x: r1(best.x), z: r1(best.z), psi: Math.atan2(best.dx, best.dz), d: Math.sqrt(bd) };
}
for (const p of POIS) { const s = snapRoad(p.x, p.z, true); p.sx = s.x; p.sz = s.z; p.sh = Math.round(s.psi * 1000) / 1000; p.snapD = r1(s.d); }

// ------------------------------------------------------------------ Vérification de liaison routière IUT <-> Annecy centre
function check(aId, bId) {
  const a = nearestNode(poiById[aId].sx, poiById[aId].sz).n, b = nearestNode(poiById[bId].sx, poiById[bId].sz).n;
  const p = astar(a, b);
  if (!p) return null;
  let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
  return { nodes: p.length, km: len / 1000 };
}
const links = {};
for (const [a, b] of [['iut', 'palais'], ['palais', 'iut'], ['tetras', 'gare'], ['iae', 'chateau'], ['mairie_alv', 'amours'], ['iut', 'imperial'], ['paquier', 'iut']]) {
  const r = check(a, b); links[a + '->' + b] = r; console.log(`Itinéraire ${a} -> ${b} :`, r ? `${r.km.toFixed(2)} km, ${r.nodes} noeuds` : 'AUCUN');
}

// ------------------------------------------------------------------ Courses
function routePath(wps) {
  const out = []; // [x,z]
  for (let k = 0; k + 1 < wps.length; k++) {
    const a = nearestNode(poiById[wps[k]].sx, poiById[wps[k]].sz).n, b = nearestNode(poiById[wps[k + 1]].sx, poiById[wps[k + 1]].sz).n;
    const p = astar(a, b); if (!p) throw new Error('pas d\'itinéraire ' + wps[k] + '->' + wps[k + 1]);
    for (const n of p) { if (!out.length || Math.hypot(out[out.length - 1][0] - n.x, out[out.length - 1][1] - n.z) > 0.5) out.push([n.x, n.z]); }
  }
  return out;
}
function densify(p, step) {
  const o = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i], d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / step);
    for (let k = 1; k <= n; k++) o.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  return o;
}
const RACE_DEF = [
  ['campus-vieille-ville', 'Campus → Vieille ville', 'De l\'IUT au Palais de l\'Isle, par la route', ['iut', 'palais'], 1],
  ['vieille-ville-campus', 'Vieille ville → Campus', 'Retour du Palais de l\'Isle à l\'IUT', ['palais', 'iut'], 2],
  ['tour-centre', 'Tour du centre d\'Annecy', 'Gare → Bonlieu → Pâquier → Jardins de l\'Europe → Gare', ['gare', 'bonlieu', 'paquier', 'europe', 'gare'], 2],
  ['lac-impérial', 'Cap sur l\'Impérial', 'Gare → Pâquier → Impérial Palace → Port d\'Annecy-le-Vieux', ['gare', 'paquier', 'imperial', 'port_alv'], 2],
  ['sprint-campus', 'Sprint du campus', 'IUT → Tétras → Mairie d\'Annecy-le-Vieux → IUT', ['iut', 'tetras', 'mairie_alv', 'iut'], 1],
  ['grand-raid', 'Grand raid Annecy-le-Vieux ⇄ Annecy', 'IUT → Mairie A-le-V → Gare → Palais de l\'Isle → IAE', ['iut', 'mairie_alv', 'gare', 'palais', 'iae'], 3],
];
const races = RACE_DEF.map(([id, name, desc, wps, diff]) => {
  const raw = routePath(wps), dense = densify(raw, 6);
  let len = 0; for (let i = 1; i < dense.length; i++) len += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
  // checkpoints tous les ~350 m + les points d'intérêt intermédiaires
  const cps = []; let acc = 0, last = 0;
  const wpPts = wps.map(w => [poiById[w].sx, poiById[w].sz]);
  for (let i = 1; i < dense.length; i++) {
    acc += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
    const isEnd = i === dense.length - 1;
    if (acc - last >= 350 || isEnd) { if (isEnd || len - acc > 120) { cps.push([r1(dense[i][0]), r1(dense[i][1])]); last = acc; } }
  }
  // temps de référence : 38 km/h de moyenne en ville
  return { id, name, desc, diff, wps, len: Math.round(len), cps, path: flat(dense), par: Math.round(len / (38 / 3.6)) };
});
for (const r of races) console.log(`Course « ${r.name} » : ${(r.len / 1000).toFixed(2)} km, ${r.cps.length} checkpoints`);

// ------------------------------------------------------------------ Bâtiments
const area2 = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };
const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; } return c; };
const BH = { house: 7, detached: 7, semidetached_house: 7, terrace: 8, residential: 12, apartments: 15, dormitory: 14, commercial: 10, retail: 7, office: 14, industrial: 8, warehouse: 7, church: 16, cathedral: 22, chapel: 8, school: 11, university: 14, hospital: 16, hotel: 15, garage: 3, garages: 3, shed: 3, carport: 3, roof: 4, hut: 3, cabin: 4, greenhouse: 4, public: 10, civic: 11, government: 12, train_station: 10, parking: 8, service: 5, farm: 8, barn: 8, kindergarten: 6, sports_hall: 10, yes: 8 };
const buildings = [], bpoly = [];
for (const b of rd('buildings')) {
  if (b.type !== 'way' || !b.geometry || b.geometry.length < 4) continue;
  let p = pts(b.geometry); if (p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop();
  if (p.length < 3) continue;
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length;
  if (cx < X0 || cx > X1 || cz < Z0 || cz > Z1) continue;
  const A = area2(p); if (Math.abs(A) < 10) continue;
  if (A < 0) p.reverse();
  const t = b.tags; let h = parseFloat(t.height);
  if (!(h > 0)) { const lv = parseFloat(t['building:levels']); h = lv > 0 ? lv * 3.1 + (lv < 4 ? 1.8 : 0.6) : (BH[t.building] || 8) * (0.88 + hash(b.id) * 0.3); }
  h = Math.max(2.5, Math.min(60, h));
  buildings.push({ id: b.id, h: Math.round(h * 10) / 10, seed: Math.floor(hash(b.id + 7) * 255), p, cx, cz, a: Math.abs(A), name: t.name || '', type: t.building, lm: -1 });
}
// repères : on associe chaque point d'intérêt à son bâtiment (contenant, sinon le plus proche à moins de 45 m)
POIS.forEach((poi, k) => {
  if (!poi.lm) return;
  let best = null, bd = 1e18;
  for (const b of buildings) {
    if (inPoly(poi.x, poi.z, b.p)) { best = b; bd = 0; break; }
    const d = Math.hypot(b.cx - poi.x, b.cz - poi.z); if (d < bd && d < 45) { bd = d; best = b; }
  }
  if (best) { best.lm = k; poi.bld = true; }
});
// bâtiments nommés particuliers (tags OSM) pour le campus
const campusNames = /tetras|iae|polytech|iut|universit|restaurant universitaire/i;
for (const b of buildings) if (b.lm < 0 && campusNames.test(b.name)) b.lm = -2;      // -2 : bâtiment du campus sans POI propre
const bOut = buildings.map(b => [b.h, b.seed, b.lm, flat(b.p)]);

// ------------------------------------------------------------------ Eau
function joinRings(segs) {
  const key = q => q.lat.toFixed(7) + ',' + q.lon.toFixed(7);
  segs = segs.filter(s => s.length > 1).map(s => s.slice());
  const rings = [];
  while (segs.length) {
    let cur = segs.pop();
    for (let guard = 0; guard < 100000; guard++) {
      if (key(cur[0]) === key(cur[cur.length - 1]) && cur.length > 3) break;
      const end = key(cur[cur.length - 1]); let found = -1, rev = false;
      for (let i = 0; i < segs.length; i++) { if (key(segs[i][0]) === end) { found = i; break; } if (key(segs[i][segs[i].length - 1]) === end) { found = i; rev = true; break; } }
      if (found < 0) break;
      let s = segs.splice(found, 1)[0]; if (rev) s = s.reverse();
      cur = cur.concat(s.slice(1));
    }
    rings.push({ g: cur, closed: key(cur[0]) === key(cur[cur.length - 1]) });
  }
  return rings;
}
function clipRing(poly, xmin, xmax, zmin, zmax) {      // Sutherland–Hodgman
  const edges = [[0, xmin, 1], [0, xmax, -1], [1, zmin, 1], [1, zmax, -1]];
  let out = poly;
  for (const [ax, v, sg] of edges) {
    const inp = out; out = []; if (!inp.length) break;
    const inside = p => (sg > 0 ? p[ax] >= v : p[ax] <= v);
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length], ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) { const t = (v - a[ax]) / (b[ax] - a[ax]); out.push([ax === 0 ? v : a[0] + (b[0] - a[0]) * t, ax === 1 ? v : a[1] + (b[1] - a[1]) * t]); }
    }
  }
  return out;
}
const M = 3200;
const clipBox = r => clipRing(r, X0 - M, X1 + M, Z0 - M, Z1 + M);
const waterPolys = [];      // { outer, holes }
const wdata = rd('water'), rels = rd('rels');
function addMultipolygon(members) {
  const outers = joinRings(members.filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry));
  const inners = joinRings(members.filter(m => m.role === 'inner' && m.geometry).map(m => m.geometry));
  for (const o of outers) {
    if (!o.closed) { console.log('  anneau eau non fermé (' + o.g.length + ' pts) -> ignoré/refermé'); }
    const op = clipBox(pts(o.g)); if (op.length < 3) continue;
    const holes = inners.filter(i => i.closed).map(i => clipBox(pts(i.g))).filter(h => h.length >= 3 && inPoly(h[0][0], h[0][1], pts(o.g)));
    waterPolys.push({ outer: op, holes });
  }
}
for (const e of rels.filter(e => e.type === 'relation' && e.tags.natural === 'water')) addMultipolygon(e.members);
for (const e of wdata) {
  if (e.type === 'way' && e.tags.natural === 'water' && e.geometry && e.geometry.length > 3 && e.geometry[0].lat === e.geometry[e.geometry.length - 1].lat && e.geometry[0].lon === e.geometry[e.geometry.length - 1].lon) {
    const p = pts(e.geometry); p.pop();
    // les ways déjà membres d'un multipolygone (outer) sont dans rels : on évite le doublon par proximité d'ID (tag "water" sans relation = petit étang/bassin)
    if (!rels.some(r => r.tags.natural === 'water' && r.members.some(m => m.ref === e.id))) waterPolys.push({ outer: clipBox(p), holes: [] });
  }
}
const wlines = [];
for (const e of wdata) {
  if (e.type !== 'way' || !e.tags.waterway || !e.geometry) continue;
  const k = e.tags.waterway; if (k === 'riverbank') continue;
  const wd = k === 'river' ? 7 : k === 'canal' ? 6 : 2.2;
  wlines.push([wd, flat(pts(e.geometry))]);
}
// masque de l'eau (grille de 8 m) : eau = lac/étangs (polygones) + rivières/canaux larges ; on retire l'eau sous les routes (ponts)
const MS = 8, MNX = Math.ceil((X1 - X0) / MS), MNZ = Math.ceil((Z1 - Z0) / MS);
const mask = new Uint8Array(MNX * MNZ);
(function rasterWater() {
  const edgesAll = []; // {x1,z1,x2,z2}
  for (const wp of waterPolys) for (const ring of [wp.outer, ...wp.holes]) for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; if (a[1] !== b[1]) edgesAll.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1]] : [b[0], b[1], a[0], a[1]]); }
  // par polygone (chaque polygone séparément pour gérer ses trous)
  for (const wp of waterPolys) {
    const E = []; for (const ring of [wp.outer, ...wp.holes]) for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; if (a[1] !== b[1]) E.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1]] : [b[0], b[1], a[0], a[1]]); }
    for (let j = 0; j < MNZ; j++) {
      const z = Z0 + (j + 0.5) * MS, xs = [];
      for (const [ax, az, bx, bz] of E) if (z >= az && z < bz) xs.push(ax + (z - az) / (bz - az) * (bx - ax));
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - X0) / MS - 0.5)), i1 = Math.min(MNX - 1, Math.floor((xs[k + 1] - X0) / MS - 0.5));
        for (let i = i0; i <= i1; i++) mask[j * MNZ * 0 + j * MNX + i] = 1;
      }
    }
  }
})();
function paintLine(arr, widthM, val) {
  for (let i = 0; i + 1 < arr.length; i++) {
    const [ax, az] = arr[i], [bx, bz] = arr[i + 1], len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / (MS * 0.5)));
    for (let k = 0; k <= n; k++) {
      const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, r = widthM / 2;
      for (let dj = -Math.ceil(r / MS); dj <= Math.ceil(r / MS); dj++) for (let di = -Math.ceil(r / MS); di <= Math.ceil(r / MS); di++) {
        const ii = Math.floor((x - X0) / MS) + di, jj = Math.floor((z - Z0) / MS) + dj;
        if (ii < 0 || jj < 0 || ii >= MNX || jj >= MNZ) continue;
        const cx = X0 + (ii + 0.5) * MS, cz = Z0 + (jj + 0.5) * MS;
        if (Math.hypot(cx - x, cz - z) <= r + MS * 0.35) mask[jj * MNX + ii] = val;
      }
    }
  }
}
for (const e of wdata) if (e.type === 'way' && e.tags.waterway && ['river', 'canal'].includes(e.tags.waterway) && e.geometry) paintLine(pts(e.geometry), 5, 1);
let bridged = 0;
for (const w of graphWays) { if (w.cls <= 5) { const before = mask.reduce((s, v) => s + v, 0); paintLine(w.p, w.cls <= 2 ? 11 : 8, 0); } }
const maskB64 = Buffer.from(mask.reduce((acc, v, i) => { acc[i >> 3] |= v << (i & 7); return acc; }, new Uint8Array(Math.ceil(mask.length / 8)))).toString('base64');
const waterOut = {
  polys: waterPolys.map(w => [flat(w.outer), w.holes.map(flat)]),
  lines: wlines,
  mask: { step: MS, x0: r1(X0), z0: r1(Z0), nx: MNX, nz: MNZ, b64: maskB64 },
};
console.log(`Eau : ${waterPolys.length} polygones, ${wlines.length} cours d'eau, ${mask.reduce((s, v) => s + v, 0)} cellules d'eau (${(mask.reduce((s, v) => s + v, 0) * MS * MS / 1e6).toFixed(2)} km²)`);

// ------------------------------------------------------------------ Occupation du sol
const LAND_TYPE = (t) => {
  if (t.landuse === 'forest' || t.natural === 'wood') return 0;
  if (t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'village_green' || t.landuse === 'recreation_ground') return 1;
  if (t.landuse === 'grass' || t.landuse === 'meadow' || t.natural === 'grassland') return 2;
  if (t.landuse === 'farmland' || t.landuse === 'orchard' || t.landuse === 'vineyard') return 3;
  if (t.natural === 'beach') return 4;
  if (t.leisure === 'pitch' || t.leisure === 'playground') return 5;
  if (t.natural === 'scrub') return 2;
  if (t.landuse === 'cemetery') return 1;
  if (t.leisure === 'golf_course') return 2;
  return -1;
};
const land = [];
for (const e of rd('land')) { if (e.type !== 'way' || !e.geometry || e.geometry.length < 4) continue; const ty = LAND_TYPE(e.tags); if (ty < 0) continue; const p = pts(e.geometry); p.pop(); land.push([ty, flat(p), []]); }
for (const e of rels) {
  if (e.type !== 'relation' || e.tags.natural === 'water') continue;
  const ty = LAND_TYPE(e.tags); if (ty < 0) continue;
  const outers = joinRings(e.members.filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry));
  const inners = joinRings(e.members.filter(m => m.role === 'inner' && m.geometry).map(m => m.geometry)).filter(i => i.closed);
  for (const o of outers) {
    if (!o.closed) continue;
    const op = pts(o.g); op.pop();
    const holes = inners.map(i => { const q = pts(i.g); q.pop(); return q; }).filter(h => inPoly(h[0][0], h[0][1], op));
    land.push([ty, flat(op), holes.map(flat)]);
  }
}
console.log(`Occupation du sol : ${land.length} polygones`);

// ------------------------------------------------------------------ Arbres
// grille de segments de route pour éviter de planter sur la chaussée
const CELL = 60, segGrid = new Map();
const cellKey = (i, j) => i * 100003 + j;
for (const w of graphWays) for (let i = 0; i + 1 < w.p.length; i++) {
  const [ax, az] = w.p[i], [bx, bz] = w.p[i + 1];
  for (let ci = Math.floor((Math.min(ax, bx) - 12) / CELL); ci <= Math.floor((Math.max(ax, bx) + 12) / CELL); ci++) for (let cj = Math.floor((Math.min(az, bz) - 12) / CELL); cj <= Math.floor((Math.max(az, bz) + 12) / CELL); cj++) {
    const k = cellKey(ci, cj); if (!segGrid.has(k)) segGrid.set(k, []); segGrid.get(k).push([ax, az, bx, bz, WIDTH[w.cls]]);
  }
}
function nearRoad(x, z, margin) {
  const l = segGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))); if (!l) return false;
  for (const [ax, az, bx, bz, wd] of l) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    if (Math.hypot(ax + dx * t - x, az + dz * t - z) < wd / 2 + margin) return true;
  }
  return false;
}
const bGrid = new Map(); buildings.forEach((b, i) => { const ci = Math.floor(b.cx / CELL), cj = Math.floor(b.cz / CELL); const k = cellKey(ci, cj); if (!bGrid.has(k)) bGrid.set(k, []); bGrid.get(k).push(b); });
function inBuilding(x, z) {
  const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = bGrid.get(cellKey(ci + a, cj + b)); if (l) for (const bd of l) if (inPoly(x, z, bd.p)) return true; }
  return false;
}
const inWater = (x, z) => { const i = Math.floor((x - X0) / MS), j = Math.floor((z - Z0) / MS); return i >= 0 && j >= 0 && i < MNX && j < MNZ && mask[j * MNX + i] === 1; };
const trees = [];   // [x, z, type(0 feuillu, 1 conifère), scale]
for (const t of rd('trees')) {
  const [x, z] = toXZ(t.lat, t.lon); if (x < X0 || x > X1 || z < Z0 || z > Z1) continue;
  if (nearRoad(x, z, 1.5) || inBuilding(x, z) || inWater(x, z)) continue;
  trees.push([r1(x), r1(z), hash(t.id) < 0.25 ? 1 : 0, Math.round((0.8 + hash(t.id + 3) * 0.6) * 100) / 100]);
}
const osmTrees = trees.length;
let seed = 12345; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
for (const [ty, outer, holes] of land) {
  if (ty !== 0 && ty !== 1) continue;
  const p = []; for (let i = 0; i < outer.length; i += 2) p.push([outer[i], outer[i + 1]]);
  const hp = holes.map(h => { const q = []; for (let i = 0; i < h.length; i += 2) q.push([h[i], h[i + 1]]); return q; });
  let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9; for (const [x, z] of p) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); }
  const spacing = ty === 0 ? 17 : 24;
  for (let gx = minx; gx < maxx; gx += spacing) for (let gz = minz; gz < maxz; gz += spacing) {
    const x = gx + (rnd() - 0.5) * spacing * 0.9, z = gz + (rnd() - 0.5) * spacing * 0.9;
    if (x < X0 || x > X1 || z < Z0 || z > Z1 || !inPoly(x, z, p) || hp.some(h => inPoly(x, z, h))) continue;
    if (ty === 1 && rnd() < 0.55) continue;
    if (nearRoad(x, z, 2.5) || inBuilding(x, z) || inWater(x, z)) continue;
    const alt = groundH(x, z);
    trees.push([r1(x), r1(z), (ty === 0 && (alt > 70 ? rnd() < 0.7 : rnd() < 0.35)) ? 1 : 0, Math.round((0.8 + rnd() * 0.7) * 100) / 100]);
  }
}
console.log(`Arbres : ${osmTrees} (OSM) + ${trees.length - osmTrees} (forêts/parcs générés)`);

// ------------------------------------------------------------------ Sortie
const map = {
  meta: { name: 'Annecy / Annecy-le-Vieux', bbox: BBOX, x0: r1(X0), z0: r1(Z0), x1: r1(X1), z1: r1(Z1), waterLevel: WATER_LEVEL, license: 'Données © contributeurs OpenStreetMap (ODbL) ; altitudes EU-DEM 25 m (Copernicus), via OpenTopoData', built: new Date().toISOString().slice(0, 10) },
  elev, names, roads, buildings: bOut, water: waterOut, land, trees, pois: POIS,
};
fs.writeFileSync(path.join(OUT, 'map.json'), JSON.stringify(map));
fs.writeFileSync(path.join(OUT, 'races.json'), JSON.stringify(races));
const stats = { roads: roads.length, roadKm: Math.round(graphWays.reduce((s, w) => { let l = 0; for (let i = 1; i < w.p.length; i++) l += Math.hypot(w.p[i][0] - w.p[i - 1][0], w.p[i][1] - w.p[i - 1][1]); return s + l; }, 0) / 100) / 10, buildings: bOut.length, trees: trees.length, waterPolys: waterPolys.length, pois: POIS.length, graphNodes: gnodes.size, mainComponent: mainNodes.length, links };
fs.writeFileSync(path.join(OUT, 'stats.json'), JSON.stringify(stats, null, 1));
console.log(stats);
for (const f of ['map.json', 'races.json']) console.log(f, (fs.statSync(path.join(OUT, f)).size / 1e6).toFixed(2), 'Mo');
