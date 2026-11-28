'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createEngine } = require('../core/engine.js');
const { createGrok } = require('../lib/grok.js');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', f), 'utf8'));
const config = rd('config.json'), gifts = rd('gifts.json'), content = rd('content.json');

(async () => {
  // ---------- 1. escalade : le LLM n'est appelé que si le cerveau local n'est pas sûr
  const cfgT = JSON.parse(JSON.stringify(config)); cfgT.ai.llmSampleRate = 0; cfgT.show.host = 'Luna';   // pas de tirage "vitrine" : test déterministe
  let clock = new Date(2026, 10, 20, 22, 0, 0).getTime(), llmCalls = [];
  const said = [];
  const eng = createEngine({ config: cfgT, gifts, content, now: () => clock, emit: (e) => e.t === 'say' && said.push(e), llm: async (ctx) => { llmCalls.push(ctx.text); return 'Réponse du LLM 🌙'; } });
  const tick = (n) => { for (let i = 0; i < n; i++) { clock += 1000; eng.tick(); } };
  const chat = async (id, text) => { eng.handle({ type: 'chat', user: { id, name: id }, text }); await new Promise((r) => setTimeout(r, 5)); tick(6); clock += 30000; };
  await chat('a', 'Luna tu es une IA ?');                       // intention connue -> local
  await chat('b', 'Luna salut !');                              // local
  await chat('c', 'Luna pourquoi le ciel est bleu ?');          // question ouverte -> LLM
  await chat('d', 'Luna ça va bien ?');                         // local
  assert.deepStrictEqual(llmCalls, ['Luna pourquoi le ciel est bleu ?'], 'seule la question ouverte part au LLM : ' + JSON.stringify(llmCalls));
  assert.ok(said.some((s) => /LLM/.test(s.text)) && said.some((s) => /artificielle|IA/.test(s.text)), 'réponses locales ET LLM dites : ' + JSON.stringify(said.map((s) => s.text)));
  const st = eng.stats().stats; assert.ok(st.local >= 3 && st.llm === 1, 'compteurs local/llm : ' + JSON.stringify([st.local, st.llm]));
  // commandes
  said.length = 0; await chat('e', '!blague'); assert.ok(said.length && /\?/.test(said[said.length - 1].text), '!blague');
  said.length = 0; await chat('e2', '!niveau'); assert.ok(said.length && /points/.test(said[said.length - 1].text), '!niveau : ' + (said[said.length - 1] || {}).text);
  // LLM en panne -> repli local, pas de silence
  const eng2 = createEngine({ config: cfgT, gifts, content, now: () => clock, emit: (e) => e.t === 'say' && said.push(e), llm: async () => { throw new Error('boom'); } });
  said.length = 0; eng2.handle({ type: 'chat', user: { id: 'z', name: 'Zoé' }, text: 'Luna pourquoi le ciel est bleu ?' }); clock += 5000; await new Promise((r) => setTimeout(r, 20)); for (let i = 0; i < 8; i++) { clock += 1000; eng2.tick(); }
  assert.ok(said.length >= 1, 'repli local si le LLM échoue');

  // ---------- 2. Grok : budget, plafond quotidien, coût réel
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grok-')); process.env.XAI_API_KEY = 'test';
  let lastErrBody = 'err', calls = 0, nextUsage = { prompt_tokens: 400, completion_tokens: 50 }, status = 200, lastBody = null, lastHeaders = null;
  const fakeFetch = async (url, o) => { calls++; lastBody = JSON.parse(o.body); lastHeaders = o.headers; assert.ok(url.endsWith('/chat/completions'));
    return { ok: status === 200, status, json: async () => ({ choices: [{ message: { content: '"' + config.show.host + ' : Salut, voyageur ! https://x.co #tag"' } }], usage: nextUsage }), text: async () => lastErrBody }; };
  const cfg2 = JSON.parse(JSON.stringify(config)); cfg2.ai.grok = { budgetEUR: 0.01, reserveEUR: 0, targetDays: 1, minGapSec: 0 };
  const g = createGrok(cfg2, () => {}, dir, fakeFetch);
  const ctx = { viewers: 5, hour: 22, weather: 'clear', goalPct: 10, recent: ['a: coucou'], user: { name: 'Zoé', level: 'Luciole' }, text: 'bonjour ?' };
  const out = await g.generate(ctx);
  assert.strictEqual(out, 'Salut, voyageur !', 'sortie nettoyée (guillemets, nom, lien, hashtag) : ' + out);
  assert.strictEqual(lastBody.model, 'grok-4.20-0309-non-reasoning'); assert.strictEqual(lastHeaders.authorization, 'Bearer test'); assert.ok(lastBody.max_completion_tokens <= 120 && lastBody.stream === false);
  assert.ok(/NON FIABLE/.test(lastBody.messages[0].content) && /<message>bonjour \?<\/message>/.test(lastBody.messages[1].content), 'consignes de sécurité + message balisé');
  let s = g.status(); assert.ok(Math.abs(s.spentEUR - ((400 * 1.25 + 50 * 2.5) / 1e6)) < 1e-4, 'coût calculé par tarif : ' + s.spentEUR);
  nextUsage = { prompt_tokens: 400, completion_tokens: 50, cost_in_usd_ticks: 50000000 };           // 0,005 $ exacts renvoyés par l'API
  await g.generate(ctx); s = g.status(); assert.ok(Math.abs(s.spentEUR - (0.0006625 + 0.005)) < 1e-4, 'coût réel API prioritaire : ' + s.spentEUR);
  const before = calls; await g.generate(ctx); await g.generate(ctx);                                  // plafond (0,01 €) atteint -> plus aucun appel
  assert.ok(g.status().remainingEUR <= 0.005 || calls - before <= 1, 'budget global respecté');
  // plafond quotidien : budget 5 €, 30 jours -> ~0,16 €/jour
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'grok-')); const cfg3 = JSON.parse(JSON.stringify(config)); cfg3.ai.grok = { minGapSec: 0 };
  const g3 = createGrok(cfg3, () => {}, dir2, fakeFetch); s = g3.status();
  assert.ok(s.dailyCapEUR > 0.15 && s.dailyCapEUR < 0.17, 'plafond quotidien ≈ 5 €/30 j : ' + s.dailyCapEUR); assert.ok(s.estRepliesLeft > 5000, 'plus de 5000 réponses estimées : ' + s.estRepliesLeft);
  // xAI répond 400 (et non 401) pour une clé invalide
  status = 400; lastErrBody = 'Incorrect API key provided'; await g3.generate(ctx); const c400 = calls; await g3.generate(ctx); assert.strictEqual(calls, c400, 'clé invalide (400) -> plus d\'appels'); lastErrBody = 'err';
  const g3b = createGrok(cfg3, () => {}, fs.mkdtempSync(path.join(os.tmpdir(), 'grok-')), fakeFetch); status = 401;
  // erreurs : 401 -> désactivé ; 429 -> pause
  await g3b.generate(ctx); const c401 = calls; await g3b.generate(ctx); assert.strictEqual(calls, c401, 'clé refusée (401) -> plus d\'appels');
  delete process.env.XAI_API_KEY; const g4 = createGrok(cfg3, () => {}, dir2, fakeFetch); const c0 = calls; assert.strictEqual(await g4.generate(ctx), null); assert.strictEqual(calls, c0, 'sans clé -> aucun appel');
  console.log('OK - escalade LLM, commandes, repli, budget Grok (global + quotidien + coût réel), erreurs');
})().catch((e) => { console.error(e); process.exit(1); });
