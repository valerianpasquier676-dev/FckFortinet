# ⭐ Starlight Stage — live TikTok 24/7 avec 5 VTubeuses qui dansent selon les cadeaux

Chaque cadeau reçu fait danser une des filles. Les gros cadeaux déclenchent un **show de groupe chorégraphié**. Les spectateurs choisissent leur favorite (`!team`) et leur équipe se dispute le titre de l'heure. Tout tourne **tout seul 24h/24** : danses spontanées, quiz, classements, hôtes qui répondent au chat (cerveau local gratuit, Grok/Claude en option).

Basé sur le moteur de `../tiktok-live` (points, classements, commandes, quiz, IA, cadeaux → code, supervision 24/7). Le README de ce dossier ne décrit que ce qui est **nouveau**.

```
 TikTok / simulateur ─► moteur (points, quiz, IA) ─► RÉALISATEUR (core/roster.js) ─► événements "stage"
                                                                                      │
                                   overlay 1080×1920 : décor studio 2D + 5 danseuses 3D (three.js) + panneau cadeau→danse
```

## 1. Lancer
```bash
npm install                     # optionnel (chat TikTok réel, IA)
node server.js --sim            # public simulé : tout est visible sans être en live
# overlay : http://localhost:4747/overlay.html     admin (téléphone OK) : http://localhost:4747/admin
# galerie des mouvements : http://localhost:4747/stage-test.html?moves=heart,wave,cheer,point,swan&freeze=2
node tools/build-demo.js        # démo statique sans serveur -> dist-demo/
npm test                        # 6 suites : moteur, cerveau, IA/budget, cadeaux, roulement, danse
```
En vrai live : `TIKTOK_USERNAME=... node supervisor.js` (voir `../tiktok-live/README.md` pour OBS, 24/7, Grok `XAI_API_KEY`, hooks, webhooks). L'overlay se met dans OBS en source navigateur **1080×1920**. Ne pas retourner l'image (pas de miroir), sinon tous les textes sont inversés.

## 2. Les 5 filles (personnalité visible dans le look, les gestes, la voix et les répliques)
| | Style | Gestes signature | Voix / répliques |
|---|---|---|---|
| 🌸 **Mika** — la timide | rubans roses, joues rouges | mains jointes, petits pas, cœur des mains | aiguë, hésite : « M-merci… c'est trop gentil… » |
| 🔥 **Rin** — la combattante | queue de cheval rouge, bandeau, pansement | uppercuts, poses de force | rapide, tsundere : « Hmph ! c'est pas comme si… » |
| 🌼 **Hana** — la douce | cheveux longs verts, fleur | ports de bras, révérence, cœurs | posée, bienveillante |
| 📘 **Sora** — l'intello | cheveux bleus, lunettes | danse robot, doigt « eurêka » | pince-sans-rire : « statistiquement… » |
| ⭐ **Yuzu** — l'énergique | chignons jaunes, étoiles | sauts, claps, pirouettes | très rapide, cris de joie |

Tout est dans `config/girls.json` (couleurs, coiffure, accessoire, voix, répliques). Les modèles 3D sont **originaux, construits en code** (`public/js/stage3d.js`) : aucun fichier externe, donc **aucun droit à gérer**. Style « anime girl » en 3D cel-shading : silhouette élancée, cheveux longs brillants avec reflets et mèches qui bougent, grands yeux détaillés (iris dégradé, reflets, cils), expressions (timide, en colère, narquoise, étoiles…), tenues de scène avec accessoires (rubans, foulard, mitaines, lunettes, fleur, barrettes étoiles).

## 3. Comment fonctionne le roulement (qui danse, quand)
1. **Un cadeau = une danse**, et chaque danse a une **propriétaire** dont la personnalité colle (Rose → Mika, GG → Rin, Doughnut → Sora, TikTok → Yuzu…). Elle passe devant ; les 4 autres font le fond, synchronisées sur le tempo. Mapping dans `config/gifts.json` (`"dance": "rose"`), danses dans `config/dances.json`.
2. **Combo** : un cadeau de même type reçu pendant sa danse la **prolonge** au lieu de la relancer (jusqu'à 48 temps), le compteur ×N monte.
3. **File d'attente bornée (4)**, triée par valeur du cadeau ; le surplus de petits cadeaux est compté (panneau) mais pas dansé.
4. **Anti-fatigue** : après 3 danses d'affilée la propriétaire est **rejointe par une partenaire** (duo), après 6 elle **se repose** et une remplaçante danse à sa place (« Rin souffle, Sora prend le relais »).
5. **Cadeaux sans danse dédiée** (nouveaux noms…) : **round-robin** sur les 5 mini-danses : toutes les filles tournent.
6. **Gros cadeaux** (≥ 500 💎, ou `"show": "lion"`) : **SHOW de groupe** qui passe devant la file et coupe la danse en cours à la fin de sa phrase. Durée ≈ 21 s :
   intro (chacune son tour au centre, la star en dernier) → refrain synchronisé → **effet de vague** (canon) → **moment de la star** (solo + pirouette) → finale (confettis, feu d'artifice). La star dépend du cadeau (Galaxy → Sora, Lion → Rin, Universe → Yuzu, Swan → Hana). Les filles crient de joie chacune avec sa voix.
7. **Popularité** : chaque cadeau/partage donne des points d'amour à la fille concernée ; la n°1 prend le **centre de la scène** au repos. Les spectateurs rejoignent une **team** (`!team rin`) ; à l'heure pile l'équipe gagnante donne **+40 points à tous ses fans**.
8. **Autopilote 24/7** : sans cadeau, mini-danses spontanées toutes les ~1 min et show complet toutes les ~10 min.

Réglages : `config/dances.json → rules` (`maxQueue`, `duoAfter`, `restAfter`, `idleMiniEverySec`, `idleShowEverySec`, `groupMinDiamonds`).

## 4. Ajouter / modifier
* **Une danse** : dans `dances.json`, une liste de mouvements de 4 temps (`"moves": ["shy","heart","sway","wave"]`) + propriétaire (+ `partners` pour un duo). Puis `"dance": "<id>"` sur le cadeau dans `gifts.json`.
* **Un mouvement** : fonction dans `MOVES` (`stage3d.js`), 5-10 lignes (angles des os + oscillations sur le tempo). Mouvements : `idle sway bounce wave heart spin clap point cheer punch flex shy think curtsy wiggle robot swan rest`. Teste-le dans la galerie (`/stage-test.html?moves=...`).
* **Un show** : entrée dans `shows` (star, mouvements du refrain, formation `v` / `line` / `arc`).
* **Une fille** : entrée dans `girls.json` (+ une danse mini `mini_xxx` pour le round-robin).

## 5. Brancher de vrais modèles (qualité « jeu gacha / VTubeuse pro »)
La finesse d'un personnage façon Honkai Star Rail ou d'une VTubeuse professionnelle vient d'un **vrai modèle 3D** fait par un artiste, pas de code. Le projet sait donc charger des modèles **`.vrm`** (le format standard des VTubeuses) :
1. Mets les fichiers dans `public/models/` (voir `LISEZ-MOI.txt` sur place) et ajoute `"model": "models/mika.vrm"` à la fille dans `config/girls.json`.
2. Ma bibliothèque de mouvements s'applique telle quelle : les chorégraphies sont écrites sur des os génériques et converties pour le VRM. Les cheveux, jupes et accessoires bougent avec la **physique du modèle** (spring bones), les expressions (heureuse, en colère, bouche qui parle, clignement) passent par les expressions VRM, et les yeux suivent la caméra.
3. Si un modèle manque ou est invalide, la fille garde son personnage intégré.
**Testé** avec un modèle VRM d'exemple (poses, cheveux, expressions) : ça fonctionne. Les modèles ne sont pas inclus.

**Où trouver ou fabriquer des modèles** (vérifie toujours la licence : streaming et usage commercial doivent être autorisés) :
* **VRoid Studio** (gratuit) : tu crées ton personnage anime (cheveux, yeux, tenue) et l'exportes en `.vrm`. D'après ses conditions, les modèles exportés peuvent servir en live (à relire).
* **Booth.pm** (modèles VRM payants, quelques milliers de yens) et **VRoid Hub** : beaucoup de modèles détaillés ; chaque fiche indique ce qui est autorisé.
* **Commande à un artiste** (Skeb, X, Fiverr…) : le moyen d'obtenir un look vraiment « gacha », avec droits clairs.
* **Blender + extension VRM** pour modifier un modèle ; **images générées par IA** utiles comme concept art ou textures, mais une image IA ne donne pas un modèle 3D prêt à danser (il faut le modéliser et le « rigger »).
* Ne reprends **pas** les modèles extraits de jeux (Honkai Star Rail, Summoners War…) ni ceux d'autres VTubeuses : ils sont protégés par le droit d'auteur, et c'est un risque de retrait du live.

## 6. Honnêteté
* **Modèles « gratuits trouvés sur Internet »** : je n'ai pas trouvé de pack de danses libres à la licence claire, et la page des modèles VRoid CC0 m'a refusé l'accès. Plutôt que de risquer un problème de droits, les personnages et les chorégraphies sont **faits maison**. Le rendu est du **3D low-poly stylisé** : plus proche d'une figurine anime que d'une illustration. Pour atteindre la finesse d'un vrai modèle de VTubeuse, la voie réaliste est de **créer tes propres personnages dans VRoid Studio** (gratuit, export `.vrm`) ou d'utiliser des modèles dont tu as vérifié la licence ; l'import `.vrm` est disponible (section 5). Les tenues sont des tenues de scène, pas des uniformes scolaires.
* **Contenu** : tenues sobres, chorégraphies « mignonnes » (cœurs, sauts, pirouettes, arts martiaux). Rien de sexualisé : TikTok interdit ce contenu en live et c'est le meilleur moyen de se faire couper.
* **Testé** : moteur, roulement (24 h simulées), rendu 3D dans Chromium (logiciel, sans GPU), démo mobile. **Non testé** : un vrai live TikTok, les performances sur ton PC/OBS (si ça rame : `?q=0.7` ou fermer d'autres applis), la synthèse vocale dans OBS (voir `../tiktok-live/README.md`).
* L'overlay affiche « IA » dans la bulle quand une IA répond : active aussi l'étiquette de contenu généré par IA de TikTok si elle existe pour ton compte.
