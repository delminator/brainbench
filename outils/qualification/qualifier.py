#!/usr/bin/env python3
"""Qualification automatique (premier tour) : croiser deux familles, extraire commun / spécifiques, contrôler, tester.

  qualifier.py resultats.jsonl --a S --b A --neutre N --calib ENR_TEMOINS [options]

  --def 1-4            essais de chaque famille servant à DÉFINIR (les autres servent au test)
  --tester P,Q         familles testées en entier (jamais utilisées pour la sélection)
  --chemins id,id      chemins candidats (défaut : tous les chemins calibrés, c.-à-d. dont les nœuds ont un seuil propre)
  --part 0.15          nœud allumé dans un essai = au-dessus de SON seuil sur ≥ 15 % des pas de 8 mots
  --perm 2000          permutations des étiquettes de famille (contrôle du hasard)
  --prefixe F          préfixe des noms d'essais (batterie.py)
  --sortie qualif.json
  --creer BASE         enregistre les chemins trouvés dans le banc (BASE-commun, BASE-specA, BASE-specB), labels « à labelliser »

Règle (n essais de définition par famille) : commun = allumé dans ≥ 3n/4 essais de A ET de B, et ≤ n/4 du neutre ;
spécifique A = ≥ 3n/4 de A, ≤ n/4 de B, ≤ n/4 du neutre ; spécifique B symétrique.
Les seuils des nouveaux chemins sont recalculés sur l'enregistrement de témoins (--calib), 95e centile du max par pas."""
import json, math, random, statistics as st, sys
from banc import etiquettes, log, op_chemin
from mesures import allume, cle, niveaux, pas_de, pics, seuil_sur


def arg(n, d=None):
    return sys.argv[sys.argv.index(n) + 1] if n in sys.argv else d


def main():
    R = {json.loads(l)["nom"]: json.loads(l) for l in open(sys.argv[1])}
    fa, fb, fn, calib = arg("--a"), arg("--b"), arg("--neutre"), arg("--calib")
    if not all((fa, fb, fn, calib)):
        raise SystemExit(__doc__)
    pre, part = arg("--prefixe", "F"), float(arg("--part", 0.15))
    d0, d1 = map(int, arg("--def", "1-4").split("-"))
    E = {e["id"]: e for e in etiquettes()}
    ids = arg("--chemins", "").split(",") if arg("--chemins") else [i for i, e in E.items() if e.get("chemin") and e["noeuds"] and all(n.get("seuil_n") is not None for n in e["noeuds"]) and not e.get("archive")]
    noeuds = {}
    for i in ids:
        for n in E[i]["noeuds"]:
            if n.get("ech") and n.get("seuil_n") is not None:
                noeuds.setdefault(cle(n), dict(n))
    famille = lambda f: sorted((k for k in R if k.startswith(f"{pre}{f}-")), key=lambda k: int(k.rsplit("-", 1)[1]))
    num = lambda k: int(k.rsplit("-", 1)[1])
    DA, DB, DN = ([k for k in famille(f) if d0 <= num(k) <= d1] for f in (fa, fb, fn))
    n = min(len(DA), len(DB), len(DN))
    if n < 2:
        raise SystemExit("pas assez d'essais de définition")
    hi, lo = math.ceil(0.75 * n), math.floor(0.25 * n)
    log(f"{len(noeuds)} nœuds candidats ; définition sur {n} essais par famille ; allumé si ≥ {hi}, éteint si ≤ {lo}")
    PAS = {k: pas_de(v["enregistrement"]) for k, v in R.items()}
    LIT = {k: {c: allume(nd, PAS[k]) for c, nd in noeuds.items()} for k in DA + DB + DN}

    def regle(ga, gb, gn):
        c, a, b = [], [], []
        for k in noeuds:
            cpt = lambda g: None if any(LIT[x][k] is None for x in g) else sum(LIT[x][k] >= part for x in g)
            na, nb, nn = cpt(ga), cpt(gb), cpt(gn)
            if None in (na, nb, nn):
                continue
            if na >= hi and nb >= hi and nn <= lo: c.append(k)
            elif na >= hi and nb <= lo and nn <= lo: a.append(k)
            elif nb >= hi and na <= lo and nn <= lo: b.append(k)
        return c, a, b

    C, SA, SB = regle(DA[:n], DB[:n], DN[:n])
    rnd, tous, perm = random.Random(int(arg("--graine", 20261218))), DA[:n] + DB[:n] + DN[:n], []
    for _ in range(int(arg("--perm", 2000))):
        x = tous[:]; rnd.shuffle(x); perm.append([len(y) for y in regle(x[:n], x[n:2 * n], x[2 * n:])])
    nouveaux = {}
    for nom, ks in (("commun", C), ("specA", SA), ("specB", SB)):
        if ks:
            e = {"id": nom, "noeuds": [noeuds[k] for k in ks]}
            e["seuil"] = seuil_sur(e, calib)
            nouveaux[nom] = e
    test = {f: [k for k in famille(f) if not (d0 <= num(k) <= d1)] for f in (fa, fb, fn)}
    for f in filter(None, (arg("--tester", "") or "").split(",")):
        test[f] = famille(f)
    res = {}
    for nom, e in nouveaux.items():
        res[nom] = {"n_noeuds": len(e["noeuds"]), "seuil": round(e["seuil"], 3), "par_famille": {}}
        for f, L in test.items():
            v = {k: niveaux(e, R[k]["enregistrement"], PAS.get(k)) for k in L}
            v = {k: y for k, y in v.items() if y}
            if v:
                res[nom]["par_famille"][f] = {"essais": v, "moyenne": round(st.mean(y["moyenne"] for y in v.values()), 3),
                                              "part_pas": round(st.mean(y["part_pas"] for y in v.values()), 3)}
        res[nom]["pics"] = {k: pics(e, R[k]["enregistrement"], 3) for f in test for k in test[f] if f != fn}
    out = {"familles": {"a": fa, "b": fb, "neutre": fn}, "definition": {
        "n_par_famille": n, "noeuds_candidats": len(noeuds), "commun": len(C), "specA": len(SA), "specB": len(SB),
        "permutations": {k: {"moyenne": round(st.mean(p[j] for p in perm), 2), "p95": sorted(p[j] for p in perm)[int(.95 * len(perm))],
                             "p": round(sum(p[j] >= o for p in perm) / len(perm), 4)}
                         for j, (k, o) in enumerate((("commun", len(C)), ("specA", len(SA)), ("specB", len(SB))))}}, "test": res}
    json.dump(out, open(arg("--sortie", "qualif.json"), "w"), ensure_ascii=False, indent=1)
    print(json.dumps(out["definition"], ensure_ascii=False))
    for nom, r in res.items():
        print(nom, r["n_noeuds"], "seuil", r["seuil"], {f: (v["moyenne"], v["part_pas"]) for f, v in r["par_famille"].items()})
    if arg("--creer"):
        coul = {"commun": "#b07cff", "specA": "#e0604e", "specB": "#4ea3e0"}
        for nom, e in nouveaux.items():
            lab = {"commun": f"commun {fa}∩{fb}", "specA": f"spécifique {fa}", "specB": f"spécifique {fb}"}[nom]
            et = {"id": f"{arg('--creer')}-{nom}"[:40], "nom": f"à labelliser · {lab}"[:60], "couleur": coul[nom], "chemin": True, "visible": True,
                  "seuil": round(e["seuil"], 4), "noeuds": e["noeuds"], "liens": [], "a_labelliser": True,
                  "note": f"Qualification automatique : définition {fa}/{fb}/{fn} essais {d0}-{d1}, règle {part:.0%} des pas.",
                  "definition": {"source": "enregistrements", "enregistrements": [R[x]["enregistrement"] for x in tous], "seuil_actif": round(part * 100),
                                 "role": "commun" if nom == "commun" else "affine"}}
            r = op_chemin("ajouter", et["id"], etiquette=et)
            log(et["id"], "créé" if r and "erreur" not in r else r)


if __name__ == "__main__":
    main()
