// Effets : particules (feu, fumée, étincelles, poussière), explosions, éclats de pierre, ondes de choc, impacts au sol,
// projectiles (flèches, carreaux, boulets, météores) avec traînées.
import * as THREE from 'three';
import { spriteTex, stoneTex } from './tex.js';
import { rng, clamp } from './util.js';

const T = window.TD;
const PI2 = Math.PI * 2;

class Layer {
  constructor(scene, max, tex, additive) {
    this.max = max; this.cur = 0; this.high = 0; this.additive = additive;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 4); this.c1 = new Float32Array(max * 4);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { map: { value: tex }, uScale: { value: 800 }, uFogC: { value: new THREE.Color() }, uFogD: { value: 0.002 }, uLight: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float uScale; uniform float uFogD; varying vec4 vC; varying float vFog;
        void main(){ vC = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); float d = -mv.z; gl_PointSize = clamp(aSize * uScale / max(d, 0.5), 0.0, 900.0);
          vFog = 1.0 - exp(-pow(uFogD * d, 2.0)); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 uFogC; uniform vec3 uLight; varying vec4 vC; varying float vFog;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); float a = t.a * vC.a;
          ${additive ? 'gl_FragColor = vec4(vC.rgb * a * (1.0 - vFog), a * (1.0 - vFog));' : 'vec3 c = mix(vC.rgb * uLight, uFogC, vFog * 0.9); gl_FragColor = vec4(c, a);'} }`,
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = additive ? 3 : 2;
    scene.add(this.pts);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r0, g0, b0, a0, r1, g1, b1, a1, grav, drag) {
    const i = this.cur; this.cur = (this.cur + 1) % this.max;
    if (i + 1 > this.high) this.high = i + 1;
    const p = i * 3, c = i * 4;
    this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z; this.vel[p] = vx; this.vel[p + 1] = vy; this.vel[p + 2] = vz;
    this.life[i] = this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1;
    this.c0[c] = r0; this.c0[c + 1] = g0; this.c0[c + 2] = b0; this.c0[c + 3] = a0;
    this.c1[c] = r1; this.c1[c + 1] = g1; this.c1[c + 2] = b1; this.c1[c + 3] = a1;
    this.grav[i] = grav; this.drag[i] = drag;
  }
  update(dt) {
    let top = 0;
    for (let i = 0; i < this.high; i++) {
      let l = this.life[i];
      if (l <= 0) { this.size[i] = 0; continue; }
      l -= dt; this.life[i] = l;
      if (l <= 0) { this.size[i] = 0; this.col[i * 4 + 3] = 0; continue; }
      top = i + 1;
      const t = 1 - l / this.maxLife[i], p = i * 3, c = i * 4, d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[p] *= d; this.vel[p + 1] = this.vel[p + 1] * d - this.grav[i] * dt; this.vel[p + 2] *= d;
      this.pos[p] += this.vel[p] * dt; this.pos[p + 1] += this.vel[p + 1] * dt; this.pos[p + 2] += this.vel[p + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      this.col[c] = this.c0[c] + (this.c1[c] - this.c0[c]) * t; this.col[c + 1] = this.c0[c + 1] + (this.c1[c + 1] - this.c0[c + 1]) * t;
      this.col[c + 2] = this.c0[c + 2] + (this.c1[c + 2] - this.c0[c + 2]) * t; this.col[c + 3] = this.c0[c + 3] + (this.c1[c + 3] - this.c0[c + 3]) * t;
    }
    this.high = Math.max(top, 0);
    this.geo.setDrawRange(0, this.high);
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aCol.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true;
  }
}

export class FX {
  constructor(gfx, Q) {
    this.gfx = gfx; this.scene = gfx.scene; this.Q = Q;
    const n = Q.particles;
    this.smoke = new Layer(this.scene, Math.floor(n * 0.4), spriteTex('smoke'), false);
    this.dust = new Layer(this.scene, Math.floor(n * 0.15), spriteTex('soft'), false);
    this.flame = new Layer(this.scene, Math.floor(n * 0.25), spriteTex('flame'), true);
    this.spark = new Layer(this.scene, Math.floor(n * 0.25), spriteTex('soft'), true);
    this.layers = [this.smoke, this.dust, this.flame, this.spark];
    this.shake = 0; this.R = rng(99);
    this.cullD2 = 260 * 260; this.cam = gfx.camera.position;

    // anneaux d'onde de choc
    const ringTex = spriteTex('ring');
    this.rings = [];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffb060, fog: false }));
      m.rotation.x = -Math.PI / 2; m.visible = false; m.userData = { t: 0, max: 1, r: 1 }; m.renderOrder = 4; this.scene.add(m); this.rings.push(m);
    }
    // marques de brûlure au sol
    const decalGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(decalGeo, new THREE.MeshBasicMaterial({ map: spriteTex('scorch'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, color: 0xffffff }), 90);
    this.decals.count = 0; this.decals.frustumCulled = false; this.decals.renderOrder = 1; this.scene.add(this.decals); this.nDecal = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color();

    // éclats de pierre / terre
    const st = stoneTex(128, 3, 4);
    this.chunkN = Q.shadow ? 200 : 100;
    this.chunks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.3, 0.35), new THREE.MeshStandardMaterial({ map: st.map, color: 0xb0a89a, roughness: 0.95 }), this.chunkN);
    this.chunks.count = this.chunkN; this.chunks.frustumCulled = false; this.chunks.castShadow = false;
    this.cd = []; for (let i = 0; i < this.chunkN; i++) this.cd.push({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, sx: 0, sy: 0, sz: 0, l: 0, s: 1 });
    this.chunkI = 0; this.scene.add(this.chunks);
    for (let i = 0; i < this.chunkN; i++) { this._m.makeScale(0, 0, 0); this.chunks.setMatrixAt(i, this._m); }

    // projectiles
    const matP = new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 0.6, metalness: 0.2 });
    const arrowG = new THREE.CylinderGeometry(0.022, 0.022, 1.0, 5).rotateX(Math.PI / 2);
    this.arrows = new THREE.InstancedMesh(arrowG, new THREE.MeshStandardMaterial({ color: 0xd8c8a0, roughness: 0.7, emissive: 0x201408 }), 260);
    this.bolts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.6 }), 60);
    this.boulders = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.7, 1), new THREE.MeshStandardMaterial({ color: 0x55524e, roughness: 0.9, emissive: 0x401400, emissiveIntensity: 0.6 }), 40);
    this.meteors = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.5, 1), new THREE.MeshStandardMaterial({ color: 0x2a1408, emissive: 0xff5a10, emissiveIntensity: 2.4, roughness: 0.8 }), 40);
    for (const m of [this.arrows, this.bolts, this.boulders, this.meteors]) { m.count = 0; m.frustumCulled = false; m.castShadow = false; this.scene.add(m); }
    this.arrows.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(260 * 3).fill(1), 3);
    this.zoneLights = [];

    // zones de feu (rendu via particules)
    this.zones = [];
    this.fireAcc = 0;
    const cres = document.createElement('canvas'); cres.width = 128; cres.height = 64;
    const cx = cres.getContext('2d'); cx.strokeStyle = '#fff'; cx.lineWidth = 12; cx.lineCap = 'round';
    const gr = cx.createLinearGradient(0, 0, 128, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    cx.strokeStyle = gr; cx.beginPath(); cx.arc(64, 120, 90, Math.PI * 1.15, Math.PI * 1.85); cx.stroke();
    const ct = new THREE.CanvasTexture(cres);
    this.slashes = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), new THREE.MeshBasicMaterial({ map: ct, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide }));
      m.visible = false; m.userData = { t: 0 }; m.renderOrder = 5; this.scene.add(m); this.slashes.push(m);
    }
  }

  setViewport(h, fov) {
    const s = h / (2 * Math.tan(fov * Math.PI / 360));
    for (const l of this.layers) l.mat.uniforms.uScale.value = s;
  }
  setShadows(on) { }

  // ----- primitives d'émission
  fireP(x, y, z, size = 1, up = 3) {
    const R = this.R;
    this.flame.emit(x + (R() - 0.5) * 0.2 * size, y, z + (R() - 0.5) * 0.2 * size, (R() - 0.5) * 0.5, up * (0.7 + R() * 0.6), (R() - 0.5) * 0.5, 0.5 + R() * 0.35, 0.9 * size, 0.2 * size,
      1, 0.72, 0.28, 0.9, 0.9, 0.18, 0.04, 0, -1.5, 0.5);
  }
  smokeP(x, y, z, size = 1, dark = 0.3, life = 3, up = 2) {
    const R = this.R, d = dark;
    this.smoke.emit(x + (R() - 0.5) * 0.4, y, z + (R() - 0.5) * 0.4, (R() - 0.5) * 0.8 + 0.5, up * (0.6 + R() * 0.6), (R() - 0.5) * 0.8, life * (0.7 + R() * 0.6), 1.2 * size, 5.5 * size,
      d, d, d, 0.55, d * 1.4 + 0.1, d * 1.4 + 0.1, d * 1.5 + 0.1, 0, -0.4, 0.6);
  }
  sparkP(x, y, z, vx, vy, vz, life = 0.8, size = 0.18, hot = 1) {
    this.spark.emit(x, y, z, vx, vy, vz, life, size, size * 0.3, 1, 0.65 + hot * 0.25, 0.2, 1, 1, 0.3, 0.05, 0, 14, 0.2);
  }
  dustP(x, y, z, n = 8, spread = 3, size = 2, col = [0.5, 0.45, 0.36]) {
    const R = this.R;
    for (let i = 0; i < n; i++) {
      const a = R() * PI2, s = R() * spread;
      this.dust.emit(x + Math.cos(a) * 0.4, y + 0.2, z + Math.sin(a) * 0.4, Math.cos(a) * s, 0.4 + R() * 1.4, Math.sin(a) * s, 1.0 + R() * 1.2, size * 0.5, size * (1.6 + R()),
        col[0], col[1], col[2], 0.5, col[0] * 0.9, col[1] * 0.9, col[2] * 0.9, 0, -0.5, 1.8);
    }
  }
  bloodP(x, y, z, n = 5) {
    const R = this.R;
    for (let i = 0; i < n; i++) this.dust.emit(x, y, z, (R() - 0.5) * 3, R() * 2.5, (R() - 0.5) * 3, 0.4 + R() * 0.3, 0.12, 0.05, 0.45, 0.04, 0.04, 0.8, 0.25, 0.02, 0.02, 0, 12, 0.5);
  }
  hitP(x, y, z, col = [1, 0.8, 0.4]) {
    const R = this.R;
    for (let i = 0; i < 6; i++) this.spark.emit(x, y, z, (R() - 0.5) * 6, R() * 4 + 1, (R() - 0.5) * 6, 0.3 + R() * 0.3, 0.14, 0.03, col[0], col[1], col[2], 1, 1, 0.4, 0.1, 0, 12, 0.5);
  }
  chunk(x, y, z, vx, vy, vz, size = 1) {
    const c = this.cd[this.chunkI]; this.chunkI = (this.chunkI + 1) % this.chunkN;
    const R = this.R;
    c.x = x; c.y = y; c.z = z; c.vx = vx; c.vy = vy; c.vz = vz; c.rx = R() * 6; c.ry = R() * 6; c.rz = R() * 6;
    c.sx = (R() - 0.5) * 12; c.sy = (R() - 0.5) * 12; c.sz = (R() - 0.5) * 12; c.l = 3 + R() * 3; c.s = size * (0.5 + R());
  }
  ring(x, y, z, radius, life = 0.6, color = 0xffb060) {
    let r = this.rings.find(m => !m.visible) || this.rings[0];
    r.position.set(x, y + 0.15, z); r.userData = { t: 0, max: life, r: radius }; r.visible = true; r.material.color.setHex(color); r.scale.setScalar(0.1);
  }
  decal(x, z, radius) {
    const i = this.nDecal++ % 90; this.decals.count = Math.min(90, this.nDecal);
    this._e.set(0, Math.random() * 6.28, 0); this._q.setFromEuler(this._e);
    this._p.set(x, T.terrainHeight(x, z) + 0.06, z); this._s.set(radius * 2.2, 1, radius * 2.2); this._m.compose(this._p, this._q, this._s);
    this.decals.setMatrixAt(i, this._m); this.decals.instanceMatrix.needsUpdate = true;
  }
  slash(x, y, z, rot, scale = 1, color = 0xfff2d0, vertical = false) {
    const m = this.slashes.find(s => !s.visible) || this.slashes[0];
    m.position.set(x + Math.sin(rot) * 1.4 * scale, y, z + Math.cos(rot) * 1.4 * scale); m.rotation.set(vertical ? 0 : -0.5, rot + Math.PI / 2, vertical ? 0.6 : 0, 'YXZ');
    m.rotation.set(0, rot, 0); m.rotateX(-Math.PI / 2 + 0.7); m.rotateZ((Math.random() - 0.5) * 0.7);
    m.scale.setScalar(scale); m.material.color.setHex(color); m.userData.t = 0; m.visible = true;
  }

  explosion(x, y, z, radius, kind) {
    const R = this.R, q = this.Q.particles / 3800;
    const near = Math.hypot(x - this.cam.x, z - this.cam.z);
    this.shake = Math.min(1.2, this.shake + clamp((radius / 6) * 0.5 * (1 - near / 150), 0, 1));
    const k = radius / 6;
    if (kind === 3) {                               // effondrement de rempart
      this.dustP(x, y, z, 26 * q + 6, 9, 5, [0.62, 0.58, 0.5]);
      for (let i = 0; i < 18; i++) this.chunk(x, y + 2, z, (R() - 0.5) * 12, 4 + R() * 9, (R() - 0.5) * 12, 2.2);
      for (let i = 0; i < 6; i++) this.smokeP(x + (R() - 0.5) * 6, y + 1 + R() * 3, z + (R() - 0.5) * 6, 3, 0.35, 5, 2);
      this.ring(x, y, z, 14, 0.9, 0xd8c8a8);
      this.gfx.flashLight(x, y + 5, z, 0xffb070, 80, 0.5);
      return;
    }
    if (kind === 5) { this.dustP(x, y, z, 14 * q + 4, 6, 3, [0.55, 0.5, 0.42]); this.ring(x, y, z, radius * 1.3, 0.5, 0xffd8a0); for (let i = 0; i < 4; i++) this.chunk(x, y + 0.5, z, (R() - 0.5) * 7, 3 + R() * 4, (R() - 0.5) * 7, 0.8); return; }
    const big = kind === 1 || kind === 4;
    const nf = Math.floor((26 + 22 * k) * q) + 8;
    for (let i = 0; i < nf; i++) {
      const a = R() * PI2, s = R() * radius * 1.2, up = 2 + R() * 7 * (big ? 1.3 : 1);
      this.flame.emit(x + Math.cos(a) * s * 0.3, y + 0.4, z + Math.sin(a) * s * 0.3, Math.cos(a) * s * 0.8, up, Math.sin(a) * s * 0.8, 0.5 + R() * 0.7, 1.4 * k + 1.2, 3.8 * k + 1, 1, 0.8, 0.35, 0.95, 0.9, 0.22, 0.05, 0, -2, 1.5);
    }
    for (let i = 0; i < Math.floor((18 + 10 * k) * q) + 6; i++) {
      const a = R() * PI2, s = R() * radius * 0.7;
      this.smokeP(x + Math.cos(a) * s * 0.5, y + 1 + R() * 2, z + Math.sin(a) * s * 0.5, 1.8 * k + 0.8, 0.18 + R() * 0.12, 3.5 + R() * 2.5, 3 + R() * 4);
    }
    for (let i = 0; i < Math.floor(50 * q) + 10; i++) {
      const a = R() * PI2, s = 4 + R() * 14 * k;
      this.sparkP(x, y + 0.6, z, Math.cos(a) * s, 6 + R() * 16, Math.sin(a) * s, 0.7 + R() * 1.0, 0.2 + R() * 0.12);
    }
    this.dustP(x, y, z, Math.floor(14 * q) + 4, radius * 1.4, 3.2);
    for (let i = 0; i < 9; i++) this.chunk(x, y + 0.3, z, (R() - 0.5) * 12 * k, 4 + R() * 10, (R() - 0.5) * 12 * k, 0.7);
    this.ring(x, y, z, radius * (big ? 1.9 : 1.5), big ? 0.8 : 0.55);
    this.decal(x, z, radius * (big ? 1.3 : 1));
    this.gfx.flashLight(x, y + 3, z, 0xffa050, big ? 260 : 150, big ? 0.7 : 0.5);
  }

  // ----- mise à jour par frame
  update(dt, light, fog, nearCam) {
    const R = this.R, fogC = fog.color, fogD = fog.density;
    for (const l of this.layers) {
      l.mat.uniforms.uFogC.value.copy(fogC); l.mat.uniforms.uFogD.value = fogD; l.mat.uniforms.uLight.value.copy(light);
      l.update(dt);
    }
    for (const m of this.rings) if (m.visible) {
      const u = m.userData; u.t += dt; const k = u.t / u.max;
      if (k >= 1) { m.visible = false; continue; }
      m.scale.setScalar(Math.max(0.1, u.r * (1 - Math.pow(1 - k, 2.2)))); m.material.opacity = (1 - k) * 0.9;
    }
    for (const m of this.slashes) if (m.visible) {
      m.userData.t += dt; const k = m.userData.t / 0.22;
      if (k >= 1) { m.visible = false; continue; }
      m.material.opacity = 1 - k; m.scale.setScalar(m.scale.x * (1 + dt * 2));
    }
    // éclats
    const m4 = this._m, q = this._q, e = this._e, p = this._p, s = this._s;
    for (let i = 0; i < this.chunkN; i++) {
      const c = this.cd[i];
      if (c.l <= 0) continue;
      c.l -= dt;
      if (c.l <= 0) { m4.makeScale(0, 0, 0); this.chunks.setMatrixAt(i, m4); continue; }
      c.vy -= 22 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.rx += c.sx * dt; c.ry += c.sy * dt; c.rz += c.sz * dt;
      const gy = T.terrainHeight(c.x, c.z) + 0.15;
      if (c.y < gy && c.vy < 0) { c.y = gy; c.vy *= -0.3; c.vx *= 0.6; c.vz *= 0.6; c.sx *= 0.5; c.sy *= 0.5; c.sz *= 0.5; }
      const sc = c.s * Math.min(1, c.l * 2);
      e.set(c.rx, c.ry, c.rz); q.setFromEuler(e); p.set(c.x, c.y, c.z); s.set(sc, sc, sc); m4.compose(p, q, s); this.chunks.setMatrixAt(i, m4);
    }
    this.chunks.instanceMatrix.needsUpdate = true;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    // zones de feu persistantes
    for (const z of this.zones) {
      const n = Math.ceil(z.r * z.r * 0.12 * dt * 30 * (this.Q.particles / 3800));
      for (let i = 0; i < n; i++) { const a = R() * PI2, d = Math.sqrt(R()) * z.r; this.fireP(z.x + Math.cos(a) * d, T.terrainHeight(z.x, z.z), z.z + Math.sin(a) * d, 1.3, 2.5); }
      if (R() < dt * 8) this.smokeP(z.x + (R() - 0.5) * z.r, 1, z.z + (R() - 0.5) * z.r, 1.5, 0.2, 3, 3);
    }
  }
  setZones(list) { this.zones = list; }

  // ----- projectiles : tableau de {k,x,y,z,vx,vy,vz,fire}
  drawProjectiles(list, dt) {
    const m4 = this._m, q = this._q, p = this._p, s = this._s, R = this.R;
    let na = 0, nb = 0, nc = 0, nm = 0;
    const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1);
    for (const j of list) {
      dir.set(j.vx, j.vy, j.vz); const sp = dir.length(); if (sp > 0.01) dir.multiplyScalar(1 / sp);
      p.set(j.x, j.y, j.z);
      if (j.k === 0 || j.k === 1 || j.k === 4) {
        if (na >= 260) continue;
        q.setFromUnitVectors(z, dir); s.set(1, 1, 1); m4.compose(p, q, s); this.arrows.setMatrixAt(na, m4);
        const col = j.k === 4 ? [0.3, 0.2, 0.15] : j.k === 1 ? [3, 1.4, 0.5] : [0.9, 0.85, 0.7];
        if (this.arrows.instanceColor) this.arrows.instanceColor.setXYZ(na, col[0], col[1], col[2]);
        na++;
        if (j.k === 1) { this.fireP(j.x, j.y, j.z, 0.5, 0.5); if (R() < 0.4) this.sparkP(j.x, j.y, j.z, (R() - 0.5), (R() - 0.5), (R() - 0.5), 0.4, 0.1); }
        else if (R() < 0.5 && j.k === 0) this.spark.emit(j.x, j.y, j.z, 0, 0, 0, 0.18, 0.1, 0.02, 1, 0.95, 0.85, 0.35, 1, 0.9, 0.7, 0, 0, 0);
      } else if (j.k === 2) {
        if (nb >= 60) continue;
        q.setFromUnitVectors(z, dir); s.set(1, 1, 1); m4.compose(p, q, s); this.bolts.setMatrixAt(nb++, m4);
        this.spark.emit(j.x, j.y, j.z, 0, 0, 0, 0.25, 0.22, 0.04, 1, 0.9, 0.7, 0.5, 1, 0.8, 0.5, 0, 0, 0);
      } else if (j.k === 3) {
        if (nc >= 40) continue;
        const t = performance.now() * 0.004 + j.id; q.setFromAxisAngle(up, t); s.set(1, 1, 1); m4.compose(p, q, s); this.boulders.setMatrixAt(nc++, m4);
        this.fireP(j.x, j.y, j.z, j.fire ? 1.6 : 1.0, 0.5); this.smokeP(j.x, j.y, j.z, 0.8, 0.2, 2, 0.3);
        if (R() < 0.5) this.sparkP(j.x, j.y, j.z, (R() - 0.5) * 3, (R() - 0.5) * 3, (R() - 0.5) * 3, 0.6, 0.16);
      } else if (j.k === 5) {
        if (nm >= 40) continue;
        s.set(1, 1, 1); q.identity(); m4.compose(p, q, s); this.meteors.setMatrixAt(nm++, m4);
        for (let i = 0; i < 3; i++) this.flame.emit(j.x - dir.x * i * 1.2, j.y - dir.y * i * 1.2, j.z - dir.z * i * 1.2, (R() - 0.5), (R() - 0.5), (R() - 0.5), 0.5, 3.4, 0.5, 1, 0.65, 0.2, 0.95, 0.9, 0.2, 0.05, 0, 0, 1);
        this.smokeP(j.x, j.y, j.z, 2.2, 0.15, 3, 0);
      }
    }
    this.arrows.count = na; this.bolts.count = nb; this.boulders.count = nc; this.meteors.count = nm;
    for (const m of [this.arrows, this.bolts, this.boulders, this.meteors]) { m.instanceMatrix.needsUpdate = true; m.visible = m.count > 0; }
    if (this.arrows.instanceColor) this.arrows.instanceColor.needsUpdate = true;
  }
}
