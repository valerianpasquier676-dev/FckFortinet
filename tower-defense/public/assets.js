// Modèles 3D gratuits (CC0 KayKit + cheval three.js) : personnages animés rendus en foule instanciée avec squelette « cuit » dans une texture
// (chaque instance lit sa pose dans la texture d'os), cheval animé par texture de sommets, accessoires et décor instanciés.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const FPS = 30;
const loader = new GLTFLoader();
const load = url => loader.loadAsync(url);

// ------------------------------------------------------------------ personnages
// def : file, rigid (noms de nœuds rigides conservés : armes, casque…), extra (accessoires hors du glb), height (m)
const CHARS = {
  knight_sword:  { file: 'chars/Knight.glb', rigid: ['Knight_Helmet', 'Knight_Cape', '1H_Sword', 'Badge_Shield'], height: 1.8 },
  knight_2h:     { file: 'chars/Knight.glb', rigid: ['Knight_Helmet', 'Knight_Cape', '2H_Sword'], height: 1.8 },
  rogue_xbow:    { file: 'chars/Rogue_Hooded.glb', rigid: ['Rogue_Cape', '1H_Crossbow'], height: 1.8 },
  barb_axe:      { file: 'chars/Barbarian.glb', rigid: ['Barbarian_Hat', 'Barbarian_Cape', '1H_Axe', 'Barbarian_Round_Shield'], height: 1.85 },
  barb_2h:       { file: 'chars/Barbarian.glb', rigid: ['Barbarian_Cape', '2H_Axe'], height: 1.85 },
  hero_ssj:      { file: 'chars/Knight.glb', rigid: ['1H_Sword'], hair: true, height: 1.85 },
  sk_minion:     { file: 'chars/Skeleton_Minion.glb', rigid: [], extra: [{ f: 'skelweapons/Skeleton_Blade.gltf', bone: 'handslot.r' }], height: 1.6 },
  sk_warrior:    { file: 'chars/Skeleton_Warrior.glb', rigid: ['Skeleton_Warrior_Helmet'], extra: [{ f: 'skelweapons/Skeleton_Axe.gltf', bone: 'handslot.r' }, { f: 'skelweapons/Skeleton_Shield_Small_A.gltf', bone: 'handslot.l' }], height: 1.8 },
  sk_warrior_big: { file: 'chars/Skeleton_Warrior.glb', rigid: ['Skeleton_Warrior_Helmet'], extra: [{ f: 'skelweapons/Skeleton_Axe.gltf', bone: 'handslot.r' }, { f: 'skelweapons/Skeleton_Shield_Large_A.gltf', bone: 'handslot.l' }], height: 1.8 },
  sk_rogue:      { file: 'chars/Skeleton_Rogue.glb', rigid: ['Skeleton_Rogue_Hood', 'Skeleton_Rogue_Cape'], extra: [{ f: 'skelweapons/Skeleton_Crossbow.gltf', bone: 'handslot.r' }, { f: 'skelweapons/Skeleton_Quiver.gltf', bone: 'chest', rot: [0, 0, 0, 1] }], height: 1.8 },
  sk_mage:       { file: 'chars/Skeleton_Mage.glb', rigid: ['Skeleton_Mage_Hat'], extra: [{ f: 'skelweapons/Skeleton_Staff.gltf', bone: 'handslot.r' }], height: 1.8 },
};
// clips utilisés (noms des animations KayKit)
export const CLIPS = ['Idle', 'Walking_A', 'Walking_D_Skeletons', 'Running_A', 'Running_B', '1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Chop', '1H_Melee_Attack_Stab',
  '2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Spin', '1H_Ranged_Shoot', '2H_Ranged_Shoot', 'Death_A', 'Death_B', 'Death_C_Skeletons', 'Hit_A',
  'Jump_Start', 'Jump_Idle', 'Jump_Land', 'Spawn_Ground', 'Spawn_Ground_Skeletons', 'Sit_Chair_Idle', 'Throw', 'Use_Item', 'Spellcast_Shoot', 'Spellcast_Raise', 'Cheer'];
const LOOPING = new Set(['Idle', 'Walking_A', 'Walking_D_Skeletons', 'Running_A', 'Running_B', 'Jump_Idle', 'Sit_Chair_Idle']);

const ANIM_VS_PARS = `
uniform sampler2D uBones;
attribute vec4 skinIndex;
attribute vec4 skinWeight;
attribute vec3 aAnim;
mat4 boneK(float b, float row) {
  int x = int(b) * 4, y = int(row);
  return mat4(texelFetch(uBones, ivec2(x, y), 0), texelFetch(uBones, ivec2(x + 1, y), 0), texelFetch(uBones, ivec2(x + 2, y), 0), texelFetch(uBones, ivec2(x + 3, y), 0));
}
mat4 skinMat() {
  mat4 m = mat4(0.0);
  for (int i = 0; i < 4; i++) {
    float w = skinWeight[i];
    if (w > 0.0) { mat4 a = boneK(skinIndex[i], aAnim.x); mat4 c = boneK(skinIndex[i], aAnim.y); m += w * (a + (c - a) * aAnim.z); }
  }
  return m;
}
`;

function patchSkinMaterial(mat, uBones) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uBones = uBones;
    sh.vertexShader = ANIM_VS_PARS + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'mat4 skinM = skinMat(); vec3 objectNormal = normalize(mat3(skinM) * normal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = (skinM * vec4(position, 1.0)).xyz;');
  };
  mat.customProgramCacheKey = () => 'skinbake';
}

export class CharRig {
  constructor(parts, boneTex, clips, cap, height, name) {
    this.name = name; this.clips = clips; this.cap = cap; this.n = 0; this.height = height;
    this.uBones = { value: boneTex };
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); this.anim.setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); this.color.setUsage(THREE.DynamicDrawUsage);
    this.meshes = [];
    this.skinned = parts;
  }
  build(scene, shadow) {
    for (const p of this.skinned) {
      const mat = p.material.clone(); mat.roughness = Math.max(0.55, mat.roughness); mat.metalness = Math.min(0.15, mat.metalness || 0); patchSkinMaterial(mat, this.uBones);
      const im = new THREE.InstancedMesh(p.geometry, mat, this.cap);
      im.geometry.setAttribute('aAnim', this.anim);
      im.instanceColor = this.color; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0; im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = true;
      const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      dm.onBeforeCompile = sh => {
        sh.uniforms.uBones = this.uBones;
        sh.vertexShader = ANIM_VS_PARS + sh.vertexShader.replace('#include <begin_vertex>', 'mat4 skinM = skinMat(); vec3 transformed = (skinM * vec4(position, 1.0)).xyz;');
      };
      dm.customProgramCacheKey = () => 'skinbake-depth';
      im.customDepthMaterial = dm;
      scene.add(im); this.meshes.push(im);
    }
  }
  setShadows(on) { for (const m of this.meshes) m.castShadow = on; }
  begin() { this.n = 0; }
  has(name) { return !!this.clips[name]; }
  // clip : nom, t : temps en secondes dans le clip
  add(x, y, z, rot, scale, clip, t, tint, flash) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    const c = this.clips[clip] || this.clips.Idle;
    let f = t * FPS, r0, r1;
    if (c.loop) { f = ((f % c.n) + c.n) % c.n; r0 = Math.floor(f); r1 = (r0 + 1) % c.n; }
    else { f = Math.min(Math.max(f, 0), c.n - 1); r0 = Math.min(Math.floor(f), c.n - 1); r1 = Math.min(r0 + 1, c.n - 1); }
    const a = this.anim.array, k = i * 3;
    a[k] = c.start + r0; a[k + 1] = c.start + r1; a[k + 2] = f - Math.floor(f);
    const s = scale * this.height / 1.8, cs = Math.cos(rot) * s, sn = Math.sin(rot) * s;
    const m = this.meshes[0].instanceMatrix.array, o = i * 16;
    m[o] = cs; m[o + 1] = 0; m[o + 2] = -sn; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = sn; m[o + 9] = 0; m[o + 10] = cs; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const col = this.color.array, fl = flash || 0;
    if (tint) { col[k] = tint.r + fl; col[k + 1] = tint.g + fl; col[k + 2] = tint.b + fl; } else { const v = 1 + fl * 1.5; col[k] = col[k + 1] = col[k + 2] = v; }
  }
  end() {
    const base = this.meshes[0].instanceMatrix;
    for (let j = 0; j < this.meshes.length; j++) {
      const im = this.meshes[j];
      if (j > 0) im.instanceMatrix = base;
      im.count = this.n; im.visible = this.n > 0;
    }
    base.needsUpdate = true; this.anim.needsUpdate = true; this.color.needsUpdate = true;
  }
  duration(clip) { const c = this.clips[clip]; return c ? c.n / FPS : 1; }
}

// lit un attribut (éventuellement entrelacé) sous forme de tableau compact
function attrArray(attr, Type = Float32Array) {
  const n = attr.count, k = attr.itemSize, out = new Type(n * k);
  for (let i = 0; i < n; i++) {
    out[i * k] = attr.getX(i); if (k > 1) out[i * k + 1] = attr.getY(i); if (k > 2) out[i * k + 2] = attr.getZ(i); if (k > 3) out[i * k + 3] = attr.getW(i);
  }
  return out;
}
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _tmp = new THREE.Matrix4();

function ancestorBone(node, boneSet) { for (let n = node.parent; n; n = n.parent) if (boneSet.has(n)) return n; return null; }

async function buildChar(name, def, cap, cache) {
  const gltf = cache.get(def.file) || await load('models/' + def.file); cache.set(def.file, gltf);
  const scene = gltf.scene; scene.updateMatrixWorld(true);
  const skinnedMeshes = []; scene.traverse(o => { if (o.isSkinnedMesh) skinnedMeshes.push(o); });
  const skeleton = skinnedMeshes[0].skeleton, bones = skeleton.bones, boneIdx = new Map(bones.map((b, i) => [b, i]));
  const boneSet = new Set(bones), byName = new Map(bones.map(b => [b.name, b]));
  const groups = new Map();     // matériau -> liste de géométries
  const add = (geo, mat) => { if (!groups.has(mat)) groups.set(mat, []); groups.get(mat).push(geo); };
  for (const sm of skinnedMeshes) {
    const g = sm.geometry.clone(); g.deleteAttribute('color');
    // la pose de référence est appliquée par les matrices cuites : positions en espace de liaison
    add(g, sm.material);
  }
  const rigidNode = (node, geoOwner, boneObj, localToBone) => {
    const g = geoOwner.geometry.clone(); g.deleteAttribute('color');
    const bi = boneIdx.get(boneObj), ib = skeleton.boneInverses[bi];
    const m = new THREE.Matrix4().copy(ib).invert().multiply(localToBone);
    g.applyMatrix4(m);
    const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    add(g, geoOwner.material);
  };
  for (const nm of def.rigid) {
    const node = scene.getObjectByName(nm); if (!node || !node.isMesh) continue;
    const bone = ancestorBone(node, boneSet); if (!bone) continue;
    _inv.copy(bone.matrixWorld).invert(); _tmp.multiplyMatrices(_inv, node.matrixWorld);
    rigidNode(node, node, bone, _tmp.clone());
  }
  for (const ex of def.extra || []) {
    const eg = cache.get(ex.f) || await load('models/' + ex.f); cache.set(ex.f, eg);
    const bone = byName.get(ex.bone); if (!bone) continue;
    eg.scene.updateMatrixWorld(true);
    const q = new THREE.Quaternion(...(ex.rot || [0, -1, 0, 0])), local = new THREE.Matrix4().compose(new THREE.Vector3(...(ex.pos || [0, 0, 0])), q, new THREE.Vector3(1, 1, 1));
    eg.scene.traverse(o => { if (o.isMesh) { const l = new THREE.Matrix4().multiplyMatrices(local, o.matrixWorld); rigidNode(o, o, bone, l); } });
  }
  // cheveux de Super Saiyan : pointes dorées rigidement liées à l'os de la tête
  let hairMat = null;
  if (def.hair) {
    const headMesh = skinnedMeshes.find(m => /head/i.test(m.name)), hb = byName.get('head') || byName.get('Head');
    if (headMesh && hb) {
      headMesh.geometry.computeBoundingBox();
      const bb = headMesh.geometry.boundingBox, bi = boneIdx.get(hb);
      const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2, top = bb.max.y, hw = (bb.max.x - bb.min.x) / 2, hh = bb.max.y - bb.min.y;
      const spikes = [];
      const spike = (px, py, pz, len, rad, tx, tz) => {
        const g = new THREE.ConeGeometry(rad, len, 7); g.translate(0, len / 2, 0); g.rotateX(tz); g.rotateZ(tx); g.translate(px, py, pz); spikes.push(g);
      };
      spike(cx, top - 0.3 * hh, cz - 0.02, 0.75 * hh, 0.32 * hw, 0, -0.1);
      for (let k = 0; k < 9; k++) {
        const a = k / 9 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), back = sa < 0 ? 1.3 : 0.8;
        spike(cx + ca * 0.5 * hw, top - 0.32 * hh, cz + sa * 0.5 * hw, (0.5 + 0.25 * ((k * 7) % 3)) * hh * back, 0.26 * hw, -ca * 0.7, sa * 0.75 - 0.25);
      }
      spike(cx, top - 0.35 * hh, cz - 0.55 * hw, 1.0 * hh, 0.3 * hw, 0, -0.75);
      spike(cx + 0.35 * hw, top - 0.35 * hh, cz - 0.5 * hw, 0.85 * hh, 0.26 * hw, -0.55, -0.7);
      spike(cx - 0.35 * hw, top - 0.35 * hh, cz - 0.5 * hw, 0.85 * hh, 0.26 * hw, 0.55, -0.7);
      for (const g of spikes) {
        const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
        g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      }
      hairMat = new THREE.MeshStandardMaterial({ color: 0xffd530, emissive: 0xff9a00, emissiveIntensity: 1.3, roughness: 0.4, metalness: 0.1 });
      groups.set(hairMat, spikes.map(g => g.index ? g : g));
    }
  }
  // fusion par matériau
  const parts = [];
  const mergeGeos = (list) => {
    let n = 0; for (const g of list) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), idx = [];
    let o = 0;
    for (const g of list) {
      const c = g.attributes.position.count;
      pos.set(attrArray(g.attributes.position), o * 3); nor.set(attrArray(g.attributes.normal), o * 3);
      if (g.attributes.uv) uv.set(attrArray(g.attributes.uv), o * 2);
      si.set(attrArray(g.attributes.skinIndex, Uint16Array), o * 4); sw.set(attrArray(g.attributes.skinWeight), o * 4);
      if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.array[i] + o); else for (let i = 0; i < c; i++) idx.push(o + i);
      o += c;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); out.setIndex(idx);
    return out;
  };
  for (const [mat, list] of groups) parts.push({ material: mat, geometry: mergeGeos(list) });

  // ----- cuisson des animations
  const sm0 = skinnedMeshes[0];
  const clipDefs = {}; let rows = 0;
  const wanted = CLIPS.filter(c => gltf.animations.some(a => a.name === c));
  for (const cn of wanted) {
    const a = gltf.animations.find(x => x.name === cn), loop = LOOPING.has(cn);
    const n = Math.max(2, loop ? Math.round(a.duration * FPS) : Math.ceil(a.duration * FPS) + 1);
    clipDefs[cn] = { start: rows, n, loop, clip: a, dur: a.duration }; rows += n;
  }
  const nb = bones.length, W = nb * 4, data = new Float32Array(W * rows * 4);
  const mixer = new THREE.AnimationMixer(scene);
  const K = new THREE.Matrix4();
  for (const cn of wanted) {
    const d = clipDefs[cn], action = mixer.clipAction(d.clip); action.play();
    for (let f = 0; f < d.n; f++) {
      mixer.setTime(Math.min(d.dur, f / FPS));
      scene.updateMatrixWorld(true); skeleton.update();
      for (let b = 0; b < nb; b++) {
        _tmp.fromArray(skeleton.boneMatrices, b * 16);
        K.copy(sm0.bindMatrixInverse).multiply(_tmp).multiply(sm0.bindMatrix); K.premultiply(sm0.matrixWorld);
        K.toArray(data, ((d.start + f) * W + b * 4) * 4);
      }
    }
    action.stop(); mixer.uncacheAction(d.clip);
  }
  const tex = new THREE.DataTexture(data, W, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.needsUpdate = true; tex.generateMipmaps = false;
  const clips = {}; for (const cn of wanted) clips[cn] = { start: clipDefs[cn].start, n: clipDefs[cn].n, loop: clipDefs[cn].loop };
  // taille : hauteur de la pose Idle
  const rig = new CharRig(parts, tex, clips, cap, def.height, name);
  return rig;
}

// ------------------------------------------------------------------ cheval : animation par texture de sommets (morph cuit)
export class HorseRig {
  constructor(geometry, material, posTex, rows, cap) {
    this.cap = cap; this.n = 0; this.rows = rows; this.height = 1;
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); this.anim.setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); this.color.setUsage(THREE.DynamicDrawUsage);
    this.uPos = { value: posTex };
    const mat = material.clone(); mat.roughness = 0.7; mat.metalness = 0;
    mat.onBeforeCompile = sh => {
      sh.uniforms.uPos = this.uPos;
      sh.vertexShader = 'uniform sampler2D uPos; attribute vec3 aAnim;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        'vec3 pa = texelFetch(uPos, ivec2(gl_VertexID, int(aAnim.x)), 0).xyz; vec3 pb = texelFetch(uPos, ivec2(gl_VertexID, int(aAnim.y)), 0).xyz; vec3 transformed = mix(pa, pb, aAnim.z);');
    };
    mat.customProgramCacheKey = () => 'horsebake';
    geometry.setAttribute('aAnim', this.anim);
    const im = new THREE.InstancedMesh(geometry, mat, cap);
    im.instanceColor = this.color; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    dm.onBeforeCompile = sh => {
      sh.uniforms.uPos = this.uPos;
      sh.vertexShader = 'uniform sampler2D uPos; attribute vec3 aAnim;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        'vec3 pa = texelFetch(uPos, ivec2(gl_VertexID, int(aAnim.x)), 0).xyz; vec3 pb = texelFetch(uPos, ivec2(gl_VertexID, int(aAnim.y)), 0).xyz; vec3 transformed = mix(pa, pb, aAnim.z);');
    };
    dm.customProgramCacheKey = () => 'horsebake-depth';
    im.customDepthMaterial = dm;
    this.mesh = im; this.meshes = [im];
  }
  build(scene, shadow) { this.mesh.castShadow = shadow; scene.add(this.mesh); }
  setShadows(on) { this.mesh.castShadow = on; }
  begin() { this.n = 0; }
  // phase : 0..1 du cycle de galop
  add(x, y, z, rot, scale, phase, tint, flash) {
    if (this.n >= this.cap) return;
    const i = this.n++, f = ((phase % 1) + 1) % 1 * this.rows, r0 = Math.floor(f) % this.rows, r1 = (r0 + 1) % this.rows;
    const a = this.anim.array, k = i * 3; a[k] = r0; a[k + 1] = r1; a[k + 2] = f - Math.floor(f);
    const cs = Math.cos(rot) * scale, sn = Math.sin(rot) * scale, m = this.mesh.instanceMatrix.array, o = i * 16;
    m[o] = cs; m[o + 1] = 0; m[o + 2] = -sn; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = scale; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = sn; m[o + 9] = 0; m[o + 10] = cs; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const col = this.color.array, fl = flash || 0;
    if (tint) { col[k] = tint.r + fl; col[k + 1] = tint.g + fl; col[k + 2] = tint.b + fl; } else { const v = 1 + fl * 1.5; col[k] = col[k + 1] = col[k + 2] = v; }
  }
  end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; this.mesh.instanceMatrix.needsUpdate = true; this.anim.needsUpdate = true; this.color.needsUpdate = true; }
}

async function buildHorse(cap) {
  const gltf = await load('models/horse/Horse.glb');
  let mesh = null; gltf.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
  const geo = mesh.geometry.clone(), pos = geo.attributes.position, nv = pos.count;
  const morphs = geo.morphAttributes.position || [], rel = geo.morphTargetsRelative !== false;
  const clip = gltf.animations[0], dur = clip.duration, rows = Math.round(dur * FPS);
  const data = new Float32Array(nv * rows * 4), mixer = new THREE.AnimationMixer(gltf.scene);
  mesh.updateMorphTargets && mesh.updateMorphTargets();
  const action = mixer.clipAction(clip); action.play();
  // normalisation : longueur 2.45 m, pieds au sol, tête vers +z
  for (let f = 0; f < rows; f++) {
    mixer.setTime(f / FPS);
    const inf = mesh.morphTargetInfluences || [];
    for (let v = 0; v < nv; v++) {
      let x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
      for (let m = 0; m < morphs.length; m++) {
        const w = inf[m] || 0; if (!w) continue;
        const a = morphs[m]; x += w * a.getX(v); y += w * a.getY(v); z += w * a.getZ(v);
      }
      const o = (f * nv + v) * 4; data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = 1;
    }
  }
  // recentrage / mise à l'échelle appliqués une fois pour toutes (taille mesurée sur la pose animée)
  let minY = Infinity, cx = 0, cz = 0, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < data.length; i += 4) { minY = Math.min(minY, data[i + 1]); cx += data[i]; cz += data[i + 2]; minZ = Math.min(minZ, data[i + 2]); maxZ = Math.max(maxZ, data[i + 2]); }
  const sc = 2.45 / (maxZ - minZ);
  cx /= data.length / 4; cz /= data.length / 4;
  for (let i = 0; i < data.length; i += 4) { data[i] = (data[i] - cx) * sc; data[i + 1] = (data[i + 1] - minY) * sc; data[i + 2] = (data[i + 2] - cz) * sc; }
  const tex = new THREE.DataTexture(data, nv, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  geo.deleteAttribute('normal'); geo.morphAttributes = {};
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); // les positions viennent de la texture
  const ia = geo.index.array, rev = new Uint32Array(ia.length); for (let i = 0; i < ia.length; i += 3) { rev[i] = ia[i]; rev[i + 1] = ia[i + 2]; rev[i + 2] = ia[i + 1]; }   // le modèle d'origine a l'enroulement inversé
  g2.setIndex(new THREE.BufferAttribute(rev, 1));
  // normales : calculées sur la pose moyenne (dessus du cycle)
  const tmpG = new THREE.BufferGeometry(); const p0 = new Float32Array(nv * 3); for (let v = 0; v < nv; v++) { p0[v * 3] = data[v * 4]; p0[v * 3 + 1] = data[v * 4 + 1]; p0[v * 3 + 2] = data[v * 4 + 2]; }
  tmpG.setAttribute('position', new THREE.BufferAttribute(p0, 3)); tmpG.setIndex(new THREE.BufferAttribute(rev, 1)); tmpG.computeVertexNormals();
  g2.setAttribute('normal', tmpG.attributes.normal);
  const mat = mesh.material.clone(); mat.vertexColors = false;
  return new HorseRig(g2, mat, tex, rows, cap);
}

// ------------------------------------------------------------------ décor instancié (props, arbres, rochers…)
const hexCache = new Map();
export async function loadHexModel(name) {
  if (hexCache.has(name)) return hexCache.get(name);
  const gltf = await load(`models/hex/${name}.gltf`);
  gltf.scene.updateMatrixWorld(true);
  hexCache.set(name, gltf.scene);
  return gltf.scene;
}
// fusionne les meshes d'un modèle en une géométrie unique (matériau partagé)
export function flattenModel(scene) {
  const list = []; let material = null;
  scene.traverse(o => { if (o.isMesh) { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); list.push(g); material = material || o.material; } });
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = []; let o = 0;
  for (const g of list) {
    const c = g.attributes.position.count; pos.set(attrArray(g.attributes.position), o * 3); nor.set(attrArray(g.attributes.normal), o * 3); if (g.attributes.uv) uv.set(attrArray(g.attributes.uv), o * 2);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.array[i] + o); else for (let i = 0; i < c; i++) idx.push(o + i);
    o += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.setIndex(idx);
  return { geometry: out, material };
}

// ------------------------------------------------------------------ bibliothèque
const CAPS = { hero_ssj: 8, knight_sword: 40, knight_2h: 70, rogue_xbow: 70, barb_axe: 16, barb_2h: 4, sk_minion: 430, sk_warrior: 340, sk_warrior_big: 30, sk_rogue: 200, sk_mage: 24 };
export async function loadLibrary(scene, Q, onProgress) {
  const lib = { chars: {}, horse: null, ok: false };
  const cache = new Map();
  const names = Object.keys(CHARS); let done = 0;
  try {
    for (const nm of names) {
      const rig = await buildChar(nm, CHARS[nm], CAPS[nm] || 40, cache);
      rig.build(scene, !!Q.unitShadow); lib.chars[nm] = rig;
      onProgress && onProgress(++done / (names.length + 1));
    }
    lib.horse = await buildHorse(150); lib.horse.build(scene, !!Q.unitShadow);
    onProgress && onProgress(1);
    lib.ok = true;
  } catch (e) { console.error('Chargement des modèles 3D impossible, retour aux modèles intégrés :', e); lib.ok = false; }
  lib.setShadows = on => { for (const r of Object.values(lib.chars)) r.setShadows(on); if (lib.horse) lib.horse.setShadows(on); };
  lib.begin = () => { for (const r of Object.values(lib.chars)) r.begin(); if (lib.horse) lib.horse.begin(); };
  lib.end = () => { for (const r of Object.values(lib.chars)) r.end(); if (lib.horse) lib.horse.end(); };
  return lib;
}
