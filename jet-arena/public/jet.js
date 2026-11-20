// Avions et missiles modélisés procéduralement. Nez vers -Z, haut +Y, droite +X. Échelle : mètres.
import * as THREE from 'three';

function extrudeFlat(points, thickness) {
  const sh = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: thickness, bevelEnabled: false });
  g.rotateX(Math.PI / 2);          // (x,y,z) -> (x,-z,y) : y de la forme devient z (longitudinal)
  g.translate(0, thickness / 2, 0);
  return g;
}

let shared = null;
function materials() {
  if (shared) return shared;
  shared = {
    hull: new THREE.MeshStandardMaterial({ color: 0x8a929a, metalness: 0.75, roughness: 0.3 }),
    belly: new THREE.MeshStandardMaterial({ color: 0x6d747b, metalness: 0.7, roughness: 0.38 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1f2328, metalness: 0.6, roughness: 0.5 }),
    radome: new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.2, roughness: 0.5 }),
    canopy: new THREE.MeshPhysicalMaterial({ color: 0x0a1829, metalness: 0.9, roughness: 0.03, transparent: true, opacity: 0.82, envMapIntensity: 1.8, clearcoat: 1 }),
    tub: new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.9 }),
    helmet: new THREE.MeshStandardMaterial({ color: 0xe6e6e0, roughness: 0.4 }),
    flame: new THREE.MeshBasicMaterial({ color: 0xff8f30, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    flameCore: new THREE.MeshBasicMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    msl: new THREE.MeshStandardMaterial({ color: 0xe9edf0, metalness: 0.3, roughness: 0.4 }),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.35, 0.1), toneMapped: false }),
    navR: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.2), toneMapped: false }),
    navG: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 4, 0.3), toneMapped: false }),
  };
  return shared;
}

let geos = null;
function geometries() {
  if (geos) return geos;
  // fuselage (révolution autour de Y puis couché sur -Z)
  const prof = [[0.01, -9.2], [0.55, -8.8], [0.95, -7], [1.35, -3.5], [1.5, 0], [1.4, 3], [1.05, 5.5], [0.62, 7.6], [0.34, 9.0], [0.18, 10.0]];
  const fus = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 32);
  fus.rotateX(-Math.PI / 2); fus.scale(1, 0.82, 1);
  const radome = new THREE.ConeGeometry(0.42, 2.6, 20); radome.rotateX(-Math.PI / 2); radome.translate(0, 0, -10.9);
  const pitot = new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6); pitot.rotateX(Math.PI / 2); pitot.translate(0, 0, -13);
  const wing = extrudeFlat([[0.8, -2.6], [8.4, 3.6], [8.4, 5.6], [0.8, 5.8]], 0.34);
  const slat = extrudeFlat([[1.2, -2.3], [8.3, 3.3], [8.2, 3.9], [1.1, -1.7]], 0.4);
  const flap = extrudeFlat([[1.0, 5.0], [7.6, 4.9], [7.6, 5.6], [1.0, 5.8]], 0.4);
  const tailplane = extrudeFlat([[0.7, 5.2], [4.4, 7.6], [4.4, 8.9], [0.7, 8.9]], 0.24);
  const fin = new THREE.ExtrudeGeometry(new THREE.Shape([[1.4, 0], [-1.6, 3.4], [-3.2, 3.4], [-3.0, 0]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.22, bevelEnabled: false });
  fin.rotateY(Math.PI / 2); fin.translate(-0.11, 0, 0);
  const canopy = new THREE.SphereGeometry(1, 24, 16); canopy.scale(0.78, 0.62, 2.9);
  const tub = new THREE.BoxGeometry(1.1, 0.5, 3.2);
  const helmet = new THREE.SphereGeometry(0.3, 10, 8);
  const frame = new THREE.BoxGeometry(0.08, 0.08, 5.6);
  const frameX = new THREE.BoxGeometry(1.5, 0.08, 0.1);
  const intake = new THREE.BoxGeometry(0.9, 1.0, 3.4);
  const lip = new THREE.BoxGeometry(0.95, 1.05, 0.25);
  const nozzle = new THREE.CylinderGeometry(0.72, 0.6, 1.8, 18, 1, true); nozzle.rotateX(Math.PI / 2);
  const nozzleIn = new THREE.CylinderGeometry(0.45, 0.45, 0.2, 14); nozzleIn.rotateX(Math.PI / 2);
  // cône de flamme : base en z=0, pointe vers +Z (arrière)
  const flame = new THREE.ConeGeometry(0.65, 1, 14, 1, true); flame.rotateX(-Math.PI / 2); flame.rotateY(Math.PI); flame.translate(0, 0, 0.5);
  const pylon = new THREE.BoxGeometry(0.25, 0.35, 1.6);
  const mslBody = new THREE.CylinderGeometry(0.16, 0.16, 3.2, 10); mslBody.rotateX(Math.PI / 2);
  const mslNose = new THREE.ConeGeometry(0.16, 0.7, 10); mslNose.rotateX(-Math.PI / 2); mslNose.translate(0, 0, -1.95);
  const mslFin = new THREE.BoxGeometry(0.9, 0.02, 0.45);
  const tip = new THREE.BoxGeometry(0.5, 0.45, 2.1);
  const light = new THREE.SphereGeometry(0.16, 6, 5);
  geos = { fus, radome, pitot, wing, slat, flap, tailplane, fin, canopy, tub, helmet, frame, frameX, intake, lip, nozzle, nozzleIn, flame, pylon, mslBody, mslNose, mslFin, tip, light };
  return geos;
}

export function createJet(colorHex) {
  const m = materials(), g = geometries();
  const accent = new THREE.MeshStandardMaterial({ color: colorHex, metalness: 0.4, roughness: 0.35 });
  const group = new THREE.Group();
  const body = new THREE.Group(); group.add(body);
  const add = (geo, mat, x = 0, y = 0, z = 0, sx = 1) => {
    const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); mesh.scale.x = sx;
    mesh.castShadow = true; body.add(mesh); return mesh;
  };
  add(g.fus, m.hull);
  add(g.radome, m.radome); add(g.pitot, m.dark);
  for (const s of [1, -1]) {
    add(g.wing, m.hull, 0, -0.15, 0, s);
    add(g.slat, accent, 0, -0.1, 0, s);        // bord d'attaque coloré
    add(g.flap, m.belly, 0, -0.14, 0, s);
    add(g.tailplane, m.hull, 0, 0, 0, s);
    const f = add(g.fin, accent, s * 1.5, 0.55, 6.2); f.rotation.z = -s * 0.22;
    add(g.intake, m.dark, s * 1.45, -0.25, -1.2); add(g.lip, m.belly, s * 1.45, -0.25, -2.9);
    add(g.pylon, m.dark, s * 4.3, -0.55, 1.2);
    const ml = add(g.mslBody, m.msl, s * 4.3, -0.8, 1.2); ml.scale.set(0.8, 0.8, 0.85);
    const mn = add(g.mslNose, m.msl, s * 4.3, -0.8, 1.2); mn.scale.set(0.8, 0.8, 0.85);
    add(g.tip, accent, s * 8.2, -0.12, 4.6);
    add(g.nozzle, m.dark, s * 0.9, 0, 9.3); add(g.nozzleIn, m.glow, s * 0.9, 0, 8.5);
    add(g.frame, m.dark, s * 0.78, 1.28, -3.3);
  }
  add(g.canopy, m.canopy, 0, 0.95, -3.4);
  add(g.tub, m.tub, 0, 0.85, -3.2); add(g.helmet, m.helmet, 0, 1.15, -3.0);
  add(g.frameX, m.dark, 0, 1.45, -2.2); add(g.frameX, m.dark, 0, 1.4, -4.4);
  // feux de navigation
  const lr = new THREE.Mesh(g.light, m.navR); lr.position.set(-8.5, -0.1, 5.5); body.add(lr);
  const lg = new THREE.Mesh(g.light, m.navG); lg.position.set(8.5, -0.1, 5.5); body.add(lg);

  // post-combustion : deux tuyères
  const flames = [], cores = [];
  for (const s of [1, -1]) {
    const flame = new THREE.Mesh(g.flame, m.flame); flame.position.set(s * 0.9, 0, 10.2);
    const core = new THREE.Mesh(g.flame, m.flameCore); core.position.set(s * 0.9, 0, 10.2); core.scale.set(0.55, 0.55, 0.55);
    group.add(flame, core); flames.push(flame); cores.push(core);
  }
  group.userData = { flames, cores, body };
  return group;
}

export function setThrottleVisual(jet, th, t) {
  const { flames, cores } = jet.userData;
  const k = 0.25 + th * 1.0 + Math.sin(t * 60) * 0.06;
  for (const f of flames) { f.scale.set(1, 1, k * 6.5); f.visible = th > 0.05; }
  for (const c of cores) { c.scale.set(0.55, 0.55, k * 3.8); c.visible = th > 0.05; }
}

export function createMissile() {
  const m = materials(), g = geometries();
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(g.mslBody, m.msl), new THREE.Mesh(g.mslNose, m.msl));
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(g.mslFin, m.dark); f.position.z = 1.2; f.rotation.z = (i * Math.PI) / 2; grp.add(f);
  }
  grp.scale.setScalar(1.6);
  return grp;
}
