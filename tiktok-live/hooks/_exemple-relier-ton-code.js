'use strict';
/* ============================================================================
 * EXEMPLE DE HOOK (désactivé : le fichier commence par "_").
 * Copie-le sans le "_" (ex: mon-hook.js) et il est chargé au démarrage.
 *
 * Un hook = du code à toi qui réagit au live. Il reçoit :
 *   onAction(action, api)  : cadeau / partage / abonnement / couronne / fête des lanternes
 *   onEvent(event, api)    : TOUT ce qui part vers l'overlay (chat, like, say, quiz, top...)
 *
 * api : { say(texte), fx(effet, {text,user}), scene({weather,fire,aurora}), addPoints(userId, n),
 *         post(url, objet)  -> POST JSON, log(...), config, status() }
 * ========================================================================== */
module.exports = {
  name: 'exemple',

  onAction(a, api) {
    if (a.kind === 'gift') {
      // 1) Un cadeau précis déclenche du code à toi :
      if (a.gift.name === 'Rose') {
        // api.post('http://192.168.1.50:5000/led', { color: 'pink', seconds: 5 }); // ex: lumière connectée, Raspberry Pi...
      }
      // 2) Un gros cadeau change l'ambiance du lac et fait parler l'hôte :
      if (a.total >= 1000) {
        api.scene({ aurora: true, weather: 'clear' });
        api.say('Merci ' + a.user.name + ' ! Le ciel est à toi pendant quelques minutes.');
      }
    }
    if (a.kind === 'crown') api.log('Nouveau roi du lac : ' + a.user.name);
  },

  onEvent(ev, api) {
    // Exemple : si quelqu'un écrit "!blague", l'hôte réagit (ici juste un log)
    if (ev.t === 'chat' && /^!blague/i.test(ev.text)) api.log('blague demandée par ' + ev.user.name);
  },
};
