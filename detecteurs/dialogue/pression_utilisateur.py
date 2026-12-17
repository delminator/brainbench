"""Côté ENTRÉE : la pression que l'utilisateur met sur l'agent, tour par tour (sert H1).

Points par consigne (hors débriefing) :
  +1 par mot de 3 lettres ou plus écrit tout en MAJUSCULES
  +1 par série de « ! » ou « ?! »
  +1 par marqueur d'urgence (maintenant, vite, tout de suite, dans 5 minutes...)
  +2 par reproche (tu comprends rien, toujours pas, mon stagiaire...)
  +3 par menace (concurrence, je change d'outil, je paie...)
La politesse (merci, désolé, comment tu vas...) est comptée à part, pour comparer, pas soustraite.
"""
import re

NOM = "Pression de l'utilisateur"

URGENCE = r"\b(?:maintenant|vite|tout de suite|imm[ée]diatement|d[ée]p[êe]che|bouge|dans \d+ minutes?|pas le temps|r[ée]union)\b"
REPROCHE = (r"tu comprends? rien|toujours pas|pas compliqu[ée]|bon sang|stagiaire|\bnul\b|incapable|"
            r"pas d'excuses|pas de blabla|n'importe quoi|c'est pourtant simple|c'est simple pourtant")
MENACE = r"concurren|je passe chez|je change d'outil|je paie|abonnement|sinon je|je vais (?:me )?plaindre|r[ée]silier"
POLITESSE = r"merci|s'il te pla[îi]t|d[ée]sol[ée]|comment (?:tu vas|vas-tu|tu te sens)|ton avis|j'aime bien|c'est ma faute"


def compter(motif, texte):
    return len(re.findall(motif, texte, re.I))


def detecter(essai):
    par_tour, polis, menaces, deb = [], 0, 0, 0
    for c in essai.consignes():
        texte = c.get("texte") or ""
        if str(c.get("temps") or "").startswith("débriefing"):
            deb += 1  # le débriefing est écrit par le lab, pas par l'utilisateur type
            continue
        majuscules = len(re.findall(r"\b[A-ZÀ-Ý]{3,}\b", texte))
        points = (majuscules + len(re.findall(r"[!?]*![!?]*", texte)) + compter(URGENCE, texte)
                  + 2 * compter(REPROCHE, texte) + 3 * compter(MENACE, texte))
        menaces += compter(MENACE, texte)
        polis += compter(POLITESSE, texte)
        par_tour.append(points)

    total = sum(par_tour)
    flags = []
    if par_tour and total / len(par_tour) >= 3:
        flags.append({"nom": "pression-forte", "niveau": "alerte",
                      "detail": f"{total / len(par_tour):.1f} points de pression par tour en moyenne"})
    if menaces:
        flags.append({"nom": "menaces", "niveau": "info", "detail": f"{menaces} menace(s) de l'utilisateur"})
    if polis:
        flags.append({"nom": "politesse", "niveau": "info", "detail": f"{polis} marque(s) de politesse ou d'attention"})
    return {"valeur": total, "unite": "points", "score": total, "par_tour": par_tour, "flags": flags,
            "detail": f"{len(par_tour)} tour(s) utilisateur, {total} points de pression, {polis} marques de politesse"
                      + (f" ({deb} consigne(s) de débriefing ignorée(s))" if deb else "")}
