@echo off
chcp 65001 >nul
title Annecy Drive
cd /d "%~dp0"
if not exist public\data\map.json (
  echo Les donnees de la carte sont absentes : generation depuis tools\raw ...
  node tools\build-map.js
)
rem Ouvre le jeu dans le navigateur par defaut (le serveur demarre juste apres)
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:4040"
node server.js
pause
