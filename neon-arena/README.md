# Neon Arena

Arène de tir multijoueur en top-down, jouable dans le navigateur par tous les appareils du même réseau (PC, téléphone…). Aucune dépendance : il suffit de Node.js.

## Lancer

Double-clic sur `start.bat` (ou `node server.js`). La console affiche les adresses à donner :

```
Toi (cet ordi) :   http://localhost:3737
Tes amis (Ethernet) :  http://10.109.104.10:3737
```

Tes amis ouvrent l'adresse « Tes amis » dans leur navigateur, entrent un pseudo, et c'est parti (16 joueurs max).

> Au premier lancement, Windows demande d'autoriser Node.js dans le pare-feu : coche **Réseau privé** et autorise.
> Autre port : `set PORT=4000 && node server.js`.

## Commandes

| Action | PC | Mobile |
|---|---|---|
| Se déplacer | ZQSD / WASD / flèches | joystick gauche |
| Viser | souris | joystick droit |
| Tirer | clic gauche / espace | joystick droit (maintenu) |
| Son | `M` | bouton 🔊 |

Boutons **+ Bot / − Bot** : ajoutent des adversaires IA (jusqu'à 6) pour jouer même seul.

## Ulti et mode 3D

- **B** (tout le monde) : ulti, onde de choc autour de soi (60 dégâts + repoussement). Se charge en ~25 s, +25 % par élimination.
- **Mode 3D · lasers** : l'hôte (celui qui joue sur l'ordi du serveur) bascule **pour tous** entre 2D (balles) et 3D (vue à la 3e personne, tirs laser instantanés) avec **T**. En 3D : souris (verrouillée au clic) ou ←/→ pour tourner, W/S avancer, A/D côté.
- Pouvoirs de l'hôte : clic droit / **E** = zone mortelle (rayon 150, recharge 2,5 s).

## Règles

- 100 PV, 5 balles pour tuer ; respawn au bout de 3 s avec 1,5 s d'invulnérabilité.
- 💚 soin (+40 PV), ⚡ tir rapide (8 s) — réapparaissent après un moment.
- Premier à 15 éliminations gagne la manche ; nouvelle manche automatique après 8 s.

## Technique

Serveur autoritatif à 60 Hz (`server.js`, HTTP + WebSocket maison), client canvas avec interpolation (`public/game.js`).
