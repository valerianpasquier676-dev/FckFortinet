'use strict';
// Intégration moteur + réalisateur : cadeau -> danse, voix de la bonne fille, show de groupe, équipes, tableau des cadeaux
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createEngine } = require('../core/engine.js');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', f), 'utf8'));
const config = rd('config.json'), gifts = rd('gifts.json'), content = rd('content.json'), girls = rd('girls.json'), dances = rd('dances.json');
let clock = new Date(2026, 10, 20, 22, 0, 0).getTime(); const ev = [];
const eng = createEngine({ config, gifts, content, girls, dances, now: () => clock, emit: (e) => ev.push(e) });
const tick = (n) => { for (let i = 0; i < n; i++) { clock += 1000; eng.tick(); } };
const of = (t) => ev.filter((e) => e.t === t);
const U = { id: 'val', name: 'Valérian' };

// Rose -> Rose-Dance par Mika, remerciement timide de Mika
eng.handle({ type: 'gift', user: U, gift: { id: 1, name: 'Rose', diamonds: 1 }, count: 1 }); tick(8);
let st = of('stage').filter((e) => e.mode !== 'idle'); assert.ok(st.length && st[0].lead.id === 'mika' && st[0].dance.name === 'Rose-Dance', 'Rose -> Mika / Rose-Dance');
let says = of('say').filter((e) => e.kind === 'gift'); assert.ok(says.length && says[0].speaker.id === 'mika' && /Valérian/.test(says[0].text), 'Mika remercie : ' + JSON.stringify(says.map((s) => [s.speaker && s.speaker.id, s.text])));
// Galaxy -> show de groupe, 3 voix différentes, la star = Sora
ev.length = 0; eng.handle({ type: 'gift', user: { id: 'k', name: 'Kenji' }, gift: { id: 2, name: 'Galaxy', diamonds: 1000 }, count: 1 }); tick(30);
const show = of('stage').find((e) => e.mode === 'show'); assert.ok(show && show.lead.id === 'sora' && show.dance.name === 'Galaxy-Show', 'Galaxy -> Galaxy-Show (Sora)');
says = of('say').filter((e) => e.kind === 'gift'); const voices = new Set(says.map((s) => s.speaker && s.speaker.id)); assert.ok(says.length >= 3 && voices.size >= 2 && says[0].excited && says[0].speaker.id === 'sora', 'plusieurs filles réagissent, la star en premier : ' + [...voices]);
// cadeau inconnu : roulement générique
ev.length = 0; const leads = new Set(); for (let i = 0; i < 6; i++) { eng.handle({ type: 'gift', user: U, gift: { id: 100 + i, name: 'Inconnu' + i, diamonds: 2 }, count: 1 }); tick(10); }
of('stage').filter((e) => e.mode !== 'idle' && /^Inconnu|Mini/.test(e.dance.name)).forEach((e) => leads.add(e.lead.id)); assert.ok(leads.size >= 3, 'roulement des filles sur cadeaux inconnus : ' + leads.size);
// équipes
ev.length = 0; eng.handle({ type: 'chat', user: { id: 'a', name: 'Alice' }, text: '!team rin' }); eng.handle({ type: 'chat', user: { id: 'b', name: 'Bob' }, text: '!team rin' }); tick(4);
assert.ok(of('toast').some((t) => /Rin/.test(t.text)), 'toast équipe'); assert.ok(eng.director.state().teams.rin === 2, '2 fans pour Rin');
// follow / share -> danses
ev.length = 0; eng.handle({ type: 'follow', user: { id: 'f', name: 'Fanny' } }); tick(40); assert.ok(of('stage').some((e) => e.dance && e.dance.name === 'Welcome-Dance'), 'abonnement -> Welcome-Dance');
// tableau des cadeaux
const panel = eng.dancePanel(); assert.ok(panel.length === 6 && panel.find((p) => p.gift === 'Rose').count >= 1 && panel[0].name === 'Rose-Dance' && panel.find((p) => p.gift === 'Galaxy').name === 'Galaxy-Show', 'tableau des cadeaux : ' + JSON.stringify(panel[0]));
eng.handle({ type: 'gift', user: U, gift: { id: 9, name: 'Rose', diamonds: 1 }, count: 1 }); tick(4); assert.ok(of('giftboard').length >= 1, 'événement giftboard émis');
// titre de l'heure : l'équipe de Rin gagne
clock = new Date(2026, 10, 20, 22, 59, 58).getTime(); ev.length = 0; eng.handle({ type: 'gift', user: U, gift: { id: 3, name: 'GG', diamonds: 1 }, count: 1 }); tick(6);
assert.ok(of('teamwin').length === 1, "titre de l'heure attribué");
console.log('OK - cadeau->danse, voix par personnalité, show de groupe, roulement générique, équipes, tableau, titre de l\'heure');
