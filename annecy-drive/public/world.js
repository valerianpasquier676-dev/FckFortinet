// Annecy Drive - construction de la scène 3D : ciel, relief, routes, bâtiments, lac, végétation, éclairage public.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const tick = () => new Promise(r => setTimeout(r, 0));
const hash = n => { n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0; n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const QUALITY = {
  low:    { name: 'Bas',    pixelRatio: 0.75, draw: 800,  tree: 0.25, shadow: 0,    terrainStep: 40, tex: 2048, roofs: false, env: false, fog: 0.0012, minArea: 35 },
  medium: { name: 'Moyen',  pixelRatio: 1,    draw: 1500, tree: 0.6,  shadow: 1024, terrainStep: 28, tex: 3072, roofs: true,  env: true,  fog: 0.0007, minArea: 12 },
  high:   { name: 'Élevé',  pixelRatio: 1,    draw: 2600, tree: 1,    shadow: 2048, terrainStep: 22, tex: 4096, roofs: true,  env: true,  fog: 0.0005, minArea: 10 },
};

const LUT = new Uint8Array(256).map((_, i) => Math.round(255 * Math.pow(i / 255, 2.2)));
// constructeur de géométrie à tableaux typés extensibles
class GB {
  constructor(attrs) { this.a = attrs; this.n = 0; this.cap = 4096; this.buf = {}; for (const [k, [sz, T]] of Object.entries(attrs)) this.buf[k] = new T(this.cap * sz); }
  grow() { this.cap *= 2; for (const [k, [sz, T]] of Object.entries(this.a)) { const nb = new T(this.cap * sz); nb.set(this.buf[k]); this.buf[k] = nb; } }
  v(vals) { if (this.n >= this.cap) this.grow(); const n = this.n++; for (const k in vals) { const sz = this.a[k][0], v = vals[k], lin = k === 'color'; for (let i = 0; i < sz; i++) this.buf[k][n * sz + i] = lin ? LUT[Math.max(0, Math.min(255, v[i] | 0))] : v[i]; } }
  geometry() {
    const g = new THREE.BufferGeometry();
    for (const [k, [sz, T]] of Object.entries(this.a)) g.setAttribute(k, new THREE.BufferAttribute(this.buf[k].slice(0, this.n * sz), sz, T === Uint8Array));
    g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}

// bruit de valeur périodique (textures qui se répètent sans couture)
function periodicNoise(size, octaves, seed) {
  const out = new Float32Array(size * size);
  let amp = 1, tot = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = 4 << o, lat = new Float32Array(cells * cells);
    for (let i = 0; i < lat.length; i++) lat[i] = hash(i * 977 + o * 131 + seed);
    const sm = x => x * x * (3 - 2 * x);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x / size * cells, fy = y / size * cells, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
      const a = lat[(iy % cells) * cells + ix % cells], b = lat[(iy % cells) * cells + (ix + 1) % cells], c = lat[((iy + 1) % cells) * cells + ix % cells], d = lat[((iy + 1) % cells) * cells + (ix + 1) % cells];
      out[y * size + x] += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty);
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

export class World {
  constructor(data, renderer, quality = 'medium') {
    this.d = data; this.renderer = renderer; this.qn = quality; this.q = QUALITY[quality];
    this.scene = new THREE.Scene();
    this.tiles = [];
    this.night = 0; this.tod = 15;
    this.pickables = [];
  }

  async build(progress = () => {}) {
    const d = this.d;
    this._lights(); this._sky(); this._clouds();
    progress(0.12, 'Relief et sol…'); await tick();
    this._terrain();
    progress(0.25, 'Routes…'); await tick();
    this._roads();
    progress(0.38, 'Lac et rivières…'); await tick();
    this._water();
    progress(0.45, 'Bâtiments…'); await tick();
    await this._buildings(progress);
    progress(0.88, 'Végétation et éclairage…'); await tick();
    this._vegetation(); this._lamps();
    progress(0.96, 'Repères…'); await tick();
    this._labels();
    this.setQuality(this.qn);
    this.setTimeOfDay(this.tod, true);
    progress(1, 'Prêt');
  }

  // ------------------------------------------------------------------ éclairage, ciel
  _lights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xbfd6ff, 0x6b7a55, 0.9); s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2dd, 2.2); this.sun.castShadow = false;
    this.sun.shadow.camera.left = -70; this.sun.shadow.camera.right = 70; this.sun.shadow.camera.top = 70; this.sun.shadow.camera.bottom = -70;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 500; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
    s.add(this.sun); s.add(this.sun.target);
    s.fog = new THREE.FogExp2(0xc8d8e8, 0.0006);
  }
  _sky() {
    this.sky = new Sky(); this.sky.scale.setScalar(9000);
    const u = this.sky.material.uniforms; u.turbidity.value = 5; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
    this.scene.add(this.sky);
    // étoiles
    const N = 1400, p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const a = Math.random() * Math.PI * 2, y = Math.random() * 0.95 + 0.05, r = Math.sqrt(1 - y * y); p[i * 3] = Math.cos(a) * r * 8000; p[i * 3 + 1] = y * 8000; p[i * 3 + 2] = Math.sin(a) * r * 8000; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.stars.frustumCulled = false; this.scene.add(this.stars);
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(150, 16, 12), new THREE.MeshBasicMaterial({ color: 0xe9eefc, fog: false, transparent: true, opacity: 0 }));
    this.scene.add(this.moon);
    // ciel pour la carte d'environnement (reflets des voitures et du lac)
    this.envScene = new THREE.Scene(); this.envSky = new Sky(); this.envSky.scale.setScalar(9000); this.envScene.add(this.envSky);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
  }
  setTimeOfDay(h, force) {
    this.tod = h;
    const a = (h - 6) / 24 * Math.PI * 2, el = Math.sin(a);
    const dir = new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.93, 0.42).normalize();
    this.sunDir = dir;
    const u = this.sky.material.uniforms; u.sunPosition.value.copy(dir);
    const day = smoothstep(-0.06, 0.2, el), dusk = 1 - smoothstep(0.0, 0.35, Math.abs(el));    // dusk: proche de l'horizon
    this.night = 1 - smoothstep(-0.12, 0.08, el);
    u.rayleigh.value = lerp(0.6, 1.8, day) + dusk * 1.2;
    // lumière directionnelle : soleil le jour, lune la nuit
    if (el > -0.04) { this.sun.color.setRGB(1, lerp(0.62, 0.96, smoothstep(0, 0.4, el)), lerp(0.4, 0.88, smoothstep(0, 0.5, el))); this.sun.intensity = 2.4 * smoothstep(-0.04, 0.22, el) + 0.02; this.lightDir = dir.clone(); }
    else { this.sun.color.setRGB(0.45, 0.55, 0.85); this.sun.intensity = 0.7 * smoothstep(-0.04, -0.25, el) + 0.2; this.lightDir = new THREE.Vector3(-dir.x, Math.abs(dir.y) + 0.3, 0.4).normalize(); }
    this.hemi.intensity = lerp(0.5, 0.95, day); this.hemi.color.setRGB(lerp(0.2, 0.75, day), lerp(0.28, 0.84, day), lerp(0.5, 1, day)); this.hemi.groundColor.setRGB(lerp(0.06, 0.4, day), lerp(0.07, 0.45, day), lerp(0.08, 0.33, day));
    // brouillard
    const fogDay = new THREE.Color(0xc4d7ea), fogDusk = new THREE.Color(0xe2a67c), fogNight = new THREE.Color(0x060a13);
    const f = fogNight.clone().lerp(fogDay, day).lerp(fogDusk, dusk * 0.7 * day * (1 - this.night * 0.5));
    this.scene.fog.color.copy(f); this.scene.fog.density = this.q.fog * lerp(1.5, 1, day);
    this.renderer.toneMappingExposure = lerp(1.7, 0.85, day);
    this.stars.material.opacity = clamp((this.night - 0.35) * 1.6, 0, 1);
    this.moon.material.opacity = clamp((this.night - 0.3) * 1.5, 0, 1); this.moon.position.set(-dir.x, Math.abs(dir.y) * 0.8 + 0.25, -0.5).normalize().multiplyScalar(8400);
    // matériaux sensibles à la nuit
    if (this.winMats) for (const m of this.winMats) m.emissiveIntensity = this.night * 1.4;
    if (this.lampMat) this.lampMat.color.setRGB(lerp(0.75, 1, this.night), lerp(0.75, 0.86, this.night), lerp(0.75, 0.55, this.night));
    if (this.halo) this.halo.forEach(h => { h.material.opacity = this.night * 0.85; h.visible = this.night > 0.05; });
    if (this.cloudMat) { const cu = this.cloudMat.uniforms; cu.sunDir.value.copy(dir); const dk = clamp(day, 0.08, 1); cu.tint.value.setRGB(lerp(0.12, 1, day) * (1 - dusk * 0.0) + dusk * 0.25 * day, lerp(0.14, 0.98, day) - dusk * 0.18 * day, lerp(0.2, 0.96, day) - dusk * 0.4 * day); cu.cover.value = lerp(0.55, 0.95, day); }
    if (this.waterMat) this.waterMat.color.setRGB(lerp(0.02, 0.17, day), lerp(0.05, 0.43, day), lerp(0.09, 0.56, day));
    // carte d'environnement (régénérée de temps en temps)
    if (this.q.env && (force || Math.abs(h - (this._envH ?? -99)) > 0.8 || (Math.abs(h - this._envH) > 23))) this._updateEnv(dir, u);
    this.scene.background = null;
  }
  _updateEnv(dir, u) {
    const e = this.envSky.material.uniforms; e.sunPosition.value.copy(dir); e.rayleigh.value = u.rayleigh.value; e.turbidity.value = u.turbidity.value; e.mieCoefficient.value = u.mieCoefficient.value; e.mieDirectionalG.value = u.mieDirectionalG.value;
    if (this._envRT) this._envRT.dispose();
    this._envRT = this.pmrem.fromScene(this.envScene, 0, 1, 12000);
    this.scene.environment = this._envRT.texture; this.scene.environmentIntensity = lerp(0.12, 0.9, 1 - this.night);
    this._envH = this.tod;
    if (this.waterMat) { this.waterMat.envMap = this._envRT.texture; this.waterMat.needsUpdate = true; }
  }

  _asphaltTex() {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S);
    const n1 = periodicNoise(S, 4, 11), n2 = periodicNoise(S, 2, 77);
    for (let i = 0; i < S * S; i++) { const g = 0.66 + (n1[i] - 0.5) * 0.28 + (hash(i * 31) - 0.5) * 0.12 + (n2[i] > 0.62 ? -0.07 : 0); const v = Math.max(0, Math.min(255, g * 255)); im.data[i * 4] = v; im.data[i * 4 + 1] = v; im.data[i * 4 + 2] = v * 1.02; im.data[i * 4 + 3] = 255; }
    x.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }
  _detailTex() {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S);
    const n = periodicNoise(S, 5, 5);
    for (let i = 0; i < S * S; i++) { const g = 0.62 + (n[i] - 0.5) * 0.55 + (hash(i * 17 + 3) - 0.5) * 0.18; const v = Math.max(0, Math.min(255, g * 255)); im.data[i * 4] = v; im.data[i * 4 + 1] = v; im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    x.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
  }
  _waterNormal() {
    const S = 256, h = periodicNoise(S, 4, 99), c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S);
    const H = (i, j) => h[((j + S) % S) * S + ((i + S) % S)];
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const dx = (H(i + 1, j) - H(i - 1, j)) * 6, dy = (H(i, j + 1) - H(i, j - 1)) * 6, l = Math.hypot(dx, dy, 1), o = (j * S + i) * 4;
      im.data[o] = (-dx / l * 0.5 + 0.5) * 255; im.data[o + 1] = (-dy / l * 0.5 + 0.5) * 255; im.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; im.data[o + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  }
  _clouds() {
    const S = 512, n = periodicNoise(S, 6, 3), c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S);
    for (let i = 0; i < S * S; i++) { const v = Math.max(0, Math.min(1, (n[i] - 0.46) * 3.2)); im.data[i * 4] = 255; im.data[i * 4 + 1] = 255; im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = v * 255; }
    x.putImageData(im, 0, 0);
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: { tex: { value: tex }, time: { value: 0 }, tint: { value: new THREE.Color(1, 1, 1) }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, cover: { value: 0.9 } },
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tex; uniform float time; uniform vec3 tint; uniform vec3 sunDir; uniform float cover; varying vec3 vDir; void main() { float e = vDir.y; if (e < 0.03) discard; vec2 uv = vDir.xz / (e + 0.18) * 0.55 + vec2(time * 0.004, time * 0.0023); vec4 c = texture2D(tex, uv); float a = c.a * smoothstep(0.03, 0.3, e) * cover; float lit = 0.62 + 0.5 * pow(max(dot(vDir, normalize(sunDir)), 0.0), 3.0); gl_FragColor = vec4(tint * lit, a * 0.92); }',
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
    });
    this.cloudDome = new THREE.Mesh(new THREE.SphereGeometry(8600, 32, 16), this.cloudMat); this.cloudDome.frustumCulled = false; this.cloudDome.renderOrder = -5;
    this.scene.add(this.cloudDome);
  }

  // ------------------------------------------------------------------ relief
  _terrain() {
    const d = this.d, step = this.q.terrainStep;
    const nx = Math.ceil(d.W / step) + 1, nz = Math.ceil(d.H / step) + 1;
    const ext = [-2800, -1000, -300], xs = [], zs = [];
    for (const e of ext) xs.push(d.x0 + e); for (let i = 0; i < nx; i++) xs.push(d.x0 + d.W * i / (nx - 1)); for (const e of ext.slice().reverse()) xs.push(d.x1 - e);
    for (const e of ext) zs.push(d.z0 + e); for (let j = 0; j < nz; j++) zs.push(d.z0 + d.H * j / (nz - 1)); for (const e of ext.slice().reverse()) zs.push(d.z1 - e);
    const NX = xs.length, NZ = zs.length;
    const pos = new Float32Array(NX * NZ * 3), uv = new Float32Array(NX * NZ * 2), col = new Float32Array(NX * NZ * 3);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const x = xs[i], z = zs[j], cx = clamp(x, d.x0, d.x1), cz = clamp(z, d.z0, d.z1), k = j * NX + i;
      pos[k * 3] = x; pos[k * 3 + 1] = d.meshY(cx, cz); pos[k * 3 + 2] = z;
      uv[k * 2] = (x - d.x0) / d.W; uv[k * 2 + 1] = (z - d.z0) / d.H;
      const n = 0.93 + 0.14 * hash(i * 7919 + j * 104729); col[k * 3] = n; col[k * 3 + 1] = n; col[k * 3 + 2] = n;
    }
    const idx = new Uint32Array((NX - 1) * (NZ - 1) * 6); let p = 0;
    for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i, b = a + 1, c = a + NX, dd = c + 1;
      idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = dd;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals(); g.computeBoundingSphere();
    this.groundTex = this._paintGround();
    const mat = new THREE.MeshLambertMaterial({ map: this.groundTex, vertexColors: true });
    const detail = this._detailTex();
    mat.onBeforeCompile = sh => {
      sh.uniforms.detailMap = { value: detail };
      sh.fragmentShader = 'uniform sampler2D detailMap;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n float dd = length(vViewPosition); float da = 1.0 - smoothstep(20.0, 260.0, dd); vec3 dt = texture2D(detailMap, vMapUv * 1500.0).rgb; vec3 dt2 = texture2D(detailMap, vMapUv * 170.0).rgb; diffuseColor.rgb *= mix(vec3(1.0), dt * dt2 * 2.4, da * 0.9);');
    };
    this.terrain = new THREE.Mesh(g, mat); this.terrain.receiveShadow = true; this.terrain.frustumCulled = false;
    this.scene.add(this.terrain);
  }
  _paintGround() {
    const d = this.d, S = this.q.tex;
    const cv = document.createElement('canvas'); cv.width = S; cv.height = S; const ctx = cv.getContext('2d');
    const sx = S / d.W, sz = S / d.H, X = x => (x - d.x0) * sx, Z = z => (z - d.z0) * sz;
    ctx.fillStyle = '#8ba35f'; ctx.fillRect(0, 0, S, S);
    const COL = ['#40693a', '#78ab5c', '#93b165', '#b8b36d', '#d9c99b', '#5fa14d'];
    const poly = (arr, ctx2) => { for (let i = 0; i < arr.length; i += 2) { const x = X(arr[i]), z = Z(arr[i + 1]); i ? ctx2.lineTo(x, z) : ctx2.moveTo(x, z); } ctx2.closePath(); };
    for (const L of d.land) {
      ctx.beginPath(); poly(L.outer, ctx); for (const h of L.holes) poly(h, ctx);
      ctx.fillStyle = COL[L.type] || COL[2]; ctx.fill('evenodd');
    }
    // sol urbain sous les bâtiments + trottoirs le long des routes
    ctx.fillStyle = '#a6a49b';
    for (const b of d.buildings) { ctx.beginPath(); poly(b.p, ctx); ctx.fill(); }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = '#a6a49b';
    ctx.lineWidth = 16 * sx; for (const b of d.buildings) { ctx.beginPath(); poly(b.p, ctx); ctx.stroke(); }
    for (const pass of [0, 1]) for (const r of d.roads) {
      if (pass === 0 && r.cls > 4) continue; if (pass === 1 && r.cls !== 6 && r.cls !== 5) continue;
      ctx.strokeStyle = r.cls === 6 ? '#8d8a80' : r.cls === 5 ? '#b7b0a2' : '#b9b7ae'; ctx.lineWidth = Math.max(1.5, (r.width + (r.cls === 6 ? 1.5 : 4.5)) * sx);
      ctx.beginPath(); for (let i = 0; i < r.p.length; i += 2) i ? ctx.lineTo(X(r.p[i]), Z(r.p[i + 1])) : ctx.moveTo(X(r.p[i]), Z(r.p[i + 1])); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); tex.needsUpdate = true;
    return tex;
  }

  // ------------------------------------------------------------------ routes
  _roads() {
    const d = this.d;
    const road = new GB({ position: [3, Float32Array], color: [3, Uint8Array], uv: [2, Float32Array] }), mark = new GB({ position: [3, Float32Array], color: [3, Uint8Array] }), walk = new GB({ position: [3, Float32Array], color: [3, Uint8Array] });
    const CC = [[84, 86, 92], [88, 90, 96], [94, 96, 102], [98, 100, 105], [104, 105, 108], [150, 143, 130], [112, 110, 108]];
    const dense = (p, maxSeg) => {
      const P = []; for (let i = 0; i + 1 < p.length; i += 2) {
        const x = p[i], z = p[i + 1];
        if (!P.length) { P.push([x, z]); continue; }
        const [px, pz] = P[P.length - 1], dist = Math.hypot(x - px, z - pz), n = Math.max(1, Math.ceil(dist / maxSeg));
        for (let k = 1; k <= n; k++) P.push([px + (x - px) * k / n, pz + (z - pz) * k / n]);
      } return P;
    };
    const normals = P => P.map((q, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      return [-tz, tx];
    });
    const ribbon = (B, P, half, yOff, color, ySel) => {
      const N = P.length; if (N < 2) return; const nr = normals(P);
      const L = [], R = [];
      for (let i = 0; i < N; i++) {
        // longueur de mitre
        const a = P[Math.max(0, i - 1)], b = P[i], c = P[Math.min(N - 1, i + 1)];
        let m = 1;
        if (i > 0 && i < N - 1) { let s1x = b[0] - a[0], s1z = b[1] - a[1], s2x = c[0] - b[0], s2z = c[1] - b[1]; const l1 = Math.hypot(s1x, s1z) || 1, l2 = Math.hypot(s2x, s2z) || 1; const cosA = (s1x * s2x + s1z * s2z) / (l1 * l2); m = 1 / Math.max(0.6, Math.sqrt((1 + cosA) / 2)); }
        const w = half * m, y = d.landY(b[0], b[1]) + yOff;
        L.push([b[0] + nr[i][0] * w, y, b[1] + nr[i][1] * w]); R.push([b[0] - nr[i][0] * w, y, b[1] - nr[i][1] * w]);
      }
      const hasUV = !!B.a.uv, cum = [0]; for (let i = 1; i < N; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
      const uu = half * 2 / 5, vtx = (p, u, v) => (hasUV ? B.v({ position: p, color, uv: [u, v / 5] }) : B.v({ position: p, color }));
      for (let i = 0; i + 1 < N; i++) { vtx(L[i], 0, cum[i]); vtx(L[i + 1], 0, cum[i + 1]); vtx(R[i], uu, cum[i]); vtx(R[i], uu, cum[i]); vtx(L[i + 1], 0, cum[i + 1]); vtx(R[i + 1], uu, cum[i + 1]); }
    };
    this._ribbon = ribbon;
    // carrefours : les trottoirs sont interrompus à leur approche
    const JK = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2), jc = new Map();
    for (const r of d.roads) for (let i = 0; i < r.p.length; i += 2) { const k = JK(r.p[i], r.p[i + 1]); jc.set(k, (jc.get(k) || 0) + 1); }
    const jgrid = new Map();
    for (const [k, c] of jc) if (c >= 2) { const [a, b] = k.split(',').map(Number); const x = a / 2, z = b / 2, ck = Math.floor(x / 25) * 4096 + Math.floor(z / 25); let l = jgrid.get(ck); if (!l) jgrid.set(ck, l = []); l.push([x, z]); }
    const nearJ = (x, z, rad) => { const ci = Math.floor(x / 25), cj = Math.floor(z / 25); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = jgrid.get((ci + a) * 4096 + cj + b); if (l) for (const q of l) if (Math.hypot(q[0] - x, q[1] - z) < rad) return true; } return false; };
    const WALKC = [172, 168, 158], CURB = [128, 126, 120];
    const sidewalk = (P, half, side) => {
      const nr = normals(P), off = w => P.map((q, i) => [q[0] + nr[i][0] * side * w, q[1] + nr[i][1] * side * w]);
      ribbon(walk, off(half + 0.95), 0.95, 0.17, WALKC);
      const e = off(half + 0.03), pv = (x, y, z) => walk.v({ position: [x, y, z], color: CURB });
      for (let i = 0; i + 1 < e.length; i++) { const a = e[i], b = e[i + 1], ya = d.landY(a[0], a[1]), yb = d.landY(b[0], b[1]); pv(a[0], ya + 0.05, a[1]); pv(b[0], yb + 0.17, b[1]); pv(b[0], yb + 0.05, b[1]); pv(a[0], ya + 0.05, a[1]); pv(a[0], ya + 0.17, a[1]); pv(b[0], yb + 0.17, b[1]); }
    };
    for (const r of d.roads) {
      if (r.flags & 2) continue;                                             // tunnels : non dessinés
      const P = dense(r.p, 13), half = r.width / 2, c = CC[r.cls] || CC[4];
      ribbon(road, P, half, 0.05 + (6 - r.cls) * 0.004, c);
      if (r.cls >= 5 || (r.flags & 16)) continue;
      if (r.cls >= 1 && r.cls <= 4 && r.width >= 5 && !(r.flags & 1)) {
        let run = [];
        const flush = () => { if (run.length >= 3) for (const side of [-1, 1]) sidewalk(run, half, side); run = []; };
        for (const q of P) { if (nearJ(q[0], q[1], 10 + half)) flush(); else run.push(q); }
        flush();
      }
      const white = [225, 226, 220];
      // lignes de rive continues sur les routes principales
      if (r.cls <= 3 && r.width >= 5.8) for (const side of [-1, 1]) {
        const nr = normals(P), off = P.map((q, i) => [q[0] + nr[i][0] * side * (half - 0.45), q[1] + nr[i][1] * side * (half - 0.45)]);
        ribbon(mark, off, 0.07, 0.085, white);
      }
      // axe discontinu (route à double sens), lignes de voie sur les grandes routes
      if (!r.oneway && r.width >= 5.4 && r.cls <= 4) {
        let acc = 0, cur = null;
        for (let i = 1; i < P.length; i++) {
          const [ax, az] = P[i - 1], [bx, bz] = P[i], L = Math.hypot(bx - ax, bz - az);
          for (let s = 0; s < L; s += 0.75) {
            const on = ((acc + s) % 9) < 3.2, q = [ax + (bx - ax) * s / L, az + (bz - az) * s / L];
            if (on) { (cur = cur || []).push(q); } else if (cur) { if (cur.length > 1) ribbon(mark, cur, 0.07, 0.085, white); cur = null; }
          }
          acc += L;
        }
        if (cur && cur.length > 1) ribbon(mark, cur, 0.07, 0.085, white);
      }
    }
    const rm = new THREE.MeshLambertMaterial({ vertexColors: true });
    // les attributs de couleur sont des octets 0-255 : on les normalise en sRGB approximatif
    const mk = (B, mat) => { const g = B.geometry(); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(B.n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m); return m; };
    this.roadMesh = mk(road, new THREE.MeshLambertMaterial({ vertexColors: true, map: this._asphaltTex(), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    this.walkMesh = mk(walk, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.markMesh = mk(mark, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  }

  // ------------------------------------------------------------------ lac, rivières
  _water() {
    const d = this.d, B = new GB({ position: [3, Float32Array], uv: [2, Float32Array] });
    for (const w of d.waterPolys) {
      const ring = a => { const o = []; for (let i = 0; i < a.length; i += 2) o.push(new THREE.Vector2(a[i], a[i + 1])); if (o.length > 1 && o[0].equals(o[o.length - 1])) o.pop(); return o; };
      const outer = ring(w.outer), holes = w.holes.map(ring).filter(h => h.length >= 3); if (outer.length < 3) continue;
      let tris; try { tris = THREE.ShapeUtils.triangulateShape(outer, holes); } catch { continue; }
      const all = outer.concat(...holes);
      for (const [a, b, c] of tris) {
        // face vers le haut
        const A = all[a], Bp = all[b], C = all[c], cr = (Bp.x - A.x) * (C.y - A.y) - (Bp.y - A.y) * (C.x - A.x);
        const order = cr < 0 ? [a, b, c] : [a, c, b];
        for (const k of order) B.v({ position: [all[k].x, 0, all[k].y], uv: [all[k].x / 55, all[k].y / 55] });
      }
    }
    const g = B.geometry(); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(B.n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x2c6f8f, roughness: 0.05, metalness: 0.05, transparent: true, opacity: 0.93, envMapIntensity: 1.2, normalMap: this._waterNormal(), normalScale: new THREE.Vector2(0.45, 0.45) });
    this.waterMesh = new THREE.Mesh(g, this.waterMat); this.waterMesh.frustumCulled = false; this.waterMesh.renderOrder = 1; this.scene.add(this.waterMesh);
    // cours d'eau (Thiou, canaux…)
    const R = new GB({ position: [3, Float32Array], color: [3, Uint8Array] });
    const rib = this._ribbon;
    for (const l of d.waterLines) {
      if (l.w < 5) continue;
      const P = []; for (let i = 0; i < l.p.length; i += 2) P.push([l.p[i], l.p[i + 1]]);
      rib(R, P, l.w / 2, 0.03, [58, 110, 128]);
    }
    const gr = R.geometry(); gr.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(R.n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const rm = new THREE.Mesh(gr, new THREE.MeshLambertMaterial({ vertexColors: true })); rm.frustumCulled = false; this.scene.add(rm);
  }

  // ------------------------------------------------------------------ bâtiments (fusionnés par tuiles)
  _facadeTextures() {
    const S = 512, cells = 8, cs = S / cells;
    const SHUT = ['#5f7f5a', '#7d8f9a', '#8a6a4a', '#6d7b86', '#a39682', '#5b6f8f'];
    const draw = (style, lit) => {
      const c = document.createElement('canvas'); c.width = S; c.height = S; const x = c.getContext('2d');
      x.fillStyle = lit ? '#000' : '#fff'; x.fillRect(0, 0, S, S);
      for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
        const gx = i * cs, gy = j * cs, ground = j === cells - 1, litOn = hash(i * 31 + j * 17 + style * 7 + 5) < 0.38, warm = hash(i * 13 + j * 5) < 0.5 ? '#ffd58a' : '#ffeebd';
        if (style === 0) {
          const w = cs * (ground ? 0.62 : 0.34), h = cs * (ground ? 0.52 : 0.56), lx = gx + (cs - w) / 2, ly = gy + cs * (ground ? 0.2 : 0.18);
          if (lit) { if (litOn) { x.fillStyle = warm; x.fillRect(lx, ly, w, h); } continue; }
          if (!ground) { x.fillStyle = SHUT[Math.floor(hash(j * 7 + 3) * SHUT.length)]; x.fillRect(lx - cs * 0.17, ly - 1, cs * 0.15, h + 2); x.fillRect(lx + w + cs * 0.02, ly - 1, cs * 0.15, h + 2); x.fillStyle = 'rgba(0,0,0,.18)'; for (let k = 0; k < 6; k++) { x.fillRect(lx - cs * 0.17, ly + k * h / 6, cs * 0.15, 1); x.fillRect(lx + w + cs * 0.02, ly + k * h / 6, cs * 0.15, 1); } }
          x.fillStyle = '#f2efe6'; x.fillRect(lx - 2, ly - 2, w + 4, h + 4); x.fillStyle = '#34445a'; x.fillRect(lx, ly, w, h); x.fillStyle = '#6f87a4'; x.fillRect(lx, ly, w, h * 0.32); x.fillStyle = '#f2efe6'; x.fillRect(lx + w / 2 - 1, ly, 2, h); x.fillRect(lx, ly + h * 0.45, w, 2);
          x.fillStyle = '#d9d4c6'; x.fillRect(lx - 4, ly + h + 2, w + 8, 3);
          if (j % 3 === 1 && !ground) { x.fillStyle = '#2b2d31'; x.fillRect(lx - 3, ly + h + 5, w + 6, 2); }
          if (ground) { x.fillStyle = 'rgba(0,0,0,.14)'; x.fillRect(gx, gy, cs, cs * 0.1); }
        } else if (style === 1) {
          const ly = gy + cs * 0.12, h = cs * 0.62;
          if (lit) { if (litOn) { x.fillStyle = warm; x.fillRect(gx + 2, ly, cs - 4, h); } continue; }
          const g = x.createLinearGradient(0, ly, 0, ly + h); g.addColorStop(0, '#8fb2d4'); g.addColorStop(0.45, '#3a526c'); g.addColorStop(1, '#1f2d3f'); x.fillStyle = g; x.fillRect(gx, ly, cs, h);
          if (hash(i * 3 + j * 11) < 0.25) { x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(gx + 4, ly + 3, cs - 8, h * 0.3); }
          x.fillStyle = '#c9ced3'; x.fillRect(gx, ly - 1, cs, 3); x.fillRect(gx, ly + h, cs, cs * 0.26); x.fillRect(gx + cs - 2, ly, 2, h); x.fillStyle = '#9aa1a8'; x.fillRect(gx, ly + h, cs, 2);
        } else {
          x.fillStyle = lit ? '#000' : '#e6e6e2'; if (!lit) { x.fillRect(gx, gy, cs, cs); x.fillStyle = 'rgba(0,0,0,.15)'; for (let k = 0; k < 8; k++) x.fillRect(gx, gy + k * cs / 8, cs, 1.5); }
          if (i % 2 === 0 && j % 2 === 0) { const w = cs * 0.9, h = cs * 0.22, ly = gy + cs * 0.2; if (lit) { if (litOn) { x.fillStyle = warm; x.fillRect(gx + 4, ly, w, h); } } else { x.fillStyle = '#41576f'; x.fillRect(gx + 4, ly, w, h); x.fillStyle = '#b8bcc0'; x.fillRect(gx + 2, ly - 2, w + 4, 2); } }
        }
      }
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
    };
    this.winMats = [0, 1, 2].map(s => new THREE.MeshLambertMaterial({ vertexColors: true, map: draw(s, false), emissive: 0xffffff, emissiveMap: draw(s, true), emissiveIntensity: 0, flatShading: true }));
    this.winMat = this.winMats[0];
    this.roofMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  }
  async _buildings(progress) {
    const d = this.d; this._facadeTextures();
    const TILE = 400, tiles = new Map();
    const tileOf = (x, z) => { const i = Math.floor((x - d.x0) / TILE), j = Math.floor((z - d.z0) / TILE); const k = i * 100 + j; let t = tiles.get(k); if (!t) { t = { i, j, cx: d.x0 + (i + 0.5) * TILE, cz: d.z0 + (j + 0.5) * TILE, walls: [0, 1, 2].map(() => new GB({ position: [3, Float32Array], uv: [2, Float32Array], color: [3, Uint8Array] })), roofs: new GB({ position: [3, Float32Array], color: [3, Uint8Array] }), trees: [[], []], lamps: [], count: 0, group: new THREE.Group() }; this.scene.add(t.group); tiles.set(k, t); } return t; };
    this._tileOf = tileOf; this._tiles = tiles; this._TILE = TILE;
    const FAC = [[236, 224, 196], [225, 200, 150], [214, 170, 120], [232, 205, 190], [214, 218, 214], [244, 240, 232], [200, 188, 170], [230, 190, 140], [190, 150, 120], [216, 214, 196]];
    const ROOF = [[150, 74, 56], [120, 60, 50], [96, 98, 104], [140, 82, 62], [74, 76, 82], [160, 96, 70]];
    const LM = [200, 205, 214];
    let n = 0;
    for (const b of d.buildings) {
      if (++n % 1500 === 0) { progress(0.45 + 0.4 * n / d.buildings.length, 'Bâtiments…'); await tick(); }
      const p = b.p, cnt = p.length / 2; if (cnt < 3) continue;
      let area = 0; for (let i = 0; i < cnt; i++) { const j = (i + 1) % cnt; area += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; } area = Math.abs(area) / 2;
      if (area < this.q.minArea && b.lm === -1) continue;
      const T = tileOf(b.cx, b.cz); T.count++;
      const seed = b.seed / 255, isLM = b.lm !== -1;
      const sty = (isLM || b.h > 20) ? 1 : (area > 1100 && b.h < 14) ? 2 : (b.h > 13 && hash(b.i + 9) < 0.35 ? 1 : 0), uS = [3.6, 3.0, 4.2][sty], vS = [3.1, 3.5, 4.0][sty];
      const fc = isLM ? LM : FAC[Math.floor(seed * FAC.length) % FAC.length];
      const rc = ROOF[Math.floor(hash(b.i + 3) * ROOF.length)];
      // altitude de base : moyenne du sol sous l'emprise
      let gsum = 0; const gy = new Float32Array(cnt);
      for (let i = 0; i < cnt; i++) { gy[i] = d.landY(p[2 * i], p[2 * i + 1]); gsum += gy[i]; }
      const base = gsum / cnt, top = base + b.h;
      // murs
      for (let i = 0; i < cnt; i++) {
        const j = (i + 1) % cnt, ax = p[2 * i], az = p[2 * i + 1], bx = p[2 * j], bz = p[2 * j + 1];
        const len = Math.hypot(bx - ax, bz - az); if (len < 0.2) continue;
        const ya = Math.min(gy[i] - 0.8, top - 2), yb = Math.min(gy[j] - 0.8, top - 2);
        const u1 = len / uS / 8, v0a = (ya - base) / vS / 8, v0b = (yb - base) / vS / 8, v1 = b.h / vS / 8, W = T.walls[sty];
        const sh = 0.86 + 0.14 * Math.abs((bz - az) / len);        // ombrage léger selon l'orientation
        const col = [fc[0] * sh, fc[1] * sh, fc[2] * sh];
        const q = (x, y, z, u, v) => W.v({ position: [x, y, z], uv: [u, v], color: col });
        // orientation : normale sortante (dz, -dx) ; les triangles sont ordonnés pour regarder vers l'extérieur
        q(ax, ya, az, 0, v0a); q(bx, top, bz, u1, v1); q(bx, yb, bz, u1, v0b);
        q(ax, ya, az, 0, v0a); q(ax, top, az, 0, v1); q(bx, top, bz, u1, v1);
      }
      // toit
      const rcol = isLM ? [150, 154, 160] : rc, flatCol = isLM ? [165, 168, 172] : (hash(b.i + 5) < 0.5 ? [150, 148, 142] : [128, 126, 124]);
      const R = T.roofs, tri = (A, B2, C2, col2) => {
        // oriente la face vers le haut
        const ux = B2[0] - A[0], uy = B2[1] - A[1], uz = B2[2] - A[2], vx = C2[0] - A[0], vy = C2[1] - A[1], vz = C2[2] - A[2];
        const ny = uz * vx - ux * vz;
        const o = ny >= 0 ? [A, B2, C2] : [A, C2, B2];
        for (const P of o) R.v({ position: P, color: col2 });
      };
      const pt = i => [p[2 * i], top, p[2 * i + 1]];
      const convexQuad = cnt === 4 && this.q.roofs && b.h < 18 && area < 600;
      if (convexQuad) {
        const A = pt(0), B2 = pt(1), C2 = pt(2), D = pt(3);
        const l1 = Math.hypot(B2[0] - A[0], B2[2] - A[2]), l2 = Math.hypot(C2[0] - B2[0], C2[2] - B2[2]);
        const rh = clamp(Math.min(l1, l2) * 0.3, 1.2, 3.6), cxm = (A[0] + B2[0] + C2[0] + D[0]) / 4, czm = (A[2] + B2[2] + C2[2] + D[2]) / 4;
        let ux, uz, half, hs;
        if (l1 >= l2) { ux = (B2[0] - A[0]) / l1; uz = (B2[2] - A[2]) / l1; half = l1 / 2; hs = l2 / 2; } else { ux = (C2[0] - B2[0]) / l2; uz = (C2[2] - B2[2]) / l2; half = l2 / 2; hs = l1 / 2; }
        const e = Math.max(0.2, half - hs), r1 = [cxm + ux * e, top + rh, czm + uz * e], r2 = [cxm - ux * e, top + rh, czm - uz * e];
        const rr = [rcol[0], rcol[1], rcol[2]], cs = P => P;
        const near = (P, a, b2) => (Math.hypot(P[0] - a[0], P[2] - a[2]) <= Math.hypot(P[0] - b2[0], P[2] - b2[2]) ? a : b2);
        const V = [A, B2, C2, D];
        for (let i = 0; i < 4; i++) {
          const P0 = V[i], P1 = V[(i + 1) % 4], mid = [(P0[0] + P1[0]) / 2, 0, (P0[2] + P1[2]) / 2];
          const dd = Math.hypot(P1[0] - P0[0], P1[2] - P0[2]); const along = Math.abs((P1[0] - P0[0]) * ux + (P1[2] - P0[2]) * uz) / (dd || 1);
          const sh2 = 0.8 + 0.25 * (i % 2);
          const cc = [rr[0] * sh2, rr[1] * sh2, rr[2] * sh2];
          if (along > 0.7) { // pan long : trapèze vers les deux extrémités du faîtage
            const a0 = near(P0, r1, r2), a1 = near(P1, r1, r2); tri(P0, P1, a1, cc); if (a0 !== a1) tri(P0, a1, a0, cc);
          } else tri(P0, P1, near(mid, r1, r2), cc);
        }
      } else {
        // toit plat : triangulation (earcut)
        const ring = []; for (let i = 0; i < cnt; i++) ring.push(new THREE.Vector2(p[2 * i], p[2 * i + 1]));
        let faces = null; try { faces = THREE.ShapeUtils.triangulateShape(ring, []); } catch { faces = null; }
        if (faces) for (const [a, b2, c] of faces) tri(pt(a), pt(b2), pt(c), flatCol);
        // petit acrotère visuel supprimé : on garde simple
      }
      if (b.lm >= 0 || b.lm === -2) this.pickables.push({ b, top });
    }
    // objets des tuiles
    this.tiles = [...tiles.values()];
    for (const T of this.tiles) {
      const gr = T.roofs.geometry(); T.wallMeshes = [];
      T.walls.forEach((gb, s) => { if (!gb.n) return; const m = new THREE.Mesh(gb.geometry(), this.winMats[s]); m.receiveShadow = true; T.wallMeshes.push(m); T.group.add(m); });
      T.roofMesh = new THREE.Mesh(gr, this.roofMat); T.roofMesh.receiveShadow = true; T.group.add(T.roofMesh);
      T.walls = null; T.roofs = null;
    }
  }

  // ------------------------------------------------------------------ arbres
  _vegetation() {
    const d = this.d, tileOf = this._tileOf;
    // géométries fusionnées (tronc + houppier)
    const detail = this.qn === 'low' ? 0 : 1;
    const mkTree = (conifer) => {
      const trunk = new THREE.CylinderGeometry(0.15, 0.27, 2.8, 6); trunk.translate(0, 1.4, 0);
      const blobs = [];
      if (conifer) { for (const [r, h, y] of [[2.1, 4.2, 3.2], [1.6, 3.6, 5.2], [1.05, 3.0, 7.0]]) { const g = new THREE.ConeGeometry(r, h, 8); g.translate(0, y, 0); blobs.push(g); } }
      else for (const [x, y, z, r] of [[0, 4.5, 0, 2.3], [1.2, 3.9, 0.6, 1.7], [-1.1, 4.1, -0.7, 1.8], [0.2, 5.7, -0.2, 1.5], [-0.5, 3.6, 1.2, 1.4]]) { const g = new THREE.IcosahedronGeometry(r, detail); g.scale(1, 0.9, 1); g.translate(x, y, z); blobs.push(g); }
      const pos = [], col = [];
      const add = (g, r, gg, b, shade) => { const ng = g.index ? g.toNonIndexed() : g, p = ng.attributes.position.array; for (let i = 0; i < p.length; i += 3) { pos.push(p[i], p[i + 1], p[i + 2]); const k = shade ? 0.62 + 0.5 * Math.min(1, Math.max(0, (p[i + 1] - 2.8) / 4.5)) : 1; col.push(r * k, gg * k, b * k); } };
      add(trunk, 0.3, 0.2, 0.12, false);
      blobs.forEach((g, i) => add(g, conifer ? 0.12 : 0.3 + 0.02 * i, conifer ? 0.3 : 0.52 + 0.015 * i, conifer ? 0.18 : 0.2, true));
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
      geo.computeVertexNormals(); return geo;
    };
    this.treeGeo = [mkTree(false), mkTree(true)];
    this.treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    // répartition par tuile
    const lists = new Map();
    d.trees.forEach((t, k) => { const T = tileOf(t[0], t[1]); (T.trees[t[2]] = T.trees[t[2]] || []).push(k); });
    this.tiles = [...this._tiles.values()];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    for (const T of this.tiles) {
      T.treeMeshes = [];
      for (let ty = 0; ty < 2; ty++) {
        const ids = T.trees[ty]; if (!ids || !ids.length) continue;
        // ordre pseudo-aléatoire stable pour que "count" réduise uniformément
        ids.sort((a, b) => hash(a) - hash(b));
        const im = new THREE.InstancedMesh(this.treeGeo[ty], this.treeMat, ids.length);
        ids.forEach((k, i) => {
          const t = d.trees[k]; q.setFromAxisAngle(up, hash(k + 11) * 6.28); const s = t[3] * (ty ? 1.1 : 1);
          sc.set(s, s * (0.9 + 0.3 * hash(k + 5)), s); ps.set(t[0], d.landY(t[0], t[1]) - 0.1, t[1]);
          m4.compose(ps, q, sc); im.setMatrixAt(i, m4);
          const v = 0.8 + 0.4 * hash(k + 2); col.setRGB(v * (0.95 + 0.1 * hash(k)), v, v * (0.9 + 0.2 * hash(k + 9))); im.setColorAt(i, col);
        });
        im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.frustumCulled = true; im.userData.total = ids.length; im.computeBoundingSphere();
        T.group.add(im); T.treeMeshes.push(im);
      }
      T.trees = null;
    }
  }

  // ------------------------------------------------------------------ éclairage public
  _lamps() {
    const d = this.d, tileOf = this._tileOf;
    const pole = new THREE.CylinderGeometry(0.07, 0.1, 6.2, 5); pole.translate(0, 3.1, 0);
    const arm = new THREE.BoxGeometry(0.1, 0.1, 1.4); arm.translate(0, 6.2, 0.6);
    const poleG = this.poleGeo = (() => { const g = new THREE.BufferGeometry(); const a = pole.toNonIndexed(), b = arm.toNonIndexed(); const pos = new Float32Array([...a.attributes.position.array, ...b.attributes.position.array]); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals(); return g; })();
    const head = new THREE.SphereGeometry(0.28, 6, 4); head.translate(0, 6.15, 1.3);
    this.poleMat = new THREE.MeshLambertMaterial({ color: 0x4a4e55 });
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xbbbbbb, fog: true });
    const lampsByTile = new Map();
    for (const r of d.roads) {
      if (r.cls < 1 || r.cls > 4 || (r.flags & 2)) continue;
      const p = r.p; let acc = 25 + (r.p[0] * 7 % 20), side = 1;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], L = Math.hypot(bx - ax, bz - az); if (L < 0.1) continue;
        const tx = (bx - ax) / L, tz = (bz - az) / L;
        while (acc < L) {
          const x = ax + tx * acc, z = az + tz * acc, off = r.width / 2 + 1.4;
          const nx = -tz * side, nz = tx * side, lx = x + nx * off, lz = z + nz * off;
          const rot = Math.atan2(-nx, -nz);        // le bras pointe vers la route (axe +z local)
          const T = tileOf(lx, lz); let l = lampsByTile.get(T); if (!l) lampsByTile.set(T, l = []);
          l.push([lx, lz, rot]); acc += r.cls <= 2 ? 38 : 48; side = -side;
        }
        acc -= L;
      }
    }
    this.halo = [];
    this.tiles = [...this._tiles.values()];
    const glow = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,230,160,1)'); g.addColorStop(0.25, 'rgba(255,200,110,0.55)'); g.addColorStop(1, 'rgba(255,170,60,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), ps = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    for (const [T, list] of lampsByTile) {
      const poles = new THREE.InstancedMesh(poleG, this.poleMat, list.length), heads = new THREE.InstancedMesh(head, this.lampMat, list.length);
      const hp = new Float32Array(list.length * 3);
      list.forEach(([x, z, rot], i) => {
        q.setFromAxisAngle(up, rot); const y = d.landY(x, z); ps.set(x, y, z); m4.compose(ps, q, sc); poles.setMatrixAt(i, m4); heads.setMatrixAt(i, m4);
        hp[i * 3] = x + Math.sin(rot) * 1.3; hp[i * 3 + 1] = y + 6.1; hp[i * 3 + 2] = z + Math.cos(rot) * 1.3;
      });
      poles.frustumCulled = false; heads.frustumCulled = false;
      const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.BufferAttribute(hp, 3));
      const halo = new THREE.Points(hg, new THREE.PointsMaterial({ map: glow, size: 22, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      halo.frustumCulled = false; halo.visible = false; this.halo.push(halo);
      T.group.add(poles, heads, halo);
    }
  }

  // ------------------------------------------------------------------ étiquettes des lieux
  _labels() {
    const d = this.d; this.labels = [];
    const mk = (text, color) => {
      const c = document.createElement('canvas'); const x = c.getContext('2d'); x.font = '600 34px "Segoe UI", system-ui, sans-serif';
      const w = Math.ceil(x.measureText(text).width) + 40; c.width = w; c.height = 64;
      x.font = '600 34px "Segoe UI", system-ui, sans-serif'; x.fillStyle = 'rgba(10,14,24,0.72)'; x.beginPath(); x.roundRect(0, 4, w, 52, 14); x.fill();
      x.fillStyle = color; x.beginPath(); x.arc(20, 30, 7, 0, 7); x.fill(); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(text, 36, 32);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, sizeAttenuation: false, fog: false }));
      s.scale.set(w / 64 * 0.034, 0.034, 1); s.renderOrder = 10; return s;
    };
    const KC = { campus: '#58a6ff', histoire: '#ffb454', ville: '#c9d1d9', lac: '#3fd0d4' };
    for (const p of d.pois) {
      const s = mk(p.name, KC[p.kind] || '#fff'); const y = d.landY(p.x, p.z) + 38;
      s.position.set(p.x, y, p.z); s.userData.poi = p; this.scene.add(s); this.labels.push(s);
    }
  }

  // ------------------------------------------------------------------ qualité / mise à jour
  setQuality(qn) {
    this.qn = qn; this.q = QUALITY[qn];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.q.pixelRatio);
    this.renderer.shadowMap.enabled = this.q.shadow > 0;
    if (this.q.shadow) { this.sun.castShadow = true; if (this.sun.shadow.mapSize.x !== this.q.shadow) { this.sun.shadow.mapSize.set(this.q.shadow, this.q.shadow); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } } } else this.sun.castShadow = false;
    for (const T of this.tiles || []) {
      if (T.treeMeshes) for (const im of T.treeMeshes) im.count = Math.max(0, Math.floor(im.userData.total * this.q.tree));
      for (const m of [...(T.wallMeshes || []), T.roofMesh]) if (m) m.castShadow = this.q.shadow >= 2048;
    }
    this.scene.fog.density = this.q.fog;
    if (!this.q.env) { this.scene.environment = null; if (this.waterMat) { this.waterMat.envMap = null; this.waterMat.needsUpdate = true; } this._envH = undefined; }
    else this._envH = undefined;
    if (this.sky) this.setTimeOfDay(this.tod, true);
    this._lastQ = qn;
  }
  update(camPos, focus, dt) {
    const dd = this.q.draw;
    this._wt = (this._wt || 0) + dt; if (this.cloudMat) this.cloudMat.uniforms.time.value = this._wt; if (this.cloudDome) this.cloudDome.position.copy(camPos);
    if (this.waterMat && this.waterMat.normalMap) this.waterMat.normalMap.offset.set(this._wt * 0.011, this._wt * 0.007);
    for (const T of this.tiles) {
      const dx = T.cx - camPos.x, dz = T.cz - camPos.z, dist = Math.hypot(dx, dz) - 285;
      T.group.visible = dist < dd;
      if (T.treeMeshes) for (const im of T.treeMeshes) im.visible = dist < dd * 0.7;
    }
    this.sky.position.copy(camPos); this.stars.position.copy(camPos);
    const md = new THREE.Vector3(-this.sunDir.x, Math.abs(this.sunDir.y) * 0.8 + 0.25, -0.5).normalize().multiplyScalar(8400); this.moon.position.copy(camPos).add(md);
    if (focus) {      // la lumière (et son ombre) suit le joueur ; alignée sur une grille pour éviter le scintillement
      const ld = this.lightDir || new THREE.Vector3(0, 1, 0), g = 2, fx = Math.round(focus.x / g) * g, fz = Math.round(focus.z / g) * g;
      this.sun.target.position.set(fx, focus.y, fz); this.sun.position.set(fx + ld.x * 220, focus.y + ld.y * 220, fz + ld.z * 220); this.sun.target.updateMatrixWorld();
    }
    // étiquettes : proches et visibles seulement
    for (const s of this.labels) {
      const dist = Math.hypot(s.position.x - camPos.x, s.position.z - camPos.z);
      s.material.opacity = clamp((900 - dist) / 300, 0, 1) * (dist < 25 ? 0.2 : 1); s.visible = s.material.opacity > 0.02;
    }
  }
}
