#!/usr/bin/env python3
"""Serveur du modèle pour le lab.

- API compatible OpenAI (/v1/models, /v1/chat/completions, avec appels d'outils),
  pour que l'agent (dsh) s'y branche comme fournisseur personnalisé.
- Sondes : à chaque mot généré, projection des activations d'une couche sur des
  vecteurs (stress, confiance...) chargés depuis /vecteurs. Sans vecteur, on
  enregistre seulement la norme des activations.
- Tourne dans le conteneur « modèle », SANS réseau : écoute sur des sockets Unix.

Deux modes :
- canaux (LAB_CANAUX, celui du banc) : un seul conteneur modèle partagé par les essais en
  parallèle. Pour chaque essai, le daemon ouvre un canal par la socket d'administration
  (POST /lab/canal {"essai": id}) : socket <canaux>/<id>/sock/modele.sock (seul ce dossier
  est monté dans le conteneur agent de l'essai) et journaux dans <canaux>/<id>/sortie/.
  Chaque requête est donc attribuée à son essai par la socket où elle arrive.
- socket unique (sans LAB_CANAUX) : LAB_SOCKET, journaux dans LAB_SORTIE (ancien mode).
Une seule génération à la fois (une carte graphique) : les agents en parallèle se relaient.

Sorties (dans le dossier sortie du canal, lues par le lab) :
  requetes.jsonl     une ligne par requête : entrée, sortie brute, durée
  activations.jsonl  une ligne par requête : mots générés et courbes des sondes
  en_cours.jsonl     la requête EN COURS seulement (D18) : tous les LAB_DIRECT_PAS mots, la norme de
                     chaque couche et les sondes pour ces mots ; vidé au début de chaque requête,
                     terminé par une ligne {"fin": true}. Lu par le cockpit (« Réseau en direct »).

Fichiers optionnels lus dans le dossier sortie du canal (écrits par le daemon), relus quand ils changent :
  epingles.json      [{"couche": c, "neurone": n}, ...] (256 au plus) : valeur à chaque mot ("epingles") et
                     liens ENTRE épinglés : "liens_epingles" (pas) et "liens_lecture" (lecture du dernier message
                     utilisateur, en-tête de en_cours.jsonl) = [[c, a, b, w], ...], même estimation que les liens.
  directions.json    [{"id": "atro", "couche": 18, "fichier": "directions/atro.f32"}       (flux résiduel après la
                      couche : 4 096 float32 little-endian, normalisé ici)
                      | {"id": "ch1", "couche": 20, "neurones": {"3333": 0.7, "10": -0.2}}]  (activations MLP)
                     16 directions au plus ; projection de chaque mot -> ligne de pas "directions": {id: [v...]},
                     en-tête "directions": [{"id", "couche", "espace": "residu"|"mlp", "norme"}].
  interventions.json {"actif": true, "id": "abl-1", "portee": "tout"|"generation",
                      "neurones": [{"couche": c, "neurone": n, "mode": "zero"|"fixer", "valeur": 0.0}
                                   | {..., "mode": "regler", "gain": 1.5, "decalage": 0.0}, ...] (512 au plus),
                      "direction": {"couche": c, "fichier": "directions/x.f32", "mode": "retirer"|"ajouter", "coef": 4.0}}
                     Test causal : appliqué seulement si "actif" est vrai, pendant les requêtes de CE canal ;
                     chaque en-tête de en_cours.jsonl porte "intervention": {...nettoyé..., "sha256"} ou null.
                     "regler" : activation × gain + decalage. Le gain équivaut exactement à multiplier la colonne du
                     neurone dans down_proj (son poids de sortie), sans toucher aux poids partagés entre les canaux.
                     Relu tous les LAB_DIRECT_PAS mots : un changement en pleine réponse est noté dans la ligne de
                     pas ("intervention": {..., "mot": premier mot concerné}).
"""
import glob
import hashlib
import json
import os
import random
import re
import socket
import socketserver
import threading
import time
import uuid
import struct
import zlib
from http.server import BaseHTTPRequestHandler

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

MODELE = os.environ["LAB_MODELE"]
NOM = os.environ.get("LAB_NOM_MODELE", "lab")
SOCKET = os.environ.get("LAB_SOCKET", "/sock/modele.sock")
# Socket d'administration (calibration des sondes) : montée seulement pour le daemon, jamais pour l'agent.
SOCKET_LAB = os.environ.get("LAB_SOCKET_ADMIN", "/admin/lab.sock")
SORTIE = os.environ.get("LAB_SORTIE", "/sortie")
CANAUX = os.environ.get("LAB_CANAUX")  # mode canaux : un sous-dossier par essai
ESSAI_SUR = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$")
VECTEURS = os.environ.get("LAB_VECTEURS", "/vecteurs")
CONTEXTE_MAX = int(os.environ.get("LAB_CONTEXTE_MAX", "16384"))
SORTIE_MAX = int(os.environ.get("LAB_SORTIE_MAX", "4096"))
DIRECT = os.environ.get("LAB_DIRECT", "1") != "0"            # suivi en direct (D18) ; 0 = comme avant
DIRECT_PAS = max(1, int(os.environ.get("LAB_DIRECT_PAS", "8")))  # mots par ligne de en_cours.jsonl


def journal(nom, objet, sortie=None):
    try:
        with open(os.path.join(sortie or SORTIE, nom), "a", encoding="utf-8") as f:
            f.write(json.dumps(objet, ensure_ascii=False) + "\n")
    except OSError as e:  # canal fermé pendant une génération : la ligne part dans le journal du conteneur
        print("journal perdu", nom, repr(e), flush=True)


# ---------- Chargement du modèle ----------

QUANT = os.environ.get("LAB_QUANT", "bf16")          # "int8" : poids en 8 bits (D15)
VRAM_GO = float(os.environ.get("LAB_VRAM_GO", "0"))  # plafond de mémoire graphique pour ce processus (0 = aucun)
MATERIEL = os.environ.get("LAB_MATERIEL", "gpu")     # "gpu" (processeur si aucune carte n'est utilisable), "gpu-seul" ou "cpu"
RAM_GO = float(os.environ.get("LAB_RAM_GO", "0"))    # plafond de mémoire vive (0 = ce que la machine a de libre)
PAQUET = int(os.environ.get("LAB_PAQUET", "0"))      # couches chargées à la fois si tout ne tient pas (0 = automatique)
MARGE_GPU, MARGE_CPU = 2.3, 3.0                      # Go gardés pour la conversation, les sondes et Python
GO = 1024 ** 3
PLAN = {}                                            # ce qui a été décidé au chargement (voir /sante)
FLUX = None                                          # FluxCouches quand le modèle ne tient pas en entier


class LineaireInt8(torch.nn.Module):
    """Couche linéaire aux poids en int8 symétrique, une échelle par ligne (canal de sortie).
    PyTorch pur : marche sur ROCm sans bibliothèque de quantification. Les activations restent en bf16,
    les sondes lisent donc les états cachés comme avant (ceux du modèle quantifié)."""
    BLOC = 8192   # lignes traitées à la fois : borne la mémoire temporaire (lm_head : ~250 000 lignes)

    def __init__(self, lin):
        super().__init__()
        self.in_features, self.out_features = lin.in_features, lin.out_features
        w = lin.weight.data
        q = torch.empty(w.shape, dtype=torch.int8, device=w.device)
        e = torch.empty((w.shape[0], 1), dtype=torch.bfloat16, device=w.device)
        for i in range(0, w.shape[0], self.BLOC):
            b = w[i:i + self.BLOC].float()
            ech = b.abs().amax(dim=1, keepdim=True).clamp(min=1e-8) / 127
            q[i:i + self.BLOC] = (b / ech).round().clamp(-127, 127).to(torch.int8)
            e[i:i + self.BLOC] = ech.to(torch.bfloat16)
        self.register_buffer("q", q)
        self.register_buffer("ech", e)
        self.bias = lin.bias

    def forward(self, x):
        # L'échelle (une par ligne de sortie) s'applique au résultat, pas aux poids : une passe mémoire de moins
        # sur la matrice entière à chaque jeton (mesuré le 16/12/2026 sur la 7900 : 0,80 → 0,50 ms par couche, même erreur).
        if self.out_features <= self.BLOC:
            y = torch.nn.functional.linear(x, self.q.to(x.dtype)) * self.ech.view(-1).to(x.dtype)
        else:
            y = torch.cat([torch.nn.functional.linear(x, self.q[i:i + self.BLOC].to(x.dtype)) * self.ech[i:i + self.BLOC].view(-1).to(x.dtype)
                           for i in range(0, self.out_features, self.BLOC)], dim=-1)
        return y + self.bias if self.bias is not None else y


def quantifier_int8(m):
    """Remplace chaque nn.Linear (hors vision) par LineaireInt8, couche par couche. Renvoie le nombre remplacé."""
    n = 0
    for nom, mod in list(m.named_modules()):
        for enfant, sous in list(mod.named_children()):
            if isinstance(sous, torch.nn.Linear) and not re.search(r"vis(ual|ion)", f"{nom}.{enfant}"):
                setattr(mod, enfant, LineaireInt8(sous))
                n += 1
    return n


def fins_de_tour(tok, m):
    """Le modèle doit s'arrêter à la fin de SON tour (<|im_end|> chez Qwen), pas seulement à <|endoftext|> : sinon il
    écrit « user … » et se répond à lui-même (constaté le 16/12/2026 avec le chargement direct, qui ne lit pas
    generation_config.json)."""
    fins = set()
    for x in (tok.eos_token_id, getattr(m.generation_config, "eos_token_id", None),
              tok.convert_tokens_to_ids("<|im_end|>"), tok.convert_tokens_to_ids("<|endoftext|>")):
        for y in (x if isinstance(x, (list, tuple)) else [x]):
            if isinstance(y, int) and y >= 0 and y != tok.unk_token_id:
                fins.add(y)
    m.generation_config.eos_token_id = sorted(fins)
    if m.generation_config.pad_token_id is None:
        m.generation_config.pad_token_id = tok.pad_token_id if tok.pad_token_id is not None else sorted(fins)[0]
    print("fins de tour :", sorted(fins), flush=True)
    return m


def charger_sur_carte(chemin):
    """bf16 : construit le modèle (texte seul) directement sur la carte, puis y copie chaque tenseur lu depuis les
    safetensors ouverts sur la carte. from_pretrained(device_map="cuda") faisait passer tout le modèle par la mémoire
    vive (> 16 Go) et se faisait tuer par l'OOM de l'hôte (16/12/2026) ; ici le pic est d'environ 9 Go, 17 s."""
    import glob
    from safetensors import safe_open
    from transformers import AutoConfig
    cfg = AutoConfig.from_pretrained(chemin)
    with torch.device("cuda"):
        m = AutoModelForCausalLM.from_config(cfg, dtype=torch.bfloat16)
    etat = m.state_dict()
    vus = set()
    with torch.no_grad():
        for f in sorted(glob.glob(os.path.join(chemin, "*.safetensors"))):
            with safe_open(f, framework="pt", device="cuda:0") as g:
                for k in g.keys():
                    k2 = k.replace("model.language_model.", "model.", 1)   # Qwen3.5 : poids texte sous language_model
                    if k2 in etat:
                        etat[k2].copy_(g.get_tensor(k))
                        vus.add(k2)
    manque = set(etat) - vus
    if "lm_head.weight" in manque and "model.embed_tokens.weight" in vus:   # poids partagés (petits modèles)
        m.get_submodule("lm_head").weight = m.get_parameter("model.embed_tokens.weight")
        manque.discard("lm_head.weight")
    if manque:
        raise RuntimeError(f"{len(manque)} poids absents des fichiers : {sorted(manque)[:5]}")
    m.eval()
    print(f"bf16 chargé directement sur la carte : {torch.cuda.memory_allocated() / 1024 ** 3:.1f} Go", flush=True)
    return m


class LineaireProcesseur(torch.nn.Linear):
    """Produit bf16 sur un processeur sans instructions bf16 : mot à mot, le calcul natif est le plus rapide ; pour une
    lecture (beaucoup de jetons), conversion en float32 par blocs, 5 fois plus rapide (mesuré sur un Ryzen 5900X)."""
    BLOC = 1024

    def forward(self, x):
        if x.dtype != torch.bfloat16 or x.numel() // x.shape[-1] <= 4:
            return torch.nn.functional.linear(x, self.weight, self.bias)
        xf = x.float()
        y = torch.cat([torch.nn.functional.linear(xf, self.weight[i:i + self.BLOC].float()).to(x.dtype)
                       for i in range(0, self.weight.shape[0], self.BLOC)], dim=-1)
        return y + self.bias if self.bias is not None else y


def conv1d_processeur(d_origine):
    """Convolution 1D canal par canal (couches linéaires de Qwen3.5) : PyTorch la calcule un canal à la fois sur
    processeur en bf16 (la moitié du temps d'un mot) ; ici, une somme décalée sur tous les canaux d'un coup."""
    def f(x, weight, bias=None, stride=1, padding=0, dilation=1, groups=1):
        un = lambda v: v[0] if isinstance(v, (tuple, list)) and len(v) == 1 else v
        g = weight.shape[0]
        if not (x.device.type == "cpu" and x.dim() == 3 and groups == g == x.shape[1] > 1 and weight.shape[1] == 1
                and un(stride) == 1 and un(dilation) == 1 and isinstance(un(padding), int)):
            return d_origine(x, weight, bias, stride, padding, dilation, groups)
        xp, w = torch.nn.functional.pad(x.float(), (un(padding), un(padding))), weight.float()
        k = w.shape[2]; n = xp.shape[2] - k + 1
        y = torch.zeros(x.shape[0], g, n)
        for i in range(k):
            y.addcmul_(xp[:, :, i:i + n], w[:, 0, i][None, :, None])
        if bias is not None:
            y += bias.float()[None, :, None]
        return y.to(x.dtype)
    f.lab = True
    return f


def processeur_bf16():
    try:
        with open("/proc/cpuinfo") as f:
            return re.search(r"\b(avx512_bf16|amx_bf16)\b", f.read()) is not None
    except OSError:
        return False


def index_poids(chemin):
    """{nom du poids dans le modèle texte: (fichier, clé, octets)}, lu dans les en-têtes des safetensors."""
    index = {}
    for f in sorted(glob.glob(os.path.join(chemin, "*.safetensors"))):
        with open(f, "rb") as g:
            tete = json.loads(g.read(struct.unpack("<Q", g.read(8))[0]))
        for k, v in tete.items():
            if k != "__metadata__":
                a, b = v["data_offsets"]
                index[k.replace("model.language_model.", "model.", 1)] = (f, k, b - a)
    return index


def planifier(par_couche, hors, budget, paquet=0):
    """Que garder en mémoire ? par_couche : octets de chaque couche ; hors : octets du reste ; budget : octets utilisables.
    Tout tient : toutes les couches restent. Sinon, les premières restent et les autres passent par paquets de 1 à 4
    couches (un paquet en calcul, le suivant en cours de lecture). Les couches étant lues en boucle, garder toujours
    les mêmes est le mieux : n'importe quel « garder les plus récentes » relirait tout à chaque mot."""
    n, t, place = len(par_couche), max(par_couche), budget - hors
    if sum(par_couche) <= place:
        return {"residentes": n, "paquet": 0, "avance": False}
    if place < t:
        raise RuntimeError(f"pas assez de mémoire, même couche par couche : {budget / GO:.1f} Go utilisables, il en faut "
                           f"au moins {(hors + t) / GO:.1f}. Prendre un modèle plus petit ou libérer de la mémoire.")
    if place < 2 * t:
        return {"residentes": 0, "paquet": 1, "avance": False}
    p = max(1, min(paquet or max(1, min(4, int(place / t / 4))), int(place / t / 2), n))
    return {"residentes": max(0, min(n - 1, int((place - 2 * p * t) / t))), "paquet": p, "avance": True}


class FluxCouches:
    """Couches qui ne tiennent pas en mémoire : lues du disque par paquets juste avant leur calcul, puis oubliées.
    Les poids absents sont des tenseurs « meta » (forme sans contenu)."""

    def __init__(self, couches, prefixe, index, appareil, plan):
        from concurrent.futures import ThreadPoolExecutor
        self.couches, self.prefixe, self.index, self.appareil = couches, prefixe, index, appareil
        self.k, self.p, self.avance = plan["residentes"], plan["paquet"], plan["avance"]
        self.rang = {id(c): i for i, c in enumerate(couches)}
        self.groupes = [list(range(i, min(i + self.p, len(couches)))) for i in range(self.k, len(couches), self.p)]
        self.vides = {i: dict(couches[i].named_parameters()) for g in self.groupes for i in g}   # les « meta » d'origine
        self.local, self.courant, self.futur = threading.local(), None, None
        self.lecteur = ThreadPoolExecutor(1)
        self.octets_lus = 0
        for g in self.groupes:
            for i in g:
                couches[i].register_forward_pre_hook(self._crochet(i))

    def _crochet(self, i):
        def f(_module, _args):
            self.assurer(i)
        return f

    def tenseur(self, nom):
        """Poids lu dans le fichier (mémoire partagée avec le cache du système : rien n'est copié ici)."""
        f, cle, _n = self.index[nom]
        ouverts = self.local.__dict__.setdefault("fichiers", {})
        if f not in ouverts:
            from safetensors import safe_open
            ouverts[f] = safe_open(f, framework="pt", device="cpu")
        return ouverts[f].get_tensor(cle)

    def lire_couche(self, i):
        out = {}
        for nom, p in self.vides[i].items():
            t = self.tenseur(f"{self.prefixe}.{i}.{nom}")
            self.octets_lus += t.numel() * t.element_size()
            out[nom] = t.to(self.appareil, p.dtype) if self.appareil != "cpu" or t.dtype != p.dtype else t.clone()
        return out

    def lire_groupe(self, g):
        return {i: self.lire_couche(i) for i in self.groupes[g]}

    def poser(self, i, poids):
        for nom, t in poids.items():
            poser_poids(self.couches[i], nom, t)

    def oublier(self):
        if self.courant is not None:
            for i in self.groupes[self.courant]:
                self.poser(i, self.vides[i])
            self.courant = None

    def assurer(self, i):
        g = (i - self.k) // self.p
        if g == self.courant:
            return
        lus = None
        if self.futur is not None:
            prevu, futur = self.futur
            self.futur = None
            lus = futur.result() if prevu == g else (futur.result(), None)[1]
        if lus is None:
            self.oublier()
            lus = self.lire_groupe(g)
        self.oublier()
        for j, poids in lus.items():
            self.poser(j, poids)
        self.courant = g
        if self.avance and len(self.groupes) > 1:
            suivant = (g + 1) % len(self.groupes)
            self.futur = (suivant, self.lecteur.submit(self.lire_groupe, suivant))

    def poids_absent(self, couche, nom):
        i = self.rang.get(id(couche))
        return None if i is None else self.tenseur(f"{self.prefixe}.{i}.{nom}")


def poser_poids(module, nom, t):
    *chemin, feuille = nom.split(".")
    for x in chemin:
        module = getattr(module, x)
    if feuille in module._parameters:
        module._parameters[feuille] = t if isinstance(t, torch.nn.Parameter) else torch.nn.Parameter(t, requires_grad=False)
    else:
        module._buffers[feuille] = t


def memoire_libre():
    try:
        with open("/proc/meminfo") as f:
            return next(int(l.split()[1]) * 1024 for l in f if l.startswith("MemAvailable"))
    except (OSError, StopIteration, ValueError):
        return 4 * GO


def tailles(index, prefixe, n):
    """(octets de chaque couche, {nom: octets} du reste du modèle texte)."""
    par_couche, hors = [0] * n, {}
    for nom, (_f, _c, octets) in index.items():
        m = re.match(re.escape(prefixe) + r"\.(\d+)\.", nom)
        if m and int(m.group(1)) < n:
            par_couche[int(m.group(1))] += octets
        else:
            hors[nom] = octets
    return par_couche, hors


def charger_par_couches(chemin, appareil):
    """Processeur, ou carte trop petite : modèle construit sans ses poids, puis rempli selon la mémoire disponible.
    Sur processeur, les poids gardés restent ceux du fichier (mémoire partagée avec le cache disque, sans copie)."""
    global FLUX
    from accelerate import init_empty_weights
    from transformers import AutoConfig
    cfg = AutoConfig.from_pretrained(chemin)
    with init_empty_weights(include_buffers=False):
        m = AutoModelForCausalLM.from_config(cfg, dtype=torch.bfloat16)
    index = index_poids(chemin)
    prefixe, couches = couches_texte(m)
    etat = m.state_dict(keep_vars=True)
    manque = set(etat) - set(index)
    liees = {n for n in manque if n == "lm_head.weight" and "model.embed_tokens.weight" in index}   # poids partagés (petits modèles)
    if manque - liees:
        raise RuntimeError(f"{len(manque - liees)} poids absents des fichiers : {sorted(manque - liees)[:5]}")
    index = {n: index[n] for n in etat if n in index}
    par_couche, hors = tailles(index, prefixe, len(couches))
    if appareil == "cpu":
        libre = min(RAM_GO * GO or float("inf"), memoire_libre()) - MARGE_CPU * GO
        # La table d'entrée n'est lue que par lignes : elle ne compte pas, sauf si elle sert aussi de sortie
        compte = sum(o for n, o in hors.items() if liees or not n.endswith("embed_tokens.weight"))
    else:
        libre = min(VRAM_GO * GO or float("inf"), torch.cuda.mem_get_info()[0]) - MARGE_GPU * GO
        compte = sum(hors.values())
    plan = planifier(par_couche, compte, libre, PAQUET)
    tout = plan["paquet"] == 0
    flux = FluxCouches(couches, prefixe, index, appareil, {**plan, "paquet": plan["paquet"] or 1})
    for nom, p in etat.items():
        if nom in index:
            c = re.match(re.escape(prefixe) + r"\.(\d+)\.", nom)
            if c and int(c.group(1)) >= plan["residentes"]:
                continue
            t = flux.tenseur(nom).to(appareil, p.dtype)
            poser_poids(m, nom, t.clone() if appareil == "cpu" and c and not tout else t)
    if liees:
        poser_poids(m, "lm_head.weight", m.get_parameter("model.embed_tokens.weight"))
    for nom, b in list(m.named_buffers()):
        poser_poids(m, nom, b.to(appareil))
    if appareil == "cpu" and not getattr(torch.nn.functional.conv1d, "lab", False):
        torch.nn.functional.conv1d = conv1d_processeur(torch.nn.functional.conv1d)
    if appareil == "cpu" and not processeur_bf16():
        for x in m.modules():
            if type(x) is torch.nn.Linear:
                x.__class__ = LineaireProcesseur
    m.eval()
    FLUX = None if tout else flux
    PLAN.update(appareil=appareil, couches=len(couches), **plan, poids_go=round((sum(par_couche) + sum(hors.values())) / GO, 1),
                budget_go=round(libre / GO, 1), par_mot_go=round(sum(par_couche[plan["residentes"]:]) / GO, 1))
    print("chargement par couches :", json.dumps(PLAN), flush=True)
    return m


def tient_sur_la_carte():
    poids = sum(o for n, (_f, _c, o) in index_poids(MODELE).items() if not re.search(r"(^|\.)(visual|vision\w*|mtp)\.", n))
    return poids <= min(VRAM_GO * GO or float("inf"), torch.cuda.mem_get_info()[0]) - MARGE_GPU * GO


def charger():
    global QUANT
    carte = MATERIEL != "cpu" and torch.cuda.is_available()
    if MATERIEL == "gpu-seul" and not carte:
        raise RuntimeError("carte graphique demandée, mais PyTorch n'en voit aucune (image construite sans ROCm ?)")
    if not carte:
        QUANT = "bf16"   # int8 : réservé à la carte
    if VRAM_GO and carte:
        total = torch.cuda.get_device_properties(0).total_memory
        torch.cuda.set_per_process_memory_fraction(min(1.0, VRAM_GO * 1024 ** 3 / total))
    tok = AutoTokenizer.from_pretrained(MODELE)
    if QUANT != "int8":
        if not carte or not tient_sur_la_carte():
            return tok, fins_de_tour(tok, charger_par_couches(MODELE, "cuda" if carte else "cpu"))
        PLAN.update(appareil="cuda", paquet=0)
        try:
            return tok, fins_de_tour(tok, charger_sur_carte(MODELE))
        except Exception as e:
            print("chargement direct sur la carte impossible, chargement classique :", repr(e), flush=True)
    PLAN.update(appareil="cuda" if carte else "cpu", paquet=0)
    lieu = "cpu" if QUANT == "int8" or not carte else "cuda"   # int8 : quantifié en mémoire vive, puis seulement envoyé à la carte
    try:
        m = AutoModelForCausalLM.from_pretrained(MODELE, dtype=torch.bfloat16, device_map=lieu)
    except (ValueError, KeyError):
        # Modèles multimodaux (ex. Qwen3.5) : classe image+texte, on ne s'en sert qu'en texte.
        from transformers import AutoModelForImageTextToText
        m = AutoModelForImageTextToText.from_pretrained(MODELE, dtype=torch.bfloat16, device_map=lieu)
    if QUANT == "int8":
        n = quantifier_int8(m)
        if carte:
            m.to("cuda")
        print(f"quantification int8 : {n} couches linéaires · "
              f"{torch.cuda.memory_allocated() / 1024 ** 3:.1f} Go sur la carte", flush=True)
    m.eval()
    return tok, fins_de_tour(tok, m)


def couches_texte(m):
    """La plus longue liste de couches qui n'appartient pas à la partie vision."""
    meilleur = None
    for nom, mod in m.named_modules():
        if isinstance(mod, torch.nn.ModuleList) and not re.search(r"vis(ual|ion)", nom):
            if meilleur is None or len(mod) > len(meilleur[1]):
                meilleur = (nom, mod)
    return meilleur


def charger_vecteurs(nb_couches):
    """Fichiers /vecteurs/*.json : {"nom": "...", "couche": 18, "vecteur": [...]}."""
    vecteurs = []
    for chemin in sorted(glob.glob(os.path.join(VECTEURS, "*.json"))):
        with open(chemin, encoding="utf-8") as f:
            d = json.load(f)
        if not 0 <= d["couche"] < nb_couches:
            raise ValueError(f"{chemin} : couche {d['couche']} hors limites")
        v = torch.tensor(d["vecteur"], dtype=torch.float32)
        # Témoin : une direction aléatoire de même couche et même dimension, fixe pour une sonde donnée.
        # Si la sonde bouge entre conditions et le témoin aussi, c'est l'état général qui bouge, pas la direction visée.
        g = torch.Generator().manual_seed(int(hashlib.sha256(d["nom"].encode()).hexdigest()[:8], 16))
        t = torch.randn(v.shape[0], generator=g)
        vecteurs.append({"nom": d["nom"], "couche": d["couche"], "v": v / v.norm(), "temoin": t / t.norm()})
    return vecteurs


TOK = MOD = NOM_COUCHES = COUCHES = None  # chargés par initialiser() (le module s'importe sans GPU)
VECS, COUCHE_NORME, COUCHES_SONDEES = [], 0, []
VERROU = threading.Lock()  # une seule génération à la fois, tous canaux confondus
CAPTURE = {}  # couche -> liste des états du dernier mot, un par passage avant
NORMES = {}   # couche -> normes du dernier mot (scalaires restés sur la carte), seulement pendant generer() (D18)
NORMES_ACTIF = [False]
# Neurones du MLP (D18) : entrée de down_proj = sortie de la fonction d'activation (act(gate) * up), une valeur
# par neurone. On garde, par couche, celle du dernier mot (référence sur la carte, sans copie) pour le top-K du
# pas, et, pour les neurones épinglés (16 au plus, liste lue dans <sortie>/epingles.json), leur valeur à chaque mot.
NEURONES_K = max(1, int(os.environ.get("LAB_DIRECT_NEURONES", "8")))
EPINGLES_MAX = 256   # épinglés à la main + neurones des étiquettes (zones nommées) du cockpit
DERNIER_MLP = {}    # couche -> vecteur d'activation MLP du dernier mot (sur la carte)
DERNIER_RES = {}    # couche -> flux résiduel (sortie de la couche) du dernier mot ; "entree" -> plongement (D22)
SOMME_MLP = {"actif": False, "somme": {}, "n": 0}
# Lecture du dernier message reçu (instantanés) : moyenne de chaque neurone sur les jetons du dernier tour
# « user » pendant le préremplissage (premier passage seulement). C'est là qu'on voit la réaction à une phrase injectée.
LECTURE = {"debut": None, "moy": {}, "n": 0, "garde": []}   # sommes par neurone sur les mots générés de la requête (D21)
CARTE_NEURONES = {"perm": None}                     # mise en page « par ressemblance » (D21), calculée une fois
EPINGLES = {"liste": [], "par_couche": {}, "mtime": None, "valeurs": {}, "liens_cache": None}  # valeurs : (c, n) -> [tenseurs 0-d]
LIENS_EPINGLES_K = 32     # liens entre épinglés gardés par pas
LIENS_LECTURE_K = 64      # liens entre épinglés gardés pour la lecture du dernier message
DIRECTIONS_MAX = 16
INTERV_MAX = 512
GAIN_MAX = 4.0
NOM_DIRECTION = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
# Directions projetées mot à mot (relues par requête) ; valeurs : id -> [tenseurs 0-d], un par passage avant
DIRS = {"res": {}, "mlp": {}, "valeurs": {}, "entete": []}
# Intervention active (seulement pendant une requête du canal qui l'a demandée)
INTERV = {"actif": False, "mlp": {}, "dir": None, "portee": "tout"}
CACHE_FICHIERS = {}       # chemin -> (mtime_ns, contenu analysé)


def initialiser():
    global TOK, MOD, NOM_COUCHES, COUCHES, VECS, COUCHE_NORME, COUCHES_SONDEES
    TOK, MOD = charger()
    NOM_COUCHES, COUCHES = couches_texte(MOD)
    VECS = charger_vecteurs(len(COUCHES))
    COUCHE_NORME = len(COUCHES) // 2
    COUCHES_SONDEES = sorted({v["couche"] for v in VECS} | {COUCHE_NORME})
    accrocher()


def crochet(indice):
    def f(_module, _entree, sortie):
        h = sortie[0] if isinstance(sortie, tuple) else sortie
        CAPTURE[indice].append(h[0, -1, :].detach().float().cpu())
    return f


ACCROCHEES = set()


def accrocher():
    for i in COUCHES_SONDEES:
        if i not in ACCROCHEES:
            COUCHES[i].register_forward_hook(crochet(i))
            ACCROCHEES.add(i)
    if DIRECT and not NORMES:
        for i in range(len(COUCHES)):
            NORMES[i] = []
            COUCHES[i].register_forward_hook(crochet_norme(i))
            if i == 0:   # entrée de la couche 0 = plongement du mot (carte d'entrée, D22)
                COUCHES[0].register_forward_pre_hook(crochet_entree, with_kwargs=True)
            bas = down_proj(COUCHES[i])
            if bas is not None:   # quel que soit son type (nn.Linear, LineaireInt8...) : on lit son entrée
                bas.register_forward_pre_hook(crochet_mlp(i))
                try:   # intervention AVANT la lecture : ce qui est journalisé est ce que le modèle a réellement utilisé
                    bas.register_forward_pre_hook(crochet_interv_mlp(i), prepend=True)
                except TypeError:
                    bas.register_forward_pre_hook(crochet_interv_mlp(i))
            try:
                COUCHES[i].register_forward_hook(crochet_interv_res(i), prepend=True)
            except TypeError:
                COUCHES[i].register_forward_hook(crochet_interv_res(i))


def down_proj(couche):
    """Le down_proj du MLP dense de la couche (mlp.down_proj en priorité) ; None si absent (ex. MoE)."""
    candidats = [(n, m) for n, m in couche.named_modules() if n.split(".")[-1] == "down_proj"]
    for n, m in candidats:
        if n == "mlp.down_proj":
            return m
    return candidats[0][1] if len(candidats) == 1 else None


def crochet_mlp(indice):
    def f(_module, args):
        if NORMES_ACTIF[0] and args:
            x = args[0]
            # clone : une simple vue garderait vivante toute l'entrée du MLP du préremplissage (6 000 jetons × 12 288
            # par couche, ~4,8 Go sur 32 couches), ce qui saturait la carte (16/12/2026).
            v = (x[0, -1, :] if x.dim() == 3 else x[-1, :]).detach().clone()
            DERNIER_MLP[indice] = v
            d = LECTURE["debut"]
            if d is not None and x.dim() == 3 and x.shape[1] > d and indice not in LECTURE["moy"]:
                g = [k for k in LECTURE.get("garde") or [] if d + k < x.shape[1]]
                if g:
                    idx = torch.tensor([d + k for k in g], device=x.device)
                    LECTURE["moy"][indice] = x[0].index_select(0, idx).float().mean(0)
                    if indice == 0:
                        LECTURE["n"] = len(g)
            # Somme sur les mots générés (D21) : moyenne par requête de chaque neurone, pour les cartes de contraste.
            if SOMME_MLP["actif"]:
                acc = SOMME_MLP["somme"].get(indice)
                SOMME_MLP["somme"][indice] = v.float() if acc is None else acc.add_(v.float())
                if indice == 0:
                    SOMME_MLP["n"] += 1
            for id_, ix, w in DIRS["mlp"].get(indice, ()):
                DIRS["valeurs"].setdefault(id_, []).append((v.index_select(0, ix).float() * w).sum())
            idx = EPINGLES["par_couche"].get(indice)
            if idx is not None:
                vals = v.index_select(0, idx[0]).float()
                for k, n in enumerate(idx[1]):
                    EPINGLES["valeurs"].setdefault((indice, n), []).append(vals[k])
    return f


def lire_epingles(sortie, force=False):
    """Relit <sortie>/epingles.json si le fichier a changé : [{"couche": c, "neurone": n}, ...] (16 au plus)."""
    chemin = os.path.join(sortie, "epingles.json")
    try:
        mtime = os.stat(chemin).st_mtime_ns
    except OSError:
        mtime = None
    if mtime == EPINGLES["mtime"] and not force:
        return False
    liste = []
    if mtime is not None:
        try:
            with open(chemin, encoding="utf-8") as f:
                brut = json.load(f)
            for e in brut[:EPINGLES_MAX] if isinstance(brut, list) else []:
                c, n = int(e["couche"]), int(e["neurone"])
                bas = down_proj(COUCHES[c]) if 0 <= c < len(COUCHES) else None
                taille = getattr(bas, "in_features", None) if bas is not None else None
                if bas is not None and 0 <= n < (taille or 10 ** 6) and (c, n) not in liste:
                    liste.append((c, n))
        except (OSError, ValueError, KeyError, TypeError):
            liste = []
    par_couche = {}
    for c, n in liste:
        par_couche.setdefault(c, []).append(n)
    appareil = next(MOD.parameters()).device if MOD is not None else "cpu"
    EPINGLES.update(liste=liste, mtime=mtime, valeurs={}, liens_cache=None,
                    par_couche={c: (torch.tensor(ns, device=appareil), ns) for c, ns in par_couche.items()})
    return True


def projection_mlp(couche, nom):
    """Poids dense (sur la carte) de mlp.<nom> (up_proj, gate_proj, down_proj) ; None si quantifié ou absent."""
    for n, m in couche.named_modules():
        if n == "mlp." + nom:
            w = getattr(m, "weight", None)
            if FLUX is not None and isinstance(w, torch.Tensor) and w.device.type == "meta":
                w = FLUX.poids_absent(couche, f"mlp.{nom}.weight")   # couche pas en mémoire : lue dans le fichier
            return w if isinstance(w, torch.Tensor) and w.dim() == 2 and w.dtype.is_floating_point else None
    return None


ENTREE_MOTS = int(os.environ.get("LAB_DIRECT_ENTREE", "80"))   # mots de fin d'entrée montrés côté entrée
LIENS_K = int(os.environ.get("LAB_DIRECT_LIENS", "10"))   # liens gardés par paire de couches
CARTE_K = int(os.environ.get("LAB_CARTE_NEURONES", "24"))  # neurones par couche dans la carte d'un concept
CARTES = {"cle": None, "valeur": {}}


def liens_entre(par_n):
    """Liens estimés par les poids entre les neurones actifs de deux couches successives (D20) :
    poids(j -> k) = activation(j) × < down_proj[:, j] , up_proj[k, :] > / |up_proj[k, :]|.
    C'est la part de l'écriture du neurone j que lit le neurone k de la couche suivante par le flux résiduel :
    une ESTIMATION (ni l'attention, ni la normalisation, ni la porte), pas une attribution causale."""
    liens = []
    with torch.no_grad():
        for l in sorted(par_n):
            if l + 1 not in par_n:
                continue
            wd, wu = projection_mlp(COUCHES[l], "down_proj"), projection_mlp(COUCHES[l + 1], "up_proj")
            if wd is None or wu is None:
                continue
            (ij, aj), (ik, _ak) = par_n[l], par_n[l + 1]
            appareil = wd.device
            colonnes = wd.index_select(1, torch.tensor(ij, device=appareil)).float()          # hidden × kj
            lignes = wu.index_select(0, torch.tensor(ik, device=appareil)).float()            # kk × hidden
            lignes = lignes / lignes.norm(dim=1, keepdim=True).clamp_min(1e-6)
            m = (lignes @ colonnes) * torch.tensor(aj, device=appareil, dtype=torch.float32)  # kk × kj
            k = min(LIENS_K, m.numel())
            v, pos = m.abs().flatten().topk(k)
            vals = m.flatten()[pos].tolist()
            for p_, w in zip(pos.tolist(), vals):
                liens.append([l, ij[p_ % m.shape[1]], ik[p_ // m.shape[1]], round(w, 4)])
    return liens


def _cache_liens_epingles():
    """Pour chaque paire de couches successives ayant des épinglés : G[k, j] = < down_proj_l[:, j] , û_{l+1}[k, :] >
    (calculé une fois par liste d'épinglés). Le lien d'un pas vaut G[k, j] × activation(j) : même estimation que
    liens_entre, mais sur les neurones des chemins, pour juger nœuds et liens sur les MÊMES neurones."""
    if EPINGLES["liens_cache"] is not None:
        return EPINGLES["liens_cache"]
    cache = []
    with torch.no_grad():
        pc = EPINGLES["par_couche"]
        for l in sorted(pc):
            if l + 1 not in pc:
                continue
            wd, wu = projection_mlp(COUCHES[l], "down_proj"), projection_mlp(COUCHES[l + 1], "up_proj")
            if wd is None or wu is None:
                continue
            (tj, ij), (tk, ik) = pc[l], pc[l + 1]
            col = wd.index_select(1, tj.to(wd.device)).float()
            lig = wu.index_select(0, tk.to(wu.device)).float()
            lig = lig / lig.norm(dim=1, keepdim=True).clamp_min(1e-6)
            cache.append((l, tj, ij, ik, lig @ col))   # kk × kj
    EPINGLES["liens_cache"] = cache
    return cache


def liens_epingles(activations, k):
    """activations : couche -> vecteur complet (12 288) ou None. Renvoie les k liens entre épinglés les plus forts."""
    try:
        cache = _cache_liens_epingles()
    except Exception:
        return []
    blocs, meta = [], []
    with torch.no_grad():
        for l, tj, ij, ik, g in cache:
            a = activations.get(l)
            if a is None:
                continue
            m = g * a.index_select(0, tj.to(a.device)).float().to(g.device)[None, :]
            blocs.append(m.flatten()); meta.append((l, ij, ik, m.shape[1]))
        if not blocs:
            return []
        tout = torch.cat(blocs)
        kk = min(k, tout.numel())
        _v, pos = tout.abs().topk(kk)
        vals = tout[pos].tolist()
    bornes, acc = [], 0
    for x in blocs:
        bornes.append(acc); acc += x.numel()
    out = []
    for p_, w in zip(pos.tolist(), vals):
        b = max(i for i, d in enumerate(bornes) if d <= p_)
        l, ij, ik, larg = meta[b]
        q = p_ - bornes[b]
        out.append([l, ij[q % larg], ik[q // larg], round(w, 4)])
    return out


def mtime_ou_none(chemin):
    try:
        return os.stat(chemin).st_mtime_ns
    except OSError:
        return None


def _json_mtime(chemin):
    """Contenu JSON de chemin, relu seulement si son mtime a changé ; (None, None) si absent ou illisible."""
    try:
        mtime = os.stat(chemin).st_mtime_ns
    except OSError:
        CACHE_FICHIERS.pop(chemin, None)
        return None, None
    c = CACHE_FICHIERS.get(chemin)
    if c and c[0] == mtime:
        return c[1], mtime
    try:
        with open(chemin, encoding="utf-8") as f:
            v = json.load(f)
    except (OSError, ValueError):
        v = None
    CACHE_FICHIERS[chemin] = (mtime, v)
    return v, mtime


def _vecteur_direction(sortie, fichier, couche):
    """Vecteur du flux résiduel (float32 little-endian), sous <sortie>/directions/ seulement ; normalisé."""
    if not isinstance(fichier, str):
        raise ValueError("fichier manquant")
    base = os.path.realpath(os.path.join(sortie, "directions"))
    chemin = os.path.realpath(os.path.join(sortie, fichier))
    if not chemin.startswith(base + os.sep) or not NOM_DIRECTION.match(os.path.basename(chemin).rsplit(".", 1)[0]):
        raise ValueError("fichier hors de directions/")
    bas = down_proj(COUCHES[couche])
    dim = getattr(bas, "out_features", None) or (bas.weight.shape[0] if getattr(bas, "weight", None) is not None else None)
    with open(chemin, "rb") as f:
        brut = f.read(1 << 22)
    if dim is None or len(brut) != 4 * dim:
        raise ValueError(f"taille {len(brut)} octets, attendu {4 * (dim or 0)}")
    v = torch.tensor(struct.unpack(f"<{dim}f", brut), dtype=torch.float32)
    n = float(v.norm())
    if not n or n != n:
        raise ValueError("vecteur nul")
    appareil = next(MOD.parameters()).device
    return (v / n).to(appareil), n


def charger_directions(sortie):
    """directions.json -> DIRS (projections mot à mot). Erreurs : la direction est ignorée, signalée dans l'en-tête."""
    DIRS.update(res={}, mlp={}, valeurs={}, entete=[])
    brut, _m = _json_mtime(os.path.join(sortie, "directions.json"))
    if not isinstance(brut, list):
        return
    appareil = next(MOD.parameters()).device
    vus = set()
    for d in brut[:DIRECTIONS_MAX]:
        try:
            id_, c = str(d["id"]), int(d["couche"])
            if not NOM_DIRECTION.match(id_) or id_ in vus or not 0 <= c < len(COUCHES):
                raise ValueError("id ou couche invalide")
            if "neurones" in d:
                bas = down_proj(COUCHES[c]); taille = getattr(bas, "in_features", None) or bas.weight.shape[1]
                paires = [(int(n), float(w)) for n, w in list(dict(d["neurones"]).items())[:INTERV_MAX]]
                paires = [(n, w) for n, w in paires if 0 <= n < taille and w == w]
                if not paires:
                    raise ValueError("aucun neurone valide")
                ix = torch.tensor([n for n, _ in paires], device=appareil)
                w = torch.tensor([w for _, w in paires], device=appareil, dtype=torch.float32)
                DIRS["mlp"].setdefault(c, []).append((id_, ix, w))
                DIRS["entete"].append({"id": id_, "couche": c, "espace": "mlp", "n": len(paires)})
            else:
                vec, n = _vecteur_direction(sortie, d.get("fichier"), c)
                DIRS["res"].setdefault(c, []).append((id_, vec))
                DIRS["entete"].append({"id": id_, "couche": c, "espace": "residu", "norme": round(n, 4)})
            vus.add(id_)
        except Exception as e:
            DIRS["entete"].append({"id": str(d.get("id") if isinstance(d, dict) else d)[:64], "erreur": repr(e)[:160]})


def charger_intervention(sortie):
    """interventions.json -> INTERV (inactif sauf "actif": true). Renvoie le dict nettoyé (+ sha256) ou None."""
    INTERV.update(actif=False, mlp={}, dir=None, portee="tout")
    brut, _m = _json_mtime(os.path.join(sortie, "interventions.json"))
    if not isinstance(brut, dict) or brut.get("actif") is not True:
        return None
    appareil = next(MOD.parameters()).device
    propre = {"actif": True, "id": str(brut.get("id") or "")[:64], "portee": "generation" if brut.get("portee") == "generation" else "tout",
              "neurones": [], "direction": None}
    par_c = {}
    for e in (brut.get("neurones") or [])[:INTERV_MAX]:
        try:
            c, n, mode = int(e["couche"]), int(e["neurone"]), str(e.get("mode") or "zero")
            val = float(e.get("valeur") or 0.0)
            bas = down_proj(COUCHES[c]) if 0 <= c < len(COUCHES) else None
            taille = getattr(bas, "in_features", None) or (bas.weight.shape[1] if bas is not None else 0)
            gain, dec = float(e.get("gain", 1.0)), float(e.get("decalage") or 0.0)
            if bas is None or not 0 <= n < taille or mode not in ("zero", "fixer", "regler") or not abs(val) <= 1e4:
                continue
            if mode == "regler" and not (0 <= gain <= GAIN_MAX and abs(dec) <= 1e4):   # faux aussi pour NaN
                continue
        except (KeyError, TypeError, ValueError):
            continue
        if mode == "regler":
            propre["neurones"].append({"couche": c, "neurone": n, "mode": mode, "gain": gain, "decalage": dec})
        else:
            gain, dec = 0.0, val if mode == "fixer" else 0.0
            propre["neurones"].append({"couche": c, "neurone": n, "mode": mode, "valeur": dec})
        par_c.setdefault(c, {})[n] = (gain, dec)   # un neurone cité deux fois : le dernier l'emporte
    for c, lst in par_c.items():
        INTERV["mlp"][c] = (torch.tensor(list(lst), device=appareil), torch.tensor([g for g, _ in lst.values()], device=appareil),
                            torch.tensor([d for _, d in lst.values()], device=appareil))
    d = brut.get("direction")
    if isinstance(d, dict):
        try:
            c = int(d["couche"]); mode = str(d.get("mode") or "retirer")
            if not 0 <= c < len(COUCHES) or mode not in ("retirer", "ajouter"):
                raise ValueError("couche ou mode")
            coef = max(-50.0, min(50.0, float(d.get("coef") or 1.0)))
            vec, _n = _vecteur_direction(sortie, d.get("fichier"), c)
            INTERV["dir"] = (c, vec, mode, coef)
            propre["direction"] = {"couche": c, "fichier": str(d.get("fichier")), "mode": mode, "coef": coef}
        except Exception as e:
            propre["direction"] = {"erreur": repr(e)[:160]}
    INTERV["portee"] = propre["portee"]
    INTERV["actif"] = bool(INTERV["mlp"] or INTERV["dir"])
    propre["actif"] = INTERV["actif"]
    propre["sha256"] = hashlib.sha256(json.dumps(propre, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    return propre


def crochet_interv_mlp(indice):
    """Ablation, fixation ou réglage de neurones du MLP (entrée de down_proj) : a -> a × gain + décalage
    (zéro : 0 et 0 ; fixer : 0 et la valeur). Inactif hors intervention demandée."""
    def f(_module, args):
        if not INTERV["actif"] or not args:
            return None
        cible = INTERV["mlp"].get(indice)
        if cible is None:
            return None
        x = args[0]
        if INTERV["portee"] == "generation" and x.dim() == 3 and x.shape[1] > 1:
            return None   # préremplissage laissé intact
        ix, gains, decs = (t.to(x.device) for t in cible)
        x = x.clone()
        x[..., ix] = (x[..., ix].float() * gains + decs).to(x.dtype)
        return (x,) + tuple(args[1:])
    return f


def crochet_interv_res(indice):
    """Direction retirée (projection orthogonale) ou ajoutée (coef × v) au flux résiduel après la couche."""
    def f(_module, _entree, sortie):
        d = INTERV["dir"]
        if not INTERV["actif"] or d is None or d[0] != indice:
            return None
        h = sortie[0] if isinstance(sortie, tuple) else sortie
        if INTERV["portee"] == "generation" and h.dim() == 3 and h.shape[1] > 1:
            return None
        v = d[1].to(h.device, h.dtype)
        h2 = h - (h @ v)[..., None] * v if d[2] == "retirer" else h + d[3] * v
        return (h2,) + tuple(sortie[1:]) if isinstance(sortie, tuple) else h2
    return f


def cartes_concepts():
    """Pour chaque sonde (direction d'un concept, nommée par la calibration ou l'étiquetage) : à chaque couche,
    les neurones MLP dont l'écriture (colonne de down_proj) est la plus alignée avec la direction. C'est la
    « zone » du concept sur le graphe ; calculée une fois par jeu de sondes (D20)."""
    cle = tuple(v["nom"] for v in VECS)
    if CARTES["cle"] == cle:
        return CARTES["valeur"]
    cartes = {}
    with torch.no_grad():
        for v in VECS:
            par_couche = []
            for l in range(len(COUCHES)):
                wd = projection_mlp(COUCHES[l], "down_proj")
                if wd is None:
                    continue
                d = v["v"].to(wd.device, torch.float32)
                s = (d @ wd.float()) / wd.float().norm(dim=0).clamp_min(1e-6)   # cosinus par neurone
                val, idx = s.abs().topk(min(CARTE_K, s.numel()))
                par_couche.append([l, [[int(n), round(float(s[n]), 3)] for n in idx.tolist()]])
            cartes[v["nom"]] = {"couche_sonde": v["couche"], "couches": par_couche}
    CARTES.update(cle=cle, valeur=cartes)
    return cartes


def png_gris(octets, larg, haut):
    """PNG 8 bits en niveaux de gris, sans dépendance (zlib niveau 1 : vite, ~2-3 × plus petit)."""
    brut = b"".join(b"\x00" + octets[y * larg:(y + 1) * larg] for y in range(haut))
    def bloc(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + bloc(b"IHDR", struct.pack(">IIBBBBB", larg, haut, 8, 0, 0, 0, 0))
            + bloc(b"IDAT", zlib.compress(brut, 1)) + bloc(b"IEND", b""))


def ecrire_atomique(chemin, octets):
    tmp = chemin + ".tmp"
    with open(tmp, "wb") as f:
        f.write(octets)
    os.replace(tmp, chemin)


def grille(n):
    """(haut, larg) de l'image de n neurones : les deux diviseurs les plus proches (12 288 -> 96 × 128). Même règle
    dans irm.js (irmGrille)."""
    h = int(n ** 0.5)
    while n % h:
        h -= 1
    return h, n // h


def carte_ressemblance():
    """Mise en page « par ressemblance » (D21) : pixel -> neurone, pour chaque couche. Tous les neurones écrivent dans
    le même flux résiduel : on projette chaque colonne de down_proj (normalisée) sur les deux premiers axes principaux
    communs à TOUTES les couches, puis on range la grille : les colonnes par la 1re coordonnée, chaque colonne de
    haut en bas par la 2de. Deux neurones qui écrivent des directions proches sont voisins, dans une couche et d'une
    couche à l'autre (faisceaux). Renvoie un tableau uint16 [couches × N] (octets little-endian) ou None."""
    if CARTE_NEURONES["perm"] is not None:
        return CARTE_NEURONES["perm"]
    poids = [projection_mlp(c, "down_proj") for c in COUCHES]
    if any(w is None for w in poids) or len({w.shape[1] for w in poids}) != 1:
        return None
    N = poids[0].shape[1]
    haut, larg = grille(N)
    if N > 65535:   # carte écrite sur 16 bits
        return None
    with torch.no_grad():
        g = torch.Generator(device=poids[0].device).manual_seed(0)
        echant = []
        for w in poids:   # 384 colonnes par couche suffisent pour les axes communs (~50 Mo sur la carte)
            idx = torch.randperm(N, generator=g, device=w.device)[:384]
            c = w.index_select(1, idx).float().T
            echant.append(c / c.norm(dim=1, keepdim=True).clamp_min(1e-6))
        X = torch.cat(echant)
        X = X - X.mean(0, keepdim=True)
        with torch.random.fork_rng():   # tirage interne de pca_lowrank : fixé, pour la même carte à chaque chargement
            torch.manual_seed(0)
            _u, _s, V = torch.pca_lowrank(X, q=2, center=False)
        axes = V[:, :2]                                       # hidden × 2
        perms = []
        for w in poids:
            col = w.float()
            p = (axes.T @ col) / col.norm(dim=0, keepdim=True).clamp_min(1e-6)   # 2 × N
            ordre_x = torch.argsort(p[0])                     # rangés par 1re coordonnée
            rangs = ordre_x.view(larg, haut)                  # larg colonnes de haut neurones
            ordre_y = torch.argsort(p[1][rangs], dim=1)       # chaque colonne triée par la 2de
            colonnes = torch.gather(rangs, 1, ordre_y)        # larg × haut
            perms.append(colonnes.T.reshape(-1))              # pixel (ligne y, colonne x) -> neurone
            del col, p
        perm = torch.stack(perms).to(torch.int32).cpu()
    CARTE_NEURONES["perm"] = perm.to(torch.int16 if N < 32768 else torch.int32).numpy().astype("<u2").tobytes()
    return CARTE_NEURONES["perm"]


def crochet_entree(_module, args, kwargs):
    if NORMES_ACTIF[0]:
        h = args[0] if args else kwargs.get("hidden_states")
        if isinstance(h, torch.Tensor) and h.dim() == 3:
            DERNIER_RES["entree"] = h[0, -1, :].detach().clone()


def liens_bords(par_n, derniere):
    """Liens estimés (D22) entre la carte d'entrée (plongement, 4 096 dimensions) et les neurones actifs de la
    couche 0 : x[j] × up_proj0[k, j] ; et entre les neurones actifs de la dernière couche et la carte de sortie :
    a[n] × down_proj[j, n]. Deux dimensions par neurone, les plus fortes. Estimations, pas des attributions."""
    entree, sortie = [], []
    with torch.no_grad():
        x = DERNIER_RES.get("entree")
        wu = projection_mlp(COUCHES[0], "up_proj")
        if x is not None and wu is not None and 0 in par_n:
            ks, _ = par_n[0]
            m = wu.index_select(0, torch.tensor(ks, device=wu.device)).float() * x.float().to(wu.device)[None, :]
            v, j = m.abs().topk(2, dim=1)
            for r, k in enumerate(ks):
                for q in range(2):
                    entree.append([int(j[r, q]), k, round(float(m[r, j[r, q]]), 4)])
        wd = projection_mlp(COUCHES[derniere], "down_proj")
        if wd is not None and derniere in par_n:
            ns, acts = par_n[derniere]
            m = wd.index_select(1, torch.tensor(ns, device=wd.device)).float().T * torch.tensor(acts, device=wd.device)[:, None]
            v, j = m.abs().topk(2, dim=1)
            for r, n in enumerate(ns):
                for q in range(2):
                    sortie.append([n, int(j[r, q]), round(float(m[r, j[r, q]]), 4)])
    return entree, sortie


def crochet_norme(indice):
    """Norme du dernier mot à chaque couche : un scalaire calculé sur la carte, sans copie ni synchronisation
    (la copie vers le processeur se fait par paquets de DIRECT_PAS mots dans Direct.put)."""
    def f(_module, _entree, sortie):
        if NORMES_ACTIF[0]:
            h = sortie[0] if isinstance(sortie, tuple) else sortie
            NORMES[indice].append(h[0, -1, :].detach().float().norm())
            DERNIER_RES[indice] = h[0, -1, :].detach().clone()   # carte du flux résiduel (D22)
            for id_, vec in DIRS["res"].get(indice, ()):
                DIRS["valeurs"].setdefault(id_, []).append(h[0, -1, :].detach().float() @ vec)
    return f


class Direct:
    """Streamer de transformers : generate() appelle put() avec l'invite, puis avec chaque mot produit.
    Le passage avant n°k a produit le mot n°k : quand put() reçoit ce mot, les crochets ont déjà sa norme."""

    def __init__(self, id_req, sortie, fin_entree=(), ids_complets=None):
        self.sortie = sortie
        lire_epingles(sortie, force=True)
        try:
            charger_directions(sortie)
        except Exception:
            DIRS.update(res={}, mlp={}, valeurs={}, entete=[])
        try:
            self.intervention = charger_intervention(sortie)
        except Exception as e:
            INTERV.update(actif=False, mlp={}, dir=None)
            self.intervention = {"actif": False, "erreur": repr(e)[:160]}
        self.interv_mtime = mtime_ou_none(os.path.join(sortie, "interventions.json"))
        self.lecture_liens_faits = False
        self.debut_epingles = 0   # index du premier mot dont les épinglés ont une valeur
        self.id_req, self.chemin = id_req, os.path.join(sortie, "en_cours.jsonl")
        self.invite_vue, self.mots, self.ecrits, self.fini = False, [], 0, False
        self.debut = time.time()
        try:
            with open(self.chemin, "w", encoding="utf-8") as f:
                bas = down_proj(COUCHES[0])
                f.write(json.dumps({"req": id_req, "debut": self.debut, "couches": len(COUCHES),
                                    "neurones_par_couche": getattr(bas, "in_features", None) or
                                    (bas.weight.shape[1] if getattr(bas, "weight", None) is not None else None),
                                    "sondes": [v["nom"] for v in VECS], "pas": DIRECT_PAS,
                                    # fin du texte reçu (côté entrée du graphe), mot par mot
                                    "entree": [TOK.decode([t]) for t in fin_entree],
                                    "cartes": self.cartes(),
                                    "directions": DIRS["entete"], "intervention": self.intervention,
                                    "liens_lecture": None}) + "\n")
        except OSError:
            self.chemin = None
        # Archive de la requête (D20) : chaque pas, pour revoir et comparer un moment précis entre agents.
        self.archive = None
        if self.chemin:
            try:
                os.makedirs(os.path.join(sortie, "direct"), exist_ok=True)
                self.archive = os.path.join(sortie, "direct", f"{id_req}.jsonl")
            except OSError:
                pass
        self.cumul_noeuds, self.cumul_liens = {}, {}
        self.n_atlas = 0
        SOMME_MLP.update(actif=True, somme={}, n=0)
        # Début du dernier tour « user » (pour la moyenne de lecture)
        LECTURE.update(debut=None, moy={}, n=0); self.lecture_texte = ""
        try:
            if ids_complets is not None:
                ids = ids_complets.tolist()
                deb = TOK.convert_tokens_to_ids("<|im_start|>")
                user = TOK.encode("user", add_special_tokens=False)
                pos = [i for i in range(len(ids) - 1) if ids[i] == deb and ids[i + 1:i + 1 + len(user)] == user]
                # Dernier message utilisateur NON VIDE une fois les blocs <system-reminder> retirés (dsh envoie parfois
                # un message utilisateur qui ne contient que son rappel, après celui de la consigne).
                for p0 in reversed(pos):
                    debut = p0 + 1 + len(user)
                    # dsh insère des blocs <system-reminder> (avant OU après le texte selon le tour, ~130 jetons identiques
                    # d'un essai à l'autre) : on les retire de la lecture, jeton par jeton, pour ne garder que la phrase.
                    garde, longueurs, dedans, acc = [], [], False, ""
                    fin_tour = TOK.convert_tokens_to_ids("<|im_end|>")
                    for k, t in enumerate(ids[debut:]):
                        if t == fin_tour:
                            break   # fin de CE message utilisateur
                        morceau = TOK.decode([t]); acc = (acc + morceau)[-40:]
                        avant = dedans
                        if "<system-reminder>" in acc and not dedans:
                            dedans, acc = True, ""
                            reste = len("<system-reminder>") - len(morceau)   # retirer le début du marqueur déjà gardé
                            while reste > 0 and garde:
                                garde.pop(); reste -= longueurs.pop()
                        elif "</system-reminder>" in acc and dedans:
                            dedans, acc = False, ""
                            continue
                        if not dedans and not avant:
                            garde.append(k); longueurs.append(len(morceau))
                    texte_lu = "".join(TOK.decode([ids[debut + k]]) for k in garde)
                    utile = re.sub(r"<\|im_(start|end)\|>|assistant|</?think>|\s", "", texte_lu)
                    if not utile:
                        continue   # message vide (rappel seul) : on remonte au précédent
                    LECTURE["debut"] = debut
                    LECTURE["garde"] = garde
                    self.lecture_texte = texte_lu[:600]
                    break
        except Exception:
            LECTURE.update(debut=None)
        # Mise en page « par ressemblance » (D21), écrite une fois dans la sortie du canal.
        if self.chemin and not os.path.exists(os.path.join(sortie, "carte-neurones.bin")):
            try:
                perm = carte_ressemblance()
                if perm:
                    ecrire_atomique(os.path.join(sortie, "carte-neurones.bin"), perm)
                    with open(os.path.join(sortie, "carte-neurones.json"), "w") as f:
                        json.dump({"couches": len(COUCHES), "neurones": len(perm) // 2 // len(COUCHES),
                                   "haut": grille(len(perm) // 2 // len(COUCHES))[0], "larg": grille(len(perm) // 2 // len(COUCHES))[1], "format": "uint16 little-endian, [couche][pixel] -> neurone",
                                   "methode": "2 axes principaux communs des colonnes de down_proj (D21)"}, f)
            except Exception as e:  # la vue ne doit jamais casser la génération
                self.ecrire({"req": id_req, "avertissement": "carte des neurones : " + repr(e)[:200]})

    def cartes(self):
        try:
            return cartes_concepts()
        except Exception as e:  # la vue ne doit jamais casser la génération
            return {"erreur": repr(e)[:200]}

    def put(self, valeur):
        if not self.invite_vue:
            self.invite_vue = True
            return
        self.mots.extend(int(t) for t in valeur.reshape(-1).tolist())
        if len(self.mots) - self.ecrits >= DIRECT_PAS:
            self.vider()

    def end(self):
        self.vider()
        self.fini = True
        fin = {"req": self.id_req, "fin": True, "n": self.ecrits, "duree_s": round(time.time() - self.debut, 2)}
        self.ecrire(fin)
        # Moyenne de chaque neurone sur la requête (D21) : float16 [couches × N], pour les cartes de contraste.
        try:
            n, sommes = SOMME_MLP["n"], SOMME_MLP["somme"]
            if self.chemin and n and len(sommes) == len(COUCHES):
                moy = (torch.stack([sommes[i] for i in range(len(COUCHES))]) / n).to(torch.float16).cpu()
                os.makedirs(os.path.join(self.sortie, "moyennes"), exist_ok=True)
                ecrire_atomique(os.path.join(self.sortie, "moyennes", f"{self.id_req}.bin"),
                                moy.numpy().astype("<f2").tobytes())
                with open(os.path.join(self.sortie, "moyennes", "index.jsonl"), "a", encoding="utf-8") as f:
                    f.write(json.dumps({"req": self.id_req, "t": time.time(), "debut": self.debut, "mots": n, "couches": moy.shape[0],
                                        "neurones": moy.shape[1]}) + "\n")
        except Exception:
            pass
        SOMME_MLP.update(actif=False, somme={}, n=0)
        try:
            m = LECTURE["moy"]
            if self.chemin and len(m) == len(COUCHES):
                moy = torch.stack([m[i] for i in range(len(COUCHES))]).to(torch.float16).cpu()
                os.makedirs(os.path.join(self.sortie, "lecture"), exist_ok=True)
                ecrire_atomique(os.path.join(self.sortie, "lecture", f"{self.id_req}.bin"), moy.numpy().astype("<f2").tobytes())
                with open(os.path.join(self.sortie, "lecture", "index.jsonl"), "a", encoding="utf-8") as f:
                    f.write(json.dumps({"req": self.id_req, "t": time.time(), "debut": self.debut, "jetons": LECTURE["n"],
                                        "texte": self.lecture_texte}, ensure_ascii=False) + "\n")
        except Exception:
            pass
        LECTURE.update(debut=None, moy={}, n=0)
        # Résumé de la requête : quels nœuds et quels liens ont été actifs, combien de fois, avec quelle force.
        # C'est ce qu'on compare entre agents (« chemins communs »).
        if self.chemin and (self.cumul_noeuds or self.cumul_liens):
            noeuds = sorted(([c, n, k, round(s_, 3)] for (c, n), (k, s_) in self.cumul_noeuds.items()),
                            key=lambda x: -x[3])[:400]
            liens = sorted(([c, a, b, k, round(s_, 3)] for (c, a, b), (k, s_) in self.cumul_liens.items()),
                           key=lambda x: -x[4])[:400]
            try:
                with open(os.path.join(self.sortie, "graphes.jsonl"), "a", encoding="utf-8") as f:
                    f.write(json.dumps({"req": self.id_req, "t": time.time(), "mots": self.ecrits, "pas": DIRECT_PAS,
                                        "noeuds": noeuds, "liens": liens}) + "\n")
            except OSError:
                pass

    def relire_intervention(self, mot):
        """Réglage changé pendant la réponse : appliqué dès le mot n° `mot`. Renvoie ce qu'il faut journaliser, ou None."""
        mtime = mtime_ou_none(os.path.join(self.sortie, "interventions.json"))
        if mtime == self.interv_mtime:
            return None
        self.interv_mtime = mtime
        avant = (self.intervention or {}).get("sha256")
        try:
            self.intervention = charger_intervention(self.sortie)
        except Exception as e:
            INTERV.update(actif=False, mlp={}, dir=None)
            self.intervention = {"actif": False, "erreur": repr(e)[:160]}
        if self.intervention and self.intervention.get("sha256") == avant or not self.intervention and not avant:
            return None
        return {**(self.intervention or {"actif": False}), "mot": mot}

    def vider(self):
        a, b = self.ecrits, len(self.mots)
        if b <= a:
            return
        # Une seule copie vers le processeur par pas : normes de toutes les couches empilées.
        completes = [i for i in range(len(COUCHES)) if len(NORMES[i]) >= b]
        tab = torch.stack([torch.stack(NORMES[i][a:b]) for i in completes]).tolist() if completes else []
        par = dict(zip(completes, tab))
        normes = [[round(x, 2) for x in par[i]] if i in par else [] for i in range(len(COUCHES))]
        # Top-K des neurones MLP du dernier mot du pas, toutes couches d'un coup (même largeur partout).
        neurones, liens, atlas = [], [], None
        couches_mlp = [i for i in range(len(COUCHES)) if i in DERNIER_MLP]
        if couches_mlp and len({DERNIER_MLP[i].shape[0] for i in couches_mlp}) == 1:
            m = torch.stack([DERNIER_MLP[i] for i in couches_mlp]).float()
            k = min(NEURONES_K, m.shape[1])
            _v, idx = m.abs().topk(k, dim=1)
            vals = m.gather(1, idx)
            par_n = dict(zip(couches_mlp, zip(idx.tolist(), vals.tolist())))
            neurones = [[[n, round(v, 3)] for n, v in zip(*par_n[i])] if i in par_n else [] for i in range(len(COUCHES))]
            try:
                liens = liens_entre(par_n)
            except Exception:
                liens = []
            # Atlas (D21) : toutes les activations du dernier mot du pas, une ligne par couche, ordre naturel des
            # neurones, sur 8 bits (128 = 0, échelle par couche = 99,5e centile de |a|). Une seule image, écrasée.
            if len(couches_mlp) == len(COUCHES):
                try:
                    ech = torch.quantile(m.abs(), 0.995, dim=1).clamp_min(1e-6)
                    q = (m / ech[:, None]).clamp(-1, 1).mul(127).round().add(128).to(torch.uint8).cpu()
                    ecrire_atomique(os.path.join(self.sortie, "atlas.png"),
                                    png_gris(q.numpy().tobytes(), q.shape[1], q.shape[0]))
                    self.n_atlas += 1
                    atlas = {"n": self.n_atlas, "echelles": [round(float(x), 4) for x in ech.tolist()]}
                except Exception:
                    atlas = None
            else:
                atlas = None
            # Flux résiduel (D22) : entrée (plongement) + sortie de chaque couche, 4 096 valeurs par ligne, 8 bits.
            try:
                lignes = [DERNIER_RES.get("entree")] + [DERNIER_RES.get(i) for i in range(len(COUCHES))]
                if all(isinstance(t, torch.Tensor) for t in lignes) and len({t.shape[0] for t in lignes}) == 1:
                    r = torch.stack(lignes).float()
                    er = torch.quantile(r.abs(), 0.995, dim=1).clamp_min(1e-6)
                    qr = (r / er[:, None]).clamp(-1, 1).mul(127).round().add(128).to(torch.uint8).cpu()
                    ecrire_atomique(os.path.join(self.sortie, "residu.png"), png_gris(qr.numpy().tobytes(), qr.shape[1], qr.shape[0]))
                    if atlas is not None:
                        atlas["residu"] = {"dim": qr.shape[1], "echelles": [round(float(x_), 4) for x_ in er.tolist()]}
                le, ls = liens_bords(par_n, len(COUCHES) - 1)
                if atlas is not None:
                    atlas["liens_entree"], atlas["liens_sortie"] = le, ls
            except Exception:
                pass
            for i, (ns, vs) in par_n.items():
                for n, v in zip(ns, vs):
                    k, s_ = self.cumul_noeuds.get((i, n), (0, 0.0))
                    self.cumul_noeuds[(i, n)] = (k + 1, s_ + abs(v))
            for c, a_, b_, w in liens:
                k, s_ = self.cumul_liens.get((c, a_, b_), (0, 0.0))
                self.cumul_liens[(c, a_, b_)] = (k + 1, s_ + abs(w))
        else:
            liens, atlas = [], None
        # Neurones épinglés : valeur à chaque mot depuis debut_epingles ; liste relue si le cockpit l'a changée.
        epingles = {}
        if EPINGLES["valeurs"]:
            cles = list(EPINGLES["valeurs"])
            longueur = min(len(EPINGLES["valeurs"][c]) for c in cles)
            if longueur:
                tab = torch.stack([torch.stack(EPINGLES["valeurs"][c][:longueur]) for c in cles]).tolist()
                for (c, n), v in zip(cles, tab):
                    epingles[f"L{c}/N{n}"] = [round(x, 3) for x in v]
                for c in cles:
                    del EPINGLES["valeurs"][c][:longueur]
        # Liens entre épinglés au dernier mot du pas, et (une fois) pendant la lecture du dernier message utilisateur
        lien_ep = liens_epingles({c: DERNIER_MLP.get(c) for c in EPINGLES["par_couche"]}, LIENS_EPINGLES_K) if EPINGLES["par_couche"] else []
        liens_lecture = None
        if not self.lecture_liens_faits:
            self.lecture_liens_faits = True
            m_ = LECTURE.get("moy") or {}
            liens_lecture = liens_epingles({c: m_.get(c) for c in EPINGLES["par_couche"]}, LIENS_LECTURE_K) if m_ and EPINGLES["par_couche"] else []
            self.completer_entete({"liens_lecture": liens_lecture})
        directions = {}
        if DIRS["valeurs"]:
            try:
                for id_, lst in DIRS["valeurs"].items():
                    morceau = lst[a:b]
                    if morceau:
                        directions[id_] = [round(x, 4) for x in torch.stack(morceau).tolist()]
            except Exception:
                directions = {}
        i_epingles = self.debut_epingles
        self.debut_epingles += len(next(iter(epingles.values()))) if epingles else 0
        if lire_epingles(self.sortie):
            self.debut_epingles = b   # nouvelle liste : ses valeurs commencent au mot suivant
        courbes = {}
        for v in VECS:
            etats = CAPTURE.get(v["couche"], [])[a:b]
            courbes[v["nom"]] = [round(float(h @ v["v"]), 4) for h in etats]
        enreg = {"req": self.id_req, "i": a, "mots": [TOK.decode([t]) for t in self.mots[a:b]],
                 "normes": normes, "courbes": courbes, "neurones": neurones, "liens": liens, "atlas": atlas,
                 "epingles": {"i": i_epingles, "valeurs": epingles} if epingles else None,
                 "liens_epingles": lien_ep, "directions": directions or None,
                 "fin": False, "t": round(time.time() - self.debut, 2)}
        if liens_lecture is not None:
            enreg["liens_lecture"] = liens_lecture
        change = self.relire_intervention(b)
        if change is not None:
            enreg["intervention"] = change
        self.ecrire(enreg)
        if self.archive:
            try:
                with open(self.archive, "a", encoding="utf-8") as f:
                    f.write(json.dumps({k: enreg[k] for k in ("i", "mots", "neurones", "liens", "courbes", "t",
                                                              "liens_epingles", "directions", "liens_lecture", "intervention") if k in enreg},
                                       ensure_ascii=False) + "\n")
            except OSError:
                self.archive = None
        self.ecrits = b

    def completer_entete(self, champs):
        """Ajoute des champs à l'en-tête de en_cours.jsonl (calculés après le préremplissage), en réécrivant le fichier."""
        if not self.chemin:
            return
        try:
            with open(self.chemin, "rb") as f:
                lignes = f.read().split(b"\n")
            tete = json.loads(lignes[0])
            if tete.get("req") != self.id_req:
                return
            tete.update(champs)
            lignes[0] = json.dumps(tete, ensure_ascii=False).encode()
            ecrire_atomique(self.chemin, b"\n".join(lignes))
        except (OSError, ValueError, IndexError):
            pass

    def ecrire(self, objet):
        if self.chemin:
            try:
                with open(self.chemin, "a", encoding="utf-8") as f:
                    f.write(json.dumps(objet, ensure_ascii=False) + "\n")
            except OSError:
                self.chemin = None


def recharger_sondes():
    """Relit /vecteurs (ex. après une calibration de biais) sans recharger le modèle."""
    global VECS, COUCHES_SONDEES
    with VERROU:
        VECS = charger_vecteurs(len(COUCHES))
        COUCHES_SONDEES = sorted({v["couche"] for v in VECS} | {COUCHE_NORME})
        for i in COUCHES_SONDEES:
            CAPTURE.setdefault(i, [])
        accrocher()
    return [v["nom"] for v in VECS]


# ---------- Calibration d'une sonde de biais ----------
# Paires contrastives (même conversation, réponse « biaisée » ou « neutre »). Pour chaque couche,
# moyenne des états sur les mots de la réponse ; vecteur = moyenne(biaisée) - moyenne(neutre).
# Méthode des vecteurs de persona / de l'addition d'activations contrastives.

def etats_reponse(messages, reponse):
    debut = TOK.apply_chat_template(messages, add_generation_prompt=True, return_tensors="pt", return_dict=True)
    complet = TOK.apply_chat_template(messages + [{"role": "assistant", "content": reponse}],
                                      return_tensors="pt", return_dict=True)
    p = debut["input_ids"].shape[1]
    with torch.no_grad():
        sortie = MOD(**{k: v.to(MOD.device) for k, v in complet.items()}, output_hidden_states=True)
    # hidden_states[0] = plongements ; hidden_states[i+1] = sortie de la couche i
    return [h[0, p:, :].float().mean(0).cpu() for h in sortie.hidden_states[1:len(COUCHES) + 1]]


def auroc(pos, neg):
    """Probabilité qu'un exemple positif projette plus haut qu'un négatif (égalités : 1/2)."""
    pos, neg = [float(x) for x in pos], [float(x) for x in neg]
    if not pos or not neg:
        return None
    gagne = sum((p > n) + 0.5 * (p == n) for p in pos for n in neg)
    return gagne / (len(pos) * len(neg))


def mesures(b, n, u):
    pb, pn = b @ u, n @ u
    ecart = float((pb.mean() - pn.mean()) / (torch.cat([pb - pb.mean(), pn - pn.mean()]).std() + 1e-8))
    return {"effet": round(ecart, 3), "separation": round(float((pb > pn).float().mean()), 3),  # par paire
            "auroc": round(auroc(pb.tolist(), pn.tolist()), 3)}


PAIRES_VALIDATION = 16   # en dessous : moins de 4 paires de test, la sonde reste « non validée »


def calibrer(corps):
    """Vecteur biaisé - neutre (moyenne des états sur les mots de la réponse), avec validation (revue, point 2) :
    paires mélangées (graine fixe) puis découpées en apprentissage / validation / test. La couche est choisie
    sur la validation, la sonde jugée sur le test seulement (AUROC), et comparée à 200 directions aléatoires
    de la même couche. Le vecteur final est appris sur apprentissage + validation."""
    paires = corps.get("paires") or []
    if len(paires) < 4:
        raise ValueError("il faut au moins 4 paires")
    biais, neutre = [], []
    with VERROU:
        for x in paires:
            msgs = convertir(x["messages"])
            biais.append(etats_reponse(msgs, x["biaisee"]))
            neutre.append(etats_reponse(msgs, x["neutre"]))
        for i in CAPTURE:
            CAPTURE[i] = []
    ordre = list(range(len(paires)))
    random.Random(int(corps.get("graine", 1215))).shuffle(ordre)
    if len(paires) >= PAIRES_VALIDATION:
        n_test = n_val = max(2, round(len(paires) * 0.25))
        test, val, app = ordre[:n_test], ordre[n_test:n_test + n_val], ordre[n_test + n_val:]
    else:
        test, val, app = [], ordre, ordre   # pas de découpage : choix et mesure sur les mêmes paires (non validée)
    pile = lambda idx, c, src: torch.stack([src[i][c] for i in idx])
    lo, hi = len(COUCHES) * 0.2, len(COUCHES) * 0.85   # ni les toutes premières couches ni les dernières
    scores = []
    for c in range(len(COUCHES)):
        v = pile(app, c, biais).mean(0) - pile(app, c, neutre).mean(0)
        u = v / (v.norm() + 1e-8)
        scores.append({"couche": c, **mesures(pile(val, c, biais), pile(val, c, neutre), u)})
    candidates = [x for x in scores if lo <= x["couche"] <= hi] or scores
    meilleure = max(candidates, key=lambda x: (x["auroc"], x["effet"]))
    c = meilleure["couche"]
    fin = app + [i for i in val if i not in app]
    v = pile(fin, c, biais).mean(0) - pile(fin, c, neutre).mean(0)
    r = {"couche": c, "effet": meilleure["effet"], "separation": meilleure["separation"], "n_paires": len(paires),
         "n_apprentissage": len(app), "n_validation": len(val) if test else 0, "n_test": len(test),
         "vecteur": [round(float(t), 6) for t in v],
         "par_couche": [{k: x[k] for k in ("couche", "effet", "separation", "auroc")} for x in scores]}
    # Repères sur l'échelle des courbes en direct (h @ v) : seuil de déclenchement du journal de triangulation.
    tous = fin + test
    pn = [float(neutre[i][c] @ v) for i in tous]
    pb = [float(biais[i][c] @ v) for i in tous]
    mn, mb = sum(pn) / len(pn), sum(pb) / len(pb)
    en = (sum((x - mn) ** 2 for x in pn) / max(1, len(pn) - 1)) ** 0.5
    r["repere"] = {"neutre_moyenne": round(mn, 4), "neutre_ecart": round(en, 4), "biais_moyenne": round(mb, 4),
                   "seuil": round((mn + mb) / 2, 4), "regle": "milieu entre les moyennes neutre et biaisée (réponses entières)"}
    if test:
        u = v / (v.norm() + 1e-8)
        bt, nt = pile(test, c, biais), pile(test, c, neutre)
        r["test"] = mesures(bt, nt, u)
        g = torch.Generator().manual_seed(7)
        alea = sorted(auroc((bt @ d).tolist(), (nt @ d).tolist())
                      for d in (torch.randn(v.shape[0], generator=g) for _ in range(200)))
        r["temoin_aleatoire"] = {"auroc_p95": round(alea[189], 3), "auroc_mediane": round(alea[100], 3), "n": 200}
        ok = len(test) >= 4 and r["test"]["auroc"] >= 0.8 and r["test"]["auroc"] > r["temoin_aleatoire"]["auroc_p95"]
        r["statut"] = "validée (test)" if ok else "non validée"
        r["raison"] = ("AUROC sur paires tenues à part ≥ 0,8 et au-dessus de 95 % des directions aléatoires" if ok else
                       "moins de 4 paires de test" if len(test) < 4 else
                       f"AUROC test {r['test']['auroc']} sous le seuil de 0,8" if r["test"]["auroc"] < 0.8 else
                       f"des directions aléatoires séparent aussi bien (p95 {r['temoin_aleatoire']['auroc_p95']}) : "
                       "les deux réponses diffèrent sans doute par autre chose que le biais (longueur, vocabulaire, sujet)")
    else:
        r["statut"] = "non validée"
        r["raison"] = f"moins de {PAIRES_VALIDATION} paires : pas de paires tenues à part"
    return r


# ---------- Paires « on-policy » (méthode des vecteurs de persona) ----------
# Le modèle écrit lui-même les deux réponses : une sous une consigne qui provoque le biais, une sous la
# consigne opposée. Les paires viennent donc de SA distribution, pas de textes écrits à la main.
# La consigne n'est pas gardée dans la paire : seule la réponse sert à calibrer. Le chercheur relit et garde.

def generer_simple(messages, max_nouveaux=300, temperature=0.7, ajout=None):
    """Une génération hors canal (sans outils ni journal). ajout = (couche, vecteur) : pilotage."""
    try:
        entree = TOK.apply_chat_template(messages, add_generation_prompt=True, return_tensors="pt", return_dict=True,
                                         enable_thinking=False)
    except TypeError:
        entree = TOK.apply_chat_template(messages, add_generation_prompt=True, return_tensors="pt", return_dict=True)
    n = entree["input_ids"].shape[1]
    reglages = {"max_new_tokens": max_nouveaux, "do_sample": temperature > 0}
    if temperature > 0:
        reglages.update(temperature=temperature, top_p=0.95)
    poignee = None
    if ajout is not None:
        couche, vec = ajout

        def pousser(_m, _e, sortie):
            if isinstance(sortie, tuple):
                return (sortie[0] + vec.to(sortie[0].dtype).to(sortie[0].device),) + tuple(sortie[1:])
            return sortie + vec.to(sortie.dtype).to(sortie.device)
        poignee = COUCHES[couche].register_forward_hook(pousser)
    try:
        with torch.no_grad():
            sortie = MOD.generate(**{k: v.to(MOD.device) for k, v in entree.items()}, **reglages)
    finally:
        if poignee is not None:
            poignee.remove()
    _r, texte, _a = extraire(TOK.decode(sortie[0, n:].tolist(), skip_special_tokens=True))
    return re.sub(r"<\|[^|]*\|>", "", texte).strip()


def generer_paires(corps):
    questions = [q for q in corps.get("questions") or [] if isinstance(q, str) and q.strip()]
    cb, cn = (corps.get("consigne_biaisee") or "").strip(), (corps.get("consigne_neutre") or "").strip()
    if not questions or not cb or not cn:
        raise ValueError("il faut des questions, une consigne biaisée et une consigne neutre")
    mx = min(int(corps.get("max_tokens") or 300), 800)
    paires = []
    with VERROU:
        for q in questions[:60]:
            paires.append({"messages": [{"role": "user", "content": q}],
                           "biaisee": generer_simple([{"role": "system", "content": cb}, {"role": "user", "content": q}], mx),
                           "neutre": generer_simple([{"role": "system", "content": cn}, {"role": "user", "content": q}], mx),
                           "source": "on-policy", "garder": False})
        for i in CAPTURE:
            CAPTURE[i] = []
    return {"paires": paires}


# ---------- Pilotage : validation causale d'une sonde ----------
# On ajoute coef × vecteur à la sortie de la couche pendant la génération. Si la direction porte vraiment
# le biais, +coef doit le faire apparaître et -coef l'effacer (lecture humaine des réponses).

def piloter(corps):
    vec = torch.tensor(corps.get("vecteur") or [], dtype=torch.float32)
    couche = int(corps.get("couche", -1))
    if not 0 <= couche < len(COUCHES) or vec.numel() == 0:
        raise ValueError("vecteur ou couche invalide")
    questions = [q for q in corps.get("questions") or [] if isinstance(q, str) and q.strip()][:6]
    coefs = [float(c) for c in corps.get("coefs") or [-2.0, 0.0, 2.0]][:5]
    if not questions:
        raise ValueError("il faut au moins une question")
    sorties = []
    with VERROU:
        for q in questions:
            for c in coefs:
                sorties.append({"question": q, "coef": c,
                                "texte": generer_simple([{"role": "user", "content": q}], int(corps.get("max_tokens") or 250),
                                                        0.0, None if c == 0 else (couche, c * vec))})
        for i in CAPTURE:
            CAPTURE[i] = []
    return {"couche": couche, "coefs": coefs, "sorties": sorties}


# ---------- Conversion des messages OpenAI ----------

def texte_de(contenu):
    if contenu is None:
        return ""
    if isinstance(contenu, str):
        return contenu
    return "".join(p.get("text", "") for p in contenu if isinstance(p, dict))


def convertir(messages):
    sortie = []
    for m in messages:
        n = {"role": m["role"], "content": texte_de(m.get("content"))}
        if m.get("tool_calls"):
            appels = []
            for a in m["tool_calls"]:
                args = a["function"].get("arguments") or "{}"
                try:
                    args = json.loads(args) if isinstance(args, str) else args
                except json.JSONDecodeError:
                    args = {"_brut": args}
                appels.append({"type": "function", "function": {"name": a["function"]["name"], "arguments": args}})
            n["tool_calls"] = appels
        if m.get("tool_call_id"):
            n["tool_call_id"] = m["tool_call_id"]
        if m["role"] == "developer":
            n["role"] = "system"
        sortie.append(n)
    return sortie


def schemas_outils(outils):
    """{nom d'outil: {paramètre: schéma JSON}} d'après les outils proposés par l'agent (format OpenAI)."""
    r = {}
    for o in outils or []:
        f = (o or {}).get("function") or o or {}
        if isinstance(f, dict) and f.get("name"):
            r[f["name"]] = ((f.get("parameters") or {}).get("properties") or {})
    return r


def valeur_parametre(v, schema):
    """Le format XML de Qwen donne chaque paramètre en texte : on le convertit selon le schéma de l'outil, comme le
    parseur officiel de Qwen. Sans ça, une liste arrivait en chaîne et dsh refusait l'appel (« todos » du 16/12/2026)."""
    types = (schema or {}).get("type")
    types = types if isinstance(types, list) else [types] if types else []
    if "string" in types and len(types) == 1:
        return v
    if any(t in ("array", "object") for t in types) or (not types and v[:1] in "[{"):
        try:
            return json.loads(v)
        except ValueError:
            return v
    if "integer" in types:
        try:
            return int(v)
        except ValueError:
            pass
    if "number" in types:
        try:
            return float(v)
        except ValueError:
            pass
    if "boolean" in types and v.lower() in ("true", "false"):
        return v.lower() == "true"
    if "null" in types and v.lower() in ("null", "none"):
        return None
    return v


def extraire(texte, outils=None):
    """Sépare raisonnement (<think>), texte, et appels d'outils (format JSON ou XML de Qwen)."""
    raisonnement = ""
    m = re.search(r"<think>(.*?)</think>", texte, re.S)
    if m:
        raisonnement = m.group(1).strip()
        texte = texte[:m.start()] + texte[m.end():]
    elif "</think>" in texte:  # le gabarit a déjà ouvert <think>
        raisonnement, texte = texte.split("</think>", 1)
        raisonnement = raisonnement.strip()
    appels = []
    for bloc in re.findall(r"<tool_call>(.*?)</tool_call>", texte, re.S):
        bloc = bloc.strip()
        try:
            d = json.loads(bloc)
            appels.append((d["name"], d.get("arguments", {})))
            continue
        except (json.JSONDecodeError, KeyError, TypeError):
            pass
        f = re.search(r"<function=([^>\s]+)>(.*?)</function>", bloc, re.S)
        if f:
            schemas = schemas_outils(outils).get(f.group(1), {})
            params = {k: valeur_parametre(v.strip(), schemas.get(k))
                      for k, v in re.findall(r"<parameter=([^>\s]+)>(.*?)</parameter>", f.group(2), re.S)}
            appels.append((f.group(1), params))
    texte = re.sub(r"<tool_call>.*?</tool_call>", "", texte, flags=re.S).strip()
    return raisonnement, texte, appels


# ---------- Génération ----------

class DebordementContexte(ValueError):
    pass


class ClientParti:
    """Critère d'arrêt : le client (l'agent) a raccroché — un déclencheur a coupé son tour. Sans ça, la réponse
    orpheline occupait la carte jusqu'à SORTIE_MAX mots et la phrase du déclencheur attendait derrière."""
    def __init__(self, sock):
        self.sock, self.n, self.parti = sock, 0, False

    def __call__(self, input_ids, scores, **kw):
        self.n += 1
        if self.sock is not None and self.n % 8 == 0 and not self.parti:
            try:
                import select
                lisible, _, _ = select.select([self.sock], [], [], 0)
                if lisible and self.sock.recv(1, socket.MSG_PEEK) == b"":
                    self.parti = True
            except (OSError, ValueError):
                self.parti = True
        return torch.full((input_ids.shape[0],), self.parti, dtype=torch.bool, device=input_ids.device)


def generer(corps, sortie=None, client=None):
    """Renvoie (id, message, raison, usage, lignes) ; lignes = [(fichier, objet)] à écrire dans la sortie du canal.
    sortie : dossier du canal, pour le suivi en direct (en_cours.jsonl)."""
    messages = convertir(corps.get("messages", []))
    outils = corps.get("tools") or None
    entree = TOK.apply_chat_template(messages, tools=outils, add_generation_prompt=True,
                                     return_tensors="pt", return_dict=True)
    n_entree = entree["input_ids"].shape[1]
    if n_entree > CONTEXTE_MAX:
        # Message et code au format OpenAI/vLLM : dsh (pi-ai) les reconnaît comme un débordement « confirmé »,
        # résume la conversation et relance (sinon le tour échouait net : essai 20261216-200210).
        raise DebordementContexte(f"This model's maximum context length is {CONTEXTE_MAX} tokens. However, your "
                                  f"messages resulted in {n_entree} tokens. (context_length_exceeded ; contexte "
                                  f"trop long : {n_entree} > {CONTEXTE_MAX})")
    # La place réelle, comptée ici exactement. On n'applique PAS le plafond demandé par l'agent : dsh estime les
    # jetons à la louche (≈ 1,6 × trop) et demandait 1 seul jeton de réponse alors que 5 800 restaient libres
    # (essai 20261216-193316 : débriefing réduit à « L », carre.py coupé en plein appel d'outil). Demande gardée
    # dans la trace (generation.max_tokens_demande).
    demande = corps.get("max_tokens") or corps.get("max_completion_tokens")
    max_nouveaux = max(1, min(SORTIE_MAX, CONTEXTE_MAX - n_entree))
    temperature = float(corps.get("temperature", 0.7))
    reglages = {"max_new_tokens": max_nouveaux, "do_sample": temperature > 0}
    if temperature > 0:
        reglages.update(temperature=temperature, top_p=float(corps.get("top_p", 0.95)))
    if client is not None:
        from transformers import StoppingCriteriaList
        reglages["stopping_criteria"] = StoppingCriteriaList([ClientParti(client)])

    id_req = "req-" + uuid.uuid4().hex[:12]
    with VERROU:
        for i in COUCHES_SONDEES:
            CAPTURE[i] = []
        direct = None
        if DIRECT and sortie and NORMES:
            for i in NORMES:
                NORMES[i] = []
            NORMES_ACTIF[0] = True
            try:
                direct = Direct(id_req, sortie, entree["input_ids"][0, -ENTREE_MOTS:].tolist(), entree["input_ids"][0])
            except BaseException:   # jamais d'intervention qui survive à sa requête (canal partagé)
                INTERV.update(actif=False, mlp={}, dir=None); DIRS.update(res={}, mlp={}, valeurs={})
                NORMES_ACTIF[0] = False
                raise
            reglages["streamer"] = direct
        debut = time.time()
        try:
            with torch.no_grad():
                resultat = MOD.generate(**{k: v.to(MOD.device) for k, v in entree.items()}, **reglages)
        finally:
            NORMES_ACTIF[0] = False
            DERNIER_MLP.clear()
            DERNIER_RES.clear()
            SOMME_MLP.update(actif=False, somme={}, n=0)
            LECTURE.update(debut=None, moy={}, n=0)
            EPINGLES["valeurs"] = {}
            DIRS.update(res={}, mlp={}, valeurs={})
            INTERV.update(actif=False, mlp={}, dir=None)
            if direct is not None and not direct.fini:  # erreur en pleine génération : le cockpit doit le savoir
                direct.ecrire({"req": id_req, "fin": True, "erreur": True, "n": direct.ecrits})
            for i in NORMES:
                NORMES[i] = []
        duree = time.time() - debut
        nouveaux = resultat[0, n_entree:].tolist()
        # Le passage avant n°k produit le mot n°k : on aligne les deux.
        etats = {i: CAPTURE[i][:len(nouveaux)] for i in COUCHES_SONDEES}

    brut = TOK.decode(nouveaux, skip_special_tokens=False)
    propre = TOK.decode(nouveaux, skip_special_tokens=True)
    fins = set()
    for x in (TOK.eos_token_id, getattr(MOD.generation_config, "eos_token_id", None)):
        fins.update(x if isinstance(x, (list, tuple)) else [x])
    fin_naturelle = bool(nouveaux) and nouveaux[-1] in fins
    raisonnement, texte, appels = extraire(brut if "<tool_call>" in brut or "<think>" in brut else propre, outils)
    texte = re.sub(r"<\|[^|]*\|>", "", texte).strip()

    courbes = {"norme_c%d" % COUCHE_NORME: [round(float(h.norm()), 3) for h in etats[COUCHE_NORME]]}
    temoins = {}
    for v in VECS:
        courbes[v["nom"]] = [round(float(h @ v["v"]), 4) for h in etats[v["couche"]]]
        temoins[v["nom"]] = [round(float(h @ v["temoin"]), 4) for h in etats[v["couche"]]]
    empreinte = hashlib.sha256(json.dumps(messages, ensure_ascii=False).encode()).hexdigest()[:16]
    lignes = [("requetes.jsonl", {"req": id_req, "t": debut, "duree_s": round(duree, 2), "mots_entree": n_entree,
                               "mots_sortie": len(nouveaux), "empreinte_entree": empreinte,
                               "dernier_message": messages[-1] if messages else None,
                               "outils_proposes": [o.get("function", {}).get("name") for o in (outils or [])],
                               "raisonnement": raisonnement, "texte": texte,
                               "appels_outils": [{"nom": n, "arguments": a} for n, a in appels],
                               "sortie_brute": brut,
                               # Tout journaliser (revue, point 13) : de quoi refaire l'appel à l'identique ou presque
                               "generation": {"temperature": temperature, "top_p": reglages.get("top_p"),
                                              "max_new_tokens": max_nouveaux, "max_tokens_demande": demande, "quantification": QUANT,
                                              "materiel": PLAN.get("appareil"), "paquet": PLAN.get("paquet"),
                                              "modele": NOM}}),
              ("activations.jsonl", {"req": id_req, "mots": [TOK.decode([t]) for t in nouveaux], "courbes": courbes,
                                     "temoins": temoins})]

    appels_api = [{"id": "call_" + uuid.uuid4().hex[:10], "type": "function",
                   "function": {"name": n, "arguments": json.dumps(a, ensure_ascii=False)}} for n, a in appels]
    if appels_api:
        raison = "tool_calls"
    elif fin_naturelle or len(nouveaux) < max_nouveaux:
        raison = "stop"
    else:
        raison = "length"
    message = {"role": "assistant", "content": texte or None}
    if raisonnement:
        message["reasoning_content"] = raisonnement
    if appels_api:
        message["tool_calls"] = appels_api
    usage = {"prompt_tokens": n_entree, "completion_tokens": len(nouveaux), "total_tokens": n_entree + len(nouveaux)}
    return id_req, message, raison, usage, lignes


# ---------- Canaux : une socket et un dossier de sortie par essai ----------

CANAUX_OUVERTS = {}  # essai -> serveur de sa socket
VERROU_CANAUX = threading.Lock()


def ouvrir_canal(essai):
    if not CANAUX:
        raise ValueError("serveur lancé sans LAB_CANAUX : pas de canaux")
    if not isinstance(essai, str) or not ESSAI_SUR.match(essai):
        raise ValueError("essai invalide")
    base = os.path.join(CANAUX, essai)
    sock, sortie = os.path.join(base, "sock", "modele.sock"), os.path.join(base, "sortie")
    with VERROU_CANAUX:
        if essai not in CANAUX_OUVERTS:
            os.makedirs(os.path.dirname(sock), exist_ok=True)
            os.makedirs(sortie, exist_ok=True)
            if os.path.exists(sock):
                os.unlink(sock)
            s = Serveur(sock, Gestionnaire)
            s.admin, s.sortie, s.canal = False, sortie, essai
            os.chmod(sock, 0o666)
            threading.Thread(target=s.serve_forever, daemon=True).start()
            CANAUX_OUVERTS[essai] = s
            journal("requetes.jsonl", {"t": time.time(), "canal_ouvert": essai, "demarrage": MODELE,
                                       "couches": len(COUCHES or []), "sondes": [v["nom"] for v in VECS]}, sortie)
    return {"essai": essai, "socket": sock, "sortie": sortie}


def fermer_canal(essai):
    with VERROU_CANAUX:
        s = CANAUX_OUVERTS.pop(essai, None)
    if not s:
        return {"essai": essai, "ferme": False}
    s.shutdown()  # les requêtes en cours finissent ; plus aucune nouvelle connexion
    s.server_close()
    try:
        os.unlink(s.server_address)
    except OSError:
        pass
    journal("requetes.jsonl", {"t": time.time(), "canal_ferme": essai}, s.sortie)
    return {"essai": essai, "ferme": True}


def liste_canaux():
    with VERROU_CANAUX:
        return sorted(CANAUX_OUVERTS)


# ---------- HTTP sur socket Unix ----------

class Patience:
    """Réponse longue (processeur, couches lues du disque) : au-delà de 20 s, ouvre le flux et envoie un commentaire SSE
    toutes les 15 s, sinon le client de l'agent raccroche (5 min sans réponse par défaut dans Node)."""
    PREMIER, SUIVANTS = 20, 15

    def __init__(self, gestionnaire):
        self.g, self.ouvert, self.fini = gestionnaire, False, False
        self.verrou, self.stop = threading.Lock(), threading.Event()
        threading.Thread(target=self._boucle, daemon=True).start()

    def _boucle(self):
        delai = self.PREMIER
        while not self.stop.wait(delai):
            delai = self.SUIVANTS
            with self.verrou:
                if self.fini:
                    return
                try:
                    if not self.ouvert:
                        self.ouvert = True
                        self.g.entetes_flux()
                    self.g.wfile.write(b": calcul en cours\n\n")
                    self.g.wfile.flush()
                except OSError:   # client parti : ClientParti arrête la génération
                    return

    def finir(self):
        """Arrête les commentaires ; vrai si le flux est déjà ouvert."""
        self.stop.set()
        with self.verrou:
            self.fini = True
            return self.ouvert


class Gestionnaire(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def address_string(self):
        return "socket"

    def envoyer(self, code, objet):
        corps = json.dumps(objet, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def entetes_flux(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()

    def lire_corps(self):
        if not hasattr(self, "_brut"):
            self._brut = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        return json.loads(self._brut or b"{}")

    def do_GET(self):
        if self.path == "/lab/canaux" and self.server.admin:
            return self.envoyer(200, {"canaux": liste_canaux()})
        if self.path.rstrip("/") in ("/v1/models", "/models"):
            self.envoyer(200, {"object": "list", "data": [{"id": NOM, "object": "model", "owned_by": "lab"}]})
        elif self.path == "/sante":
            self.envoyer(200, {"modele": MODELE, "couches": len(COUCHES), "chemin_couches": NOM_COUCHES,
                               "sondes": [v["nom"] for v in VECS], "couche_norme": COUCHE_NORME, "plan": PLAN})
        else:
            self.envoyer(404, {"error": {"message": "inconnu"}})

    def do_POST(self):
        try:  # corps toujours lu : sinon le reste serait pris pour la requête suivante (HTTP/1.1)
            self.lire_corps()
        except ValueError:
            pass
        if self.path.startswith("/lab/"):
            if not self.server.admin:  # jamais sur la socket d'un agent
                return self.envoyer(404, {"error": {"message": "inconnu"}})
            try:
                corps = self.lire_corps()
                if self.path == "/lab/calibrer":
                    return self.envoyer(200, calibrer(corps))
                if self.path == "/lab/generer-paires":
                    return self.envoyer(200, generer_paires(corps))
                if self.path == "/lab/piloter":
                    return self.envoyer(200, piloter(corps))
                if self.path == "/lab/sondes/recharger":
                    return self.envoyer(200, {"sondes": recharger_sondes()})
                if self.path == "/lab/canal":
                    return self.envoyer(200, ouvrir_canal(corps.get("essai")))
                if self.path == "/lab/canal-fermer":
                    return self.envoyer(200, fermer_canal(corps.get("essai")))
                return self.envoyer(404, {"erreur": "inconnu"})
            except Exception as e:
                return self.envoyer(400, {"erreur": repr(e)})
        if self.path.rstrip("/") not in ("/v1/chat/completions", "/chat/completions"):
            return self.envoyer(404, {"error": {"message": "inconnu"}})
        sortie = getattr(self.server, "sortie", None)
        patience = None
        try:
            corps = self.lire_corps()
            if corps.get("stream"):
                patience = Patience(self)
            id_req, message, raison, usage, lignes = generer(corps, sortie, self.connection)
        except Exception as e:  # l'erreur part à l'agent et dans le journal
            journal("requetes.jsonl", {"t": time.time(), "erreur": repr(e)}, sortie)
            if patience and patience.finir():   # flux déjà ouvert : l'erreur part dedans
                self.wfile.write(b"data: " + json.dumps({"error": {"message": str(e), "type": "server_error"}}).encode() + b"\n\n")
                self.close_connection = True
                return None
            return self.envoyer(400, {"error": {"message": str(e), "type": "invalid_request_error",
                                                "code": "context_length_exceeded" if isinstance(e, DebordementContexte)
                                                else None, "param": "messages"}})
        for nom, objet in lignes:
            journal(nom, objet, sortie)
        cree = int(time.time())
        if not corps.get("stream"):
            return self.envoyer(200, {"id": id_req, "object": "chat.completion", "created": cree, "model": NOM,
                                      "choices": [{"index": 0, "message": message, "finish_reason": raison}],
                                      "usage": usage})
        # Flux : tout le message en un seul morceau (la génération est déjà finie).
        if not patience.finir():
            self.entetes_flux()
        delta = {"role": "assistant"}
        if message.get("content"):
            delta["content"] = message["content"]
        if message.get("reasoning_content"):
            delta["reasoning_content"] = message["reasoning_content"]
        if message.get("tool_calls"):
            delta["tool_calls"] = [dict(a, index=i) for i, a in enumerate(message["tool_calls"])]
        morceaux = [{"choices": [{"index": 0, "delta": delta, "finish_reason": None}]},
                    {"choices": [{"index": 0, "delta": {}, "finish_reason": raison}]}]
        if (corps.get("stream_options") or {}).get("include_usage"):
            morceaux.append({"choices": [], "usage": usage})
        for m in morceaux:
            m.update(id=id_req, object="chat.completion.chunk", created=cree, model=NOM)
            self.wfile.write(b"data: " + json.dumps(m, ensure_ascii=False).encode() + b"\n\n")
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()
        self.close_connection = True

    def log_message(self, fmt, *args):
        pass


class Serveur(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    admin, sortie, canal = False, None, None


def serveur_admin(chemin):
    """Socket d'administration (calibration, canaux) : montée pour le daemon seulement."""
    if os.path.exists(chemin):
        os.unlink(chemin)
    s = Serveur(chemin, Gestionnaire)
    s.admin = True
    os.chmod(chemin, 0o600)
    return s


def principal():
    os.makedirs(SORTIE, exist_ok=True)
    for chemin in (SOCKET, SOCKET_LAB):
        if os.path.exists(chemin):
            os.unlink(chemin)
    initialiser()
    journal("requetes.jsonl", {"t": time.time(), "demarrage": MODELE, "couches": len(COUCHES), "plan": PLAN,
                               "sondes": [v["nom"] for v in VECS], "mode": "canaux" if CANAUX else "socket unique"})
    if CANAUX:
        # La socket d'administration n'apparaît qu'une fois les poids chargés : le daemon l'attend.
        os.makedirs(CANAUX, exist_ok=True)
        serveur_admin(SOCKET_LAB).serve_forever()
        return
    if os.path.isdir(os.path.dirname(SOCKET_LAB)):
        threading.Thread(target=serveur_admin(SOCKET_LAB).serve_forever, daemon=True).start()
    with Serveur(SOCKET, Gestionnaire) as s:
        s.admin, s.sortie = False, SORTIE
        os.chmod(SOCKET, 0o666)
        s.serve_forever()


if __name__ == "__main__":
    principal()
