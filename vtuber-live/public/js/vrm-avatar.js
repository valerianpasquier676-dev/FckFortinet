/* Chargement d'un modèle VRM (format des VTubeuses : VRoid Studio, Booth, VRoid Hub...) et adaptation à nos chorégraphies.
   Les mouvements de stage3d.js sont écrits pour un squelette "bras le long du corps" ; un VRM normalisé est en T-pose :
   on convertit chaque rotation (bras : q_vrm = q * Rb ; avant-bras : Rb⁻¹ * q * Rb, avec Rb = ±90° autour de Z). */
import * as THREE from '../vendor/three/three.module.min.js';
import { GLTFLoader } from '../vendor/three/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '../vendor/three-vrm/three-vrm.module.min.js';

const MAP = { hips: 'hips', spine: 'spine', chest: 'chest', neck: 'neck', head: 'head', armL: 'leftUpperArm', armR: 'rightUpperArm', foreL: 'leftLowerArm', foreR: 'rightLowerArm', legL: 'leftUpperLeg', legR: 'rightUpperLeg', shinL: 'leftLowerLeg', shinR: 'rightLowerLeg' };
const EXPR = { happy: 'happy', shy: 'relaxed', angry: 'angry', smug: 'relaxed', surprised: 'surprised', star: 'happy', wink: 'happy' };
const RB = { armL: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2), armR: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2) };
const e = new THREE.Euler(0, 0, 0, 'XYZ'), q = new THREE.Quaternion(), q2 = new THREE.Quaternion();

export async function loadVRM(url, cfg, camera) {
  const loader = new GLTFLoader(); loader.register((p) => new VRMLoaderPlugin(p));
  const gltf = await loader.loadAsync(url), vrm = gltf.userData.vrm;
  if (!vrm) throw new Error('fichier sans données VRM : ' + url);
  VRMUtils.removeUnnecessaryVertices(gltf.scene); VRMUtils.rotateVRM0(vrm);
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body); body.add(vrm.scene);
  const box = new THREE.Box3().setFromObject(vrm.scene), h = Math.max(0.5, box.max.y - box.min.y), scale = (cfg.modelHeight || 2.9) / h;
  vrm.scene.scale.setScalar(scale); vrm.scene.position.y = -box.min.y * scale; vrm.scene.rotation.y = cfg.modelYaw || 0;
  vrm.scene.traverse((o) => { o.frustumCulled = false; });
  const bones = {}; for (const k of Object.keys(MAP)) bones[k] = vrm.humanoid.getNormalizedBoneNode(MAP[k]);
  const hipsRest = bones.hips ? bones.hips.position.y : 0;
  if (camera && vrm.lookAt) vrm.lookAt.target = camera;
  const ex = {}; const em = vrm.expressionManager;
  const set = (n, v) => { if (em && em.getExpression(n)) { ex[n] = ex[n] === undefined ? v : ex[n] + (v - ex[n]) * 0.35; em.setValue(n, ex[n]); } };
  return {
    root, body, vrm, hipY: 0, tails: [], face: null, cfg, look: cfg.look, isVRM: true,
    applyPose(C0) {
      for (const key of Object.keys(MAP)) {
        const b = bones[key]; if (!b) continue;
        e.set(C0[key][0], C0[key][1], C0[key][2]); q.setFromEuler(e);
        if (key === 'armL' || key === 'armR') q.multiply(RB[key]);
        else if (key === 'foreL' || key === 'foreR') { const rb = RB[key === 'foreL' ? 'armL' : 'armR']; q2.copy(rb).invert(); q.premultiply(q2).multiply(rb); }
        b.quaternion.copy(q);
      }
      if (bones.hips) bones.hips.position.y = hipsRest + Math.min(0, C0.y) / scale;
    },
    setFace(expr, mouth, blink) {
      for (const n of ['happy', 'angry', 'relaxed', 'surprised']) set(n, n === (EXPR[expr] || 'happy') && expr !== 'happy' ? (n === 'relaxed' ? 0.8 : 1) : (n === 'happy' && expr === 'happy' ? 0.35 : 0));
      set('aa', mouth ? 0.75 : 0); set('blink', blink ? 1 : 0);
    },
    update(dt) { vrm.update(dt); },
  };
}
