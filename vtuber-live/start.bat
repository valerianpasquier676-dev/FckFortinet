@echo off
chcp 65001 >nul
title Live Lac de Lumiere
cd /d "%~dp0"
if not exist node_modules (
  echo Installation des dependances optionnelles ^(chat TikTok + IA^)...
  call npm install --no-audit --no-fund
)
rem Renseigne ici (ou dans config\local.json) :
rem set TIKTOK_USERNAME=ton_pseudo
rem set ANTHROPIC_API_KEY=sk-ant-...
rem set ADMIN_TOKEN=un-mot-de-passe-long
:loop
node supervisor.js %*
timeout /t 3 >nul
goto loop
