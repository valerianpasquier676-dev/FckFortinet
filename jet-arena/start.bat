@echo off
chcp 65001 >nul
title Jet Arena
cd /d "%~dp0"
node server.js
pause
