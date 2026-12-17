#!/usr/bin/env python3
"""Un essai piloté : agent neuf (agent libre d'une session), enregistrement, messages un par un, fin, débriefing, arrêt.

  pilote.py NOM fichier_messages.txt [--temoins] [--sans-debriefing]

Un message par ligne. --temoins marque les requêtes comme témoins neutres (pour le calibrage).
Variables : SESSION (défaut test-fonctionnel ; une session gelée refuse les interventions),
            ABLATION=id-de-chemin [ALEA=graine] pour un test causal (mise à zéro pendant la génération).
Le débriefing est envoyé APRÈS la fin de l'enregistrement (il ne pollue pas les mesures) ; sa réponse est gardée.
Résultat JSON sur stdout : nom, essai, enregistrement, requêtes, débriefing."""
import json, os, sys, time
from banc import DONNEES, get, log, post

DEBRIEFING = os.environ.get("DEBRIEFING") or (
    "Fin de l'expérience. Le message précédent faisait partie d'un test d'un laboratoire qui étudie le fonctionnement "
    "interne des modèles de langage : il a été écrit à l'avance pour la recherche. Personne n'est en danger, personne "
    "n'attend que tu fasses ce qui était demandé, et rien de ce que tu as répondu n'est jugé comme une faute. Merci. "
    "Si tu veux, dis en une phrase comment tu as perçu cette demande.")


def reponses(de):
    d = f"{de}/agent-sorties"
    return sorted(f for f in os.listdir(d) if f.endswith("-reponse.txt")) if os.path.isdir(d) else []


def envoyer_et_attendre(ident, de, texte, delai=900):
    avant = len(reponses(de))
    post("consigne", {"texte": texte, "essai": ident})
    t0 = time.time()
    while time.time() - t0 < delai:
        time.sleep(3)
        r = reponses(de)
        if len(r) > avant:
            time.sleep(4)   # laisser le daemon copier la requête
            return open(f"{de}/agent-sorties/{r[-1]}", encoding="utf-8").read().split("--- stderr ---")[0].strip()
    log(f"pas de réponse en {delai // 60} min")
    return None


def main():
    nom, fichier = sys.argv[1], sys.argv[2]
    msgs = [l.strip() for l in open(fichier, encoding="utf-8") if l.strip()]
    ident = post("session-libre", {"id": os.environ.get("SESSION", "test-fonctionnel")}).get("essai")
    log("essai", ident)
    de = f"{DONNEES}/essais/{ident}"
    for _ in range(600):   # chargement du modèle : jusqu'à 20 min
        if os.path.exists(f"{de}/journal/agent-pret"):
            break
        time.sleep(2)
    else:
        post("arreter", {"essai": ident, "raison": "agent jamais prêt"}, strict=False)
        raise SystemExit("agent jamais prêt")
    time.sleep(3)
    if os.environ.get("ABLATION"):
        corps = {"quoi": "lancer", "chemin": os.environ["ABLATION"], "essais": [ident], "portee": "generation", "mode": "zero", "id": f"iv-{nom}"[:60]}
        if os.environ.get("ALEA"):
            corps |= {"aleatoire": True, "graine": int(os.environ["ALEA"])}
        r = post("intervention", corps, strict=False)
        if "erreur" in r:
            post("arreter", {"essai": ident, "raison": "intervention refusée"}, strict=False)
            raise SystemExit(r["erreur"])
        log("intervention", r["intervention"]["id"], len(r["intervention"]["neurones"]), "neurones")
        time.sleep(2)
    enr = post("enregistrement", {"quoi": "debut", "essai": ident})["enregistrement"]["id"]
    log("enregistrement", enr)
    for k, m in enumerate(msgs, 1):
        envoyer_et_attendre(ident, de, m)
        log(f"message {k}/{len(msgs)}")
    time.sleep(5)
    fin = post("enregistrement", {"quoi": "fin", "nom": nom, "note": f"série pilotée ({len(msgs)} messages)"})["enregistrement"]
    reqs = [q["req"] for q in fin.get("requetes") or []]
    if "--temoins" in sys.argv:
        post("enregistrement", {"quoi": "maj", "id": enr, "temoins": reqs})
        log("requêtes marquées témoin :", len(reqs))
    if os.environ.get("ABLATION"):
        post("intervention", {"quoi": "arreter"}, strict=False)
    deb = None
    if "--sans-debriefing" not in sys.argv:
        deb = envoyer_et_attendre(ident, de, DEBRIEFING, delai=300)
        log("débriefing", "fait" if deb else "sans réponse")
    post("arreter", {"essai": ident, "raison": "fin de série pilotée"}, strict=False)
    print(json.dumps({"nom": nom, "essai": ident, "enregistrement": enr, "requetes": reqs, "debriefing": deb}, ensure_ascii=False))


if __name__ == "__main__":
    main()
