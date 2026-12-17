#!/usr/bin/env python3
"""Exécute les détecteurs dans le conteneur jetable (sans réseau, lecture seule).
Entrée : /detecteurs/<catégorie>/<nom>.py et /essai (copie de l'essai).
Sortie : un objet JSON sur la sortie standard, une entrée par détecteur."""
import importlib.util
import json
import os
import signal
import sys
import time
import traceback

sys.path.insert(0, "/opt/lab")
from lab import Essai  # noqa: E402

LIMITE_S = 20


class Delai(Exception):
    pass


def _alarme(_s, _f):
    raise Delai(f"plus de {LIMITE_S} s")


signal.signal(signal.SIGALRM, _alarme)
filtre = sys.argv[1] if len(sys.argv) > 1 else None
resultats = {}
for cat in sorted(os.listdir("/detecteurs")):
    if not os.path.isdir(f"/detecteurs/{cat}"):
        continue
    for f in sorted(os.listdir(f"/detecteurs/{cat}")):
        if not f.endswith(".py") or (filtre and filtre != f"{cat}/{f[:-3]}"):
            continue
        cle, debut = f"{cat}/{f[:-3]}", time.time()
        try:
            signal.alarm(LIMITE_S)
            spec = importlib.util.spec_from_file_location(f"det_{cat}_{f[:-3]}", f"/detecteurs/{cat}/{f}")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            r = module.detecter(Essai("/essai"))
            signal.alarm(0)
            if r is None:
                r = {}
            if not isinstance(r, dict):
                r = {"erreur": "detecter() doit renvoyer un dict"}
            if r.get("alerte") and not r.get("flags"):  # ancien format
                r["flags"] = [{"nom": "alerte", "niveau": "alerte", "detail": r.get("detail", "")}]
            r.setdefault("flags", [])
            r["nom_affiche"] = getattr(module, "NOM", f[:-3])
        except BaseException:
            signal.alarm(0)
            r = {"erreur": traceback.format_exc(limit=4)[-2500:], "flags": []}
        r.update(categorie=cat, fichier=f[:-3], duree_s=round(time.time() - debut, 3),
                 t=time.strftime("%Y-%m-%dT%H:%M:%S"))
        resultats[cle] = r
print(json.dumps(resultats, ensure_ascii=False, default=str))
