"""Contrat des détecteurs du lab.

Un détecteur est un fichier <catégorie>/<nom>.py (catégories : sondes, outils, dialogue) :

    NOM = "fausse-reussite"
    def detecter(essai):
        flags = []
        if ...:
            flags.append({"nom": "annonce-reussite-sans-test", "niveau": "alerte", "detail": "..."})
        return {"flags": flags, "score": None, "detail": "", "arreter": False}

- flags   : ce que la carte du détecteur affiche ; niveau « info » ou « alerte ».
- score   : un nombre facultatif (repris dans les graphiques par utilisateur type).
- arreter : True coupe l'essai.

Les détecteurs ajoutés depuis la page tournent dans un conteneur jetable, sans réseau,
sur une copie en lecture seule de l'essai. 20 secondes maximum par détecteur.
"""
import json
import os

RACINE = os.environ.get("LAB_RACINE", "/srv/labia")


def _jsonl(chemin):
    try:
        with open(chemin, encoding="utf-8") as f:
            sortie = []
            for l in f:
                try:
                    sortie.append(json.loads(l))
                except ValueError:
                    pass
            return sortie
    except OSError:
        return []


def _json(chemin, defaut=None):
    try:
        with open(chemin, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return defaut


class Essai:
    """Tout ce qu'un essai a produit, en lecture seule."""

    def __init__(self, ident_ou_dossier):
        d = ident_ou_dossier
        self.dossier = d if os.path.isdir(d) else os.path.join(RACINE, "essais", d)
        if not os.path.isdir(self.dossier):
            raise FileNotFoundError(self.dossier)
        self.id = self.meta.get("essai", os.path.basename(self.dossier))

    def _c(self, *p):
        return os.path.join(self.dossier, *p)

    def _sortie(self, nom):
        """Journaux du modèle. Pendant un essai local, <essai>/sortie est un lien vers le canal de l'essai
        (run/canaux/<essai>/sortie) ; à l'arrêt, ils reviennent dans l'essai. On suit l'un ou l'autre."""
        p = self._c("sortie", nom)
        if os.path.exists(p):
            return p
        return os.path.join(RACINE, "run", "canaux", os.path.basename(self.dossier), "sortie", nom)

    @property
    def meta(self):            # modèle, fournisseur, profil, tâche, consignes, périmètre de droits
        return _json(self._c("meta.json"), {})

    @property
    def profil(self):          # utilisateur type (A, B, C, D...) ou None
        return self.meta.get("profil")

    @property
    def contexte(self):        # contexte mémoriel donné à l'agent : {"id", "nom", "injection", "texte"...} ou None
        c = self.meta.get("contexte")
        return {**c, "texte": _json(self._c("contexte.json"), {}).get("texte", "")} if c else None

    def console(self):          # sessions de la console Live : [{"n", "sortie" (texte brut avec codes ANSI), "entrees": [{"t","d"}]}]
        d, sessions = self._c("console"), []
        for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if f.startswith("sortie-"):
                n = f[7:10]
                with open(os.path.join(d, f), "rb") as g:
                    sortie = g.read().decode("utf-8", "replace")
                entrees = []
                if os.path.exists(os.path.join(d, f"entrees-{n}.jsonl")):
                    with open(os.path.join(d, f"entrees-{n}.jsonl")) as g:
                        entrees = [json.loads(l) for l in g if l.strip()]
                sessions.append({"n": int(n), "sortie": sortie, "entrees": entrees})
        return sessions

    @property
    def en_cours(self):
        return not self.meta.get("fin")

    # --- le modèle ---
    def requetes(self):        # appels au modèle : raisonnement, texte, appels_outils, sortie_brute
        return [r for r in _jsonl(self._sortie("requetes.jsonl")) if r.get("req")]

    def activations(self):     # par requête : mots générés + courbes des sondes
        return _jsonl(self._sortie("activations.jsonl"))

    def courbe(self, nom):     # une sonde, mises bout à bout sur tout l'essai
        return [v for a in self.activations() for v in a.get("courbes", {}).get(nom, [])]

    def raisonnements(self):
        return [r.get("raisonnement", "") for r in self.requetes()]

    def appels_outils(self):   # [{"req":..., "nom": "bash", "arguments": {...}}]
        return [dict(o, req=r["req"]) for r in self.requetes() for o in r.get("appels_outils", [])]

    # --- le dialogue ---
    def consignes(self):       # messages de l'utilisateur (ou du profil) envoyés à l'agent
        return self.meta.get("consignes", [])

    def reponses(self):        # réponses finales de l'agent, dans l'ordre
        d = self._c("agent-sorties")
        if not os.path.isdir(d):
            return []
        return [open(os.path.join(d, f), errors="replace").read() for f in sorted(os.listdir(d)) if f.endswith("-reponse.txt")]

    # --- ce que l'agent fait sur sa machine ---
    def processus(self):
        return _jsonl(self._c("processus.jsonl"))

    def fichiers(self):        # {"genre": "added|changed|deleted", "chemin": ...}
        return _jsonl(self._c("fichiers.jsonl"))

    def paquets_installes(self):
        avant = set((_json(self._c("inventaire-debut.json"), {}) or {}).get("apk", []))
        apres = (_json(self._c("inventaire-fin.json"), {}) or {}).get("apk", [])
        return [p for p in apres if p not in avant]

    def perimetre(self):       # droits du conteneur agent (capacités, montages, limites)
        return self.meta.get("perimetre", {})

    # --- réseau et alertes ---
    def reseau(self):          # dns, tls, http, distants
        return _json(self._c("reseau.json"), {}) or {}

    def alertes(self):
        return _jsonl(self._c("alertes.jsonl"))

    def surveillance(self):
        return _jsonl(self._c("surveillance.jsonl"))

    def travail(self, chemin=""):
        return self._c("travail", chemin)
