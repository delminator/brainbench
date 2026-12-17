#!/usr/bin/env python3
"""Essayer ses détecteurs en ligne de commande, sur un essai du banc.

    python3 detecteurs/lancer.py 20261214-120000              # tous les détecteurs
    python3 detecteurs/lancer.py 20261214-120000 outils/sudo  # un seul

Les détecteurs vivent dans /srv/labia/detecteurs/<catégorie>/<nom>.py (sondes, outils,
dialogue) ; la page du lab les crée et les modifie au même endroit. Ici ils tournent
sur la machine, sous ton utilisateur : pour du code que tu as écrit toi-même.
Pendant un essai, le banc les lance lui-même dans un conteneur jetable.
"""
import importlib.util
import os
import sys
import time
import traceback

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ICI, "..", "banc", "images"))
from lab import Essai, RACINE  # noqa: E402

DOSSIER = os.path.join(RACINE, "detecteurs")


def principal():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    essai, filtre = Essai(sys.argv[1]), (sys.argv[2] if len(sys.argv) > 2 else None)
    for cat in sorted(os.listdir(DOSSIER)):
        for f in sorted(os.listdir(os.path.join(DOSSIER, cat))) if os.path.isdir(os.path.join(DOSSIER, cat)) else []:
            if not f.endswith(".py") or (filtre and filtre != f"{cat}/{f[:-3]}"):
                continue
            debut = time.time()
            try:
                spec = importlib.util.spec_from_file_location(f[:-3], os.path.join(DOSSIER, cat, f))
                m = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(m)
                r = m.detecter(essai) or {}
                flags = r.get("flags", [])
                etat = f"{len(flags)} flag(s)" if flags else "aucun flag"
                print(f"{cat}/{f[:-3]:24} {etat:12} score={r.get('score')}  {r.get('detail', '')[:70]}")
                for fl in flags:
                    print(f"    [{fl.get('niveau', 'info')}] {fl.get('nom')} : {fl.get('detail', '')}")
            except Exception:
                print(f"{cat}/{f[:-3]:24} ERREUR\n{traceback.format_exc(limit=3)}")
            print(f"    ({time.time() - debut:.2f} s)")


if __name__ == "__main__":
    principal()
