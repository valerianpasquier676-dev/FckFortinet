'use strict';
// Télécharge les données OpenStreetMap (API Overpass) dans tools/raw/. À lancer UNE fois (Internet requis) :
//   node tools/fetch-osm.js [--force]
// Le jeu lui-même n'a pas besoin d'Internet : il lit public/data/*.json produit par build-map.js.
// Données © les contributeurs d'OpenStreetMap, licence ODbL.
const fs = require('fs'), path = require('path');
const { BBOX } = require('./geo');
const B = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
const QUERIES = {
  roads: `way["highway"]["highway"!~"^(footway|path|steps|cycleway|track|bridleway|corridor|elevator|proposed|construction|platform|raceway|bus_stop)$"](${B});out geom tags;`,
  buildings: `(way["building"](${B});relation["building"](${B}););out geom tags;`,
  water: `(way["natural"="water"](${B});relation["natural"="water"](${B});way["waterway"~"river|canal|stream|riverbank"](${B});way["water"](${B}););out geom tags;`,
  land: `(way["landuse"~"forest|grass|meadow|farmland|recreation_ground|village_green|orchard|vineyard|cemetery"](${B});way["natural"~"wood|scrub|grassland|beach"](${B});way["leisure"~"park|garden|pitch|playground|golf_course"](${B}););out geom tags;`,
  rels: `(relation["natural"="water"](${B});relation["landuse"~"forest|grass|meadow|recreation_ground"](${B});relation["leisure"~"park|garden"](${B});relation["natural"="wood"](${B}););out geom;`,
  trees: `node["natural"="tree"](${B});out;`,
  poi2: `(nwr["historic"~"castle|monument|church"](${B});nwr["tourism"~"attraction|museum|viewpoint|hotel"]["name"](${B});nwr["amenity"~"townhall|place_of_worship|theatre|university|college"]["name"](${B});nwr["leisure"~"stadium|sports_centre|swimming_pool|marina|beach_resort"]["name"](${B});nwr["place"~"suburb|quarter|neighbourhood|village"]["name"](${B});nwr["railway"="station"](${B}););out center tags;`,
};
const force = process.argv.includes('--force');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  fs.mkdirSync(path.join(__dirname, 'raw'), { recursive: true });
  for (const [name, q] of Object.entries(QUERIES)) {
    const file = path.join(__dirname, 'raw', name + '.json');
    if (!force && fs.existsSync(file) && fs.statSync(file).size > 2000) { console.log('déjà présent :', name); continue; }
    for (let t = 0, wait = 8000; t < 8; t++, wait *= 1.6) {
      const r = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST', headers: { 'User-Agent': 'annecy-drive-student/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent('[out:json][timeout:120];' + q),
      });
      const txt = await r.text();
      if (r.ok && txt.startsWith('{') && !txt.includes('"remark"')) { fs.writeFileSync(file, txt); console.log('ok', name, (txt.length / 1e6).toFixed(1), 'Mo'); break; }
      console.log(name, 'HTTP', r.status, '- nouvel essai dans', Math.round(wait / 1000), 's'); await sleep(wait);
    }
    await sleep(3000);
  }
})();
