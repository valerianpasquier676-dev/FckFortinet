'use strict';
// Hôte IA via l'API Grok (xAI) - compatible OpenAI, appelée avec fetch (aucune dépendance).
// Conçu pour un petit budget : modèle sans raisonnement, réponses plafonnées, coût réel suivi (usage.cost_in_usd_ticks),
// plafond global (budgetEUR) + plafond QUOTIDIEN calculé pour que le budget dure `targetDays` jours.
const fs = require('fs');
const path = require('path');
const { buildSystem, buildUser, clean } = require('./prompt.js');

function createGrok(cfg, log, dataDir, fetchImpl) {
  const g = Object.assign({
    model: 'grok-4.20-0309-non-reasoning', budgetEUR: 5, eurPerUsd: 1, reserveEUR: 0.25, targetDays: 30, maxOutputTokens: 120,
    priceInPerM: 1.25, priceCachedPerM: 0.2, priceOutPerM: 2.5, minGapSec: 15, timeoutSec: 10, baseUrl: 'https://api.x.ai/v1',
  }, (cfg.ai && cfg.ai.grok) || {});
  const doFetch = fetchImpl || ((...a) => fetch(...a));
  const key = () => process.env.XAI_API_KEY || '';
  const file = path.join(dataDir, 'budget.json');
  const toUSD = (eur) => eur / g.eurPerUsd;
  const toEUR = (usd) => usd * g.eurPerUsd;
  let S = { spentUSD: 0, calls: 0, startedAt: Date.now(), dayId: '', daySpentUSD: 0, dayCalls: 0, daySpentAtStart: 0, lastCostUSD: 0, errors: 0 };
  try { S = Object.assign(S, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { /* première fois */ }
  let lastCallAt = 0, fatal = '', pausedUntil = 0, fails = 0, lastError = '', lastReply = '', saveT = 0;

  function save(force) {
    const t = Date.now(); if (!force && t - saveT < 5000) return; saveT = t;
    try { fs.writeFileSync(file + '.tmp', JSON.stringify(S)); fs.renameSync(file + '.tmp', file); } catch (e) { /* ignore */ }
  }
  function rollDay() {
    const id = new Date().toISOString().slice(0, 10);
    if (S.dayId !== id) { S.dayId = id; S.daySpentUSD = 0; S.dayCalls = 0; S.daySpentAtStart = S.spentUSD; }
  }
  const budgetUSD = () => toUSD(g.budgetEUR);
  const reserveUSD = () => toUSD(g.reserveEUR);
  const remainingUSD = () => Math.max(0, budgetUSD() - reserveUSD() - S.spentUSD);
  function dailyCapUSD() {
    const daysElapsed = (Date.now() - S.startedAt) / 86400000;
    const daysLeft = Math.max(1, g.targetDays - daysElapsed);
    return Math.max(0.01, (budgetUSD() - reserveUSD() - S.daySpentAtStart) / daysLeft);
  }
  function costOf(usage) {
    if (!usage) return 0.0008;
    if (typeof usage.cost_in_usd_ticks === 'number') return usage.cost_in_usd_ticks / 1e10;
    const cached = (usage.prompt_tokens_details && usage.prompt_tokens_details.cached_tokens) || 0;
    const inTok = Math.max(0, (usage.prompt_tokens || 0) - cached);
    const out = (usage.completion_tokens || 0) + ((usage.completion_tokens_details && usage.completion_tokens_details.reasoning_tokens) || 0);
    return (inTok * g.priceInPerM + cached * g.priceCachedPerM + out * g.priceOutPerM) / 1e6;
  }

  async function generate(ctx) {
    if (!key() || fatal) return null;
    const t = Date.now();
    if (t < pausedUntil || t - lastCallAt < g.minGapSec * 1000) return null;
    rollDay();
    if (remainingUSD() <= 0.003) { if (!fatal) { fatal = 'budget'; log('[grok] budget épuisé (' + g.budgetEUR + ' €) -> réponses locales uniquement'); } return null; }
    if (S.daySpentUSD >= dailyCapUSD()) return null;
    lastCallAt = t;
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), g.timeoutSec * 1000);
    try {
      const res = await doFetch(g.baseUrl + '/chat/completions', {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key() },
        body: JSON.stringify({ model: g.model, stream: false, temperature: 0.8, max_completion_tokens: g.maxOutputTokens, messages: [{ role: 'system', content: buildSystem(cfg) }, { role: 'user', content: buildUser(cfg, ctx) }] }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const err = new Error('HTTP ' + res.status + ' ' + body.slice(0, 120)); err.status = res.status; throw err;
      }
      const data = await res.json();
      const cost = costOf(data.usage);
      S.spentUSD += cost; S.daySpentUSD += cost; S.calls++; S.dayCalls++; S.lastCostUSD = cost; fails = 0; save(false);
      const msg = data.choices && data.choices[0] && data.choices[0].message;
      const out = clean(cfg, msg && msg.content);
      if (out) lastReply = out;
      return out || null;
    } catch (e) {
      S.errors++; lastError = String(e && e.message || e).slice(0, 160); fails++;
      if (e && (e.status === 401 || e.status === 403 || (e.status === 400 && /api key|authorization|credentials/i.test(lastError)))) { fatal = 'auth'; log('[grok] clé XAI_API_KEY refusée -> réponses locales'); }
      else if (e && e.status === 402) { fatal = 'credits'; log('[grok] crédits insuffisants -> réponses locales'); }
      else if (e && e.status === 429) pausedUntil = Date.now() + 5 * 60000;
      else if (fails >= 3) { pausedUntil = Date.now() + 5 * 60000; fails = 0; log('[grok] 3 échecs de suite, pause 5 min : ' + lastError); }
      return null;
    } finally { clearTimeout(to); }
  }

  function status() {
    rollDay();
    const avg = S.calls ? S.spentUSD / S.calls : 0.0006;
    return {
      provider: 'grok', mode: key() ? (fatal ? 'local (' + fatal + ')' : 'grok') : 'local (pas de XAI_API_KEY)', model: g.model,
      budgetEUR: g.budgetEUR, spentEUR: +toEUR(S.spentUSD).toFixed(4), remainingEUR: +toEUR(remainingUSD()).toFixed(3),
      calls: S.calls, callsToday: S.dayCalls, dailyCapEUR: +toEUR(dailyCapUSD()).toFixed(3), spentTodayEUR: +toEUR(S.daySpentUSD).toFixed(4),
      avgCostEUR: +toEUR(avg).toFixed(5), estRepliesLeft: Math.floor(remainingUSD() / avg), errors: S.errors, lastError, lastReply,
    };
  }
  return { init: async () => { rollDay(); log('[ia] Grok ' + (key() ? 'prêt' : 'sans clé') + ' · modèle ' + g.model + ' · budget ' + g.budgetEUR + ' € (' + status().estRepliesLeft + ' réponses estimées)'); }, generate, status, flush: () => save(true) };
}
module.exports = { createGrok };
