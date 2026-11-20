// Modèles low-poly générés par code : armes et soldats
import * as THREE from 'three';

const cache = new Map();
const mat = (c, r = 0.5, m = 0.3) => { const k = c + '_' + r + '_' + m; let x = cache.get(k); if (!x) { x = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }); cache.set(k, x); } return x; };
const box = (g, w, h, d, x, y, z, m, shadow = true) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = shadow; g.add(o); return o; };
const cyl = (g, r, len, x, y, z, m, seg = 8) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), m); o.rotation.x = Math.PI / 2; o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };

export function makeGun(id) {
  const g = new THREE.Group(); const dark = mat(0x23262b, 0.45, 0.6), steel = mat(0x4a4f57, 0.35, 0.8), grip = mat(0x15161a, 0.8, 0.1), tan = mat(0x6b5a3e, 0.7, 0.1), wood = mat(0x6b4a2e, 0.7, 0);
  let muzzle = 0.4;
  switch (id) {
    case 'px9':
      box(g, 0.05, 0.07, 0.26, 0, 0.03, -0.12, dark); box(g, 0.045, 0.02, 0.26, 0, 0.075, -0.12, steel); box(g, 0.05, 0.13, 0.07, 0, -0.07, 0.0, grip).rotation.x = 0.2; muzzle = 0.27; break;
    case 'ar4':
      box(g, 0.06, 0.09, 0.42, 0, 0.02, -0.18, dark); box(g, 0.05, 0.07, 0.3, 0, 0.0, -0.48, steel); cyl(g, 0.014, 0.28, 0, 0.02, -0.7, dark); box(g, 0.05, 0.2, 0.07, 0, -0.14, -0.2, grip).rotation.x = 0.12; box(g, 0.05, 0.1, 0.07, 0, -0.08, 0.0, grip).rotation.x = 0.3; box(g, 0.05, 0.1, 0.3, 0, -0.01, 0.2, tan); box(g, 0.04, 0.05, 0.12, 0, 0.09, -0.12, dark); box(g, 0.02, 0.03, 0.02, 0, 0.12, -0.12, mat(0xff2222, 0.3, 0)); muzzle = 0.84; break;
    case 'sm9':
      box(g, 0.06, 0.09, 0.32, 0, 0.02, -0.12, dark); box(g, 0.045, 0.06, 0.2, 0, 0.0, -0.36, steel); cyl(g, 0.016, 0.12, 0, 0.0, -0.5, dark); box(g, 0.04, 0.26, 0.06, 0, -0.17, -0.18, grip); box(g, 0.05, 0.1, 0.07, 0, -0.08, 0.0, grip).rotation.x = 0.3; box(g, 0.04, 0.12, 0.14, 0, 0.0, 0.14, steel); box(g, 0.03, 0.03, 0.1, 0, 0.085, -0.1, dark); muzzle = 0.58; break;
    case 'pm12':
      box(g, 0.06, 0.09, 0.4, 0, 0.02, -0.1, dark); cyl(g, 0.022, 0.62, 0, 0.04, -0.52, steel); cyl(g, 0.026, 0.4, 0, -0.02, -0.46, steel); box(g, 0.065, 0.06, 0.22, 0, -0.02, -0.46, wood); box(g, 0.05, 0.1, 0.07, 0, -0.08, 0.02, grip).rotation.x = 0.3; box(g, 0.06, 0.12, 0.34, 0, -0.02, 0.28, wood).rotation.x = -0.12; muzzle = 0.86; break;
    case 'lx7':
      box(g, 0.06, 0.1, 0.44, 0, 0.02, -0.1, dark); cyl(g, 0.017, 0.5, 0, 0.03, -0.62, steel); box(g, 0.05, 0.07, 0.3, 0, 0.01, -0.44, steel); box(g, 0.05, 0.1, 0.07, 0, -0.08, 0.02, grip).rotation.x = 0.3; box(g, 0.055, 0.12, 0.36, 0, -0.01, 0.3, tan); cyl(g, 0.026, 0.26, 0, 0.115, -0.16, dark); cyl(g, 0.034, 0.05, 0, 0.115, -0.04, dark); cyl(g, 0.034, 0.05, 0, 0.115, -0.28, dark); box(g, 0.04, 0.2, 0.05, 0.0, -0.13, -0.26, grip); muzzle = 0.9; break;
    default: box(g, 0.06, 0.09, 0.4, 0, 0, -0.2, dark);
  }
  const mz = new THREE.Object3D(); mz.position.set(0, 0.03, -muzzle); g.add(mz); g.userData.muzzle = mz; g.userData.muzzleLen = muzzle;
  return g;
}

export function makeSoldier(color = 0xff7a3d, accent = 0xffffff) {
  const g = new THREE.Group(); const body = new THREE.Group(); g.add(body);
  const camo = mat(0x2d3328, 0.85, 0), team = mat(color, 0.55, 0.2), skin = mat(0xd9a77c, 0.8, 0), black = mat(0x15171a, 0.5, 0.3), vest = mat(0x2a2f36, 0.6, 0.3);
  // jambes (pivot à la hanche)
  const mkLeg = (x) => { const p = new THREE.Group(); p.position.set(x, 0.92, 0); box(p, 0.18, 0.5, 0.2, 0, -0.25, 0, camo); box(p, 0.17, 0.42, 0.19, 0, -0.68, 0.0, camo); box(p, 0.2, 0.12, 0.3, 0, -0.86, -0.04, black); body.add(p); return p; };
  const legL = mkLeg(-0.12), legR = mkLeg(0.12);
  // torse
  box(body, 0.46, 0.2, 0.26, 0, 0.98, 0, camo);
  const torso = box(body, 0.5, 0.56, 0.3, 0, 1.3, 0, vest);
  box(body, 0.42, 0.18, 0.04, 0, 1.38, -0.17, team); box(body, 0.1, 0.5, 0.04, 0, 1.28, 0.17, black);
  box(body, 0.1, 0.12, 0.34, -0.31, 1.5, 0, team); box(body, 0.1, 0.12, 0.34, 0.31, 1.5, 0, team);
  // tête
  const head = new THREE.Group(); head.position.set(0, 1.66, 0); body.add(head);
  box(head, 0.2, 0.22, 0.22, 0, 0, 0, skin); box(head, 0.26, 0.14, 0.28, 0, 0.1, 0, team); box(head, 0.24, 0.06, 0.1, 0, -0.02, -0.12, mat(0x0c1218, 0.1, 0.8)); box(head, 0.1, 0.1, 0.08, 0, 0.1, 0.16, black);
  // bras (pivot à l'épaule) : tiennent l'arme
  const mkArm = (x) => { const p = new THREE.Group(); p.position.set(x, 1.46, 0); box(p, 0.13, 0.32, 0.14, 0, -0.16, 0, camo); const f = new THREE.Group(); f.position.set(0, -0.32, 0); box(f, 0.11, 0.3, 0.12, 0, -0.14, 0, camo); box(f, 0.1, 0.1, 0.1, 0, -0.32, 0, black); p.add(f); p.userData.fore = f; body.add(p); return p; };
  const armL = mkArm(-0.33), armR = mkArm(0.33);
  const gun = new THREE.Group(); gun.position.set(0.1, 1.18, -0.32); body.add(gun);
  armR.rotation.x = -1.35; armR.rotation.z = -0.15; armR.userData.fore.rotation.x = -0.5;
  armL.rotation.x = -1.5; armL.rotation.z = 0.5; armL.userData.fore.rotation.x = -0.3;
  // sac / casque détail
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  const parts = { legL, legR, armL, armR, head, gun, body, torso };
  let curW = null;
  const api = {
    group: g, parts, phase: 0, deadT: 0,
    setWeapon(id) { if (id === curW) return; curW = id; gun.clear(); const m = makeGun(id); gun.add(m); api.gunModel = m; },
    animate(dt, st) {
      const sp = st.speed || 0; api.phase += sp * dt * 2.1;
      const amp = Math.min(1, sp / 3.5) * 0.75;
      legL.rotation.x = Math.sin(api.phase) * amp; legR.rotation.x = -Math.sin(api.phase) * amp;
      body.position.y = st.crouch ? -0.38 : Math.abs(Math.sin(api.phase)) * 0.03 * Math.min(1, sp / 3);
      if (st.crouch) { legL.rotation.x = -0.9; legR.rotation.x = -0.9; }
      body.rotation.x = st.crouch ? 0.15 : 0;
      head.rotation.x = -(st.pitch || 0) * 0.6; gun.rotation.x = (st.pitch || 0) * 0.8;
      armR.rotation.x = -1.35 + (st.pitch || 0) * 0.8; armL.rotation.x = -1.5 + (st.pitch || 0) * 0.8;
      if (st.firing) gun.position.z = -0.32 + 0.04; else gun.position.z += (-0.32 - gun.position.z) * Math.min(1, dt * 20);
      if (st.reloading) { armL.rotation.x = -0.6; gun.rotation.z = 0.4; } else gun.rotation.z = 0;
      if (!st.alive) { api.deadT = Math.min(1, api.deadT + dt * 2.5); } else api.deadT = 0;
      g.rotation.x = -api.deadT * (Math.PI / 2 - 0.1); g.position.y = (g.userData.baseY || 0) + api.deadT * 0.12;
    },
  };
  api.setWeapon('ar4');
  return api;
}

export function makeDrone() {
  const g = new THREE.Group(); const d = mat(0x2b2f36, 0.4, 0.6);
  box(g, 0.3, 0.1, 0.3, 0, 0, 0, d); for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { cyl(g, 0.12, 0.02, x * 0.22, 0.05, z * 0.22, mat(0x555a62, 0.5, 0.5), 10).rotation.x = 0; }
  const eye = box(g, 0.08, 0.06, 0.04, 0, 0, -0.16, new THREE.MeshBasicMaterial({ color: 0xff3b3b })); return g;
}
