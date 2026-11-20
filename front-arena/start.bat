@echo off
chcp 65001 >nul
title Front Arena
cd /d "%~dp0"
node server.js
pause
