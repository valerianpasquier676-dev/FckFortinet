'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createEngine, createSim } = require('../core/engine.js');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', f), 'utf8'));
const config = rd('config.json'), gifts = rd('gifts.json'), content = rd('content.json');

let clock = new Date(2026, 10, 20, 21, 59, 0).getTime();
const events = [], actions = [];
const eng = createEngine({ config, gifts, content, now: () => clock, rand: Math.random, emit: (e) => events.push(e), onAction: (a) => actions.push(a) });
const adv = (s) => { for (let i = 0; i < s; i++) { clock += 1000; eng.tick(); } };
const of = (t) => events.filter((e) => e.t === t);
const A = { id: 'a', name: 'Alice' }, B = { id: 'b', name: 'Bob' };

// chat + points
eng.handle({ type: 'chat', user: A, text: 'Salut tout le monde' });
assert.strictEqual(of('chat').length, 1, 'chat émis');
assert.strictEqual(eng.getUser(A).pts, config.points.chat, 'points chat');
// anti-spam : même message / trop rapide
eng.handle({ type: 'chat', user: A, text: 'Salut tout le monde' });
assert.strictEqual(eng.getUser(A).pts, config.points.chat, 'pas de points doublon');
// modération
eng.handle({ type: 'chat', user: B, text: 'va sur http://spam.com' });
eng.handle({ type: 'chat', user: B, text: 'ntm' });
eng.handle({ type: 'chat', user: B, text: 'ca fait 0678912345 appelle' });
assert.strictEqual(of('chat').length, 2, 'messages bloqués non affichés (2 chats : 1 + doublon)');
assert.ok(eng.stats().stats.blocked >= 3, 'blocage compté');
// partage / follow
eng.handle({ type: 'share', user: B });
eng.handle({ type: 'follow', user: B });
assert.strictEqual(eng.getUser(B).pts, config.points.share + config.points.follow);
assert.ok(of('share').length && of('follow').length);
// likes plafonnés
for (let i = 0; i < 20; i++) eng.handle({ type: 'like', user: A, count: 100 });
assert.ok(eng.getUser(A).pts <= config.points.chat + config.points.likeCapPerMin * config.points.like + 1, 'plafond likes');
// commande de scène
eng.handle({ type: 'chat', user: A, text: '!pluie' });
assert.strictEqual(eng.stats().scene.weather, 'rain', 'commande !pluie');
// cadeaux : tiers + mapping par nom
eng.handle({ type: 'gift', user: B, gift: { id: 1, name: 'Rose', diamonds: 1 }, count: 3 });
let g = of('gift').pop();
assert.deepStrictEqual(g.effects, ['petals']); assert.strictEqual(g.tier, 1);
eng.handle({ type: 'gift', user: B, gift: { id: 9, name: 'Galaxy', diamonds: 1000 }, count: 1 });
g = of('gift').pop();
assert.ok(g.effects.includes('cosmos') && g.banner === 'mega', 'Galaxy -> cosmos mega');
eng.handle({ type: 'gift', user: B, gift: { id: 77, name: 'Truc Inconnu', diamonds: 120 }, count: 1 });
g = of('gift').pop();
assert.strictEqual(g.tier, 3, 'cadeau inconnu -> palier par diamants');
assert.strictEqual(eng.stats().seenGifts['Truc Inconnu'].mapped, false, 'cadeau inconnu listé');
assert.ok(actions.filter((a) => a.kind === 'gift').length === 3, 'onAction appelé pour les cadeaux');
// quiz
eng.startQuiz({ type: 'quiz', q: 'Q ?', options: ['x', 'y', 'z'], answer: 1, say: 'Réponse y.' });
eng.handle({ type: 'chat', user: A, text: '2' });
eng.handle({ type: 'chat', user: B, text: '1' });
adv(50);
const qr = of('quizResult').pop();
assert.ok(qr && qr.winners.length === 1 && qr.winners[0].name === 'Alice', 'quiz : gagnant correct');
// couronne horaire : on passe 22:00
clock = new Date(2026, 10, 20, 21, 59, 58).getTime();
eng.handle({ type: 'share', user: A }); // Alice remonte
adv(5);
const crown = of('crown').pop();
assert.ok(crown && crown.kind === 'hour', 'couronne horaire émise à l\'heure pile');
// hôte
adv(30);
assert.ok(of('say').length > 0, 'l\'hôte parle');
// 24h simulées avec le simulateur : pas de crash, état cohérent
const sim = createSim(eng, content);
const t = Date.now();
for (let i = 0; i < 24 * 3600; i++) { clock += 1000; if (i % 2 === 0) sim.step(1); eng.tick(); }
const st = eng.stats();
assert.ok(st.users > 10 && st.totals.chats > 1000, 'simulation 24h OK');
assert.ok(of('quiz').length >= 20 && of('cta').length >= 500 && of('crown').length >= 20, 'autopilote actif sur 24h');
JSON.stringify(eng.exportState());
const eng2 = createEngine({ config, gifts, content, now: () => clock, emit: () => {} });
eng2.importState(JSON.parse(JSON.stringify(eng.exportState())));
assert.ok(eng2.top('all', 3).length === 3, 'sauvegarde / restauration');
console.log('OK - ' + events.length + ' événements, 24h simulées en ' + (Date.now() - t) + ' ms,', 'users=' + st.users, 'chats=' + st.totals.chats, 'quiz=' + of('quiz').length, 'cta=' + of('cta').length, 'couronnes=' + of('crown').length, 'festivals=' + of('festival').length);
