# Escape Protocol — labyrinthe coop d'horreur

Jeu multijoueur local (1 à 6) en 3D, façon R.E.P.O. : activer les leviers, rapporter du butin au camion,
ressusciter les copains, puis s'échapper — pendant que 6 ennemis aux IA différentes vous traquent.

## Lancer

```
start.bat            (ou : npm install puis node server.js)
```

Ouvrir `http://localhost:3001`. Les amis sur le même réseau utilisent l'adresse affichée dans la console.
Pour le **chat vocal de proximité**, passer par l'adresse **HTTPS** (port 3443) et accepter l'avertissement du
certificat (le navigateur bloque le micro en HTTP simple). Le certificat est généré dans `cert/` au premier lancement.

Variables : `PORT` (3001) et `HTTPS_PORT` (3443).

## Organisation

| Chemin | Rôle |
| --- | --- |
| `public/` | Client (navigateur) : `index.html`, `js/*.js`, `vendor/three`, `assets/faces/*.png` |
| `public/js/shared.js` | Données partagées client/serveur : ennemis, butin, objets, améliorations, difficultés |
| `server.js` | HTTP/HTTPS, WebSocket `/ws`, lobby, règles, boutique, boucle de simulation à 20 Hz |
| `server/gen.js` | Génération du niveau (labyrinthe, camion, sortie, leviers, butin, objets) |
| `server/ai.js` | IA des ennemis (états 0–10) |

## Boucle de jeu (v2)

1. **Leviers** : tous à activer (le premier réveille et alerte les ennemis).
2. **Quota / revente** : le butin déposé au camion est *vendu*. Le quota (40 % du butin du niveau, +3 %/niveau, max 62 %) ouvre la sortie ;
   le butin vendu **au-delà** rapporte +25 %. Butin rare (coffre-fort dès le niveau 2, couronne dès le 4) : très lourd, planqué au fond d'un cul-de-sac.
3. **Sortie** : à l'ouverture, « la ruée » — chasseur, intercepteur et gardien se postent autour de la sortie, tous les ennemis +6 % de vitesse.
4. **Boutique** : l'argent (revente + surplus + contrats + primes KO + bonus d'équipe) achète 13 améliorations cumulables
   (`UPGRADES` dans `public/js/shared.js`, prix = base × (1 + niveau)) : endurance, santé, lampe, chaussures feutrées, **jambes de feu** (+5 % vitesse),
   **gants de force**, **gilet** (−10 % dégâts), **régénération**, **secouriste**, **arsenal** (pistolet de départ), **kit anti-monstres** (grenade de départ, étourdissements +0,8 s),
   **négociateur** (+10 % de revente), **second souffle** (un coup fatal par niveau te laisse à 35 % PV).

## Trickshots (le show)

Chaque trick rapporte de l'argent à l'équipe ; deux tricks en moins de 10 s se multiplient (×2, ×3, ×4). Détection côté serveur (`trick()` dans `server.js`).

| Trick | Comment | Gain |
| --- | --- | --- |
| 360° NO-SCOPE | tour complet de souris en < 1,3 s puis tir qui touche | 300 € |
| SNIPER | tir qui touche à 20 m ou plus | 200 € |
| LAMPE → BALLE | tirer sur un monstre aveuglé / étourdi | 150 € |
| PANIER ! | lancer du butin (clic droit) de 6 m+, hors camion, pour qu'il atterrisse dans le camion | 250 € |
| BOWLING | cueillir un monstre avec du butin lancé (5 m+) | 120 € |
| STRIKE ! / DOUBLE FLASH | une grenade flash qui étourdit 3+ / 2 monstres | 300 € / 120 € |
| TORÉADOR | frôler la charge de Bouclette (1,35–2,6 m) sans être touché | 200 € |

Les tests automatisés démarrent le serveur avec `EP_TEST=1` (expose `globalThis.__EP`) ; sans cette variable rien n'est exposé.

## IA des ennemis (v2 — `server/ai.js`)

- **Perception** : cône de vision (on peut passer dans leur dos), vue circulaire à courte portée, ouïe, lampe visible de plus loin.
- **Meute** : dès qu'un ennemi te voit, un ordre radio donne à chaque rôle une mission — l'intercepteur se place *devant* toi en suivant ton couloir, le rôdeur arrive *par derrière*, le sprinteur cherche un long couloir droit, le pisteur suit tes traces, le gardien ne quitte pas ses leviers.
- **Flanquement** : A* avec surcoût sur les routes des autres chasseurs → chacun prend un chemin différent.
- **Mémoire** : fouille d'abord dans la direction où tu fuyais, puis culs-de-sac et zones non visitées ; rancune envers qui les a étourdis / tirés dessus.
- **Cible** : ils préfèrent le porteur de butin, le blessé, l'isolé. Ils rôdent autour du camion quand quelqu'un porte du butin.
- **Pression** : +10 % de vitesse et de portée de vue sur 8 minutes. Temps de réaction au repérage (grognement 0,55 s puis accélération).
- Tout le réglage est dans `shared.js` (stats, économie) et en tête de `updateBots` (pression, portées).

## Historique — important

Le **client** (`public/`) est le code d'origine, récupéré le 19/11/2026 depuis le serveur encore actif sur le poste
`INFO10-25` (salle 10) : `http://10.109.110.25:3001`.
Le **serveur** (`server.js`, `server/`) est une **réécriture** à partir du protocole que le client attend ; le code serveur
d'origine n'était pas récupérable à distance. Le comportement peut donc différer de l'original (équilibrage, IA, génération
de carte). Si le dossier d'origine existe encore sur `INFO10-25`, le récupérer et le comparer.

## Protocole (JSON sur WebSocket `/ws`)

Client → serveur : `join` `ready` `settings` `start` `chat` `st` (état 20 Hz) `interact` `drop` `throw` `use` `shoot` `buy` `next`
`lobby` `speaking` `noise` `rtc`.
Serveur → client : `welcome` `full` `roster` `lobby` `level` `snap` (joueurs / ennemis / têtes) `ev` (événements) `self` `contracts`
`chat` `rtc` `complete` `shop` `gameover`.

États d'ennemi : 0 dormant · 1 patrouille · 2 enquête · 3 chasse · 4 fouille · 5 récupère · 6 charge (préparation) · 7 charge ·
8 fatigué · 9 pistage · 10 KO.
