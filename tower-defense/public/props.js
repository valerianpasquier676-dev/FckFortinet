// Décor modélisé (KayKit Medieval Hexagon, CC0) : bâtiments de la cour, accessoires, arbres et rochers.
// Remplace le décor procédural quand les modèles sont chargés ; sinon le décor intégré reste affiché.
import * as THREE from 'three';
import { loadHexModel, flattenModel } from './assets.js';
import { rng } from './util.js';

const T = window.TD;
const K = 5.2;      // échelle des modèles hexagonaux (1 unité KayKit ≈ 5 m ici)

function shade(root, q) { root.traverse(o => { if (o.isMesh) { o.castShadow = q.shadow > 0; o.receiveShadow = true; o.frustumCulled = true; } }); }

export async function applyProps(scene, terrain, castle, Q) {
  try {
    const props = new THREE.Group(); scene.add(props);
    const face = (x, z) => Math.atan2(-x, -z);
    const put = async (name, x, z, scale, rot, y = 0.03) => {
      const s = (await loadHexModel(name)).clone(true); s.scale.setScalar(scale); s.position.set(x, y, z); s.rotation.y = rot; shade(s, Q); props.add(s); return s;
    };
    // bâtiments de la cour (emplacements = obstacles de shared.js)
    await put('building_barracks_blue', -17, -17, 6.3, face(-17, -17));
    await put('building_archeryrange_blue', 17, -17, 6.2, face(17, -17));
    await put('building_blacksmith_blue', -16.3, 16.3, 6.4, face(-16.3, 16.3) + 0.2);
    await put('building_market_blue', 16.3, 16.3, 4.6, face(16.3, 16.3));
    await put('building_well_blue', 0, 20.5, 5.0, 0);
    // accessoires non bloquants
    const deco = [
      ['weaponrack', -12.5, -12.5, 5, face(-12.5, -12.5)], ['weaponrack', -21.5, -12.5, 5, 0.6], ['target', 13, -12, 5.5, face(13, -12)], ['target', 21.5, -12, 5.5, face(21.5, -12)],
      ['crate_A_big', -12, 16, 5, 0.3], ['crate_A_small', -12.2, 18.1, 5, 0.9], ['barrel', -22, 9, 5, 0], ['barrel', -22.8, 11, 5, 0], ['sack', 12, 14.5, 5, 1.2], ['sack', 12.8, 16, 5, 2.4],
      ['wheelbarrow', 13.5, 19.5, 5, 2], ['bucket_arrows', 15, -12.5, 5, 0.4], ['flag_red', -4.2, 11.5, 9, 0], ['flag_red', 4.2, 11.5, 9, 0], ['flag_red', 0, 28, 9, 0], ['tent', 6, 25, 6, 0.4], ['resource_lumber', -9, 26, 5, 0.5], ['resource_stone', 9.5, -24, 5, 0.2],
    ];
    for (const d of deco) await put(d[0], d[1], d[2], d[3], d[4]);
    // tonneaux et caisses le long du rempart (hors escaliers et portes), instanciés
    for (const [name, step, off] of [['barrel', 3, 0.13], ['crate_A_small', 6, 0.18]]) {
      const { geometry, material } = flattenModel(await loadHexModel(name));
      const list = [];
      for (let k = 0; k < 24; k++) {
        const a = k * (2 * Math.PI / 24) + off;
        if (!(name === 'barrel' ? (k % 6 !== 0 && k % 3 !== 1) : (k % 3 === 0 && k % 6 !== 0))) continue;
        list.push([Math.cos(a) * (T.WALL_R - 3.6), Math.sin(a) * (T.WALL_R - 3.6), a]);
      }
      const im = new THREE.InstancedMesh(geometry, material, Math.max(1, list.length)), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      list.forEach((p, i) => { e.set(0, p[2], 0); q.setFromEuler(e); m.compose(new THREE.Vector3(p[0], 0.02, p[1]), q, new THREE.Vector3(5, 5, 5)); im.setMatrixAt(i, m); });
      im.count = list.length; im.castShadow = Q.shadow > 0; im.receiveShadow = true; props.add(im);
    }
    // on cache le décor procédural de la cour (et on déplace la cheminée de la forge)
    castle.yardMeshes.forEach(m => { m.visible = false; });
    if (castle.tent) castle.tent.visible = false;
    for (let i = castle.fireSpots.length - 1; i >= 0; i--) if (castle.fireSpots[i].k === 'chimney') castle.fireSpots.splice(i, 1);
    castle.fireSpots.push({ x: -18.6, y: 8.2, z: 18.2, k: 'chimney' });

    // forêt : arbres et rochers KayKit à la place des arbres procéduraux
    const tA = flattenModel(await loadHexModel('tree_single_A')), tB = flattenModel(await loadHexModel('tree_single_B'));
    const clA = flattenModel(await loadHexModel('trees_A_medium')), clB = flattenModel(await loadHexModel('trees_B_medium'));
    const rocksM = []; for (const n of ['rock_single_A', 'rock_single_B', 'rock_single_C', 'rock_single_D', 'rock_single_E']) rocksM.push(flattenModel(await loadHexModel(n)));
    const nT = Q.trees;
    const mk = (m, cap) => { const im = new THREE.InstancedMesh(m.geometry, m.material, cap); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true; props.add(im); return im; };
    const imA = mk(tA, nT), imB = mk(tB, nT), imCA = mk(clA, Math.ceil(nT / 3)), imCB = mk(clB, Math.ceil(nT / 3));
    const imR = rocksM.map(m => mk(m, Math.max(2, Math.ceil(Q.rocks / 4))));
    const r = rng(77), mm = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), cc = new THREE.Color();
    const place = (im, x, z, sc, dy = -0.15, tint = 0) => {
      if (im.count >= im.instanceMatrix.count) return false;
      const h = T.terrainHeight(x, z); e.set(0, r() * 6.283, 0); q.setFromEuler(e); p.set(x, h + dy, z); s.set(sc, sc * (0.9 + r() * 0.3), sc); mm.compose(p, q, s);
      im.setMatrixAt(im.count, mm);
      if (tint === 0) cc.setRGB(0.4 + r() * 0.18, 0.52 + r() * 0.2, 0.4 + r() * 0.12); else { const v = 0.62 + r() * 0.25; cc.setRGB(v, v * 0.97, v * 0.94); }
      im.setColorAt(im.count, cc); im.count++; return true;
    };
    let tries = 0;
    while (tries++ < 30000 && (imA.count < nT * 0.5 || imB.count < nT * 0.5)) {
      const a = r() * Math.PI * 2, d = 62 + Math.pow(r(), 0.7) * 330, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.min(Math.abs(x), Math.abs(z)) < 9 && d < 190) continue;
      const f = T.fbm(x * 0.017 + 3, z * 0.017 + 8, 3);
      if (f < 0.5 && r() > 0.05) continue;
      const h = T.terrainHeight(x, z); if (h > 60) continue;
      const sc = K * (0.85 + r() * 0.8);
      if (d > 110 && r() < 0.35) { place(r() < 0.5 ? imCA : imCB, x, z, K * (1.0 + r() * 0.6)); continue; }
      place(h > 14 || r() < 0.55 ? imA : imB, x, z, sc);
    }
    let nr = 0; tries = 0;
    while (nr < Q.rocks && tries++ < 5000) {
      const a = r() * Math.PI * 2, d = 38 + r() * 300, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.min(Math.abs(x), Math.abs(z)) < 5 && d < 190) continue;
      if (place(imR[Math.floor(r() * imR.length)], x, z, K * (0.8 + r() * 1.6), 0.0, 1)) nr++;
    }
    for (const im of [imA, imB, imCA, imCB, ...imR]) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; }
    terrain.pines.visible = false; terrain.oaks.visible = false; terrain.rocks.visible = false;
    return true;
  } catch (err) { console.error('Décor modélisé indisponible, décor intégré conservé :', err); return false; }
}
