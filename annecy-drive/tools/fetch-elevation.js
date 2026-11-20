'use strict';
// Télécharge une grille d'altitudes (EU-DEM 25 m via OpenTopoData) -> tools/raw/elev.json
const fs = require('fs'), path = require('path');
const { BBOX, toLL, toXZ } = require('./geo');
const STEP = 100; // m
const [x0, z0] = toXZ(BBOX.n, BBOX.w), [x1, z1] = toXZ(BBOX.s, BBOX.e);
const nx = Math.floor((x1 - x0) / STEP) + 1, nz = Math.floor((z1 - z0) / STEP) + 1;
const pts = [];
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) pts.push(toLL(x0 + i * STEP, z0 + j * STEP));
const out = new Array(pts.length).fill(null);
(async () => {
  for (let k = 0; k < pts.length; k += 100) {
    const chunk = pts.slice(k, k + 100);
    const loc = chunk.map(p => p[0].toFixed(6) + ',' + p[1].toFixed(6)).join('|');
    for (let t = 0; t < 6; t++) {
      try {
        const r = await fetch('https://api.opentopodata.org/v1/eudem25m?interpolation=bilinear&locations=' + loc, { headers: { 'User-Agent': 'annecy-drive-student/1.0' } });
        const j = await r.json();
        if (j.status === 'OK') { j.results.forEach((e, i) => out[k + i] = e.elevation); break; }
        console.log('retry', k, j.error || j.status);
      } catch (e) { console.log('retry', k, e.message); }
      await new Promise(r => setTimeout(r, 3000));
    }
    console.log(k + chunk.length, '/', pts.length);
    await new Promise(r => setTimeout(r, 1200));
  }
  fs.writeFileSync(path.join(__dirname, 'raw', 'elev.json'), JSON.stringify({ x0, z0, step: STEP, nx, nz, h: out }));
  console.log('ok', nx, nz, 'nulls:', out.filter(v => v == null).length);
})();
