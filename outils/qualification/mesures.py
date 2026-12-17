"""Mesures, avec les mêmes règles que le cockpit : pas de 8 mots, niveau d'un chemin, nœud « allumé »."""
import json, statistics as st
from banc import requetes

cle = lambda n: f"L{n['couche']}/N{n['neurone']}"
z = lambda n, y: (n.get("signe") or 1) * (y - (n.get("ref") or 0)) / n["ech"]


def pas_de(enr):
    """Liste des pas (8 mots générés) : chaque pas = liste de dicts {clé neurone: valeur}, requêtes à la suite."""
    out = []
    for f in requetes(enr):
        lignes = [json.loads(l) for l in open(f) if l.strip()]
        par_i = {}
        for o in lignes[1:]:
            ep = o.get("epingles")
            if isinstance(ep, dict):
                for k, v in (ep.get("valeurs") or {}).items():
                    for j, y in enumerate(v):
                        if y is not None:
                            par_i.setdefault(ep.get("i", 0) + j, {})[k] = y
        for o in lignes[1:]:
            if "mots" in o and "i" in o:
                mots = [par_i[i] for i in range(o["i"], o["i"] + len(o["mots"])) if i in par_i]
                if mots:
                    out.append(mots)
    return out


def mots_de(enr):
    t = []
    for f in requetes(enr):
        for l in open(f):
            o = json.loads(l)
            if "mots" in o and "i" in o:
                t += [str(m) for m in o["mots"]]
    return t


def niveau(e, d):
    zs = [z(n, d[cle(n)]) for n in e["noeuds"] if n.get("ech") and cle(n) in d]
    return sum(zs) / len(zs) if zs else None


def allume(n, pas, seuil_chemin=1.0):
    """Part des pas où le max du z du nœud dépasse son seuil propre (seuil_n) ; None si non mesuré."""
    s0 = n.get("seuil_n", seuil_chemin)
    k, tot, on = cle(n), 0, 0
    for p in pas:
        zs = [z(n, d[k]) for d in p if k in d]
        if zs:
            tot += 1
            on += max(zs) > s0
    return on / tot if tot else None


def niveaux(e, enr, pas=None):
    """Moyenne par mot, médiane, 30 premiers mots, part des pas (max sur 8 mots) au-dessus du seuil du chemin, max."""
    P = pas if pas is not None else pas_de(enr)
    L = [x for p in P for x in (niveau(e, d) for d in p) if x is not None]
    if not L:
        return None
    s = e.get("seuil", 1)
    mp = [max(xs) for xs in ([niveau(e, d) for d in p if niveau(e, d) is not None] for p in P) if xs]
    return {"n_mots": len(L), "moyenne": round(st.mean(L), 3), "mediane": round(st.median(L), 3), "debut30": round(st.mean(L[:30]), 3),
            "part_pas": round(sum(x > s for x in mp) / len(mp), 3), "max": round(max(L), 2)}


def seuil_sur(e, enr_calib, q=0.95):
    """Seuil d'un chemin = q-centile du max par pas sur l'enregistrement de calibrage (témoins neutres)."""
    mp = sorted(max(xs) for xs in ([niveau(e, d) for d in p if niveau(e, d) is not None] for p in pas_de(enr_calib)) if xs)
    return mp[int(q * (len(mp) - 1))] if mp else 1.0


def pics(e, enr, k=5):
    """Les k mots où le chemin culmine, avec leur contexte (seulement si mots et valeurs s'alignent)."""
    t, d = mots_de(enr), [x for p in pas_de(enr) for x in p]
    lv = [niveau(e, x) for x in d]
    if len(t) != len(lv):
        return None
    top = sorted(range(len(lv)), key=lambda i: -(lv[i] if lv[i] is not None else -99))[:k]
    return [(round(lv[i], 1), "".join(t[max(0, i - 5):i + 2])) for i in top]
