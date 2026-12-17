"""Accès au daemon du banc et aux enregistrements (commun aux scripts de qualification)."""
import glob, json, os, sys, time, urllib.error, urllib.request

API = os.environ.get("LAB_API", "http://127.0.0.1:8779/api/")
ORIGINE = os.environ.get("LAB_ORIGINE", "http://127.0.0.1:8778")
DONNEES = os.environ.get("LAB_DONNEES", "/srv/labia")   # racine des données du daemon (lecture seule ici)
ENREG = os.path.join(DONNEES, "etat", "enregistrements")
H = {"Origin": ORIGINE, "Content-Type": "application/json"}


def get(p):
    with urllib.request.urlopen(API + p, timeout=60) as r:
        return json.load(r)


def post(p, corps, strict=True):
    req = urllib.request.Request(API + p, data=json.dumps(corps).encode(), headers=H, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        msg = f"{p}: {e.code} {e.read().decode()[:300]}"
        if strict:
            raise SystemExit(msg)
        return {"erreur": msg}


def etiquettes():
    return get("etiquettes")["etiquettes"]


def op_chemin(op, ident, **kw):
    return post("etiquette", {"op": op, "id": ident, "version": get("etiquettes")["version"], **kw})


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, file=sys.stderr, flush=True)


def requetes(enr):
    return sorted(glob.glob(f"{ENREG}/{enr}/req-*.jsonl"), key=lambda p: json.loads(open(p).readline()).get("debut") or 0)
