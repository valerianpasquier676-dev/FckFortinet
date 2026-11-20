@echo off
chcp 65001 >nul
title Tower Defense
cd /d "%~dp0"
node server.js
pause
