// Terrain procédural (maillage polaire dense au centre), herbe animée, arbres, rochers, cour pavée.
import * as THREE from 'three';
import { P, merge, rng, clamp, smooth } from './util.js';
import { noiseTex, cobbleTex, grassBladeTex, stoneTex } from './tex.js';

const T = window.TD;

export function buildTerrain(scene, Q) {
  const group = new THREE.Group(); scene.add(group);
  const RMAX = 2000, Nr = Q.seg, Na = Math.round(Q.seg * 1.9);
  const pos = new Float32Array((Nr + 1) * Na * 3), col = new Float32Array((Nr + 1) * Na * 3), uv = new Float32Array((Nr + 1) * Na * 2);
  const idx = [];
  const grass1 = new THREE.Color(0.075, 0.17, 0.045), grass2 = new THREE.Color(0.15, 0.26, 0.07), dry = new THREE.Color(0.24, 0.22, 0.08),
    dirt = new THREE.Color(0.17, 0.115, 0.07), rock = new THREE.Color(0.21, 0.2, 0.19), snow = new THREE.Color(0.8, 0.82, 0.86), mud = new THREE.Color(0.1, 0.07, 0.045);
  const c = new THREE.Color();
  for (let i = 0; i <= Nr; i++) {
    const r = RMAX * Math.pow(i / Nr, 2.0);
    for (let j = 0; j < Na; j++) {
      const a = (j / Na) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r, h = T.terrainHeight(x, z);
      const k = i * Na + j;
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 9; uv[k * 2 + 1] = z / 9;
      // couleur : herbe variable, terre, routes, roche selon la pente et l'altitude
      const e = 2.2, sx = (T.terrainHeight(x + e, z) - T.terrainHeight(x - e, z)) / (2 * e), sz = (T.terrainHeight(x, z + e) - T.terrainHeight(x, z - e)) / (2 * e);
      const slope = Math.hypot(sx, sz);
      const n = T.fbm(x * 0.03, z * 0.03, 3), n2 = T.fbm(x * 0.09 + 11, z * 0.09 - 5, 3);
      c.copy(grass1).lerp(grass2, n).lerp(dry, smooth(0.55, 0.8, n2) * 0.7);
      const road = Math.min(Math.abs(x), Math.abs(z)), onRoad = r > 30 && r < 185 ? 1 - smooth(2.2, 4.8 + n2 * 2.5, road) : 0;
      const trample = (1 - smooth(34, 62, r)) * smooth(31, 36, r);
      c.lerp(dirt, Math.max(onRoad * 0.95, trample * 0.7, smooth(0.62, 0.74, n2) * 0.35));
      if (r > 36 && r < 50) c.lerp(mud, smooth(50, 38, r) * 0.5);
      c.lerp(rock, smooth(0.4, 0.8, slope) + smooth(40, 80, h) * 0.6);
      c.lerp(snow, smooth(95, 140, h + n * 20));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
  }
  for (let i = 0; i < Nr; i++) for (let j = 0; j < Na; j++) {
    const a = i * Na + j, b = i * Na + (j + 1) % Na, d = (i + 1) * Na + j, e = (i + 1) * Na + (j + 1) % Na;
    idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const detail = noiseTex(256, 4, 120, 255);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, bumpMap: detail, bumpScale: 2.4, roughness: 1, metalness: 0 });
  const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.frustumCulled = false;
  group.add(mesh);

  // ---- cour pavée + place du donjon
  const cob = cobbleTex(512);
  const yard = new THREE.Mesh(new THREE.CircleGeometry(T.WALL_R - 1.2, 72), new THREE.MeshStandardMaterial({ map: cob.map, bumpMap: cob.bump, bumpScale: 3, roughness: 0.92, color: 0xcfc6b8 }));
  yard.rotation.x = -Math.PI / 2; yard.position.y = 0.03; yard.receiveShadow = true;
  const yuv = yard.geometry.attributes.uv; for (let i = 0; i < yuv.count; i++) yuv.setXY(i, yuv.getX(i) * 11, yuv.getY(i) * 11); // 1 tuile ≈ 6 m
  group.add(yard);
  const st = stoneTex(512, 6, 21, [190, 182, 170]);
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(15, 56), new THREE.MeshStandardMaterial({ map: st.map, bumpMap: st.bump, bumpScale: 2, roughness: 0.85, color: 0xd8d0c2 }));
  { const u = plaza.geometry.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 6, u.getY(i) * 6); }
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.06; plaza.receiveShadow = true; group.add(plaza);
  // allées vers les portes
  const pathMat = new THREE.MeshStandardMaterial({ map: cob.map, bumpMap: cob.bump, bumpScale: 2, roughness: 0.95, color: 0xa89c88 });
  for (let k = 0; k < 4; k++) {
    const len = T.WALL_R - 13, pg = new THREE.PlaneGeometry(5.4, len).rotateX(-Math.PI / 2), pu = pg.attributes.uv;
    for (let i = 0; i < pu.count; i++) pu.setXY(i, pu.getX(i) * 0.9, pu.getY(i) * len / 6);
    const m = new THREE.Mesh(pg, pathMat), a = k * Math.PI / 2;
    m.rotation.y = Math.PI / 2 - a; m.position.set(Math.cos(a) * (13 + len / 2), 0.05, Math.sin(a) * (13 + len / 2));
    m.receiveShadow = true; group.add(m);
  }

  // ---- herbe
  let grassMat = null;
  if (Q.grass) {
    const tuft = merge([P(new THREE.PlaneGeometry(1.1, 0.9), 0xffffff, 0, 0.45, 0), P(new THREE.PlaneGeometry(1.1, 0.9), 0xffffff, 0, 0.45, 0, 0, Math.PI / 2, 0)]);
    grassMat = new THREE.MeshStandardMaterial({ map: grassBladeTex(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1, color: 0xffffff });
    grassMat.userData.uT = { value: 0 };
    grassMat.onBeforeCompile = sh => {
      sh.uniforms.uT = grassMat.userData.uT;
      sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
         float wph = uT * 1.6 + instanceMatrix[3].x * 0.45 + instanceMatrix[3].z * 0.6;
         transformed.x += sin(wph) * 0.14 * uv.y; transformed.z += cos(wph * 0.8) * 0.09 * uv.y;`);
    };
    const im = new THREE.InstancedMesh(tuft, grassMat, Q.grass); im.frustumCulled = false; im.receiveShadow = true;
    const r = rng(12), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), cc = new THREE.Color();
    let n = 0;
    while (n < Q.grass) {
      const a = r() * Math.PI * 2, d = 36 + Math.pow(r(), 0.8) * 110, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.min(Math.abs(x), Math.abs(z)) < 3.5) continue;
      if (T.fbm(x * 0.09 + 11, z * 0.09 - 5, 3) > 0.7) continue;
      const sc = 0.7 + r() * 0.9;
      p.set(x, T.terrainHeight(x, z) - 0.02, z); e.set(0, r() * 6.28, 0); q.setFromEuler(e); s.set(sc, sc * (0.8 + r() * 0.7), sc);
      m4.compose(p, q, s); im.setMatrixAt(n, m4);
      cc.setHSL(0.22 + r() * 0.05, 0.4 + r() * 0.2, 0.25 + r() * 0.2); im.setColorAt(n, cc);
      n++;
    }
    group.add(im);
  }

  // ---- arbres
  const r = rng(77);
  const pine = merge([
    P(new THREE.CylinderGeometry(0.22, 0.36, 3.4, 7), 0x3b2a1b, 0, 1.7, 0),
    P(new THREE.ConeGeometry(2.7, 3.4, 9), 0x18381d, 0, 3.4, 0), P(new THREE.ConeGeometry(2.2, 3.2, 9), 0x1d4222, 0, 5.1, 0),
    P(new THREE.ConeGeometry(1.7, 3.0, 9), 0x214a26, 0, 6.8, 0), P(new THREE.ConeGeometry(1.1, 2.6, 8), 0x275429, 0, 8.4, 0),
  ]);
  const blob = (x, y, z, s, col) => {
    const g = new THREE.IcosahedronGeometry(s, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + (T.hash(Math.round(p.getX(i) * 40) + x * 9, Math.round(p.getY(i) * 40 + p.getZ(i) * 40) + y) - 0.5) * 0.35; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
    g.computeVertexNormals();
    return P(g, col, x, y, z, 0, 0, 0, 1, 0.82, 1);
  };
  const oak = merge([
    P(new THREE.CylinderGeometry(0.28, 0.45, 3.6, 7), 0x4a3524, 0, 1.8, 0),
    P(new THREE.CylinderGeometry(0.12, 0.2, 2.2, 6), 0x4a3524, 0.7, 3.8, 0.2, 0, 0, -0.7),
    blob(0, 5.4, 0, 2.5, 0x2f5a1c), blob(1.7, 4.6, 0.6, 1.9, 0x366a20), blob(-1.5, 4.8, -0.8, 2.0, 0x2b531a), blob(0.2, 6.6, 0.3, 1.8, 0x3a7222),
  ]);
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, bumpMap: detail, bumpScale: 1.2 });
  const nTrees = Q.trees, pines = new THREE.InstancedMesh(pine, treeMat, nTrees), oaks = new THREE.InstancedMesh(oak, treeMat, nTrees);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), cc = new THREE.Color();
  let np = 0, no = 0, tries = 0;
  while ((np < nTrees * 0.6 || no < nTrees * 0.4) && tries++ < 20000) {
    const a = r() * Math.PI * 2, d = 62 + Math.pow(r(), 0.7) * 330, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.min(Math.abs(x), Math.abs(z)) < 9 && d < 190) continue;
    const f = T.fbm(x * 0.017 + 3, z * 0.017 + 8, 3);
    if (f < 0.5 && r() > 0.06) continue;
    const h = T.terrainHeight(x, z); if (h > 60) continue;
    const sc = 0.8 + r() * 1.1;
    p.set(x, h - 0.15, z); e.set(0, r() * 6.28, (r() - 0.5) * 0.06); q.setFromEuler(e); s.set(sc, sc * (0.9 + r() * 0.3), sc); m4.compose(p, q, s);
    cc.setHSL(0.27 + r() * 0.06, 0.2, 0.9 + r() * 0.2);
    if ((h > 18 || r() < 0.6) && np < nTrees) { pines.setMatrixAt(np, m4); pines.setColorAt(np, cc); np++; }
    else if (no < nTrees) { oaks.setMatrixAt(no, m4); oaks.setColorAt(no, cc); no++; }
  }
  pines.count = np; oaks.count = no;
  pines.frustumCulled = oaks.frustumCulled = false;
  group.add(pines, oaks);

  // ---- rochers
  const rg = new THREE.DodecahedronGeometry(1.3, 1), rp = rg.attributes.position;
  for (let i = 0; i < rp.count; i++) { const k = 1 + (T.hash(Math.round(rp.getX(i) * 50), Math.round(rp.getZ(i) * 50 + rp.getY(i) * 30)) - 0.5) * 0.5; rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k * 0.7, rp.getZ(i) * k); }
  rg.computeVertexNormals();
  const rocks = new THREE.InstancedMesh(rg, new THREE.MeshStandardMaterial({ color: 0x8a8782, roughness: 0.95, bumpMap: detail, bumpScale: 3 }), Q.rocks);
  let nr = 0;
  while (nr < Q.rocks) {
    const a = r() * Math.PI * 2, d = 38 + r() * 300, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.min(Math.abs(x), Math.abs(z)) < 5 && d < 190) continue;
    const sc = 0.5 + Math.pow(r(), 2.5) * 3.4;
    p.set(x, T.terrainHeight(x, z) + sc * 0.1, z); e.set(r() * 0.3, r() * 6.28, r() * 0.3); q.setFromEuler(e); s.set(sc * (0.8 + r() * 0.6), sc, sc * (0.8 + r() * 0.6)); m4.compose(p, q, s);
    rocks.setMatrixAt(nr, m4); cc.setHSL(0.08, 0.06, 0.55 + r() * 0.35); rocks.setColorAt(nr, cc); nr++;
  }
  rocks.frustumCulled = false; rocks.castShadow = false; rocks.receiveShadow = true;
  group.add(rocks);

  return {
    group, mesh, pines, oaks, rocks,
    update(dt, t) { if (grassMat) grassMat.userData.uT.value = t; },
  };
}
