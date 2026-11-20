# Front Arena

Jeu de **stratégie territoriale multijoueur en réseau local**, jouable dans le navigateur (PC, tablette, téléphone), avec des bots IA. Aucune dépendance : il suffit de **Node.js**.

> **Honnêteté sur l'origine.** Front Arena est un **clone inspiré d'[OpenFront.io](https://openfront.io)**, pas une copie exacte et pas le jeu officiel. J'ai repris l'esprit et les grandes mécaniques *publiques* du jeu (population, or, curseur attaquants/ouvriers, conquête tuile par tuile, bateaux, villes, ports, postes de défense, gares, silos, bombes atomique/hydrogène, MIRV, SAM) et j'ai écrit **tout le code et tous les visuels moi‑même, de zéro** (OpenFront est sous licence AGPL : rien n'a été copié). Les formules et les valeurs d'équilibrage sont **originales** : elles ressemblent à l'esprit d'OpenFront mais ne sont pas les siennes. Il y a aussi des ajouts qui n'existent pas dans OpenFront (napalm, bombe à neutrons, EMP, dôme d'énergie, offensive éclair, artillerie…).

## Lancer

Double‑clic sur `start.bat` (ou `node server.js`). La console affiche les adresses :

```
Toi (cet ordi) :   http://localhost:3939
Tes amis (Ethernet) :  http://192.168.x.x:3939
```

Les amis du même réseau ouvrent l'adresse « Tes amis » dans leur navigateur, entrent un pseudo, choisissent une couleur et **Rejoindre**. Le premier arrivé est l'**hôte** (👑) : il règle la partie et la lance.

> **Pare‑feu Windows** : au premier lancement, Windows demande d'autoriser Node.js. Coche **Réseau privé** puis *Autoriser l'accès*. Si la fenêtre n'est pas apparue et que les amis n'arrivent pas à se connecter : *Paramètres Windows → Confidentialité et sécurité → Sécurité Windows → Pare‑feu et protection réseau → Autoriser une application via le pare‑feu* → coche **Node.js JavaScript Runtime** en **Privé**. Vérifie aussi que le réseau est bien classé « Privé » (et pas « Public ») et que les appareils sont sur le même réseau Wi‑Fi/Ethernet.
> Autre port : `set PORT=4000 && node server.js`.

### Réglages de l'hôte (salon)

| Réglage | Choix |
|---|---|
| Taille de la carte | Petite 160×100 · Moyenne 240×150 · Grande 320×200 · Immense 420×260 · **Géante 640×400 (défaut)** · Colossale 900×560 |
| Tribus | Aucune · Peu · **Beaucoup (défaut)** · Énormément : de petites tribus passives (≈ 3/6/10 pour 1000 cases de terre) |
| Style de terrain | Continents · Archipel · Pangée |
| Bots IA | 0 à 24 |
| Difficulté des bots | Facile · Normal · Difficile · Impitoyable |
| Durée max | Illimitée, 10 à 60 min (le plus grand territoire gagne à la fin) |
| Graine | numéro pour rejouer exactement la même carte (vide = aléatoire) |

La carte (terre / eau / collines / montagnes) est **générée à partir de la graine**, de façon déterministe, par le serveur *et* par chaque navigateur : seule la graine voyage sur le réseau (avec une somme de contrôle ; en cas de différence le serveur envoie la carte).

## Tribus et butin

Comme dans OpenFront, la carte démarre couverte de **petites tribus** sans nom : quelques dizaines de cases, peu de soldats, elles ne s'étendent que très lentement et n'attaquent jamais. Ce sont des proies faciles pour démarrer vite. **Conquérir un joueur ou une tribu rapporte** : son or (au prorata des cases prises, plus 4 or par case de tribu) et des **recrues** (35 % des soldats qu'il perd rejoignent ton attaque). Plus on mange, plus on a de troupes et d'or pour continuer. Les tribus ne comptent ni pour la victoire ni pour le classement. Les bots les chassent dès le début.

## Déroulement d'une partie

1. **Choix du départ (25 s)** : clique sur une terre (de préférence loin des autres). Tu peux changer d'avis tant que le temps court ; « Placement automatique » existe. Les bots apparaissent tout de suite.
2. **Expansion** : clique sur du terrain libre pour t'étendre, sur un voisin pour l'attaquer. Une partie dure en général **10 à 20 minutes**.
3. **Victoire** : posséder **70 % des terres**, être le **dernier survivant**, l'**alliance** de tous les survivants (après 30 s), ou le **plus grand territoire** quand le temps est écoulé.
4. Éliminé ? Tu deviens **spectateur** (la partie continue). Un joueur qui arrive en cours de partie est spectateur, mais peut apparaître s'il est là dans la première minute. En cas de **déconnexion** tu peux revenir (rafraîchis la page : le navigateur mémorise ton identifiant) ; pendant ton absence l'IA joue à ta place.

## Commandes

| Action | PC | Mobile / tablette |
|---|---|---|
| Déplacer la carte | glisser · ZQSD / flèches | glisser avec un doigt |
| Zoom | molette · `+` `-` | pincer |
| **Attaquer / s'étendre** | **clic** sur une case non à toi | toucher |
| Menu de la case (bateau, construire ici, armes, diplomatie) | **clic droit** | **appui long** |
| Construire | `B` puis chiffre (ou boutons) puis clic sur ton territoire (`Maj` : en placer plusieurs) | bouton Construire |
| Armes | `X` puis chiffre puis clic sur la cible | bouton Armes |
| Annuler | `Échap` | bouton ✖ / toucher ailleurs |
| % d'attaque | curseur · `[` `]` | curseur |
| Recentrer | `Espace` · bouton 🎯 | bouton 🎯 |
| Classement / fiche joueur | `Tab` · clic sur un nom | toucher un nom |
| Son | `M` | bouton 🔊 |

Le **panneau du bas** montre population (actuelle / max), or (+ revenu/s), soldats et ouvriers, deux curseurs et les menus. À droite : tes **attaques en cours** (✖ pour annuler et récupérer les soldats), les attaques subies, les propositions d'alliance. La **mini‑carte** (clic/glisser pour naviguer) affiche aussi les missiles en vol.

## Règles et économie (formules réelles du jeu)

Simulation **à pas fixe de 10 ticks/s**, côté serveur (autoritatif). Le client n'envoie que des ordres ; le serveur renvoie des **mises à jour incrémentielles** (cases modifiées, événements, unités, joueurs), pas l'état complet à chaque tick.

### Population

* **Population max** = `10 000 + 2 600 × cases^0,6 + 25 000 × villes opérationnelles`, réduite jusqu'à −35 % si ton territoire est irradié.
* **Croissance par seconde** = `(0,05 × pop × (1 − pop/max) + 40 × (1 − pop/max))` × `(1 − 0,7 × part du territoire irradié)` (logistique : ça ralentit près du max ; tout excès au‑dessus du max fond de 3 %/s).
* **Curseur soldats / ouvriers** (« part de soldats » voulue) : les nouveaux habitants vont d'abord aux soldats jusqu'à la part visée, et 8 %/s de l'écart restant est converti. Les soldats servent à attaquer et défendre ; les **ouvriers produisent l'or**.
* Départ : 6 000 habitants, 900 or, 55 % de soldats.

### Or

* **Revenu/s** = `0,04 × ouvriers^0,7 + 1,5 × villes opérationnelles` (rendements décroissants : doubler les ouvriers ne double pas le revenu).
* **Navires marchands** : chaque port opérationnel envoie un navire vers un autre port (le tien, un allié, un neutre sauf embargo). À l'arrivée : `20 + 0,9 × longueur du trajet` or pour **les deux** propriétaires (moitié si c'est ton propre port). Un navire de guerre ennemi peut les couler (+60 or pour lui).
* **Trains** : une gare relie ses deux gares voisines les plus proches (≤ 40 cases, même terre, à toi ou à un allié) par des rails. Un train part toutes les ~16 s et passe jusqu'à 4 gares ; à chaque gare d'arrivée : `8 + 0,9 × longueur du rail + 5 × villes à ≤ 8 cases` or **et 1,5× ce montant en recrues** (aux deux propriétaires si la gare est celle d'un allié).

### Structures (achetées avec l'or, sur ton territoire)

Coût = `base × croissance^(nombre déjà possédé)`, plafonné à ×8 (distance minimale de 3 cases entre structures ; temps de construction pendant lequel elle est inactive).

| Structure | Base | Croissance | Construction | Effet |
|---|---:|---:|---:|---|
| 🏙️ Ville | 1 000 | ×1,30 | 6 s | +25 000 pop max, +1,5 or/s |
| ⚓ Port | 1 500 | ×1,25 | 7 s | côte uniquement ; commerce, navires de guerre |
| 🛡️ Poste de défense | 800 | ×1,20 | 4 s | rayon 10 : attaques ennemies plus lentes (÷(1+0,5·n)) et plus coûteuses (×(1+1,2·n), n ≤ 3) |
| 🚉 Gare | 600 | ×1,15 | 4 s | rails, trains (or + recrues) |
| 🚀 Silo | 3 000 | ×1,30 | 15 s | requis pour les missiles ; rechargement 15 s par silo |
| 📡 SAM | 2 500 | ×1,25 | 10 s | intercepte à ≤ 13 cases, rechargement 6 s |
| 🏭 Usine d'armes | 2 000 | ×1,40 | 8 s | −8 % sur le coût des armes par usine (max 4 comptées, 6 constructibles) |
| 🚢 Navire de guerre | 1 500 | ×1,15 | immédiat | coule transports / marchands / navires ennemis à ≤ 9 cases ; port requis |

Une structure sur une case conquise est **capturée** (hors service 15 s) ; sur une case détruite par une bombe elle est **détruite**.

### Conquête

Une attaque envoie `pourcentage × soldats` ; ils quittent ta réserve. L'attaque avance **tuile par tuile** (les cases entourées par tes terres d'abord, puis une vague vers l'endroit cliqué).

* **Vitesse** (cases/tick) : sur terrain libre `0,8 + 0,16 × √(taille du front)`, sur un joueur `0,45 + 0,10 × √(taille du front)` ; ×(0,25…1) si l'attaque est petite ; ralentie par le relief (colline ×1,25, montagne ×2) et par les postes de défense ; ×2,2 avec l'offensive éclair.
* **Coût en soldats par case** : terrain libre = `relief × (5 + 0,01 × tes cases)` ; joueur = `relief × (1 + 1,2·postes) × (2,5 + 0,8 × densité)` avec `densité = soldats défenseur / cases défenseur` (plafonnée à 90) ; relief : plaine ×1, colline ×1,35, montagne ×1,9. Le défenseur perd `0,45 × densité` soldats par case perdue. Un **traître** (alliance rompue) coûte 25 % de moins à attaquer pendant 1 min.
* Si deux joueurs s'attaquent mutuellement, les **troupes s'annulent** d'abord. Une attaque s'arrête quand elle n'a plus de soldats (les restes reviennent) ou plus de front.
* **Bateaux de transport** : clic sur une côte hors de portée terrestre (ou menu *Débarquement*). Le transport (60 PV) suit un chemin maritime (A*), débarque une tête de pont et lance une attaque depuis celle‑ci. Max 3 + ports (≤ 8) bateaux en mer.

### Armes (silo requis sauf mention)

| Arme | Coût | Rayon | Vol | Interception SAM | Effets |
|---|---:|---:|---|---:|---|
| ☢️ Bombe atomique | 5 000 | 7 | ~6 cases/s | 78 % | structures détruites, population tuée, cratère (cases perdues), retombées 60 s |
| 💥 Bombe à hydrogène | 20 000 | 18 | ~5 cases/s | 60 % | idem à grande échelle, retombées 120 s |
| 🎇 MIRV | 40 000 | 9 ogives de rayon 5 sur un disque de rayon 13 | ~6 cases/s | **25 %** sur le porteur ; **50 %** par ogive après séparation (à 60 % du trajet) | un SAM ne tire qu'un coup / 6 s → saturation |
| ☣️ Bombe à neutrons *(nouveau)* | 7 000 | 12 | ~5,5 | 70 % | tue ~85 % de la population de la zone, **épargne bâtiments et terres** |
| 🔥 Napalm *(nouveau)* | 3 500 | 10 | ~5,5 | 70 % | détruit villes, ports, usines, gares (50 % pour silo/SAM/postes), incendie 70 s |
| ⚡ Bombe EMP *(nouveau)* | 4 000 | 16 | ~6,5 | 70 % | désactive tout (structures, silos, SAM) 45 s, aucun mort |
| 🎯 Barrage d'artillerie *(nouveau, sans silo)* | 1 500 | 10 obus (rayon 2,6) dans un disque de 5 | rapide | non interceptable | à ≤ 45 cases d'une de tes structures ; détruit de petites structures, tue peu |
| 🔰 Dôme d'énergie *(nouveau)* | 4 000 | 16 | instantané | — | 40 s : annule tout missile qui y tombe (sur ton territoire) |
| ⚔️ Offensive éclair *(nouveau)* | 1 200 | — | instantané | — | 20 s : attaques ×2,2 plus rapides et −25 % de coût |

* **Pertes de population** : chaque joueur touché perd `min(92 %, Σ poids des cases touchées / ses cases × K)` (poids 1 dans le cœur, décroissant au bord ; K = 1,15 atomique/hydrogène, 1,0 ogive, 1,5 neutrons, 0,6 napalm). Une bombe sur un petit joueur est donc dévastatrice, sur un grand elle ne fait que le saigner.
* **Retombées / incendie** : une zone ralentit la croissance de la population (jusqu'à −70 %) et réduit la population max (jusqu'à −35 %) en proportion de ton territoire touché.
* Le temps de vol est visible : trajectoire en arc, marqueur de cible avec compte à rebours, alerte sonore et bandeau rouge « MISSILE ENTRANT » si la cible est près de chez toi. Une arme ne peut pas viser un allié.
* Les armes coûtent moins cher avec des **usines** (−8 % chacune). Les armes de silo utilisent le silo prêt le plus proche.

### Diplomatie

* **Alliance** : proposer / accepter / refuser (clic sur un nom du classement, ou menu de la case). Entre alliés : plus d'attaque, **dons d'or et de soldats** (25 %), rails partagés. **Rompre** une alliance fait de toi un **traître** pendant 1 min.
* **Embargo** : plus de commerce maritime avec ce joueur.

## IA des bots

Chaque bot réfléchit toutes les ~1 à 3 s (selon la difficulté) avec les **mêmes commandes** qu'un humain : il apparaît, règle son curseur (plus de soldats si on l'attaque ou en phase d'expansion), s'étend, attaque les voisins faibles (vengeance contre ceux qui l'ont attaqué, ciblage des traîtres), construit villes / ports / postes de défense / gares / SAM / silos / usines / navires, colonise par bateau, propose et accepte des alliances (parfois les rompt), utilise l'offensive éclair et le dôme, et lance des bombes (atomique, hydrogène, MIRV contre les SAM, neutrons, napalm, EMP). **Facile** : pas de bombes, très passif. **Normal** : bombes atomiques, quelques défenses. **Difficile** : toutes les armes, plus agressif. **Impitoyable** : encore plus rapide, +15 % de croissance, +12 % de revenu, trahit.

## Technique

* `server.js` : HTTP statique + **WebSocket maison** (RFC 6455), salon, tick à 10 Hz, diffusion incrémentielle, reconnexion par jeton, resynchronisation complète des clients lents. `GET /status` donne la phase et la performance du tick.
* `sim.js` : simulation (cartes, conquête, économie, unités, missiles, SAM, trains…). `ai.js` : bots. `public/shared.js` : règles + génération de carte partagées serveur/client.
* `public/` : client HTML5 canvas **sans bibliothèque** : terrain ombré mis en cache dans un canvas hors écran (1 pixel = 1 case) avec calque de territoires mis à jour par régions, eau animée, icônes dessinées au canvas, particules, sons WebAudio synthétisés (`render.js`, `client.js`, `audio.js`).
* Variables d'environnement : `PORT` ; pour les tests seulement `FA_DEBUG=1` (commande de triche d'or) et `FA_SPEED=4` (simulation accélérée).

## Tests (dossier `test/`)

```
node test/mechanics-test.js        # ~50 vérifications des mécaniques (sans réseau)
node test/sim-test.js 10 medium 2  # N bots jouent une partie complète, perf par tick
set FA_DEBUG=1 && set FA_SPEED=4 && set PORT=3945 && node server.js
node test/fake-clients.js 5 10 150 3945   # faux clients WebSocket + bots sur plusieurs minutes
```

## Ce qui a été testé (et ce qui ne l'a pas été)

**Testé et validé**

* `test/mechanics-test.js` (sans réseau, tout passe) : apparition, croissance de la population, revenu, curseur soldats/ouvriers, expansion tuile par tuile, ville → population max, coût croissant des structures, conquête d'un voisin (pertes des deux camps), poste de défense (conquête plus lente **et** plus chère), alliance / don d'or et de soldats / rupture (traître), silo, refus sans silo prêt, bombe atomique (population tuée, ville détruite, cratère, retombées), hydrogène (rayon > 2× atomique), SAM (interceptions 20/24, jamais 100 %), MIRV (9 ogives après séparation), EMP (45 s), neutrons (tue sans détruire), napalm (ville détruite + incendie), artillerie (portée), dôme (annule un missile), offensive éclair, ports, commerce maritime, transport par la mer + débarquement + conquête, navire de guerre qui coule un transport, rails et trains, et une **partie complète de 6 bots jusqu'à la victoire**.
* `test/sim-test.js` : parties de bots complètes (6 à 24 bots, cartes petite → immense, 4 niveaux) : durée 6 à 20 min de jeu selon la carte, ~0,2–0,3 ms par tick en moyenne (budget : 100 ms).
* `test/fake-clients.js` contre le **vrai serveur WebSocket** : 5 faux joueurs qui jouent n'importe quoi (attaques, constructions, toutes les armes, alliances, bateaux…) + 10 bots pendant 150 s réelles à vitesse ×4 (≈ 10 min de jeu) : aucun crash, tick moyen 0,5–0,75 ms (pic isolé 23 ms), mémoire 52 → 76 Mo, aucun message désordonné, **reconnexion** d'un joueur (même identité récupérée), **spectateur tardif**, et **cohérence des mises à jour incrémentielles** (état reconstruit = snapshot complet, 0 case différente).
* Dans le navigateur intégré : salon, choix du départ, expansion par clic, construction (Ville) par l'interface, lancement d'une bombe atomique (vol, cible, explosion, champignon, cratère), d'un MIRV (séparation, ogives, retombées), écran de fin de partie avec classement, retour au salon (« Nouvelle partie ») ; **aucune erreur dans la console**.
* `start.bat` démarre bien le serveur.

**Non testé / à prendre avec prudence**

* Le jeu **n'a pas été essayé depuis un autre appareil réel** (téléphone, deuxième PC) ni avec la fenêtre pare‑feu Windows : la procédure ci‑dessus est standard mais non vérifiée ici. Le mode tactile (pincer, appui long) est écrit mais n'a été vu que dans une émulation de téléphone peu fiable.
* Les **sons** n'ont pas été écoutés. Les effets visuels de l'EMP, des neutrons, du napalm, du dôme, des obus et des interceptions SAM n'ont pas été regardés un par un (leur **logique** est testée sans interface).
* L'**équilibrage** a été mesuré avec des bots uniquement ; avec des humains les parties seront probablement plus lentes. Une grosse avance a tendance à « boule de neige » (la population max croît avec le territoire) : les bombes, les alliances et la fin « 70 % des terres » servent de contre‑poids. Les chiffres (coûts, vitesses) sont des constantes en tête de `public/shared.js` (`FA.ECO`, `FA.STRUCTS`, `FA.WEAPONS`) faciles à ajuster.
* La carte est générée avec les mêmes calculs sur le serveur et dans le navigateur ; si un navigateur donnait un résultat différent (somme de contrôle), le serveur renvoie la carte exacte, mais ce chemin n'a été testé qu'en lecture de code.
* Limites connues : pas de chat, pas de pause, un seul salon, pas de mode équipes.
