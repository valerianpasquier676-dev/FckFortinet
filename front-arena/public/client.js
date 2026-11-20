'use strict';
// Front Arena - client : réseau, état du jeu, saisie, interface
const $ = id => document.getElementById(id);
const G = {
  ws: null, token: null, me: { id: 0, name: '', color: 0, host: false }, phase: 'menu', lobby: null,
  w: 0, h: 0, map: null, owner: null, players: new Map(), structs: new Map(), units: new Map(), missiles: new Map(),
  sams: [], zones: [], rails: [], tick: 0, tickT: 0, my: null, pid: 0, cam: { x: 0, y: 0, z: 4 },
  mode: null, hover: null, hoverStruct: null, pct: 40, over: null, spawnLeft: 0, limit: 0, landCount: 0,
  ping: 0, joined: false, drawer: null, selUnit: 0, threat: 0,
  curTick() { return this.tick + Math.min(3, (performance.now() - this.tickT) / 100); },
};
const cv = $('c');
R.init(cv);
const COLORS = FA.COLORS;
let selColor = 0;
try { selColor = +localStorage.getItem('fa-color') || 0; } catch (e) { /* rien */ }

// ------------------------------------------------------------------ utilitaires UI
function toast(txt, kind) {
  const d = document.createElement('div'); d.className = kind || ''; d.textContent = txt;
  $('toasts').appendChild(d);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  setTimeout(() => d.remove(), 3800);
}
function addLog(txt, kind) {
  const d = document.createElement('div'); d.className = kind || 'info'; d.textContent = txt;
  const l = $('log'); l.appendChild(d);
  while (l.children.length > 7) l.firstChild.remove();
  setTimeout(() => d.remove(), 14000);
}
const fmt = n => R.fmtN(n);
const pname = id => { const p = G.players.get(id); return p ? p.name : (id ? '#' + id : 'Terrain neutre'); };
function send(o) { if (G.ws && G.ws.readyState === 1) G.ws.send(JSON.stringify(o)); }
function myP() { return G.players.get(G.pid); }
function isAlive() { const p = myP(); return !!(p && p.alive); }
function distToCam(x, y) { return Math.hypot(x - G.cam.x, y - G.cam.y) * G.cam.z; }
function volAt(x, y) { return Math.max(0.12, 1 - distToCam(x, y) / (Math.max(R.W, R.H) * 1.1)); }

// ------------------------------------------------------------------ réseau
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}`);
  G.ws = ws;
  ws.onopen = () => {
    $('msg').textContent = '';
    ws.send(JSON.stringify({ t: 'join', name: $('name').value || G.me.name, color: selColor, token: G.token }));
    clearTimeout(G.pingT); pingLoop();
  };
  ws.onmessage = ev => { try { onMsg(JSON.parse(ev.data)); } catch (e) { console.error(e); } };
  ws.onclose = () => {
    if (G.ws !== ws) return;
    if (G.joined) { $('msg').textContent = 'Connexion perdue — reconnexion…'; toast('Connexion perdue, reconnexion…', 'err'); }
    setTimeout(connect, 1500);
  };
  ws.onerror = () => { try { ws.close(); } catch (e) { /* rien */ } };
}
function pingLoop() {
  send({ t: 'ping', c: performance.now() });
  G.pingT = setTimeout(pingLoop, 2000);
}

function onMsg(m) {
  switch (m.t) {
    case 'hello':
      G.token = m.token; G.me.id = m.id; G.me.host = m.host; G.joined = true;
      try { localStorage.setItem('fa-token', m.token); localStorage.setItem('fa-name', $('name').value || G.me.name); } catch (e) { /* rien */ }
      $('joinBox').classList.add('hidden'); $('lobbyBox').classList.remove('hidden');
      break;
    case 'lobby': onLobby(m); break;
    case 'start': onStart(m); break;
    case 'snap': onSnap(m); break;
    case 'terrain': {
      const bin = atob(m.data); const ter = G.map.ter;
      for (let i = 0; i < bin.length; i++) ter[i] = bin.charCodeAt(i);
      R.buildTerrain(); break;
    }
    case 'u': onUpdate(m); break;
    case 'me': G.my = m; updatePanel(); break;
    case 'pm': for (const e of m.ev) onEvent(e, true); break;
    case 'err': toast(m.txt, 'err'); SND.err(); break;
    case 'pong': G.ping = Math.round(performance.now() - m.c); $('tPing').textContent = G.ping + ' ms'; break;
    case 'phase':
      G.phase = m.phase;
      if (m.phase === 'play') { SND.start(); $('banner').classList.add('hidden'); G.mode = null; }
      break;
  }
}

// ------------------------------------------------------------------ salon
function buildSwatches(used) {
  const sw = $('swatches'); sw.innerHTML = '';
  COLORS.forEach((c, i) => {
    const e = document.createElement('i'); e.style.background = c;
    if (i === selColor) e.classList.add('sel');
    e.onclick = () => { selColor = i; try { localStorage.setItem('fa-color', i); } catch (er) { /* rien */ } buildSwatches(); if (G.joined) send({ t: 'profile', name: $('name').value, color: i }); };
    sw.appendChild(e);
  });
}
function onLobby(m) {
  G.lobby = m;
  const me = m.clients.find(c => c.id === G.me.id);
  if (me) G.me.host = me.host;
  const pl = $('plist'); pl.innerHTML = '';
  for (const c of m.clients) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="dot" style="background:${COLORS[c.color % 16]}"></span><span></span>${c.host ? '<span class="host">👑 hôte</span>' : ''}`;
    li.children[1].textContent = c.name + (c.id === G.me.id ? ' (toi)' : '');
    pl.appendChild(li);
  }
  const fill = (sel, obj, val) => { if (!sel.options.length) for (const k in obj) { const o = document.createElement('option'); o.value = k; o.textContent = obj[k]; sel.appendChild(o); } sel.value = val; };
  fill($('cSize'), m.sizes, m.settings.size); fill($('cStyle'), m.styles, m.settings.style); fill($('cTribes'), m.tribes, m.settings.tribes);
  const s = m.settings;
  if (document.activeElement !== $('cBots')) $('cBots').value = s.bots;
  $('vBots').textContent = s.bots; $('cDiff').value = s.diff; $('cLimit').value = s.limitMin;
  if (document.activeElement !== $('cSeed')) $('cSeed').value = s.seed || '';
  $('cfg').classList.toggle('ro', !G.me.host);
  $('hostNote').textContent = G.me.host ? '(tu es l\'hôte)' : '(réglé par l\'hôte)';
  $('bStart').disabled = !G.me.host; $('bStart').textContent = G.me.host ? 'LANCER LA PARTIE' : 'EN ATTENTE DE L\'HÔTE…';
  if (m.phase === 'lobby') {
    if (G.phase !== 'lobby') { G.phase = 'lobby'; G.over = null; $('over').classList.add('hidden'); $('hud').classList.add('hidden'); }
    $('menu').classList.remove('hidden');
  }
}
function sendSettings() {
  send({ t: 'settings', s: { size: $('cSize').value, style: $('cStyle').value, bots: +$('cBots').value, diff: +$('cDiff').value, limitMin: +$('cLimit').value, seed: +$('cSeed').value || 0, tribes: $('cTribes').value } });
}
['cSize', 'cStyle', 'cDiff', 'cLimit', 'cTribes'].forEach(id => $(id).onchange = sendSettings);
$('cBots').oninput = () => { $('vBots').textContent = $('cBots').value; };
$('cBots').onchange = sendSettings; $('cSeed').onchange = sendSettings;
$('bStart').onclick = () => { SND.init(); send({ t: 'start' }); };
$('play').onclick = () => {
  SND.init();
  if (!$('name').value.trim()) { $('msg').textContent = 'Choisis un pseudo !'; return; }
  $('msg').textContent = 'Connexion…';
  if (G.ws && G.ws.readyState === 1) send({ t: 'join', name: $('name').value, color: selColor, token: G.token }); else connect();
};
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') $('play').click(); e.stopPropagation(); });
$('name').addEventListener('change', () => { if (G.joined) send({ t: 'profile', name: $('name').value, color: selColor }); });

// ------------------------------------------------------------------ démarrage / snapshot
function onStart(m) {
  G.pid = m.pid; G.phase = m.phase; G.w = m.w; G.h = m.h; G.limit = m.limit; G.spawnLeft = m.spawnLeft;
  G.map = FA.genMap(m.seed, m.w, m.h, m.style);
  if (G.map.checksum !== m.checksum) { console.warn('Carte différente : demande au serveur'); send({ t: 'terrain' }); }
  G.landCount = G.map.landCount;
  G.owner = new Uint16Array(m.w * m.h);
  G.players.clear(); G.structs.clear(); G.units.clear(); G.missiles.clear(); G.sams = []; G.zones = []; G.rails = [];
  G.mode = null; G.my = null; G.over = null; G.selUnit = 0;
  $('over').classList.add('hidden'); $('log').innerHTML = ''; $('attacks').innerHTML = '';
  R.buildTerrain(); R.fit();
  $('menu').classList.add('hidden'); $('hud').classList.remove('hidden');
  G.started = false;
  updatePanel();
}
function onSnap(m) {
  const o = G.owner; let i = 0;
  for (let k = 0; k < m.rle.length; k += 2) { const v = m.rle[k], n = m.rle[k + 1]; if (v) o.fill(v, i, i + n); else o.fill(0, i, i + n); i += n; }
  G.players.clear(); applyPlayers(m.players);
  G.structs.clear(); for (const s of m.structs) addStructObj(s);
  G.missiles.clear(); for (const x of m.missiles) G.missiles.set(x.id, x);
  G.zones = m.zones; G.rails = m.rails; G.tick = m.tick; G.tickT = performance.now(); G.phase = m.phase;
  G.units.clear(); applyUnits(m.units);
  R.paintAllOwners();
  const p = myP();
  if (p && p.tiles) centerOnMe();
  if (m.over) showOver(m.over);
  G.started = true;
  refreshDrawer(); updateBoard();
  if (G.phase === 'spawn' && G.pid && !(p && p.spawned)) setSpawnMode();
}
function addStructObj(s) { s.dur = FA.STRUCTS[s.type] ? FA.STRUCTS[s.type].build : 60; G.structs.set(s.id, s); }
function applyPlayers(list) {
  for (const p of list) {
    const old = G.players.get(p.id);
    G.players.set(p.id, p);
    if (old && old.color !== p.color) R.repaintPlayer(p.id);
  }
}
function applyUnits(list) {
  const now = performance.now(), seen = new Set();
  for (const [id, k, o, x10, y10, extra] of list) {
    seen.add(id);
    const x = x10 / 10, y = y10 / 10;
    let u = G.units.get(id);
    if (!u) { u = { id, k, o, px: x, py: y, cx: x, cy: y, x, y, t: now, extra, ang: 0 }; G.units.set(id, u); }
    else { u.px = u.x; u.py = u.y; u.cx = x; u.cy = y; u.t = now; u.extra = extra; }
  }
  for (const id of [...G.units.keys()]) if (!seen.has(id)) G.units.delete(id);
}
function centerOnMe() {
  const p = myP(); if (!p) return;
  G.cam.x = p.lx || p.spawnX || G.w / 2; G.cam.y = p.ly || G.h / 2; G.cam.z = Math.max(G.cam.z, 5.5);
}

// ------------------------------------------------------------------ mises à jour du serveur
function onUpdate(m) {
  G.tick = m.k; G.tickT = performance.now();
  if (m.tc) {
    const tc = m.tc, o = G.owner;
    let i = 0;
    while (i < tc.length) {
      const ow = tc[i], n = tc[i + 1];
      for (let k = 0; k < n; k++) { const idx = tc[i + 2 + k]; o[idx] = ow; R.tileChanged(idx); }
      i += 2 + n;
    }
  }
  if (m.ps) { applyPlayers(m.ps); updateBoard(); }
  if (m.un) applyUnits(m.un);
  if (m.ev) for (const e of m.ev) onEvent(e, false);
  if (m.sl != null) G.spawnLeft = m.sl;
}

function myTilesNear(x, y, r) {
  let n = 0; const w = G.w;
  for (let yy = Math.max(0, Math.floor(y - r)); yy <= Math.min(G.h - 1, Math.ceil(y + r)); yy++)
    for (let xx = Math.max(0, Math.floor(x - r)); xx <= Math.min(w - 1, Math.ceil(x + r)); xx++)
      if (G.owner[yy * w + xx] === G.pid && Math.hypot(xx - x, yy - y) <= r) n++;
  return n;
}

function onEvent(e, priv) {
  switch (e.e) {
    case 'msg': addLog(e.txt, e.kind); if (e.kind === 'alert') { toast(e.txt, 'alert'); SND.alert(); } else if (e.kind === 'ally') { toast(e.txt, 'good'); SND.horn(); } break;
    case 'log': addLog(e.txt, e.kind); break;
    case 'sa': {
      addStructObj({ id: e.id, type: e.type, o: e.o, x: e.x, y: e.y, ready: e.ready, dis: 0, cd: 0 });
      if (e.o === G.pid) SND.build();
      break;
    }
    case 'sd': {
      G.structs.delete(e.id);
      if (e.how === 'x') { R.smokePuff(e.x + 0.5, e.y + 0.5); R.flash(e.x + 0.5, e.y + 0.5, 2.2, [255, 200, 120]); }
      break;
    }
    case 'so': { const s = G.structs.get(e.id); if (s) { s.o = e.o; s.dis = e.dis; } break; }
    case 'sx': { const s = G.structs.get(e.id); if (s) s.dis = e.dis; break; }
    case 'sc': { const s = G.structs.get(e.id); if (s) s.cd = e.cd; break; }
    case 'ml': {
      G.missiles.set(e.id, e);
      const W_ = FA.WEAPONS[e.k === 'warhead' ? 'mirv' : e.k === 'shell' ? 'artillery' : e.k];
      if (e.k !== 'warhead') SND.launch(volAt(e.x0, e.y0) * (e.k === 'shell' ? 0.4 : 1));
      if (e.o !== G.pid && G.pid && e.k !== 'shell' && isAlive()) {
        const r = (e.k === 'warhead' ? 5 : W_.r) + 8;
        if (myTilesNear(e.x1, e.y1, r) > 0) { e.threat = true; if (e.k !== 'warhead') { SND.siren(); } }
      }
      if (e.k !== 'warhead') R.flash(e.x0 + 0.5, e.y0 + 0.5, 3, [255, 220, 160]);
      break;
    }
    case 'sep': { G.missiles.delete(e.id); R.flash(e.x, e.y, 5, [255, 140, 220]); SND.sam(volAt(e.x, e.y)); break; }
    case 'sam': { G.sams.push({ sx: e.sx + 0.5, sy: e.sy + 0.5, ix: e.ix, iy: e.iy, t: e.t, at: e.at, ok: e.ok, m: e.m }); SND.sam(volAt(e.sx, e.sy)); break; }
    case 'int': { G.missiles.delete(e.id); R.flash(e.x, e.y, 4, [200, 240, 255]); R.explosion({ k: 'shell', x: e.x, y: e.y, r: 2.2 }); SND.small(volAt(e.x, e.y)); toast('Missile intercepté !', 'good'); break; }
    case 'blk': { R.dome(e.x, e.y, 16); G.missiles.delete(e.id); SND.sam(volAt(e.x, e.y)); break; }
    case 'x': {
      const r = R.explosion(e);
      SND.boom(e.r, Math.max(0.12, r.near));
      break;
    }
    case 'zone': G.zones.push(e); break;
    case 'rails': G.rails = e.list; break;
    case 'ally': { const a = G.players.get(e.a), b = G.players.get(e.b); if (a && !a.al.includes(e.b)) a.al.push(e.b); if (b && !b.al.includes(e.a)) b.al.push(e.a); break; }
    case 'unally': { for (const p of G.players.values()) { if (e.b === 0) p.al = p.al.filter(x => x !== e.a); else if (p.id === e.a) p.al = p.al.filter(x => x !== e.b); else if (p.id === e.b) p.al = p.al.filter(x => x !== e.a); } break; }
    case 'elim': {
      const p = G.players.get(e.id); if (p) p.alive = false;
      if (e.id === G.pid) { toast('Tu es éliminé… tu peux continuer à regarder.', 'alert'); SND.lose(); G.mode = null; closeDrawer(); }
      break;
    }
    case 'land': R.flash(e.x + 0.5, e.y + 0.5, 3, [255, 255, 255]); SND.small(volAt(e.x, e.y) * 0.6); break;
    case 'sink': R.sink(e.x, e.y); SND.small(volAt(e.x, e.y)); break;
    case 'shot': R.shot(e.x, e.y, e.tx, e.ty); SND.attack(); break;
    case 'over': showOver(e.over); break;
    case 'phase': if (e.p === 'play') { G.phase = 'play'; } break;
  }
}

// ------------------------------------------------------------------ fin de partie
function showOver(o) {
  G.over = o;
  const win = o.winners.includes(G.pid);
  const names = o.winners.map(id => pname(id)).join(', ');
  $('winTxt').textContent = win ? '🏆 VICTOIRE !' : (isAlive() || !G.pid ? 'Partie terminée' : 'Défaite');
  $('winSub').textContent = `${names} — ${o.reason}`;
  const t = $('rank'); t.innerHTML = '<tr><th>#</th><th>Joueur</th><th>Territoire</th><th>Record</th></tr>';
  o.ranking.slice(0, 12).forEach((r, i) => {
    const tr = document.createElement('tr'); const p = G.players.get(r.id);
    tr.innerHTML = `<td>${i + 1}</td><td><span style="color:${p ? p.color : '#fff'}">■</span> </td><td>${r.alive ? r.tiles : 'éliminé'}</td><td>${r.peak}</td>`;
    tr.children[1].append(r.name + (r.id === G.pid ? ' (toi)' : ''));
    t.appendChild(tr);
  });
  $('bNew').classList.toggle('hidden', !G.me.host);
  $('over').classList.remove('hidden');
  if (win) SND.win(); else SND.lose();
}
$('bSpec').onclick = () => $('over').classList.add('hidden');
$('bNew').onclick = () => { send({ t: 'newgame' }); $('over').classList.add('hidden'); };

// ------------------------------------------------------------------ panneau, classement, attaques
let lastRatioSend = 0, ratioDrag = false;
function updatePanel() {
  const my = G.my, p = myP();
  const panel = $('panel');
  const playing = !!(G.pid && p && p.alive);
  panel.style.display = G.pid ? '' : 'none';
  $('bBuild').disabled = $('bWeap').disabled = !playing || G.phase !== 'play';
  if (!my) return;
  const pop = my.troops + my.workers;
  $('sPop').textContent = fmt(pop); $('sMax').textContent = '/ ' + fmt(my.maxPop);
  $('sGold').textContent = fmt(my.gold); $('sInc').textContent = '+' + (my.inc || 0).toFixed(1) + '/s';
  $('sTroops').textContent = fmt(my.troops); $('sWork').textContent = fmt(my.workers);
  $('cT').style.width = (pop ? my.troops / pop * 100 : 0) + '%';
  if (!ratioDrag) { $('rRatio').value = Math.round(my.ratio * 100); $('vRatio').textContent = Math.round(my.ratio * 100) + ' %'; }
  // attaques
  const box = $('attacks'); box.innerHTML = '';
  for (const a of my.atk) {
    const d = document.createElement('div'); d.className = 'at';
    d.innerHTML = `<span>⚔</span><b></b><span></span><button title="Annuler (récupère les soldats)">✖</button>`;
    d.children[1].textContent = (a.sea ? '🚢 ' : '') + (a.t ? pname(a.t) : 'Terrain libre'); d.children[2].textContent = fmt(a.tr);
    d.children[3].onclick = () => send({ t: 'cancel', id: a.id });
    box.appendChild(d);
  }
  for (const a of my.inc2) {
    const d = document.createElement('div'); d.className = 'at inc';
    d.innerHTML = `<span>🛡</span><b></b><span></span>`; d.children[1].textContent = pname(a.a) + ' vous attaque'; d.children[2].textContent = fmt(a.tr);
    box.appendChild(d);
  }
  for (const id of my.req) {
    const d = document.createElement('div'); d.className = 'at'; d.style.borderLeftColor = '#38d6c4';
    d.innerHTML = `<span>🤝</span><b></b><button>✔</button><button>✖</button>`; d.children[1].textContent = pname(id) + ' propose une alliance';
    d.children[2].onclick = () => send({ t: 'ally', to: id, act: 'accept' }); d.children[3].onclick = () => send({ t: 'ally', to: id, act: 'reject' });
    box.appendChild(d);
  }
  if (G.drawer) refreshDrawer();
}
$('rRatio').oninput = () => {
  ratioDrag = true; $('vRatio').textContent = $('rRatio').value + ' %';
  const n = performance.now(); if (n - lastRatioSend > 90) { lastRatioSend = n; send({ t: 'ratio', v: $('rRatio').value / 100 }); }
};
$('rRatio').onchange = () => { send({ t: 'ratio', v: $('rRatio').value / 100 }); setTimeout(() => ratioDrag = false, 300); };
$('rPct').oninput = () => { G.pct = +$('rPct').value; $('vPct').textContent = G.pct + ' %'; };
function setPct(v) { G.pct = Math.max(1, Math.min(100, v)); $('rPct').value = G.pct; $('vPct').textContent = G.pct + ' %'; }

function updateBoard() {
  const list = [...G.players.values()].filter(p => !p.tribe && (p.spawned || p.tiles)).sort((a, b) => (b.alive - a.alive) || (b.tiles - a.tiles));
  const rows = $('rows'); rows.innerHTML = '';
  const total = G.landCount || 1;
  const show = list.slice(0, 9);
  const me = myP(); if (me && !show.includes(me)) show.push(me);
  show.forEach(p => {
    const r = document.createElement('div'); r.className = 'row-l' + (p.id === G.pid ? ' me' : '') + (p.alive ? '' : ' dead');
    r.innerHTML = `<span class="rk">${list.indexOf(p) + 1}</span><span class="dot" style="background:${p.color}"></span><span class="nm"></span><span class="pc">${(p.tiles / total * 100).toFixed(1)}%</span><span class="tp">${fmt(p.troops)}</span>`;
    r.children[2].textContent = (p.al.includes(G.pid) ? '🤝 ' : '') + p.name;
    r.onclick = e => { e.stopPropagation(); openPlayerCard(p.id); };
    rows.appendChild(r);
  });
  const alive = list.filter(p => p.alive).length;
  $('tAlive').textContent = '👥 ' + alive;
  $('tShare').textContent = '🗺 ' + (me ? (me.tiles / total * 100).toFixed(1) : '0') + ' %';
}
$('bBoard').onclick = () => $('board').classList.toggle('hidden');

function openPlayerCard(id) {
  const p = G.players.get(id); if (!p) return;
  const my = G.my, c = $('pcard');
  const total = G.landCount || 1;
  c.innerHTML = `<h4><span class="dot" style="background:${p.color}"></span><span></span></h4><div class="info"></div><div class="acts"></div>`;
  c.querySelector('h4 span:last-child').textContent = p.name + (p.bot ? ' 🤖' : '');
  c.querySelector('.info').innerHTML = `Territoire : <b>${p.tiles}</b> (${(p.tiles / total * 100).toFixed(1)} %)<br>Habitants : <b>${fmt(p.pop)}</b> · Soldats : <b>${fmt(p.troops)}</b><br>Or : <b>${fmt(p.gold)}</b><br>Alliés : ${p.al.map(pname).join(', ') || '—'}${p.tr ? '<br><b style="color:#ff6a6a">Traître !</b>' : ''}`;
  const acts = c.querySelector('.acts');
  const btn = (txt, fn) => { const b = document.createElement('button'); b.textContent = txt; b.onclick = () => { fn(); c.classList.add('hidden'); }; acts.appendChild(b); };
  btn('🎯 Centrer la caméra', () => { G.cam.x = p.lx; G.cam.y = p.ly; G.cam.z = Math.max(G.cam.z, 4); });
  if (id !== G.pid && p.alive && G.pid && isAlive() && G.phase === 'play') {
    const allied = p.al.includes(G.pid);
    if (allied) {
      btn('💔 Rompre l\'alliance (traître !)', () => send({ t: 'ally', to: id, act: 'break' }));
      btn('🪙 Donner 25 % de mon or', () => send({ t: 'donate', to: id, kind: 'gold', pct: 25 }));
      btn('🛡 Envoyer 25 % de mes soldats', () => send({ t: 'donate', to: id, kind: 'troops', pct: 25 }));
    } else {
      if (my && my.req.includes(id)) btn('🤝 Accepter l\'alliance', () => send({ t: 'ally', to: id, act: 'accept' }));
      else btn('🤝 Proposer une alliance', () => send({ t: 'ally', to: id, act: 'request' }));
      btn('⚔ Attaquer', () => send({ t: 'attack', x: p.lx, y: p.ly, pct: G.pct }));
    }
    const emb = my && my.emb.includes(id);
    btn(emb ? '🚢 Lever l\'embargo' : '⛔ Embargo commercial', () => send({ t: 'embargo', to: id, on: !emb }));
  }
  c.classList.remove('hidden');
}

// ------------------------------------------------------------------ tiroir construire / armes
function closeDrawer() { G.drawer = null; $('drawer').classList.add('hidden'); }
function openDrawer(kind) {
  if (G.phase !== 'play' || !isAlive()) return;
  if (G.drawer === kind) { closeDrawer(); return; }
  G.drawer = kind; $('drawer').classList.remove('hidden'); refreshDrawer();
}
function refreshDrawer() {
  const d = $('drawer'); if (!G.drawer) return;
  const my = G.my || { costs: {}, cnt: {}, gold: 0 };
  d.innerHTML = '';
  const me = myP(); const color = me ? me.color : '#2a6bb3';
  const items = G.drawer === 'build' ? [...FA.STRUCT_ORDER, 'warship'] : FA.WEAPON_ORDER;
  items.forEach((type, idx) => {
    const spec = FA.STRUCTS[type] || FA.UNITS[type] || FA.WEAPONS[type];
    const cost = my.costs[type] != null ? my.costs[type] : (FA.STRUCTS[type] ? FA.structCost(type, 0) : FA.WEAPONS[type] ? FA.WEAPONS[type].base : 0);
    const el = document.createElement('div'); el.className = 'card-i' + (my.gold < cost ? ' poor' : '') + (G.mode && G.mode.type === type ? ' sel' : '');
    const ico = G.drawer === 'build' ? '<canvas></canvas>' : `<span class="em">${spec.icon}</span>`;
    const own = G.drawer === 'build' ? (my.cnt[type] || 0) : '';
    el.innerHTML = `<div class="t">${ico}<span></span></div><div class="p">🪙 ${fmt(cost)}</div><div class="n">${own === '' ? '' : '×' + own}</div><div class="k">${idx + 1}</div><div class="ds"></div>`;
    el.querySelector('.t span:last-child').textContent = spec.name;
    el.querySelector('.ds').textContent = spec.desc;
    if (G.drawer === 'build') R.iconInto(el.querySelector('canvas'), type, color);
    el.onclick = () => chooseItem(type);
    d.appendChild(el);
  });
}
function chooseItem(type) {
  SND.init();
  if (type === 'warship') { send({ t: 'warship' }); SND.click(); return; }
  const kind = FA.WEAPONS[type] ? 'weapon' : 'build';
  if (type === 'blitz') { send({ t: 'launch', type: 'blitz', x: 0, y: 0 }); SND.click(); return; }
  G.mode = { kind, type }; SND.click();
  const spec = FA.STRUCTS[type] || FA.WEAPONS[type];
  setHint(`${spec.name} — ${kind === 'build' ? 'clique sur ton territoire' : 'clique sur la cible'} (Échap : annuler${kind === 'build' ? ', Maj : en placer plusieurs' : ''})`);
  refreshDrawer();
}
function setHint(t) { const h = $('hint'); if (t) { h.textContent = t; h.classList.remove('hidden'); } else h.classList.add('hidden'); }
$('bBuild').onclick = () => { SND.init(); openDrawer('build'); };
$('bWeap').onclick = () => { SND.init(); openDrawer('weapon'); };
$('bHome').onclick = centerOnMe;
$('bMute').onclick = () => { SND.init(); $('bMute').textContent = SND.toggle() ? '🔇' : '🔊'; };
$('bMute').textContent = SND.muted ? '🔇' : '🔊';
$('bHelp').onclick = () => $('help').classList.toggle('hidden');
$('bHelpOk').onclick = () => $('help').classList.add('hidden');
function cancelMode() { G.mode = null; G.selUnit = 0; for (const u of G.units.values()) u.sel = false; setHint(''); $('ctx').classList.add('hidden'); $('pcard').classList.add('hidden'); if (G.drawer) refreshDrawer(); }
function setSpawnMode() { G.mode = { kind: 'spawn' }; }

// ------------------------------------------------------------------ actions sur la carte
function tileAt(sx, sy) {
  const [wx, wy] = R.screenToWorld(sx, sy);
  return { fx: wx, fy: wy, tx: Math.floor(wx), ty: Math.floor(wy) };
}
function inMap(t) { return t.tx >= 0 && t.ty >= 0 && t.tx < G.w && t.ty < G.h; }
function findOwnWarship(wx, wy) {
  let best = null, bd = 4;
  for (const u of G.units.values()) if (u.k === 1 && u.o === G.pid) { const d = Math.hypot(u.x - wx, u.y - wy); if (d < bd) { bd = d; best = u; } }
  return best;
}
function handleClick(t, shift) {
  if (!inMap(t) || !G.map) return;
  const i = t.ty * G.w + t.tx;
  const m = G.mode;
  if (m && m.kind === 'spawn') { if (G.phase === 'spawn' || G.phase === 'play') send({ t: 'spawn', x: t.tx, y: t.ty }); SND.click(); return; }
  if (G.phase !== 'play' || !isAlive()) return;
  if (m && m.kind === 'build') { send({ t: 'build', type: m.type, x: t.tx, y: t.ty }); if (!shift) { cancelMode(); } return; }
  if (m && m.kind === 'weapon') { send({ t: 'launch', type: m.type, x: t.fx, y: t.fy }); cancelMode(); closeDrawer(); return; }
  if (m && m.kind === 'move') { send({ t: 'move', id: m.id, x: t.tx, y: t.ty }); cancelMode(); return; }
  const ws = findOwnWarship(t.fx, t.fy);
  if (ws) { cancelMode(); ws.sel = true; G.selUnit = ws.id; G.mode = { kind: 'move', id: ws.id }; setHint('Navire de guerre sélectionné — clique sur la mer pour le déplacer'); return; }
  if (!G.map.ter[i]) return;
  const o = G.owner[i];
  if (o === G.pid) return;
  send({ t: 'attack', x: t.tx, y: t.ty, pct: G.pct });
  SND.attack();
}
function openCtx(sx, sy, t) {
  if (!inMap(t) || !G.map) return;
  if (G.phase !== 'play' || !isAlive()) { return; }
  const i = t.ty * G.w + t.tx, land = !!G.map.ter[i], o = G.owner[i];
  const my = G.my || { costs: {}, gold: 0, req: [], emb: [] };
  const box = $('ctx'); box.innerHTML = '';
  const hd = txt => { const d = document.createElement('div'); d.className = 'hd'; d.textContent = txt; box.appendChild(d); };
  const it = (txt, cost, fn, off) => {
    const d = document.createElement('div'); d.className = 'it' + (off ? ' off' : '');
    d.innerHTML = '<span></span><span class="c"></span>'; d.children[0].textContent = txt; d.children[1].textContent = cost != null ? '🪙' + fmt(cost) : '';
    d.onclick = () => { box.classList.add('hidden'); fn(); };
    box.appendChild(d);
  };
  hd(land ? (o ? 'Territoire de ' + pname(o) : 'Terre libre') : 'Mer');
  if (land && o !== G.pid) {
    it(`⚔ Attaquer (${G.pct} %)`, null, () => send({ t: 'attack', x: t.tx, y: t.ty, pct: G.pct }));
    it(`🚢 Débarquement par bateau (${G.pct} %)`, null, () => send({ t: 'boat', x: t.tx, y: t.ty, pct: G.pct }));
  }
  const ws = findOwnWarship(t.fx, t.fy);
  if (ws) it('🚢 Sélectionner ce navire', null, () => { ws.sel = true; G.mode = { kind: 'move', id: ws.id }; setHint('Clique sur la mer pour déplacer le navire'); });
  if (!land && G.selUnit) it('➡ Envoyer le navire ici', null, () => send({ t: 'move', id: G.selUnit, x: t.tx, y: t.ty }));
  if (land && o === G.pid) {
    hd('Construire ici');
    for (const type of FA.STRUCT_ORDER) {
      const c = my.costs[type] || FA.structCost(type, 0);
      it(`${FA.STRUCTS[type].icon} ${FA.STRUCTS[type].name}`, c, () => send({ t: 'build', type, x: t.tx, y: t.ty }), my.gold < c || !R.validPlace(type, t.tx, t.ty));
    }
  }
  hd('Lancer ici');
  for (const type of FA.WEAPON_ORDER) {
    const W_ = FA.WEAPONS[type]; if (W_.noTarget) continue;
    if (W_.own && o !== G.pid) continue;
    const c = my.costs[type] || W_.base;
    it(`${W_.icon} ${W_.name}`, c, () => send({ t: 'launch', type, x: t.fx, y: t.fy }), my.gold < c);
  }
  if (o && o !== G.pid) {
    const p = G.players.get(o);
    if (p) { hd('Diplomatie'); it('👤 Fiche de ' + p.name, null, () => openPlayerCard(o)); }
  }
  box.classList.remove('hidden');
  const bw = 230, bh = Math.min(box.scrollHeight + 10, window.innerHeight * 0.7);
  box.style.left = Math.min(sx, window.innerWidth - bw - 6) + 'px'; box.style.top = Math.max(4, Math.min(sy, window.innerHeight - bh - 6)) + 'px';
}
document.addEventListener('pointerdown', e => { if (!$('ctx').contains(e.target)) $('ctx').classList.add('hidden'); if (!$('pcard').contains(e.target) && !e.target.closest('.row-l')) $('pcard').classList.add('hidden'); });

// ------------------------------------------------------------------ souris / tactile
const ptrs = new Map();
let drag = null, pinch = null, longT = 0;
cv.addEventListener('pointerdown', e => {
  SND.init();
  cv.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), btn: e.button, moved: false, touch: e.pointerType === 'touch' });
  if (ptrs.size === 1) {
    drag = { id: e.pointerId };
    if (e.pointerType === 'touch') {
      longT = setTimeout(() => { const p = ptrs.get(e.pointerId); if (p && !p.moved && ptrs.size === 1) { p.moved = true; openCtx(p.x, p.y, tileAt(p.x, p.y)); } }, 480);
    }
  } else if (ptrs.size === 2) {
    clearTimeout(longT);
    const [a, b] = [...ptrs.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: G.cam.z };
    for (const p of ptrs.values()) p.moved = true;
  }
});
cv.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId);
  if (G.map) {
    const t = tileAt(e.clientX, e.clientY); G.hover = t;
    G.hoverStruct = null;
    if (inMap(t)) for (const s of G.structs.values()) if (s.o === G.pid && Math.abs(s.x + 0.5 - t.fx) < 1.8 && Math.abs(s.y + 0.5 - t.fy) < 1.8) { G.hoverStruct = s; break; }
  }
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (!p.moved && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 7) { p.moved = true; clearTimeout(longT); }
  p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 2 && pinch) {
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const before = R.screenToWorld(cx, cy);
    G.cam.z = pinch.z * d / pinch.d; R.clampCam();
    const after = R.screenToWorld(cx, cy);
    G.cam.x += before[0] - after[0]; G.cam.y += before[1] - after[1];
  } else if (ptrs.size === 1 && p.moved) {
    G.cam.x -= dx / G.cam.z; G.cam.y -= dy / G.cam.z; cv.style.cursor = 'grabbing';
  }
});
function endPtr(e) {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(e.pointerId); clearTimeout(longT);
  cv.style.cursor = 'crosshair';
  if (ptrs.size < 2) pinch = null;
  if (!p.moved && e.type === 'pointerup') {
    if (p.btn === 0 || p.touch) handleClick(tileAt(e.clientX, e.clientY), e.shiftKey);
  }
}
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('contextmenu', e => {
  e.preventDefault();
  const t = tileAt(e.clientX, e.clientY);
  if (G.mode && G.mode.kind !== 'spawn') { cancelMode(); return; }
  openCtx(e.clientX, e.clientY, t);
});
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const before = R.screenToWorld(e.clientX, e.clientY);
  G.cam.z *= Math.exp(-e.deltaY * 0.0016); R.clampCam();
  const after = R.screenToWorld(e.clientX, e.clientY);
  G.cam.x += before[0] - after[0]; G.cam.y += before[1] - after[1];
}, { passive: false });
$('mini').addEventListener('pointerdown', e => {
  e.stopPropagation(); const [x, y] = R.miniToWorld(e); G.cam.x = x; G.cam.y = y;
  const mv = ev => { const [a, b] = R.miniToWorld(ev); G.cam.x = a; G.cam.y = b; };
  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
});

// ------------------------------------------------------------------ clavier
const keys = new Set();
window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  if (e.target.tagName === 'SELECT') return;
  keys.add(e.key.toLowerCase());
  const k = e.key.toLowerCase();
  if (k === 'escape') { cancelMode(); closeDrawer(); $('help').classList.add('hidden'); }
  else if (k === 'b') { SND.init(); openDrawer('build'); }
  else if (k === 'x') { SND.init(); openDrawer('weapon'); }
  else if (k === 'm') $('bMute').click();
  else if (k === 'h') $('help').classList.toggle('hidden');
  else if (k === 'tab') { e.preventDefault(); $('board').classList.toggle('hidden'); }
  else if (k === ' ') { e.preventDefault(); centerOnMe(); }
  else if (k === '[') setPct(G.pct - 10);
  else if (k === ']') setPct(G.pct + 10);
  else if (k === '+' || k === '=') { G.cam.z *= 1.2; R.clampCam(); }
  else if (k === '-') { G.cam.z /= 1.2; R.clampCam(); }
  else if (G.drawer && /^[1-9]$/.test(k)) {
    const items = G.drawer === 'build' ? [...FA.STRUCT_ORDER, 'warship'] : FA.WEAPON_ORDER;
    const t = items[+k - 1]; if (t) chooseItem(t);
  }
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));

// ------------------------------------------------------------------ boucle principale
let lastT = performance.now(), lastUi = 0;
function loop(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (G.map && !$('hud').classList.contains('hidden')) {
    const sp = 520 * dt / G.cam.z;
    if (keys.has('arrowleft') || keys.has('a') || keys.has('q')) G.cam.x -= sp;
    if (keys.has('arrowright') || keys.has('d')) G.cam.x += sp;
    if (keys.has('arrowup') || keys.has('w') || keys.has('z')) G.cam.y -= sp;
    if (keys.has('arrowdown') || keys.has('s')) G.cam.y += sp;
    const tick = G.curTick();
    // nettoyage des objets expirés
    for (const [id, m] of G.missiles) if (tick > m.t0 + m.dur + 3) G.missiles.delete(id);
    if (G.sams.length) G.sams = G.sams.filter(s => tick < s.at + 3);
    if (G.zones.length) G.zones = G.zones.filter(z => tick < z.until);
    R.frame(now, dt);
    if (now - lastUi > 250) { lastUi = now; updateTop(); }
  }
  requestAnimationFrame(loop);
}
function updateTop() {
  const t = Math.floor(G.curTick() / 10);
  let txt = '⏱ ' + Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  if (G.limit) { const left = Math.max(0, Math.floor(G.limit / 10) - t); txt += ' / ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' restant'; }
  $('tTime').textContent = G.phase === 'spawn' ? '⏱ prépa' : txt;
  // bannière
  const b = $('banner'), p = myP();
  if (G.phase === 'spawn') {
    const left = Math.max(0, Math.ceil(G.spawnLeft / 1000));
    if (G.pid) {
      const spawned = p && p.spawned;
      b.innerHTML = `<b>Choisis ton point de départ</b> — clique sur une terre (${left} s)<br><small>${spawned ? 'Départ choisi ✔ tu peux encore le changer.' : 'Évite de te coller aux autres joueurs.'}</small><br><button id="bAuto">Placement automatique</button>`;
      const ba = $('bAuto'); if (ba) ba.onclick = () => send({ t: 'auto' });
      if (!G.mode) setSpawnMode();
    } else b.innerHTML = `Les joueurs choisissent leur départ… (${left} s)`;
    b.classList.remove('hidden');
  } else if (G.phase === 'play' && !G.pid) {
    const early = G.tick < 1200;
    b.innerHTML = 'Mode spectateur' + (early ? ' — <button id="bJoin">Rejoindre la partie</button>' : '');
    const bj = $('bJoin'); if (bj) bj.onclick = () => { G.mode = { kind: 'spawn' }; setHint('Clique sur une terre pour apparaître'); };
    b.classList.remove('hidden');
  } else if (G.phase === 'play' && G.pid && p && !p.spawned) {
    b.innerHTML = 'Clique sur une terre pour apparaître'; b.classList.remove('hidden'); if (!G.mode) setSpawnMode();
  } else if (G.phase === 'play' && G.pid && p && !p.alive) { b.innerHTML = 'Tu es éliminé — mode spectateur'; b.classList.remove('hidden'); }
  else b.classList.add('hidden');
  // alerte missile
  let threat = null;
  for (const m of G.missiles.values()) if (m.threat) { const eta = (m.t0 + m.dur - G.curTick()) / 10; if (eta > 0 && (!threat || eta < threat)) threat = eta; }
  const ab = $('alertBar');
  if (threat != null) { ab.textContent = `⚠ MISSILE ENTRANT — impact dans ${Math.ceil(threat)} s`; ab.classList.remove('hidden'); SND.siren(); } else ab.classList.add('hidden');
}

// ------------------------------------------------------------------ démarrage
buildSwatches();
try {
  const n = localStorage.getItem('fa-name'); if (n) $('name').value = n;
  G.token = localStorage.getItem('fa-token') || null;
  if (n && G.token) { G.me.name = n; connect(); }
} catch (e) { /* rien */ }
requestAnimationFrame(loop);
window.G = G;
