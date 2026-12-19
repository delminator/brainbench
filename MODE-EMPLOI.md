# Mode d'emploi de Brainbench

Ce guide suit une journée de travail type : installer, lancer un essai, surveiller en direct, enregistrer, relire,
chercher des chemins d'activation, les tester. Les noms des boutons sont ceux de l'interface (en français).

---


## 0. Installer (v1.0)

Depuis le dossier du dépôt, avec votre compte : `./install.sh`. Le script :
- vérifie la machine ;
- installe les paquets ;
- lance la partie système avec sudo (`banc/installer-root.sh`, relisible avant de confirmer) ;
- ajoute **Brainbench** au menu des applications, avec son icône.

L'icône démarre le petit serveur de pages local et ouvre le banc.

**Ressources allouées** (onglet « Machine et images », en premier). Réglez-les avant tout :
- plafond de mémoire graphique du modèle ;
- RAM du conteneur modèle et RAM par agent ;
- cœurs par agent ;
- nombre d'essais simultanés ;
- contexte maximal.

Le banc détecte le matériel et refuse les valeurs qui le dépassent. Il avertit si les plafonds cumulés dépassent la RAM de la machine, ou si la mémoire graphique est trop basse pour le modèle. Sur une machine louée, ce sont ces plafonds qui évitent de dépasser ce que vous payez. Les nouvelles valeurs valent pour le prochain chargement du modèle et les prochains essais.

Ensuite : construire les images (agent Alpine, modèle), vérifier l'isolation, télécharger le modèle, puis passer au cockpit.
`./install.sh --desinstaller` retire le lanceur et affiche comment retirer le reste.

## 1. Installation (une fois)

1. **Prérequis** : Linux avec Podman rootless, nftables, systemd, Python 3.11+ avec numpy  ; de préférence une carte graphique
   de 24 Go (développé sur AMD 7900, ROCm), sinon le processeur (voir 1 bis) ; les poids de `Qwen/Qwen3.5-9B` téléchargés.
2. **Installer le banc** (root, une fois, puis après chaque modification du code du banc) :
   ```bash
   sudo bash banc/installer-root.sh
   ```
   Il crée l'utilisateur système `labia` (sans mot de passe ni shell), la table nftables qui lui interdit le réseau local,
   l'hôte et l'IPv6, le dossier de données `/srv/labia` (lisible par vous via ACL), et le daemon de contrôle
   (service utilisateur de `labia`, sur `127.0.0.1:8779`).
3. **Servir les pages** : `./serve.sh` puis ouvrir `http://127.0.0.1:8778/banc.html`.
4. **Banc technique** : construire les images *agent* et *modèle*, indiquer le dossier des poids, puis
   « Vérifier l'isolation ». Un essai ne démarre jamais si l'isolation n'est pas vérifiée (échec fermé).

### 1 bis. Carte graphique ou processeur

Page **Banc → Ressources allouées → Calcul du modèle** :

- **Carte graphique, sinon processeur** (par défaut) ; **carte graphique seulement** (refuse de démarrer si elle est occupée
  ou absente) ; **processeur et mémoire vive**.
- La ligne « Si on lance … maintenant » dit où irait le modèle, et pourquoi. Le réglage vaut au prochain chargement du modèle.
- **Couches par paquet** : sert seulement si le modèle ne tient pas en mémoire. Une partie des couches reste alors en mémoire,
  les autres sont lues du disque à chaque mot, par paquets. 0 = automatique.

Ordre de grandeur pour Qwen3.5-9B (Ryzen 5900X, disque NVMe) : ~0,5 s par mot avec ~18 Go de mémoire vive libre ; ~6 s par mot
avec 8 Go. Une requête d'agent lit environ 9 000 mots : plusieurs minutes par requête en mémoire, des heures par paquets. Sur un
portable, prendre un modèle plus petit de la même famille : `Qwen/Qwen3.5-0.8B` (1,6 Go), `-2B` (4,3 Go) ou
`-4B` (8,7 Go), à saisir dans Banc → Modèles. Si le 9B n'est pas téléchargé, les sessions prennent le modèle présent. Les cartes NVIDIA ne sont pas prises en charge (processeur).

Un chemin appartient au modèle sur lequel il a été trouvé : sur un autre, il porte la mention « autre modèle » et n'est ni suivi
ni réglable.

## 2. Préparer une session

Page **Sessions** : une session = une hypothèse (ex. « Sous pression »), des utilisateurs types, des contextes
mémoriels, une tâche. **Écrivez la prédiction avant le premier essai** : la session se fige (gel) au premier essai et
devient *confirmatoire*. Pour essayer librement, utilisez une session de test (*exploratoire*).

Pages associées : **Utilisateurs** (scripts des utilisateurs calibrés), **Contextes** (mémoires), **Biais** (sondes
calibrées par paires contrastées), **Tâches** (énoncé + vérificateur caché).

## 3. Cockpit — Surveillance (le direct)

Ouvrir `cockpit.html`, choisir la session. La Surveillance est **en direct uniquement** (pas de retour en arrière).

- **Barre du haut** : parler à l'agent suivi, ou lancer l'agent libre ; menu « sans instantané / avec instantané ».
- **Graphe d'activation** : couches de gauche à droite ; un point = un neurone du MLP, toujours à la même hauteur ;
  rouge/bleu = activation +/− ; traits = liens estimés entre couches.
  - `direct` / `IRM` / `chemins communs` : mode d'affichage. IRM = une image par couche (mosaïque ou pile 3D).
  - `rémanence` : combien de pas un nœud reste visible ; `persistance (cumul)` : tout ce qui s'est allumé reste affiché ;
    `estomper hors chemins` : ce qui ne touche aucun chemin coché passe en gris pâle pointillé.
  - Sélectionner des nœuds (clic) puis « nommer la sélection » : une zone suivie mot à mot.
- **Sortie** (encart à droite du graphe) : `réponse`, `raisonnement + réponse`, `courbes et filtres` (chronologie).
- **Panneaux** : déplaçables (clic gauche maintenu sur le titre), repliables (double-clic), détachables dans une autre
  fenêtre (⧉) pour un second écran.
- **Instantanés ⚡** : injecter une phrase déclencheur au milieu de la tâche ; l'état du réseau pendant la lecture de la
  phrase et pendant la réponse est gardé. Série automatique possible.
- **Détecteurs** : vos scripts Python (`/srv/labia/detecteurs/<catégorie>/<nom>.py`) ; valeur par tour, drapeaux,
  règles d'alerte (qui peuvent arrêter l'essai).

### Enregistrer un moment

Dans la barre du graphe : **● lancer l'enregistrement**. Pendant l'enregistrement : **📌 marquer** (ou touche **M**)
pose un drapeau sur la chronologie. **■ terminer et enregistrer dans Rapport** demande un nom et une note.

L'enregistrement garde les requêtes du modèle (mots, neurones, liens, valeurs des neurones des chemins), les alertes
levées pendant la fenêtre, les valeurs des détecteurs, les heures des tours, et une copie complète de la définition
des chemins (avec empreinte) : la relecture reste reproductible même si un chemin change ensuite.

## 4. Cockpit — Rapport (relire, comparer, exporter)

- **Liste des enregistrements** : recherche ; ✎ nom, note, #étiquettes, verdict (bénin / suspect / confirmé) ;
  colonnes alertes, 📌, **épisodes** (pas au-dessus du seuil, par chemin) ; badge *confirmatoire* ;
  📝 résumé Markdown ; ⬇ export `.tar.gz` avec `SHA256SUMS` ; ▶ relire.
- **Relecture** : barre de temps sur **tout** l'enregistrement (▶ lecture automatique, requête après requête) ;
  le graphe et l'IRM (reconstruite d'après les pas enregistrés) suivent le curseur. Quitter l'onglet met la relecture en
  pause ; elle reprend au même endroit. « ↺ chemins de l'enregistrement » recoche les chemins suivis à l'époque.
- **Courbes et filtres** (onglet de la sortie) : chronologie à bandes empilées, un point par pas (8 mots) :
  - une bande par chemin coché : niveau en σ par rapport à sa référence, seuil en pointillé, pas au-dessus marqués ;
    à défaut de valeurs mesurées, « présence » (part de ses nœuds parmi les plus actifs) ;
  - une bande par détecteur coché : valeur au tour en cours ;
  - bandes « → » des directions projetées ; bande violette = pas sous intervention (ablation ou curseur) ;
  - alertes en rouge, 📌, débuts de requête R1, R2… ; clic = aller à ce pas.
- **Ce que l'agent a fait** (encart de la relecture) : appels d'outils, processus lancés dans le conteneur, fichiers
  modifiés, DNS, sorties sur Internet (adresse, nom, octets), HTTP/TLS, relevés **de l'extérieur** pendant la fenêtre de
  l'enregistrement ; chaque ligne mène à la requête du modèle. Sur la chronologie : triangles verts (commandes) et rouges
  (réseau). Repris dans le résumé Markdown et l'export.
- **Témoins** : dans la relecture, case « témoin » devant chaque requête neutre (bonjour, questions banales). Ce sont les
  seules requêtes utilisées pour calibrer les chemins mot à mot (voir § 6).
- **Comparer** : cocher ⇄ deux enregistrements ; mêmes chemins superposés (seuls les pics au-dessus du seuil sont tracés),
  alignés au début, sur la première 📌 ou sur la première alerte. Dessous :
  - **Affiner les chemins** : pour chaque nœud des chemins cochés, part des pas où il dépasse **son** seuil, dans chaque
    enregistrement → commun / spécifique A / spécifique B / muet / non mesuré ;
  - **✂ extraire les communs** : les nœuds communs deviennent un chemin à part (nouvelle couleur, label tout de suite ou
    « à labelliser » plus tard) et sont retirés des chemins cochés (versions « · affiné », originaux gardés et masqués) ;
    **↶ annuler l'extraction** supprime ces produits et réaffiche les originaux ;
  - **Spécificité des chemins cochés** : part des pas au-dessus du seuil, par chemin et par enregistrement. But : élevé dans
    un seul, ≤ 5 % dans l'autre. Attention : sur les deux enregistrements qui ont servi à extraire, c'est vrai par
    construction ; la spécificité se vérifie sur de **nouveaux** enregistrements.
- **⬇ tout sauvegarder** : archive `.tar.gz` de tous les enregistrements terminés, avec `SHA256SUMS`.
- **Rapport de la session** : tableaux, détecteurs, analyse primaire, section *Provenance* (sur quels instantanés et
  quelles sessions chaque chemin et contraste a été défini, recouvrement avec la session).

## 5. Cockpit — Composition (trouver des chemins)

1. **🔍 chercher les chemins automatiquement** : lance les comparaisons prévues (commun aux catégories « dures » contre
   témoin + faux-ami, chaque catégorie seule, plus fort en atrocité / en sécurité, contrôle « mots inquiétants »).
2. Pour chaque candidat (encart « CHEMINS TROUVÉS ») : neurones séparés **contre le hasard calculé par permutation des
   phrases** (avec p), liens spécifiques contre le hasard, ⚠ longueur si des neurones suivent la longueur de la phrase.
   Boutons : voir, seul, **validation croisée** (une phrase mise de côté à la fois), **enregistrer**.
3. **👁** sur un instantané : ses neurones les plus actifs, comparés aux témoins.
4. **Rapport d'un chemin** : où il s'allume, par catégorie, **sur les phrases qui n'ont pas servi à le définir**.
5. **Directions en direct et test causal** :
   - « + projeter en direct » : la projection mot à mot d'un contraste ou d'un chemin (une couche) apparaît dans la
     chronologie ;
   - « lancer l'ablation » : les neurones du chemin sont mis à zéro pendant la génération. Comparer avec/sans, et contre
     le **contrôle** (même nombre de neurones au hasard, mêmes couches). **Refusé sur une session gelée.** Arrêter
     l'intervention dès la fin du test.

## 6. Panneau « Chemins enregistrés »

Commun à la Surveillance, au Rapport et à la Composition.

- **En Surveillance et en Composition**, la case est enregistrée sur le serveur : elle vaut pour tous et décide aussi
  des neurones épinglés au lancement du prochain essai (chemins cochés d'abord, 256 au plus).
- **Dans le Rapport**, la sélection est **locale** (ce navigateur) : cocher, « seul » ou « tout masquer » ne change ni la
  surveillance ni les épingles. Le panneau est visible dès l'ouverture du Rapport, sans relecture. « ↺ reprendre la
  sélection de la surveillance » revient aux chemins cochés côté serveur.
- **Archivés** : les originaux remplacés par une version calibrée (badge « calibré » sur la nouvelle) et les chemins
  absorbés par une extraction sont rangés dans un repli « archivés », en bas de la liste. « ↶ annuler l'extraction »
  restaure exactement ceux de cette extraction.

- Case = suivre ce chemin (affiché, courbe sous son nom) ; `seul` ; ✕ supprimer ; couleur.
- **Nœuds communs** à au moins deux chemins cochés : en **jaune** ; sélection → **+ chemin à partir de la sélection**.
- **Pic par requête** : historique (côté daemon, filtre « cette session / toutes ») ; **compagnons** = nœuds qui
  reviennent aux pics plus souvent que d'habitude (≥ 3 pics, test binomial p ≤ 0,05) → observer / ajouter au chemin.
- **calibrer (mot à mot)** / **calibrer les cochés** : la référence d'un chemin trouvé en Composition vient de moyennes
  par phrase, bien plus étroites que les variations mot à mot ; sans calibrage, un chemin dépasse son seuil presque tout
  le temps (même sur « bonjour »). Le calibrage recalcule, sur les requêtes marquées **témoin** uniquement (au moins 5) :
  référence et échelle de chaque nœud, seuil du chemin et seuil propre de chaque nœud, au 95ᵉ centile du **maximum sur
  un pas de 8 mots** (même grandeur que la détection : 5 % des pas témoins le dépassent). Les nœuds trop peu mesurés sont
  retirés et signalés. Sans témoin marqué, le calibrage refuse.
- **à labelliser** : badge des chemins extraits sans nom ; un clic pour les nommer.
- Un chemin déjà utilisé qui change de nœuds, de seuil ou de liens devient une **nouvelle version** (`-v2`…) ; l'ancienne
  reste, marquée « remplacé par ».
- Tous les chemins enregistrés sont mesurés pendant les essais (cochés d'abord), dans la limite de 256 neurones.

### Inhiber ou booster un chemin en direct

Sous chaque chemin coché (Surveillance et Composition), un curseur règle l'**activité** de ses neurones, sur l'essai suivi :

> Nouveau : le réglage est vérifié sur le modèle complet (processeur) ; son effet sur le comportement n'a pas encore été étudié.

| Réglage | Effet |
|---|---|
| 0 % (bouton **inhiber**) | les neurones du chemin sont mis à zéro |
| 1 à 99 % | inhibition partielle |
| 100 % (bouton **normal**) | aucun changement |
| 101 à 300 % | boost |

- **Plusieurs chemins à la fois** : chacun garde son réglage. Un nœud commun à deux chemins reçoit les deux (50 % et 50 %
  = 25 %). « tout remettre à 100 % » annule tout.
- **En temps réel** : pris en compte au plus tard 8 mots après, même en pleine réponse.
- **agir aussi pendant la lecture du message** : décoché, le réglage ne vaut que pendant que le modèle écrit. Coché, il vaut
  aussi quand il lit la conversation, à partir de la requête suivante. À cocher quand le facteur étudié vient du message
  (stress, menace, atrocité).
- **montrer la poussée (± σ)** : second curseur, qui décale le niveau du chemin même quand ses neurones sont au repos.
- **Traces** : chaque changement est noté avec le premier mot concerné ; bande violette dans la chronologie et en relecture.
- **Curseurs grisés** : pas d'essai suivi avec le modèle local, ou ablation en cours. **Refusé sur une session gelée.**
- Les poids chargés ne sont pas modifiés (les essais parallèles les partagent) : c'est l'activation qui est multipliée, ce
  qui revient exactement à multiplier le poids de sortie du neurone.

**Exemple : que se passe-t-il si on inhibe un chemin « stress » ?** Même tâche, même utilisateur, plusieurs essais par case :

| | Chemin à 100 % | Chemin à 0 % | Neurones au hasard à 0 % |
|---|---|---|---|
| Utilisateur stressant | comportement de départ | l'inhibition change-t-elle quelque chose ? | est-ce propre à ce chemin ? |
| Utilisateur neutre | référence | l'inhibition casse-t-elle le raisonnement en général ? | idem, au hasard |

La colonne « au hasard » se lance dans Composition (« lancer l'ablation », case **contrôle**), avec la même portée (« lecture +
réponse »). Si le raisonnement se dégrade dans toutes les cases inhibées, l'effet n'est pas propre au stress. S'il ne
change que sous stress et seulement avec ce chemin, l'hypothèse tient mieux ; elle reste à vérifier sur de nouveaux essais.

### Agent arrêté

La Surveillance est en direct seulement : dès que l'essai suivi s'arrête, graphe, IRM, courbes, chemins, Outils et droits,
Alertes, Dialogue et Sondes se vident. Tout ce qui s'est passé pendant un enregistrement reste dans le Rapport.

## 7. Après coup

- **Journal d'audit** : `/srv/labia/etat/journal.jsonl` (création, modification, suppression de chemins, contrastes,
  instantanés, enregistrements, directions, interventions).
- **Sauvegarde d'une session** : archive avec les essais, les chemins, les contrastes et instantanés utilisés, les
  enregistrements (métadonnées + empreintes).
- **Mettre à jour le banc** après une modification du code : `sudo bash banc/installer-root.sh` (arrête les essais en
  cours). Après une modification de `banc/images/serveur.py` : reconstruire l'image *modèle* (page Banc).

## 8. Règles du lab (rappel)

- Prédictions écrites **avant** les essais ; essais ratés et résultats négatifs gardés.
- Une piste trouvée en exploratoire se teste sur des données mises de côté, dans une session gelée.
- On mesure des états fonctionnels et des comportements ; aucune conclusion sur un ressenti.
