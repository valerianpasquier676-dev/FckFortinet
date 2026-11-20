// Effets visuels : traçantes, flashs, impacts, poussière, explosions, fumée, douilles
import * as THREE from 'three';
import { smokeTexture, glowTexture } from './textures.js';

const MATCOL = { 0: 0x999999, 1: 0x9b9b95, 2: 0x8c4a38, 3: 0xd6c9b0, 4: 0x8a6240, 5: 0x9aa0a8, 6: 0xcfcfca };

export class FX {
  constructor(scene, quality) {
    this.scene = scene; this.q = quality; this.t = 0;
    this.smokeTex = smokeTexture(); this.glowTex = glowTexture();
    this.tracers = []; this.parts = []; this.sprites = []; this.decals = []; this.smokes = []; this.flashes = [];
    const lineGeo = new THREE.BoxGeometry(1, 1, 1);
    this.tracerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.6, 1.2), toneMapped: false, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    this.lineGeo = lineGeo;
    this.debrisGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
    this.debrisMats = {}; for (const k of Object.keys(MATCOL)) this.debrisMats[k] = new THREE.MeshStandardMaterial({ color: MATCOL[k], roughness: 0.9 });
    this.decalMat = new THREE.MeshBasicMaterial({ map: this.decalTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, opacity: 0.85 });
    this.decalGeo = new THREE.PlaneGeometry(0.14, 0.14);
    this.flashMat = new THREE.SpriteMaterial({ map: this.glowTex, color: new THREE.Color(3, 2.2, 1), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.maxDecals = quality.decals;
  }
  decalTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 1, 32, 32, 30); g.addColorStop(0, 'rgba(10,10,10,0.95)'); g.addColorStop(0.35, 'rgba(25,25,25,0.7)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  tracer(a, b, w = 1) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = Math.hypot(dx, dy, dz); if (L < 0.5) return;
    const m = new THREE.Mesh(this.lineGeo, this.tracerMat);
    m.scale.set(0.012 * w, 0.012 * w, Math.min(L, 26)); // la traînée n'est dessinée que sur les derniers mètres
    const f = Math.min(1, 26 / L); const sx = a.x + dx * (1 - f) * 0.35, sy = a.y + dy * (1 - f) * 0.35, sz = a.z + dz * (1 - f) * 0.35;
    m.position.set(sx + dx * f * 0.5, sy + dy * f * 0.5, sz + dz * f * 0.5); m.lookAt(b.x, b.y, b.z);
    this.scene.add(m); this.tracers.push({ m, t: 0.07 });
  }
  muzzle(pos, big = 1) {
    const s = new THREE.Sprite(this.flashMat); s.scale.setScalar(0.35 * big); s.position.copy(pos); this.scene.add(s); this.sprites.push({ s, t: 0.05, grow: 0, owned: false });
  }
  impact(pos, n, mat = 1, count = 6) {
    count = Math.min(count, this.q.particles);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.debrisMats[mat] || this.debrisMats[1]);
      m.scale.setScalar(0.5 + Math.random() * 0.8); m.position.copy(pos);
      const sp = 1.5 + Math.random() * 3;
      this.scene.add(m); this.parts.push({ m, v: new THREE.Vector3(n.x * sp + (Math.random() - 0.5) * 2, n.y * sp + Math.random() * 2, n.z * sp + (Math.random() - 0.5) * 2), t: 0.5 + Math.random() * 0.4, rot: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8) });
    }
    this.puff(pos, 1, 0xcfcab8, 0.35);
  }
  decal(pos, n) {
    if (this.q.decals <= 0) return;
    const d = new THREE.Mesh(this.decalGeo, this.decalMat);
    d.position.copy(pos).addScaledVector(n, 0.012); d.lookAt(pos.clone().add(n)); d.rotation.z = Math.random() * 6;
    this.scene.add(d); this.decals.push(d);
    if (this.decals.length > this.maxDecals) { const o = this.decals.shift(); this.scene.remove(o); }
  }
  puff(pos, n = 4, color = 0xbdb6a6, size = 1.0, life = 1.4, up = 0.6) {
    n = Math.min(n, this.q.particles);
    for (let i = 0; i < n; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.smokeTex, color, transparent: true, opacity: 0.5, depthWrite: false });
      const s = new THREE.Sprite(mat); s.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, Math.random() * 0.3, (Math.random() - 0.5) * 0.5));
      s.scale.setScalar(size * (0.5 + Math.random() * 0.6)); this.scene.add(s);
      this.sprites.push({ s, t: life * (0.6 + Math.random() * 0.6), life, v: new THREE.Vector3((Math.random() - 0.5) * 0.6, up * (0.4 + Math.random()), (Math.random() - 0.5) * 0.6), grow: size * 0.8, fade: true });
    }
  }
  // destruction d'un volume : poussière + débris
  debris(box, mat = 1) {
    const c = new THREE.Vector3((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2);
    const sz = new THREE.Vector3(box.x1 - box.x0, box.y1 - box.y0, box.z1 - box.z0);
    this.puff(c, 7, 0xc9c2b2, Math.max(1.2, Math.max(sz.x, sz.z)), 1.8, 0.5);
    const n = Math.min(this.q.particles, 14);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.debrisMats[mat] || this.debrisMats[1]); m.scale.setScalar(1 + Math.random() * 2.5);
      m.position.set(box.x0 + Math.random() * sz.x, box.y0 + Math.random() * sz.y, box.z0 + Math.random() * sz.z);
      this.scene.add(m); this.parts.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4), t: 1.2 + Math.random() * 0.8, rot: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6) });
    }
  }
  explosion(pos, r = 2, big = false) {
    const geo = new THREE.SphereGeometry(1, 12, 10); const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.2, 0.6), toneMapped: false, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(geo, mat); m.position.copy(pos); this.scene.add(m); this.flashes.push({ m, t: 0.35, r: big ? r : r * 0.8 });
    this.puff(pos, big ? 14 : 8, 0x55524c, big ? 3.5 : 2, 2.4, 1.2);
    const l = new THREE.PointLight(0xffa040, 40, 18, 2); l.position.copy(pos); this.scene.add(l); this.flashes.push({ l, t: 0.25 });
  }
  smoke(pos, r = 4.2, dur = 12) {
    const group = { sp: [], t: dur, life: dur };
    const n = Math.min(26, this.q.particles * 2);
    for (let i = 0; i < n; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xdadada, transparent: true, opacity: 0, depthWrite: false });
      const s = new THREE.Sprite(mat); const a = Math.random() * 6.28, rr = Math.random() * r * 0.75;
      s.position.set(pos.x + Math.cos(a) * rr, pos.y + Math.random() * 2.2, pos.z + Math.sin(a) * rr); s.scale.setScalar(2.8 + Math.random() * 2); this.scene.add(s);
      group.sp.push({ s, base: s.scale.x, o: 0.75 + Math.random() * 0.2, ph: Math.random() * 6 });
    }
    this.smokes.push(group);
  }
  shell(pos, dir) {
    if (this.q.particles < 6) return;
    const m = new THREE.Mesh(this.debrisGeo, this.debrisMats[5]); m.scale.set(0.7, 0.7, 1.6); m.position.copy(pos); this.scene.add(m);
    this.parts.push({ m, v: new THREE.Vector3(dir.x * 2 + (Math.random() - 0.5), 1.5 + Math.random(), dir.z * 2 + (Math.random() - 0.5)), t: 0.8, rot: new THREE.Vector3(10, 5, 8), shell: true });
  }
  blood(pos, n) { this.impact(pos, n, 0, 4); const last = this.parts.slice(-4); for (const p of last) p.m.material = this.redMat ||= new THREE.MeshBasicMaterial({ color: 0xaa1111 }); }

  update(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) { const t = this.tracers[i]; t.t -= dt; if (t.t <= 0) { this.scene.remove(t.m); this.tracers.splice(i, 1); } }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i]; p.t -= dt; p.v.y -= 9.8 * dt; p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += p.rot.x * dt; p.m.rotation.y += p.rot.y * dt;
      if (p.m.position.y < 0.03) { p.m.position.y = 0.03; p.v.set(0, 0, 0); p.rot.set(0, 0, 0); }
      if (p.t <= 0) { this.scene.remove(p.m); this.parts.splice(i, 1); }
    }
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const s = this.sprites[i]; s.t -= dt;
      if (s.fade) { s.s.position.addScaledVector(s.v, dt); s.s.scale.addScalar(s.grow * dt * 0.5); s.s.material.opacity = Math.max(0, 0.5 * (s.t / s.life)); }
      if (s.t <= 0) { this.scene.remove(s.s); if (s.s.material !== this.flashMat) s.s.material.dispose(); this.sprites.splice(i, 1); }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]; f.t -= dt;
      if (f.m) { const k = 1 - f.t / 0.35; f.m.scale.setScalar(0.4 + f.r * k); f.m.material.opacity = Math.max(0, 0.95 * (1 - k)); }
      if (f.l) f.l.intensity = Math.max(0, f.t / 0.25) * 40;
      if (f.t <= 0) { if (f.m) { this.scene.remove(f.m); f.m.material.dispose(); f.m.geometry.dispose(); } if (f.l) { this.scene.remove(f.l); f.l.dispose(); } this.flashes.splice(i, 1); }
    }
    this.t += dt;
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const g = this.smokes[i]; g.t -= dt; const age = g.life - g.t;
      const fadeIn = Math.min(1, age / 1.2), fadeOut = Math.min(1, g.t / 2);
      for (const p of g.sp) { p.s.material.opacity = p.o * fadeIn * fadeOut; p.s.scale.setScalar(p.base * (0.9 + 0.1 * Math.sin(this.t * 0.8 + p.ph)) * (0.7 + 0.3 * fadeIn)); p.s.material.rotation += dt * 0.1; }
      if (g.t <= 0) { for (const p of g.sp) { this.scene.remove(p.s); p.s.material.dispose(); } this.smokes.splice(i, 1); }
    }
  }
  clear() {
    for (const t of this.tracers) this.scene.remove(t.m); this.tracers.length = 0;
    for (const p of this.parts) this.scene.remove(p.m); this.parts.length = 0;
    for (const s of this.sprites) this.scene.remove(s.s); this.sprites.length = 0;
    for (const g of this.smokes) for (const p of g.sp) this.scene.remove(p.s); this.smokes.length = 0;
    for (const d of this.decals) this.scene.remove(d); this.decals.length = 0;
  }
}
