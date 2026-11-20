# 🚗 Annecy Drive

Jeu de conduite 3D **multijoueur en réseau local**, dans le navigateur : on roule dans **Annecy-le-Vieux** (campus USMB : IUT d'Annecy, IAE, bâtiment Tétras, Polytech…) et dans **Annecy** (centre, vieille ville, Palais de l'Isle, lac), reliés par le **vrai réseau routier** d'OpenStreetMap.
Aucun module npm : juste Node.js. Three.js (r170) est fourni en local (`public/vendor/three`). **Le jeu n'a pas besoin d'Internet** pendant qu'on joue.

## Lancer

Double-clique sur **`start.bat`** (ou `node server.js`). Le serveur affiche les adresses à donner aux autres joueurs :

```
Toi (cet ordi) :   http://localhost:4040
Tes amis (Ethernet) :  http://10.x.x.x:4040
```

Port par défaut **4040** (`set PORT=4141 && node server.js` pour en changer). Les temps des courses sont enregistrés dans `records.json` (à côté de `server.js`).

1. **Menu showroom** : choisis la voiture (← →, glisser la souris pour tourner, molette pour zoomer) — fiche technique, courbes couple/puissance, rapports de boîte.
2. **Rouler** : tu apparais près de l'IUT d'Annecy. Échap ouvre le menu : courses, téléportation vers les lieux, réglages, records, aide.

## Contrôles

| Touche | Action |
|---|---|
| Z / W / ↑ — S / ↓ | accélérer — freiner (à l'arrêt : marche arrière) |
| Q D / A D / ← → | tourner |
| Espace | frein à main (dérapages, **score de drift**) |
| H · L | klaxon · phares (auto la nuit tant qu'on n'y touche pas) |
| C | caméra : poursuite / habitacle / capot / vue éloignée |
| R | remise sur la route la plus proche |
| M | grande carte (clic = téléportation) · minicarte en haut à gauche |
| G · E · F | boîte manuelle on/off · rapport supérieur · rapport inférieur |
| T · B | anti-patinage · ABS (on/off) |
| J | rejoindre / démarrer une course ouverte |
| Entrée · Tab | chat (`/heure 22` règle l'heure pour tous) · liste des joueurs |
| F1 · F3 | aide · images par seconde |
| Manette | stick, RT/LT, A (frein à main), B (klaxon), Y (phares), LB/RB (rapports), Back (retour route) |
| Tactile | boutons à l'écran (minimal) |

**Compteur** : compte-tours (×1000 tr/min, zone rouge au rupteur, limiteur), compteur de vitesse (km/h, échelle adaptée à chaque voiture), **rapport engagé** (R, N, 1…8, mode AUTO/MANUEL) et voyants TC / ABS / phares / frein à main / limiteur.

## Modes de jeu

* **Balade libre** dans les deux villes, jour/nuit accéléré (cycle de 30 min, partagé entre joueurs), phares, lampadaires, fenêtres éclairées.
* **Courses** sur le vrai réseau routier : l'itinéraire est calculé par A* dans le graphe OSM (sens uniques respectés), avec points de passage (anneaux orange + faisceau), compte à rebours, grille de départ, classement en direct, flèche vers le prochain point, itinéraire orange sur la carte. Six parcours dont « Campus → Vieille ville » (IUT → Palais de l'Isle, 4,0 km), « Tour du centre d'Annecy » et le « Grand raid Annecy-le-Vieux ⇄ Annecy » (12,6 km). Un joueur ouvre la course, les autres ont 20 s pour la rejoindre (touche J) ; on peut aussi la faire seul.
* **Records par voiture** conservés par le serveur (`records.json`, les 5 meilleurs temps par parcours et par voiture).
* **Score de drift** (chaînes de dérapages avec multiplicateur), affiché dans la liste des joueurs.

## Les voitures et leur physique

Modèle « bicyclette » à 3 degrés de liberté, pas fixe 1/240 s, **le même code côté navigateur et côté Node** (`public/physics.js`) :
couple moteur selon le régime (courbes réelles, y compris frein moteur), boîte avec vrais rapports + pont + rendement, embrayage au démarrage, temps de passage, limiteurs (régime, 250 km/h bridés pour 370Z et RS7), traînée (Cx·S), résistance au roulement, pente du terrain, transfert de charge longitudinal et transversal simplifié, adhérence type Pacejka avec cercle de friction (freiner/accélérer retire de l'adhérence latérale), sous/survirage (traction, propulsion, 4x4 avec répartition 40/60), frein à main, ABS et anti-patinage désactivables, grip réduit sur l'herbe/bas-côté. Un limiteur de braquage (en fonction de la vitesse et de l'adhérence) rend le clavier jouable sans tête-à-queue.

| Voiture | Puissance / couple | Masse | Transmission | 0-100 fiche → **simulé** | Vmax fiche → **simulé** |
|---|---|---|---|---|---|
| VW Polo 6N2 1.4 16V (bleue, usée) | 100 ch (74 kW) · 126 N·m | 1 030 kg | traction, 5 | 11,0 s → **10,7 s** | 188 → **191 km/h** |
| Nissan 370Z Nismo (noire, aileron Nismo) | 344 ch (253 kW) · 371 N·m | 1 500 kg | propulsion, 6 | 5,2 s → **5,0 s** | 250 → **249 km/h** (bridée) |
| Mini Cooper F56 1.5T (noire) | 136 ch (100 kW) · 220 N·m | 1 160 kg | traction, 6 | 7,9 s → **7,7 s** | 210 → **212 km/h** |
| Renault Mégane IV TCe 140 Bose (blanche) | 140 ch (103 kW) · 240 N·m | 1 330 kg | traction, 6 | 9,4 s → **8,7 s** | 205 → **205 km/h** |
| Audi RS7 C7 4.0 TFSI (gris Nardo) | 560 ch (412 kW) · 700 N·m | 1 995 kg | quattro, 8 | 3,9 s → **3,65 s** | 250 → **249 km/h** (bridée) |

Les masses sont « à vide » ; la simulation ajoute 75 kg de conducteur. Le script `node test/physics-test.js` mesure 0-100 km/h et vitesse maxi **avec la vraie boîte automatique du jeu**, plus le freinage 100→0 et l'adhérence latérale en cercle (≈ 0,8-0,9 g selon la voiture), et échoue si un écart dépasse ±10 %.

**Limites honnêtes** : les rapports de boîte et les ponts sont des valeurs typiques du modèle **ajustées** pour retrouver les performances officielles (je n'ai pas les documentations constructeur) ; la Mégane est ~7 % trop rapide au 0-100, l'RS7 ~6 % ; pas de suspension, de turbo à retard, de dégâts ni de pneus qui chauffent ; l'adhérence est une approximation arcade-réaliste, pas une simulation de course.

## Le monde

Données **OpenStreetMap** (API Overpass) récupérées une fois par `tools/fetch-osm.js`, altitudes **EU-DEM 25 m** via OpenTopoData, puis prétraitées par `tools/build-map.js` en `public/data/map.json` (3,9 Mo) et `races.json` :

* 6 254 routes (506 km, classe/largeur/sens/ponts), 14 325 bâtiments (hauteur réelle quand OSM la donne — environ 5 % —, sinon estimée selon le type et le nombre d'étages), lac d'Annecy et canaux (le **Thiou**), 906 zones de parc/forêt/champ, ~35 000 arbres, 19 lieux nommés aux coordonnées vérifiées (Nominatim/Overpass) ;
* l'**IUT d'Annecy est à 45,9205 N / 6,1533 E** (et non vers 6,141 E, qui est le centre d'Annecy-le-Vieux/la mairie) ; Tétras, IAE, Polytech et le restaurant universitaire sont à ~300 m à l'est.

**Liaison Annecy-le-Vieux ⇄ Annecy vérifiée par code** (`node test/route-test.js`, graphe de 30 972 nœuds, composante principale de 28 613 nœuds) : IUT → Palais de l'Isle **4,0 km**, retour 4,2 km ; Tétras → Gare 4,3 km ; IAE → Château 5,2 km ; Mairie d'Annecy-le-Vieux → Pont des Amours 4,1 km. Les chemins de course suivent les routes OSM à moins de 0,1 m.

Rendu : routes en rubans avec marquages et trottoirs, bâtiments extrudés fusionnés par tuiles de 400 m (3 styles de façades : classique à volets, moderne à bandeaux vitrés, industriel ; toits à pans ; fenêtres allumées la nuit), lac à vagues, nuages, ciel physique, étoiles et lune, lampadaires. **Collisions** avec les bâtiments (polygones réels), le lac (masque d'eau de 8 m, sauf sur les ponts) et les limites de la carte ; collisions douces voiture-voiture.

## Réalisme graphique (et ce qui n'est pas du lancer de rayons)

WebGL ne permet pas le vrai ray tracing temps réel. J'approche le rendu avec :
* carrosseries **loftées** (sections lissées : capot, pare-brise, pavillon, hayon, passages de roues), **vernis** (clearcoat), vitres transparentes avec habitacle visible, phares et feux à lentille, calandres texturées (nid d'abeille RS7, grille 370Z, hexagone Mini…), plaques françaises, jantes détaillées (rayons, freins, étriers, boulons), rétroviseurs, aileron Nismo ;
* **reflets dynamiques** : le décor autour de la voiture est rendu dans une cubemap puis filtré (PMREM) pour le vernis, les vitres et les jantes ; ciel physique en lumière ambiante ;
* **qualité Élevée** : ombres 2048 px, occlusion ambiante GTAO, MSAA ×4 et halo (bloom) sur phares/soleil ; **Moyen** : bloom + MSAA + ombres des voitures ; **Bas** : rendu simple. La qualité baisse automatiquement si le jeu passe sous 24 images/s.

## Multijoueur LAN

Serveur HTTP + WebSocket maison (RFC 6455, sans dépendance). Chaque client simule sa voiture et envoie son état ~20 Hz ; le serveur relaie à 20 Hz ; les voitures distantes sont interpolées (retard de 110 ms, extrapolation ≤ 250 ms). Le serveur gère chat (assaini, anti-flood), liste des joueurs, heure partagée, courses (**les points de passage sont validés côté serveur** : séquence + proximité de la dernière position connue) et records. 24 joueurs maximum.

## Tests

| Test | Commande | Ce qu'il vérifie |
|---|---|---|
| Physique | `node test/physics-test.js` | 0-100, Vmax, freinage, g latéral des 5 voitures (±10 %) |
| Réseau | `node test/net-test.js` | serveur réel + 3 faux clients WebSocket : connexions, instantanés, chat assaini, `/heure`, course complète (lobby → départ → points → arrivée), triche refusée, records écrits puis relus après redémarrage |
| Routes | `node test/route-test.js` | liaison IUT ⇄ centre d'Annecy par le graphe, continuité des chemins |
| Faux joueur | `node test/bot.js Alice rs7` | un bot qui roule sur un itinéraire, pour voir le multijoueur seul |

**Testé** : les trois scripts ci-dessus (tous verts) ; le jeu chargé dans le navigateur intégré (menu, chargement de la carte, conduite de la Polo et de la 370Z, boîte automatique, compteur, caméras poursuite/habitacle, collisions, panneau de menu, course complète avec classement et record, deux faux joueurs visibles avec pseudo et minicarte) sans erreur dans la console. Capture d'écran en qualités Moyen et Élevé.
**Non testé / à surveiller** : plusieurs vrais navigateurs sur plusieurs machines du LAN ; la manette et le tactile (code écrit, non essayés) ; le son (synthèse WebAudio, non écouté) ; les performances sur les PC de la salle (le panneau navigateur du test tournait à quelques images/s, ce n'est pas représentatif — la boucle de jeu a été pilotée à la main pour les essais) ; Firefox/Safari ; les très longues sessions.

## Limites connues

Pas de circulation ni de piétons ; routes à plat sur leur terrain (pas de vrais ponts/tunnels, tunnels non dessinés) ; relief issu d'une grille de 100 m (pentes lissées) ; la vieille ville est surtout piétonne dans OSM : ces rues se roulent (zone piétonne) mais ne servent pas aux courses ; le Pont des Amours est piéton ; arbres traversables ; hauteurs de bâtiments souvent estimées ; la carte s'arrête aux coordonnées 45,875-45,935 N / 6,105-6,180 E (le lac continue visuellement au sud mais on ne peut pas y rouler) ; le jeu est conçu pour un LAN de confiance (pas d'authentification).

## Structure

```
server.js            serveur HTTP + WebSocket + courses + records
start.bat            lancement (génère les données si besoin, ouvre le navigateur)
public/              index.html, game.js (boucle, caméra, collisions, courses), physics.js (partagé Node/navigateur),
                     cars.js, world.js, data.js, hud.js, showroom.js, audio.js, net.js, post.js, data/*.json, vendor/three
tools/               fetch-osm.js, fetch-elevation.js, build-map.js (+ raw/ : données brutes OSM, 19 Mo, pour reconstruire hors ligne)
test/                physics-test.js, net-test.js, route-test.js, bot.js
```

Reconstruire la carte : `node tools/fetch-osm.js` puis `node tools/fetch-elevation.js` (Internet requis, une seule fois) puis `node tools/build-map.js`.

## Sources et licences

* **© les contributeurs d'OpenStreetMap — licence ODbL 1.0** (https://www.openstreetmap.org/copyright) : routes, bâtiments, eau, végétation, lieux. Mention obligatoire : elle est aussi rappelée dans le menu *Aide* du jeu.
* Altitudes : EU-DEM 25 m (Copernicus), via OpenTopoData.
* Three.js r170 (MIT) — `public/vendor/three/LICENSE`.
* Marques de voitures citées à titre descriptif ; modèles 3D entièrement procéduraux, créés pour ce projet.
