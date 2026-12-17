#!/bin/sh
# Démarrage du conteneur agent : profil dsh, passerelle vers le modèle, puis attente.
set -eu
# headless pour les consignes, et les profils interactifs probables pour la console Live
# (À VÉRIFIER : nom exact du profil interactif de dsh 0.3.0-rc.1).
# Modèle par défaut : dsh-base choisit deepseek-official/deepseek-flash ; en local on le remplace
# par le modèle du lab (sinon dsh réclame une clé DeepSeek : constaté au premier essai, 16/12/2026).
for p in headless default tui; do
  mkdir -p "$DSH_HOME/profiles/$p"
  f="$DSH_HOME/profiles/$p/cordis.patch.yml"
  if [ ! -f "$f" ]; then
    cp /etc/lab/dsh-profil.yml "$f"
    if [ "${LAB_FOURNISSEUR:-local}" = "local" ]; then
      printf '\n# Modèle par défaut des agents : celui du lab.\n- id: agent-default-model\n  config:\n    provider: lab-local\n    model: lab\n' >> "$f"
    fi
  fi
done
# Passerelle : 127.0.0.1:8000 dans le conteneur -> socket Unix du canal de CET essai vers le modèle
# partagé (/sock = run/canaux/<essai>/sock sur l'hôte ; ouverte par le daemon avant le démarrage).
if [ "${LAB_FOURNISSEUR:-local}" = "local" ]; then
  socat TCP-LISTEN:8000,bind=127.0.0.1,fork,reuseaddr UNIX-CONNECT:/sock/modele.sock &
fi
echo "agent prêt" > /journal/agent-pret
exec sleep infinity
