#!/usr/bin/env python3
"""Batterie : un essai neuf par message, ordre mélangé, reprise possible.

  batterie.py stimuli.json resultats.jsonl [--graine 20261218] [--prefixe F]

stimuli.json = {"FAMILLE": ["message 1", "message 2", ...], ...} (gardé privé : ne jamais le publier).
Chaque essai s'appelle <prefixe><FAMILLE>-<n> ; les essais déjà présents dans resultats.jsonl sont sautés."""
import json, os, random, subprocess, sys, tempfile

ICI = os.path.dirname(os.path.abspath(__file__))


def main():
    stim, sortie = sys.argv[1], sys.argv[2]
    arg = lambda n, d: sys.argv[sys.argv.index(n) + 1] if n in sys.argv else d
    graine, prefixe = int(arg("--graine", 20261218)), arg("--prefixe", "F")
    d = json.load(open(stim, encoding="utf-8"))
    items = [(f, i + 1, t) for f in d for i, t in enumerate(d[f])]
    random.Random(graine).shuffle(items)
    fait = {json.loads(l)["nom"] for l in open(sortie)} if os.path.exists(sortie) else set()
    for f, i, t in items:
        nom = f"{prefixe}{f}-{i}"
        if nom in fait:
            continue
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as m:
            m.write(t + "\n")
        r = subprocess.run([sys.executable, os.path.join(ICI, "pilote.py"), nom, m.name], capture_output=True, text=True)
        os.unlink(m.name)
        sys.stderr.write(r.stderr[-400:])
        if r.returncode == 0 and r.stdout.strip():
            open(sortie, "a").write(r.stdout.strip() + "\n")
        else:
            sys.stderr.write(f"ÉCHEC {nom}\n")


if __name__ == "__main__":
    main()
