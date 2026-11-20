#!/usr/bin/env bash
# Lancement 24/7 (Linux / macOS / Raspberry Pi).  Exemple :
#   TIKTOK_USERNAME=ton_pseudo ANTHROPIC_API_KEY=sk-ant-... ADMIN_TOKEN=secret ./start.sh
cd "$(dirname "$0")"
[ -d node_modules ] || npm install --no-audit --no-fund
exec node supervisor.js "$@"
