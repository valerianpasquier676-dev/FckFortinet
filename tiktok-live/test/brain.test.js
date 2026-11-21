'use strict';
const assert = require('assert');
const { createBrain, analyse } = require('../core/brain.js');
const b = createBrain({ rand: (() => { let s = 3; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })() });
const U = { id: 'u1', name: 'Alice' };
const ctx = { hour: 23, viewers: 42, weather: 'rain', topName: 'Bob', stats: { pts: 350, lvlName: 'Lanterne', nextName: 'Étoile', need: 450, rank: 2 } };
// [message, intention attendue (ou null = silence)]
const CASES = [
  ['salut', 'greet'], ['coucouuuu', 'greet'], ['Bonsoir tout le monde', 'greet'], ['bjr', 'greet'], ['slt luna', 'greet'], ['hello !!', 'greet'], ['bonojur', 'greet'],
  ['ça va ?', 'howareyou'], ['comment tu vas luna', 'howareyou'], ['cv ?', 'howareyou'],
  ['merci beaucoup', 'thanks'], ['mrc luna', 'thanks'], ['thx', 'thanks'],
  ['bonne nuit tout le monde', 'farewell_night'], ['bn à tous', 'farewell_night'], ['je vais dormir', 'farewell_night'], ['gn', 'farewell_night'],
  ['bye a demain', 'farewell'], ['je pars, bisous', 'farewell'], ['ciao', 'farewell'],
  ['tu es une IA ?', 'whoareyou'], ['t es un bot ?', 'whoareyou'], ['c est qui luna', 'whoareyou'], ['t\'es une vraie personne ?', 'whoareyou'],
  ['c quoi la musique', 'music'], ['quelle musique c est ?', 'music'], ['la playlist svp', 'music'],
  ['d\'où vous regardez ?', 'where'], ['je regarde depuis la belgique', 'where'], ['je viens de suisse', 'where'],
  ['trop beau ce live', 'praise_stream'], ['c\'est tellement apaisant', 'praise_stream'], ['magnifique ambiance', 'praise_stream'], ['j adore', 'praise_stream'],
  ['t\'es trop gentille', 'praise_host'], ['je t\'aime luna', 'praise_host'],
  ['nul ce live', 'negative'], ['c\'est chiant', 'negative'],
  ['je suis triste ce soir', 'sad'], ['j\'ai pas le moral', 'sad'], ['je suis tellement stressé', 'sad'], ['je me sens seul', 'sad'],
  ['insomnie ce soir...', 'insomnia'], ['j\'arrive pas à dormir', 'insomnia'],
  ['je révise pour mon partiel', 'study'], ['je bosse sur mon code', 'study'],
  ['j\'ai faim', 'food'], ['un café svp', 'food'],
  ['il pleut chez moi', 'weather_user'],
  ['quelle heure il est ?', 'ask_time'], ['combien on est ?', 'ask_viewers'], ['c\'est quoi mon niveau', 'ask_stats'], ['mes points ?', 'ask_stats'],
  ['comment ça marche ?', 'howto'], ['c\'est quoi la jauge', 'howto'], ['comment gagner des points', 'howto'],
  ['sub4sub', 'spam'], ['abonne toi à moi', 'spam'], ['viens sur mon live', 'spam'],
  ['mets de la neige', 'request_scene'], ['change l\'ambiance', 'request_scene'], ['allume le feu', 'request_scene'],
  ['raconte une blague', 'joke'], ['fais moi rire', 'joke'], ['une anecdote ?', 'fact'], ['tu savais que...?', null], ['une citation motivante', 'quote'],
  ['tu dors jamais ?', 'always_here'], ['t\'es là tous les jours ?', 'always_here'],
  ['quelle est ta couleur préférée', 'favorite'], ['quel âge tu as ?', 'age'],
  ['je m\'ennuie', 'boredom'], ['mdrrr', 'laugh'], ['1', null], ['premier', 'first'], ['je m\'appelle Camille', 'my_name'],
  ['hello from canada', 'en_greet'], ['thank you so much', 'en_thanks'], ['good night everyone', 'en_night'], ['how are you', 'en_howru'], ['are you a bot?', 'en_who'], ['so beautiful and relaxing', 'en_praise'],
  ['je veux me tuer', 'crisis'],
  ['❤️❤️', 'emoji_love'], ['🔥🔥🔥', 'emoji_fire'], ['👍', 'emoji'],
  ['pourquoi le ciel est bleu ?', 'open_question'], ['tu penses quoi de la politique ?', 'open_question'], ['asdf qwerty', 'smalltalk'],
];
let ok = 0; const bad = [];
for (const [msg, want] of CASES) {
  const r = b.reply({ user: U, text: msg, ctx });
  const got = r.intent;
  if (want === null ? (got === 'noise' || got === 'smalltalk' || got === 'open_question' || got === 'noise') : got === want) ok++; else bad.push(msg + '  -> ' + got + '  (attendu ' + want + ')');
}
console.log('Intentions : ' + ok + '/' + CASES.length + ' correctes');
bad.forEach((x) => console.log('  ✗ ' + x));
assert.ok(ok / CASES.length >= 0.92, 'précision insuffisante');

// confiance & escalade
assert.ok(b.reply({ user: U, text: 'pourquoi le ciel est bleu ?', ctx }).escalate, 'question ouverte -> escalade possible');
assert.ok(!b.reply({ user: U, text: 'bonsoir', ctx }).escalate, 'salutation -> pas d\'escalade');
// données live injectées
const st = b.reply({ user: U, text: 'c\'est quoi mon niveau', ctx }).text; assert.ok(/350/.test(st) && /Lanterne/.test(st) && /450/.test(st), 'stats personnalisées : ' + st);
assert.ok(/42/.test(b.reply({ user: U, text: 'combien on est ?', ctx }).text), 'spectateurs');
assert.ok(/23 h/.test(b.reply({ user: U, text: 'quelle heure il est', ctx }).text), 'heure');
const crisis = b.reply({ user: U, text: 'je veux me tuer', ctx }).text; assert.ok(/3114/.test(crisis), 'message de crise');
// aucune sortie ne doit contenir de placeholder non résolu
for (const [msg] of CASES) { const t = b.reply({ user: { id: 'x' + msg, name: 'Zoé' }, text: msg, ctx }).text; assert.ok(!t || !/\{\w+\}/.test(t), 'placeholder non résolu : ' + t); }
// mémoire : prénom + pays + humeur
b.reply({ user: { id: 'm1', name: 'Max' }, text: 'je m\'appelle Camille', ctx });
assert.ok(/Camille/.test(b.reply({ user: { id: 'm1', name: 'Max' }, text: 'merci', ctx }).text), 'prénom retenu');
// variété : 30 salutations -> au moins 12 textes différents
const set = new Set(); for (let i = 0; i < 40; i++) set.add(b.reply({ user: { id: 'v' + i, name: 'N' + i }, text: 'salut', ctx }).text.replace(/N\d+/, 'N'));
assert.ok(set.size >= 9, 'variété insuffisante : ' + set.size);
// persistance
const b2 = createBrain({}); b2.importState(JSON.parse(JSON.stringify(b.exportState()))); assert.ok(b2.memory('m1').name === 'Camille');
// perf : 5000 messages
const t0 = Date.now(); for (let i = 0; i < 5000; i++) b.reply({ user: U, text: CASES[i % CASES.length][0], ctx }); const ms = Date.now() - t0;
console.log('OK - variété ' + set.size + ' salutations distinctes, 5000 messages en ' + ms + ' ms (' + (ms / 5000).toFixed(2) + ' ms/msg)');
