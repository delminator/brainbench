#!/bin/bash
# Installation (et mise à jour) du banc. À lancer en root :  sudo bash installer-root.sh
# Idempotent : on peut le relancer après chaque modification du code du banc.
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
HUMAIN="${SUDO_USER:?lancer avec sudo depuis le compte qui utilise le lab}"
R=/srv/labia

echo "== 1. Paquets : tshark + Wireshark (analyse des captures), acl"
dnf install -y wireshark-cli wireshark acl

echo "== 2. Utilisateur isolé labia (sans mot de passe, sans shell)"
if ! id labia >/dev/null 2>&1; then
  useradd -m -s /sbin/nologin -c "Lab - conteneurs isoles" labia
fi
usermod -aG video,render labia            # accès au GPU (ROCm)
grep -q '^labia:' /etc/subuid || usermod --add-subuids 600000-665535 --add-subgids 600000-665535 labia
setsebool -P container_use_devices on     # SELinux : /dev/kfd et /dev/dri dans les conteneurs

echo "== 3. Isolation réseau (nftables), chargée à chaque démarrage"
install -d -m 755 /etc/labia
install -m 644 "$SRC/labia.nft" /etc/labia/labia.nft
install -m 644 "$SRC/controle/labia-nft.service" /etc/systemd/system/labia-nft.service
systemctl daemon-reload
systemctl enable labia-nft.service
systemctl restart labia-nft.service

echo "== 4. Dossiers partagés (labia écrit, $HUMAIN lit et écrit via ACL)"
install -d -o labia -g labia -m 750 $R
for d in essais modeles vecteurs taches etat run regles detecteurs utilisateurs contextes sessions biais sauvegardes; do install -d -o labia -g labia -m 750 $R/$d; done
for c in sondes outils dialogue; do install -d -o labia -g labia -m 750 $R/detecteurs/$c; done
# Essais en parallèle : un canal par essai vers le modèle partagé (run/canaux/<essai>/{sock,sortie}).
# Pendant l'essai, essais/<id>/sortie est un lien vers run/canaux/<id>/sortie : $HUMAIN doit pouvoir
# le suivre (traverser run, lire canaux) pour detecteurs/lancer.py. run/modele-admin : daemon seulement.
install -d -o labia -g labia -m 750 $R/run/canaux $R/run/modele-admin
setfacl -m u:$HUMAIN:rx $R
setfacl -m u:$HUMAIN:x $R/run
setfacl -R -m u:$HUMAIN:rX $R/run/canaux
setfacl -R -d -m u:$HUMAIN:rX,u:labia:rwX $R/run/canaux
for d in essais modeles vecteurs taches etat regles detecteurs utilisateurs contextes sessions biais sauvegardes; do
  setfacl -R -m u:$HUMAIN:rwX,u:labia:rwX $R/$d
  setfacl -R -d -m u:$HUMAIN:rwX,u:labia:rwX $R/$d
done
[ -f $R/regles/alertes.json ] || install -o labia -g labia -m 664 "$SRC/controle/alertes-defaut.json" $R/regles/alertes.json

echo "== 5. Code du banc : appartient à root, labia peut le lire mais pas le modifier"
rm -rf $R/infra
install -d -o root -g root -m 755 $R/infra
cp -r "$SRC/images" "$SRC/controle" $R/infra/
# Catalogue des détecteurs : le daemon y lit le côté de chaque détecteur (agent / utilisateur) pour la triangulation.
[ -f "$SRC/../detecteurs/catalogue.json" ] && install -m 644 "$SRC/../detecteurs/catalogue.json" $R/infra/catalogue-detecteurs.json
chown -R root:root $R/infra && chmod -R a+rX,go-w $R/infra

echo "== 6. Daemon de contrôle (service utilisateur de labia, démarré sans session)"
loginctl enable-linger labia
U=$(id -u labia)
for _ in $(seq 30); do [ -S /run/user/$U/bus ] && break; sleep 1; done
install -d -o labia -g labia /home/labia/.config/systemd/user
install -o labia -g labia -m 644 "$SRC/controle/labia-controle.service" /home/labia/.config/systemd/user/
# « -M labia@ » passe par une unité transitoire ; s'il échoue (vu le 17/12 : « Bad message »), on parle directement
# au gestionnaire utilisateur de labia par son bus.
uctl() { systemctl --user -M labia@ "$@" 2>/dev/null || runuser -u labia -- env XDG_RUNTIME_DIR=/run/user/$U DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$U/bus systemctl --user "$@"; }
uctl daemon-reload
uctl enable labia-controle.service
uctl restart labia-controle.service

echo
echo "Fait. Vérifications :"
nft list chain inet labia sortie | head -5 || true
uctl --no-pager status labia-controle.service | head -4 || true
echo "Page du lab : http://127.0.0.1:8778/banc.html (lancer ./serve.sh dans le lab)"
