// Annecy Drive - données de la carte côté navigateur : relief, routes, bâtiments, eau, collisions.
// Les données viennent de public/data/map.json (OpenStreetMap, ODbL, prétraitées par tools/build-map.js).
export const CLASS_NAMES = ['Voie rapide', 'Route principale', 'Route secondaire', 'Route tertiaire', 'Rue', 'Zone piétonne', 'Voie de service'];

const smooth = t => t * t * (3 - 2 * t);

export class WorldData {
  static async load(onProgress) {
    const prog = onProgress || (() => {});
    prog(0.02, 'Téléchargement de la carte…');
    const [map, races] = await Promise.all([
      fetch('data/map.json').then(r => { if (!r.ok) throw new Error('map.json introuvable (lance tools/build-map.js)'); return r.json(); }),
      fetch('data/races.json').then(r => r.json()),
    ]);
    prog(0.1, 'Préparation des données…');
    await new Promise(r => setTimeout(r, 0));
    return new WorldData(map, races);
  }

  constructor(map, races) {
    this.meta = map.meta; this.names = map.names; this.pois = map.pois; this.races = races;
    this.x0 = map.meta.x0; this.z0 = map.meta.z0; this.x1 = map.meta.x1; this.z1 = map.meta.z1;
    this.W = this.x1 - this.x0; this.H = this.z1 - this.z0;
    this.elev = map.elev;
    // routes
    this.roads = map.roads.map(([cls, width, oneway, flags, name, p]) => ({ cls, width, oneway, flags, name, p: Float32Array.from(p) }));
    this.land = map.land.map(([type, outer, holes]) => ({ type, outer: Float32Array.from(outer), holes: holes.map(h => Float32Array.from(h)) }));
    this.buildings = map.buildings.map(([h, seed, lm, p], i) => ({ h, seed, lm, p: Float32Array.from(p), i }));
    this.trees = map.trees;
    this.waterPolys = map.water.polys.map(([o, holes]) => ({ outer: Float32Array.from(o), holes: holes.map(h => Float32Array.from(h)) }));
    this.waterLines = map.water.lines.map(([w, p]) => ({ w, p: Float32Array.from(p) }));
    const m = map.water.mask; this.mask = m;
    const bin = atob(m.b64); this.maskBits = new Uint8Array(m.nx * m.nz);
    for (let i = 0; i < this.maskBits.length; i++) this.maskBits[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1;
    this.poiById = Object.fromEntries(this.pois.map(p => [p.id, p]));
    this._buildRoadGrid(); this._buildBuildingGrid();
    for (const b of this.buildings) { let sx = 0, sz = 0; const n = b.p.length / 2; for (let i = 0; i < b.p.length; i += 2) { sx += b.p[i]; sz += b.p[i + 1]; } b.cx = sx / n; b.cz = sz / n; }
  }

  // ------------------------------------------------------------ Relief
  _rawH(i, j) {
    const e = this.elev;
    i = i < 0 ? 0 : i >= e.nx ? e.nx - 1 : i; j = j < 0 ? 0 : j >= e.nz ? e.nz - 1 : j;
    return e.h[j * e.nx + i];
  }
  height(x, z) {       // interpolation bicubique (Catmull-Rom) de la grille d'altitude de 100 m
    const e = this.elev, fx = (x - e.x0) / e.step, fz = (z - e.z0) / e.step, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const row = jj => cr(this._rawH(i - 1, jj), this._rawH(i, jj), this._rawH(i + 1, jj), this._rawH(i + 2, jj), tx);
    return cr(row(j - 1), row(j), row(j + 1), row(j + 2), tz);
  }
  landY(x, z) { const h = this.height(x, z); return h > 0.4 ? h : 0.4; }          // altitude utilisée pour les routes, voitures, bâtiments
  waterBlend(x, z) {   // 0 = terre, 1 = eau (interpolation bilinéaire du masque)
    const m = this.mask, fx = (x - m.x0) / m.step - 0.5, fz = (z - m.z0) / m.step - 0.5, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const g = (a, b) => (a < 0 || b < 0 || a >= m.nx || b >= m.nz) ? 0 : this.maskBits[b * m.nx + a];
    return (g(i, j) * (1 - tx) + g(i + 1, j) * tx) * (1 - tz) + (g(i, j + 1) * (1 - tx) + g(i + 1, j + 1) * tx) * tz;
  }
  meshY(x, z) {        // altitude du maillage du terrain : le lit du lac est creusé sous le plan d'eau (y = 0)
    const l = this.landY(x, z), w = this.waterBlend(x, z);
    return w <= 0 ? l : l * (1 - w) + (-3.2) * w;
  }
  isWater(x, z) {
    const m = this.mask, i = Math.floor((x - m.x0) / m.step), j = Math.floor((z - m.z0) / m.step);
    return i >= 0 && j >= 0 && i < m.nx && j < m.nz && this.maskBits[j * m.nx + i] === 1;
  }

  // ------------------------------------------------------------ Routes (recherche du segment le plus proche)
  _buildRoadGrid() {
    const C = 50; this.RC = C; this.roadGrid = new Map();
    this.roads.forEach((r, ri) => {
      const p = r.p;
      for (let k = 0; k + 3 < p.length; k += 2) {
        const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3], pad = r.width / 2 + 3;
        for (let ci = Math.floor((Math.min(ax, bx) - pad) / C); ci <= Math.floor((Math.max(ax, bx) + pad) / C); ci++)
          for (let cj = Math.floor((Math.min(az, bz) - pad) / C); cj <= Math.floor((Math.max(az, bz) + pad) / C); cj++) {
            const key = ci * 4096 + cj; let l = this.roadGrid.get(key); if (!l) this.roadGrid.set(key, l = []);
            l.push(ri, k);
          }
      }
    });
  }
  // route la plus proche : { d, road, k, t, x, z, dx, dz } ou null si > maxD
  roadAt(x, z, maxD = 60, out = {}) {
    const C = this.RC, l = this.roadGrid.get(Math.floor(x / C) * 4096 + Math.floor(z / C));
    let best = 1e18, found = false;
    const scan = list => {
      if (!list) return;
      for (let q = 0; q < list.length; q += 2) {
        const r = this.roads[list[q]], p = r.p, k = list[q + 1], ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az;
        const l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t;
        const d = (px - x) * (px - x) + (pz - z) * (pz - z) - (r.width * r.width * 0.25) * 0;   // distance au CENTRE de l'axe
        if (d < best) { best = d; found = true; out.road = r; out.k = k; out.t = t; out.x = px; out.z = pz; out.dx = dx; out.dz = dz; }
      }
    };
    scan(l);
    if (!found || best > 400) { const ci = Math.floor(x / C), cj = Math.floor(z / C); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) scan(this.roadGrid.get((ci + a) * 4096 + cj + b)); }
    if (!found) return null;
    out.d = Math.sqrt(best); return out.d <= maxD ? out : null;
  }
  surface(x, z, out = {}) {
    const r = this.roadAt(x, z, 25, this._rt || (this._rt = {}));
    let kind = 'herbe', grip = 0.62, rr = 0.035;
    if (r) {
      const half = r.road.width / 2;
      if (r.d <= half + 0.3) { kind = 'route'; grip = r.road.cls === 5 ? 0.95 : 1.0; rr = 0; }
      else if (r.d <= half + 2.5) { kind = 'bas-côté'; grip = 0.82; rr = 0.012; }
    }
    out.kind = kind; out.grip = grip; out.rr = rr; out.road = r ? r.road : null; out.rd = r ? r.d : 99;
    return out;
  }
  streetName(x, z) { const r = this.roadAt(x, z, 14, this._rn || (this._rn = {})); return r && r.road.name >= 0 ? this.names[r.road.name] : ''; }

  // point de route sûr près de (x,z) avec le cap de la route (retour sur route)
  snapToRoad(x, z, psiHint) {
    let best = null;
    for (const R of [30, 80, 200, 500]) {
      const r = this.roadAt(x, z, R, {}); if (r) { best = r; break; }
    }
    if (!best) return { x, z, psi: psiHint || 0 };
    let psi = Math.atan2(best.dx, best.dz);
    if (psiHint !== undefined && Math.cos(psi - psiHint) < 0) psi += Math.PI;
    return { x: best.x, z: best.z, psi: Math.atan2(Math.sin(psi), Math.cos(psi)) };
  }

  // ------------------------------------------------------------ Bâtiments : collisions
  _buildBuildingGrid() {
    const C = 40; this.BC = C; this.bGrid = new Map();
    for (const b of this.buildings) {
      const p = b.p; let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
      for (let i = 0; i < p.length; i += 2) { minx = Math.min(minx, p[i]); maxx = Math.max(maxx, p[i]); minz = Math.min(minz, p[i + 1]); maxz = Math.max(maxz, p[i + 1]); }
      b.bb = [minx, minz, maxx, maxz];
      for (let ci = Math.floor((minx - 2) / C); ci <= Math.floor((maxx + 2) / C); ci++) for (let cj = Math.floor((minz - 2) / C); cj <= Math.floor((maxz + 2) / C); cj++) {
        const key = ci * 4096 + cj; let l = this.bGrid.get(key); if (!l) this.bGrid.set(key, l = []);
        l.push(b);
      }
    }
  }
  // cercle (x,z,r) contre les bâtiments : renvoie le contact le plus profond { nx, nz, pen } ou null
  buildingContact(x, z, r, out = {}) {
    const l = this.bGrid.get(Math.floor(x / this.BC) * 4096 + Math.floor(z / this.BC));
    if (!l) return null;
    let bestPen = 0, hit = false;
    for (const b of l) {
      const bb = b.bb; if (x < bb[0] - r || x > bb[2] + r || z < bb[1] - r || z > bb[3] + r) continue;
      const p = b.p, n = p.length / 2; let inside = false, md = 1e18, cx = 0, cz = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const ax = p[2 * j], az = p[2 * j + 1], bx = p[2 * i], bz = p[2 * i + 1];
        if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t, d = (px - x) * (px - x) + (pz - z) * (pz - z);
        if (d < md) { md = d; cx = px; cz = pz; }
      }
      const d = Math.sqrt(md);
      if (!inside && d >= r) continue;
      const pen = inside ? d + r : r - d;
      if (pen > bestPen) {
        bestPen = pen; hit = true;
        let nx = x - cx, nz = z - cz; const nl = Math.hypot(nx, nz);
        if (nl < 1e-4) { nx = x - b.cx; nz = z - b.cz; const q = Math.hypot(nx, nz) || 1; nx /= q; nz /= q; }
        else { nx /= nl; nz /= nl; }
        if (inside) { nx = -nx; nz = -nz; }
        out.nx = nx; out.nz = nz; out.pen = pen; out.b = b;
      }
    }
    return hit ? out : null;
  }
  waterContact(x, z, r, out = {}) {
    if (!this.isWater(x, z) && !(this.isWater(x + r, z) && this.isWater(x - r, z)) && !(this.isWater(x, z + r) && this.isWater(x, z - r))) return null;
    let gx = 0, gz = 0;
    for (let a = 0; a < 8; a++) { const ang = a * Math.PI / 4, dx = Math.cos(ang), dz = Math.sin(ang); if (this.isWater(x + dx * 10, z + dz * 10)) { gx += dx; gz += dz; } }
    const l = Math.hypot(gx, gz);
    if (l < 1e-3) { out.nx = 0; out.nz = 0; out.pen = 0; return null; }
    out.nx = -gx / l; out.nz = -gz / l; out.pen = this.isWater(x, z) ? 1.2 : 0.4; return out;
  }
  boundsContact(x, z, out = {}) {
    const M = 60; let nx = 0, nz = 0, pen = 0;
    if (x < this.x0 + M) { nx = 1; pen = this.x0 + M - x; } else if (x > this.x1 - M) { nx = -1; pen = x - (this.x1 - M); }
    if (z < this.z0 + M) { nz = 1; pen = Math.max(pen, this.z0 + M - z); } else if (z > this.z1 - M) { nz = -1; pen = Math.max(pen, z - (this.z1 - M)); }
    if (!pen) return null;
    const l = Math.hypot(nx, nz); out.nx = nx / l; out.nz = nz / l; out.pen = pen; return out;
  }
}
