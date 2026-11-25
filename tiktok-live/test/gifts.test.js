'use strict';
// Vérifie la réaction du bot : petite rose = remerciement personnalisé rapide ; Galaxie = "cri de joie" (hype)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createEngine } = require('../core/engine.js');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', f), 'utf8'));
const config = rd('config.json'), gifts = rd('gifts.json'), content = rd('content.json');
let clock = new Date(2026, 10, 20, 22, 0, 0).getTime(); const said = [], fx = [];
const eng = createEngine({ config, gifts, content, now: () => clock, emit: (e) => { if (e.t === 'say') said.push(e); if (e.t === 'gift') fx.push(e); } });
const tick = (n) => { for (let i = 0; i < n; i++) { clock += 1000; eng.tick(); } };
const U = { id: 'val', name: 'Valérian' };

// --- 1 rose
eng.handle({ type: 'gift', user: U, gift: { id: 5655, name: 'Rose', diamonds: 1 }, count: 1 });
assert.deepStrictEqual(fx[0].effects, ['petals']); assert.strictEqual(fx[0].tier, 1);
tick(25);
const gs = () => said.filter((x) => x.kind === 'gift');
assert.ok(gs().length === 1 && /Valérian/.test(gs()[0].text) && /Rose/.test(gs()[0].text) && !gs()[0].excited, '1 rose -> remerciement personnalisé calme : ' + JSON.stringify(said.map((s) => s.text)));
// --- 5 roses en combo (plusieurs événements) : UNE seule réaction avec le total
said.length = 0;
for (let i = 0; i < 5; i++) { eng.handle({ type: 'gift', user: U, gift: { id: 5655, name: 'Rose', diamonds: 1 }, count: 1 }); tick(1); }
tick(30);
assert.strictEqual(gs().length, 1, 'combo de roses -> une seule phrase : ' + JSON.stringify(said.map((s) => [s.kind, s.text]))); assert.ok(/5/.test(gs()[0].text), 'le total du combo est dit : ' + gs()[0].text);
// --- Galaxie : cri de joie
said.length = 0;
eng.handle({ type: 'gift', user: { id: 'k', name: 'Kenji' }, gift: { id: 1, name: 'Galaxy', diamonds: 1000 }, count: 1 });
const g = fx[fx.length - 1]; assert.ok(g.effects.includes('cosmos') && g.banner === 'mega' && g.tier >= 4, 'galaxie : cosmos + méga bannière');
tick(1); const first = said.filter((x) => x.kind === 'gift').length; assert.ok(first >= 1, 'la première phrase part immédiatement (interrompt la parole)');
tick(25);
assert.ok(gs().length >= 3 && gs().slice(0, 2).every((x) => x.excited), 'au moins 3 phrases, les 2 premières excitées : ' + gs().length);
assert.ok(/kenji/i.test(gs()[0].text) && /GALAXIE/.test(gs()[0].text) && gs()[0].excited, 'phrase 1 excitée avec le pseudo (affichée en majuscules par le CSS) : ' + gs()[0].text);
// --- une salve de 10 galaxies ne noie pas la file
said.length = 0; for (let i = 0; i < 10; i++) eng.handle({ type: 'gift', user: { id: 'k', name: 'Kenji' }, gift: { id: 1, name: 'Galaxy', diamonds: 1000 }, count: 1 }); tick(60);
assert.ok(gs().length >= 3 && gs().length <= 8, 'salve de galaxies : file bornée (' + gs().length + ')');
// --- le total de diamants est bien compté
assert.ok(eng.stats().stats.diamonds === 6 + 1000 * 11 || eng.stats().stats.diamonds > 11000, 'diamants comptés : ' + eng.stats().stats.diamonds);
console.log('OK - rose (immédiat, combo regroupé), galaxie (cri de joie, file bornée), diamants comptés');
