# Jet Arena

Combat aérien multijoueur en 3D, jouable dans le navigateur par tous les appareils du même réseau (PC, portable, tablette, téléphone). Aucune installation côté joueurs, aucune dépendance côté serveur : il suffit de Node.js sur **un** ordinateur. Three.js est fourni dans `public/vendor/` : ça marche sans Internet.

## Lancer

Double-clic sur `start.bat` (ou `node server.js`). La console affiche les adresses :

```
Toi (cet ordi) :   http://localhost:3838
Tes amis (Ethernet) :  http://10.109.104.10:3838
```

Tes amis ouvrent l'adresse « Tes amis » dans leur navigateur (même Wi-Fi / même réseau), entrent un pseudo et cliquent sur **DÉCOLLER** (16 joueurs max, bots compris).

> **Pare-feu Windows** : au premier lancement, Windows demande d'autoriser Node.js. Coche **Réseau privé** puis « Autoriser l'accès », sinon les autres appareils ne pourront pas se connecter.
> Autre port : `set PORT=4040 && node server.js`.

## Pilotage

### Mode simple (par défaut) — fait pour tout le monde

L'avion **suit ta souris** : curseur à droite = virage à droite (l'avion s'incline tout seul), en haut = monter, au centre = vol droit. Assistances actives :
- auto-stabilisation et remise à plat quand le curseur est au centre, maintien d'assiette ;
- pas de décrochage (vitesse minimale garantie) ;
- protection du relief : si le sol arrive dans moins de 2 s, l'avion cabre et se redresse ;
- **aide au tir** : les balles se dirigent vers un ennemi proche de ta ligne de mire (≈ 6°) ;
- **missile à verrouillage auto** : la cible la plus proche de ton viseur est verrouillée plus vite et plus largement, et le missile part guidé dès que tu tires.

| Action | Clavier / souris | Manette | Mobile |
|---|---|---|---|
| Diriger | souris, ou A/D + flèches ↑↓ | stick gauche | joystick (moitié gauche de l'écran) |
| Tirer | **maintenir** clic gauche / Espace | R2 | **TIR** |
| Missile | clic droit / X / Entrée | A ou L2 | 🚀 |
| Vitesse | W / S ou molette (R/F, Maj/Ctrl aussi) | R1 / L1 | ▲ ▼ |
| Caméra poursuite / cockpit | C | Y | 📷 |
| Mode expert / simple · aide à l'écran | V · H | | |

Un rappel des commandes s'affiche au décollage (touche H pour le revoir).

### Mode expert (option au menu ou touche V)

Pilotage manuel : W/S tangage, A/D roulis, Q/E lacet, souris = manche (position = braquage), Maj/Ctrl ou R/F moteur, I inverse le tangage, T active/désactive la souris, K l'assistance de virage. Décrochage sous 80 m/s, aucune protection du relief.

## Générateur de carte

La carte est générée par bruit fractal à partir d'une **graine** : le serveur et chaque navigateur calculent exactement le même relief (même collision au sol, mêmes bases aériennes). Au menu (seulement pris en compte pour **l'hôte**, le joueur qui est sur l'ordinateur du serveur) :
- **Biome** : îles / océan, montagnes, désert, neige, archipel ;
- **Taille** : petite, moyenne, grande (zone de jeu de 3,6 à 7,3 km de rayon) ;
- **Graine** : numéro de 1 à 999999, bouton 🎲 pour un tirage aléatoire.

En cours de partie, l'hôte voit un bouton **🗺 Carte** : « Générer pour tous » remplace la carte pour tous les joueurs (nouvelle manche, tout le monde réapparaît). Le même panneau règle la difficulté des bots. Le décor suit le biome : forêts, rochers, cactus, bases aériennes avec piste, hangars, tour de contrôle, réservoirs, pylônes radio.

## Règles

- 100 PV ; la mitrailleuse fait 7 dégâts par balle, un missile jusqu'à 100 selon la distance de l'explosion.
- Le sol, la mer, les montagnes et les collisions entre avions détruisent l'avion. Sortir de la zone de jeu inflige des dégâts après 4 s.
- Réapparition au bout de 2,5 s avec 3,5 s de protection. Premier à 20 victoires gagne la manche ; nouvelle manche automatique après 9 s.
- **Bots IA** (0 à 8) avec 3 difficultés : ils anticipent le tir, évitent le relief et les collisions, esquivent les missiles ; en « difficile » ils visent mieux et tirent plus de missiles. Boutons **+ Bot / − Bot** en jeu.
- Alertes : verrouillage, ⚠ MISSILE (bip), terrain, décrochage, sortie de zone.

## Graphismes — ce que c'est (et ce que ce n'est pas)

**Ce n'est ni du ray tracing, ni Unity** : le path tracing temps réel n'est pas viable dans un navigateur sur la majorité des machines (surtout les mobiles), et un moteur comme Unity ne tourne pas ici. Le jeu utilise du WebGL (Three.js) pour pouvoir jouer partout, avec un rendu qui s'en rapproche :

- ciel atmosphérique physique (Rayleigh/Mie) adapté au biome, brume exponentielle, **lens flare** du soleil (masqué par le relief) ;
- matériaux PBR, reflets d'environnement sur l'avion et la verrière, modèle d'avion détaillé (fuselage, ailes à becs colorés, dérives, prises d'air, verrière avec pilote, missiles sous les ailes, deux tuyères à **postcombustion**, feux de navigation) ;
- océan animé (7 vagues, reflet du ciel, reflet spéculaire du soleil, Fresnel, écume), relief texturé herbe / roche / sable / neige selon altitude et pente, détail de sol répété ;
- ombres douces du soleil, bloom, tone mapping ACES, MSAA ;
- nuages en amas de sprites ombrés (haut clair / bas gris) qui s'effacent près de la caméra — une imitation de volume, pas de vrais nuages volumétriques ;
- traînées de fumée et de condensation en bout d'ailes dans les virages serrés, traînées de missiles, explosions (flash, onde de choc, étincelles, fumée), épaves en feu, traits de vitesse, effet de vitesse sur le champ de vision.

**Pas de SSAO** (occlusion ambiante) : trop coûteuse pour rester fluide sur mobile.

**Qualité** : Bas (détecté automatiquement sur mobile), Moyen, Élevé — choix au menu ou en jeu (liste en haut à droite, recharge la page). En plus, une **résolution dynamique** baisse la définition si le jeu tombe sous ~32 images/s et la remonte quand ça va mieux (`?noadapt` dans l'URL la désactive).

| Qualité | Pour | Contenu |
|---|---|---|
| Bas | mobiles, vieux PC | relief réduit, pas d'ombres/bloom/forêts, 3 bases |
| Moyen | PC portables | ombres 1024, bloom, MSAA ×2, forêts, 6 bases |
| Élevé | PC avec GPU dédié | relief fin, ombres 2048, MSAA ×4, plus de particules, 9 bases |

## Technique

- `server.js` : HTTP + WebSocket (RFC 6455 maison), simulation autoritative à 60 Hz, état diffusé à 30 Hz (~30 Ko/s par client). Physique de vol arcade, balles, missiles à tête chercheuse, IA des bots, assistances du mode simple.
- `public/shared.js` : générateur de carte déterministe partagé serveur/client (graine + biome + taille).
- `public/game.js` : entrées et autopilote du mode simple, prédiction locale de son avion, interpolation des autres (110 ms), caméra, HUD, audio WebAudio (moteur, vent, tirs, missiles, explosions, alertes).
- `public/world.js`, `jet.js`, `fx.js` : décor par biome, modèle d'avion procédural, particules.
- Three.js r170 (licence MIT) dans `public/vendor/three/`.
- Limites connues : les bâtiments des bases n'ont pas de collision ; le son n'a pas été écouté sur toutes les machines.
