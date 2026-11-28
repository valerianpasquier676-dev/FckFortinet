'use strict';
// Hôte IA : réponses courtes de "Luna" via l'API Claude (SDK officiel @anthropic-ai/sdk, dépendance optionnelle).
// Sans clé / sans SDK / budget épuisé -> retourne null et le moteur utilise ses réponses locales.
const { buildSystem, buildUser, clean: cleanText } = require('./prompt.js');
function createLLM(cfg, log) {
  const ai = cfg.ai || {};
  const host = (cfg.show && cfg.show.host) || 'Luna';
  let client = null;
  let ready = false;
  let useFallbacks = true;
  let day = '';
  let used = 0;
  let consecutiveFails = 0;
  let disabledUntil = 0;
  let fatal = '';
  const st = { mode: 'local', model: ai.model, callsToday: 0, errors: 0, lastError: '', lastReply: '' };

  async function init() {
    if (!ai.enabled) { st.mode = 'local (ai.enabled=false)'; return; }
    try {
      const mod = await import('@anthropic-ai/sdk');
      const Anthropic = mod.default || mod.Anthropic;
      client = new Anthropic();
      ready = true;
      st.mode = 'claude';
      log('[ia] SDK Claude chargé, modèle ' + ai.model);
    } catch (e) {
      st.mode = 'local (SDK/clé absent: ' + String(e.message).slice(0, 80) + ')';
      log('[ia] mode local : ' + st.mode);
    }
  }

  const system = buildSystem(cfg);
  const userPrompt = (ctx) => buildUser(cfg, ctx);
  const clean = (t) => cleanText(cfg, t);

  async function request(ctx) {
    const params = {
      model: ai.model || 'claude-opus-5-5',
      max_tokens: 1024,
      output_config: { effort: ai.effort || 'low' },
      system,
      messages: [{ role: 'user', content: userPrompt(ctx) }],
    };
    if (useFallbacks) { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }
    return client.beta.messages.create(params);
  }

  async function generate(ctx) {
    if (!ready || fatal) return null;
    const t = Date.now();
    if (t < disabledUntil) return null;
    const today = new Date().toDateString();
    if (today !== day) { day = today; used = 0; }
    if (used >= (ai.maxPerDay || 800)) return null;
    used++; st.callsToday = used;
    try {
      let res;
      try { res = await request(ctx); }
      catch (e) {
        if (useFallbacks && e && e.status === 400 && /fallback|beta/i.test(String(e.message))) { useFallbacks = false; log('[ia] fallbacks non acceptés, je réessaie sans'); res = await request(ctx); }
        else throw e;
      }
      consecutiveFails = 0;
      if (res.stop_reason === 'refusal') return null;
      const text = (res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
      const out = clean(text);
      if (out) st.lastReply = out;
      return out || null;
    } catch (e) {
      st.errors++; st.lastError = String(e && e.message || e).slice(0, 160);
      consecutiveFails++;
      if (/Could not resolve authentication|apiKey|authToken/i.test(st.lastError) && !(e && e.status)) { fatal = 'nokey'; st.mode = 'local (pas de clé ANTHROPIC_API_KEY)'; log('[ia] pas de clé API -> réponses locales (définis ANTHROPIC_API_KEY pour activer Claude)'); }
      else if (e && (e.status === 401 || e.status === 403)) { fatal = 'auth'; st.mode = 'local (clé API refusée)'; log('[ia] clé API refusée -> mode local jusqu\'au redémarrage'); }
      else if (consecutiveFails >= 3) { disabledUntil = Date.now() + 5 * 60000; consecutiveFails = 0; log('[ia] 3 échecs de suite, pause 5 min : ' + st.lastError); }
      return null;
    }
  }
  return { init, generate, status: () => Object.assign({}, st, { callsToday: used, maxPerDay: ai.maxPerDay }) };
}
module.exports = { createLLM };
