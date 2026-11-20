// Transforme les données brutes OpenStreetMap (data/osm-raw.json) en carte de jeu (public/data/map.json).
// Repère de jeu : X = est (tourné), Z = sud, Y = haut. L'avenue de Verdun est alignée sur l'axe Z.
import fs from 'fs';
const d = JSON.parse(fs.readFileSync(new URL('../data/osm-raw.json', import.meta.url), 'utf8'));
const LAT = 46.18603, LON = 6.24335, kx = 111320 * Math.cos(LAT * Math.PI / 180), ky = 110574;
const ROT = 21.2, th = ROT * Math.PI / 180, s = Math.sin(th), c = Math.cos(th);
const T = (g) => { const x = (g.lon - LON) * kx, y = (g.lat - LAT) * ky; const a = x * c - y * s, b = x * s + y * c; return [+(a + 24).toFixed(1), +(-(b + 17)).toFixed(1)]; };
const ZONE = { x0: -46, x1: 26, z0: -62, z1: 46 };
const M = 110; // marge pour la skyline visible
const near = (p) => p[0] > ZONE.x0 - M && p[0] < ZONE.x1 + M && p[1] > ZONE.z0 - M && p[1] < ZONE.z1 + M;
const out = { meta: {}, zone: ZONE, buildings: [], roads: [], areas: [], trees: [], props: [] };
const W = { tertiary: 8, residential: 6, service: 3.5, footway: 2, pedestrian: 4, steps: 2, path: 1.5, track: 2 };
for (const e of d.elements) {
  const t = e.tags || {};
  if (e.type === 'node') {
    const p = T(e); if (!near(p)) continue;
    if (t.natural === 'tree') out.trees.push(p);
    else if (t.amenity === 'bench') out.props.push({ k: 'bench', p });
    else if (t.amenity === 'waste_basket') out.props.push({ k: 'bin', p });
    else if (t.amenity === 'bicycle_parking') out.props.push({ k: 'bike', p });
    else if (t.amenity === 'recycling') out.props.push({ k: 'recycling', p });
    else if (t.amenity === 'vending_machine') out.props.push({ k: 'vending', p });
    continue;
  }
  if (!e.geometry) continue;
  const pts = e.geometry.map(T);
  if (!pts.some(near)) continue;
  if (t.building) {
    const lv = parseInt(t['building:levels'] || '0') || ({ apartments: 5, public: 2, commercial: 2, office: 2, roof: 1 }[t.building] || 2);
    out.buildings.push({ id: e.id, name: t.name || '', kind: t.building, levels: lv, poly: pts });
  } else if (t.highway) {
    out.roads.push({ cls: t.highway, name: t.name || '', w: W[t.highway] || 2, pts });
  } else if (t.amenity === 'parking') out.areas.push({ kind: 'parking', poly: pts });
  else if (t.leisure === 'park' || t.leisure === 'dog_park' || t.landuse === 'grass') out.areas.push({ kind: 'park', poly: pts });
  else if (t.leisure === 'pitch') out.areas.push({ kind: 'pitch', poly: pts });
  else if (t.leisure === 'playground') out.areas.push({ kind: 'playground', poly: pts });
}
out.meta = {
  titre: 'Reconstitution du quartier du H Burger, Annemasse (Haute-Savoie)',
  adresse: "21 avenue de Verdun, 74100 Annemasse (Centre commercial du Perrier) — adresse publique relevée dans un annuaire, non vérifiée sur place",
  centre: { lat: LAT, lon: LON }, rotationDeg: ROT,
  source: 'Données © OpenStreetMap contributors, licence ODbL 1.0 — https://www.openstreetmap.org/copyright',
  note: "Empreintes de bâtiments, routes, arbres et mobilier : OpenStreetMap (Overpass API, " + (d.osm3s?.timestamp_osm_base || '') + "). Intérieurs, façades, véhicules et agencement du H Burger : inventés (reconstitution inspirée, pas une copie).",
};
fs.mkdirSync(new URL('../public/data/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../public/data/map.json', import.meta.url), JSON.stringify(out));
console.log('map.json :', out.buildings.length, 'bâtiments,', out.roads.length, 'routes,', out.trees.length, 'arbres,', out.props.length, 'objets,', out.areas.length, 'zones');
