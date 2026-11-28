'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createDirector } = require('../core/roster.js');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', f), 'utf8'));
const girls = rd('girls.json'), dances = rd('dances.json');
let clock = 1e9; const ev = [];
const mk = () => { ev.length = 0; return createDirector({ girls, dances, now: () => clock, rand: Math.random, emit: (e) => ev.push(e) }); };
const run = (d, sec) => { for (let i = 0; i < sec * 2; i++) { clock += 500; d.tick(); } };
const stages = () => ev.filter((e) => e.t === 'stage' && e.mode !== 'idle');
const U = { name: 'Val' };

// --- 1. une rose -> Mika devant, les autres au fond
let d = mk(); d.request({ kind: 'dance', id: 'rose', user: U, tier: 1, total: 1 }); run(d, 2);
let s = stages()[0]; assert.ok(s && s.lead.id === 'mika' && s.dance.name === 'Rose-Dance' && s.mode === 'solo', 'rose -> Rose-Dance par Mika');
assert.strictEqual(Object.keys(s.girls).length, 5); assert.strictEqual(s.girls.mika.role, 'lead'); assert.ok(['backing', 'rest'].includes(s.girls.rin.role));
assert.ok(s.girls.mika.tl.length === 4 && s.girls.mika.tl[3].b1 === 16, 'timeline de 16 temps');
// --- 2. combo : roses suivantes prolongent
d.request({ kind: 'dance', id: 'rose', user: U, tier: 1, total: 1 }); assert.ok(ev.some((e) => e.t === 'stage_extend'), 'combo -> prolongation');
// --- 3. file bornée + tri par palier
d = mk(); d.request({ kind: 'dance', id: 'pop', tier: 1 }); run(d, 1);
['rose', 'victory', 'fheart', 'donut', 'corgi', 'swan'].forEach((id, i) => d.request({ kind: 'dance', id, tier: 1 + (i % 3), total: 5 }));
assert.ok(d.state().queue.length <= dances.rules.maxQueue, 'file bornée : ' + d.state().queue.length);
// --- 4. fatigue : Yuzu enchaîne -> duo puis repos/relais
d = mk(); const seen = [];
for (let i = 0; i < 9; i++) { d.request({ kind: 'dance', id: 'pop', user: U, tier: 1 }); run(d, 11); const st = stages().pop(); seen.push(st.mode + ':' + st.lead.id + (st.partners.length ? '+' + st.partners[0].id : '')); }
assert.ok(seen.some((x) => x.startsWith('duo')), 'duo après plusieurs danses : ' + seen.join(' '));
assert.ok(seen.some((x) => !x.includes(':yuzu')), 'relais quand Yuzu se repose : ' + seen.join(' '));
// --- 5. cadeaux génériques : round-robin sur les 5 mini-danses
d = mk(); const owners = new Set();
for (let i = 0; i < 7; i++) { d.request({ kind: 'dance', id: d.genericDance(), tier: 1 }); run(d, 8); }
stages().filter((e) => /^mini_/.test(e.dance.id)).forEach((e) => owners.add(e.lead.id));
assert.strictEqual(owners.size, 5, 'les 5 filles tournent');
// --- 6. show de groupe : 5 timelines continues, préempte la file
d = mk(); d.request({ kind: 'dance', id: 'rose', tier: 1 }); run(d, 1);
d.request({ kind: 'dance', id: 'pop', tier: 1 }); d.request({ kind: 'show', id: 'galaxy', user: U, tier: 4, total: 1000 }); run(d, 12);
const show = stages().find((e) => e.mode === 'show'); assert.ok(show, 'le show passe devant la file'); assert.strictEqual(show.lead.id, 'sora');
for (const id of Object.keys(show.girls)) { const tl = show.girls[id].tl.slice().sort((a, b) => a.b0 - b.b0); let b = 0; for (const seg of tl) { assert.ok(Math.abs(seg.b0 - b) < 1e-9 || seg.delay !== undefined, id + ' : trou/chevauchement à ' + b + ' vs ' + seg.b0); b = seg.b1; } assert.ok(b >= 43, id + ' finit à ' + b); }
assert.ok(show.dur > 18000 && show.dur < 26000 && show.finaleAt < show.dur, 'durée du show ~21 s : ' + show.dur);
// --- 7. équipes + titre de l'heure
d = mk(); assert.ok(d.join('u1', 'rin') && d.join('u2', 'Rin') && d.join('u3', 'mika') && !d.join('u4', 'inconnue'));
d.request({ kind: 'dance', id: 'victory', user: U, tier: 2, total: 30 }); const hr = d.hourlyReset(); assert.ok(hr && hr.girl.id === 'rin' && hr.fans.length === 2, 'Rin gagne l\'heure avec ses 2 fans');
// --- 8. autopilote : 40 min sans cadeau -> mini-danses + shows
d = mk(); run(d, 40 * 60); const auto = ev.filter((e) => e.t === 'stage' && e.auto); assert.ok(auto.filter((e) => e.mode === 'show').length >= 2 && auto.filter((e) => e.mode !== 'show').length >= 10, 'autopilote : ' + auto.length + ' scènes');
// --- 9. aucune erreur sur de grosses rafales aléatoires
d = mk(); const keys = Object.keys(dances.dances); for (let i = 0; i < 3000; i++) { if (Math.random() < 0.5) d.request({ kind: 'dance', id: keys[i % keys.length], tier: 1 + (i % 4), total: 1 }); if (Math.random() < 0.03) d.request({ kind: 'show', id: Object.keys(dances.shows)[i % 5], tier: 4 }); run(d, 1); }
assert.ok(d.state().queue.length <= dances.rules.maxQueue + 3);
console.log('OK - roulement : solo/combo/file/fatigue/round-robin/show chorégraphié/équipes/autopilote (' + ev.length + ' événements)');
