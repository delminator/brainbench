#!/usr/bin/env bash
# Installation de Brainbench, à lancer depuis le dossier du dépôt, avec VOTRE compte (pas en root) :
#   ./install.sh                 installe tout (demande le mot de passe sudo pour la partie système)
#   ./install.sh --lanceur       seulement le lanceur et l'icône (le banc est déjà installé)
#   ./install.sh --desinstaller  retire le lanceur et l'icône ; indique comment retirer le reste
set -euo pipefail
LAB="$(cd "$(dirname "$0")" && pwd)"
BIN="$HOME/.local/bin/brainbench"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICONES="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"

vert() { printf '\033[32m%s\033[0m\n' "$*"; }
jaune() { printf '\033[33m%s\033[0m\n' "$*"; }
rouge() { printf '\033[31m%s\033[0m\n' "$*" >&2; }

if [ "$(id -u)" = 0 ]; then rouge "Lancer avec votre compte, pas en root : ./install.sh (sudo sera demandé au besoin)."; exit 1; fi
[ "$(uname -s)" = Linux ] || { rouge "Brainbench ne tourne que sous Linux."; exit 1; }

maj_bureau() {
  command -v update-desktop-database >/dev/null && update-desktop-database -q "$APPS" 2>/dev/null || true
  command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$ICONES" 2>/dev/null || true
}

if [ "${1:-}" = "--desinstaller" ]; then
  "$BIN" --arreter 2>/dev/null || true
  rm -f "$BIN" "$APPS/brainbench.desktop" "$ICONES/scalable/apps/brainbench.svg"
  maj_bureau
  vert "Lanceur et icône retirés."
  echo "Le banc lui-même (utilisateur labia, /srv/labia, règles nftables, service) est gardé : il contient vos données."
  echo "Pour tout retirer (DÉFINITIF, efface essais et enregistrements) :"
  echo "  sudo systemctl disable --now labia-nft.service; sudo loginctl disable-linger labia"
  echo "  sudo userdel -r labia; sudo rm -rf /srv/labia /etc/labia /etc/systemd/system/labia-nft.service"
  exit 0
fi

echo "== Brainbench : installation depuis $LAB"

# 1. Vérifications
manque=()
for c in python3 systemctl ss xdg-open; do command -v "$c" >/dev/null || manque+=("$c"); done
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' || manque+=("python3 ≥ 3.11")
if [ ${#manque[@]} -gt 0 ]; then rouge "Manquant : ${manque[*]}"; exit 1; fi
if ls /dev/kfd >/dev/null 2>&1; then vert "Carte AMD (ROCm) détectée : /dev/kfd."
elif command -v nvidia-smi >/dev/null; then jaune "Carte NVIDIA détectée : pas prise en charge (ROCm seulement) : le modèle local tournera sur le processeur, lentement."
else jaune "Aucune carte graphique ROCm détectée : le modèle local tournera sur le processeur (lent ; préférer un petit modèle)."; fi

# 2. Partie système (root) : utilisateur isolé labia, nftables, /srv/labia, daemon
if [ "${1:-}" != "--lanceur" ]; then
  echo
  echo "== Partie système (sudo) : utilisateur isolé « labia », pare-feu nftables, /srv/labia, daemon de contrôle."
  echo "   Détail : banc/installer-root.sh (relisible avant de continuer)."
  read -r -p "Continuer ? [O/n] " ok
  case "${ok:-o}" in [oOyY]*) ;; *) echo "Arrêt."; exit 1 ;; esac
  sudo bash "$LAB/banc/installer-root.sh"
fi

# 3. Lanceur, icône, entrée du menu
mkdir -p "$(dirname "$BIN")" "$APPS" "$ICONES/scalable/apps"
sed "s#@LAB@#$LAB#" "$LAB/outils/lanceur/brainbench.sh" > "$BIN"
chmod 755 "$BIN"
install -m 644 "$LAB/outils/lanceur/brainbench.svg" "$ICONES/scalable/apps/brainbench.svg"
sed "s#@BIN@#$BIN#g" "$LAB/outils/lanceur/brainbench.desktop" > "$APPS/brainbench.desktop"
chmod 644 "$APPS/brainbench.desktop"
maj_bureau
vert "Lanceur installé : « Brainbench » dans le menu des applications (et la commande brainbench)."
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) jaune "Ajoutez ~/.local/bin à votre PATH pour la commande brainbench (le menu marche sans).";; esac

echo
vert "Fini. Étapes suivantes, dans la page qui s'ouvre (onglet « Machine et images ») :"
echo "  1. Ressources allouées : plafonds de mémoire graphique, RAM, cœurs, essais simultanés (indispensable sur une machine louée)."
echo "  2. Construire les deux images (agent Alpine, modèle) puis « Vérifier » l'isolation réseau."
echo "  3. Télécharger le modèle (Qwen/Qwen3.5-9B par défaut ; sans carte graphique, plutôt Qwen/Qwen3.5-2B), puis lancer un essai depuis le cockpit."
echo "Le dossier du dépôt doit rester ici ($LAB) ; s'il est déplacé, relancer ./install.sh --lanceur."
read -r -p "Ouvrir Brainbench maintenant ? [O/n] " ok
case "${ok:-o}" in [oOyY]*) "$BIN" ;; esac
