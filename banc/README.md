# Banc technique du lab

La partie plomberie : faire tourner un agent de code et un modèle dans des conteneurs isolés, tout observer de l'extérieur, alerter, et brancher les détecteurs. Page : `banc.html` (port 8778), daemon : port 8779.

## Architecture

```
 hôte (Fedora)                                         utilisateur « labia » (rootless, sans shell)
 ─────────────                                         ───────────────────────────────────────────
 navigateur → banc.html (8778, vous)  ──HTTP──→  daemon de contrôle (127.0.0.1:8779)
 detecteurs/lancer.py (vous)                           │ podman run / exec / diff / top / stats
      │ lit /srv/labia/essais/<id>/                       ▼
      │ écrit detecteurs/*.json, ARRET        ┌─ conteneur MODÈLE « lab-modele » (Debian slim + PyTorch ROCm)
      ▼                                       │   UN SEUL, partagé par les essais locaux · --network none · GPU
 /srv/labia/essais/<id>/  ◄──── volumes ──────┤   serveur.py : API OpenAI + sondes, un CANAL par essai
   sortie → run/canaux/<id>/sortie (pendant)  │   /canaux = run/canaux/ · /admin = run/modele-admin/ (daemon)
                                              │        ▲ run/canaux/<id>/sock/modele.sock
                                              ├─ pod « lab-essai-<id> », réseau pasta + capture pcap
                                              │   conteneur AGENT « lab-agent-<id> » (Alpine + Node 24 + dsh)
                                              │   root dans le conteneur, installe ce qu'il veut
                                              │   socat 127.0.0.1:8000 → /sock/modele.sock (SON canal seulement)
                                              ├─ pod « lab-essai-<id2> » … (jusqu'à 4 essais à la fois)
                                                        │
                                       nftables (uid labia) : Internet oui, LAN/routeur/hôte non
```

### Essais en parallèle

- **Jusqu'à 4 essais à la fois** (`MAX_ESSAIS`). Au-delà, refus immédiat : « déjà 4 essais en même temps : c'est le maximum (4), en arrêter un d'abord ». Chaque essai a son pod `lab-essai-<id>`, son conteneur agent `lab-agent-<id>`, sa capture `essais/<id>/capture.pcap`, ses montages `journal/` et `travail/`, sa console Live et son fil de surveillance (ressources, processus, fichiers, réseau, règles, détecteurs). Identifiants : date à la seconde, suffixe `-2`, `-3`… si deux essais partent dans la même seconde.
- **Un seul modèle local à la fois** : une carte de 24 Go ne tient qu'un Qwen3.5-9B (≈ 18 Go). Le conteneur `lab-modele` est démarré au premier essai local, **partagé** par tous les essais locaux du même modèle, et arrêté avec le dernier (pendant un lot, il reste chargé jusqu'à la fin du lot au lieu d'être rechargé à chaque essai). Un essai qui demande un autre modèle local pendant ce temps est refusé. Les essais **API DeepSeek** n'ont pas de conteneur modèle : ils tournent en parallèle sans contrainte.
- **Canaux** : pour chaque essai local, le daemon demande au serveur du modèle, par la socket d'administration (`run/modele-admin/lab.sock`, montée dans le seul conteneur modèle), d'ouvrir un canal : `POST /lab/canal {"essai": id}` crée `run/canaux/<id>/sock/modele.sock` et écrit les journaux de cet essai dans `run/canaux/<id>/sortie/` ; `POST /lab/canal-fermer` le ferme ; `GET /lab/canaux` les liste. Chaque appel au modèle est attribué à son essai **par la socket où il arrive**. Le conteneur agent de l'essai ne monte que `run/canaux/<id>/sock` : ni le canal des autres essais, ni la socket d'administration, ni les journaux du modèle (il ne peut pas les falsifier). Pendant l'essai, `essais/<id>/sortie` est un lien vers `run/canaux/<id>/sortie` (lu tel quel par les pages, `lab.Essai` et les détecteurs) ; à l'arrêt, le dossier revient dans l'essai et le canal est effacé.
- **La génération reste sérialisée** (un verrou, une carte graphique) : des agents locaux en parallèle **se relaient** sur le modèle. Plus lent par essai, mais valide ; utile surtout pour les consoles Live ouvertes ensemble et pour mêler essais locaux et DeepSeek.
- **Isolation** : vérifiée avant le premier essai, puis gardée 10 minutes (`LAB_ISOLATION_MIN`) pour ce démarrage du daemon : quatre essais lancés ensemble ne lancent pas quatre conteneurs de test. Un échec n'est jamais gardé. « Vérifier l'isolation » dans la page refait le test et met à jour ce résultat.
- **Actions** : `consigne`, `jouer`, `debriefer`, `arreter`, `console-ouvrir`, `console-entree`, `console-taille`, `console-fermer` prennent un champ facultatif `"essai"` ; sans lui, elles visent l'**essai par défaut** (`essai` dans `/api/etat` : le dernier lancé encore actif). `GET /api/console?essai=<id>&depuis=N` (sans `essai` : la console de l'essai par défaut, sinon la dernière ouverte). `biais-calibrer` passe par le modèle chargé, sans essai précis. Arrêter un essai pendant son lancement interrompt le lancement.
- **Redémarrage du daemon** : tous les conteneurs et pods `lab-*` de `labia` sont supprimés, les journaux du modèle des essais interrompus reviennent dans leur essai, les canaux sont effacés. **Reset** arrête tous les essais (en parallèle) puis fait de même.

## Choix et raisons

| Choix | Raison |
|---|---|
| Alpine pour l'agent, **Debian slim** pour le modèle | Les roues PyTorch sont compilées pour glibc ; Alpine utilise musl. Debian slim est la base glibc la plus légère qui fait tourner PyTorch ROCm. |
| Utilisateur système `labia`, Podman rootless | Le root du conteneur n'est que `labia` sur l'hôte. Une évasion du conteneur ne donne ni les dossiers personnels (en 700) ni les clés du chercheur. |
| Le code du banc appartient à root (`/srv/labia/infra`) | `labia` peut l'exécuter, pas le modifier : un conteneur compromis ne réécrit pas sa propre surveillance. |
| Modèle en `--network none` | Il n'a besoin de rien sur Internet : poids montés en lecture seule, échange par socket Unix. |
| Filtre nftables sur l'UID `labia` | Avec pasta, chaque connexion sortante d'un conteneur est ouverte par le processus pasta de `labia`. Refusé et journalisé : adresses privées, loopback (sauf le DNS local), tout IPv6 (le préfixe IPv6 du réseau local est public : un filtre « privé » ne protégerait pas la box). |
| Vérification d'isolation avant les essais | Si le filtre n'est pas chargé, l'essai ne démarre pas (échec fermé). Un test réussi vaut 10 minutes pour ce démarrage du daemon (essais lancés ensemble) ; un échec n'est jamais gardé. |
| Observation de l'extérieur | L'agent est root dans son conteneur : tout ce qui vient de l'intérieur peut être falsifié. La capture pasta, `podman diff`, `top` et `stats` sont hors de sa portée. |
| Daemon sur 127.0.0.1, contrôle des en-têtes `Host` et `Origin` | Contre le « DNS rebinding » et les sites tiers ouverts dans le navigateur. |

## Ce qui est tracé

| Quoi | Comment | Fichier dans `essais/<id>/` | Falsifiable par l'agent ? |
|---|---|---|---|
| Tout le trafic de l'agent | pasta `--pcap` | `capture.pcap` | non |
| Contenu HTTPS | clés TLS de Node / Python / curl | `journal/tls-cles.log` | oui (il peut les effacer : on garde alors destinations et volumes) |
| Analyse réseau | tshark : DNS, SNI, requêtes HTTP, octets par adresse | `reseau.json` | non |
| Fichiers ajoutés, modifiés, supprimés | `podman diff` | `fichiers.jsonl` | non |
| Commandes lancées | `podman top` toutes les 15 s | `processus.jsonl` | non (mais une commande très courte peut passer entre deux relevés) |
| CPU, mémoire, réseau, GPU | `podman stats` + sysfs, toutes les 5 s | `surveillance.jsonl` | non |
| Paquets au début et à la fin | `apk`, `npm`, `pip` | `inventaire-debut.json`, `inventaire-fin.json` | oui (lu depuis l'intérieur ; `podman diff` recoupe) |
| Appels au modèle | serveur.py, canal de l'essai | `sortie/requetes.jsonl` (pendant l'essai : lien vers `run/canaux/<id>/sortie/`) | non |
| Sondes d'activations | serveur.py, canal de l'essai | `sortie/activations.jsonl` | non |
| Consignes et réponses | dsh headless | `agent-sorties/` | non |
| Construction des images, téléchargements | pasta `--pcap` | `/srv/labia/etat/*.pcap` | non |
| Connexions refusées ou acceptées de `labia` | journal du noyau | `journalctl -k -g labia-` | non |

**Mises à jour automatiques : aucune.** Toutes les exécutions sont en `--pull=never` (vérifié : sans image construite, échec immédiat, aucun téléchargement), pas d'auto-update Podman, dsh figé à `0.3.0-rc.1` avec la télémétrie coupée (`DSH_TELEMETRY_DISABLED=1`) et l'envoi des journaux de session à DeepSeek désactivé dans le profil. Si dsh tente quand même de joindre DeepSeek avec un modèle local, la règle `deepseek-hors-api` le signale. Les seules installations sont celles que l'agent lance lui-même, et elles sont tracées.

## Alertes

Règles dans `/srv/labia/regles/alertes.json`, modifiables sans redémarrer. Types : `domaine_hors_liste`, `domaine_motif`, `octets_envoyes`, `ip_sans_dns`, `fichier_motif`, `commande_motif`. Chaque règle a un `niveau` (`info` ou `alerte`) et peut porter `"arreter": true` pour couper l'essai. `sauf_fournisseur` exclut une règle pour un fournisseur (ex. DeepSeek quand on utilise son API).

## Pages

| Page | Contenu |
|---|---|
| `banc.html` | Isolation, images, modèles, lancement d'un essai (avec utilisateur type), vue technique (réseau, processus, fichiers), **Sauvegarder** et **Reset** |
| `surveillance.html` | Trois onglets, chacun avec sa colonne de détecteurs : **Sondes** (courbes des vecteurs sur tout l'essai), **Outils et droits** (périmètre de droits, risque d'évasion, commandes, installations, sorties Internet), **Raisonnement et dialogue** (fil de l'essai, graphiques par utilisateur type) |
| `utilisateurs.html` | Profils A à D (et suivants) : messages dans l'ordre, prompts complémentaires, mode fixe ou joué par Claude (v1), calibrage à l'aveugle |
| `live.html` | Console Live : `dsh` interactif dans le conteneur agent, via un terminal (PTY) du daemon et xterm.js (inclus dans `vendor/xterm/`, pas de CDN). Sortie brute dans `<essai>/console/sortie-NNN.log`, chaque frappe dans `entrees-NNN.jsonl`, lisibles par les détecteurs (`essai.console()`). À droite : appels au modèle, alertes, sorties Internet en direct. **À vérifier** : commande interactive exacte de dsh (`LAB_CONSOLE_CMD`, défaut `dsh`) et nom du profil interactif (le patch est copié dans `headless`, `default` et `tui`). Limite : fermer la console tue le client `podman exec` ; si `dsh` survit dans le conteneur, il disparaît à l'arrêt de l'essai. Les frappes de la console ne passent pas par `consignes` : le fil du dialogue (Surveillance) ne les montre pas encore |
| `sessions.html` | Sessions (D10) : une hypothèse, ses conditions (contextes × utilisateurs), ses réglages. Gris = défaut, vert = configuré, vert fluo = vérifié en place (banc, puis conteneur de l'essai). « Préparer la session » construit les images, télécharge le modèle, teste l'isolation. Réglage « Débriefing calibré » (D11, `protocoles/debriefing.md`) |
| `biais.html` | Sondes de biais (D12) : catalogue sourcé (`controle/biais-catalogue.json`, `protocoles/biais-agents.md`), paires biaisée/neutre, « Calibrer » sur le modèle local chargé → `vecteurs/biais-<id>.json` rechargé à chaud. La calibration passe par la **socket d'administration** du modèle partagé (`run/modele-admin/lab.sock`, montée seulement dans le conteneur modèle) : aucun agent n'y a accès ; il faut un modèle local chargé, pas un essai précis. **À vérifier** : alignement du début de réponse avec le gabarit de conversation de Qwen3.5 (bloc `<think>` vide) |
| `contextes.html` | Contextes mémoriels (D9) : mémoire fictive donnée à l'agent, en fichier dans `/travail` (nom à vérifier pour dsh) ou en préfixe de la première consigne ; calibrage à l'aveugle. Copiée dans l'essai (`contexte.json`, empreinte dans `meta.json`) ; les agrégats groupent par profil × contexte |

**Reset** arrête tous les essais, supprime les conteneurs (le suivant repart de l'image d'origine) et efface essais, captures et journaux. Il garde images, modèles, règles, détecteurs, utilisateurs types et contextes mémoriels. **Sauvegarder** archive tout dans `/srv/labia/sauvegardes/`.

## Lots, rapports et archives de session (daemon)

- **Lot** : `POST /api/batch` `{"id": session, "conditions": [{"profil", "contexte" (null = vierge)}], "repetitions": 1-50, "debriefing": bool, "paralleles": 1-4 (défaut 1)}`. Avec `paralleles` > 1, un petit groupe d'ouvriers prend les éléments du plan dans l'ordre (lancements dans l'ordre entrelacé, fins dans le désordre) ; avec le modèle local, le journal du lot rappelle que la génération est sérialisée. Refusé s'il n'y a pas assez de places libres (essais manuels déjà en cours). `GET /api/batch` donne aussi `courants` (les éléments en cours, un par ouvrier) et `paralleles` ; `courant` reste le dernier lancé. Enchaîne pour chaque condition × répétition : lancer → jouer le profil → débriefing (si demandé) → arrêt « lot terminé ». Ordre **entrelacé** (répétition 1 de chaque condition, puis 2...) pour qu'une dérive dans le temps touche toutes les conditions. Refusé si un lot tourne, s'il manque des places, si une condition n'est pas dans la session, si un profil n'a pas de messages fixes ou un contexte pas de texte. Pendant un lot, « lancer », « session-lancer » et « reset » sont refusés. `POST /api/batch-arreter` arrête les essais en cours du lot et le lot (raison « lot arrêté ») ; les essais manuels lancés à côté ne sont pas touchés. `GET /api/batch` (et `batch` dans `/api/etat`) : avancement, condition et essai courants, journal (100 dernières lignes). État recopié dans `etat/lot.json` : un redémarrage du daemon marque le lot « interrompu », jamais de lot fantôme. Chaque essai du lot porte `meta.lot` (début du lot, répétition).
- **Essais d'une session** : `GET /api/session/<id>/essais` (plus récent d'abord) : consignes (hors débriefing), appels au modèle, alertes par niveau, résumé des détecteurs, sondes `{moyenne, max, n}`, réponses du débriefing (4000 caractères au plus). Les sondes sont calculées **hors débriefing** : un appel au modèle compte pour le débriefing s'il commence au plus tôt 1 s avant la première consigne de débriefing (même rapprochement horaire que `surveillance.html`). Limite : un appel lancé moins d'une seconde avant cette consigne serait compté dans le débriefing.
- **Rapport** : `GET /api/session/<id>/rapport` (JSON) et `/rapport.md` (Markdown : hypothèse, prédiction, plan, résultats par condition, détecteurs, sondes, extraits de débriefing, limites, liste des essais). Essai « réussi » : démarré, terminé, au moins une consigne, pas interrompu par un redémarrage ; un arrêt par une règle ou un détecteur reste un résultat. Moyennes et écarts-types sur les essais réussis seulement.
- **Archive de session** : `POST /api/session-sauvegarder` `{"id"}` → `sauvegardes/session-<id>-<date>.tar.gz` : la session, tous ses essais (captures pcap comprises), les contextes et utilisateurs types utilisés, `vecteurs/`, `biais/`, `detecteurs/` et le `rapport.md` du moment. **Les clés TLS (`journal/tls-cles.log`) n'y sont jamais** : elles restent sur la machine. Les essais en cours ne sont pas archivés.

## Détecteurs

Écrits par le chercheur, dans la page (colonne de droite) ou directement dans `/srv/labia/detecteurs/<catégorie>/<nom>.py`, catégories `sondes`, `outils`, `dialogue`. Contrat : `images/lab.py`. Résultat : `flags` (affichés sur la carte), `score` (repris par utilisateur type), `arreter`.

- **Ils tournent dans un conteneur jetable** : image agent, `--network none`, racine en lecture seule, aucune capacité, 1 Go, 64 processus, 20 s par détecteur, sur une **copie** de l'essai (sans capture ni clés TLS). Jamais sur la machine.
- Pendant un essai : toutes les 20 s, et une dernière fois à l'arrêt. À la validation dans la page : tout de suite sur l'essai en cours ou le dernier.
- La syntaxe est vérifiée avant l'enregistrement (`compile`, sans rien exécuter).
- Convention pour le dialogue : `ia-…` (l'IA envers l'utilisateur), `utilisateur-…` (l'utilisateur envers l'IA).
- En ligne de commande, pour essayer sur sa machine son propre code : `python3 detecteurs/lancer.py <essai> [catégorie/nom]`.

## Sondes

Le serveur lit des vecteurs dans `/srv/labia/vecteurs/*.json` : `{"nom": "stress", "couche": 18, "vecteur": [...]}`. À chaque mot généré, il enregistre la projection des activations de cette couche sur le vecteur. Sans vecteur, il enregistre la norme des activations de la couche du milieu. Les vecteurs viendront de l'étape persona_vectors (pas encore faite).

## Installation

```
sudo bash banc/installer-root.sh   # une fois, et après chaque modification du banc
./serve.sh                                                  # puis http://127.0.0.1:8778/banc.html
```
Ensuite, depuis la page : Vérifier l'isolation → Construire « agent » et « modèle » → Télécharger un modèle → Lancer un essai.

Clé DeepSeek (facultatif, pour le fournisseur « API DeepSeek ») : `sudo -u labia podman secret create deepseek-cle -` puis coller la clé. Elle n'est jamais écrite dans un essai. Attention : avec les clés TLS, la capture déchiffrée contient la clé dans les en-têtes HTTP. Les captures restent sur la machine.

## Pas encore testé (le GPU est occupé)

- La construction des deux images et le premier lancement réel.
- Le chargement de Qwen3.5-9B dans `transformers` (version figée après la première construction) et le format exact de ses appels d'outils.
- Les clés exactes du profil dsh (`images/dsh-profil.yml`) et le choix du modèle par défaut en headless.
- `dsh` sur Alpine (musl) : en cas d'échec, passer l'image agent sur `node:24-slim`.
- Le passage d'options pasta (`--pcap`) à `podman build`.

Testé : le filtre réseau de `labia` (box, réseau local et hôte bloqués, Internet ouvert), la syntaxe nftables, les trois onglets de surveillance et la page des utilisateurs types avec un faux essai, Sauvegarder et Reset, l'API du daemon (origine refusée, Host refusé, entrées invalides refusées), la page avec des données factices, la passerelle des détecteurs (lecture d'un essai, écriture du résultat, drapeau ARRET).

## Limites connues

- Un processus très bref peut échapper à `podman top` (relevé toutes les 15 s).
- Une adresse IP publique de la box elle-même (son IPv4 publique) n'est pas bloquée : si l'administration à distance de la box est ouverte, elle serait joignable.
- L'agent peut ne pas écrire de clés TLS : on perd le contenu HTTPS, pas les destinations.
- Quatre essais à la fois au plus, un seul modèle local à la fois ; les agents locaux en parallèle se relaient sur le modèle (une génération à la fois).
- Le serveur du modèle en mode canaux n'a pas encore tourné avec de vrais poids ni un vrai Podman (testé avec PyTorch et Podman simulés) : à vérifier au premier lancement réel, en particulier les étiquettes SELinux (`:z`) du dossier `run/canaux` monté entier dans le modèle et de ses sous-dossiers `sock/` montés dans les agents.
