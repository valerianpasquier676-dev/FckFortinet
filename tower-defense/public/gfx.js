// Moteur de rendu : renderer, post-traitement (bloom + tone mapping), ciel dynamique, soleil/lune, brouillard, nuages, pluie.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { cloudTex, moonTex } from './tex.js';
import { rng, lerp, clamp, smooth } from './util.js';

export const QUALITY = {
  low:    { label: 'Bas',    pr: 1,    shadow: 0,    bloom: false, msaa: 0, grass: 0,     trees: 90,  rocks: 40,  seg: 90,  particles: 1600, unitShadow: false, env: false, lights: 0, rain: 500,  clouds: false },
  medium: { label: 'Moyen',  pr: 1.25, shadow: 2048, bloom: true,  msaa: 2, grass: 3500,  trees: 260, rocks: 120, seg: 150, particles: 3800, unitShadow: false, env: true,  lights: 2, rain: 1500, clouds: true },
  high:   { label: 'Élevé',  pr: 2,    shadow: 4096, bloom: true,  msaa: 4, grass: 11000, trees: 520, rocks: 240, seg: 210, particles: 7000, unitShadow: true,  env: true,  lights: 4, rain: 3200, clouds: true },
};

const C = (r, g, b) => new THREE.Color(r, g, b);
const cDayFog = C(0.70, 0.79, 0.90), cDuskFog = C(0.85, 0.52, 0.34), cNightFog = C(0.045, 0.07, 0.14), cRainFog = C(0.42, 0.46, 0.5);

export function createGfx(canvas, qKey) {
  let Q = QUALITY[qKey];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !Q.bloom, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.75;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xb4c9e6, 0.0022);
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 7000);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  // ----- ciel
  const sky = new Sky(); sky.scale.setScalar(4200);
  scene.add(sky);
  const skyU = sky.material.uniforms;
  skyU.mieCoefficient.value = 0.005; skyU.mieDirectionalG.value = 0.82;
  const envSky = new Sky(); envSky.scale.setScalar(4200);
  const envScene = new THREE.Scene(); envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTex = null, envAge = 99;

  // étoiles + lune
  const sg = new THREE.BufferGeometry(), sr = rng(31), sp = new Float32Array(1800 * 3);
  for (let i = 0; i < 1800; i++) {
    const u = sr() * 2 - 1, a = sr() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    sp[i * 3] = Math.cos(a) * s * 3800; sp[i * 3 + 1] = Math.abs(u) * 3800 * 0.98 + 40; sp[i * 3 + 2] = Math.sin(a) * s * 3800;
  }
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  stars.frustumCulled = false; scene.add(stars);
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex(), transparent: true, depthWrite: false, fog: false, opacity: 0 }));
  moon.scale.setScalar(380); scene.add(moon);

  // nuages (plafond)
  const cloudMat = new THREE.MeshBasicMaterial({ map: cloudTex(512), transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  cloudMat.map.repeat.set(3, 3);
  const clouds = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), cloudMat);
  clouds.rotation.x = -Math.PI / 2; clouds.position.y = 520; clouds.renderOrder = -1;
  scene.add(clouds);

  // ----- lumières
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = false;
  sun.shadow.camera.left = -62; sun.shadow.camera.right = 62; sun.shadow.camera.top = 62; sun.shadow.camera.bottom = -62;
  sun.shadow.camera.near = 20; sun.shadow.camera.far = 520;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.45; sun.shadow.radius = 2.5;
  scene.add(sun); scene.add(sun.target);
  const hemi = new THREE.HemisphereLight(0x9ec3ff, 0x4a4030, 0.6);
  scene.add(hemi);
  const pool = [];       // lumières ponctuelles réutilisables (flammes, explosions)
  function buildLights() {
    for (const l of pool) scene.remove(l);
    pool.length = 0;
    for (let i = 0; i < Q.lights; i++) {
      const l = new THREE.PointLight(0xff9a3c, 0, 40, 1.6); l.position.set(0, -50, 0); l.userData = { life: 0, max: 1, base: 0 };
      scene.add(l); pool.push(l);
    }
  }

  // ----- pluie
  let rain = null;
  function buildRain() {
    if (rain) { scene.remove(rain); rain.geometry.dispose(); rain = null; }
    const n = Q.rain, g = new THREE.BufferGeometry(), r = rng(8);
    const pos = new Float32Array(n * 2 * 3), seed = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = (r() - 0.5) * 120, y = r() * 60, z = (r() - 0.5) * 120;
      pos.set([x, y, z, x, y, z], i * 6); seed[i * 2] = 0; seed[i * 2 + 1] = 1;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('end', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uCam: { value: new THREE.Vector3() }, uA: { value: 0 } },
      vertexShader: `uniform float uT; uniform vec3 uCam; attribute float end; varying float vA;
        void main(){ vec3 p = position; p.y = mod(p.y - uT * 42.0, 60.0); p.x += uT * -4.0 * 0.0;
          p.xz = mod(p.xz - uCam.xz + 60.0, 120.0) - 60.0; p += vec3(uCam.x, 0.0, uCam.z); p.y += uCam.y - 22.0;
          p += vec3(0.9, 1.0, 0.2) * end * 1.15; vA = 1.0 - end * 0.7;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uA; varying float vA; void main(){ gl_FragColor = vec4(0.75, 0.82, 0.95, 0.38 * uA * vA); }`,
    });
    rain = new THREE.LineSegments(g, m); rain.frustumCulled = false; rain.visible = false; scene.add(rain);
  }

  // ----- composer
  let composer = null, bloom = null;
  function buildComposer() {
    if (composer) { composer.dispose(); composer = null; }
    if (!Q.bloom) return;
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: Q.msaa });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.6, 0.9);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(innerWidth, innerHeight);
  }

  let curPR = 1;
  function resize() {
    if (innerWidth < 2 || innerHeight < 2) return;
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight); }
  }
  function setPR(pr) {
    curPR = pr; renderer.setPixelRatio(pr); resize();
  }
  function applyQuality(key) {
    Q = QUALITY[key];
    const wantShadow = !!Q.shadow;
    renderer.shadowMap.enabled = wantShadow;
    sun.castShadow = wantShadow;
    if (wantShadow) {
      sun.shadow.mapSize.set(Q.shadow, Q.shadow);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    clouds.visible = Q.clouds;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Q.pr)); curPR = renderer.getPixelRatio();
    buildLights(); buildRain(); buildComposer(); resize();
    scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
    envAge = 99;
  }

  // ----- cycle jour / nuit + météo
  const sunDir = new THREE.Vector3(), moonDir = new THREE.Vector3();
  const st = { tod: 0.36, wx: 0, wxK: 0, flash: 0, flashT: 8, daylight: 1, night: 0, e: 0.5 };
  const tmpC = new THREE.Color(), tmpC2 = new THREE.Color();
  let clock = 0;
  function update(dt, tod, weather, camPos) {
    clock += dt;
    // transitions douces de l'heure et de la météo
    let dtod = tod - st.tod; if (dtod < -0.5) dtod += 1; if (dtod > 0.5) dtod -= 1;
    st.tod = (st.tod + dtod * Math.min(1, dt * 1.5) + 1) % 1;
    st.wxK += (weather - st.wxK) * Math.min(1, dt * 0.35);
    const rainK = clamp(1 - Math.abs(st.wxK - 1) * 1.2, 0, 1), fogK = clamp(1 - Math.abs(st.wxK - 2) * 1.2, 0, 1), bad = Math.max(rainK, fogK);

    const a = (st.tod - 0.25) * Math.PI * 2, e = Math.sin(a);
    st.e = e;
    sunDir.set(-Math.cos(a), e * 0.95 + 0.0, 0.42).normalize();
    moonDir.copy(sunDir).multiplyScalar(-1);
    const day = smooth(-0.04, 0.32, e), night = 1 - smooth(-0.22, 0.02, e);
    const glow = Math.exp(-Math.pow((e - 0.02) / 0.2, 2)) * (1 - bad * 0.6);
    st.daylight = day; st.night = night;

    skyU.sunPosition.value.copy(sunDir);
    skyU.turbidity.value = lerp(3.5, 9, glow) + bad * 7;
    skyU.rayleigh.value = lerp(1.2, 2.8, glow) * (1 - bad * 0.5);
    envSky.material.uniforms.sunPosition.value.copy(sunDir);
    envSky.material.uniforms.turbidity.value = skyU.turbidity.value; envSky.material.uniforms.rayleigh.value = skyU.rayleigh.value;
    envSky.material.uniforms.mieCoefficient.value = 0.005; envSky.material.uniforms.mieDirectionalG.value = 0.82;

    // soleil / lune
    const daySun = e > -0.04;
    const dir = daySun ? sunDir : moonDir;
    sun.position.copy(dir).multiplyScalar(260); sun.target.position.set(0, 0, 0);
    if (daySun) {
      tmpC.setRGB(1, 0.97, 0.9).lerp(tmpC2.setRGB(1, 0.5, 0.2), glow);
      sun.color.copy(tmpC);
      sun.intensity = 3.4 * smooth(-0.04, 0.2, e) * (1 - bad * 0.62) + 0.0;
    } else { sun.color.setRGB(0.6, 0.72, 1); sun.intensity = 1.7 * night * (1 - bad * 0.45); }
    hemi.color.setRGB(0.55, 0.7, 0.98).lerp(tmpC2.setRGB(0.25, 0.33, 0.65), night).lerp(tmpC2.setRGB(0.95, 0.6, 0.45), glow * 0.5);
    hemi.groundColor.setRGB(0.26, 0.22, 0.15).lerp(tmpC2.setRGB(0.05, 0.05, 0.07), night);
    hemi.intensity = lerp(0.55, 0.95, night) * (1 - bad * 0.2);
    st.flash = Math.max(0, st.flash - dt * 3.2);
    st.flashT -= dt * rainK;
    if (st.flashT < 0) { st.flash = 1; st.flashT = 6 + Math.random() * 12; }
    hemi.intensity += st.flash * 2.2;

    // brouillard
    tmpC.copy(cDayFog).lerp(cDuskFog, glow).lerp(cNightFog, night).lerp(cRainFog.clone().multiplyScalar(lerp(1, 0.12, night)), bad * 0.85);
    scene.fog.color.copy(tmpC);
    scene.fog.density = 0.0017 + rainK * 0.0016 + fogK * 0.0072 + glow * 0.0006;
    renderer.toneMappingExposure = lerp(0.72, 1.35, night) * (1 - bad * 0.08) + st.flash * 0.5;
    if (bloom) { bloom.strength = lerp(0.28, 0.75, night) + glow * 0.25; bloom.threshold = lerp(0.95, 0.75, night); }

    // éléments du ciel
    stars.material.opacity = night * (1 - bad * 0.9); stars.position.copy(camPos);
    moon.position.copy(camPos).addScaledVector(moonDir, 3600); moon.material.opacity = e < 0.05 ? clamp(night * 1.2, 0, 1) * (1 - bad * 0.9) : 0;
    sky.position.copy(camPos); clouds.position.set(camPos.x, 520, camPos.z);
    cloudMat.map.offset.x = clock * 0.0006; cloudMat.map.offset.y = clock * 0.0002;
    cloudMat.color.setRGB(1, 1, 1).lerp(tmpC2.setRGB(1, 0.62, 0.42), glow).lerp(tmpC2.setRGB(0.07, 0.09, 0.17), night).lerp(tmpC2.setRGB(0.42, 0.45, 0.5), rainK * 0.8);
    cloudMat.opacity = lerp(0.8, 1, bad);
    if (rain) {
      rain.visible = rainK > 0.02; rain.material.uniforms.uT.value = clock; rain.material.uniforms.uCam.value.copy(camPos); rain.material.uniforms.uA.value = rainK;
    }

    // lumières ponctuelles temporaires
    for (const l of pool) {
      const d = l.userData;
      if (d.life > 0) { d.life -= dt; l.intensity = d.base * clamp(d.life / d.max, 0, 1) * (0.85 + Math.random() * 0.3); if (d.life <= 0) { l.intensity = 0; l.position.y = -50; } }
    }
    // ombre fixe centrée sur la forteresse (pas de scintillement)
    envAge += dt;
    if (Q.env && envAge > 5) { envAge = 0; updateEnv(); }
  }
  function updateEnv() {
    if (envTex) envTex.dispose();
    envTex = pmrem.fromScene(envScene, 0.02, 1, 9000).texture;
    scene.environment = envTex;
    scene.environmentIntensity = lerp(0.9, 0.5, st.night) * (1 - 0.3 * clamp(st.wxK, 0, 1));
  }
  function flashLight(x, y, z, color, intensity, life) {
    if (!pool.length) return;
    let best = pool[0];
    for (const l of pool) if (l.userData.life < best.userData.life) best = l;
    best.position.set(x, y, z); best.color.set(color); best.userData.life = best.userData.max = life; best.userData.base = intensity; best.intensity = intensity;
  }

  function render() {
    if (composer) composer.render(); else renderer.render(scene, camera);
  }

  applyQuality(qKey);
  return { renderer, scene, camera, sky, sun, hemi, st, update, render, resize, applyQuality, setPR, flashLight, sunDir, get Q() { return Q; }, get pr() { return curPR; }, get composer() { return composer; }, pool };
}
