// Annecy Drive - showroom 3D : plateau tournant, éclairage de studio et fiche technique de chaque voiture.
import * as THREE from 'three';
import { buildCar, poseCar } from './cars.js';

export class Showroom {
  constructor(renderer, P) {
    this.r = renderer; this.P = P; this.scene = new THREE.Scene(); this.index = 0; this.ang = -0.6; this.zoom = 1; this.t = 0; this.models = {};
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    // fond dégradé
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#0a1020'); g.addColorStop(0.55, '#16223d'); g.addColorStop(1, '#05080f'); x.fillStyle = g; x.fillRect(0, 0, 4, 256);
    const bg = new THREE.CanvasTexture(c); bg.colorSpace = THREE.SRGBColorSpace; this.scene.background = bg;
    // plateau
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.7, 0.12, 64), new THREE.MeshStandardMaterial({ color: 0x0b0f1a, metalness: 0.85, roughness: 0.18 })); disc.position.y = -0.06; this.scene.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.62, 0.03, 8, 96), new THREE.MeshBasicMaterial({ color: 0x3ec1ff })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.002; this.scene.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.012, 8, 96), new THREE.MeshBasicMaterial({ color: 0x1c4f9a })); ring2.rotation.x = Math.PI / 2; ring2.position.y = 0.003; this.scene.add(ring2);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: 0x070a12, roughness: 0.9, metalness: 0.2 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.13; this.scene.add(floor);
    // lumières de studio + carte d'environnement (boîtes à lumière)
    this.scene.add(new THREE.HemisphereLight(0x8aa6ff, 0x101420, 0.5));
    const key = new THREE.SpotLight(0xffffff, 380, 30, 0.6, 0.6, 1.6); key.position.set(4, 7, 5); key.target.position.set(0, 0.5, 0); this.scene.add(key, key.target);
    const rim = new THREE.SpotLight(0x6aa8ff, 320, 30, 0.7, 0.6, 1.6); rim.position.set(-6, 4, -5); rim.target.position.set(0, 0.5, 0); this.scene.add(rim, rim.target);
    const warm = new THREE.SpotLight(0xffb070, 160, 30, 0.7, 0.6, 1.6); warm.position.set(-5, 3, 5); warm.target.position.set(0, 0.5, 0); this.scene.add(warm, warm.target);
    const env = new THREE.Scene(); env.background = new THREE.Color(0x0a0f1c);
    const sb = (w, h, col, pos) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); env.add(m); };
    sb(8, 3, 0xffffff, [0, 7, 0.1]); sb(3, 6, 0xcfe0ff, [7, 3, 2]); sb(3, 6, 0xffe2c0, [-7, 3, 2]); sb(8, 1.2, 0x9fbfff, [0, 1, -8]); sb(10, 0.8, 0x223355, [0, 0.2, 8]);
    const pm = new THREE.PMREMGenerator(renderer); this.scene.environment = pm.fromScene(env, 0.02).texture; this.scene.environmentIntensity = 1.15; pm.dispose();
    for (const id of P.ORDER) {
      const m = buildCar(P.CARS[id]); m.root.visible = false; poseCar(m, { steer: 0 }, { lights: true }); this.scene.add(m.root); this.models[id] = m;
    }
    this.show(0);
  }
  show(i) {
    this.index = (i + this.P.ORDER.length) % this.P.ORDER.length;
    this.P.ORDER.forEach((id, k) => { this.models[id].root.visible = k === this.index; });
    this.zoom = 1;
  }
  get id() { return this.P.ORDER[this.index]; }
  update(dt, w, h) {
    this.t += dt; this.ang += dt * 0.35;
    const m = this.models[this.id], spec = this.P.CARS[this.id];
    const L = spec.length, dist = (L * 1.9 + 3.4) * this.zoom;
    this.camera.aspect = w / h; this.camera.fov = w / h < 1.2 ? 52 : 36; this.camera.updateProjectionMatrix();
    this.camera.position.set(Math.sin(this.ang) * dist, 1.1 + 0.6 * this.zoom, Math.cos(this.ang) * dist);
    this.camera.lookAt(0, 0.62, 0);
    // petit mouvement de suspension (la caisse "respire")
    poseCar(m, { pitch: Math.sin(this.t * 1.2) * 0.004, roll: Math.sin(this.t * 0.9) * 0.004, steer: Math.sin(this.t * 0.7) * 0.25, wheelRot: 0 }, { lights: true });
    this.r.render(this.scene, this.camera);
  }
  drag(dx) { this.ang -= dx * 0.008; }
  wheel(dy) { this.zoom = Math.max(0.55, Math.min(1.8, this.zoom * (1 + dy * 0.001))); }
}

// ---- fiche technique : barres, tableau, courbe couple / puissance
const f1 = v => (Math.round(v * 10) / 10).toString().replace('.', ',');
export function fillSpec(P, id) {
  const c = P.CARS[id], all = P.ORDER.map(k => P.CARS[k]);
  document.getElementById('spec-name').textContent = c.name;
  document.getElementById('spec-sub').textContent = c.sub + ' · ' + c.year;
  const mx = k => Math.max(...all.map(a => a[k])), mn = k => Math.min(...all.map(a => k === 'z' ? a.claim.zeroTo100 : a[k]));
  const rows = [
    ['Puissance', `${c.ps} ch (${c.kw} kW)`, c.ps / mx('ps')],
    ['Couple', `${c.nm} N·m`, c.nm / mx('nm')],
    ['Poids', `${c.curb} kg`, 1 - (c.curb - 900) / 1300],
    ['0 → 100 km/h', `${f1(c.claim.zeroTo100)} s`, 1 - (c.claim.zeroTo100 - 3) / 9],
    ['Vitesse maxi', `${c.claim.vmax} km/h${c.speedLimit ? ' (bridée)' : ''}`, c.claim.vmax / 260],
    ['Rapport poids/puissance', `${f1(c.curb / c.kw)} kg/kW`, 1 - (c.curb / c.kw - 3.5) / 10],
  ];
  document.getElementById('bars').innerHTML = rows.map(r => `<div class="bar"><div class="lbl"><span>${r[0]}</span><b>${r[1]}</b></div><div class="tr"><div class="fl" style="width:${Math.max(4, Math.min(100, r[2] * 100))}%"></div></div></div>`).join('');
  document.getElementById('spec-table').innerHTML = [
    ['Moteur', c.engine], ['Puissance maxi', `${c.ps} ch (${c.kw} kW) à ${c.kwRpm} tr/min`], ['Couple maxi', `${c.nm} N·m à ${c.nmRpm} tr/min`], ['Régime maxi', `${c.redline} tr/min`],
    ['Transmission', c.layout], ['Boîte', `${c.gearbox} — ${c.gears.map(g => f1(g)).join(' / ')}`], ['Pont', f1(c.final)],
    ['Masse (à vide)', `${c.curb} kg (+ conducteur 75 kg simulé)`], ['Dimensions', `${f1(c.length)} × ${f1(c.width)} × ${f1(c.height)} m`], ['Empattement', `${f1(c.wheelbase)} m`], ['Cx · S', `${f1(c.cx)} × ${f1(c.area)} m² = ${(c.cx * c.area).toFixed(2).replace('.', ',')} m²`],
  ].map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('');
  // courbe
  const cv = document.getElementById('curve'), x = cv.getContext('2d'), W = cv.width, H = cv.height; x.clearRect(0, 0, W, H);
  const maxR = Math.ceil(c.limiter / 1000) * 1000, pad = 34;
  const pts = []; for (let r = 800; r <= c.limiter; r += 100) { const t = P.torqueAt(c, r); pts.push([r, t, t * r * Math.PI / 30 / 1000]); }
  const tMax = Math.ceil(Math.max(...pts.map(p => p[1])) / 50) * 50, pMax = Math.ceil(Math.max(...pts.map(p => p[2])) / 50) * 50, sc = Math.max(tMax, pMax);
  x.strokeStyle = 'rgba(255,255,255,.1)'; x.fillStyle = '#93a3c4'; x.font = '11px sans-serif'; x.textAlign = 'center';
  for (let r = 1000; r <= maxR; r += 1000) { const px = pad + (r - 800) / (maxR - 800) * (W - pad - 8); x.beginPath(); x.moveTo(px, 10); x.lineTo(px, H - 20); x.stroke(); x.fillText(r / 1000, px, H - 6); }
  const line = (idx, col) => { x.beginPath(); pts.forEach((p, i) => { const px = pad + (p[0] - 800) / (maxR - 800) * (W - pad - 8), py = H - 20 - p[idx] / sc * (H - 34); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.strokeStyle = col; x.lineWidth = 2.5; x.stroke(); };
  line(1, '#ffb454'); line(2, '#3ec1ff');
  x.textAlign = 'left'; x.fillStyle = '#ffb454'; x.fillText('Couple (N·m)', 38, 14); x.fillStyle = '#3ec1ff'; x.fillText('Puissance (kW)', 130, 14); x.fillStyle = '#93a3c4'; x.fillText('×1000 tr/min', W - 84, 14);
}
