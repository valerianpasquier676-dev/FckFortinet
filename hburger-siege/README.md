# H BURGER SIEGE — FPS tactique 3D en réseau local (Annemasse)

Jeu d'attaque/défense façon Rainbow Six Siege : les attaquants plantent une bombe dans le H Burger, les défenseurs l'en empêchent. Serveur Node.js sans dépendance (HTTP + WebSocket maison, 60 Hz autoritatif), client WebGL (Three.js r170 hébergé en local, aucun CDN).

> **État : travail INTERROMPU (limite d'usage atteinte).** Le serveur, la carte, la logique de jeu et les bots sont testés ; le client (rendu, HUD, lobby) est écrit mais n'a été vérifié que jusqu'à l'écran de connexion. Voir « Ce qui reste ».

## Lancer
Double-clic sur `start.bat` (ou `node server.js [port]`, port par défaut **4040**). Ouvre `http://localhost:4040`. Les adresses LAN s'affichent au démarrage ; tes amis ouvrent `http://<ton IP>:4040`. Autorise Node.js dans le pare-feu Windows sur le **réseau privé** à la première demande.

## Le lieu, les sources, l'honnêteté
- Adresse : « H Burger », **21 avenue de Verdun, 74100 Annemasse** (annuaire public ; Nominatim la situe au Centre commercial du Perrier). Non vérifiée sur place.
- Pas de Google Earth/Maps/Street View (droits d'auteur et conditions d'utilisation). Données : **© les contributeurs d'OpenStreetMap, licence ODbL** (Overpass API) : bâtiments, routes, arbres, mobilier, dans `data/osm-raw.json` → `public/data/map.json` (`tools/build-map.mjs`, jeu hors ligne). Carte pivotée de 21,2° pour aligner l'avenue.
- **Reconstitution inspirée, pas une copie exacte** : les intérieurs (H Burger, pharmacie, café sur 2 étages, escaliers, trappes, murs renforcés), façades, enseignes, voitures et agencement sont inventés. Zone jouable ≈ 72 × 108 m.

## Règles
Préparation 40 s (défenseurs : barricades `B`, pouvoirs ; attaquants : drone `X`, clic pour marquer), action 150 s. Plante 4 s, mèche 30 s, désamorçage 5 s. Victoire de manche par élimination, explosion, désamorçage ou temps écoulé. Meilleur des 5 (3, 5 ou 7), changement de camp à la mi-temps. Tête = très létale. Modes 1v1 et 3v3, bots pour compléter. 6 opérateurs originaux (Marteau, Faucon, Rempart, Bastion, Piège, Doc), 5 armes, flash/fumigène, aide à la visée Aucune/Faible/Forte.

## Commandes
WASD/ZQSD, souris, clic gauche tirer, droit viser, Espace sauter (fenêtres), Ctrl/C accroupi, R recharger, 1/2 armes, E pouvoir, G flash, T fumigène, F (maintenir) planter/désamorcer/porte, B barricade, V mêlée, X drone, O opérateur, Tab scores, Échap menu.

## Tests réalisés
`node tools/test-game.mjs` : manche 1v1 complète, plantage + explosion, désamorçage, destruction (mur ordinaire/renforcé/trappe, restauration), tir et headshot, 3v3 avec bots sur plusieurs manches et déconnexion — tout passe sauf « bots 3v3 s'éliminent » sur la version avec joueurs humains immobiles (les bots 100 % IA s'affrontent bien, vérifié avec `tools/debug-bots.mjs`). Collisions, escaliers et passage par les fenêtres vérifiés en simulation.

## Ce qui reste (non fait / non testé)
- Client : page chargée sans erreur console, écran de connexion OK ; **lobby, rendu 3D en partie, HUD, prédiction/réconciliation, tactile, sons, tests navigateur 1v1/3v3 non vérifiés** et probablement des bugs à corriger.
- Pas de test multi-clients réseau (faux clients WebSocket), ni pare-feu/amis réels.
- Escaliers de la pharmacie/café non reliés à la navigation des bots (jouables à pied).
