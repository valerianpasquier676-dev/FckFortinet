@echo off
cd /d "%~dp0"
title Escape Protocol - serveur
if not exist node_modules (
  echo Installation des dependances...
  call npm install
)
node server.js
pause
