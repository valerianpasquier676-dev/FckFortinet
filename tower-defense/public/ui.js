// Interface HTML : écrans, HUD, boutique, salon, minicarte.
const T = window.TD;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export { $ };

let h = null;       // callbacks fournis par main.js
const roleEls = [], sumEls = [];
const SUM_IC = ['🛡', '🏹', '🐴'], SUM_K = ['F', 'G', 'H'];
let shopOpen = false, lastShopKey = '';

export function initUI(handlers) {
  h = handlers;
  const roles = $('roles');
  T.ROLES.forEach((r, i) => {
    const d = document.createElement('div'); d.className = 'slot';
    d.innerHTML = `<span class="k">${i + 1}</span><span class="ic">${r.ic}</span><span class="nm">${r.n}</span>`;
    d.title = r.desc; d.onclick = () => h.role(i);
    roles.appendChild(d); roleEls.push(d);
  });
  const sums = $('summons');
  T.SUMMONS.forEach((k, i) => {
    const u = T.UNITS[k], d = document.createElement('div'); d.className = 'slot';
    d.innerHTML = `<span class="k">${SUM_K[i]}</span><span class="ic">${SUM_IC[i]}</span><span class="nm">${u.n}</span><span class="ct">${u.cost}💰 · ${u.pop}👥</span><div class="cdv"></div>`;
    d.title = `Invoquer : ${u.n} (${u.cost} or, ${u.pop} pop)`; d.onclick = () => h.summon(i);
    sums.appendChild(d); sumEls.push(d);
  });
  $('btnSp').onclick = () => h.special(); $('btnUlt').onclick = () => h.ult(); $('btnHeal').onclick = () => h.heal();
  $('btnShop').onclick = () => toggleShop(); $('shopClose').onclick = () => toggleShop(false);
  $('btnReady').onclick = () => h.ready();
  $('btnDuel').onclick = () => toggleDuel(); $('duelClose').onclick = () => toggleDuel(false);
  $('invYes').onclick = () => h.inviteAnswer(true); $('invNo').onclick = () => h.inviteAnswer(false);
  $('btnCam').onclick = () => h.camera();
  $('btnMute').onclick = () => h.mute();
  for (const b of document.querySelectorAll('#tSum button')) b.onclick = () => h.summon(+b.dataset.k);
}

export function screen(name) {
  $('menu').classList.toggle('hidden', name !== 'menu');
  $('lobby').classList.toggle('hidden', name !== 'lobby');
  $('ui').classList.toggle('hidden', name !== 'game' && name !== 'over');
  $('over').classList.toggle('hidden', name !== 'over');
  if (name !== 'game') toggleShop(false);
}

export function renderLobby(m, myId, isHost, diffs) {
  const list = $('lobbyList');
  list.innerHTML = m.players.map(p => `<div class="pl" style="--c:${h.colorOf(p.c)}"><span class="n">${esc(p.n)}${p.id === myId ? ' (toi)' : ''}</span>${p.h ? '<span class="tag">👑 HÔTE</span>' : ''}</div>`).join('');
  const sel = $('diff');
  if (!sel.options.length) for (const [k, n] of Object.entries(diffs)) sel.add(new Option(n, k));
  sel.value = m.diff; sel.disabled = !isHost;
  $('start').classList.toggle('hidden', !isHost); $('wait').classList.toggle('hidden', isHost);
  $('lobbyHint').textContent = `${m.players.length} / 8 défenseur(s) dans la forteresse. ${m.players.length === 1 ? 'Tu peux jouer seul ou attendre des amis.' : ''}`;
  $('share').textContent = `Tes amis ouvrent : http://${location.host}`;
  const sb = $('saveBox'), sv = m.save;
  sb.classList.toggle('hidden', !sv);
  if (sv) {
    const d = new Date(sv.at), hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    $('saveInfo').innerHTML = `💾 Partie sauvegardée : <b>vague ${sv.wave}</b> · score ${sv.score} · ${esc(sv.names || '')}<br><small>(sauvegarde de ${d.toLocaleDateString('fr-FR')} à ${hh} — on retrouve vague, améliorations, or et remparts de chacun, d'après le pseudo)</small>`;
    $('resume').classList.toggle('hidden', !isHost);
    if (!isHost) $('saveInfo').innerHTML += '<br>L\'hôte peut la reprendre.';
  }
  $('lobbyBest').textContent = m.best && m.best.wave ? `🏆 Record : vague ${m.best.wave} — ${m.best.score} pts (${m.best.names})` : '';
}

let duelOpen = false;
export function toggleDuel(force) {
  duelOpen = force === undefined ? !duelOpen : force;
  $('duel').classList.toggle('hidden', !duelOpen);
  if (duelOpen) { h.shopOpened(); renderDuel(h.state()); }
  return duelOpen;
}
export const isDuelOpen = () => duelOpen;
export function renderDuel(S) {
  if (!duelOpen) return;
  const rows = [...S.players.values()].filter(p => p.id !== S.myId).map(p => {
    const foe = p.duel ? S.players.get(p.duel) : null;
    const state = p.duel ? `en duel${foe ? ' avec ' + esc(foe.name) : ''}` : (p.alive ? '' : 'à terre');
    return `<div class="drow" style="--c:${h.colorOf(p.color)}"><span class="n">${esc(p.name)} <small>${state} · ${p.duelWins || 0} victoire(s)</small></span><button data-id="${p.id}" ${p.duel || !p.alive || (S.me && S.me.duel) ? 'disabled' : ''}>⚔ Défier</button></div>`;
  }).join('');
  $('duelList').innerHTML = rows || '<div class="hint">Aucun autre joueur connecté.</div>';
  for (const b of $('duelList').querySelectorAll('button')) b.onclick = () => h.duelInvite(+b.dataset.id);
}
export function showInvite(name, on) {
  $('invite').classList.toggle('hidden', !on);
  if (on) $('inviteTxt').innerHTML = `⚔ <b>${esc(name)}</b> te défie en duel !`;
}
export function duelBar(foeName, on) {
  const b = $('duelBar'); b.classList.toggle('hidden', !on);
  if (on) { b.innerHTML = `⚔ DUEL contre <b>${esc(foeName)}</b><button id="duelGive">Abandonner</button>`; $('duelGive').onclick = () => h.duelEnd(); }
}
export function toggleShop(force) {
  shopOpen = force === undefined ? !shopOpen : force;
  $('shop').classList.toggle('hidden', !shopOpen);
  lastShopKey = '';
  if (shopOpen) h.shopOpened();
  return shopOpen;
}
export const isShopOpen = () => shopOpen;

export function renderShop(me, up, team, gold) {
  if (!shopOpen) return;
  const key = JSON.stringify([up, team, Math.floor(gold / 5)]);
  if (key === lastShopKey) return;
  lastShopKey = key;
  $('shopGold').textContent = '💰 ' + Math.floor(gold);
  $('shopGrid').innerHTML = T.UPGRADES.map(u => {
    const lvl = u.team ? (team[u.k] || 0) : (u.once ? 0 : (up[u.k] || 0));
    const maxed = !u.once && lvl >= u.max, cost = T.upCost(u, lvl);
    const lab = u.once ? '' : `<div class="lv">Niveau ${lvl} / ${u.max}</div>`;
    return `<div class="card ${u.team ? 'team' : ''}"><h3>${u.n}</h3>${u.team ? '<div class="tg">ÉQUIPE</div>' : ''}<p>${u.d}</p>${lab}<button data-k="${u.k}" ${maxed || gold < cost ? 'disabled' : ''}>${maxed ? 'Maximum' : cost + ' 💰'}</button></div>`;
  }).join('');
  for (const b of $('shopGrid').querySelectorAll('button')) b.onclick = () => h.buy(b.dataset.k);
}

export function feed(text) {
  const d = document.createElement('div'); d.textContent = text; $('feed').appendChild(d);
  while ($('feed').children.length > 6) $('feed').firstChild.remove();
  setTimeout(() => d.remove(), 9500);
}
export function toast(text) {
  const d = document.createElement('div'); d.textContent = text; $('toast').appendChild(d);
  setTimeout(() => d.remove(), 2700);
}
export function center(big, small) {
  const c = $('center'); c.innerHTML = `<div class="big">${esc(big)}</div>${small ? `<div class="small">${esc(small)}</div>` : ''}`;
  c.firstChild.style.animation = 'none'; void c.offsetWidth; c.firstChild.style.animation = '';
  if (c.children[1]) { c.children[1].style.animation = 'none'; void c.offsetWidth; c.children[1].style.animation = ''; }
}

// mise à jour du HUD (10 Hz)
export function updateHUD(S) {
  const g = S.g, me = S.me;
  $('waveNum').textContent = S.ph === 0 ? 'SALON' : 'VAGUE ' + Math.max(1, S.wave);
  $('waveSub').textContent = S.ph === 1 ? (S.wave === 0 ? 'Préparez-vous !' : `Vague ${S.wave} terminée — boutique ouverte`) : S.ph === 2 ? `⚔ ${S.er} ennemi${S.er > 1 ? 's' : ''} restant${S.er > 1 ? 's' : ''}` : '';
  $('waveScore').textContent = `Score ${g[8]} · ${g[9]} ennemis tués`;
  const kf = Math.max(0, g[0] / g[1]);
  $('keepFill').style.width = (kf * 100) + '%'; $('keepTxt').textContent = `${g[0]} / ${g[1]}`;
  $('keepFill').style.background = kf < 0.3 ? 'linear-gradient(180deg,#ff6a5a,#b81c1c)' : '';
  if (me) {
    $('hpFill').style.width = Math.max(0, me.hp / me.maxhp * 100) + '%'; $('hpTxt').textContent = me.alive ? `${me.hp} / ${me.maxhp}` : `Réapparition ${me.resp.toFixed(1)} s`;
    $('gold').textContent = '💰 ' + me.gold; $('kills').textContent = '☠ ' + me.kills;
    roleEls.forEach((el, i) => { el.classList.toggle('sel', me.role === i); el.classList.toggle('lock', i === 4 && !S.up.balist); });
    sumEls.forEach((el, i) => {
      const u = T.UNITS[T.SUMMONS[i]];
      el.classList.toggle('dis', me.gold < u.cost || g[4] + u.pop > g[5]);
      const cd = me.scd[i]; el.querySelector('.cdv').style.height = cd > 0 ? Math.min(100, cd / u.scd * 100) + '%' : '0';
    });
    $('spName').textContent = T.SPECIALS[me.role];
    $('btnSp').querySelector('.cd').style.height = me.spCd > 0 ? Math.min(100, me.spCd / T.SPECIAL_CD[me.role] * 100) + '%' : '0';
  }
  $('pop').textContent = `👥 ${g[4]}/${g[5]}`;
  const ult = $('btnUlt'); ult.querySelector('.charge').style.height = g[2] + '%'; ult.classList.toggle('ready', g[2] >= 100);
  ult.querySelector('span').textContent = g[2] >= 100 ? 'PRÊT !' : `Pluie de feu ${g[2]}%`;
  $('btnHeal').querySelector('.cd').style.height = g[3] > 0 ? Math.min(100, g[3] / 400 * 100) + '%' : '0';
  const prep = $('prep');
  prep.classList.toggle('hidden', S.ph !== 1);
  if (S.ph === 1) {
    $('prepTxt').textContent = `${S.wave === 0 ? 'Première' : 'Prochaine'} vague dans ${Math.ceil(S.pt / 10)} s`;
    $('btnReady').textContent = me && me.ready ? '✔ Prêt' : 'Prêt !';
  }
  if (shopOpen && me) renderShop(me, S.up, S.team, me.gold);
}

export function renderScore(S, visible) {
  const el = $('score');
  el.classList.toggle('hidden', !visible);
  if (!visible) return;
  const rows = [...S.players.values()].sort((a, b) => b.kills - a.kills).map(p => `<tr><td style="color:${h.colorOf(p.color)}">● ${esc(p.name)}</td><td>${T.ROLES[p.role].n}</td><td>☠ ${p.kills}</td><td>💰 ${p.gold}</td><td>⚔ ${p.duelWins || 0}</td></tr>`).join('');
  el.innerHTML = `<table><tr><th>Défenseur</th><th>Rôle</th><th>Éliminations</th><th>Or</th><th>Duels gagnés</th></tr>${rows}</table>`;
}

export function showOver(m, isHost, colorOf) {
  $('overSum').textContent = `Vague atteinte : ${m.wave} · Score : ${m.score} · ${m.kills} ennemis abattus`;
  $('overStats').innerHTML = `<table><tr><th>Défenseur</th><th>Kills</th><th>Dégâts</th><th>Morts</th></tr>${m.stats.sort((a, b) => b.k - a.k).map(s => `<tr><td style="color:${colorOf(s.c)}">● ${esc(s.n)}</td><td>${s.k}</td><td>${s.d}</td><td>${s.dd}</td></tr>`).join('')}</table>` +
    (m.best && m.best.wave ? `<div class="best">🏆 Record : vague ${m.best.wave} — ${m.best.score} pts</div>` : '');
  $('overBack').classList.toggle('hidden', !isHost);
}

// minicarte
export function drawMini(S, camYaw) {
  const c = $('mini'), x = c.getContext('2d'), W = c.width, cx = W / 2, sc = W / 2 / 215;
  x.clearRect(0, 0, W, W);
  x.save(); x.beginPath(); x.arc(cx, cx, cx - 1, 0, 7); x.clip();
  x.fillStyle = 'rgba(20,34,18,0.75)'; x.fillRect(0, 0, W, W);
  x.translate(cx, cx); x.rotate(camYaw - Math.PI);     // le haut de la carte = direction de la caméra
  x.strokeStyle = 'rgba(255,255,255,0.12)'; x.lineWidth = 1;
  for (const r of [50, 100, 150, 195]) { x.beginPath(); x.arc(0, 0, r * sc, 0, 7); x.stroke(); }
  // remparts
  for (let i = 0; i < T.WALL_N; i++) {
    const a0 = (i - 0.5) * T.SEG_A, a1 = (i + 0.5) * T.SEG_A, max = T.isGate(i) ? S.wm[1] : S.wm[0], f = Math.max(0, S.w[i] / max);
    x.strokeStyle = f <= 0 ? '#ff3a2a' : `hsl(${40 + f * 80},70%,${35 + f * 20}%)`; x.lineWidth = 5; x.beginPath();
    x.arc(0, 0, T.WALL_R * sc, a0 + 0.02, a1 - 0.02); x.stroke();
  }
  x.fillStyle = '#e8c25a'; x.fillRect(-4, -4, 8, 8);
  for (const u of S.mapUnits) { x.fillStyle = u.team ? '#5aa7ff' : (u.big ? '#ff9a3a' : '#ff4a3a'); const s = u.big ? 3.5 : 2; x.fillRect(u.x * sc - s / 2, u.z * sc - s / 2, s, s); }
  for (const p of S.mapPlayers) {
    x.save(); x.translate(p.x * sc, p.z * sc); x.rotate(-p.rot + Math.PI); x.fillStyle = p.me ? '#ffffff' : h.colorOf(p.color); x.strokeStyle = '#000'; x.lineWidth = 1;
    x.beginPath(); x.moveTo(0, -6); x.lineTo(4.5, 5); x.lineTo(-4.5, 5); x.closePath(); x.fill(); x.stroke(); x.restore();
  }
  x.restore();
}
