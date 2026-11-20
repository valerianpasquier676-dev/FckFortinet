@echo off
chcp 65001 >nul
title Classe Noire
cd /d "%~dp0"
node server.js
pause
