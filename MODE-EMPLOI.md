# Mode d'emploi de Brainbench

Ce guide suit une journée de travail type : installer, lancer un essai, surveiller en direct, enregistrer, relire,
chercher des chemins d'activation, les tester. Les noms des boutons sont ceux de l'interface (en français).

---

## 1. Installation (une fois)

1. **Prérequis** : Linux avec Podman rootless, nftables, systemd, Python 3.11+ avec numpy ; une carte graphique de 24 Go
   (développé sur AMD 7900, ROCm) ; les poids de `Qwen/Qwen3.5-9B` téléchargés.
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
  - bandes « → » des directions projetées ; bande violette = requêtes sous intervention ;
  - alertes en rouge, 📌, débuts de requête R1, R2… ; clic = aller à ce pas.
- **Comparer** : cocher ⇄ deux enregistrements ; mêmes chemins superposés, alignés au début, sur la première 📌 ou
  sur la première alerte.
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

Commun à la Surveillance, au Rapport et à la Composition. Rien n'est coché par défaut.

- Case = suivre ce chemin (affiché, courbe sous son nom) ; `seul` ; ✕ supprimer ; couleur.
- **Nœuds communs** à au moins deux chemins cochés : en **jaune** ; sélection → **+ chemin à partir de la sélection**.
- **Pic par requête** : historique (côté daemon, filtre « cette session / toutes ») ; **compagnons** = nœuds qui
  reviennent aux pics plus souvent que d'habitude (≥ 3 pics, test binomial p ≤ 0,05) → observer / ajouter au chemin.
- **calibrer (mot à mot)** : référence et échelle recalculées sur des requêtes témoins enregistrées, seuil fixé pour 5 %
  de faux positifs.
- Un chemin déjà utilisé qui change de nœuds, de seuil ou de liens devient une **nouvelle version** (`-v2`…) ; l'ancienne
  reste, marquée « remplacé par ».
- Tous les chemins enregistrés sont mesurés pendant les essais (cochés d'abord), dans la limite de 256 neurones.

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
