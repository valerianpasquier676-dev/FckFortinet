// Modèles articulés (humanoïdes, montures, bélier, catapulte, baliste) + rendu instancié de la foule.
// Chaque pièce (corps, tête, bras, jambes…) est un InstancedMesh : des centaines d'unités = quelques dizaines d'appels de dessin.
import * as THREE from 'three';
import { P, merge, rng } from './util.js';
import { noiseTex } from './tex.js';

const PI = Math.PI;
const Box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const Sph = (r, a = 10, b = 8) => new THREE.SphereGeometry(r, a, b);
const Cyl = (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s);
const Cone = (r, h, s = 8) => new THREE.ConeGeometry(r, h, s);

// ---------------------------------------------------------------- armes (repère local du bras, main en (0,-0.62,0.04))
function weapon(kind, col = 0xc8ccd2, handle = 0x4a3220) {
  const L = [];
  const tilt = -0.45;
  const at = (g) => { g.rotateX(tilt); g.translate(0, -0.62, 0.04); return g; };
  switch (kind) {
    case 'sword':
      L.push(P(Box(0.05, 0.1, 0.05), handle, 0, 0, -0.05), P(Box(0.22, 0.04, 0.06), 0x9a8030, 0, 0, 0.0), P(Box(0.055, 0.08, 0.9), col, 0, 0, 0.5, 0, 0, 0));
      L.forEach(g => at(g));
      // la lame est le long de +z (avant) : Box(w, h, d) avec d = longueur
      break;
    case 'dagger':
      L.push(P(Box(0.04, 0.06, 0.5), col, 0, 0, 0.3), P(Box(0.05, 0.05, 0.14), handle, 0, 0, -0.04)); L.forEach(g => at(g)); break;
    case 'club':
      L.push(P(Cyl(0.05, 0.05, 0.5, 6), handle, 0, 0, 0.2, PI / 2, 0, 0), P(Cyl(0.16, 0.07, 0.55, 8), 0x5a4028, 0, 0, 0.7, PI / 2, 0, 0)); L.push(P(Sph(0.06, 5, 4), 0x9a9a9a, 0.1, 0.1, 0.8), P(Sph(0.06, 5, 4), 0x9a9a9a, -0.1, 0.1, 0.65), P(Sph(0.06, 5, 4), 0x9a9a9a, 0.08, -0.12, 0.9)); L.forEach(g => at(g)); break;
    case 'axe':
      L.push(P(Cyl(0.035, 0.035, 1.0, 6), handle, 0, 0, 0.4, PI / 2, 0, 0), P(Box(0.04, 0.32, 0.26), 0x9aa0a8, 0, 0.1, 0.85), P(Box(0.04, 0.12, 0.16), 0x7a8088, 0, -0.1, 0.8)); L.forEach(g => at(g)); break;
    case 'greataxe':
      L.push(P(Cyl(0.05, 0.05, 1.5, 6), handle, 0, 0, 0.6, PI / 2, 0, 0), P(Box(0.05, 0.6, 0.45), 0x8a9098, 0, 0.1, 1.2), P(Box(0.06, 0.24, 0.12), 0x6a7078, 0, 0.5, 1.05)); L.forEach(g => at(g)); break;
    case 'spear':
      L.push(P(Cyl(0.03, 0.03, 2.4, 6), handle, 0, 0, 0.7, PI / 2, 0, 0), P(Cone(0.07, 0.3, 6), 0xcfd3d8, 0, 0, 1.98, PI / 2, 0, 0)); L.forEach(g => at(g)); break;
    case 'lance':
      L.push(P(Cyl(0.04, 0.05, 3.2, 6), 0xd8d0c0, 0, 0, 1.2, PI / 2, 0, 0), P(Cone(0.08, 0.4, 6), 0xe0e4ea, 0, 0, 2.95, PI / 2, 0, 0), P(Box(0.02, 0.28, 0.5), 0xb02020, 0, 0.12, 2.5)); L.forEach(g => at(g)); break;
    case 'greatclub':
      L.push(P(Cyl(0.08, 0.1, 1.2, 7), handle, 0, 0, 0.5, PI / 2, 0, 0), P(Cyl(0.26, 0.12, 1.0, 9), 0x5c4630, 0, 0, 1.4, PI / 2, 0, 0)); for (let i = 0; i < 6; i++) { const a = i * 1.05; L.push(P(Cone(0.05, 0.16, 5), 0xaaaaaa, Math.cos(a) * 0.24, Math.sin(a) * 0.24, 1.35 + (i % 2) * 0.25, 0, 0, 0)); } L.forEach(g => at(g)); break;
    case 'mace':
      L.push(P(Cyl(0.04, 0.04, 0.7, 6), handle, 0, 0, 0.25, PI / 2, 0, 0), P(Sph(0.13, 7, 6), 0x8a8e96, 0, 0, 0.72)); L.forEach(g => at(g)); break;
    default: break;
  }
  return L;
}
function bowGeo(col = 0x6a4a2a) {
  // arc tenu bras tendu : grand axe selon +z du repère du bras (vertical quand le bras est à l'horizontale), ventre vers -y (l'avant)
  const L = [], seg = 9;
  for (let i = 0; i < seg; i++) {
    const a0 = -1 + ((i + 0.5) / seg) * 2, z0 = a0 * 0.62, y0 = -(0.34 * (1 - a0 * a0) * 0.9 + 0.1);
    L.push(P(Box(0.04, 0.04, 0.2), col, 0, y0, z0, -Math.atan(0.987 * a0), 0, 0));
  }
  L.push(P(Box(0.008, 0.008, 1.3), 0xe8e0d0, 0, 0.02, 0));
  L.forEach(g => { g.translate(0, -0.62, 0.0); });
  return L;
}
function shieldGeo(col, rim = 0x6a6e74, emblem = null) {
  const L = [P(Cyl(0.3, 0.3, 0.05, 14), col, -0.12, -0.38, 0.14, PI / 2, 0.3, 0), P(Cyl(0.32, 0.32, 0.03, 14), rim, -0.12, -0.38, 0.12, PI / 2, 0.3, 0), P(Sph(0.08, 6, 5), 0xb0b4ba, -0.14, -0.38, 0.19)];
  if (emblem) L.push(P(Box(0.08, 0.34, 0.02), emblem, -0.14, -0.38, 0.185, 0, 0.3, 0), P(Box(0.3, 0.08, 0.02), emblem, -0.14, -0.38, 0.185, 0, 0.3, 0));
  return L;
}
function heaterShield(col, emblem) {
  return [P(Box(0.44, 0.58, 0.05), col, -0.14, -0.4, 0.15, 0, 0.25, 0), P(Cone(0.22, 0.26, 4), col, -0.14, -0.78, 0.15, PI, 0.25 + PI / 4, 0, 1, 1, 0.3), P(Box(0.1, 0.5, 0.02), emblem, -0.14, -0.4, 0.18, 0, 0.25, 0), P(Box(0.32, 0.1, 0.02), emblem, -0.14, -0.3, 0.18, 0, 0.25, 0)];
}

// ---------------------------------------------------------------- humanoïde
// o : skin, cloth, armor, boots, helm, bulk, wR (arme droite), wL ('shield'|'bow'|'heater'|null), cape (couleur de tabard), ears, seated, offset
function humanoid(o) {
  const k = o.bulk || 1, sk = o.skin, cl = o.cloth, ar = o.armor || null, bt = o.boots || 0x2a1c12;
  const ox = o.ox || 0, oy = o.oy || 0, oz = o.oz || 0;
  const parts = [];
  const legs = side => merge([
    P(Box(0.17 * k, 0.48, 0.17 * k), cl, 0, -0.26, 0), P(Box(0.15 * k, 0.4, 0.15 * k), o.legs || cl, 0, -0.64, 0.01),
    P(Box(0.18 * k, 0.1, 0.3 * k), bt, 0, -0.85, 0.06), P(Box(0.2 * k, 0.12, 0.17 * k), bt, 0, -0.74, 0)]);
  const bodyL = [
    P(Box(0.46 * k, 0.6, 0.27 * k), cl, 0, 0.3, 0), P(Box(0.48 * k, 0.07, 0.29 * k), 0x3a2a1a, 0, 0.04, 0),
    P(Box(0.1, 0.1, 0.1), 0x9a8030, 0, 0.04, 0.15 * k), P(Box(0.14 * k, 0.1, 0.14 * k), sk, 0, 0.66, 0.0),
  ];
  if (ar) bodyL.push(P(Box(0.5 * k, 0.36, 0.31 * k), ar, 0, 0.43, 0), P(Sph(0.14 * k, 8, 6), ar, 0.3 * k, 0.58, 0), P(Sph(0.14 * k, 8, 6), ar, -0.3 * k, 0.58, 0));
  else bodyL.push(P(Sph(0.11 * k, 6, 5), cl, 0.28 * k, 0.58, 0), P(Sph(0.11 * k, 6, 5), cl, -0.28 * k, 0.58, 0));
  if (o.spikes) for (const s of [-1, 1]) bodyL.push(P(Cone(0.05, 0.22, 5), 0xb8b8b8, s * 0.33 * k, 0.74, 0, 0, 0, -s * 0.5));
  if (o.skirt) bodyL.push(P(Box(0.48 * k, 0.32, 0.3 * k), o.skirt, 0, -0.08, 0));
  if (o.quiver) bodyL.push(P(Cyl(0.06, 0.05, 0.5, 6), 0x5a3a20, 0.12, 0.4, -0.18, 0.3, 0, 0.2), ...[0, 1, 2].map(i => P(Box(0.02, 0.2, 0.02), 0xd8d0b0, 0.1 + i * 0.02, 0.7, -0.2)));
  const headL = [P(Sph(0.16 * (o.headScale || 1), 10, 8), sk, 0, 0.17, 0.02), P(Box(0.05, 0.05, 0.07), sk, 0, 0.14, 0.17 * (o.headScale || 1))];
  const eye = o.eye || 0x111111;
  headL.push(P(Box(0.04, 0.03, 0.02), eye, 0.065, 0.2, 0.15 * (o.headScale || 1)), P(Box(0.04, 0.03, 0.02), eye, -0.065, 0.2, 0.15 * (o.headScale || 1)));
  if (o.tusks) headL.push(P(Cone(0.025, 0.1, 4), 0xe8e0c8, 0.07, 0.07, 0.15, PI, 0, 0), P(Cone(0.025, 0.1, 4), 0xe8e0c8, -0.07, 0.07, 0.15, PI, 0, 0));
  if (o.ears) headL.push(P(Cone(0.07, 0.3, 4), sk, 0.2, 0.2, -0.02, 0, 0, -1.35), P(Cone(0.07, 0.3, 4), sk, -0.2, 0.2, -0.02, 0, 0, 1.35));
  switch (o.helm) {
    case 'kettle': headL.push(P(new THREE.SphereGeometry(0.19, 10, 6, 0, PI * 2, 0, PI / 2), 0x9aa0a8, 0, 0.19, 0.02), P(Cyl(0.24, 0.24, 0.02, 12), 0x8a9098, 0, 0.2, 0.02)); break;
    case 'horned': headL.push(P(new THREE.SphereGeometry(0.19, 10, 6, 0, PI * 2, 0, PI / 2), 0x6a6a66, 0, 0.19, 0.02), P(Cone(0.05, 0.4, 6), 0xe6dcc0, 0.2, 0.3, 0, 0, 0, -0.9), P(Cone(0.05, 0.4, 6), 0xe6dcc0, -0.2, 0.3, 0, 0, 0, 0.9)); break;
    case 'hood': headL.push(P(new THREE.SphereGeometry(0.2, 10, 7, 0, PI * 2, 0, PI * 0.62), o.hoodCol || cl, 0, 0.19, -0.01), P(Cone(0.14, 0.3, 6), o.hoodCol || cl, 0, 0.14, -0.2, -1.2, 0, 0)); break;
    case 'great': headL.push(P(Box(0.34, 0.38, 0.34), 0x9096a0, 0, 0.19, 0.02), P(Box(0.26, 0.04, 0.02), 0x111111, 0, 0.2, 0.19), P(Box(0.04, 0.1, 0.36), o.plume || 0xb02020, 0, 0.44, 0.0)); break;
    case 'crown': headL.push(P(new THREE.SphereGeometry(0.19, 10, 6, 0, PI * 2, 0, PI / 2), 0x4a4a4a, 0, 0.19, 0.02), ...[0, 1, 2, 3, 4].map(i => P(Cone(0.04, 0.16, 4), 0xd8b640, Math.cos(i * 1.256) * 0.17, 0.4, Math.sin(i * 1.256) * 0.17))); break;
    default: break;
  }
  const arm = side => {
    const L = [P(Box(0.12 * k, 0.34, 0.12 * k), o.sleeve || cl, 0, -0.17, 0), P(Box(0.1 * k, 0.32, 0.1 * k), o.forearm || sk, 0, -0.5, 0), P(Sph(0.065 * k, 6, 5), sk, 0, -0.67, 0.02)];
    if (side > 0 && o.wR) L.push(...weapon(o.wR, o.wCol, o.wHandle));
    if (side < 0) {
      if (o.wL === 'shield') L.push(...shieldGeo(o.shield || 0x7a5a30, 0x6a6e74, o.emblem));
      else if (o.wL === 'heater') L.push(...heaterShield(o.shield || 0x2a4a9a, o.emblem || 0xe8c25a));
      else if (o.wL === 'bow') L.push(...bowGeo());
      else if (o.wL === 'torch') L.push(P(Cyl(0.03, 0.03, 0.5, 5), 0x4a3220, 0, 0, 0.1, PI / 2, 0, 0), P(Sph(0.07, 5, 4), 0xff7a1a, 0, 0, 0.4));
    }
    return merge(L);
  };
  const piv = {
    legR: [0.13 * k, 0.9, 0], legL: [-0.13 * k, 0.9, 0], body: [0, 0.9, 0], head: [0, 1.56, 0],
    armR: [(0.3 * k + 0.06), 1.46, 0], armL: [-(0.3 * k + 0.06), 1.46, 0],
  };
  const out = [];
  const push = (name, geo, pv) => out.push({ name, geo, px: pv[0] + ox, py: pv[1] + oy, pz: pv[2] + oz });
  if (!o.seated) { push('legR', legs(1), piv.legR); push('legL', legs(-1), piv.legL); }
  else {
    // jambes repliées dans la selle (fusionnées au corps)
    for (const s of [-1, 1]) bodyL.push(P(Box(0.16 * k, 0.5, 0.17 * k), cl, s * 0.2 * k, -0.08, 0.2, -1.1, 0, s * 0.35), P(Box(0.14 * k, 0.42, 0.15 * k), cl, s * 0.34 * k, -0.28, 0.5, 0.2, 0, s * 0.25), P(Box(0.18, 0.1, 0.28), bt, s * 0.36 * k, -0.5, 0.58));
  }
  push('body', merge(bodyL), piv.body); push('head', merge(headL), piv.head);
  push('armR', arm(1), piv.armR); push('armL', arm(-1), piv.armL);
  if (o.cape) {
    const c = merge([P(Box(0.42 * k, 0.55, 0.03), 0xffffff, 0, 0.36, 0.165 * k), P(Box(0.4 * k, 0.78, 0.03), 0xffffff, 0, 0.3, -0.165 * k)]);
    out.push({ name: 'cape', geo: c, px: piv.body[0] + ox, py: piv.body[1] + oy, pz: piv.body[2] + oz, tint: true });
  }
  return out;
}

// ---------------------------------------------------------------- quadrupède (cheval / loup)
function quad(o) {
  const s = o.s || 1, coat = o.coat, mane = o.mane || 0x2a1c14, parts = [];
  const body = [
    P(Sph(0.5, 12, 9), coat, 0, 1.1 * s, 0, 0, 0, 0, 0.82, 0.78, 1.5), P(Sph(0.4, 10, 8), coat, 0, 1.12 * s, -0.55 * s, 0, 0, 0, 0.9, 0.9, 0.8),
    P(Cyl(0.18, 0.26, 0.85 * s, 8), coat, 0, 1.5 * s, 0.75 * s, 0.9, 0, 0), P(Box(0.22, 0.24, 0.6 * s), coat, 0, 1.78 * s, 1.25 * s, 0.25, 0, 0),
    P(Box(0.15, 0.17, 0.2), coat, 0, 1.63 * s, 1.55 * s, 0.25), P(Cone(0.05, 0.16, 4), coat, 0.09, 2.05 * s, 1.08 * s), P(Cone(0.05, 0.16, 4), coat, -0.09, 2.05 * s, 1.08 * s),
    P(Cone(0.11, 0.8 * s, 6), o.tail || mane, 0, 1.15 * s, -0.95 * s, -2.1, 0, 0),
  ];
  if (o.wolf) { body.length = 0; body.push(P(Sph(0.45, 10, 8), coat, 0, 0.8, 0, 0, 0, 0, 0.75, 0.8, 1.7), P(Sph(0.3, 8, 6), coat, 0, 0.85, 0.65, 0, 0, 0, 1, 1, 1), P(Box(0.22, 0.22, 0.4), coat, 0, 0.88, 1.05), P(Box(0.12, 0.1, 0.25), 0x222222, 0, 0.82, 1.3), P(Cone(0.07, 0.2, 4), coat, 0.1, 1.08, 0.88), P(Cone(0.07, 0.2, 4), coat, -0.1, 1.08, 0.88), P(Cone(0.1, 0.7, 6), coat, 0, 0.8, -0.95, -1.9, 0, 0), P(Box(0.1, 0.1, 0.02), 0xffd040, 0.08, 0.95, 1.2), P(Box(0.1, 0.1, 0.02), 0xffd040, -0.08, 0.95, 1.2)); }
  else {
    for (let i = 0; i < 5; i++) body.push(P(Box(0.05, 0.2, 0.12), mane, 0, (1.72 - i * 0.07) * s, (0.62 + i * 0.12) * s, 0.9, 0, 0));
    if (o.barding) body.push(P(Box(0.9, 0.55, 1.2 * s), o.barding, 0, 1.2 * s, 0, 0, 0, 0, 1, 1, 1), P(Box(0.5, 0.5, 0.18), o.barding, 0, 1.75 * s, 1.1 * s, 0.25, 0, 0), P(Box(0.1, 0.1, 0.1), 0xd8b640, 0, 1.76 * s, 1.37 * s));
    if (o.saddle) body.push(P(Box(0.5, 0.1, 0.55), o.saddle, 0, 1.52 * s, -0.05, 0, 0, 0), P(Box(0.5, 0.18, 0.1), o.saddle, 0, 1.6 * s, -0.36));
  }
  parts.push({ name: 'qbody', geo: merge(body), px: 0, py: 0, pz: 0 });
  const lh = (o.wolf ? 0.6 : 0.95 * s);
  const leg = (fx, fz) => {
    const p = [P(Box(0.16, lh * 0.55, 0.17), coat, 0, -lh * 0.27, 0), P(Box(0.12, lh * 0.5, 0.13), coat, 0, -lh * 0.74, 0.02), P(Box(0.14, 0.1, 0.17), o.hoof || 0x222222, 0, -lh + 0.05, 0.02)];
    return merge(p);
  };
  const hy = o.wolf ? 0.7 : 1.0 * s, hx = o.wolf ? 0.22 : 0.26, hz = o.wolf ? 0.55 : 0.62 * s;
  parts.push({ name: 'legFR', geo: leg(), px: -hx, py: hy, pz: hz }, { name: 'legFL', geo: leg(), px: hx, py: hy, pz: hz },
    { name: 'legBR', geo: leg(), px: -hx, py: hy, pz: -hz }, { name: 'legBL', geo: leg(), px: hx, py: hy, pz: -hz });
  return parts;
}

// ---------------------------------------------------------------- bélier de siège
function ramParts() {
  const wood = 0x6b4a2a, dark = 0x3a2616, iron = 0x555a62, hide = 0x7a5a3a;
  const frame = [
    P(Box(2.2, 0.3, 4.4), wood, 0, 0.75, 0), P(Box(0.2, 1.9, 0.2), dark, 1.0, 1.7, 1.9), P(Box(0.2, 1.9, 0.2), dark, -1.0, 1.7, 1.9), P(Box(0.2, 1.9, 0.2), dark, 1.0, 1.7, -1.9), P(Box(0.2, 1.9, 0.2), dark, -1.0, 1.7, -1.9),
    P(Box(0.25, 0.25, 4.2), dark, 1.0, 2.6, 0), P(Box(0.25, 0.25, 4.2), dark, -1.0, 2.6, 0),
    P(Box(2.5, 0.12, 4.6), hide, 0, 2.78, 0, 0, 0, 0, 1, 1, 1), P(Box(2.5, 0.08, 2.4), 0x8a6a46, 0.0, 3.15, 0, 0, 0, 0.0),
    P(Box(0.1, 0.5, 4.6), hide, 1.2, 2.5, 0, 0, 0, 0.0), P(Box(0.1, 0.5, 4.6), hide, -1.2, 2.5, 0),
    P(Box(0.16, 0.16, 2.0), dark, 0.75, 3.0, 0, 0, 0, -0.6), P(Box(0.16, 0.16, 2.0), dark, -0.75, 3.0, 0, 0, 0, 0.6),
    // équipage visible à l'avant
    P(Sph(0.2, 8, 6), 0x4a6a2a, 0.55, 1.2, 1.7), P(Box(0.4, 0.55, 0.3), 0x5a4a30, 0.55, 0.95, 1.7), P(Sph(0.2, 8, 6), 0x4a6a2a, -0.55, 1.2, -1.7), P(Box(0.4, 0.55, 0.3), 0x5a4a30, -0.55, 0.95, -1.7),
  ];
  // peaux d'animaux et pointes
  for (let i = 0; i < 6; i++) frame.push(P(Cone(0.06, 0.3, 4), 0xcccccc, -1.2 + (i % 2) * 2.4, 2.9 + (i % 3) * 0.1, -1.8 + Math.floor(i / 2) * 1.8, 0, 0, i % 2 ? -1.2 : 1.2));
  const log = merge([P(Cyl(0.3, 0.3, 4.8, 10), 0x5a3c22, 0, 0, 0, PI / 2, 0, 0), P(Cyl(0.34, 0.4, 0.5, 10), iron, 0, 0, 2.5, PI / 2, 0, 0), P(Cone(0.4, 0.7, 8), 0x8a9098, 0, 0, 3.0, PI / 2, 0, 0),
    P(Cyl(0.35, 0.35, 0.12, 10), iron, 0, 0, -1.2, PI / 2, 0, 0), P(Cyl(0.35, 0.35, 0.12, 10), iron, 0, 0, 1.2, PI / 2, 0, 0), P(Cyl(0.03, 0.03, 1.5, 4), iron, 0.4, 0.74, 1.2), P(Cyl(0.03, 0.03, 1.5, 4), iron, -0.4, 0.74, -1.2)]);
  const wheelGeo = () => merge([P(Cyl(0.55, 0.55, 0.18, 14), 0x4a3220, 0, 0, 0, 0, 0, PI / 2), P(Cyl(0.1, 0.1, 0.3, 8), iron, 0, 0, 0, 0, 0, PI / 2), P(Box(0.2, 1.05, 0.08), 0x3a2616, 0, 0, 0), P(Box(0.2, 0.08, 1.05), 0x3a2616, 0, 0, 0), P(Cyl(0.56, 0.56, 0.2, 14, 1), iron, 0, 0, 0, 0, 0, PI / 2, 1, 0.3, 1)]);
  return [
    { name: 'frame', geo: merge(frame), px: 0, py: 0, pz: 0 }, { name: 'log', geo: log, px: 0, py: 1.9, pz: 0.3 },
    { name: 'w0', geo: wheelGeo(), px: 1.25, py: 0.55, pz: 1.5 }, { name: 'w1', geo: wheelGeo(), px: -1.25, py: 0.55, pz: 1.5 },
    { name: 'w2', geo: wheelGeo(), px: 1.25, py: 0.55, pz: -1.5 }, { name: 'w3', geo: wheelGeo(), px: -1.25, py: 0.55, pz: -1.5 },
  ];
}

// ---------------------------------------------------------------- catapulte (joueur artilleur)
function cataParts() {
  const wood = 0x7a5530, dark = 0x4a3220, iron = 0x555a62;
  const base = merge([
    P(Box(2.0, 0.28, 3.4), wood, 0, 0.75, 0), P(Box(0.3, 1.5, 0.3), dark, 0.85, 1.4, 0.3), P(Box(0.3, 1.5, 0.3), dark, -0.85, 1.4, 0.3),
    P(Box(0.25, 0.25, 2.8), dark, 0.85, 2.15, 0, 0.0), P(Box(0.25, 0.25, 2.8), dark, -0.85, 2.15, 0),
    P(Box(1.9, 0.2, 0.2), dark, 0, 2.15, 0.3), P(Box(0.14, 0.14, 2.6), dark, 0.9, 1.0, -0.2, 0, 0, 0), P(Box(0.14, 0.14, 2.6), dark, -0.9, 1.0, -0.2),
    P(Cyl(0.22, 0.22, 1.6, 8), iron, 0, 0.9, -1.3, 0, 0, PI / 2), P(Box(0.1, 0.5, 0.1), iron, 0, 1.15, -1.3), P(Cyl(0.04, 0.04, 2.2, 5), 0x8a6a46, 0, 0.9, -0.2, PI / 2, 0, 0),
  ]);
  const arm = merge([
    P(Box(0.22, 0.22, 4.0), wood, 0, 0, 0.8), P(Box(0.5, 0.2, 0.9), dark, 0, 0.18, 2.6), P(Box(0.1, 0.5, 0.8), dark, 0.2, 0.4, 2.6), P(Box(0.1, 0.5, 0.8), dark, -0.2, 0.4, 2.6),
    P(Sph(0.38, 9, 7), 0x6a6a68, 0, 0.55, 2.7, 0, 0, 0, 1, 0.8, 1), P(Box(0.5, 0.5, 0.5), dark, 0, 0, -1.2), P(Cyl(0.12, 0.12, 1.3, 7), iron, 0, 0, 0, 0, 0, PI / 2),
  ]);
  const wheel = () => merge([P(Cyl(0.7, 0.7, 0.16, 14), 0x4a3220, 0, 0, 0, 0, 0, PI / 2), P(Box(0.18, 1.3, 0.08), dark, 0, 0, 0), P(Box(0.18, 0.08, 1.3), dark, 0, 0, 0), P(Cyl(0.12, 0.12, 0.34, 8), iron, 0, 0, 0, 0, 0, PI / 2)]);
  return [
    { name: 'base', geo: base, px: 0, py: 0, pz: 0 }, { name: 'arm', geo: arm, px: 0, py: 2.15, pz: 0.3 },
    { name: 'w0', geo: wheel(), px: 1.15, py: 0.7, pz: 0.6 }, { name: 'w1', geo: wheel(), px: -1.15, py: 0.7, pz: 0.6 },
  ];
}
function balistParts() {
  const wood = 0x6a4a2a, dark = 0x3a2616, iron = 0x555a62;
  const base = merge([
    P(Box(0.25, 1.0, 0.25), dark, 0, 0.5, 0), P(Box(0.2, 0.2, 2.2), wood, 0, 1.0, 0.3), P(Box(0.7, 0.14, 0.6), dark, 0, 0.94, 0.1),
    P(Box(0.14, 0.7, 0.14), dark, 0.5, 0.35, 0.3, 0, 0, 0.5), P(Box(0.14, 0.7, 0.14), dark, -0.5, 0.35, 0.3, 0, 0, -0.5), P(Box(0.14, 0.7, 0.14), dark, 0, 0.35, -0.5, -0.5, 0, 0),
  ]);
  const bow = merge([P(Box(2.4, 0.12, 0.14), wood, 0, 1.15, 1.05), P(Box(0.1, 0.1, 0.7), iron, 1.2, 1.15, 1.1, 0, 0.5, 0), P(Box(0.1, 0.1, 0.7), iron, -1.2, 1.15, 1.1, 0, -0.5, 0), P(Box(0.02, 0.02, 2.5), 0xe8e0d0, 0, 1.15, 0.6, 0, 1.45, 0)]);
  const bolt = merge([P(Box(0.06, 0.06, 1.6), 0x6a4a2a, 0, 1.2, 0.9), P(Cone(0.1, 0.3, 5), 0xc8ccd2, 0, 1.2, 1.85, PI / 2, 0, 0), P(Box(0.02, 0.2, 0.3), 0xd0d0c0, 0, 1.2, 0.2)]);
  return [{ name: 'base', geo: base, px: 0, py: 0, pz: 0 }, { name: 'bow', geo: bow, px: 0, py: 0, pz: 0 }, { name: 'bolt', geo: bolt, px: 0, py: 0, pz: 0 }];
}

// ---------------------------------------------------------------- animation
const set = (o, k, rx = 0, ry = 0, rz = 0, ox = 0, oy = 0, oz = 0) => { const b = k * 6; o[b] = rx; o[b + 1] = ry; o[b + 2] = rz; o[b + 3] = ox; o[b + 4] = oy; o[b + 5] = oz; };
function atkArm(a) {
  if (a < 0) return 0;
  if (a < 0.35) return -2.6 * (a / 0.35);
  if (a < 0.55) return -2.6 + 3.2 * ((a - 0.35) / 0.2);
  return 0.6 * (1 - (a - 0.55) / 0.45);
}
// kind : 'melee' | 'bow' | 'lance' | 'cata' | 'balist'
function poseHuman(S, o, I, kind, hunch = 0) {
  const sw = Math.sin(S.w) * S.sp, bob = Math.abs(Math.cos(S.w)) * 0.07 * S.sp + Math.sin(S.t * 2.2 + S.id) * 0.012;
  const a = S.a;
  let armR = -sw * 0.8, armL = sw * 0.8, bodyX = hunch, armRz = 0, armLz = 0, dr = 0;
  if (kind === 'melee') {
    if (a >= 0) { armR = atkArm(a); bodyX += a > 0.35 && a < 0.6 ? 0.3 : 0; armL = -0.3; }
  } else if (kind === 'bow') {
    armL = -1.5; armR = -1.5; armRz = 0.1;
    if (a >= 0) dr = a < 0.5 ? a / 0.5 : Math.max(0, 1 - (a - 0.5) / 0.15);
    else dr = 0.2;
  } else if (kind === 'lance') {
    armR = -0.05; armL = -0.5; if (a >= 0) dr = -Math.sin(a * PI) * 2.9;
  } else if (kind === 'cata') { armR = armL = -1.1 + Math.sin(S.t * 3) * 0.1 * S.sp; }
  else if (kind === 'balist') { armR = armL = -1.0; }
  if (I.legR !== undefined) { set(o, I.legR, sw * 0.95); set(o, I.legL, -sw * 0.95); }
  set(o, I.body, bodyX, 0, 0, 0, bob);
  set(o, I.head, -bodyX * 0.5 + (kind === 'bow' ? 0 : 0), 0, 0, 0, bob);
  set(o, I.armR, armR, 0, armRz, 0, bob, -dr * 0.28);
  set(o, I.armL, armL, 0, armLz, 0, bob);
  if (I.cape !== undefined) set(o, I.cape, bodyX + sw * 0.15, 0, 0, 0, bob);
}
function poseQuad(S, o, I, run = 1) {
  const sw = Math.sin(S.w) * S.sp, sw2 = Math.sin(S.w + PI) * S.sp, amp = 0.9 * run;
  set(o, I.legFR, sw * amp); set(o, I.legBL, sw * amp); set(o, I.legFL, sw2 * amp); set(o, I.legBR, sw2 * amp);
  set(o, I.qbody, Math.sin(S.w * 2) * 0.04 * S.sp, 0, 0, 0, Math.abs(Math.cos(S.w)) * 0.1 * S.sp);
}

// ---------------------------------------------------------------- définition des rigs
const COL = { skinG: 0x5e8c3a, skinO: 0x56703a, skinOD: 0x4a5e34, skinH: 0xd0a074, skinGiant: 0x7d7a68 };
function mkRig(name, parts, pose, cap, opts = {}) {
  const I = {}; parts.forEach((p, i) => { I[p.name] = i; });
  return { name, parts, I, pose: (S, out) => pose(S, out, I), cap, scale: opts.scale || 1, tintParts: parts.map(p => !!p.tint), shadow: opts.shadow !== false, wr: opts.wr || 1 };
}
const H = (S, o, I, kind, h) => poseHuman(S, o, I, kind, h);

export function buildRigs() {
  const R = {};
  R.gob = mkRig('gob', humanoid({ skin: COL.skinG, cloth: 0x6a4a2a, boots: 0x2a1a10, helm: 'none', ears: true, headScale: 1.25, wR: 'dagger', bulk: 0.9, eye: 0xffe040 }), (S, o, I) => H(S, o, I, 'melee', 0.25), 420, { scale: 0.82 });
  R.orc = mkRig('orc', humanoid({ skin: COL.skinO, cloth: 0x4a3a2c, armor: 0x5a5e66, boots: 0x2a1c12, helm: 'horned', tusks: true, wR: 'axe', bulk: 1.28, spikes: true, eye: 0xff3030 }), (S, o, I) => H(S, o, I, 'melee', 0.2), 340, { scale: 1.12 });
  R.oarch = mkRig('oarch', humanoid({ skin: COL.skinO, cloth: 0x3a3028, boots: 0x2a1c12, helm: 'hood', hoodCol: 0x40382c, wL: 'bow', quiver: true, bulk: 1.0, tusks: true, eye: 0xff3030 }), (S, o, I) => H(S, o, I, 'bow', 0.1), 200, { scale: 1.0 });
  const wolf = quad({ wolf: true, coat: 0x4a4a4e, s: 1 });
  const rider = humanoid({ skin: COL.skinO, cloth: 0x4a3a2c, armor: 0x5a3030, helm: 'horned', tusks: true, wR: 'spear', seated: true, bulk: 1.1, oy: 0.25, oz: -0.05, eye: 0xff3030 });
  R.cav = mkRig('cav', wolf.concat(rider), (S, o, I) => { poseQuad(S, o, I, 1.1); H(S, o, I, 'lance', 0); const bob = Math.abs(Math.cos(S.w)) * 0.1 * S.sp; for (const k of ['qbody', 'body', 'head', 'armR', 'armL']) o[I[k] * 6 + 4] += bob * (k === 'qbody' ? 0 : 1); }, 130, { scale: 1.1 });
  R.ram = mkRig('ram', ramParts(), (S, o, I) => {
    const sp = S.sp; set(o, I.frame, 0, 0, Math.sin(S.w * 2) * 0.01 * sp, 0, 0, 0);
    const sw = S.a >= 0 ? Math.sin(Math.min(1, S.a * 1.2) * PI) : 0;
    set(o, I.log, 0, 0, 0, 0, Math.sin(S.w * 1.3) * 0.03 * sp, -0.5 + sw * 1.6 - sp * 0.2 * Math.sin(S.w * 2));
    for (const k of ['w0', 'w1', 'w2', 'w3']) set(o, I[k], S.w * 0.55);
  }, 50, { scale: 1.0 });
  R.chief = mkRig('chief', humanoid({ skin: 0x4a5a34, cloth: 0x3a2a24, armor: 0x44454a, boots: 0x201510, helm: 'horned', tusks: true, wR: 'greataxe', wL: 'shield', shield: 0x4a2a20, emblem: 0xb03030, bulk: 1.5, spikes: true, eye: 0xff4020, headScale: 1.1 }), (S, o, I) => H(S, o, I, 'melee', 0.25), 14, { scale: 1.95 });
  R.giant = mkRig('giant', humanoid({ skin: COL.skinGiant, cloth: 0x4a3a28, armor: null, boots: 0x3a2a1c, helm: 'none', wR: 'greatclub', bulk: 1.65, skirt: 0x4a3a28, tusks: true, eye: 0xffe070, headScale: 0.85, forearm: 0x7d7a68, sleeve: 0x7d7a68 }), (S, o, I) => H(S, o, I, 'melee', 0.3), 8, { scale: 4.4 });
  // alliés
  R.sold = mkRig('sold', humanoid({ skin: COL.skinH, cloth: 0x3c5ea8, armor: 0x7c8590, boots: 0x2a1c12, helm: 'kettle', wR: 'sword', wL: 'heater', shield: 0x2c4a9a, emblem: 0xe8c25a, bulk: 1.05, cape: true }), (S, o, I) => H(S, o, I, 'melee', 0.05), 70, { scale: 1.0 });
  R.sarch = mkRig('sarch', humanoid({ skin: COL.skinH, cloth: 0x3a6a42, armor: 0x5a4a30, boots: 0x2a1c12, helm: 'hood', hoodCol: 0x2d5535, wL: 'bow', quiver: true, bulk: 1.0, cape: true }), (S, o, I) => H(S, o, I, 'bow', 0), 70, { scale: 1.0 });
  const horse = quad({ coat: 0xd8d4cc, barding: 0x3c5ea8, saddle: 0x6a2a2a, mane: 0xe8e4dc, tail: 0xe8e4dc, s: 1 });
  const knightR = humanoid({ skin: COL.skinH, cloth: 0x3c5ea8, armor: 0xb8bcc4, helm: 'great', plume: 0x3c5ea8, wR: 'lance', wL: 'heater', shield: 0x3c5ea8, emblem: 0xe8c25a, seated: true, bulk: 1.15, oy: 0.68, oz: -0.05, cape: true, legs: 0xb8bcc4, forearm: 0xb8bcc4 });
  R.knight = mkRig('knight', horse.concat(knightR), (S, o, I) => { poseQuad(S, o, I, 1.0); H(S, o, I, 'lance', 0); const bob = Math.abs(Math.cos(S.w)) * 0.1 * S.sp; for (const k of ['body', 'head', 'armR', 'armL', 'cape']) o[I[k] * 6 + 4] += bob; }, 40, { scale: 1.12 });
  // joueurs (5 rôles)
  R.p0 = mkRig('p0', humanoid({ skin: COL.skinH, cloth: 0x4a5a3a, armor: 0x6a4a2a, boots: 0x2a1c12, helm: 'hood', hoodCol: 0x365028, wL: 'bow', quiver: true, bulk: 1.05, cape: true }), (S, o, I) => H(S, o, I, 'bow', 0), 8, { scale: 1.05 });
  R.p1 = mkRig('p1', humanoid({ skin: COL.skinH, cloth: 0x5a5e6a, armor: 0xaab0ba, boots: 0x2a1c12, helm: 'great', plume: 0xc03030, wR: 'sword', wL: 'heater', shield: 0x5a2020, emblem: 0xe8c25a, bulk: 1.15, cape: true, legs: 0x8a909a, forearm: 0xaab0ba }), (S, o, I) => H(S, o, I, 'melee', 0.04), 8, { scale: 1.08 });
  const hp = quad({ coat: 0x6a4428, saddle: 0x7a1c1c, barding: 0x4a4e58, s: 1 });
  const hr = humanoid({ skin: COL.skinH, cloth: 0x5a5e6a, armor: 0xaab0ba, helm: 'great', plume: 0xe8c25a, wR: 'lance', wL: 'heater', shield: 0x5a2020, emblem: 0xe8c25a, seated: true, bulk: 1.12, oy: 0.68, oz: -0.05, cape: true, legs: 0x8a909a, forearm: 0xaab0ba });
  R.p2 = mkRig('p2', hp.concat(hr), (S, o, I) => { poseQuad(S, o, I, 1.0); H(S, o, I, 'lance', 0); const bob = Math.abs(Math.cos(S.w)) * 0.1 * S.sp; for (const k of ['body', 'head', 'armR', 'armL', 'cape']) o[I[k] * 6 + 4] += bob; }, 8, { scale: 1.1 });
  const op = humanoid({ skin: COL.skinH, cloth: 0x6a5a3a, armor: 0x7a6040, helm: 'kettle', bulk: 1.05, cape: true, ox: 1.7, oz: -0.3 });
  R.p3 = mkRig('p3', cataParts().concat(op), (S, o, I) => {
    set(o, I.base, 0, 0, 0, 0, Math.sin(S.w * 2) * 0.01 * S.sp, 0);
    set(o, I.w0, S.w * 0.4); set(o, I.w1, S.w * 0.4);
    set(o, I.arm, S.armAng === undefined ? 0.9 : S.armAng, 0, 0, 0, 0, 0);
    H(S, o, I, 'cata', 0);
  }, 8, { scale: 1.0 });
  const op2 = humanoid({ skin: COL.skinH, cloth: 0x4a5a3a, armor: 0x7a6040, helm: 'kettle', bulk: 1.05, cape: true, oz: -0.9 });
  R.p4 = mkRig('p4', balistParts().concat(op2), (S, o, I) => {
    set(o, I.base, 0, 0, 0); set(o, I.bow, 0, 0, 0, 0, 0, S.a >= 0 ? -0.3 * Math.min(1, S.a * 2) : 0);
    set(o, I.bolt, 0, 0, 0, 0, S.ready ? 0 : -50, S.a >= 0 ? 0.4 : 0);
    H(S, o, I, 'balist', 0);
  }, 8, { scale: 1.0 });
  // machines seules (sans servant) : catapulte / baliste du rempart et machine de l'artilleur
  R.cata_m = mkRig('cata_m', cataParts(), (S, o, I) => {
    set(o, I.base, 0, 0, 0); set(o, I.w0, S.w * 0.4); set(o, I.w1, S.w * 0.4);
    set(o, I.arm, S.armAng === undefined ? 0.9 : S.armAng, 0, 0, 0, 0, 0);
  }, 16, { scale: 1.0 });
  R.bal_m = mkRig('bal_m', balistParts(), (S, o, I) => {
    set(o, I.base, 0, 0, 0); set(o, I.bow, 0, 0, 0, 0, 0, S.a >= 0 ? -0.3 * Math.min(1, S.a * 2) : 0);
    set(o, I.bolt, 0, 0, 0, 0, S.ready ? 0 : -50, S.a >= 0 ? 0.4 : 0);
  }, 16, { scale: 1.0 });
  return R;
}

// ---------------------------------------------------------------- rendu instancié
export class UnitRenderer {
  constructor(scene, Q) {
    this.rigs = buildRigs();
    this.scene = scene;
    const noise = noiseTex(128, 9, 170, 255);
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.18, bumpMap: noise, bumpScale: 0.5 });
    this.mats = this.mat;
    const m4 = new THREE.Matrix4();
    for (const rig of Object.values(this.rigs)) {
      rig.meshes = rig.parts.map(p => {
        const im = new THREE.InstancedMesh(p.geo, this.mat, rig.cap);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.count = 0; im.frustumCulled = false; im.castShadow = rig.shadow && Q.unitShadow; im.receiveShadow = true;
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(rig.cap * 3).fill(1), 3);
        im.instanceColor.setUsage(THREE.DynamicDrawUsage);
        scene.add(im);
        return im;
      });
      rig.n = 0; rig.out = new Float32Array(rig.parts.length * 6);
    }
    this.B = new THREE.Matrix4(); this.L = new THREE.Matrix4(); this.M = new THREE.Matrix4(); this.E = new THREE.Euler(); this.X = new THREE.Matrix4(); this.V = new THREE.Vector3();
  }
  setShadows(on) { for (const r of Object.values(this.rigs)) for (const m of r.meshes) m.castShadow = on && r.shadow; }
  begin() { for (const r of Object.values(this.rigs)) r.n = 0; }
  // S : état d'animation ; tint : couleur de tabard (pièces teintées) ; flash : 0..1 coup reçu
  add(name, x, y, z, rot, S, scaleMul, tint, flash) {
    const rig = this.rigs[name];
    if (!rig || rig.n >= rig.cap) return;
    const idx = rig.n++;
    const B = this.B, L = this.L, M = this.M, E = this.E;
    const sc = rig.scale * (scaleMul === undefined ? 1 : scaleMul);
    B.makeRotationY(rot);
    if (S.d > 0) {                              // mort : bascule en arrière puis s'enfonce
      const fall = Math.min(1, S.d * 4);
      const e = fall * fall * (3 - 2 * fall);
      this.X.makeRotationX(-1.45 * e); B.multiply(this.X);
      y -= Math.max(0, S.d - 0.55) * 2.2 * sc;
    }
    B.scale(this.V.set(sc, sc, sc));
    B.setPosition(x, y, z);
    rig.pose(S, rig.out);
    const o = rig.out, fl = flash || 0;
    for (let k = 0; k < rig.parts.length; k++) {
      const p = rig.parts[k], b = k * 6;
      E.set(o[b], o[b + 1], o[b + 2]);
      L.makeRotationFromEuler(E);
      L.setPosition(p.px + o[b + 3], p.py + o[b + 4], p.pz + o[b + 5]);
      M.multiplyMatrices(B, L);
      const im = rig.meshes[k];
      im.setMatrixAt(idx, M);
      const col = im.instanceColor.array, c = idx * 3;
      if (p.tint && tint) { col[c] = tint.r + fl; col[c + 1] = tint.g + fl; col[c + 2] = tint.b + fl; }
      else { const v = 1 + fl * 1.4; col[c] = col[c + 1] = col[c + 2] = v * (S.v || 1); }
    }
  }
  end() {
    for (const r of Object.values(this.rigs)) {
      r.meshes.forEach(im => { im.count = r.n; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.visible = r.n > 0; });
    }
  }
}
