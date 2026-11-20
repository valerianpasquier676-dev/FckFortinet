# 🏰 Forteresse — Tower Defense coopératif en 3D

Jusqu'à **8 défenseurs** partagent la même forteresse et affrontent des vagues d'ennemis contrôlés par l'IA : gobelins, orques, archers, cavalerie, béliers de siège, chefs de guerre et géants. On **court, saute, monte aux remparts par des escaliers** et redescend d'un bond ; archers, escrimeurs, **cavaliers qui chargent au galop**, **artilleurs de catapulte** (tir parabolique avec zone d'impact), baliste, **catapultes et balistes fixes sur les remparts** à servir pour tirer de haut, **invocation d'armées** à population limitée, boutique d'améliorations, sorts coopératifs.

Tout se joue **dans le navigateur** (PC, portable, tablette, téléphone) sur le **même réseau local**. Aucune installation côté joueurs ; côté hôte il suffit de **Node.js**. Three.js est fourni dans `public/vendor/` : **aucun CDN, ça marche sans Internet**.

> ⚠️ **Honnêteté sur le rendu** : ce n'est **pas du ray tracing**. Le ray tracing temps réel n'est pas disponible dans les navigateurs de façon portable. Le jeu utilise WebGL (rasterisation) avec les techniques qui s'en approchent le plus : matériaux PBR, ombres douces, tone mapping ACES, bloom, ciel atmosphérique avec cycle jour/nuit, éclairage ambiant issu du ciel, brouillard, pluie, particules. Les **personnages, le cheval, les bâtiments, arbres et accessoires sont de vrais modèles 3D gratuits** (voir *Crédits*) dans un style « jeu stylisé », pas photoréalistes au sens d'un moteur de rendu hors ligne.

## Lancer

Double-clic sur **`start.bat`** (ou `node server.js` dans ce dossier). La console affiche les adresses :

```
Toi (cet ordi) :   http://localhost:3939
Tes amis (Ethernet) :  http://10.109.104.10:3939
```

- **Toi** ouvres `http://localhost:3939`, tapes ton pseudo, cliques sur **ENTRER DANS LA FORTERESSE**.
- **Tes amis** ouvrent l'adresse « Tes amis » (celle de ta machine sur le réseau) dans leur navigateur, tapent un pseudo et entrent. Le **premier connecté est l'hôte** : il règle la **difficulté** et clique sur **LANCER LA PARTIE** (si l'hôte part, un autre joueur devient hôte). Ça marche aussi **tout seul**.
- Port par défaut **3939** (les autres jeux utilisent 3737 et 3838). Autre port : `set PORT=4040 && node server.js`.
- Node.js ≥ 18 pour jouer (testé avec Node 25 ; les scripts de `test/` utilisent le `WebSocket` natif de Node ≥ 22). Aucune dépendance npm.

### Pare-feu Windows (important pour les amis)

Au **premier lancement**, Windows affiche « Le Pare-feu Windows a bloqué certaines fonctionnalités de Node.js ». Coche **« Réseaux privés »** (et « Réseaux de domaine » si tu es sur un réseau d'entreprise ou d'école), puis **« Autoriser l'accès »**. Si tu as cliqué sur Annuler, les autres appareils ne pourront pas se connecter (toi, en `localhost`, si).

Pour l'ajouter à la main, dans un **PowerShell lancé en administrateur** :

```powershell
netsh advfirewall firewall add rule name="Tower Defense 3939" dir=in action=allow protocol=TCP localport=3939 profile=private,domain
```

Si ton réseau Wi-Fi est classé « Public » par Windows, passe-le en « Privé » (Paramètres → Réseau et Internet → propriétés du Wi-Fi). Certains Wi-Fi d'école/entreprise isolent les appareils entre eux (« isolation client ») : dans ce cas aucun jeu LAN ne marchera, il faut un autre réseau (partage de connexion du téléphone, par exemple).

## Commandes

| Action | Clavier / souris | Mobile |
|---|---|---|
| Se déplacer | **Z Q S D** (ou W A S D, ou flèches) — les touches sont lues par position physique, donc ça marche en AZERTY et en QWERTY | joystick (bas gauche) |
| **Sauter** | **Espace** — monte les escaliers, enjambe le parapet pour sauter du rempart | bouton ⤒ |
| Viser | souris (3ᵉ personne : le **viseur** au centre ; cliquer dans la fenêtre capture la souris, `Échap` la libère) | visée automatique sur l'ennemi le plus proche |
| Attaquer | **clic gauche** (maintenir = tir/frappe en continu) | gros bouton ⚔ |
| Rôle / arme | **1** Archer · **2** Escrimeur · **3** Cavalier · **4** Artilleur · **5** Baliste (à débloquer) | bouton ⟳ |
| Capacité spéciale du rôle | **V** (ou la touche Q/A) | bouton ✦ |
| **Utiliser** : servir / quitter une catapulte ou baliste du rempart · verrouiller une porte | **R** | bouton ✋ |
| Invoquer une armée | **F** Soldat · **G** Archer · **H** Chevalier | 3 boutons ronds |
| Réparer murs / donjon | **E** (maintenir, près du mur) | bouton 🔧 |
| Pluie de feu (ultime) · Bénédiction (soin) | **X** · **T** | bouton ☄ |
| Caméra 3ᵉ personne ↔ vue de dessus · zoom | **C** · molette | bouton 📷 |
| Boutique · Scores · Son | **B** · **Tab** · **M** | 🛒 · · 🔊 |
| Prêt (passer la préparation) | **Entrée** ou bouton « Prêt ! » | bouton |

## Règles

**But** : empêcher les vagues de détruire le **donjon**. Si ses PV tombent à 0, c'est la défaite. Le score et la **vague max** sont affichés ; le meilleur score est conservé dans `scores.json`.

### Les rôles (touches 1-5)

Tu peux changer de rôle à tout moment, **où que tu sois** : rien ne te téléporte, tu gardes ta position.

| Rôle | Arme | Détail | Spécial (V) |
|---|---|---|---|
| 🏹 **Archer** | arbalète | tu es libre : **monte les escaliers** pour tirer du rempart, ou saute du haut du mur pour redescendre ; tir tendu avec compensation de la chute | **Volée** : 7 flèches en éventail |
| ⚔️ **Escrimeur** | épée + bouclier | corps à corps dans la cour **et dehors** ; 3ᵉ coup du combo plus fort et repoussant | **Tourbillon** : frappe à 360° |
| 🐎 **Cavalier** | lance + cheval | galop inertiel (le cheval tourne progressivement vers la direction voulue) ; **piétine** les ennemis sur ton passage ; passe par les portes | **Galop** : vitesse ×1,5 et piétinement ×2 |
| 💣 **Artilleur** | catapulte | tir en **cloche** : une **trajectoire parabolique** et un **cercle de zone d'impact** s'affichent ; portée 12–110 m, 3,2 s de rechargement | **Boulet infernal** : boulet plus gros qui laisse une zone de feu |
| 🎯 **Baliste** | carreau perforant | transperce jusqu'à 6 ennemis (à acheter en boutique) | **Salve** : 3 carreaux |

### Se déplacer en hauteur : escaliers, saut, engins de siège
- **8 escaliers de pierre** mènent de la cour au chemin de ronde (8 m de haut) ; **Espace** saute (1,4 m). Le parapet extérieur s'enjambe d'un saut : tu peux **sauter du rempart vers l'extérieur** ou redescendre dans la cour (chute > 5 m = dégâts). Depuis le sol, le mur reste infranchissable.
- **4 catapultes et 4 balistes fixes** sont installées sur le rempart. Approche-toi (à moins de 3,5 m, sur le chemin de ronde) et appuie sur **R** : tu les sers (rôle Artilleur ou Baliste, **sans rien acheter**). La catapulte du rempart tire **plus loin (jusqu'à 150 m), plus fort (+25 %), recharge 25 % plus vite** ; la baliste fait +20 %. **R** de nouveau (ou changer de rôle) pour la quitter. Un seul servant par engin : le point de vue en hauteur est le gros avantage.
- Les ennemis au corps à corps ne peuvent pas t'atteindre quand tu es en hauteur (> 3 m) : seuls leurs archers le peuvent.

### Invocations (population limitée)

| Unité | Coût | Pop. | Recharge | Rôle |
|---|---|---|---|---|
| 🛡 Soldat | 30 💰 | 1 | 2,5 s | corps à corps, défend la cour et sort par les portes |
| 🏹 Archer allié | 45 💰 | 1 | 3 s | se poste sur le rempart (48 emplacements) |
| 🐴 Chevalier | 110 💰 | 2 | 7 s | cavalier lourd, charge les ennemis loin du donjon |

Population max : **20** (+4 par niveau de « Casernes » en boutique). Les unités mortes libèrent de la place.

### Sorts coopératifs
- **Pluie de feu** (X) : 22 météores autour du point visé. La jauge se remplit en tuant des ennemis (et en terminant les vagues) ; n'importe quel joueur peut la déclencher.
- **Bénédiction** (T, 100 💰, recharge 40 s) : soigne joueurs, alliés, donjon et remparts.

### Ennemis

| Ennemi | Particularité |
|---|---|
| Squelette | rapide, fragile, nombreux |
| Squelette guerrier | solide, attaque les murs |
| Squelette archer | tire de loin sur joueurs, alliés et remparts |
| Cavalier squelette | très rapide, fonce sur les défenseurs |
| **Bélier de siège** | vise les **portes**, dégâts énormes sur les structures |
| **Seigneur squelette** (boss, vagues 3, 6, 9…) | coups de zone |
| **Colosse d'os** (boss, vagues 5, 10, 15…) | immense, écrase tout |

IA : les ennemis marchent vers le donjon, **contournent par une brèche** si elle est proche, attaquent le mur qui les bloque, ciblent le défenseur le plus proche, s'écartent les uns des autres. Les vagues grossissent avec le numéro de vague, le nombre de joueurs et la difficulté (Facile · Normal · Difficile · Cauchemar). La météo (pluie, brouillard) et l'heure changent au fil de la partie.

### Murs, portes et réparation
24 tronçons de rempart et 4 portes ont chacun leurs PV et s'abîment visiblement. **Les portes sont fonctionnelles** : vantaux de bois et herse, elles **s'ouvrent automatiquement quand un défenseur (joueur ou allié) approche** et se referment seules ; elles **restent closes dès qu'un ennemi est à moins de 6,5 m** (impossible de les ouvrir en plein siège, mais un ennemi ne peut pas non plus entrer par une porte fermée). Appuie sur **R** près d'une porte pour la **verrouiller** (voyant rouge, fermée en permanence, utile pour bloquer les alliés comme les ennemis) ou la déverrouiller. Une porte détruite devient une brèche. Un tronçon détruit laisse une **brèche** ; un tronçon détruit laisse une **brèche** (ruines, fumée, flammes). Maintiens **E** près d'un mur pour le réparer (1 or / 25 PV) — y compris pour **reconstruire** une brèche. Entre les vagues, les murs regagnent un peu de PV.

### Or et boutique (B)
Tuer un ennemi te rapporte de l'or (**100 %** pour le tueur, **30 %** pour chaque coéquipier), plus un bonus à chaque vague repoussée. La boutique reste accessible pendant les vagues :
Dégâts · Cadence · Armure · Flèches enflammées · **Baliste** · Catapulte lourde · Étalon de guerre · *(équipe)* Murailles · Donjon · Casernes · Réparer les murs · Soigner le donjon.

## Mode triche (réservé à l'ordinateur hôte)

Le joueur qui joue **sur l'ordinateur qui héberge le serveur** (celui qui ouvre `http://localhost:3939` ou son adresse réseau depuis cette même machine) dispose d'un mode triche. Les amis connectés depuis d'autres appareils **n'y ont pas accès** : le serveur vérifie l'adresse de la connexion et ignore les commandes des autres. Un rappel des touches s'affiche en bas à gauche, pour toi seul.

| Touche | Effet |
|---|---|
| **J** | **Voler** (bascule). **Espace** monte, **Maj** descend ; tu survoles les murs à 30 m/s (55 m/s en Super Saiyan) |
| **K** | **Kaméhaméha** : charge 0,9 s (boule d'énergie bleue) puis un **faisceau bleu de 420 m** que tu diriges à la souris pendant 2,2 s ; **tout ennemi touché est pulvérisé, boss compris** (les alliés ne sont pas touchés). Impact avec explosions et étincelles |
| **L** | **Super Saiyan** (bascule) : cheveux blonds hérissés, aura dorée, **×8 PV max** (soigné à fond), **×6 dégâts, ×2 cadence, ×1,7 vitesse**, 85 % de dégâts en moins, plus de dégâts de chute ; le faisceau devient plus large |

Pas de cooldown. Pour désactiver complètement ce mode, supprime les lignes « cheat » dans `sim.js` (ou n'ouvre pas le jeu depuis la machine hôte).

## Qualité graphique et performances

Menu d'accueil (ou liste en haut à droite en jeu) : **Bas / Moyen / Élevé**. Détection automatique : **mobile → Bas**, PC ≥ 8 cœurs → Élevé, sinon Moyen. En jeu, la **résolution s'adapte automatiquement** si les FPS chutent (puis remonte quand c'est fluide).

| | Bas | Moyen | Élevé |
|---|---|---|---|
| Ombres | non | 2048 px | 4096 px (+ ombres des unités) |
| Bloom / MSAA | non | oui / ×2 | oui / ×4 |
| Herbe animée / arbres / rochers | 0 / 90 / 40 | 3 500 / 260 / 120 | 11 000 / 520 / 240 |
| Particules max | 1 600 | 3 800 | 7 000 |
| Lumières dynamiques, nuages, ciel réfléchi | — | oui | oui |

Les 340 ennemis simultanés possibles sont rendus par **instanciation GPU avec squelette** : les animations des personnages (marche, course, attaque, mort, saut, apparition…) sont « cuites » au chargement dans une texture de matrices d'os ; chaque instance lit sa pose dans la texture, donc des centaines de personnages animés ne coûtent que quelques appels de dessin. Le cheval est animé de la même façon (texture de positions de sommets).

**Premier chargement** : les modèles 3D pèsent ≈ 25 Mo (mis en cache par le navigateur ensuite, rien à télécharger depuis Internet : tout est servi par ton PC). Une barre de progression s'affiche sur l'écran d'accueil. Si le chargement des modèles échoue, le jeu retombe automatiquement sur des modèles intégrés plus simples (générés en code).

## Architecture

```
tower-defense/
├─ server.js        HTTP statique + WebSocket RFC 6455 maison, boucle 30 Hz, adresses LAN
├─ sim.js           simulation autoritative : vagues, IA, combat, boutique, invocations
├─ public/
│  ├─ shared.js     constantes, relief, stats d'unités, déplacement (partagé serveur/client)
│  ├─ index.html, style.css, ui.js     écrans, HUD, boutique, minicarte
│  ├─ main.js       réseau, interpolation, prédiction, entrées, caméra, boucle de rendu
│  ├─ gfx.js        renderer, bloom, ciel, jour/nuit, météo      ├─ terrain.js  relief, herbe, arbres (repli)
│  ├─ castle.js     forteresse, escaliers, portes                ├─ models.js   unités procédurales (repli) + machines
│  ├─ assets.js     chargeur glTF, cuisson des animations        ├─ crowd.js    choix des modèles/animations par unité
│  ├─ props.js      bâtiments, accessoires, arbres, rochers      ├─ fx.js       particules, explosions, projectiles
│  ├─ audio.js      sons synthétisés                             ├─ models/     personnages, cheval, décor (glb/gltf)
│  └─ vendor/three  Three.js r170 (+ GLTFLoader, EffectComposer, UnrealBloom, Sky)
└─ test/            fake-clients.js · sim-ai.js · perf.js · bots.js
```

**Netcode** : les clients envoient leurs **entrées** (vecteur de déplacement, point visé, tir, capacités) ; le **serveur simule à 30 Hz** et diffuse l'état complet (~1–11 Ko par paquet selon le nombre d'unités). Le client **interpole** les entités (≈100 ms de retard) et **prédit** son propre déplacement avec la même fonction que le serveur (`stepPlayer`), recalée en douce sur l'état serveur. Les événements (explosions, morts, coups) sont rejoués à l'instant interpolé. Un client lent ne ralentit personne (les paquets sont sautés s'il est en retard). Les parties à 1 joueur utilisent exactement le même chemin.

## Tests réalisés (et limites)

Réalisés pendant le développement :
- `node test/fake-clients.js` : 4 faux clients WebSocket — hôte/non-hôte, démarrage, rôles, baliste refusée sans achat, achats, invocations, plusieurs vagues, événements, cadence de snapshots (~30/s), défaite, changement d'hôte, messages invalides. **Tous les tests passent.**
- `node test/sim-ai.js` : IA alliée qui sort par la porte, **physique (escalier → rempart, saut par-dessus le parapet, mur infranchissable depuis le sol)**, bélier sur la porte, brèche → attaque du donjon, partage de l'or, réparation, ultime, plafond de population, tir de catapulte, **engins du rempart (monter / tirer / quitter)**, **portes (ouverture automatique, verrouillage)**.
- `node test/perf.js` : 8 joueurs, vague 25, ~345 unités : **tick serveur ≈ 0,3 ms** (max ≈ 2,5 ms), paquet max ≈ 11 Ko (≈ 330 Ko/s par client).
- Jeu lancé dans le navigateur intégré (Chrome, GPU NVIDIA) en Bas/Moyen/Élevé, émulation mobile : **aucune erreur console**, ~12 ms par image (≈ 80 FPS) en 1024×768 en Élevé avec **~310 personnages animés** à l'écran sur un GPU NVIDIA T1000 (modeste). Joué : menu, salon, boutique, rôles, cavalier, catapulte (trajectoire), flèches, invocations, ultime, nuit, pluie, défaite, retour au salon, **prise en main d'une catapulte du rempart**, **galerie des modèles animés** (squelettes, chevaliers, cheval, boss), décor modélisé. Connexion via l'IP LAN de la machine vérifiée.

**Non testés** (à faire avec de vrais joueurs) : le **saut et la montée d'escalier au clavier réel** (la physique est testée par script et partagée client/serveur, mais je n'ai pas pu maintenir une touche enfoncée dans le navigateur intégré), le **réglage fin des modèles** (position du cavalier sur sa monture, échelle des armes des squelettes) à ajuster à l'œil, de vrais **amis sur d'autres appareils** (donc aussi le **pare-feu** et l'isolation Wi-Fi), le **tactile réel** (seule la mise en page mobile a été vérifiée en émulation), le **son** (synthétisé, jamais écouté), le capteur de souris verrouillée (`pointer lock` — le navigateur intégré ne le permet pas ; sans lui la visée suit le curseur), l'**équilibrage** (difficulté et économie réglées au jugé, à ajuster selon vos parties), et les performances sur de petites machines/téléphones.

## Dépannage

- **Les amis n'arrivent pas à se connecter** : pare-feu (voir plus haut), même réseau ? même sous-réseau (`10.109.x.x`) ? Wi-Fi isolé ?
- **Port occupé** : lance avec un autre port (`set PORT=4040 && node server.js`).
- **Ça rame** : choisis **Bas**, ferme les autres onglets, ou joue en vue de dessus (`C`). Sur mobile, le mode Bas est automatique.
- **Écran noir / « WebGL indisponible »** : active l'accélération matérielle du navigateur.
- **La souris ne tourne pas la caméra** : clique dans la fenêtre (3ᵉ personne) ; à défaut, maintiens le **clic droit** et bouge la souris, ou utilise la vue de dessus (`C`).
- Pour tester seul : `TD_DEBUG=1` active des commandes de triche de développement (désactivées par défaut).

## Crédits des modèles 3D

Tous les modèles sont des fichiers glTF/GLB **inclus dans `public/models/`** (aucun téléchargement à l'exécution). J'ai allégé les personnages (suppression des animations inutilisées).

- **Personnages** (Chevalier, Barbare, Rôdeur encapuchonné, Squelettes Minion / Guerrier / Voleur / Mage) et leurs armes : **KayKit — Character Pack : Adventurers & Skeletons**, par **Kay Lousberg** (www.kaylousberg.com), licence **CC0** — <https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0> et <https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0>.
- **Bâtiments, accessoires, arbres, rochers** : **KayKit — Medieval Hexagon Pack**, par Kay Lousberg, licence **CC0** — <https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0>.
- **Cheval animé** (`models/horse/Horse.glb`) : modèle d'exemple fourni avec **three.js** (`examples/models/gltf/Horse.glb`, créé à l'origine par mirada). ⚠️ Je n'ai **pas pu vérifier sa licence** (je crois qu'elle impose une attribution, type CC-BY) : suffisant pour un jeu entre amis sur ton réseau, mais **à remplacer si tu comptes diffuser le jeu publiquement**.
- **Three.js** r170 (licence MIT) et ses add-ons (`GLTFLoader`, `EffectComposer`, `UnrealBloomPass`, `Sky`) : <https://threejs.org>.
- Le château, le terrain, les textures (pierre, pavés, bois…), les effets, les sons et la plupart des machines (catapulte, baliste, bélier) sont générés par le code du jeu.

Le style « dessin animé » vient de ces modèles : si tu préfères du plus réaliste, il faudra d'autres packs (par exemple des modèles PBR gratuits type Quaternius ou Kenney, compatibles avec le même chargeur glTF).
