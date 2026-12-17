#!/usr/bin/env bash
# Lanceur Brainbench : sert les pages du lab en local (127.0.0.1:8778) si besoin, puis ouvre le banc dans le navigateur.
#   brainbench            ouvrir (démarre le serveur de pages au besoin)
#   brainbench --cockpit  ouvrir directement le cockpit
#   brainbench --arreter  arrêter le serveur de pages
#   brainbench --etat     état du serveur de pages et du daemon
LAB="@LAB@"            # dossier du dépôt, écrit par install.sh
PORT=8778
JOURNAL="${XDG_CACHE_HOME:-$HOME/.cache}/brainbench"
mkdir -p "$JOURNAL"
ecoute() { ss -ltn 2>/dev/null | grep -q "127.0.0.1:$1 "; }
notifier() { command -v notify-send >/dev/null && notify-send -i brainbench "Brainbench" "$1"; echo "$1"; }

case "${1:-}" in
  --arreter)
    [ -f "$JOURNAL/serveur.pid" ] && kill "$(cat "$JOURNAL/serveur.pid")" 2>/dev/null && rm -f "$JOURNAL/serveur.pid" && echo "Serveur de pages arrêté." || echo "Aucun serveur lancé par le lanceur."
    exit 0 ;;
  --etat)
    ecoute $PORT && echo "pages : en ligne (http://127.0.0.1:$PORT)" || echo "pages : arrêtées"
    ecoute 8779 && echo "daemon : en ligne (127.0.0.1:8779)" || echo "daemon : injoignable (sudo bash $LAB/banc/installer-root.sh)"
    exit 0 ;;
esac

[ -d "$LAB" ] || { notifier "Dossier du lab introuvable ($LAB) : relancer install.sh depuis le dépôt."; exit 1; }
if ! ecoute $PORT; then
  cd "$LAB" && nohup python3 -m http.server $PORT --bind 127.0.0.1 >"$JOURNAL/serveur.log" 2>&1 &
  echo $! >"$JOURNAL/serveur.pid"
  for _ in $(seq 20); do ecoute $PORT && break; sleep 0.25; done
fi
ecoute 8779 || notifier "Le daemon du banc ne répond pas : sudo bash $LAB/banc/installer-root.sh (la page l'indique aussi)."
PAGE=banc.html; [ "${1:-}" = "--cockpit" ] && PAGE=cockpit.html
xdg-open "http://127.0.0.1:$PORT/$PAGE" >/dev/null 2>&1 &
