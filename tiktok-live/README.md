# 🌙 Lac de Lumière — overlay de live TikTok interactif 24/7

Un live « détente » qui tourne **tout seul, jour et nuit** : un lac au clair de lune (cycle jour/nuit réel, aurore, pluie, neige, feu de camp, lucioles), une **hôte IA** (Luna) qui lit le chat et répond, des **classements d'interaction** (heure / jour / légendes), des **quiz & sondages**, une **jauge collective** qui déclenche une fête des lanternes, et des **animations** (feux d'artifice, aurore, baleine, cosmos…) à chaque **cadeau**. Les cadeaux sont reliés à du **code** (hooks JS, webhooks, API).

```
 TikTok LIVE ──► tiktok-live-connector ─┐
 Simulateur ───────────────────────────►├─► MOTEUR (core/engine.js) ──► SSE /events ──► overlay.html (1080×1920)
 API / webhook entrant (POST /api/event)┘     points · niveaux · classements         ──► hooks/*.js · webhooks
                                              commandes · quiz · autopilote · IA        ──► OBS / LIVE Studio
```

Zéro dépendance obligatoire : `node server.js` suffit. Optionnelles : `tiktok-live-connector` (vrai chat TikTok) et `@anthropic-ai/sdk` (hôte IA : Grok ou Claude).

---

## 1. Démarrage rapide

```bash
cd tiktok-live
npm install            # optionnel mais nécessaire pour le vrai chat TikTok + l'IA Claude
node server.js --sim   # lance avec un faux public pour tout tester
```

* Overlay : <http://localhost:4747/overlay.html> (format **1080×1920**, vertical)
* Admin (pensée pour le téléphone) : <http://localhost:4747/admin> — envoyer un faux cadeau, changer l'ambiance, lancer un quiz, voir l'état
* **Démo sans serveur** : `node tools/build-demo.js` génère `dist-demo/` (le moteur tourne dans le navigateur). Utile pour montrer le rendu ou l'héberger (GitHub Pages…).

### En vrai live (24/7)

```bash
# XAI_API_KEY est optionnel : sans clé, tout reste gratuit et 100 % local
TIKTOK_USERNAME=ton_pseudo \
XAI_API_KEY=xai-... \
ADMIN_TOKEN=un-long-mot-de-passe \
node supervisor.js        # ou ./start.sh  /  start.bat sous Windows
```

`supervisor.js` relance le serveur s'il plante ou ne répond plus, fait un redémarrage préventif à 4 h, garde 7 jours de logs (`data/logs/`). Sous Linux/Raspberry Pi : `deploy/lac-de-lumiere.service` (systemd, démarrage au boot).

**Comment envoyer ça dans un live TikTok** : TikTok ne lit pas une page web, il lui faut une vidéo. Sur un PC / mini-PC / Raspberry Pi 5 qui reste allumé :
1. OBS Studio → source **Navigateur** → URL `http://localhost:4747/overlay.html?obs=1`, taille **1080×1920** (cocher « contrôler l'audio via OBS » pour récupérer le son).
2. Envoie le flux vers TikTok avec **TikTok LIVE Studio** ou la clé de stream (TikTok impose des conditions d'accès au live depuis PC : vérifie les tiennes dans l'app).
3. Pour la **voix** de Luna : la synthèse vocale du navigateur n'existe pas toujours dans OBS. Alternative fiable : ouvrir l'overlay dans Chrome lancé avec `--autoplay-policy=no-user-gesture-required` et capturer cette fenêtre (capture de fenêtre + audio). Sans voix, la bulle de texte reste affichée.

Paramètres d'URL de l'overlay : `?obs=1` (masque les aides) · `?audio=0` · `?vol=0.6` · `?tts=0` · `?q=0.6` (qualité du rendu, utile sur petite machine) · `?server=http://IP:4747`.

---

## 2. Ce qui pousse les gens à interagir

| Mécanique | Effet |
|---|---|
| **Points d'interaction** | message +5 (+3 si question) · like +1 (plafonné/min) · partage +40 · abonnement +30 · commande +8 · bonne réponse +25 · cadeau +50 +3/💎 (réglables dans `config.json → points`) |
| **Podium** | Top de l'heure → Top du jour → Légendes du lac, en rotation, avec avatars. Dépassement = animation |
| **Couronne horaire** | À chaque heure pile, le n°1 de l'heure est couronné (annonce plein écran, bonus de points, 👑 devant son nom pendant l'heure) |
| **Niveaux** | Étincelle → Luciole → Lanterne → Étoile → Lune → Aurore → Légende. Level-up annoncé par l'hôte |
| **Jauge collective** | Chaque like/message/partage la remplit ; pleine = **Fête des lanternes** : une lanterne par participant récent, avec son pseudo |
| **Commandes de chat** | `!pluie !neige !orage !clair !feu !aurore !nuit` (vote → change le décor pour de vrai) · `!etoile` (étoile filante à son nom) · `!lanterne` · `!coeur` · `!voeu <texte>` (vœu sur une lanterne) · `!top` · `!aide` |
| **Quiz & sondages** | Toutes les ~10 min, réponse en tapant 1/2/3. Gagnants cités et récompensés. Un sondage peut décider du décor |
| **Hôte IA** | Accueille les nouveaux, répond aux questions et à son prénom, lit à voix haute et cite le message, remercie les cadeaux/partages |
| **Messages d'incitation** | Rotation variée (commenter, partager, s'abonner, liker, commandes, classement, jauge) avec données réelles (« {pseudo} mène avec 240 pts »). Jamais deux fois la même catégorie d'affilée |

Tout le texte est dans `config/content.json` (CTA, questions, répliques de secours).

---

## 3. Relier les cadeaux (et le reste) à du code

Trois niveaux, du plus simple au plus puissant :

### a) `config/gifts.json` — cadeau → animation / parole / ambiance
Priorité : `byId` > `byName` > `tiers` (selon la valeur en diamants).
```json
"Galaxy": { "effect": ["aurora","stars","cosmos"], "banner": "mega", "sound": "cosmic",
            "say": "{user} nous offre une Galaxie !", "scene": { "weather": "clear", "aurora": true },
            "webhook": "http://192.168.1.50:5000/galaxy", "points": 500 }
```
Effets : `hearts petals fireworks lanterns stars aurora fireflies gold cosmos whale rainbow confetti`.
**Les noms de cadeaux varient selon les pays** : l'onglet « Cadeaux vus » de l'admin liste chaque cadeau reçu avec ⚠️ s'il n'est pas relié → ajoute-le dans `byName`. Les non reliés tombent quand même sur une animation selon leur valeur.

### b) `hooks/*.js` — ton propre code
Un fichier = un hook (les fichiers commençant par `_` sont ignorés). Voir `hooks/_exemple-relier-ton-code.js`.
```js
module.exports = {
  onAction(a, api) {            // cadeau, partage, abonnement, couronne, fête
    if (a.kind === 'gift' && a.gift.name === 'Rose') api.post('http://192.168.1.50:5000/led', { color: 'pink' });
    if (a.total >= 1000) { api.scene({ aurora: true }); api.say('Merci ' + a.user.name + ' !'); }
  },
  onEvent(ev, api) { /* tout ce qui part vers l'overlay : chat, like, say, quiz... */ },
};
```
`api` : `say(texte)` · `fx(effet,{text})` · `scene({weather,fire,aurora})` · `addPoints(id,n)` · `post(url,obj)` · `log()`. `hooks/log-gifts.js` (actif) écrit `data/gifts.jsonl`.

### c) Webhooks / API / flux d'événements
* **Sortie** : `config.json → outputs.webhooks` envoie chaque événement choisi (gift, share, follow, crown, festival) en POST JSON à ton URL (Raspberry Pi, Home Assistant, lumières connectées, bot Discord…).
* **Entrée** : `POST /api/event` accepte des événements d'une autre source (autre connecteur, bot, StreamElements…) :
  `{"type":"gift","user":"Alice","gift":"Rose","diamonds":1,"count":3}` · `{"type":"chat","user":"Bob","text":"coucou"}`.
  Depuis un autre appareil, ajoute `x-admin-token: <ADMIN_TOKEN>`.
* **Flux** : `GET /events` (Server-Sent Events) : n'importe quel programme peut écouter tout ce qui se passe.

---

## 4. L'IA (Luna) : gratuite par défaut, LLM seulement quand il faut

Luna fonctionne en **trois étages**, du moins cher au plus cher :

1. **Cerveau local (`core/brain.js`) : 0 €, 0 réseau, ~0,03 ms par message.** Ce n'est pas un modèle de langage mais un moteur de compréhension assez poussé pour tenir la conversation habituelle d'un live : français de chat normalisé (abréviations `slt cc mdr tkt`, lettres répétées `coucouuu`, accents, emojis), correction de fautes (`bonojur`), ~45 intentions (salutations, humeur, « tu es une IA ? », musique, d'où tu regardes, compliments, tristesse/insomnie, révisions, nourriture, heure, nombre de spectateurs, **« c'est quoi mon niveau »** avec tes vrais points et classement, comment jouer, spam « sub4sub », demandes d'ambiance, blague/anecdote/citation, anglais…), un message de **sécurité** si quelqu'un parle de se faire du mal (3114 en France), une **mémoire par spectateur** (prénom, pays, humeur → « ça va mieux depuis tout à l'heure ? »), et des réponses **composées** (des centaines de variantes, jamais deux fois la même d'affilée). Commandes en plus : `!blague` `!fait` `!citation` `!niveau`.
2. **Escalade vers un vrai LLM**, uniquement si Luna est interpellée **et** que le cerveau local n'est pas sûr (question ouverte du type « pourquoi le ciel est bleu ? ») + un petit tirage « vitrine » (`ai.llmSampleRate`, 10 % des mentions directes) pour garder de la fraîcheur.
3. **Repli** : pas de clé, budget épuisé, panne ou clé refusée → retour automatique au cerveau local. Le live ne s'arrête jamais.

Choix du fournisseur (`ai.provider`, ou variable `AI_PROVIDER`) : `auto` = **Grok si `XAI_API_KEY`**, sinon Claude si `ANTHROPIC_API_KEY`, sinon 100 % local · `grok` · `claude` · `local`.

### Avec tes 5 € de Grok (xAI)
```bash
XAI_API_KEY=xai-... node supervisor.js
```
* Modèle par défaut `grok-4.20-0309-non-reasoning` (sans raisonnement, donc rapide et peu cher ; tarifs relevés dans la doc xAI : 1,25 $ / 2,50 $ par million de tokens en entrée / sortie). Une réponse courte coûte de l'ordre de **0,0006 €** → ~**8 000 réponses** avec 5 €.
* **Budget strict** (`ai.grok`) : plafond global `budgetEUR: 5` (+ `reserveEUR` jamais touchée), **plafond quotidien** calculé pour que le budget dure `targetDays: 30` jours (≈ 0,16 €/jour), espacement minimum entre appels, 120 tokens max par réponse. Le **coût réel** de chaque appel est lu dans la réponse de l'API (`cost_in_usd_ticks`), sinon calculé depuis les tokens. L'état est sauvegardé dans `data/budget.json` (survit aux redémarrages) et visible dans l'admin : dépensé / restant / réponses estimées.
* Pour **dépenser un peu plus vite** : monte `ai.llmSampleRate` (ex. 0,5) ou baisse `targetDays`. Pour tout garder pour les vraies questions : `llmSampleRate: 0`.
* `eurPerUsd: 1` est volontairement prudent (compte les dollars comme des euros).
* Sécurité : le chat est traité comme **texte non fiable** (balises, consignes anti-injection), sortie nettoyée (liens, @, #, markdown), re-modérée, jamais de demande d'argent.

### Claude (optionnel)
`ANTHROPIC_API_KEY` + `AI_PROVIDER=claude` : modèle `ai.model` (défaut `claude-opus-5-5`, plafond `ai.maxPerDay`). Bien plus cher que Grok pour ce rôle ; `AI_MODEL=claude-haiku-5-5` pour réduire.

## 5. Autonomie 24/7 : ce qui est prévu

* Autopilote : incitations, quiz, ambiances (pluie/neige/feu/aurore), paroles d'attente quand le chat est calme, couronne horaire, couronne du jour à minuit.
* Musique **générée en direct** (nappes, cloches, beat doux, pluie, vent, crépitement du feu) : aucun fichier audio → **aucun problème de droits musicaux**.
* Overlay : reconnexion automatique, chien de garde (45 s sans signal), rechargement si le serveur a redémarré et toutes les ~6 h, qualité adaptative si la machine rame.
* Serveur : état sauvegardé toutes les 30 s (`data/state.json`, classements conservés après un redémarrage), reconnexion TikTok avec attente croissante, gestion « pas encore en live », purge mémoire des anciens spectateurs.
* Modération : liens, numéros, emails, spam et liste de mots bloqués (`config.json → moderation.blocklist`, **complète-la**) : un message bloqué n'est ni affiché, ni lu, ni compté.

## 6. À savoir (honnêteté)

* La connexion au chat TikTok utilise **`tiktok-live-connector`, une bibliothèque non officielle** (rétro-ingénierie, pas une API TikTok). Elle peut casser quand TikTok change ses protocoles, et son usage n'est pas garanti conforme aux conditions de TikTok. Une clé de signature (`SIGN_API_KEY`, service Euler Stream) est recommandée pour un usage durable. Si le connecteur lâche, le live continue en mode autonome.
* **Je n'ai pas pu tester contre un vrai live TikTok** (pas de compte ni d'accès réseau vers TikTok depuis mon environnement). Testés : moteur (24 h simulées), serveur, overlay dans Chromium, modes de panne de l'IA et du connecteur. À valider en conditions réelles, en particulier les champs des cadeaux (noms/diamants) via l'onglet « Cadeaux vus ».
* **Transparence IA** : l'hôte s'affiche « IA » et le dit quand on lui demande. Active aussi l'étiquette de contenu généré par IA de TikTok si elle est disponible pour ton compte.
* **Pas de supplication** : les messages d'incitation poussent à commenter/partager/jouer ; la mention des cadeaux est volontairement discrète (catégorie `support`). Relis les règles de la communauté TikTok sur les cadeaux avant de modifier ça.
* Changer `goal.start` / `goal.growth` selon ta taille d'audience (une petite audience atteint la jauge plus lentement).

## 7. Arborescence

```
core/engine.js        moteur (Node + navigateur) : points, classements, commandes, quiz, autopilote, hôte
server.js             HTTP + SSE + API + persistance + sources + hooks/webhooks
supervisor.js         redémarrage automatique, logs
lib/tiktok.js         connexion TikTok (reconnexion, normalisation des cadeaux/streaks)
core/brain.js         cerveau local de l'hôte (gratuit) : intentions, fautes, mémoire, réponses composées
lib/grok.js           hôte IA Grok (xAI) avec budget strict
lib/llm.js            hôte IA Claude (optionnel)
lib/prompt.js         consignes de sécurité + nettoyage communs aux LLM
hooks/                ton code (log-gifts actif, exemple désactivé)
config/               config.json · gifts.json · content.json   (config/local.json = surcharges perso, ignoré par git)
public/               overlay.html · admin.html · js/ (scene, fx, audio, ui, main)
tools/build-demo.js   démo statique sans serveur
test/*.test.js        `npm test` : moteur (24 h simulées), cerveau (89 messages types), escalade LLM + budget Grok
```
