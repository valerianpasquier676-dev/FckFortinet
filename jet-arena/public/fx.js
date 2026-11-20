// Particules (fumée, feu, étincelles) en un seul draw call par système + traceurs de balles.
import * as THREE from 'three';

const VS = /* glsl */`
attribute float aSize; attribute vec4 aColor;
uniform float uScale;
varying vec4 vColor;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(1.0, -mv.z);
  vColor = aColor;
}`;
const FS = /* glsl */`
varying vec4 vColor;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float a = (1.0 - d*d); a *= a;
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Particles {
  constructor(scene, max, additive) {
    this.max = max; this.i = 0;
    this.pos = new Float32Array(max * 3); this.size = new Float32Array(max); this.color = new Float32Array(max * 4);
    this.vel = new Float32Array(max * 3); this.age = new Float32Array(max); this.life = new Float32Array(max).fill(0);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.c0 = new Float32Array(max * 4); this.c1 = new Float32Array(max * 4);
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos); geo.setAttribute('aSize', this.aSize); geo.setAttribute('aColor', this.aCol);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uScale: { value: 800 } },
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false; this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
  }
  setScale(h, fovDeg) { this.mat.uniforms.uScale.value = (h / 2) / Math.tan((fovDeg * Math.PI) / 360); }
  // c0 / c1 : [r,g,b,a] début / fin
  emit(x, y, z, vx, vy, vz, life, s0, s1, c0, c1) {
    const i = this.i; this.i = (this.i + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.s0[i] = s0; this.s1[i] = s1;
    for (let k = 0; k < 4; k++) { this.c0[i * 4 + k] = c0[k]; this.c1[i * 4 + k] = c1[k]; }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      const L = this.life[i];
      if (L <= 0) { this.size[i] = 0; continue; }
      const a = (this.age[i] += dt);
      if (a >= L) { this.life[i] = 0; this.size[i] = 0; continue; }
      const t = a / L, drag = 1 - Math.min(1, dt * 0.8);
      this.vel[i * 3] *= drag; this.vel[i * 3 + 1] *= drag; this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      for (let k = 0; k < 4; k++) this.color[i * 4 + k] = this.c0[i * 4 + k] + (this.c1[i * 4 + k] - this.c0[i * 4 + k]) * t;
    }
    this.aPos.needsUpdate = this.aSize.needsUpdate = this.aCol.needsUpdate = true;
  }
}

// Traceurs : barres fines orientées selon la vitesse (InstancedMesh)
export class Tracers {
  constructor(scene, max = 700) {
    this.max = max; this.list = [];
    const geo = new THREE.BoxGeometry(0.5, 0.5, 1);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 1.2), toneMapped: false, fog: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._d = new THREE.Vector3();
    this._z = new THREE.Vector3(0, 0, 1);
  }
  add(x, y, z, vx, vy, vz, life = 1.6) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ x, y, z, vx, vy, vz, life });
  }
  update(dt) {
    const keep = [];
    for (const b of this.list) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.life -= dt;
      if (b.life > 0 && b.y > 0) keep.push(b);
    }
    this.list = keep;
    this.mesh.count = keep.length;
    for (let i = 0; i < keep.length; i++) {
      const b = keep[i];
      this._d.set(b.vx, b.vy, b.vz); const sp = this._d.length(); this._d.divideScalar(sp);
      this._q.setFromUnitVectors(this._z, this._d);
      this._p.set(b.x, b.y, b.z); this._s.set(1, 1, 38);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
