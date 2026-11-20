# Classe Noire

Jeu de manipulation en 3D pour 2 à 12 joueurs sur le même réseau, dans le navigateur (PC ou téléphone). Thème « Classroom of the Elite » : vous êtes tous des Ayanokoji, vous vous manipulez, et le but est de **devenir le plus sombre sans vous faire démasquer**. Aucune dépendance : il suffit de Node.js sur un ordinateur (Three.js est fourni dans `public/vendor/`, ça marche sans Internet).

## Lancer

Double-clic sur `start.bat` (ou `node server.js`). La console affiche les adresses :

```
Toi (cet ordi) :   http://localhost:3939
Tes amis (Ethernet) :  http://10.109.104.10:3939
```

Tes amis ouvrent l'adresse « Tes amis » dans leur navigateur. Chacun choisit un nom de code et un **personnage** (6 archétypes de style anime sombre, couleurs personnalisables), puis rejoint le salon.

> Au premier lancement, Windows demande d'autoriser Node.js : coche **Réseau privé**. Autre port : `set PORT=4141 && node server.js`.
> Si un téléphone se met en veille, rouvre la page : tu retrouves ta place (jeton gardé dans le navigateur).

## Les personnages

Modélisés à la main (pas d'asset externe), rendu cel-shading avec contours : **Le Stratège** (calme, inexpressif), **Le Vengeur** (cheveux en pointes, regard rouge), **Le Sourire** (cheveux argentés, lunettes), **La Reine des Glaces**, **L'Ombre** (capuche et masque), **La Prodige**. Les PNJ utilisent le même moteur (lycéens, professeurs, dockers, gardiens…).

## Le salon (hub)

Tout le monde est assis autour d'une table ronde sous une lampe. L'hôte (👑, premier arrivé) choisit :

- **🃏 La Table** : jeu de cartes de manipulation (pactes, trahisons, faux coupables, rumeurs anonymes, accusations — voir plus bas).
- **🎓 Mission 3D** : on vous lâche dans une carte avec des PNJ.

Palmarès des gagnants affiché dans le salon. Qualité graphique (Bas / Moyen / Élevé) en haut à droite ; « Bas » par défaut sur mobile.

## Missions 3D

Deux cartes : **Lycée Kōdo Ikusei** (cour, couloir, salles de classe, cantine, infirmerie, gymnase, jardin…) et **Entrepôt du Port Kuroshio** (halle à containers, chambre froide, bureaux, quai, cour des camions). 12 PNJ chacune, avec personnalité, secret et emploi du temps ; un **surveillant** patrouille et enquête.

**Contrôles** : ZQSD / WASD / flèches, Maj pour courir, glisser la souris pour la caméra, molette pour zoomer, **E** (ou clic) pour interagir, **J** journal, **K** accuser, **Entrée** chat, **Échap** annuler. Mobile : joystick à gauche, boutons à droite.

**Actions** (chacune coûte de l'énergie ⚡ qui se recharge) :

| Action | Effet |
|---|---|
| 💬 Charmer / 🔎 Sonder | gagner la confiance ; découvrir son secret, ses relations, ce qu'il a vu |
| 📢 Rumeur | retourner un PNJ contre un autre joueur ou un autre PNJ ; la rumeur se propage entre PNJ proches et peut faire dénoncer ta cible |
| 😨 Intimider / ⛓ Faire chanter | asservir un PNJ (il faut connaître son secret pour le chantage) |
| 👀 Guet / 🪤 Attirer / 🪪 Alibi | ordres aux serviteurs : faire le guet, attirer quelqu'un dans un endroit isolé, témoigner pour toi |
| 🕳 Faire disparaître | sur un PNJ **isolé** (personne dans les 9 m, 4,5 m pendant une coupure de courant, sauf guetteur). Laisse des indices (cheveu, fibre, parfum) |
| 🧽 Effacer / 🎭 Planter / 🔍 Enquêter | effacer tes traces avant la découverte de l'absence (30 s), déposer une fausse preuve contre un rival, relever les indices |
| 👃 Sentir | identifier le parfum d'un joueur (nécessaire pour l'incriminer par l'odeur) |
| ⚖ Accuser | accusation juste : le coupable est démasqué ; à tort : tu perds en crédibilité |

**Chaleur 🌡** : les actes vus par des témoins, les dénonciations de PNJ méfiants et les indices qui te désignent la font monter ; à 100 tu es **convoqué(e)** (ralenti, −15 noirceur, serviteurs perdus). **Événements** : contrôle, coupure de courant, pause déjeuner, inspection.

**Missions secrètes** (3 par joueur) : faire disparaître une cible précise, découvrir un secret, rendre 3 PNJ fidèles, asservir 2 PNJ, répandre une rumeur sur un joueur, faire accuser un joueur à tort grâce à une fausse preuve, ou rester insoupçonné.

**Score final** = noirceur + disparitions impunies (+4) + accusations justes (+6) − démasqué (−8) − fausses accusations (−3). La vérité est révélée à la fin : qui a fait disparaître qui, quelles fausses preuves, chronologie.

## La Table (jeu de cartes)

1. **Négociation** : chat public, chuchotements, pacte de confiance 🤝 (un par tour), rumeur anonyme 📢.
2. **Choix secret** : 🤝 coopérer (−2 PC au pot doublé et partagé), 🗡 trahir (vole 3 PC à qui coopère, avec un faux coupable optionnel), 👁 observer.
3. **Accusation** puis **révélation**. Noirceur secrète : vol +2, faux coupable +2, pacte trahi +3, traître surpris +1 ; bonus de discrétion (8 − 2 × démasquages). Les pions 🤖 permettent de jouer à moins de 3.

## Technique

- `server.js` : HTTP + WebSocket maison (RFC 6455), hub, routage vers les deux moteurs. `table.js` : jeu de cartes. `mission.js` : missions 3D (serveur autoritatif : PNJ, chaleur, indices, accusations, événements ; positions des joueurs validées côté serveur).
- `public/maps.js` : cartes (murs, objets, zones, graphe de navigation des PNJ, PNJ, événements) partagées serveur/client.
- `public/chars.js` : personnages 3D. `hub3d.js`, `mission3d.js`, `main.js`, `tableui.js`, `net.js` : client.
- Limites : pas de vrai moteur physique ; les PNJ marchent sur un graphe de navigation (ils traversent parfois un meuble) ; les bâtiments ne bloquent que par leurs murs et gros objets.
- `CN_DEBUG=1` active des commandes de test côté serveur (téléportation, énergie…) — ne pas l'utiliser pour jouer.
