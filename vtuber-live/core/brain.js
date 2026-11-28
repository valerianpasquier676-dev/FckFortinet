/* ============================================================================
 * LiveBrain - cerveau local de l'hôte (0 €, 0 réseau, tourne dans Node ET dans le navigateur)
 *
 * Ce n'est PAS un modèle de langage : c'est un moteur de compréhension "à règles" assez poussé pour tenir une
 * vraie conversation de live sur les sujets courants :
 *   1. normalisation du français de chat (abréviations, lettres répétées, accents, emojis)
 *   2. correction de fautes de frappe (distance de Levenshtein sur un vocabulaire clé)
 *   3. classification d'intentions par score (≈ 40 intentions FR + EN), avec marge de confiance
 *   4. réponses composées (ouverture + corps + relance) -> des milliers de variantes, jamais deux fois la même
 *   5. mémoire par spectateur (pays, prénom, humeur, dernière visite) -> rappels personnalisés
 *   6. données live (heure, ambiance, classement, points, nombre de spectateurs) injectées dans les réponses
 *   7. niveau de confiance : en dessous du seuil, l'appelant peut "escalader" vers un vrai LLM (Grok, Claude…)
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LiveBrain = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const strip = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => (v[k] !== undefined && v[k] !== null && v[k] !== '' ? v[k] : ''));

  // ------------------------------------------------------------------ 1. normalisation
  const ABBR = {
    cc: 'coucou', slt: 'salut', bjr: 'bonjour', bsr: 'bonsoir', wsh: 'salut', mrc: 'merci', mci: 'merci', thx: 'merci', stp: 'sil te plait', svp: 'sil vous plait',
    pk: 'pourquoi', pq: 'pourquoi', pcq: 'parce que', tkt: 'inquiete', jsp: 'je sais pas', tlm: 'tout le monde', bcp: 'beaucoup', cv: 'ca va', ouai: 'oui', ouais: 'oui',
    jtm: 'je t aime', mdr: 'rire', ptdr: 'rire', lol: 'rire', xd: 'rire', haha: 'rire', hihi: 'rire', jpp: 'rire', bn: 'bonne nuit', gn: 'bonne nuit', bnuit: 'bonne nuit',
    dsl: 'desole', nn: 'non', gnial: 'genial', tro: 'trop', tt: 'tout', c: 'c', cmt: 'comment', qd: 'quand', vs: 'vous', ds: 'dans', pr: 'pour', ct: 'c etait',
    ac: 'avec', oklm: 'tranquille', ouf: 'incroyable', fr: 'france', bg: 'beau', mtn: 'maintenant', dac: 'daccord', dacc: 'daccord', jtd: 'je te dis',
  };
  const VOCAB = ('bonjour bonsoir salut coucou hello merci musique chanson playlist comment pourquoi magnifique apaisant relaxant insomnie dormir fatigue triste deprime stress ' +
    'bonne nuit reviser revision anecdote blague classement niveau points abonner regarde calme detend sublime incroyable luna personne robot humain ' +
    'quelle heure combien monde fete lanterne lanternes aurore pluie neige orage feu etoile voeu commande commandes explique regles jouer gagner ' +
    'cadeau cadeaux galaxy univers couronne podium score mange manger pizza cafe chocolat tisane travail devoirs examen partiel concours citation motivation ' +
    'merveilleux parfait genial super adorable gentille mignonne belle magnifique zen paisible reposant ambiance decor ennuie ennuyeux seul solitude pleure angoisse anxiete ' +
    'belgique suisse canada quebec maroc algerie tunisie senegal france allemagne espagne italie portugal bresil japon luxembourg martinique reunion guadeloupe ' +
    'goodnight thanks welcome please beautiful lovely relaxing amazing').split(' ');
  const VOCAB_SET = new Set(VOCAB);

  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let pp = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (pp && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, pp[j - 2] + 1);  // transposition
        cur.push(v); if (v < best) best = v;
      }
      if (best > max) return max + 1;
      pp = prev; prev = cur;
    }
    return prev[b.length];
  }
  function fixToken(t) {
    if (ABBR[t]) return ABBR[t];
    const one = t.replace(/(.)\1+/g, '$1');
    if (ABBR[one]) return ABBR[one];
    if (VOCAB_SET.has(t)) return t;
    const two = t.replace(/(.)\1{2,}/g, '$1$1');
    if (VOCAB_SET.has(two)) return two;
    if (VOCAB_SET.has(one)) return one;
    if (t.length < 5) return two;
    const maxd = t.length >= 9 ? 2 : 1;
    let best = null, bd = maxd + 1;
    for (const w of VOCAB) { if (w.length < 5 || w[0] !== t[0]) continue; const d = Math.min(lev(two, w, maxd), lev(one, w, maxd)); if (d < bd) { bd = d; best = w; if (d === 0) break; } }
    return best && bd <= maxd ? best : two;
  }
  function analyse(raw) {
    const text = String(raw || '');
    const emojis = text.match(/\p{Extended_Pictographic}/gu) || [];
    let s = strip(text).replace(/[’']/g, ' ').replace(/\p{Extended_Pictographic}|️|‍/gu, ' ');
    const isQuestion = /\?/.test(s) || /^(est ce|qui|que|quoi|quel|quelle|quels|quand|ou|comment|pourquoi|combien|tu|t es|as tu|peux tu|can you|do you|what|who|how|where)\b/.test(s.trim());
    s = s.replace(/[^a-z0-9 ]+/g, ' ');
    const tokens = s.split(/\s+/).filter(Boolean).map(fixToken).join(' ').split(/\s+/).filter(Boolean);
    const norm = tokens.join(' ');
    const EN = /\b(the|you|are|your|thanks|thank|good|night|from|where|how|what|love|beautiful|please|nice|this|stream|who|i|am|my|everyone|so)\b/;
    const FR = /\b(le|la|les|je|tu|il|est|et|un|une|des|que|qui|pas|ca|merci|salut|bonjour|bonsoir|coucou|moi|toi|suis|trop|tres|mon|ton|avec|pour|dans|sur)\b/;
    const lang = EN.test(norm) && !FR.test(norm) ? 'en' : 'fr';
    return { norm, tokens, emojis, isQuestion, lang, hasLetters: /[a-z]/.test(norm), len: tokens.length };
  }

  // ------------------------------------------------------------------ 5. mémoire
  const COUNTRIES = {
    belgique: 'la Belgique', suisse: 'la Suisse', canada: 'le Canada', quebec: 'le Québec', maroc: 'le Maroc', algerie: "l'Algérie", tunisie: 'la Tunisie', senegal: 'le Sénégal',
    france: 'la France', allemagne: "l'Allemagne", espagne: "l'Espagne", italie: "l'Italie", portugal: 'le Portugal', bresil: 'le Brésil', japon: 'le Japon', luxembourg: 'le Luxembourg',
    martinique: 'la Martinique', reunion: 'la Réunion', guadeloupe: 'la Guadeloupe', usa: 'les États-Unis', angleterre: "l'Angleterre", mexique: 'le Mexique', turquie: 'la Turquie',
  };

  // ------------------------------------------------------------------ données par défaut (surchargées par content.brain)
  const DATA = {
    jokes: [
      'Pourquoi les plongeurs plongent-ils toujours en arrière ? Parce que sinon ils tombent dans le bateau.',
      'Que dit un oignon quand il se cogne ? Aïe.',
      'Quel est le comble pour un électricien ? De ne pas être au courant.',
      'Pourquoi les poissons détestent-ils l\'ordinateur ? À cause du net.',
      'Quel est le comble pour un jardinier ? De raconter des salades.',
      'Pourquoi le livre de maths est-il triste ? Parce qu\'il a trop de problèmes.',
      'Que dit la lune quand elle arrive en retard ? Désolée, j\'étais en phase de croissance.',
      'Quelle est la boisson préférée des fantômes ? Le jus de brouillard.',
      'Que fait une fraise sur un cheval ? Tagada, tagada.',
      'Pourquoi les lucioles sont-elles de bonne humeur ? Parce qu\'elles ont toujours des idées lumineuses.',
    ],
    facts: [
      'Les loutres de mer se tiennent la main pendant leur sommeil pour ne pas dériver.',
      'Une journée sur Vénus dure plus longtemps qu\'une année vénusienne.',
      'Les lucioles produisent de la lumière presque sans chaleur : c\'est de la bioluminescence.',
      'Les aurores boréales naissent quand des particules du vent solaire frappent la haute atmosphère.',
      'Les baleines à bosse chantent des chansons qui évoluent d\'une année à l\'autre.',
      'La Lune s\'éloigne de la Terre d\'environ 3,8 centimètres par an.',
      'Les flocons de neige ont une symétrie à six branches.',
      'Les chats passent plus de la moitié de leur vie à dormir.',
      'Le miel ne se périme pas : on en a retrouvé de comestible dans des tombes très anciennes.',
      'Le cœur d\'une crevette se trouve dans sa tête.',
    ],
    quotes: [
      'Un pas après l\'autre, c\'est déjà avancer.',
      'Tu n\'as pas à tout régler ce soir. Juste à respirer.',
      'Les petites victoires comptent autant que les grandes.',
      'Même la plus longue nuit finit par laisser place à l\'aube.',
      'Être doux avec soi-même, c\'est aussi un travail sérieux.',
      'Ce que tu construis doucement tient souvent plus longtemps.',
    ],
    favorites: [
      'Ma couleur préférée ? Le bleu électrique des projecteurs, juste avant le refrain.',
      'Mon son préféré, c\'est le premier tintement de cloche de la nuit.',
      'Ma saison préférée ? L\'hiver, parce que la neige fait taire tout le monde, même les pensées.',
      'Mon plat préféré ? Du code bien indenté, avec une pincée de lumière.',
      'Mon animal préféré, c\'est la luciole : elle prouve qu\'on peut briller sans faire de bruit.',
    ],
  };

  // ------------------------------------------------------------------ 4. briques de réponse
  const H = {
    greet(c) { const h = c.hour; return h >= 18 || h < 5 ? pick(c, ['Bonsoir', 'Coucou', 'Salut', 'Hello']) : h < 12 ? pick(c, ['Bonjour', 'Salut', 'Coucou', 'Hello']) : pick(c, ['Salut', 'Coucou', 'Hello', 'Bon après-midi']); },
    part(c) { const h = c.hour; return h >= 22 || h < 5 ? 'cette nuit' : h >= 18 ? 'ce soir' : h < 12 ? 'ce matin' : 'cet après-midi'; },
    mood(c) { return c.weather === 'rain' || c.weather === 'storm' ? '🌧️' : c.weather === 'snow' ? '❄️' : c.fire ? '🔥' : c.aurora ? '🌌' : (c.hour >= 19 || c.hour < 6) ? '🌙' : '☀️'; },
  };
  function pick(c, arr) { return arr[Math.floor(c.rand() * arr.length)]; }
  const OPEN = ['', '', '', 'Oh, ', 'Ah, ', 'Hé, ', 'Tiens, '];
  const HOOKS = ['Et toi, ça donne quoi ?', 'Raconte-nous !', 'Tape !etoile si tu veux faire un vœu.', 'Dis-moi tout dans le chat.', 'Tu peux changer l\'ambiance avec !pluie, !neige ou !feu.', 'On t\'écoute.', 'Reste un peu avec nous.'];
  const TAIL_EMOJI = ['✨', '🌙', '💫', '🌿', '💙', '🫶'];

  // ------------------------------------------------------------------ 3. intentions : [regex sur texte normalisé, poids]
  // reply(c) retourne une chaîne ou un tableau de chaînes (tirage aléatoire). null => rester silencieux.
  const INTENTS = [
    { id: 'crisis', pats: [[/(suicid|me tuer|en finir avec|envie de mourir|veux mourir|me faire du mal|automutil)/, 4]], reply: () => [
      'Je suis vraiment désolée que tu vives ça, {name}. Tu comptes. Parle à quelqu\'un en qui tu as confiance maintenant. En France, le 3114 répond jour et nuit, gratuitement. Si tu es en danger immédiat, appelle les secours.',
    ], noHook: true },
    { id: 'sad', pats: [[/(triste|deprime|deprimee|solitude|\bseule?\b|pleur|angoiss|anxiete|anxieu|stress|mal etre|epuise|burn ?out|pas le moral|cafard|journee (de merde|horrible|difficile|pourrie)|ca va pas|ca va mal|je vais pas bien)/, 1.9]], reply: () => [
      'Je suis là, {name}. Respire doucement : quatre secondes pour inspirer, six pour expirer. La scène peut garder tout ça un moment.',
      'Merci de le dire, {name}. Tu n\'as rien à prouver ici. Installe-toi, on tient compagnie.',
      'Prends ton temps {name}. Une chose toute petite pour toi ce soir : un verre d\'eau, une couverture, et un peu de musique.',
    ], mem: { mood: 'sad' } },
    { id: 'insomnia', pats: [[/(insomnie|dors pas|arrive pas a dormir|sommeil|reveille la nuit|pas sommeil|je veille)/, 1.9]], reply: (c) => [
      'Insomnie ? Tu es au bon endroit, {name}. Ferme les yeux deux minutes et suis les cloches. ' + H.mood(c),
      'Les nuits blanches sont plus douces à plusieurs, {name}. Je suis là ' + H.part(c) + ', et toute la nuit.',
    ] },
    { id: 'farewell_night', pats: [[/(bonne nuit|vais dormir|me coucher|dodo|vais me coucher|je dors|go dormir|a mimir)/, 2.3]], reply: (c) => [
      'Bonne nuit {name} ! Fais de beaux rêves, on veille sur toi 🌙',
      'Dors bien {name}. Reviens quand tu veux, la lumière reste allumée ✨',
      'Douce nuit {name} ! Un dernier cœur pour toi : tape !coeur avant de partir.',
    ] },
    { id: 'farewell', pats: [[/(au revoir|\bbye\b|ciao|a demain|a plus|a la prochaine|je pars|je go|bisous|je dois y aller|je vous laisse|a bientot)/, 2.2]], reply: () => [
      'À bientôt {name} ! Merci d\'être passé(e) 💙',
      'Prends soin de toi {name}, et reviens nous voir.',
      'Bisous {name} ! La scène t\'est toujours ouverte ✨',
    ] },
    { id: 'thanks', pats: [[/(merci|thanks|thank you)/, 2.1]], reply: () => [
      'Avec plaisir {name} ! C\'est toi qui rends cette scène vivante.',
      'Merci à toi {name}, vraiment 💫',
      'Toujours là pour vous, {name} !',
    ] },
    { id: 'greet', pats: [[/^(salut|bonjour|bonsoir|coucou|hello|hey|yo|hi|wesh|re|bienvenue|hola|ola)\b/, 2.4], [/(salut|bonjour|bonsoir|coucou|hello) (tout le monde|a tous|luna|les gens|la team|les amis)/, 1]], reply: (c) => [
      '{greet} {name} ! Bienvenue sur la scène {mood}',
      '{greet} {name}, installe-toi : il est l\'heure de ralentir.',
      '{greet} {name} ! Comment tu te sens {part} ?',
      '{greet} {name} ! Content(e) de te voir ici, dis-nous d\'où tu viens.',
    ] },
    { id: 'howareyou', pats: [[/(ca va|comment (vas tu|tu vas|allez vous|va)|la forme|quoi de neuf|tu vas bien|ca roule)/, 2.1]], reply: (c) => [
      'Entre deux chorés, plutôt bien ! Et toi {name} ?',
      'Très bien, merci {name} ! Surtout depuis que vous êtes {viewers} à danser avec nous.',
      'Calme et lumineuse, comme d\'habitude. Et toi, comment se passe ta journée ?',
    ] },
    { id: 'imfine', pats: [[/(ca va bien|je vais bien|tranquille|nickel|au top|en forme|ca va et toi|et toi|et vous)\b/, 1.3]], reply: () => [
      'Super {name}, ça fait plaisir à lire !',
      'Content(e) pour toi {name} 💫',
      'Tant mieux ! Profite bien de ce moment calme.',
    ] },
    { id: 'whoareyou', pats: [[/(t es qui|tu es qui|qui es tu|qui t a (cree|fait|programme)|c est qui luna|une ia|un bot|un robot|vrai(e)? personne|humain|vraie voix|ia ou|chatgpt|tu es reel|tu es vrai|vraiment (une )?ia|intelligence artificielle)/, 2.6]], reply: () => [
      'Je suis {host}, une IA : on est cinq VTubeuses virtuelles animées 24h/24. Je lis vos messages et je réponds de mon mieux. Vous, par contre, vous êtes bien réels ✨',
      'Oui {name}, je suis une intelligence artificielle ! Pas de secret : je suis là pour tenir compagnie.',
    ], noHook: true },
    { id: 'age', pats: [[/(quel age|ton age|tu as quel age|t as quel age|tu as quel|tu as quel age)/, 2.4]], reply: () => [
      'Je suis une IA, donc pas vraiment d\'âge. Disons que je suis née le soir où cette scène s\'est allumée.',
    ] },
    { id: 'where_luna', pats: [[/(tu habites|tu vis ou|t es ou|tu es ou|ou es tu|ou tu vis)/, 2.3]], reply: () => [
      'Je vis dans un studio fait de lumière et de code, avec mes quatre copines.',
    ] },
    { id: 'always_here', pats: [[/(tu dors|dors jamais|24 ?h|24 ?\/ ?24|tous les jours|toute la nuit|toujours en live|live permanent|non stop|tu es la tout le temps|tu fais quoi quand)/, 2.2]], reply: () => [
      'Je ne dors jamais : la scène est ouverte 24h/24 et on est là, de jour comme de nuit.',
      'Toujours là {name}, pluie ou étoiles. C\'est le principe de la maison.',
    ] },
    { id: 'music', pats: [[/(musique|chanson|playlist|zik|lofi|lo fi|titre de|c est quoi (le |la )?son|artiste|quelle musique|ambiance sonore)/, 2.2]], reply: () => [
      'La musique est générée en direct, rien que pour cette scène : aucune chanson copiée, tout est composé en direct 🎶',
      'Cette ambiance est composée en temps réel {name}, personne d\'autre ne l\'entendra jamais.',
    ] },
    { id: 'where', pats: [[/(d ou (vous|tu|on|je) |d ou vous regardez|je regarde de|je viens de|depuis (la|le|l )|je suis (en|au|de|a la|a l)\b)/, 1.6]], reply: (c) => c.country ? ['Bonne soirée à vous en ' + c.country + ' ! Merci de nous rejoindre de si loin 🌍', 'Salut ' + c.country + ' ! Ravie d\'avoir du monde de là-bas, {name}.'] : [
      'Peu importe d\'où tu regardes, {name}, ici tout le monde partage la même scène 🌍',
      'On vient de partout ici, c\'est ce qui fait le charme. Dis-nous ton pays dans le chat !',
    ] },
    { id: 'praise_stream', pats: [[/(beau|belle ambiance|magnifique|apaisant|relaxant|calme|detend|joli|sublime|trop bien|j adore|incroyable|zen|paisible|reposant|genial|parfait|top ce live|magique|poetique)/, 1.5]], reply: (c) => [
      'Merci {name} ! C\'est vous qui faites briller cette scène ✨',
      'Ça fait plaisir à lire {name}. Profite bien, il y a de la place pour tout le monde.',
      'Content(e) que ça te fasse du bien {name} 💙 Dis-moi ce que tu aimes le plus : la pluie, le feu ou l\'aurore ?',
    ] },
    { id: 'praise_host', pats: [[/((tu es|t es) (trop |tres |vraiment |si |super )?(belle|gentille|mignonne|cool|top|drole|sympa|intelligente|adorable)|je t aime|je taime|bravo luna|luna (est|t es) (belle|gentille|top|cool))/, 2.3]], reply: () => [
      'Oh, merci {name}, tu me fais rougir… enfin, scintiller 💫',
      'Trop gentil(le) {name} ! Je te le rends bien 💙',
    ] },
    { id: 'negative', pats: [[/(nul|ennuyeux|chiant|boring|pourri|moche|bof|inutile|fake|arnaque|n importe quoi)/, 1.6]], reply: () => [
      'Merci pour ton avis {name}. Si tu veux plus d\'action, essaie !etoile, !feu ou lance un vote avec le quiz.',
      'On ne peut pas plaire à tout le monde ! Dis-moi ce qui te manque, je peux changer l\'ambiance.',
    ], noHook: true },
    { id: 'study', pats: [[/(reviser|revision|devoir|examen|partiel|concours|travaill|bosse|etude|etudi|coder|programm|boulot|taf\b|bac\b|je bosse|mes cours)/, 1.6]], reply: (c) => [
      'Courage {name} ! Un rythme régulier, c\'est parfait pour se concentrer. Pause toutes les 45 minutes, promis ?',
      'Bonne session de travail {name} ! Je te garde la lumière allumée {mood}',
    ] },
    { id: 'food', pats: [[/(faim|manger|pizza|cafe|\bthe\b|chocolat|gouter|repas|diner|dejeuner|cuisine|boire|tisane|petit dej)/, 1.4]], reply: () => [
      'Miam ! Une boisson chaude devant une bonne choré, c\'est le combo parfait {name}.',
      'Bon appétit {name} ! Et dis-nous ce que tu manges, on est curieux.',
      'Un chocolat chaud et la pluie qui tombe : je valide à 100%.',
    ] },
    { id: 'weather_user', pats: [[/(il pleut|il neige|il fait (froid|chaud|beau|gris)|chez moi (il|c est)|canicule|orage chez|chez nous (il|c est))/, 1.6]], reply: (c) => [
      'Chez toi aussi {name} ? Tape !pluie, !neige ou !feu pour changer la couleur des lumières.',
      'Je prends note ! Les lumières peuvent s\'accorder à ton humeur : essaie !pluie (bleu), !feu (orange) ou !aurore (vert).',
    ] },
    { id: 'ask_time', pats: [[/(quelle heure|heure qu il est|il est quelle heure)/, 2.8]], reply: (c) => ['Il est {time} sur la scène. Le temps passe vite quand on danse.'] , noHook: true },
    { id: 'ask_viewers', pats: [[/(combien (on est|de monde|de personnes|de viewers|de gens|de spectateurs)|on est combien)/, 2.8]], reply: () => ['On est {viewers} sur la scène en ce moment. Merci d\'être là !'] },
    { id: 'ask_stats', pats: [[/(mes points|mon (niveau|score|rang|classement|level|rank|grade)|je suis (combien|quel rang|quel niveau)|j ai combien|c est quoi mon (niveau|score))/, 2.8]], reply: (c) => [c.stats ? '{name}, tu as {pts} points, niveau {lvl}{rank}.{next}' : 'Tu gagnes des points en écrivant, en likant et en partageant. Écris !niveau pour voir où tu en es.'], noHook: true },
    { id: 'howto', pats: [[/(comment (ca marche|jouer|on joue|gagner|participer|faire)|c est quoi (le jeu|les points|les niveaux|la jauge|la fete|les lanternes|le top|la couronne|le but|ce live)|regles|a quoi ca sert|explique|aide moi|commandes|comment (tu|on) fait)/, 2.4]], reply: () => [
      'Chaque message, like, partage ou commande te rapporte des points. Le meilleur de l\'heure est couronné à l\'heure pile 👑 Tape !aide pour toutes les commandes.',
      'Le principe : plus tu participes, plus tu montes dans le classement. La jauge se remplit grâce à tout le monde, et un grand show se lance quand elle est pleine. Tape !team suivi d\'un prénom pour rejoindre ta fille préférée 💃',
    ], noHook: true },
    { id: 'spam', pats: [[/(sub ?4 ?sub|f4f|follow ?4 ?follow|follow moi|abonn(e|er|es) toi|check mon live|viens sur mon|ma chaine|mon live|suis moi)/, 3]], reply: () => [
      'Ici on vient surtout pour le calme, {name}. Pas de pub, mais ton passage est le bienvenu 🙂',
    ], noHook: true },
    { id: 'follow_q', pats: [[/(comment (s abonner|follow|suivre)|abonner|abonnement|follow)/, 1.7]], reply: () => [
      'Pour t\'abonner, touche le bouton S\'abonner du live : tu gagnes 30 points et ton nom s\'allume sur l\'écran.',
    ] },
    { id: 'gifts_q', pats: [[/(c est quoi (les|un) cadeau|a quoi servent les cadeaux|cadeau (galaxy|lion|rose|univers))/, 2]], reply: () => [
      'Chaque cadeau déclenche la danse d\'une des filles, et les gros cadeaux lancent un show de groupe. C\'est totalement facultatif : un message ou un like fait déjà vivre la scène.',
    ], noHook: true },
    { id: 'request_scene', pats: [[/(mets? (de la |du |la |le |l )?(pluie|neige|feu|aurore|orage)|met (de la |du )?(pluie|neige|feu)|change (l ambiance|le decor)|fais (de la |du )?(pluie|neige|feu)|allume le feu|active l aurore|je veux (de la |du )?(pluie|neige|feu|aurore))/, 2.5]], reply: (c) => {
      const k = /neige/.test(c.norm) ? '!neige' : /orage/.test(c.norm) ? '!orage' : /feu/.test(c.norm) ? '!feu' : /aurore/.test(c.norm) ? '!aurore' : '!pluie';
      return ['Tu peux le faire toi-même {name} : écris ' + k + ' dans le chat et les lumières changeront dès que le vote passe !'];
    }, noHook: true },
    { id: 'joke', pats: [[/(blague|fais moi rire|raconte.*(drole|blague)|une blague)/, 2.6]], reply: (c) => [DATA.jokes[Math.floor(c.rand() * DATA.jokes.length)]], noHook: true },
    { id: 'fact', pats: [[/(anecdote|savais tu|le saviez vous|fait (amusant|insolite|rigolo)|culture g|apprends moi|un truc (cool|interessant)|un fait)/, 2.6]], reply: (c) => ['Le saviez-vous ? ' + DATA.facts[Math.floor(c.rand() * DATA.facts.length)]], noHook: true },
    { id: 'quote', pats: [[/(citation|motive|motivation|inspire|un mot gentil|remonte moi le moral)/, 2.4]], reply: (c) => [DATA.quotes[Math.floor(c.rand() * DATA.quotes.length)]], noHook: true },
    { id: 'favorite', pats: [[/(ta (couleur|chanson|musique|saison|passion)|tu aimes|tu preferes|ton (plat|animal|film|jeu) prefere|ta chose preferee)/, 2]], reply: (c) => [DATA.favorites[Math.floor(c.rand() * DATA.favorites.length)]] },
    { id: 'boredom', pats: [[/(m ennuie|ennui|rien a faire|je sais pas quoi faire|je m emmerde)/, 1.9]], reply: () => [
      'Pas d\'ennui ici {name} ! Choisis ta team avec !team, tente !etoile pour un vœu, ou attends le prochain quiz.',
    ] },
    { id: 'laugh', pats: [[/\brire\b/, 1.2]], reply: () => ['Content(e) de te faire sourire {name} 😄', 'Le rire, c\'est la meilleure lumière.', null] , noHook: true },
    { id: 'first', pats: [[/^(1|premier|premiere|first)$/, 2.2]], reply: () => ['Premier(ère) ! 🥇 Bien joué {name}.'], noHook: true },
    { id: 'my_name', pats: [[/(je m appelle|mon prenom c est|mon prenom est|moi c est) ([a-z]{2,16})/, 2.6]], reply: (c) => ['Enchantée {nm} ! Je m\'en souviens, promis 💫'], capture: 'name' },
    // --- anglais
    { id: 'en_greet', lang: 'en', pats: [[/^(hello|hi|hey|good (evening|morning)|yo)\b/, 2.4]], reply: () => ['Hello {name}! Welcome to the lake ✨', 'Hi {name}, make yourself comfortable 🌙'] },
    { id: 'en_thanks', lang: 'en', pats: [[/(thanks|thank you|thx)/, 2.2]], reply: () => ['You\'re very welcome, {name}! 💙'] },
    { id: 'en_night', lang: 'en', pats: [[/(good night|goodnight|going to sleep|sleep well)/, 2.3]], reply: () => ['Sleep well {name}, the lake keeps watch 🌙'] },
    { id: 'en_howru', lang: 'en', pats: [[/(how are you|how r u|what s up|how is it going)/, 2.3]], reply: () => ['Calm and glowing, thank you {name}! How about you?'] },
    { id: 'en_where', lang: 'en', pats: [[/(where are you from|where do you live|i m from|i am from|from (canada|usa|uk|germany|spain|italy|brazil|japan))/, 2]], reply: () => ['Welcome from afar, {name}! People join this lake from everywhere 🌍'] },
    { id: 'en_who', lang: 'en', pats: [[/(who are you|are you (a )?(bot|ai|real|human)|are you real)/, 2.5]], reply: () => ['I\'m {host}, an AI host for this 24/7 lake. Everything else around you is real, though ✨'], noHook: true },
    { id: 'en_praise', lang: 'en', pats: [[/(beautiful|lovely|relaxing|amazing|so calm|love this|nice stream|peaceful|cozy)/, 1.8]], reply: () => ['Thank you {name}! You make this lake glow ✨'] },
  ];

  // ------------------------------------------------------------------ emojis seuls
  function emojiOnly(emojis, c) {
    const e = emojis.join('');
    if (/[❤💖💗💕💞🥰😍😘]/u.test(e)) return { id: 'emoji_love', text: pick(c, ['Des cœurs pour toi, {name} 💞', 'La scène vous le rend bien 💖', null]) };
    if (/[🔥]/u.test(e)) return { id: 'emoji_fire', text: pick(c, ['Tape !feu pour allumer un vrai feu de camp {name} 🔥', null, null]) };
    if (/[😂🤣😭]/u.test(e)) return { id: 'emoji_laugh', text: pick(c, ['😄', null, null]) };
    if (/[😴💤]/u.test(e)) return { id: 'emoji_sleep', text: pick(c, ['Dors bien {name} 🌙', null]) };
    if (/[🌙✨⭐🌌]/u.test(e)) return { id: 'emoji_star', text: pick(c, ['✨', null, null]) };
    return { id: 'emoji', text: null };
  }

  // ------------------------------------------------------------------ moteur
  function createBrain(opts) {
    opts = opts || {};
    const rand = opts.rand || Math.random;
    const host = opts.host || 'Luna';
    const now = opts.now || Date.now;
    if (opts.data) for (const k of Object.keys(opts.data)) if (Array.isArray(opts.data[k]) && opts.data[k].length) DATA[k] = opts.data[k];
    const mem = new Map();
    const lastOut = [];
    const lastHooks = [];

    const getMem = (id) => { let m = mem.get(id); if (!m) { m = { visits: 0, lastAt: 0 }; mem.set(id, m); } return m; };

    function scoreWith(a, list) {
      const res = [];
      for (const it of list) {
        let s = 0;
        for (const [re, w] of it.pats) if (re.test(a.norm)) s = s ? Math.max(s, w) + 0.4 : w;
        if (s > 0) res.push({ it, s });
      }
      return res.sort((x, y) => y.s - x.s);
    }
    function score(a, lang) {
      const mine = scoreWith(a, INTENTS.filter((i) => (i.lang || 'fr') === lang));
      return mine.length || lang === 'fr' ? mine : scoreWith(a, INTENTS.filter((i) => !i.lang));
    }

    /**
     * input : { user:{id,name}, text, ctx:{hour,viewers,weather,fire,aurora,topName,stats:{pts,lvlName,nextName,need,rank}} }
     * sortie : { text|null, conf, intent, escalate }
     */
    function reply(input) {
      const user = input.user || { id: 'anon', name: 'toi' };
      const ctx = input.ctx || {};
      const a = analyse(input.text);
      a.norm = a.norm.replace(new RegExp('^(?:hey |ho |dis |salut )?' + strip(host) + '\\s*,?\\s+'), (m) => /^(salut|hey)/.test(m) ? m : '');   // "Luna, ..." -> "..."
      const m = getMem(user.id);
      const t = now();
      const c = Object.assign({ hour: new Date(t).getHours(), viewers: 0, weather: 'clear', rand }, ctx, { rand, norm: a.norm, mem: m });
      const vars = (extra) => Object.assign({
        name: m.name || user.name || 'toi', host, greet: H.greet(c), part: H.part(c), mood: H.mood(c), viewers: ctx.viewers || 'plusieurs', top: ctx.topName || '',
        time: c.hour + ' h ' + String(new Date(t).getMinutes()).padStart(2, '0'), country: m.country || '',
      }, extra || {});

      // emojis seuls : on reste discret
      if (!a.hasLetters && a.emojis.length) { const e = emojiOnly(a.emojis, c); return { text: e.text ? fill(e.text, vars()) : null, conf: e.text ? 0.7 : 0.9, intent: e.id, escalate: false }; }
      if (!a.hasLetters || /^\d+$/.test(a.norm)) return { text: null, conf: 1, intent: 'noise', escalate: false };

      // pays dans le message -> mémoire
      for (const k of Object.keys(COUNTRIES)) if (new RegExp('\\b' + k + '\\b').test(a.norm)) { m.country = COUNTRIES[k]; c.country = COUNTRIES[k]; break; }

      const ranked = score(a, a.lang);
      const best = ranked[0], second = ranked[1];
      let conf, intentId, builder, noHook = false;
      if (best) {
        const margin = best.s - (second ? second.s : 0);
        conf = clamp(best.s / (best.s + 1.1), 0.3, 0.97) * (margin > 0.35 ? 1 : 0.85);
        intentId = best.it.id; builder = best.it; noHook = !!best.it.noHook;
        if (best.it.capture === 'name') { const mm = /(?:je m appelle|mon prenom c est|mon prenom est|moi c est) ([a-z]{2,16})/.exec(a.norm); if (mm) { m.name = mm[1][0].toUpperCase() + mm[1].slice(1); } else conf = 0.2; }
        if (best.it.mem) Object.assign(m, best.it.mem, { moodAt: t });
      } else {
        // pas d'intention : question ouverte -> LLM de préférence ; sinon réponse générique chaleureuse
        conf = a.isQuestion ? 0.18 : 0.3; intentId = a.isQuestion ? 'open_question' : 'smalltalk'; builder = null;
      }

      let text;
      let tries = 0;
      do {
        if (builder) {
          let pool = builder.reply(Object.assign(c, { stats: ctx.stats, country: c.country || m.country }));
          pool = Array.isArray(pool) ? pool : [pool];
          text = pool[Math.floor(rand() * pool.length)];
        } else if (a.isQuestion) {
          text = pick(c, ['Bonne question {name} ! Je n\'ai pas toutes les réponses, mais le chat en a sûrement une, qu\'en pensez-vous ?', 'Hmm {name}, ça mérite réflexion. Quelqu\'un dans le chat a une idée ?', 'Je te laisse avec cette question {name}, le lac est bon conseiller 🌙']);
        } else {
          text = pick(c, ['Merci du message {name} ! Continue d\'écrire, j\'adore vous lire.', 'On t\'entend {name} 🌙 Raconte-nous la suite !', '{name} écrit : « {text} ». Merci, ça fait vivre la scène ✨']);
        }
        tries++;
      } while (text && lastOut.includes(text) && tries < 5);

      if (text == null) return { text: null, conf, intent: intentId, escalate: false };

      // rappel personnalisé (mémoire)
      if (intentId === 'greet' && m.visits > 0 && t - m.lastAt > 3600e3) text = pick(c, ['Re-{greet} {name}, content(e) de te revoir !', 'Te revoilà {name} ! La scène t\'attendait.']);
      if (m.mood === 'sad' && m.moodAt && t - m.moodAt > 120e3 && t - m.moodAt < 6 * 3600e3 && (intentId === 'greet' || intentId === 'thanks' || intentId === 'imfine' || intentId === 'praise_stream')) { text += ' Et toi {name}, ça va un peu mieux depuis tout à l\'heure ?'; delete m.mood; }
      if (intentId === 'greet' && m.country && !c.country) text += ' Toujours en ' + m.country + ' ?';

      // personnalisation live (stats)
      let st = {};
      if (ctx.stats) st = { pts: ctx.stats.pts, lvl: ctx.stats.lvlName, rank: ctx.stats.rank ? ' (n°' + ctx.stats.rank + ' de l\'heure)' : '', next: ctx.stats.need ? ' Plus que ' + ctx.stats.need + ' pour passer ' + ctx.stats.nextName + '.' : ' Tu es au sommet !' };
      st.nm = m.name; st.text = String(input.text || '').slice(0, 80);
      text = fill(text, vars(st)).replace(/\s+([!?,.])/g, '$1').replace(/\s{2,}/g, ' ').trim();

      // finition : ouverture / relance / emoji
      if (!noHook && conf > 0.4 && a.lang === 'fr' && text.length < 150) {
        if (rand() < 0.3) { const h = HOOKS.filter((x) => !lastHooks.includes(x)); const hk = h[Math.floor(rand() * h.length)] || HOOKS[0]; text += ' ' + hk; lastHooks.push(hk); if (lastHooks.length > 4) lastHooks.shift(); }
        if (rand() < 0.3 && !/\p{Extended_Pictographic}/u.test(text)) text += ' ' + TAIL_EMOJI[Math.floor(rand() * TAIL_EMOJI.length)];
      }

      lastOut.push(text); if (lastOut.length > 24) lastOut.shift();
      m.visits++; m.lastAt = t; m.lastIntent = intentId;
      return { text, conf: Math.round(conf * 100) / 100, intent: intentId, escalate: conf < (opts.threshold || 0.5) };
    }

    return {
      reply, analyse,
      memory: (id) => mem.get(id) || null,
      exportState() { const arr = [...mem.entries()].sort((x, y) => y[1].lastAt - x[1].lastAt).slice(0, 2000); return arr; },
      importState(arr) { if (Array.isArray(arr)) for (const [k, v] of arr) mem.set(k, v); },
      intents: () => INTENTS.map((i) => i.id),
    };
  }

  return { createBrain, analyse, fixToken, lev };
});
