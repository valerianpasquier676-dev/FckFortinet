// Classe Noire — orchestration : connexion, création de personnage, salon 3D, jeu de table, missions.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ARCHETYPES, HAIR_COLORS, EYE_COLORS, ACCENT_COLORS, setOutlines } from './chars.js';
import { Net } from './net.js';
import { createHub } from './hub3d.js';
import { createMissionClient } from './mission3d.js';
import { initTable } from './tableui.js';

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
const store = { get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const colorOf = id => `hsl(${(id * 67 + 10) % 360} 70% 68%)`;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// ------------------------------------------------------------------ qualité
const QUALITIES = {
  low: { label: 'Bas', pr: 1, shadows: 0, lamps: 6, bloom: false, outlines: false, msaa: 0 },
  medium: { label: 'Moyen', pr: 1.5, shadows: 1024, lamps: 10, bloom: true, outlines: true, msaa: 2 },
  high: { label: 'Élevé', pr: 2, shadows: 2048, lamps: 16, bloom: true, outlines: true, msaa: 4 },
};
const qKey = QUALITIES[store.get('cn_q', '')] ? store.get('cn_q') : (isTouch ? 'low' : 'medium');
const quality = QUALITIES[qKey];
setOutlines(quality.outlines);

// ------------------------------------------------------------------ audio
let actx = null, muted = store.get('cn_mute', '0') === '1';
function beep(f, d = 0.12, v = 0.07, type = 'sine') {
  if (muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + d);
  } catch {}
}

// ------------------------------------------------------------------ rendu
let renderer, composer, renderPass, bloom;
const hub = (() => { try { return createHub(); } catch (e) { console.error(e); return null; } })();
renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: !quality.bloom, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pr));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
if (quality.shadows) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
const missionC = createMissionClient({ Net, beep, quality, getUsers: () => users });
let active = hub;
function vw() { return innerWidth || 1280; } function vh() { return innerHeight || 720; }
if (quality.bloom) {
  const rt = new THREE.WebGLRenderTarget(vw(), vh(), { type: THREE.HalfFloatType, samples: quality.msaa });
  composer = new EffectComposer(renderer, rt);
  renderPass = new RenderPass(hub.scene, hub.camera); composer.addPass(renderPass);
  bloom = new UnrealBloomPass(new THREE.Vector2(vw(), vh()), 0.5, 0.6, 1.2); composer.addPass(bloom);
  composer.addPass(new OutputPass());
}
function resize() {
  renderer.setSize(vw(), vh(), false);
  if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(vw(), vh()); }
  hub.resize(vw(), vh()); missionC.resize(vw(), vh());
}
addEventListener('resize', resize); resize();
function setActive(a) {
  if (active === a) return;
  active = a; missionC.active = a === missionC; if (renderPass) { renderPass.scene = a.scene; renderPass.camera = a.camera; }
}
hub.setShadows(!!quality.shadows);

let last = performance.now();
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  hub.update(dt); if (active === missionC) missionC.update(dt, t);
  if (composer) composer.render(); else renderer.render(active.scene, active.camera);
}
requestAnimationFrame(frame);

// interaction souris avec le salon
$('gl').addEventListener('pointerdown', e => { if (active === hub) hub.pointer.down(e.clientX); });
addEventListener('pointermove', e => { if (active === hub) hub.pointer.move(e.clientX); });
addEventListener('pointerup', () => hub.pointer.up());
$('gl').addEventListener('wheel', e => { if (active === hub) hub.pointer.wheel(e.deltaY); }, { passive: true });

// ------------------------------------------------------------------ création de personnage
let look = (() => { try { return JSON.parse(store.get('cn_look', '')) || null; } catch { return null; } })();
const defLook = arch => ({ arch, hair: ARCHETYPES[arch].hair, eyes: ARCHETYPES[arch].eyes, accent: ARCHETYPES[arch].accent });
if (!look || !ARCHETYPES[look.arch]) look = defLook('stratege');
let editing = false;
$('name').value = store.get('cn_name', '');

function buildCreator() {
  const grid = $('archGrid'); grid.textContent = '';
  for (const [k, a] of Object.entries(ARCHETYPES)) {
    grid.append(h('button', { class: 'arch' + (look.arch === k ? ' sel' : ''), type: 'button', onclick: () => { look = defLook(k); buildCreator(); hub.setPreviewLook(look); } },
      h('b', { text: a.name }), h('small', { text: a.desc })));
  }
  const sw = (id, list, key) => {
    const box = $(id); box.textContent = '';
    for (const c of list) box.append(h('button', { type: 'button', class: 'swatch' + ((look[key] || '').toLowerCase() === c ? ' sel' : ''), style: `background:${c}`, onclick: () => { look[key] = c; buildCreator(); hub.setPreviewLook(look); } }));
  };
  sw('swHair', HAIR_COLORS, 'hair'); sw('swEyes', EYE_COLORS, 'eyes'); sw('swAccent', ACCENT_COLORS, 'accent');
}
buildCreator(); hub.setPreview(look);

$('join').onclick = () => {
  const name = $('name').value.trim() || 'Élève';
  store.set('cn_name', name); store.set('cn_look', JSON.stringify(look)); beep(300, 0.08, 0.04);
  if (editing) { Net.updateLook(name, look); closeEditor(); return; }
  $('join').disabled = true; $('loginMsg').textContent = 'Connexion…';
  Net.join(name, look);
};
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') $('join').click(); });
function openEditor() { editing = true; $('login').classList.remove('hidden'); $('join').textContent = 'APPLIQUER'; $('cancelEdit').classList.remove('hidden'); hub.setPreview(look); }
function closeEditor() { editing = false; $('login').classList.add('hidden'); hub.setPreview(null); hub.setUsers(users, Net.id); }
$('cancelEdit').onclick = closeEditor;
$('btnChar').onclick = openEditor;
Net.on('_failed', () => { $('join').disabled = false; $('loginMsg').textContent = 'Impossible de joindre le serveur.'; });
Net.on('refused', m => { $('join').disabled = false; $('loginMsg').textContent = m.text; });
Net.on('_reconnecting', () => { $('ping').textContent = 'reconnexion…'; });

// ------------------------------------------------------------------ règles / son
$('btnRules').onclick = $('tRules').onclick = () => $('rules').classList.remove('hidden');
$('closeRules').onclick = () => $('rules').classList.add('hidden');
$('btnSound').textContent = muted ? '🔇' : '🔊';
$('btnSound').onclick = () => { muted = !muted; store.set('cn_mute', muted ? '1' : '0'); $('btnSound').textContent = muted ? '🔇' : '🔊'; };
{ // qualité
  const sel = h('select', { id: 'qsel', title: 'Qualité graphique' }); for (const [k, q] of Object.entries(QUALITIES)) sel.append(h('option', { value: k, text: q.label }));
  sel.value = qKey; sel.onchange = () => { store.set('cn_q', sel.value); location.reload(); }; document.querySelector('.hubtop .hbtns').prepend(sel);
}

// ------------------------------------------------------------------ état du salon
let users = [], hubState = null, curMode = '';
const table = initTable({ Net, beep });

Net.on('welcome', () => {
  $('login').classList.add('hidden'); hub.setPreview(null); $('hubUI').classList.remove('hidden'); beep(440, 0.15, 0.06);
});
Net.on('hub', m => {
  hubState = m; users = m.users;
  hub.setUsers(users, Net.id);
  if (!editing && Net.joined) hub.setPreview(null);
  const spectating = m.inGame && !m.playing.includes(Net.id);      // arrivé en cours de partie : on attend
  const eff = spectating ? 'hub' : m.mode;
  if (eff !== curMode) switchMode(eff);
  renderHub();
});
Net.on('hchat', m => {
  const d = h('div', { class: 'm' }, h('span', { class: 'who', style: `color:${colorOf(m.from)}`, text: m.name }), ': ' + m.text);
  const box = $('hubLog'); box.append(d); while (box.children.length > 80) box.firstChild.remove(); box.scrollTop = box.scrollHeight;
  if (m.from !== Net.id) beep(560, 0.06, 0.04);
});
$('hubForm').addEventListener('submit', e => { e.preventDefault(); const t = $('hubMsg').value.trim(); if (t) Net.send({ t: 'hchat', text: t }); $('hubMsg').value = ''; });
setInterval(() => { $('ping').textContent = Net.ping ? Net.ping + ' ms' : ''; }, 2000);

function switchMode(mode) {
  const prev = curMode; curMode = mode;
  $('tableUI').classList.add('hidden'); $('missionUI').classList.add('hidden');
  table.hide(); hub.setMode(mode);
  if (mode === 'hub') { $('hubUI').classList.toggle('hidden', !Net.joined); setActive(hub); missionC.reset(); }
  else if (mode === 'table') { $('hubUI').classList.add('hidden'); setActive(hub); table.show(); }
  else if (mode === 'mission') {
    $('hubUI').classList.add('hidden'); $('missionUI').classList.remove('hidden'); missionPhase = ''; setActive(hub);
    if (mState) { missionC.onState(mState); missionPhase = mState.phase; onMissionPhase(mState, ''); if (mState.phase === 'lobby') renderMLobby(); }
  }
}

function renderHub() {
  if (!hubState) return;
  const m = hubState, isHost = m.host === Net.id;
  const us = $('hubUsers'); us.textContent = '';
  for (const u of m.users) us.append(h('div', { class: 'urow' }, h('span', { class: 'dot', style: `background:${colorOf(u.id)}` }), h('span', { class: 'nm', text: (m.host === u.id ? '👑 ' : '') + u.name + (u.id === Net.id ? ' (toi)' : '') }), h('small', { text: ARCHETYPES[(u.look || {}).arch || 'stratege'].name })));
  $('hubStatus').textContent = m.inGame ? '⏳ Partie en cours — tu rejoindras au prochain tour' : m.users.length < 3 ? 'Il faut au moins 3 joueurs (ou des pions 🤖 à la table)' : 'Choisis ce que vous allez jouer';
  const modes = $('hubModes'); modes.textContent = '';
  const card = (ic, title, text, mode) => h('button', { class: 'modecard', disabled: !isHost || m.inGame, onclick: () => Net.send({ t: 'mode', mode }) }, h('div', { class: 'ic', text: ic }), h('b', { text: title }), h('small', { text }));
  modes.append(
    card('🃏', 'LA TABLE', 'Jeu de cartes de manipulation : pactes, trahisons, faux coupables.', 'table'),
    card('🎓', 'MISSION 3D', 'Lycée ou entrepôt : manipule des PNJ, fais disparaître, enquête, accuse.', 'mission'));
  if (!isHost) modes.append(h('div', { class: 'waithost', text: 'L\'hôte (👑) choisit le mode de jeu.' }));
  const bd = $('board'); bd.textContent = '';
  if (!m.board.length) bd.append(h('span', { class: 'dim', text: 'Aucune partie pour l\'instant.' }));
  for (const b of m.board) bd.append(h('div', { class: 'brow' }, h('span', { text: '👑 ' + b.name }), h('small', { text: `${b.mode} · ${b.score} pts` })));
}

// ------------------------------------------------------------------ missions (lobby, briefing, résultats)
let mState = null, missionPhase = '', mFinal = null, mRecv = 0;
Net.on('m_state', m => {
  const prevPhase = mState && mState.phase;
  mState = m; mRecv = performance.now();
  if (curMode !== 'mission') return;
  missionC.onState(m);
  if (m.phase !== missionPhase) { missionPhase = m.phase; onMissionPhase(m, prevPhase); }
  if (m.phase === 'lobby') renderMLobby();
});
Net.on('m_brief', m => {
  if (curMode !== 'mission') return;
  // reconnexion en pleine partie : pas de briefing
  if (m.secs === 0) { missionC.enter(mState ? mState.map : m.map); setActive(missionC); $('mHud').classList.remove('hidden'); $('mBrief').classList.add('hidden'); $('mLobby').classList.add('hidden'); return; }
  missionC.enter(m.map);
  setActive(missionC);
  buildBrief(m);
});
Net.on('m_final', m => { mFinal = m; if (curMode === 'mission') buildResults(); });

function onMissionPhase(m, prev) {
  $('mLobby').classList.toggle('hidden', m.phase !== 'lobby');
  $('mHud').classList.toggle('hidden', m.phase !== 'play');
  $('mBrief').classList.toggle('hidden', m.phase !== 'brief');
  $('mResults').classList.toggle('hidden', m.phase !== 'results');
  if (m.phase === 'lobby') { setActive(hub); missionC.reset(); mFinal = null; }
  if (m.phase === 'play') { beep(220, 0.4, 0.08, 'sawtooth'); missionC.closeOverlays(); if (isTouch) $('mTouch').classList.remove('hidden'); }
  if (m.phase === 'results') { if (mFinal) buildResults(); }
}

function renderMLobby() {
  const m = mState, P = $('mLobby'), isHost = m.host === Net.id; P.textContent = '';
  P.append(h('h2', { text: 'MISSION 3D' }), h('p', { class: 'dim', text: 'Vous êtes tous lâchés dans la même carte, avec des PNJ à manipuler. Le plus sombre gagne.' }));
  const maps = h('div', { class: 'mapcards' });
  for (const mp of m.maps) maps.append(h('button', { class: 'mapcard' + (m.map === mp.id ? ' sel' : ''), disabled: !isHost, onclick: () => Net.send({ t: 'm_cfg', map: mp.id, duration: m.duration }) }, h('b', { text: (mp.id === 'lycee' ? '🎓 ' : '📦 ') + mp.name }), h('small', { text: mp.blurb })));
  P.append(maps);
  const sel = h('select', { class: 'sel-inline', disabled: !isHost, onchange: () => Net.send({ t: 'm_cfg', map: m.map, duration: Number(sel.value) }) });
  for (const d of [360, 600, 900]) sel.append(h('option', { value: d, text: `Durée : ${d / 60} min` })); sel.value = m.duration;
  P.append(h('div', { class: 'row' }, sel));
  P.append(h('div', { class: 'label', text: `Joueurs (${m.players.length})` }), h('div', { class: 'plist' }, m.players.map(p => h('span', { class: 'chip', style: `color:${colorOf(p.id)}`, text: p.name }))));
  P.append(h('div', { class: 'row' },
    isHost ? h('button', { class: 'primary', disabled: m.players.length < 2, onclick: () => Net.send({ t: 'm_start' }), text: m.players.length < 2 ? 'IL FAUT AU MOINS 2 JOUEURS' : 'LANCER LA MISSION' }) : h('span', { class: 'dim', text: 'En attente de l\'hôte (👑)…' }),
    isHost ? h('button', { class: 'ghost', onclick: () => Net.send({ t: 'tohub' }), text: '← Salon' }) : null));
}

function buildBrief(m) {
  const B = $('mBrief'); B.textContent = '';
  const mapName = (mState && mState.mapName) || '';
  const card = h('div', { class: 'card wide' }, h('div', { class: 'eyebrow', text: 'BRIEFING' }), h('h2', { text: mapName }), h('p', { class: 'dim', text: 'Tes objectifs secrets — personne d\'autre ne les connaît :' }));
  const list = h('div', { id: 'briefList' }); card.append(list);
  card.append(h('p', { class: 'tiny', html: 'Marche avec <b>ZQSD/WASD</b>, <b>E</b> pour interagir, glisse la souris pour tourner la caméra. Charme, sonde, fais chanter, isole… puis fais disparaître sans te faire prendre.' }));
  const cd = h('div', { class: 'big', id: 'briefCd', text: '' }); card.append(cd);
  if (mState && mState.host === Net.id) card.append(h('button', { class: 'ghost', onclick: () => Net.send({ t: 'm_skipbrief' }), text: 'Passer le briefing' }));
  B.append(card);
  const end = performance.now() + m.secs * 1000;
  const iv = setInterval(() => {
    const me = missionC.me();
    if (me) { list.textContent = ''; for (const mm of me.missions) list.append(h('div', { class: 'mis', text: '◻ ' + mm.text })); }
    const s = Math.ceil((end - performance.now()) / 1000); const el = $('briefCd'); if (el) el.textContent = s > 0 ? `Début dans ${s}…` : 'Go !';
    if (!mState || mState.phase !== 'brief') clearInterval(iv);
  }, 250);
}

function buildResults() {
  const R = $('mResults'); R.textContent = ''; if (!mFinal) return;
  const f = mFinal, max = Math.max(1, ...f.players.map(p => p.score)), isHost = mState && mState.host === Net.id;
  const card = h('div', { class: 'card wide' });
  card.append(h('div', { class: 'crown', text: '👑' }), h('h2', { style: 'text-align:center' }, 'Le plus sombre : ', h('b', { class: 'red', text: f.players[0].name })), h('p', { class: 'dim', style: 'text-align:center', text: f.map }));
  const fills = [];
  f.players.forEach((p, i) => {
    const fill = h('i'); fills.push([fill, Math.max(0, p.score) / max * 100]);
    card.append(h('div', { class: 'rank' + (i === 0 ? ' first' : '') }, h('span', { text: String(i + 1) }), h('span', { class: 'nm', style: `color:${colorOf(p.id)}`, text: p.name }),
      h('div', { class: 'bar' }, fill, h('u', { text: `noirceur ${p.noir}` + (p.unsolvedBonus ? ` +${p.unsolvedBonus} impunité` : '') + (p.lucid ? ` +${p.lucid} lucidité` : '') + (p.expoPen ? ` −${p.expoPen} démasqué` : '') + (p.falsePen ? ` −${p.falsePen} fausses accusations` : '') })), h('b', { text: p.score + ' pts' })));
  });
  setTimeout(() => fills.forEach(([e, w]) => { e.style.width = w + '%'; }), 80);
  if (f.titles.length) card.append(h('div', { class: 'label', text: 'Titres' }), h('div', { class: 'titles' }, f.titles.map(t => h('div', { class: 'title' }, h('b', { text: `${t.icon} ${t.title}` }), h('span', { style: `color:${colorOf(t.id)}`, text: t.name }), h('br'), h('small', { text: t.text })))));
  card.append(h('div', { class: 'label', text: 'La vérité sur les disparitions' }));
  if (!f.scenes.length) card.append(h('p', { class: 'dim', text: 'Personne n\'a disparu. Une classe sage… trop sage ?' }));
  for (const s of f.scenes) card.append(h('div', { class: 'box' }, h('p', { html: `<b>${s.victim}</b> (${s.role}) — ${s.area} : fait par <b class="red">${s.culprit}</b> · ${s.solved ? '✔ démasqué' : '✖ impuni'}` }),
    ...(s.planted || []).map(pl => h('p', { class: 'dim', text: `Fausse preuve contre ${pl.against}, déposée par ${pl.by}.` }))));
  card.append(h('div', { class: 'label', text: 'Dossiers' }));
  for (const p of f.players) card.append(h('details', null, h('summary', { text: `${p.name} — disparitions ${p.stats.disappear} · rumeurs ${p.stats.rumor} · chantages ${p.stats.blackmail} · fausses preuves ${p.stats.plant}` }),
    h('ul', null, p.missions.map(m => h('li', { class: m.done ? 'pos' : '', text: (m.done ? '✔ ' : '✖ ') + m.text })), (p.deeds.length ? p.deeds : ['Mains propres… ou presque.']).map(d => h('li', { text: d })))));
  if (f.log && f.log.length) card.append(h('details', null, h('summary', { text: 'Chronologie' }), h('ul', null, f.log.filter(l => l.text).map(l => h('li', { text: `${Math.floor(l.t / 60)}:${String(l.t % 60).padStart(2, '0')} — ${l.text}` })))));
  card.append(h('div', { class: 'row' }, isHost ? [h('button', { class: 'primary', onclick: () => Net.send({ t: 'm_lobby' }), text: 'REJOUER' }), h('button', { class: 'ghost', onclick: () => Net.send({ t: 'tohub' }), text: '← Salon' })] : h('span', { class: 'dim', text: 'L\'hôte décide de la suite…' })));
  R.append(card); R.classList.remove('hidden');
}
$('mbExit').onclick = () => { if (mState && mState.host === Net.id && confirm('Arrêter la mission pour tout le monde ?')) Net.send({ t: 'mode', mode: 'hub', force: true }); };

// minuteur de la mission
setInterval(() => {
  if (!mState || mState.phase !== 'play') return;
  const rem = Math.max(0, mState.endsIn - (performance.now() - mRecv)), s = Math.ceil(rem / 1000);
  const area = $('mTop').dataset.area || '';
  $('mTop').textContent = `⏱ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}  ·  ${mState.mapName}${area ? '  ·  📍 ' + area : ''}`;
}, 250);

window.__cn = { get mode() { return curMode; }, get active() { return active.name; }, net: Net, mission: missionC };
