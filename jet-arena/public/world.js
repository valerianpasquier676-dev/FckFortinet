// Décor 3D : ciel atmosphérique, relief procédural (5 biomes), mer, nuages, végétation, bases aériennes.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const S = window.Shared;

export const QUALITY = {
  low:    { label: 'Bas',    pr: 1,   seg: 180, shadow: 0,    clouds: 28, trees: 0,    bases: 3, bloom: false, msaa: 0, particles: 1500 },
  medium: { label: 'Moyen',  pr: 1.5, seg: 300, shadow: 1024, clouds: 55, trees: 2600, bases: 6, bloom: true,  msaa: 2, particles: 3000 },
  high:   { label: 'Élevé',  pr: 2,   seg: 460, shadow: 2048, clouds: 90, trees: 7000, bases: 9, bloom: true,  msaa: 4, particles: 5000 },
};

export const SUN_DIR = new THREE.Vector3(0.55, 0.52, 0.42).normalize();
const FOG_DENSITY = 0.000105;

const LOOK = {
  islands:     { fog: 0xa9c3dc, turb: 3.5, ray: 1.5, deep: [0.012, 0.075, 0.115], shallow: [0.03, 0.22, 0.26] },
  mountains:   { fog: 0xa8bdd3, turb: 3.0, ray: 1.7, deep: [0.012, 0.07, 0.12],  shallow: [0.03, 0.2, 0.26] },
  desert:      { fog: 0xd4c7ad, turb: 7.0, ray: 1.0, deep: [0.02, 0.1, 0.12],    shallow: [0.08, 0.3, 0.28] },
  snow:        { fog: 0xc3d2e2, turb: 2.5, ray: 2.0, deep: [0.02, 0.08, 0.13],   shallow: [0.08, 0.25, 0.32] },
  archipelago: { fog: 0xa9c8e0, turb: 3.0, ray: 1.6, deep: [0.0, 0.09, 0.15],    shallow: [0.05, 0.32, 0.36] },
};

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// Couleur du sol (linéaire) selon biome, altitude, pente.
function terrainColor(biome, h, slope, v) {
  const sand = [0.55, 0.47, 0.3], seabed = [0.12, 0.22, 0.22], rock = [0.2, 0.18, 0.16], snow = [0.9, 0.92, 0.96];
  if (biome === 'desert') {
    if (h < 0) return mix(sand.map(x => x * 0.5), seabed, cl(-h / 60));
    let c = mix([0.6, 0.42, 0.22], [0.42, 0.27, 0.14], v);
    c = mix(c, [0.3, 0.14, 0.08], cl((slope - 0.1) / 0.2));
    c = mix(c, [0.2, 0.15, 0.12], cl((h - 420) / 400));
    return mix(c, [0.55, 0.45, 0.3], Math.max(0, 1 - h / 12) * 0.6);
  }
  if (biome === 'snow') {
    if (h < 0) return mix([0.3, 0.4, 0.45], seabed, cl(-h / 40));
    let c = mix([0.78, 0.82, 0.9], [0.9, 0.93, 0.97], v);
    if (h < 14) c = mix([0.5, 0.64, 0.76], c, cl(h / 14));
    return mix(c, [0.14, 0.14, 0.16], cl((slope - 0.2) / 0.22) * 0.9);
  }
  // îles / archipel / montagnes
  if (h < 0) return mix(sand.map(x => x * 0.6), seabed, cl(-h / 60));
  if (h < 7) return sand;
  const gr = [0.05 + v * 0.05, 0.12 + v * 0.07, 0.03 + v * 0.02], dry = [0.17 + v * 0.05, 0.16 + v * 0.04, 0.07];
  let c = mix(gr, dry, cl((h - 250) / 350));
  c = mix(c, sand, Math.max(0, 1 - (h - 7) / 18));
  const tr = cl((slope - 0.1) / 0.18), th = cl((h - (biome === 'mountains' ? 300 : 420)) / 400);
  const tt = Math.max(tr, th * 0.8);
  c = mix(c, rock.map(x => x * (0.8 + v * 0.4)), tt);
  const ts = cl((h - 780) / 120) * cl(1 - (slope - 0.12) / 0.2);
  return mix(c, snow, ts);
}

function detailTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), img = g.createImageData(256, 256);
  const rnd = (() => { let s = 1234567; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  const layers = [];
  for (const sz of [8, 16, 32, 64]) { const a = new Float32Array(sz * sz); for (let i = 0; i < a.length; i++) a[i] = rnd(); layers.push([sz, a]); }
  const samp = (sz, a, x, y) => {
    const fx = (x / 256) * sz, fy = (y / 256) * sz, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const g2 = (i, j) => a[((j % sz) * sz) + (i % sz)];
    const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
    return (g2(ix, iy) * (1 - u) + g2(ix + 1, iy) * u) * (1 - v) + (g2(ix, iy + 1) * (1 - u) + g2(ix + 1, iy + 1) * u) * v;
  };
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    let v = 0, w = 0.5;
    for (const [sz, a] of layers) { v += samp(sz, a, x, y) * w; w *= 0.6; }
    const k = 0.66 + v * 0.5, o = (y * 256 + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.min(255, k * 255); img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function cloudTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const rnd = (() => { let s = 99; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  for (let i = 0; i < 36; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 70;
    const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r * 0.6, rad = 26 + rnd() * 38;
    const gr = g.createRadialGradient(x, y - rad * 0.25, rad * 0.1, x, y, rad);
    const shade = 200 + Math.round((1 - y / 256) * 55);
    gr.addColorStop(0, `rgba(${shade},${shade},${Math.min(255, shade + 4)},0.6)`);
    gr.addColorStop(0.6, `rgba(${shade - 18},${shade - 14},${shade - 6},0.25)`);
    gr.addColorStop(1, `rgba(${shade - 30},${shade - 25},${shade - 10},0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const WATER_VS = /* glsl */`
varying vec3 vWorld;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WATER_FS = /* glsl */`
uniform float time; uniform vec3 sunDir; uniform vec3 fogColor; uniform float fogDensity;
uniform vec3 deepCol; uniform vec3 shallowCol;
varying vec3 vWorld;
vec2 grad(vec2 p, float t){
  vec2 g = vec2(0.0);
  for(int i=0;i<7;i++){
    float fi = float(i);
    vec2 d = vec2(cos(fi*2.399+0.4), sin(fi*2.399+0.4));
    float k = 0.018*pow(1.7, fi);
    float w = sqrt(9.8*k)*0.9;
    g += d * (0.16/pow(1.45, fi)) * cos(k*dot(d,p) + w*t + fi*1.7);
  }
  return g;
}
void main(){
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  float atten = 1.0/(1.0 + dist*0.00045);
  vec2 g = grad(vWorld.xz, time) * atten;
  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  float NdV = max(dot(N, V), 0.0);
  float F = 0.02 + 0.98*pow(1.0 - NdV, 5.0);
  vec3 R = reflect(-V, N); R.y = abs(R.y);
  vec3 zenith = vec3(0.10, 0.27, 0.58), horizon = mix(fogColor, vec3(0.62,0.74,0.88), 0.4);
  vec3 sky = mix(horizon, zenith, pow(clamp(R.y,0.0,1.0), 0.45));
  float sunAmt = max(dot(R, normalize(sunDir)), 0.0);
  vec3 spec = vec3(1.0,0.92,0.78) * (pow(sunAmt, 900.0)*9.0 + pow(sunAmt, 60.0)*0.5);
  vec3 body = mix(deepCol, shallowCol, pow(NdV, 3.0)*0.5);
  float crest = smoothstep(0.55, 1.0, length(g) * 3.0);  // écume sur les crêtes proches
  vec3 col = mix(body, sky, F) + spec * F * 3.0 + vec3(0.9) * crest * 0.08 * atten;
  float alpha = clamp(mix(0.68, 1.0, sqrt(F)), 0.0, 1.0);
  float fogF = 1.0 - exp(-fogDensity*fogDensity*dist*dist);
  col = mix(col, fogColor, fogF);
  gl_FragColor = vec4(col, mix(alpha, 1.0, fogF));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---------------------------------------------------------------- helpers de dispersion
function instanced(geo, mat, items, colorFn) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  items.forEach((it, i) => {
    e.set(it.rx || 0, it.ry || 0, it.rz || 0); q.setFromEuler(e);
    m.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.sx, it.sy, it.sz));
    mesh.setMatrixAt(i, m);
    if (colorFn) { colorFn(c, it, i); mesh.setColorAt(i, c); }
  });
  mesh.count = items.length; mesh.frustumCulled = false;
  return mesh;
}

// parcourt une grille déterministe ; test(x,z,h,slope,i) renvoie null ou un objet partiel
function scatter(count, cell, extent, salt, test) {
  const out = [];
  for (let gx = -extent; gx < extent && out.length < count; gx += cell) {
    for (let gz = -extent; gz < extent && out.length < count; gz += cell) {
      const x = gx + S.hash(gx + salt, gz) * cell, z = gz + S.hash(gz, gx + 5 + salt) * cell;
      const h = S.terrainHeight(x, z);
      if (h < 3) continue;
      const slope = Math.hypot(S.terrainHeight(x + 12, z) - h, S.terrainHeight(x, z + 12) - h) / 12;
      const r = test(x, z, h, slope, gx, gz);
      if (r) out.push({ x, z, y: h, ...r });
    }
  }
  return out;
}

function buildBase(b, mats, grp) {
  const g = new THREE.Group(); g.position.set(b.x, b.y, b.z); g.rotation.y = b.ang;
  const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
  add(mats.boxRunway, mats.asphalt, 0, 0.6, 0);
  for (let i = -4; i <= 4; i++) add(mats.boxStripe, mats.white, i * 55, 0.95, 0);
  add(mats.boxApron, mats.asphalt, -120, 0.6, 70);
  for (let i = 0; i < 3; i++) {
    add(mats.hangar, mats.metal, -170 + i * 55, 8, 100);
    add(mats.hangarDoor, mats.dark, -170 + i * 55, 6, 100 + 20.5);
  }
  add(mats.towerShaft, mats.concrete, 60, 16, 90); add(mats.towerCab, mats.glass, 60, 34, 90);
  add(mats.beacon, mats.red, 60, 41, 90);
  for (let i = 0; i < 3; i++) add(mats.tank, mats.white, 150 + i * 22, 7, 100);
  for (let i = 0; i < 4; i++) add(mats.building, mats.concrete, -60 + i * 28, 6, 140 + (i % 2) * 16);
  grp.add(g);
  return g;
}

export function buildWorld(scene, renderer, q, map) {
  const out = {}, grp = new THREE.Group(); scene.add(grp);
  const biome = map.biome, look = LOOK[biome] || LOOK.islands;
  const fogColor = new THREE.Color(look.fog);

  // --- ciel + environnement (reflets PBR)
  const mkSky = () => {
    const s = new Sky(); s.scale.setScalar(40000);
    const u = s.material.uniforms;
    u.turbidity.value = look.turb; u.rayleigh.value = look.ray; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
    u.sunPosition.value.copy(SUN_DIR);
    return s;
  };
  grp.add(mkSky());
  const envScene = new THREE.Scene(); envScene.add(mkSky());
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(envScene, 0, 1, 80000);
  scene.environment = envRT.texture; scene.environmentIntensity = 0.9;
  pmrem.dispose();
  scene.fog = new THREE.FogExp2(fogColor, FOG_DENSITY);

  // --- lumières
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
  sun.position.copy(SUN_DIR).multiplyScalar(1500);
  if (q.shadow) {
    sun.castShadow = true; sun.shadow.mapSize.set(q.shadow, q.shadow);
    const sc = sun.shadow.camera; sc.left = -260; sc.right = 260; sc.top = 260; sc.bottom = -260; sc.near = 100; sc.far = 3500;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; sun.shadow.radius = 3;
  }
  grp.add(sun, sun.target, new THREE.HemisphereLight(0x9cc4ff, biome === 'desert' ? 0x6a5230 : 0x3a4a2a, 0.55));

  // --- relief
  const N = q.seg, size = S.HALF * 2;
  const geo = new THREE.PlaneGeometry(size, size, N, N);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, S.terrainHeight(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nor = geo.attributes.normal, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = pos.getY(i), slope = 1 - nor.getY(i);
    const v = S.hash(Math.floor(x / 37), Math.floor(z / 37)) * 0.5 + S.fbm(x / 160, z / 160, 3) * 0.6;
    const c = terrainColor(biome, h, slope, v);
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const dtex = detailTexture(); dtex.repeat.set(260 * (S.HALF / 6500), 260 * (S.HALF / 6500));
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: dtex, roughness: biome === 'snow' ? 0.7 : 0.95, metalness: 0 }));
  terrain.receiveShadow = !!q.shadow; terrain.frustumCulled = false;
  grp.add(terrain);

  // --- végétation / rochers selon le biome
  const ext = S.HALF * 0.55, cell = 52;
  if (q.trees) {
    const items = scatter(q.trees, cell, ext, 11, (x, z, h, slope, gx, gz) => {
      const clump = S.fbm(x / 520 + 3, z / 520 - 8, 2);
      if (biome === 'desert') return null;
      if (clump < 0.5 || S.hash(gx + 9, gz - 4) > 0.8 || slope > 0.3) return null;
      if (h < 9 || h > (biome === 'mountains' ? 650 : biome === 'snow' ? 500 : 420)) return null;
      const s = 0.8 + S.hash(gx * 3, gz * 7) * 0.9;
      return { sx: s, sy: s * (0.9 + S.hash(gz, gx) * 0.5), sz: s, y: h - 1 };
    });
    const treeGeo = new THREE.ConeGeometry(5, 22, 6); treeGeo.translate(0, 11, 0);
    const trees = instanced(treeGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), items, (c, it, i) => {
      const a = S.hash(i, 1), b = S.hash(i, 2);
      if (biome === 'snow') c.setRGB(0.55 + a * 0.2, 0.65 + b * 0.15, 0.6);
      else if (biome === 'archipelago') c.setRGB(0.07 + a * 0.05, 0.24 + b * 0.1, 0.05);
      else c.setRGB(0.03 + a * 0.04, 0.1 + b * 0.08, 0.03);
    });
    grp.add(trees);
    // rochers
    const rocks = scatter(Math.floor(q.trees * 0.5), 70, ext, 29, (x, z, h, slope, gx, gz) => {
      const dens = biome === 'desert' ? 0.45 : biome === 'mountains' || biome === 'snow' ? 0.35 : 0.1;
      if (S.hash(gx + 3, gz + 8) > dens) return null;
      const s = 3 + S.hash(gx, gz + 1) * 11;
      return { sx: s, sy: s * 0.7, sz: s * 1.2, ry: S.hash(gz, gx) * 6, y: h + s * 0.15 };
    });
    grp.add(instanced(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), rocks, (c, it, i) => {
      const k = 0.55 + S.hash(i, 5) * 0.3;
      if (biome === 'desert') c.setRGB(0.3 * k, 0.17 * k, 0.1 * k); else if (biome === 'snow') c.setRGB(0.5 * k, 0.52 * k, 0.56 * k); else c.setRGB(0.18 * k, 0.17 * k, 0.15 * k);
    }));
    if (biome === 'desert') {
      const cactus = scatter(Math.floor(q.trees * 0.35), 90, ext, 41, (x, z, h, slope, gx, gz) => {
        if (slope > 0.2 || S.hash(gx + 7, gz + 2) > 0.3 || h > 120) return null;
        const s = 0.8 + S.hash(gx, gz + 3) * 0.8; return { sx: s, sy: s, sz: s, y: h + 3 * s };
      });
      grp.add(instanced(new THREE.CylinderGeometry(0.7, 0.9, 7, 7), new THREE.MeshStandardMaterial({ color: 0x2f5a2a, roughness: 0.9 }), cactus));
    }
  }

  // --- bases aériennes
  const mats = {
    asphalt: new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.92 }),
    white: new THREE.MeshStandardMaterial({ color: 0xdadde2, roughness: 0.6 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8e979f, metalness: 0.5, roughness: 0.45 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.8 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xa9a59d, roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x223344, metalness: 0.9, roughness: 0.05 }),
    red: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.4, 0.3), toneMapped: false }),
    boxRunway: new THREE.BoxGeometry(560, 0.8, 40), boxStripe: new THREE.BoxGeometry(24, 0.2, 1.4), boxApron: new THREE.BoxGeometry(240, 0.8, 80),
    hangar: new THREE.BoxGeometry(44, 16, 40), hangarDoor: new THREE.BoxGeometry(34, 12, 1),
    towerShaft: new THREE.CylinderGeometry(3, 4, 32, 10), towerCab: new THREE.BoxGeometry(14, 7, 14), beacon: new THREE.SphereGeometry(1.2, 8, 6),
    tank: new THREE.CylinderGeometry(8, 8, 14, 14), building: new THREE.BoxGeometry(22, 12, 16),
  };
  S.bases.slice(0, q.bases).forEach(b => buildBase(b, mats, grp));
  // pylônes radio dispersés
  const pylons = scatter(Math.floor(S.HALF / 500), 800, ext, 53, (x, z, h, slope, gx, gz) => (slope < 0.1 && h > 15 && h < 400 && S.hash(gx, gz) > 0.65 ? { sx: 1, sy: 1, sz: 1, y: h + 30 } : null));
  grp.add(instanced(new THREE.CylinderGeometry(0.6, 1.6, 60, 6), mats.metal, pylons));
  grp.add(instanced(new THREE.SphereGeometry(1.5, 8, 6), mats.red, pylons.map(p => ({ ...p, y: p.y + 31 }))));

  // --- mer
  const waterMat = new THREE.ShaderMaterial({
    vertexShader: WATER_VS, fragmentShader: WATER_FS, transparent: true, depthWrite: false,
    uniforms: {
      time: { value: 0 }, sunDir: { value: SUN_DIR.clone() }, fogColor: { value: fogColor.clone() }, fogDensity: { value: FOG_DENSITY },
      deepCol: { value: new THREE.Vector3(...look.deep) }, shallowCol: { value: new THREE.Vector3(...look.shallow) },
    },
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(150000, 150000, 1, 1).rotateX(-Math.PI / 2), waterMat);
  water.frustumCulled = false; water.renderOrder = 1;
  grp.add(water);

  // --- nuages : amas de sprites ombrés (haut clair / bas gris) pour un effet volumétrique
  const ctex = cloudTexture();
  const clouds = new THREE.Group();
  let seed = 7 + map.seed;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const density = biome === 'desert' ? 0.5 : biome === 'snow' ? 1.3 : 1;
  for (let i = 0; i < Math.floor(q.clouds * density); i++) {
    const cx = (rnd() - 0.5) * 2.6 * S.HALF, cz = (rnd() - 0.5) * 2.6 * S.HALF, cy = 1500 + rnd() * 900;
    const cnt = 5 + Math.floor(rnd() * 5);
    for (let j = 0; j < cnt; j++) {
      const mat = new THREE.SpriteMaterial({ map: ctex, transparent: true, opacity: 0.3 + rnd() * 0.3, depthWrite: false });
      const dy = (rnd() - 0.5) * 160, t = (dy + 80) / 160;
      mat.color.setRGB(1.5 + t * 1.5, 1.55 + t * 1.45, 1.7 + t * 1.3);
      const sp = new THREE.Sprite(mat);
      const s = 500 + rnd() * 800;
      sp.scale.set(s * 1.6, s, 1);
      sp.position.set(cx + (rnd() - 0.5) * 900, cy + dy, cz + (rnd() - 0.5) * 900);
      sp.userData.base = mat.opacity;
      clouds.add(sp);
    }
  }
  grp.add(clouds);

  const wp = new THREE.Vector3();
  out.sun = sun;
  out.update = (t, focus, cam) => {
    if (cam) for (const sp of clouds.children) {
      sp.getWorldPosition(wp);
      const d = wp.distanceTo(cam), k = Math.min(1, Math.max(0, (d - sp.scale.y * 0.5) / 900));
      sp.material.opacity = sp.userData.base * k * k;
    }
    waterMat.uniforms.time.value = t;
    water.position.x = Math.round(focus.x / 1000) * 1000; water.position.z = Math.round(focus.z / 1000) * 1000;
    sun.position.copy(focus).addScaledVector(SUN_DIR, 1500);
    sun.target.position.copy(focus);
    clouds.position.x = Math.sin(t * 0.012) * 700;
  };
  out.dispose = () => {
    scene.remove(grp);
    grp.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) { if (m.map && m.map.dispose) m.map.dispose(); m.dispose(); }
      if (o.isLight && o.shadow && o.shadow.map) o.shadow.map.dispose();
    });
    envRT.dispose(); scene.environment = null; ctex.dispose(); dtex.dispose();
  };
  return out;
}
