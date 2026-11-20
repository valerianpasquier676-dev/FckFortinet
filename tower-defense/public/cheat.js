// Mode triche (réservé à l'ordinateur hôte) : rendu du kaméhaméha, de la boule d'énergie et de l'aura de Super Saiyan.
import * as THREE from 'three';

const T = window.TD;

export class CheatFX {
  constructor(scene, gfx, fx) {
    this.scene = scene; this.gfx = gfx; this.fx = fx;
    this.clock = 0;
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).rotateX(Math.PI / 2);
    const mk = (r, color, op) => {
      const m = new THREE.Mesh(cyl, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }));
      m.frustumCulled = false; m.visible = false; m.renderOrder = 6; m.userData.r = r; this.scene.add(m); return m;
    };
    this.beams = [];
    for (let i = 0; i < 4; i++) {
      this.beams.push({ core: mk(0.16, new THREE.Color(1.6, 2.4, 4.5), 0.95), mid: mk(0.36, new THREE.Color(0.12, 0.5, 2.4), 0.5), out: mk(0.55, new THREE.Color(0.04, 0.2, 1.5), 0.26) });
    }
    const orbG = new THREE.SphereGeometry(1, 20, 14);
    const mkOrb = (color, op) => { const m = new THREE.Mesh(orbG, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false })); m.visible = false; m.frustumCulled = false; m.renderOrder = 6; this.scene.add(m); return m; };
    this.orbs = []; for (let i = 0; i < 6; i++) this.orbs.push({ a: mkOrb(new THREE.Color(0.4, 0.9, 4), 0.9), b: mkOrb(new THREE.Color(2.5, 3.5, 6), 0.9) });
    this.lasers = [];
    for (let i = 0; i < 8; i++) {
      const mkL = (r, color, op) => { const m = new THREE.Mesh(cyl, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false })); m.frustumCulled = false; m.visible = false; m.renderOrder = 6; m.userData.r = r; this.scene.add(m); return m; };
      this.lasers.push({ a: mkL(0.05, new THREE.Color(5, 0.8, 0.6), 0.95), b: mkL(0.05, new THREE.Color(5, 0.8, 0.6), 0.95), g: mkL(0.2, new THREE.Color(1.6, 0.1, 0.1), 0.3) });
    }
    this.hits = []; for (let i = 0; i < 4; i++) this.hits.push(mkOrb(new THREE.Color(0.6, 1.2, 4), 0.7));
    this.auras = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(orbG, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.0, 0.25), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
      m.visible = false; m.frustumCulled = false; m.renderOrder = 5; this.scene.add(m); this.auras.push(m);
    }
    this._q = new THREE.Quaternion(); this._z = new THREE.Vector3(0, 0, 1); this._d = new THREE.Vector3();
  }

  // beams : liste [pid, ox, oy, oz, dx, dy, dz, w, len] (x10 / x1000) ; charging : [{x,y,z,rot,t}] ; ssj : [{x,y,z}]
  update(dt, beams, charging, ssj, lasers) {
    this.clock += dt;
    const R = Math.random, fx = this.fx;
    for (const b of this.beams) b.core.visible = b.mid.visible = b.out.visible = false;
    for (const h of this.hits) h.visible = false;
    beams.forEach((e, i) => {
      const b = this.beams[i]; if (!b) return;
      const ox = e[1] / 10, oy = e[2] / 10, oz = e[3] / 10, dx = e[4] / 1000, dy = e[5] / 1000, dz = e[6] / 1000, w = e[7] / 10, len = e[8] / 10;
      this._d.set(dx, dy, dz); this._q.setFromUnitVectors(this._z, this._d);
      const pulse = 1 + 0.1 * Math.sin(this.clock * 38 + i) + 0.05 * Math.sin(this.clock * 71);
      for (const k of ['core', 'mid', 'out']) {
        const m = b[k], r = w * m.userData.r * (k === 'core' ? pulse : 1 + (pulse - 1) * 1.6);
        m.position.set(ox + dx * len / 2, oy + dy * len / 2, oz + dz * len / 2); m.quaternion.copy(this._q); m.scale.set(r, r, len); m.visible = true;
      }
      // impact : première intersection avec le sol
      let hit = len;
      for (let t = 2; t < len; t += 2) if (oy + dy * t < T.terrainHeight(ox + dx * t, oz + dz * t)) { hit = t; break; }
      const h = this.hits[i]; if (h) { h.position.set(ox + dx * hit, oy + dy * hit, oz + dz * hit); h.scale.setScalar(w * (0.9 + 0.25 * Math.sin(this.clock * 30))); h.visible = true; }
      const hx = ox + dx * hit, hy = oy + dy * hit, hz = oz + dz * hit;
      // étincelles bleues le long du faisceau et à l'impact
      for (let k = 0; k < 10; k++) {
        const t = R() * Math.min(120, len), x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
        fx.spark.emit(x + (R() - 0.5) * w * 0.8, y + (R() - 0.5) * w * 0.8, z + (R() - 0.5) * w * 0.8, (R() - 0.5) * 8, (R() - 0.5) * 8, (R() - 0.5) * 8, 0.35, 0.5, 0.05, 0.4, 0.8, 3, 1, 0.8, 0.95, 3, 0, 0, 1);
      }
      for (let k = 0; k < 14; k++) fx.spark.emit(hx, hy + 0.5, hz, (R() - 0.5) * 30, R() * 24, (R() - 0.5) * 30, 0.8, 0.45, 0.05, 0.5, 0.9, 3, 1, 0.9, 0.95, 3, 0, 22, 0.3);
      if (R() < 0.5) fx.flame.emit(hx + (R() - 0.5) * w, hy, hz + (R() - 0.5) * w, (R() - 0.5) * 6, 6 + R() * 8, (R() - 0.5) * 6, 0.7, w * 0.5, w * 1.1, 0.4, 0.75, 1, 0.8, 0.2, 0.3, 1, 0, -1, 1);
      if (R() < 0.4) this.gfx.flashLight(ox, oy, oz, 0x66aaff, 260, 0.15);
      if (R() < 0.4) this.gfx.flashLight(hx, hy + 2, hz, 0x77bbff, 320, 0.2);
      fx.shake = Math.min(0.9, fx.shake + dt * 2);
    });
    for (const l of this.lasers) l.a.visible = l.b.visible = l.g.visible = false;
    (lasers || []).forEach((e, i) => {
      const l = this.lasers[i]; if (!l) return;
      const ox = e[1] / 10, oy = e[2] / 10, oz = e[3] / 10, dx = e[4] / 1000, dy = e[5] / 1000, dz = e[6] / 1000, len = e[7] / 10;
      this._d.set(dx, dy, dz); this._q.setFromUnitVectors(this._z, this._d);
      const px = dz * 0.09, pz = -dx * 0.09, flick = 1 + 0.25 * Math.sin(this.clock * 90 + i);
      [[l.a, 1], [l.b, -1], [l.g, 0]].forEach(([m, s]) => {
        const r = m.userData.r * flick;
        m.position.set(ox + dx * len / 2 + px * s, oy + dy * len / 2, oz + dz * len / 2 + pz * s); m.quaternion.copy(this._q); m.scale.set(r, r, len); m.visible = true;
      });
      const hx = ox + dx * len, hy = oy + dy * len, hz = oz + dz * len;
      for (let k = 0; k < 4; k++) fx.spark.emit(hx, hy, hz, (R() - 0.5) * 9, R() * 8, (R() - 0.5) * 9, 0.35, 0.3, 0.04, 1, 0.5, 0.3, 1, 1, 0.2, 0.1, 0, 14, 0.4);
      if (R() < 0.3) this.gfx.flashLight(hx, hy + 0.5, hz, 0xff3020, 120, 0.1);
    });
    // boule d'énergie qui grossit pendant la charge
    this.orbs.forEach(o => { o.a.visible = o.b.visible = false; });
    charging.forEach((c, i) => {
      const o = this.orbs[i]; if (!o) return;
      const s = 0.15 + Math.min(1, c.t / 0.9) * (c.big ? 1.5 : 1.0), jit = 1 + 0.12 * Math.sin(this.clock * 50 + i);
      const x = c.x + Math.sin(c.rot) * 0.9, y = c.y + 1.3, z = c.z + Math.cos(c.rot) * 0.9;
      o.a.position.set(x, y, z); o.a.scale.setScalar(s * 1.6 * jit); o.a.visible = true;
      o.b.position.set(x, y, z); o.b.scale.setScalar(s * 0.8 * jit); o.b.visible = true;
      for (let k = 0; k < 3; k++) { const a = R() * 6.283, d = 2 + R() * 2, e = (R() - 0.5) * 3; fx.spark.emit(x + Math.cos(a) * d, y + e, z + Math.sin(a) * d, -Math.cos(a) * d * 2.2, -e * 2.2, -Math.sin(a) * d * 2.2, 0.45, 0.28, 0.05, 0.4, 0.8, 3, 1, 0.8, 0.95, 3, 0, 0, 0.5); }
      this.gfx.flashLight(x, y, z, 0x66aaff, 90 * (c.t / 0.9 + 0.2), 0.1);
    });
    // aura dorée des Super Saiyan
    this.auras.forEach(m => { m.visible = false; });
    ssj.forEach((p, i) => {
      const m = this.auras[i]; if (!m) return;
      const k = 1 + 0.08 * Math.sin(this.clock * 20 + i * 2);
      m.position.set(p.x, p.y + 1.0, p.z); m.scale.set(1.1 * k, 1.75 * k, 1.1 * k); m.material.opacity = 0.2 + 0.07 * Math.sin(this.clock * 13); m.visible = true;
      for (let n = 0; n < 4; n++) {
        const a = R() * 6.283, rr = 0.3 + R() * 0.7;
        fx.flame.emit(p.x + Math.cos(a) * rr, p.y + R() * 0.8, p.z + Math.sin(a) * rr, (R() - 0.5) * 0.8, 3 + R() * 4, (R() - 0.5) * 0.8, 0.55, 1.5, 0.25, 1, 0.85, 0.2, 0.75, 1, 0.55, 0.05, 0, -1, 0.4);
      }
      if (R() < 0.3) fx.spark.emit(p.x + (R() - 0.5), p.y + R() * 2, p.z + (R() - 0.5), (R() - 0.5) * 6, (R() - 0.5) * 6, (R() - 0.5) * 6, 0.18, 0.7, 0.05, 1, 1, 0.8, 1, 0.9, 0.95, 3, 0, 0, 1);
      if (R() < 0.5) this.gfx.flashLight(p.x, p.y + 1.2, p.z, 0xffc830, 110, 0.12);
    });
  }
}
