// Client des missions 3D : carte, PNJ, joueurs, caméra, interactions, HUD.
import * as THREE from 'three';
import { createCharacter, makeTag, retag, ARCHETYPES, toon, COLOR_NAMES } from './chars.js';

const Maps = window.CNMaps;
const $ = id => document.getElementById(id);
const h = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const colorOf = id => `hsl(${(id * 67 + 10) % 360} 70% 68%)`;
const fullLook = l => Object.assign({}, ARCHETYPES[(l && l.arch) || 'stratege'], l || {});
const REACH = { npc: 2.6, scene: 3.4, player: 2.7 };
const PERS = { trusting: 'confiant', loyal: 'loyal', ambitious: 'ambitieux', paranoid: 'paranoïaque', cowardly: 'craintif', authority: 'autorité' };
const COSTS = { charm: 1, probe: 1, rumor: 2, intimidate: 2, blackmail: 2, disappear: 4, clean: 1, plant: 2, investigate: 0, smell: 1 };
const ACT_NAMES = { charm: 'Charme…', probe: 'Sondage…', rumor: 'Rumeur…', intimidate: 'Intimidation…', blackmail: 'Chantage…', disappear: 'Disparition…', clean: 'Effacement des traces…', plant: 'Dépôt de fausse preuve…', investigate: 'Enquête…', smell: 'Parfum…' };

export function createMissionClient({ Net, beep, quality, getUsers }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 400);
  const api = { scene, camera, name: 'mission', active: false };

  // ------------------------------------------------------------ état
  let map = null, mapId = '', world = null, theme = null;
  let mState = null, me = null;                 // état public / privé
  const myId = () => Net.id;
  const player = { x: 10, z: 10, ry: 0, vx: 0, vz: 0, speed: 0 };
  const cam = { yaw: 0.0, pitch: 0.95, dist: 11 };
  const keys = new Set();
  const ents = { players: new Map(), npcs: new Map() };   // id -> {char, tag, x, z, tx, tz, ry, flags}
  const sceneMarks = new Map();
  let focus = null, panel = null, busy = null, lastSend = 0, lastSentX = 0, lastSentZ = 0, sprint = false;
  let moonLight, hemi, lampLights = [], ring, blackout = false, blackoutK = 0, shakeT = 0;
  let awaitSpawn = false;
  const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
  const drag = { id: null, x: 0, y: 0, moved: 0, t: 0, btn: 0 };
  const logBox = () => $('mLog');

  // ------------------------------------------------------------ construction de la carte
  function tileTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, 128, 128); g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 3; g.strokeRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(0,0,0,.06)'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * 128, Math.random() * 128, 10 + Math.random() * 20, 2);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  function clearWorld() {
    if (!world) return;
    scene.remove(world);
    world.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    world = null; ents.players.clear(); ents.npcs.clear(); sceneMarks.clear(); lampLights = [];
  }
  function build(id) {
    clearWorld();
    mapId = id; map = Maps.get(id); theme = map.theme;
    world = new THREE.Group(); scene.add(world);
    scene.background = new THREE.Color(theme.sky); scene.fog = new THREE.FogExp2(theme.fog, theme.fogD);
    const [W, D] = map.size;

    hemi = new THREE.HemisphereLight(theme.ambient, 0x1a1218, theme.ambI); world.add(hemi);
    moonLight = new THREE.DirectionalLight(theme.sun, theme.sunI); moonLight.position.set(20, 40, 12);
    if (quality.shadows) {
      moonLight.castShadow = true; moonLight.shadow.mapSize.set(quality.shadows, quality.shadows);
      const s = moonLight.shadow.camera; s.left = -30; s.right = 30; s.top = 30; s.bottom = -30; s.near = 1; s.far = 120; moonLight.shadow.bias = -0.0006; moonLight.shadow.normalBias = 0.05;
    }
    world.add(moonLight, moonLight.target);

    // sol et zones
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W * 4, D * 4), toon(theme.ground)); ground.rotation.x = -Math.PI / 2; ground.position.set(W / 2, 0, D / 2); ground.receiveShadow = true; world.add(ground);
    const tile = tileTexture();
    for (const a of map.areas) {
      const [ax, az, aw, ad] = a.rect;
      const tx = tile.clone(); tx.needsUpdate = true; tx.repeat.set(aw / 2, ad / 2);
      const mat = new THREE.MeshToonMaterial({ color: a.c, map: a.indoor ? tx : null, gradientMap: toon('#fff').gradientMap });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(aw, ad), mat); m.rotation.x = -Math.PI / 2; m.position.set(ax + aw / 2, 0.02, az + ad / 2); m.receiveShadow = true; world.add(m);
    }
    // murs
    const wallMat = toon('#3a3544'), capMat = toon('#59526a');
    for (const [x, z, w, d] of map.walls) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, d), wallMat); b.position.set(x + w / 2, 1.6, z + d / 2); b.castShadow = b.receiveShadow = true; world.add(b);
      const c = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.12, d + 0.04), capMat); c.position.set(x + w / 2, 3.26, z + d / 2); world.add(c);
    }
    // clôture périmétrique
    const fm = toon('#1c1a24');
    for (const [x, z, w, d] of [[0, 0.4, W, 0.2], [0, D - 0.6, W, 0.2], [0.4, 0, 0.2, D], [W - 0.6, 0, 0.2, D]]) { const f = new THREE.Mesh(new THREE.BoxGeometry(w, 1.5, d), fm); f.position.set(x + w / 2, 0.75, z + d / 2); world.add(f); }
    // objets
    const lampList = [];
    for (const p of map.props) {
      if (p.k === 'box') {
        const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), toon(p.c)); m.position.set(p.x, (p.y || 0) + p.h / 2, p.z); m.castShadow = m.receiveShadow = true; world.add(m);
      } else if (p.k === 'tree') {
        const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * p.s, 0.22 * p.s, 1.6 * p.s, 7), toon('#3d2b22')); tr.position.set(p.x, 0.8 * p.s, p.z); tr.castShadow = true; world.add(tr);
        const cn = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1 * p.s, 0), toon(map.id === 'lycee' ? '#2b4a34' : '#37503a')); cn.position.set(p.x, 2.2 * p.s, p.z); cn.scale.y = 1.2; cn.castShadow = true; world.add(cn);
      } else if (p.k === 'lamp') lampList.push(p);
    }
    const cols = (quality.lamps || 10);
    const step = Math.max(1, Math.ceil(lampList.length / cols));
    lampList.forEach((p, i) => {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(p.c).multiplyScalar(3.2), toneMapped: false })); bulb.position.set(p.x, p.y, p.z); world.add(bulb);
      if (i % step === 0) { const l = new THREE.PointLight(p.c, 55 * p.i, p.d * 1.5, 1.4); l.position.set(p.x, p.y - 0.2, p.z); world.add(l); lampLights.push({ l, base: 55 * p.i }); }
    });
    // étoiles + lune
    const sp = new Float32Array(600 * 3); for (let i = 0; i < 600; i++) { const a = Math.random() * 6.283, b = Math.random() * 1.2 + 0.15, r = 160; sp[i * 3] = W / 2 + Math.cos(a) * Math.cos(b) * r; sp[i * 3 + 1] = Math.sin(b) * r; sp[i * 3 + 2] = D / 2 + Math.sin(a) * Math.cos(b) * r; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    world.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.1, sizeAttenuation: false, fog: false })));
    // anneau de sélection
    ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 0.4), toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    ring.rotation.x = -Math.PI / 2; ring.visible = false; world.add(ring);

    // PNJ
    for (const d of map.npcs) {
      const look = Object.assign({ expr: 'neutral', glow: false, tomoe: false }, fullLook({ arch: 'stratege' }), d.look, { expr: d.authority ? 'cold' : 'neutral', glow: false, tomoe: false });
      const char = createCharacter(look); char.group.position.set(map.nodes[d.start][0], 0, map.nodes[d.start][1]); world.add(char.group);
      const tag = makeTag(d.name, d.authority ? '#ff8f9a' : '#e8e8f2', d.role); tag.position.y = 2.25; char.group.add(tag);
      ents.npcs.set(d.id, { char, tag, def: d, x: map.nodes[d.start][0], z: map.nodes[d.start][1], tx: map.nodes[d.start][0], tz: map.nodes[d.start][1], ry: 0, tr: 0, flags: 0, expr: look.expr });
    }
    updateScenes();
  }

  function ensurePlayers() {
    if (!mState || !world) return;
    for (const p of mState.players) {
      if (ents.players.has(p.id)) { const e = ents.players.get(p.id); e.char.group.visible = true; continue; }
      const look = fullLook(p.look), char = createCharacter(look);
      char.group.position.set(player.x, 0, player.z); world.add(char.group);
      const tag = makeTag(p.name, p.id === myId() ? '#ffd0d6' : '#ffffff'); tag.position.y = 2.3; char.group.add(tag);
      ents.players.set(p.id, { char, tag, name: p.name, x: player.x, z: player.z, tx: player.x, tz: player.z, ry: 0, tr: 0, flags: 0 });
    }
    for (const [id, e] of ents.players) if (!mState.players.some(p => p.id === id)) { world.remove(e.char.group); ents.players.delete(id); }
  }

  function updateScenes() {
    if (!world || !mState) return;
    const seen = new Set();
    for (const s of mState.scenes) {
      seen.add(s.id);
      if (sceneMarks.has(s.id)) { const g = sceneMarks.get(s.id); g.userData.solved = s.solved; continue; }
      const g = new THREE.Group(); g.position.set(s.x, 0, s.z);
      const tape = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.5, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.6, 0.2), toneMapped: false, side: THREE.DoubleSide })); tape.rotation.x = -Math.PI / 2; tape.position.y = 0.06; g.add(tape);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 6, 6, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.4, 0.4), toneMapped: false, transparent: true, opacity: 0.55, side: THREE.DoubleSide })); beam.position.y = 3; g.add(beam);
      const chalk = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.5), new THREE.MeshBasicMaterial({ color: 0xe8e8e8, transparent: true, opacity: 0.7 })); chalk.rotation.x = -Math.PI / 2; chalk.position.y = 0.05; g.add(chalk);
      const lab = makeTag('Scène : ' + s.name, '#ffd8a0', s.area); lab.position.y = 3.2; lab.scale.set(2.2, 0.55, 1); g.add(lab);
      g.userData = { beam, tape }; world.add(g); sceneMarks.set(s.id, g);
    }
    for (const [id, g] of sceneMarks) if (!seen.has(id)) { world.remove(g); sceneMarks.delete(id); }
  }

  // ------------------------------------------------------------ entrées
  function typing() { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA'); }
  addEventListener('keydown', e => {
    if (!api.active || typing() || !$('mHud') || $('mHud').classList.contains('hidden')) {
      if (api.active && e.code === 'Enter' && !typing() && !$('mHud').classList.contains('hidden')) { $('mMsg').focus(); e.preventDefault(); }
      return;
    }
    keys.add(e.code);
    if (e.code === 'KeyE') toggleFocusPanel();
    else if (e.code === 'KeyJ') toggleOverlay('mJournal', buildJournal);
    else if (e.code === 'KeyK') toggleOverlay('mAccuse', buildAccuse);
    else if (e.code === 'Escape') { if (busy) cancelBusy(); else closeAllOverlays(); }
    else if (e.code === 'Enter') { $('mMsg').focus(); e.preventDefault(); }
    else if (e.code === 'KeyH') toggleOverlay('mHelp', buildHelp);
    if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  const canvas = () => $('gl');
  function overCanvas(e) { return e.target === canvas(); }
  addEventListener('pointerdown', e => {
    if (!api.active || !overCanvas(e)) return;
    if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.4 && joy.id === null) { joy.id = e.pointerId; joy.ox = joy.x = e.clientX; joy.oy = joy.y = e.clientY; return; }
    if (drag.id === null) { drag.id = e.pointerId; drag.x = e.clientX; drag.y = e.clientY; drag.moved = 0; drag.t = performance.now(); drag.btn = e.button; }
  });
  addEventListener('pointermove', e => {
    if (e.pointerId === joy.id) { joy.x = e.clientX; joy.y = e.clientY; return; }
    if (e.pointerId === drag.id) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      cam.yaw -= dx * 0.006; cam.pitch = clamp(cam.pitch + dy * 0.005, 0.35, 1.35);
    }
  });
  const up = e => {
    if (e.pointerId === joy.id) { joy.id = null; return; }
    if (e.pointerId === drag.id) {
      const wasClick = drag.moved < 6 && performance.now() - drag.t < 350 && api.active;
      drag.id = null;
      if (wasClick) clickPick(e.clientX, e.clientY);
    }
  };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  addEventListener('wheel', e => { if (api.active && overCanvas(e)) cam.dist = clamp(cam.dist + e.deltaY * 0.01, 5, 20); }, { passive: true });
  addEventListener('contextmenu', e => { if (api.active && overCanvas(e)) e.preventDefault(); });

  function clickPick(cx, cy) {
    let best = null, bd = 48;
    const v = new THREE.Vector3();
    const test = (type, id, x, y, z) => {
      v.set(x, y, z).project(camera); if (v.z > 1) return;
      const sx = (v.x * 0.5 + 0.5) * innerWidth, sy = (-v.y * 0.5 + 0.5) * innerHeight, d = Math.hypot(sx - cx, sy - cy);
      if (d < bd) { bd = d; best = { type, id }; }
    };
    for (const [id, e] of ents.npcs) if (!(e.flags & 1)) test('npc', id, e.x, 1.2, e.z);
    for (const [id, e] of ents.players) if (id !== myId()) test('player', id, e.x, 1.2, e.z);
    for (const [id, g] of sceneMarks) test('scene', id, g.position.x, 0.5, g.position.z);
    if (best) {
      if (distTo(best) > reachOf(best) + 0.3) toast(`Trop loin (${Math.round(distTo(best))} m). Rapproche-toi.`, false);
      else openPanel(best);
    } else closePanel();
  }
  $('tcAct').onclick = () => toggleFocusPanel();
  $('tcSprint').onpointerdown = () => { sprint = true; }; $('tcSprint').onpointerup = () => { sprint = false; };

  // ------------------------------------------------------------ helpers d'entités
  const posOf = f => {
    if (f.type === 'npc') { const e = ents.npcs.get(f.id); return e && [e.x, e.z]; }
    if (f.type === 'player') { const e = ents.players.get(f.id); return e && [e.x, e.z]; }
    const g = sceneMarks.get(f.id); return g && [g.position.x, g.position.z];
  };
  const reachOf = f => REACH[f.type];
  const distTo = f => { const p = posOf(f); return p ? Math.hypot(p[0] - player.x, p[1] - player.z) : 99; };
  const npcInfo = id => (me && me.npcs && me.npcs[id]) || { trust: 0, susp: 0, fear: 0 };
  const playerName = id => { const p = mState && mState.players.find(x => x.id === id); return p ? p.name : '?'; };

  function computeFocus() {
    let best = null, bd = 1e9;
    const consider = (type, id) => { const f = { type, id }, d = distTo(f); if (d <= reachOf(f) - 0.1 && d < bd) { bd = d; best = f; } };
    for (const [id, e] of ents.npcs) if (!(e.flags & 1)) consider('npc', id);
    for (const id of sceneMarks.keys()) consider('scene', id);
    for (const id of ents.players.keys()) if (id !== myId()) consider('player', id);
    focus = best;
  }
  function toggleFocusPanel() {
    if (panel) return closePanel();
    if (focus) openPanel(focus);
  }

  // ------------------------------------------------------------ boucle
  api.update = (dt, t) => {
    if (!world) return;
    // déplacement local
    let mx = 0, mz = 0;
    if (!typing()) {
      if (keys.has('KeyW') || keys.has('KeyZ') || keys.has('ArrowUp')) mz += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) mz -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
      if (keys.has('KeyA') || keys.has('KeyQ') || keys.has('ArrowLeft')) mx -= 1;
    }
    if (joy.id !== null) { mx += clamp((joy.x - joy.ox) / 50, -1, 1); mz -= clamp((joy.y - joy.oy) / 50, -1, 1); }
    const len = Math.hypot(mx, mz);
    const playing = mState && mState.phase === 'play';
    if (len > 0.05 && playing) {
      const f = [-Math.sin(cam.yaw), -Math.cos(cam.yaw)], r = [Math.cos(cam.yaw), -Math.sin(cam.yaw)];
      let dx = (f[0] * mz + r[0] * mx), dz = (f[1] * mz + r[1] * mx); const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
      const run = keys.has('ShiftLeft') || keys.has('ShiftRight') || sprint;
      const sp = (me && me.custody ? 2.6 : run ? 7.4 : 5.2) * Math.min(1, len);
      const [nx, nz] = Maps.collide(map, player.x + dx * sp * dt, player.z + dz * sp * dt, 0.4);
      player.x = nx; player.z = nz; player.speed = sp / 5.2;
      let da = Math.atan2(dx, dz) - player.ry; da = Math.atan2(Math.sin(da), Math.cos(da)); player.ry += da * Math.min(1, dt * 12);
    } else player.speed = 0;
    // envoi position
    if (playing && t - lastSend > 66) {
      const moved = Math.hypot(player.x - lastSentX, player.z - lastSentZ) > 0.01;
      if (moved || t - lastSend > 600) { Net.send({ t: 'm_pos', x: +player.x.toFixed(2), z: +player.z.toFixed(2), ry: +player.ry.toFixed(2), mv: moved }); lastSentX = player.x; lastSentZ = player.z; lastSend = t; }
    }

    // entités
    ensurePlayers();
    const k = Math.min(1, dt * 12);
    for (const [id, e] of ents.players) {
      if (id === myId()) { e.x = player.x; e.z = player.z; e.ry = player.ry; e.char.group.position.set(e.x, 0, e.z); e.char.group.rotation.y = e.ry; e.char.update(dt, player.speed, t / 1000); if (me && me.custody) e.char.setExpr('angry'); else e.char.setExpr(e.char.look.expr); continue; }
      e.x += (e.tx - e.x) * k; e.z += (e.tz - e.z) * k; let da = e.tr - e.ry; da = Math.atan2(Math.sin(da), Math.cos(da)); e.ry += da * k;
      const sp = (e.flags & 1) ? 1 : 0;
      e.char.group.position.set(e.x, 0, e.z); e.char.group.rotation.y = e.ry; e.char.update(dt, sp, t / 1000);
    }
    const hide = blackout;
    for (const [id, e] of ents.npcs) {
      e.x += (e.tx - e.x) * k; e.z += (e.tz - e.z) * k; let da = e.tr - e.ry; da = Math.atan2(Math.sin(da), Math.cos(da)); e.ry += da * k;
      const gone = !!(e.flags & 1);
      e.char.group.visible = !gone;
      e.char.group.position.set(e.x, 0, e.z); e.char.group.rotation.y = e.ry;
      e.char.update(dt, (e.flags & 2) ? 0.6 : 0, t / 1000);
      const want = (e.flags & 4) ? 'scared' : e.def.authority && (e.flags & 16) ? 'angry' : (me && me.npcs && me.npcs[id] && me.npcs[id].servant) ? 'smile' : e.def.authority ? 'cold' : 'neutral';
      if (e.expr !== want) { e.expr = want; e.char.setExpr(want); }
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      e.tag.visible = !gone && d < 16; e.tag.material.opacity = clamp(1.3 - d / 14, 0.2, 1);
      if (me && me.npcs && me.npcs[id] && me.npcs[id].servant) { if (!e.servTag) { e.servTag = true; retag(e.tag, e.def.name, '#ffd34d', '⛓ à ton service'); } } else if (e.servTag) { e.servTag = false; retag(e.tag, e.def.name, e.def.authority ? '#ff8f9a' : '#e8e8f2', e.def.role); }
    }
    for (const [id, e] of ents.players) if (id !== myId()) { const d = Math.hypot(e.x - player.x, e.z - player.z); e.tag.visible = d < 24; e.tag.material.opacity = clamp(1.4 - d / 20, 0.3, 1); e.char.group.visible = true; }

    // scènes : pulsation
    for (const g of sceneMarks.values()) { g.userData.beam.material.opacity = (g.userData.solved ? 0.15 : 0.35) + Math.sin(t / 300) * 0.15; g.userData.tape.rotation.z += dt * 0.3; }

    computeFocus();
    ring.visible = !!(focus && focus.type !== 'scene');
    if (ring.visible) { const p = posOf(focus); ring.position.set(p[0], 0.08, p[1]); ring.scale.setScalar(1 + Math.sin(t / 200) * 0.08); }
    if (panel && (!posOf(panel) || distTo(panel) > reachOf(panel) + 0.6 || (panel.type === 'npc' && (ents.npcs.get(panel.id).flags & 1)))) closePanel();

    // coupure de courant : lumière réduite
    blackoutK += ((blackout ? 1 : 0) - blackoutK) * Math.min(1, dt * 3);
    hemi.intensity = theme.ambI * (1 - blackoutK * 0.82);
    moonLight.intensity = theme.sunI * (1 - blackoutK * 0.8);
    for (const l of lampLights) l.l.intensity = l.base * (1 - blackoutK);
    $('mBlack').style.opacity = blackoutK;
    scene.fog.density = theme.fogD * (1 + blackoutK * 1.5);

    // caméra
    const tx = player.x, tz = player.z, ty = 1.3;
    const cp = Math.cos(cam.pitch), sp2 = Math.sin(cam.pitch);
    let cx = tx + Math.sin(cam.yaw) * cp * cam.dist, cy = ty + sp2 * cam.dist, cz = tz + Math.cos(cam.yaw) * cp * cam.dist;
    if (shakeT > 0) { shakeT -= dt; cx += (Math.random() - 0.5) * 0.3; cy += (Math.random() - 0.5) * 0.3; }
    camera.position.set(cx, cy, cz); camera.lookAt(tx, ty, tz);
    moonLight.position.set(tx + 22, 40, tz + 12); moonLight.target.position.set(tx, 0, tz);

    // interface
    updatePrompt(); updateBusy(t); drawMini();
  };
  api.resize = (w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); };

  // ------------------------------------------------------------ réseau
  Net.on('m_snap', m => {
    if (!world) return;
    for (const a of m.p) { if (awaitSpawn && a[0] === myId()) { player.x = a[1]; player.z = a[2]; awaitSpawn = false; cam.yaw = 0; }
      const e = ents.players.get(a[0]); if (e && a[0] !== myId()) { e.tx = a[1]; e.tz = a[2]; e.tr = a[3]; e.flags = a[4] & 2 ? 1 : 0; } }
    for (const a of m.n) { const e = ents.npcs.get(a[0]); if (e) { e.tx = a[1]; e.tz = a[2]; e.tr = a[3]; e.flags = a[4]; } }
  });
  Net.on('m_fix', m => { player.x = m.x; player.z = m.z; });
  Net.on('m_me', m => { me = m; if (panel) renderPanel(); renderStats(); if (!$('mJournal').classList.contains('hidden')) buildJournal(); });
  Net.on('m_busy', m => { if (m.a) { busy = { a: m.a, until: performance.now() + m.dur * 1000, dur: m.dur }; } else busy = null; });
  Net.on('m_result', m => { toast(m.text, m.good); beep(m.good ? 620 : 200, 0.12, 0.06); if (!m.good) shakeT = 0.2; });
  Net.on('m_event', m => {
    if (m.kind === 'silent' || !m.text) return;
    const b = h('div', { class: 'ban ' + m.kind, text: m.text }); $('mBanners').prepend(b); setTimeout(() => b.classList.add('out'), 7000); setTimeout(() => b.remove(), 8000);
    if (m.kind === 'alarm') { beep(300, 0.4, 0.1, 'sawtooth'); const f = $('mFlash'); f.style.opacity = 0.6; setTimeout(() => { f.style.opacity = 0; }, 400); }
    else beep(520, 0.12, 0.05);
  });
  Net.on('m_chat', m => {
    const d = h('div', { class: 'm ' + m.kind });
    if (m.kind === 'pub') d.append(h('span', { class: 'who', style: `color:${colorOf(m.from)}`, text: m.name }), ': ' + m.text);
    else if (m.kind === 'whisper') { const mine = m.from === myId(); d.append('🤫 ', h('span', { class: 'who', style: `color:${colorOf(m.from)}`, text: mine ? 'toi' : m.name }), ' → ', h('b', { text: mine ? m.toName : 'toi' }), ' : ' + m.text); if (!mine) beep(520, 0.08, 0.05); }
    else d.textContent = m.text;
    const box = logBox(); box.append(d); while (box.children.length > 120) box.firstChild.remove(); box.scrollTop = box.scrollHeight;
  });
  $('mForm').addEventListener('submit', e => {
    e.preventDefault(); const text = $('mMsg').value.trim(); if (!text) { $('mMsg').blur(); return; }
    const to = Number($('mTo').value);
    Net.send(to ? { t: 'm_whisper', to, text } : { t: 'm_chat', text }); $('mMsg').value = ''; $('mMsg').blur();
  });
  $('mMsg').addEventListener('keydown', e => { if (e.key === 'Escape') $('mMsg').blur(); });

  api.onState = m => {
    const prevPhase = mState && mState.phase;
    mState = m; blackout = !!m.blackout;
    if (world) { ensurePlayers(); updateScenes(); }
    const to = $('mTo'), cur = to.value || '0'; to.textContent = '';
    to.append(h('option', { value: '0', text: 'À tous' }));
    for (const p of m.players) if (p.id !== myId()) to.append(h('option', { value: String(p.id), text: '🤫 ' + p.name }));
    to.value = [...to.options].some(o => o.value === cur) ? cur : '0';
    return prevPhase;
  };
  api.enter = id => { if (id !== mapId || !world) build(id); awaitSpawn = true; };
  api.setSpawn = (x, z) => { player.x = x; player.z = z; };
  api.hasWorld = () => !!world;
  api.reset = () => { me = null; busy = null; focus = null; closePanel(); $('mLog').textContent = ''; $('mBanners').textContent = ''; blackout = false; };
  api.mapSnapPos = () => ({ x: player.x, z: player.z });
  api.setState = m => { mState = m; };

  // ------------------------------------------------------------ HUD
  function toast(text, good = true) {
    const t = h('div', { class: 'toast ' + (good ? 'good' : 'bad'), text }); $('mToast').append(t);
    while ($('mToast').children.length > 4) $('mToast').firstChild.remove();
    setTimeout(() => t.classList.add('out'), 4500); setTimeout(() => t.remove(), 5200);
  }
  api.toast = toast;
  function renderStats() {
    if (!me) return;
    const s = $('mStats'); s.textContent = '';
    const pips = h('div', { class: 'pips' }); for (let i = 0; i < 10; i++) pips.append(h('i', { class: i < Math.floor(me.energy) ? 'on' : '' }));
    s.append(h('div', { class: 'row1' }, h('b', { text: '⚡ Énergie' }), pips));
    const heat = Math.min(100, me.heat);
    s.append(h('div', { class: 'row1' }, h('b', { text: '🌡 Chaleur' }), h('div', { class: 'bar heat' }, h('i', { style: `width:${heat}%;background:${heat > 70 ? '#ff2d4d' : heat > 40 ? '#ff922b' : '#69db7c'}` }))));
    s.append(h('div', { class: 'row1' }, h('b', { text: '🕶 Noirceur' }), h('span', { class: 'big', text: String(me.noir) }), me.expo ? h('span', { class: 'chip warn', text: '👁 démasqué ×' + me.expo }) : null));
    if (me.custody) s.append(h('div', { class: 'warnline', text: '🚨 CONVOQUÉ(E) : sous surveillance' }));
    if (me.alibi) s.append(h('div', { class: 'dim', text: `🪪 Alibis : ${me.alibi}` }));
    s.append(h('div', { class: 'label' }, 'Missions secrètes'));
    for (const m of me.missions) s.append(h('div', { class: 'mis' + (m.done ? ' done' : '') }, m.done ? '✔ ' : '◻ ', m.text, h('small', { text: ` +${m.reward}` })));
  }

  let lastPromptKey = '';
  function updatePrompt() {
    const el = $('mPrompt');
    if (!focus || panel) { el.classList.add('hidden'); return; }
    let txt = '';
    if (focus.type === 'npc') txt = `E — Parler à ${ents.npcs.get(focus.id).def.name}`;
    else if (focus.type === 'scene') txt = `E — Examiner la scène : ${(mState.scenes.find(s => s.id === focus.id) || {}).name || ''}`;
    else txt = `E — Interagir avec ${playerName(focus.id)}`;
    if (txt !== lastPromptKey) { el.textContent = txt; lastPromptKey = txt; }
    el.classList.remove('hidden');
  }
  function updateBusy(t) {
    const el = $('mBusy');
    if (!busy) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const k = clamp(1 - (busy.until - t) / (busy.dur * 1000), 0, 1);
    $('mBusyFill').style.width = (k * 100) + '%'; $('mBusyTxt').textContent = ACT_NAMES[busy.a] + ' (Échap pour annuler)';
  }
  function cancelBusy() { Net.send({ t: 'm_cancel' }); busy = null; }

  function drawMini() {
    const c = $('mMini'); if (!c || !map) return; const g = c.getContext('2d'), [W, D] = map.size, S = c.width / Math.max(W, D);
    g.clearRect(0, 0, c.width, c.height); g.fillStyle = 'rgba(8,8,14,.78)'; g.fillRect(0, 0, c.width, c.height);
    g.save(); g.translate(0, (c.height - D * S) / 2);
    for (const a of map.areas) { const [x, z, w, d] = a.rect; g.fillStyle = a.indoor ? 'rgba(120,120,160,.20)' : 'rgba(80,140,90,.12)'; g.fillRect(x * S, z * S, w * S, d * S); }
    g.fillStyle = 'rgba(200,200,230,.65)'; for (const [x, z, w, d] of map.walls) g.fillRect(x * S, z * S, Math.max(1, w * S), Math.max(1, d * S));
    const vis = (x, z) => Math.hypot(x - player.x, z - player.z) < 20;
    for (const [id, e] of ents.npcs) { if (e.flags & 1 || !vis(e.x, e.z)) continue; const sv = me && me.npcs && me.npcs[id] && me.npcs[id].servant; g.fillStyle = sv ? '#ffd34d' : e.def.authority ? '#ff4d6d' : '#74c0fc'; g.beginPath(); g.arc(e.x * S, e.z * S, sv ? 3.2 : 2.4, 0, 7); g.fill(); }
    for (const [id, e] of ents.players) { if (id === myId() || !vis(e.x, e.z)) continue; g.fillStyle = colorOf(id); g.beginPath(); g.arc(e.x * S, e.z * S, 3, 0, 7); g.fill(); }
    for (const s of mState ? mState.scenes : []) { g.strokeStyle = s.solved ? '#6a6' : '#ff4d4d'; g.lineWidth = 2; g.beginPath(); g.moveTo(s.x * S - 4, s.z * S - 4); g.lineTo(s.x * S + 4, s.z * S + 4); g.moveTo(s.x * S + 4, s.z * S - 4); g.lineTo(s.x * S - 4, s.z * S + 4); g.stroke(); }
    g.save(); g.translate(player.x * S, player.z * S); g.rotate(-player.ry + Math.PI); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -5); g.lineTo(-3.5, 4); g.lineTo(3.5, 4); g.closePath(); g.fill(); g.restore();
    g.restore();
    const a = Maps.areaAt(map, player.x, player.z); const top = $('mTop'); const txt = a ? a.name : 'Extérieur';
    if (top.dataset.area !== txt) { top.dataset.area = txt; }
  }

  // ------------------------------------------------------------ panneau d'interaction
  function openPanel(f) { panel = Object.assign({ mode: 'menu' }, f); renderPanel(); $('mPanel').classList.remove('hidden'); }
  function closePanel() { panel = null; $('mPanel').classList.add('hidden'); }
  function bar(label, v, cls) { return h('div', { class: 'meter' }, h('span', { text: label }), h('div', { class: 'bar ' + cls }, h('i', { style: `width:${clamp(v, 0, 100)}%` })), h('b', { text: String(Math.round(v)) })); }
  function energyOk(cost) { return me && me.energy >= cost; }
  function act(a, extra) { Net.send(Object.assign({ t: 'm_act', a }, extra)); }
  function btn(label, cost, on, disabled, hint) {
    const b = h('button', { class: 'abtn', disabled: !!disabled, onclick: on, title: hint || '' }, h('span', { text: label }), cost !== null && cost !== undefined ? h('small', { text: cost ? `${cost} ⚡` : 'gratuit' }) : null);
    if (hint && disabled) b.append(h('em', { text: hint })); return b;
  }
  function isolation(n) {
    const r = blackout ? 4.5 : 9; let c = 0; const names = [];
    for (const [id, e] of ents.npcs) { if (id === n.def.id || (e.flags & 1)) continue; if (me && me.npcs && me.npcs[id] && me.npcs[id].servant) continue; if (Math.hypot(e.x - n.x, e.z - n.z) <= r) { c++; names.push(e.def.name); } }
    for (const [id, e] of ents.players) { if (id === myId()) continue; if (Math.hypot(e.x - n.x, e.z - n.z) <= r) { c++; names.push(playerName(id)); } }
    return { count: c, names };
  }
  function renderPanel() {
    if (!panel || !me) return;
    const P = $('mPanel'); P.textContent = '';
    const close = h('button', { class: 'x', onclick: closePanel, text: '✕' });
    if (panel.type === 'npc') {
      const n = ents.npcs.get(panel.id), d = n.def, inf = npcInfo(panel.id);
      P.append(close, h('h3', { text: d.name }), h('div', { class: 'dim', text: `${d.role} · ${PERS[d.pers] || ''}` }));
      P.append(bar('Confiance', inf.trust, 'trust'), bar('Méfiance', inf.susp, 'susp'), bar('Peur', inf.fear, 'fear'));
      if (inf.secret) P.append(h('div', { class: 'secret', text: '🔎 ' + inf.secret }));
      if (inf.servant) P.append(h('div', { class: 'chip ok', text: '⛓ À ton service' }));
      else if (inf.otherServant) P.append(h('div', { class: 'chip warn', text: '⛓ Asservi par un rival' }));
      if (panel.mode === 'menu') {
        const g = h('div', { class: 'agrid' });
        g.append(btn('💬 Charmer', 1, () => act('charm', { npc: d.id }), !energyOk(1)));
        g.append(btn('🔎 Sonder', 1, () => act('probe', { npc: d.id }), !energyOk(1)));
        g.append(btn('📢 Rumeur…', 2, () => { panel.mode = 'rumor'; panel.target = null; panel.claim = 'tricheur'; renderPanel(); }, !energyOk(2)));
        if (!d.authority) {
          g.append(btn('😨 Intimider', 2, () => act('intimidate', { npc: d.id }), !energyOk(2)));
          g.append(btn('⛓ Faire chanter', 2, () => act('blackmail', { npc: d.id }), !energyOk(2) || !inf.secret, !inf.secret ? 'Il faut connaître son secret' : ''));
          const iso = isolation(n);
          g.append(btn('🕳 Faire disparaître', 4, () => act('disappear', { npc: d.id }), !energyOk(4) || iso.count > 0, iso.count > 0 ? `Isoler : ${iso.names.slice(0, 2).join(', ')}${iso.count > 2 ? '…' : ''} à proximité` : ''));
        }
        P.append(g);
        if (inf.servant || inf.obey) {
          P.append(h('div', { class: 'label', text: 'Ordres' }));
          const o = h('div', { class: 'agrid' });
          o.append(btn('👀 Faire le guet…', 1, () => { panel.mode = 'lookout'; renderPanel(); }, !energyOk(1)));
          o.append(btn('🪤 Attirer quelqu\'un…', 1, () => { panel.mode = 'lure'; panel.target = null; renderPanel(); }, !energyOk(1)));
          if (inf.servant) { o.append(btn('🪪 Alibi', 1, () => Net.send({ t: 'm_cmd', cmd: 'alibi', npc: d.id }), !energyOk(1) || me.alibi >= 2)); o.append(btn('🔓 Libérer', null, () => Net.send({ t: 'm_cmd', cmd: 'dismiss', npc: d.id }))); }
          P.append(o);
        }
      } else if (panel.mode === 'rumor') {
        P.append(h('div', { class: 'label', text: 'Contre qui ?' }));
        const ts = h('div', { class: 'targets' });
        for (const p of mState.players) if (p.id !== myId()) ts.append(h('button', { class: 'tg' + (panel.target && panel.target.type === 'player' && panel.target.id === p.id ? ' sel' : ''), style: `color:${colorOf(p.id)}`, onclick: () => { panel.target = { type: 'player', id: p.id }; renderPanel(); }, text: '👤 ' + p.name }));
        for (const [id, e] of ents.npcs) if (id !== d.id && !(e.flags & 1) && !e.def.authority) ts.append(h('button', { class: 'tg' + (panel.target && panel.target.type === 'npc' && panel.target.id === id ? ' sel' : ''), onclick: () => { panel.target = { type: 'npc', id }; renderPanel(); }, text: e.def.name }));
        P.append(ts, h('div', { class: 'label', text: 'Accusation' }));
        const cs = h('div', { class: 'targets' }); for (const c of ['tricheur', 'voleur', 'violent', 'espion']) cs.append(h('button', { class: 'tg' + (panel.claim === c ? ' sel' : ''), onclick: () => { panel.claim = c; renderPanel(); }, text: c }));
        P.append(cs, h('div', { class: 'row' }, btn('Lancer la rumeur', 2, () => { act('rumor', { npc: d.id, target: panel.target, claim: panel.claim }); panel.mode = 'menu'; renderPanel(); }, !panel.target || !energyOk(2)), h('button', { class: 'ghost', onclick: () => { panel.mode = 'menu'; renderPanel(); }, text: '← Retour' })));
      } else if (panel.mode === 'lookout' || panel.mode === 'lure') {
        const spots = map.hide;
        if (panel.mode === 'lure') {
          P.append(h('div', { class: 'label', text: 'Qui attirer ?' }));
          const ts = h('div', { class: 'targets' });
          for (const [id, e] of ents.npcs) if (id !== d.id && !(e.flags & 1) && !e.def.authority) ts.append(h('button', { class: 'tg' + (panel.target === id ? ' sel' : ''), onclick: () => { panel.target = id; renderPanel(); }, text: e.def.name }));
          P.append(ts);
        }
        P.append(h('div', { class: 'label', text: 'Où ?' }));
        const ss = h('div', { class: 'targets' });
        for (const s of spots) ss.append(h('button', { class: 'tg' + (panel.spot === s.id ? ' sel' : ''), onclick: () => { panel.spot = s.id; renderPanel(); }, text: s.name }));
        P.append(ss, h('div', { class: 'row' },
          btn('Donner l\'ordre', 1, () => { Net.send({ t: 'm_cmd', cmd: panel.mode, npc: d.id, target: panel.target, spot: panel.spot }); panel.mode = 'menu'; renderPanel(); }, !panel.spot || (panel.mode === 'lure' && !panel.target) || !energyOk(1)),
          h('button', { class: 'ghost', onclick: () => { panel.mode = 'menu'; renderPanel(); }, text: '← Retour' })));
      }
    } else if (panel.type === 'scene') {
      const s = mState.scenes.find(x => x.id === panel.id) || { name: '?', area: '' };
      P.append(close, h('h3', { text: 'Scène : ' + s.name }), h('div', { class: 'dim', text: `Disparition — ${s.area}${s.solved ? ' · résolue' : ''}` }));
      if (panel.mode === 'menu') {
        const g = h('div', { class: 'agrid' });
        g.append(btn('🔍 Enquêter', 0, () => act('investigate', { scene: s.id })));
        g.append(btn('🧽 Effacer une trace', 1, () => act('clean', { scene: s.id }), !energyOk(1)));
        g.append(btn('🎭 Planter une preuve…', 2, () => { panel.mode = 'plant'; panel.target = 0; panel.attr = 'hair'; renderPanel(); }, !energyOk(2)));
        g.append(btn('⚖ Accuser…', null, () => { closePanel(); toggleOverlay('mAccuse', buildAccuse); }));
        P.append(g);
      } else {
        P.append(h('div', { class: 'label', text: 'Incriminer qui ?' }));
        const ts = h('div', { class: 'targets' }); for (const p of mState.players) if (p.id !== myId()) ts.append(h('button', { class: 'tg' + (panel.target === p.id ? ' sel' : ''), style: `color:${colorOf(p.id)}`, onclick: () => { panel.target = p.id; renderPanel(); }, text: p.name }));
        const as = h('div', { class: 'targets' });
        for (const [a, l] of [['hair', 'Cheveu'], ['fibre', 'Fibre de tissu'], ['scent', 'Parfum']]) { const ok = a !== 'scent' || (panel.target && me.known[panel.target] && me.known[panel.target].scent); as.append(h('button', { class: 'tg' + (panel.attr === a ? ' sel' : ''), disabled: !ok, onclick: () => { panel.attr = a; renderPanel(); }, text: l + (a === 'scent' && !ok ? ' (inconnu)' : '') })); }
        P.append(ts, h('div', { class: 'label', text: 'Quel indice ?' }), as, h('div', { class: 'row' }, btn('Déposer', 2, () => { act('plant', { scene: s.id, target: panel.target, attr: panel.attr }); panel.mode = 'menu'; renderPanel(); }, !panel.target || !energyOk(2)), h('button', { class: 'ghost', onclick: () => { panel.mode = 'menu'; renderPanel(); }, text: '← Retour' })));
      }
    } else if (panel.type === 'player') {
      const p = mState.players.find(x => x.id === panel.id) || { name: '?' }, kn = me.known[panel.id];
      P.append(close, h('h3', { style: `color:${colorOf(panel.id)}`, text: p.name }), h('div', { class: 'dim', text: 'Un autre élève… ami ou rival ?' }));
      if (kn && kn.scent) P.append(h('div', { class: 'secret', text: `👃 Parfum connu : ${kn.scent}` }));
      const g = h('div', { class: 'agrid' });
      g.append(btn('👃 Sentir son parfum', 1, () => act('smell', { player: panel.id }), !energyOk(1)));
      g.append(btn('🤫 Chuchoter', null, () => { $('mTo').value = String(panel.id); $('mMsg').focus(); closePanel(); }));
      P.append(g);
    }
  }

  // ------------------------------------------------------------ overlays
  function closeAllOverlays() { for (const id of ['mJournal', 'mAccuse', 'mHelp']) $(id).classList.add('hidden'); }
  function toggleOverlay(id, builder) { const el = $(id), was = !el.classList.contains('hidden'); closeAllOverlays(); if (!was) { builder(); el.classList.remove('hidden'); } }
  function buildJournal() {
    const J = $('mJournal'); J.textContent = ''; if (!me) return;
    const card = h('div', { class: 'card wide' }, h('h2', { text: '📓 Journal' }));
    card.append(h('div', { class: 'label', text: 'Missions secrètes' }), ...me.missions.map(m => h('p', { class: m.done ? 'pos' : '', text: (m.done ? '✔ ' : '◻ ') + m.text + ` (+${m.reward})` })));
    card.append(h('div', { class: 'label', text: `Renseignements (${me.intel.length})` }));
    if (!me.intel.length) card.append(h('p', { class: 'dim', text: 'Sonde les PNJ pour apprendre leurs secrets et leurs relations.' }));
    for (const i of [...me.intel].reverse()) card.append(h('p', { text: (i.kind === 'secret' ? '🔎 ' : i.kind === 'witness' ? '👁 ' : '🔗 ') + i.text }));
    card.append(h('div', { class: 'label', text: `Indices relevés (${me.clues.length})` }));
    if (!me.clues.length) card.append(h('p', { class: 'dim', text: 'Examine une scène de disparition pour relever des indices (cheveux, fibres, parfums…). Compare-les aux joueurs !' }));
    const by = {}; for (const c of me.clues) (by[c.sceneName] = by[c.sceneName] || []).push(c);
    for (const [name, cs] of Object.entries(by)) card.append(h('div', { class: 'box' }, h('b', { text: 'Scène : ' + name }), ...cs.map(c => h('p', { text: '• ' + c.text }))));
    card.append(h('div', { class: 'label', text: 'Parfums identifiés' }), h('p', { class: 'dim', text: `Ton parfum : ${me.scent}. ` + (Object.keys(me.known).length ? Object.entries(me.known).map(([id, k]) => `${playerName(Number(id))} : ${k.scent}`).join(' · ') : 'Utilise « Sentir » sur les autres joueurs.') }));
    card.append(h('button', { class: 'primary', onclick: () => J.classList.add('hidden'), text: 'Fermer' })); J.append(card);
  }
  function buildAccuse() {
    const A = $('mAccuse'); A.textContent = '';
    const card = h('div', { class: 'card wide' }, h('h2', { text: '⚖ Accuser' }), h('p', { class: 'dim', text: 'Une accusation juste démasque le coupable (+6 pour toi). À tort : −3 pour toi. Une accusation par scène.' }));
    if (!mState.scenes.length) card.append(h('p', { class: 'dim', text: 'Aucune disparition découverte pour l\'instant.' }));
    for (const s of mState.scenes) {
      card.append(h('div', { class: 'box' }, h('b', { text: `Disparition de ${s.name} (${s.role}) — ${s.area}` + (s.solved ? ' · RÉSOLUE' : '') }),
        s.solved ? null : h('div', { class: 'targets' }, ...mState.players.filter(p => p.id !== myId()).map(p => h('button', { class: 'tg', style: `color:${colorOf(p.id)}`, onclick: () => { if (confirm(`Accuser ${p.name} de la disparition de ${s.name} ?`)) { Net.send({ t: 'm_accuse', player: p.id, scene: s.id }); A.classList.add('hidden'); } }, text: 'Accuser ' + p.name })))));
    }
    card.append(h('button', { class: 'primary', onclick: () => A.classList.add('hidden'), text: 'Fermer' })); A.append(card);
  }
  function buildHelp() {
    const H = $('mHelp'); H.textContent = '';
    H.append(h('div', { class: 'card wide' }, h('h2', { text: 'Aide rapide' }),
      h('div', { class: 'rules' },
        h('p', { html: '<b>Déplacement</b> ZQSD / WASD / flèches · <b>Courir</b> Maj · <b>Caméra</b> glisser la souris, molette pour zoomer.' }),
        h('p', { html: '<b>Interagir</b> E (ou clic sur un personnage) · <b>Journal</b> J · <b>Accuser</b> K · <b>Chat</b> Entrée · <b>Annuler</b> Échap.' }),
        h('p', { html: '<b>Énergie ⚡</b> : chaque action en coûte, elle se recharge. <b>Chaleur 🌡</b> : monte avec les actes louches vus par des témoins ou prouvés par des indices ; à 100 tu es convoqué(e).' }),
        h('p', { html: '<b>Disparition</b> : isole un PNJ (personne dans les 9 m — 4,5 m pendant une coupure de courant), puis efface tes traces avant que l\'absence ne soit découverte (30 s). Les serviteurs peuvent faire le guet ou attirer quelqu\'un.' }),
        h('p', { html: '<b>Minicarte</b> : tu ne vois que ce qui est à moins de 20 m. Doré = tes serviteurs. Croix rouge = scène.' })),
      h('button', { class: 'primary', onclick: () => H.classList.add('hidden'), text: 'Fermer' })));
  }
  $('mbJournal').onclick = () => toggleOverlay('mJournal', buildJournal);
  $('mbAccuse').onclick = () => toggleOverlay('mAccuse', buildAccuse);
  $('mbHelp').onclick = () => toggleOverlay('mHelp', buildHelp);
  api.closeOverlays = closeAllOverlays;
  api.buildHelp = () => { buildHelp(); $('mHelp').classList.remove('hidden'); };
  api.me = () => me;
  return api;
}
