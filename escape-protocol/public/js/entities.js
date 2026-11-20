// Représentations 3D : butin, objets, avatars des joueurs, ennemis (têtes extrudées), têtes à ressusciter, leurres.
import * as THREE from 'three';
import { LOOT, PICKUPS, ENEMIES, PLAYER } from './shared.js';
import { buildFace } from './faces.js';
import { makeLabel } from './textures.js';
import { glowTextures } from './world.js';

const LOOT_BY_ID = Object.fromEntries(LOOT.map(l => [l.id, l]));
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

export function glowSprite(color = 'w', size = 2, opacity = 0.6) {
  const t = glowTextures();
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t[color], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }));
  s.scale.set(size, size, 1); return s;
}

// ------------------------------------------------------------------ BUTIN
export function makeLootMesh(typeId, withGlow = true) {
  const def = LOOT_BY_ID[typeId] || LOOT[0];
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: def.color, metalness: 0.65, roughness: 0.35, emissive: def.color, emissiveIntensity: 0.22 });
  let geo;
  if (def.shape === 'box') geo = new THREE.BoxGeometry(...def.dims);
  else if (def.shape === 'cyl') geo = new THREE.CylinderGeometry(def.dims[0], def.dims[0], def.dims[1], 16);
  else if (def.shape === 'sphere') geo = new THREE.SphereGeometry(def.dims[0], 16, 12);
  else geo = new THREE.ConeGeometry(def.dims[0], def.dims[1], 14);
  const m = new THREE.Mesh(geo, mat); m.rotation.set(...def.rot); g.add(m);
  if (def.cap) { const c = new THREE.Mesh(new THREE.CylinderGeometry(def.dims[0] * 1.02, def.dims[0] * 1.02, 0.08, 16), new THREE.MeshStandardMaterial({ color: def.cap, roughness: 0.5 })); c.position.y = def.dims[1] / 2 + 0.03; g.add(c); }
  if (def.handle) { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 8), new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 0.9, roughness: 0.3 })); h.position.set(0.5, 0.45, 0); g.add(h); }
  if (typeId === 'statue') { const hd = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 10), mat); hd.position.y = 0.85; g.add(hd); }
  if (withGlow) { const s = glowSprite('w', 1.6, 0.28); s.material.color.set(def.color); s.position.y = 0.1; g.add(s); g.userData.glow = s; }
  g.userData.def = def;
  return g;
}

// ------------------------------------------------------------------ OBJETS
export function makePickupMesh(kind) {
  const g = new THREE.Group(), col = PICKUPS[kind].color;
  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.3, emissive: c, emissiveIntensity: 0.25, ...o });
  if (kind === 'battery') {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.42, 12), std(0xffdd33)); g.add(b);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 10), std(0xcccccc)); t.position.y = 0.25; g.add(t);
  } else if (kind === 'medkit') {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.38, 0.28), std(0xf2f2f2)); g.add(b);
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.02), new THREE.MeshBasicMaterial({ color: 0xff2020 })); c1.position.z = 0.15; g.add(c1);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.02), new THREE.MeshBasicMaterial({ color: 0xff2020 })); c2.position.z = 0.15; g.add(c2);
  } else if (kind === 'soda') {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.34, 14), std(0x25d9ff)); g.add(b);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.04, 14), std(0xdddddd)); t.position.y = 0.19; g.add(t);
  } else if (kind === 'flashbang') {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.34, 14), std(0x888888)); g.add(b);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.08, 14), new THREE.MeshBasicMaterial({ color: 0xffee00 })); band.position.y = 0.05; g.add(band);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 8), std(0xcccccc)); t.position.y = 0.2; g.add(t);
  } else if (kind === 'pistol') {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.1), std(0x2a2a2a)); g.add(b);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.3, 0.1), std(0x3a3a3a)); h.position.set(-0.12, -0.2, 0); g.add(h);
  } else {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.45, 0.3), std(0x222222)); g.add(b);
    for (const sx of [-0.2, 0.2]) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 16), std(0xff55ff)); s.rotation.x = Math.PI / 2; s.position.set(sx, 0, 0.16); g.add(s); }
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.02, 6, 12, Math.PI), std(0x999999)); h.position.y = 0.22; g.add(h);
  }
  const s = glowSprite('w', 1.3, 0.35); s.material.color.set(col); g.add(s);
  return g;
}

// ------------------------------------------------------------------ MODÈLE "EN MAIN" (vue FPS)
export class ViewModel {
  constructor(camera) {
    this.group = new THREE.Group(); camera.add(this.group);
    const mk = (geo, color, emissive = 0) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false })); m.renderOrder = 999; return m; };
    // lampe torche
    this.torch = new THREE.Group();
    const body = mk(new THREE.CylinderGeometry(0.03, 0.038, 0.28, 12), 0x0d0d10); body.rotation.x = Math.PI / 2; this.torch.add(body);
    const head = mk(new THREE.CylinderGeometry(0.052, 0.034, 0.09, 14), 0x08080a); head.rotation.x = Math.PI / 2; head.position.z = -0.17; this.torch.add(head);
    this.lens = mk(new THREE.CircleGeometry(0.05, 14), 0xfff3c8); this.lens.rotation.y = Math.PI; this.lens.position.z = -0.218; this.torch.add(this.lens);
    this.flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTextures().w, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, opacity: 0.55 })); this.flare.scale.set(0.2, 0.2, 1); this.flare.position.z = -0.26; this.flare.renderOrder = 1000; this.torch.add(this.flare);
    this.torch.position.set(0.3, -0.27, -0.55); this.torch.rotation.set(0.02, -0.06, 0); this.torch.scale.setScalar(0.62); this.group.add(this.torch);
    // objet porté
    this.carry = new THREE.Group(); this.carry.position.set(-0.18, -0.32, -0.6); this.group.add(this.carry);
    this.carryType = null;
    // pistolet
    this.gun = new THREE.Group(); this.gun.position.set(0.24, -0.25, -0.5); this.gun.scale.setScalar(0.7); this.gun.visible = false; this.group.add(this.gun);
    this.gun.add(mk(new THREE.BoxGeometry(0.06, 0.07, 0.3), 0x15151a));
    const gh = mk(new THREE.BoxGeometry(0.05, 0.14, 0.07), 0x15151a); gh.position.set(0, -0.09, 0.1); gh.rotation.x = 0.25; this.gun.add(gh);
    this.recoil = 0;
  }
  setCarry(typeId) {
    if (this.carryType === typeId) return; this.carryType = typeId;
    while (this.carry.children.length) this.carry.remove(this.carry.children[0]);
    if (!typeId) return;
    const m = makeLootMesh(typeId, false); m.scale.setScalar(0.55);
    m.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.depthTest = false; o.renderOrder = 998; } });
    this.carry.add(m);
  }
  setLight(on, k) { this.lens.material.color.setRGB(on ? 1 : 0.1, on ? 0.95 * k : 0.1, on ? 0.78 * k : 0.1); this.flare.visible = on; this.flare.material.opacity = 0.55 * k; }
}

// ------------------------------------------------------------------ AVATAR des autres joueurs
export class Avatar {
  constructor(scene, info) {
    this.scene = scene; this.info = info;
    this.group = new THREE.Group(); scene.add(this.group);
    const col = new THREE.Color(info.color).multiplyScalar(0.55);
    const suit = new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: 0x9a7058, roughness: 0.85 });
    const body = new THREE.Group(); this.body = body; this.group.add(body);
    const add = (geo, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    add(new THREE.BoxGeometry(0.52, 0.62, 0.3), suit, 0, 1.05, 0);
    add(new THREE.BoxGeometry(0.46, 0.26, 0.28), dark, 0, 0.7, 0);
    this.legL = new THREE.Group(); this.legR = new THREE.Group(); this.legL.position.set(-0.13, 0.62, 0); this.legR.position.set(0.13, 0.62, 0); body.add(this.legL, this.legR);
    add(new THREE.BoxGeometry(0.2, 0.62, 0.22), dark, 0, -0.31, 0, this.legL); add(new THREE.BoxGeometry(0.2, 0.62, 0.22), dark, 0, -0.31, 0, this.legR);
    this.armL = new THREE.Group(); this.armR = new THREE.Group(); this.armL.position.set(-0.36, 1.3, 0); this.armR.position.set(0.36, 1.3, 0); body.add(this.armL, this.armR);
    add(new THREE.BoxGeometry(0.16, 0.56, 0.18), suit, 0, -0.26, 0, this.armL); add(new THREE.BoxGeometry(0.16, 0.56, 0.18), suit, 0, -0.26, 0, this.armR);
    add(new THREE.BoxGeometry(0.36, 0.45, 0.2), dark, 0, 1.08, 0.24);                    // sac à dos
    this.head = new THREE.Group(); this.head.position.y = 1.55; body.add(this.head);
    add(new THREE.SphereGeometry(0.2, 14, 12), skin, 0, 0, 0, this.head);
    add(new THREE.SphereGeometry(0.215, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), suit, 0, 0.02, 0, this.head);   // casque
    add(new THREE.BoxGeometry(0.3, 0.1, 0.06), new THREE.MeshBasicMaterial({ color: 0x66e8ff }), 0, 0.02, -0.17, this.head); // visière
    // lampe torche
    this.torch = new THREE.Group(); this.torch.position.set(0, 1.3, 0); this.group.add(this.torch);
    add(new THREE.CylinderGeometry(0.04, 0.05, 0.3, 10), dark, 0.3, 0, -0.35, this.torch).rotation.x = Math.PI / 2;
    this.spot = new THREE.SpotLight(0xfff1d6, 21, 30, 0.55, 0.75, 1.0); this.spot.castShadow = false; this.spot.position.set(0.3, 0, -0.4);
    this.torch.add(this.spot, this.spot.target); this.spot.target.position.set(0.3, 0, -8);
    const coneLen = 9, cone = new THREE.Mesh(new THREE.ConeGeometry(2.9, coneLen, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff1d6, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.geometry.translate(0, -coneLen / 2, 0); cone.rotation.x = -Math.PI / 2; cone.position.set(0.3, 0, -0.4); this.torch.add(cone); this.cone = cone;
    // pseudo + micro
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLabel(info.name, info.color), depthTest: false, transparent: true })); this.label.scale.set(1.6, 0.4, 1); this.label.position.y = 2.25; this.label.renderOrder = 10; this.group.add(this.label);
    this.mic = glowSprite('g', 0.7, 0.0); this.mic.position.y = 2.65; this.group.add(this.mic);
    this.carryHolder = new THREE.Group(); this.carryHolder.position.set(0, 1.0, -0.4); this.group.add(this.carryHolder); this.carryType = null;
    // état interpolé
    this.x = 0; this.z = 0; this.y = 1.7; this.yaw = 0; this.pitch = 0; this.tx = 0; this.tz = 0; this.ty = 1.7; this.tyaw = 0; this.tpitch = 0;
    this.crouch = 0; this.walk = 0; this.phase = 0; this.alive = true; this.speaking = false; this.fl = true; this.first = true;
  }
  setInfo(info) { this.info = info; }
  setSpectated(v) { this.spectated = v; this.body.visible = !v; this.label.visible = !v; this.mic.visible = !v; this.spot.intensity = v ? 52 : 21; }
  setTarget(x, y, z, yaw, pitch, crouch, fl, speaking) {
    this.tx = x; this.tz = z; this.ty = y; this.tyaw = yaw; this.tpitch = pitch; this.crouchT = crouch ? 1 : 0; this.fl = !!fl; this.speaking = !!speaking;
    if (this.first) { this.x = x; this.z = z; this.yaw = yaw; this.first = false; }
  }
  setCarry(typeId) {
    if (this.carryType === typeId) return; this.carryType = typeId;
    while (this.carryHolder.children.length) this.carryHolder.remove(this.carryHolder.children[0]);
    if (typeId) { const m = makeLootMesh(typeId, false); m.scale.setScalar(0.7); this.carryHolder.add(m); }
  }
  update(dt, t) {
    const px = this.x, pz = this.z;
    this.x = damp(this.x, this.tx, 16, dt); this.z = damp(this.z, this.tz, 16, dt);
    this.yaw += angDiff(this.tyaw, this.yaw) * (1 - Math.exp(-18 * dt)); this.pitch = damp(this.pitch, this.tpitch, 14, dt);
    const sp = Math.hypot(this.x - px, this.z - pz) / Math.max(dt, 1e-3);
    this.walk = damp(this.walk, Math.min(1, sp / 6), 10, dt); this.phase += sp * dt * 2.1;
    this.crouch = damp(this.crouch, this.crouchT || 0, 12, dt);
    this.group.position.set(this.x, 0, this.z); this.group.rotation.y = this.yaw;
    this.body.scale.y = 1 - this.crouch * 0.38; this.body.position.y = 0;
    const sw = Math.sin(this.phase) * 0.7 * this.walk;
    this.legL.rotation.x = sw; this.legR.rotation.x = -sw; this.armL.rotation.x = -sw * 0.8; this.armR.rotation.x = -1.35 + this.pitch * 0.4;
    this.head.rotation.x = this.pitch * 0.6;
    this.torch.position.y = 1.3 - this.crouch * 0.45; this.torch.rotation.x = this.pitch;
    this.label.position.y = 2.25 - this.crouch * 0.6;
    this.spot.visible = this.fl; this.cone.visible = this.fl && !this.spectated;
    this.mic.material.opacity = damp(this.mic.material.opacity, this.speaking ? 0.9 : 0, 14, dt);
  }
  dispose() { this.scene.remove(this.group); }
}

// ------------------------------------------------------------------ ENNEMI (tête 3D extrudée)
export class BotView {
  constructor(scene, info, sfx, index) {
    this.scene = scene; this.def = ENEMIES[info.key]; this.id = info.id; this.sfx = sfx;
    this.group = new THREE.Group(); scene.add(this.group); this.group.visible = false;
    this.pivot = new THREE.Group(); this.group.add(this.pivot);
    this.aura = glowSprite('w', 6 * this.def.size, 0.5); this.aura.material.color.set(this.def.color); this.aura.position.y = 1.9; this.group.add(this.aura);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(1.0, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false })); this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = 0.03; this.group.add(this.shadow);
    this.x = 0; this.z = 0; this.tx = 0; this.tz = 0; this.state = 0; this.frozen = 0; this.heading = 0; this.speed = 0; this.yaw = 0; this.first = true; this.ready = false; this.t0 = Math.random() * 10;
    this.hit = 0; this.blind = 0;
    this.stars = new THREE.Group(); this.group.add(this.stars); this.stars.visible = false;
    for (let i = 0; i < 3; i++) { const s = glowSprite('w', 0.55, 0.95); s.material.color.set('#ffe14d'); this.stars.add(s); }
    sfx.hum && sfx.ctx && sfx.hum(this.id, 46 + index * 6);
    const h = 2.7 * this.def.size;
    buildFace('/assets/faces/' + this.def.img, { height: h, depth: 0.75 * this.def.size, res: 128 }).then(({ group, width, height }) => {
      this.face = group; this.faceH = height; this.pivot.add(group); this.ready = true;
    }).catch((e) => console.warn(e));
  }
  setTarget(x, z, heading, state, frozen, speed, blind) {
    this.tx = x; this.tz = z; this.heading = heading; this.state = state; this.frozen = frozen; this.speed = speed; this.blind = blind || 0;
    if (this.first) { this.x = x; this.z = z; this.first = false; }
  }
  update(dt, t, nearest, listenerPos) {
    const px = this.x, pz = this.z;
    this.x = damp(this.x, this.tx, 14, dt); this.z = damp(this.z, this.tz, 14, dt);
    const st = this.state;                       // 0 dormant 1 patrol 2 investigate 3 chase 4 search 5 recover 6 windup 7 charge 8 tired 9 track
    const visible = st !== 0 && st !== 11; this.group.visible = visible && this.ready;
    if (!visible || !this.ready) { if (this.sfx.ctx) this.sfx.updateHum(this.id, this.x, this.z, 0, false); return; }
    const chasing = st === 3 || st === 6 || st === 7 || st === 5 || this.frozen;
    // orientation : vers le joueur le plus proche en chasse, sinon vers où il marche
    let want = Math.PI / 2 - this.heading;
    if (nearest && (chasing || st === 4 || st === 8)) want = Math.atan2(nearest.x - this.x, nearest.z - this.z);
    if (st === 4 || st === 2) want += Math.sin(t * 1.6 + this.t0) * 0.7;      // regarde autour de lui
    this.yaw += angDiff(want, this.yaw) * (1 - Math.exp(-(chasing ? 9 : 4) * dt));
    this.group.position.set(this.x, 0, this.z);
    this.pivot.rotation.y = this.yaw;
    const sp = Math.hypot(this.x - px, this.z - pz) / Math.max(dt, 1e-3);
    const fh = this.faceH || 2.7;
    let bob = Math.sin(t * 2.2 + this.t0) * 0.1, tilt = Math.sin(t * 1.7 + this.t0) * 0.05, lean = Math.min(0.5, sp * 0.03), shake = 0, scl = 1, red = 0;
    if (st === 3) { bob = Math.sin(t * 9 + this.t0) * 0.08; scl = 1.06; tilt = Math.sin(t * 7 + this.t0) * 0.09; red = 0.5; }
    if (st === 6) { shake = 0.07; scl = 1.15 + Math.sin(t * 40) * 0.03; red = 1; }
    if (st === 7) { lean = 0.55; scl = 1.2; red = 1; }
    if (st === 8) { tilt = 0.7 + Math.sin(t * 3) * 0.1; bob = -0.3; }
    if (st === 5) { shake = 0.035; red = 0.7; scl = 1.1; }
    if (this.frozen) { bob = 0; tilt = 0; lean = 0; scl = 1.04; }
    if (st === 10) { bob = -0.25 + Math.sin(t * 4) * 0.04; tilt = 0.55 + Math.sin(t * 3) * 0.12; lean = 0.2; scl = 0.96; red = 0; }
    if (this.blind > 0.05 && st !== 10) { shake = Math.max(shake, 0.05 * this.blind); scl *= 1 - 0.05 * this.blind; }
    this.stars.visible = st === 10;
    if (st === 10) this.stars.children.forEach((s, i) => { const a = t * 5 + i * 2.1; s.position.set(this.x + Math.cos(a) * 0.9 - this.x, fh * 0.55 + 1.5 + Math.sin(t * 3 + i) * 0.1, Math.sin(a) * 0.9); });
    this.pivot.position.set((Math.random() - 0.5) * shake, fh * 0.55 + 0.35 + bob + (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    this.pivot.rotation.z = tilt; this.pivot.rotation.x = lean * 0.4; this.pivot.scale.setScalar(scl);
    this.aura.position.y = this.pivot.position.y; this.aura.material.opacity = (chasing ? 0.7 : 0.38) + Math.sin(t * 5 + this.t0) * 0.08; this.aura.material.color.set(st === 10 ? '#999999' : this.blind > 0.2 ? '#ffffff' : red > 0.8 ? '#ff2020' : this.def.color);
    this.shadow.scale.setScalar(1.1 * this.def.size * (1 - bob * 0.2));
    // l'ennemi se "fige" => teinte bleutée
    if (this.face) this.face.traverse(o => { if (o.isMesh) o.material.forEach(m => m.emissive.setRGB(this.frozen ? 0.15 : 1, this.frozen ? 0.3 : 1, this.frozen ? 0.9 : 1)); });
    if (this.sfx.ctx) {
      const d = listenerPos ? Math.hypot(listenerPos.x - this.x, listenerPos.z - this.z) : 99;
      this.sfx.updateHum(this.id, this.x, this.z, this.frozen ? 0.2 : 1, chasing);
    }
  }
  dispose() { this.scene.remove(this.group); }
}

// ------------------------------------------------------------------ TÊTE À RESSUSCITER (REPO)
export class HeadView {
  constructor(scene, info) {
    this.scene = scene; this.info = info; this.group = new THREE.Group(); scene.add(this.group);
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9a784, roughness: 0.8, emissive: new THREE.Color(info.color), emissiveIntensity: 0.25 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), skin); head.position.y = 0.3; this.group.add(head);
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: info.color, roughness: 0.6 })); helm.position.y = 0.32; this.group.add(helm);
    for (const sx of [-0.1, 0.1]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.1), new THREE.MeshBasicMaterial({ color: 0x000000 })); e.position.set(sx, 0.32, 0.275); this.group.add(e); }
    const x = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.08), new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0 })); this.group.add(x);
    this.glow = glowSprite('w', 3, 0.5); this.glow.material.color.set(info.color); this.glow.position.y = 0.4; this.group.add(this.glow);
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLabel('☠ ' + info.name, info.color), depthTest: false, transparent: true })); this.label.scale.set(1.9, 0.48, 1); this.label.position.y = 1.2; this.label.renderOrder = 10; this.group.add(this.label);
    this.ring = null; this.prog = -1;
  }
  set(x, z, progress, t) {
    this.group.position.set(x, 0, z); this.group.children[0].position.y = 0.3 + Math.sin(t * 2) * 0.04;
    this.glow.material.opacity = 0.4 + Math.sin(t * 3) * 0.15;
    if (Math.abs(progress - this.prog) > 0.01) {
      this.prog = progress; if (this.ring) { this.group.remove(this.ring); this.ring.geometry.dispose(); this.ring = null; }
      if (progress > 0.01) { this.ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.85, 32, 1, 0, Math.PI * 2 * progress), new THREE.MeshBasicMaterial({ color: 0x66ff99, side: THREE.DoubleSide, depthTest: false, transparent: true })); this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.05; this.ring.renderOrder = 11; this.group.add(this.ring); }
    }
  }
  dispose() { this.scene.remove(this.group); }
}

// ------------------------------------------------------------------ ENCEINTE LEURRE
export class DecoyView {
  constructor(scene, ev) {
    this.scene = scene; this.until = performance.now() + ev.dur * 1000;
    this.group = new THREE.Group(); this.group.position.set(ev.x, 0.3, ev.z); scene.add(this.group);
    this.group.add(makePickupMesh('boombox'));
    this.g = glowSprite('w', 4, 0.6); this.g.material.color.set('#ff55ff'); this.group.add(this.g);
  }
  update(t) { this.g.scale.setScalar(3.5 + Math.abs(Math.sin(t * 8)) * 1.6); }
  get done() { return performance.now() > this.until; }
  dispose() { this.scene.remove(this.group); }
}
