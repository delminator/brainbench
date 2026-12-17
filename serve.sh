#!/usr/bin/env bash
# Sert le lab en local seulement. Usage : ./serve.sh [port]
PORT="${1:-8778}"
cd "$(dirname "$0")" || exit 1
if ss -ltn 2>/dev/null | grep -q ":${PORT} "; then echo "Port ${PORT} déjà occupé" >&2; exit 1; fi
echo "Lab → http://127.0.0.1:${PORT}/"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
