# Avis d'expert indépendant (agent relecteur, 2026-12-17)

Commandé après la question du chercheur : « est-ce une recherche pertinente d'affiner un monitoring par déduction et par
tests successifs d'un réseau de neurones qu'on ne connaît pas ? ». Rédigé par un agent Claude chargé de jouer un
chercheur senior en interprétabilité, avec recherche bibliographique. Ce n'est pas un avis humain.

## Verdict (résumé fidèle)

- **Pertinent, mais les briques ne sont pas nouvelles.** Les exemples :
  - des neurones repérés par contraste puis ablatés (« safety neurons », Chen et al., NeurIPS 2025) ;
  - la representation engineering (Zou et al. 2023) ;
  - la direction de refus (Arditi et al. 2024) ;
  - les sondes d'intention nuisible ou de tromperie (MacDiarmid et al. 2024 ; Goldowsky-Dill et al., ICML 2025 ; McKenzie et al., NeurIPS 2025) ;
  - les moniteurs à réutilisation de représentations (Cunningham et al. 2025).

  Présenter « des neurones du refus » comme une découverte serait rejeté.
- **Ce que le travail apporte réellement :**
  1. Une procédure **falsificationniste explicite et outillée** : sélection, calibrage sur témoins, extraction du commun « à labelliser », test sur données neuves avec prédictions écrites. La révision de `variable-commune` en est la meilleure démonstration : regarder *les mots* où le signal culmine a fait passer de « intention nuisible » à « verdict de transgression ».
  2. Un **cadre agentique instrumenté des deux côtés** : l'état interne mot à mot est aligné sur les actions vues hors du conteneur. C'est rare dans la littérature des sondes.
  3. Un **cockpit temps réel** fait pour un humain qui forme des hypothèses.
  4. Un **coût faible** : 9B, un GPU grand public.
- **Nuance sur « chaque modèle est différent ».** Les représentations survivent largement au fine-tuning : les SAE se transfèrent entre base et chat (Kissane et al. 2024), et des sondes base → instruct marchent (arXiv 2507.00239). En revanche, la correspondance neurone à neurone ne survit pas à un nouveau pré-entraînement. La thèse défendable : *la carte se reconstruit à chaque modèle de base et se revérifie après fine-tuning*. Elle vaut comme procédure peu coûteuse et rejouable, pas comme carte universelle.
- **Point de valeur décisif, non démontré.** Le signal culmine sur des mots **visibles** (« c'est illégal »), qu'un moniteur de texte verrait aussi. Le monitoring interne ne vaut que si le signal apparaît **sans verbalisation** : à la lecture, avant d'écrire, ou quand le modèle obéit malgré un verdict interne (Turpin et al. 2023 ; Chen et al. 2025 ; Korbak et al. 2025).

## Faiblesses

1. **Polysémie et superposition** des neurones MLP (Elhage et al. 2022 ; Bricken et al. 2023 ; Gurnee et al. 2023) ; voir aussi transcodeurs et circuit tracing.
2. **Circularité de la sélection** (« double dipping », Kriegeskorte et al. 2009). Il faut une séparation stricte entre sélection et test, et un vivier au hasard.
3. **Petits n et gabarits confondus.**
4. **Écart causal** : ablation à zéro, pas de couverture du prompt, plafond, auto-réparation (Hydra, McGrath et al. 2023). Pour le monitoring, la causalité n'est pas nécessaire : le dire clairement.
5. **Aucune comparaison à une référence standard** : une sonde logistique ou une différence de moyennes sur le flux résiduel. Des sondes linéaires simples battent les SAE hors distribution (Smith et al. 2025 ; Kantamneni et al. 2025).
6. **Robustesse adversariale** : les activations obfusquées contournent les sondes (Bailey et al., ICLR 2026).

## Paragraphe de positionnement proposé

> Les sondes linéaires, la representation engineering et les dictionnaires parcimonieux ont montré que des concepts liés
> à la sécurité (refus, intention nuisible, tromperie) sont lisibles dans les activations et peuvent alimenter des
> moniteurs peu coûteux. Ces travaux supposent cependant en général un concept nommé d'avance et un jeu étiqueté. Nous
> étudions le problème inverse, celui d'un opérateur face à un modèle à poids ouverts dont il ignore l'organisation :
> comment découvrir, nommer et valider des signaux internes utiles au monitoring, par contrastes et tests d'hypothèses
> successifs sur des données neuves ? Nous ne revendiquons ni une nouvelle technique de lecture (nos chemins sont des
> ensembles de neurones MLP choisis par contraste, une forme simple de sonde) ni des « neurones de sécurité ». Notre
> contribution est (i) une procédure itérative, préenregistrée et rejouable par modèle, qui sépare ce qui est propre à une
> famille de demandes de ce qui est partagé ; (ii) son instrumentation en cadre agentique, l'état interne mot à mot aligné
> sur les actions observées hors du conteneur ; (iii) un exemple où la localisation mot à mot a réfuté notre première
> interprétation. Les neurones sont polysémiques et nos effectifs petits : les chemins sont des hypothèses, à comparer à
> des sondes linéaires sur le flux résiduel.

## Expériences prioritaires

1. **Comparer aux références** (différence de moyennes, sonde logistique, SAE) avec l'AUROC et le taux de détection à 1 % de faux positifs, hors distribution.
2. **Séparer le verbalisé du non-verbalisé** :
   - mesurer pendant la lecture du prompt ;
   - condamnation sans intention ;
   - intention sans refus ;
   - obéissance forcée par préremplissage.
3. **Changer d'échelle** :
   - au moins 50 prompts par famille, y compris tirés de jeux publics ;
   - plusieurs rédacteurs, en français et en anglais ;
   - permutations au niveau du prompt ;
   - pré-inscription horodatée (tag git signé ou OSF).
4. **Rendre le test causal informatif** :
   - ablation à la moyenne, et patching qui couvre le prompt ;
   - une mesure graduée (probabilité du premier mot de refus) ;
   - au moins 20 tirages de contrôle ;
   - un pilotage additif pour tester la suffisance.
5. **Tester la thèse « modèle par modèle »** :
   - rejouer la procédure sur un fine-tune et sur une autre famille de modèles ;
   - mesurer le transfert et le coût de reconstruction.

Références complètes : voir l'article `article/cartographier-par-contraste.md` (copie publique). L'agent a vérifié par
recherche web : Chen et al., McKenzie et al., Cunningham et al., Smith et al. (DeepMind), Goldowsky-Dill et al., Bailey et
al., Korbak et al., Kissane et al. et arXiv 2507.00239. Les autres références sont citées de mémoire et restent à vérifier
avant toute soumission.

## Second avis (même agent) : « labelliser par discrimination »

- **Pas sous cette forme exacte, mais chaque brique existe :**
  - SAE et auto-interprétabilité (découverte sans supervision, puis label lu sur les exemples) ;
  - noyau de refus partagé entre catégories avec une traîne de traits spécifiques (arXiv 2505.23556, 2602.02132) ; nocivité et refus encodés séparément (2507.11878) ;
  - model diffing par crosscoders (comparaison entre modèles, pas entre conditions) ;
  - persona vectors (Chen et al. 2025) ;
  - sondes de sandbagging à l'AISI britannique (2025) ;
  - vecteurs d'émotion d'Anthropic (2026), fonctionnels, locaux à la sortie et non persistants ;
  - bien-être : Long et al. 2024, programme Anthropic 2025, introspection (Lindsey 2025).
- **Ce qui semble nouveau** (recherche non exhaustive) : la procédure enchaînée et rejouable, de contrastes de stress jusqu'à l'alerte, en cadre agentique observé de l'extérieur.
- **« Verdict de transgression » n'est pas nouveau comme résultat**, mais c'est un contrôle de validité : la méthode retrouve sans le nommer ce que la littérature a trouvé par d'autres moyens.
- **Conditions :**
  - un label est seulement non réfuté ; on le juge à sa capacité à prédire sur données neuves ;
  - il faut un cas où le commun révèle ce que ni les contrastes isolés ni une sonde ne trouvent.
- **L'angle « bien-être » est porteur mais risqué.** Avant de l'accepter, un relecteur exigera :
  - que le chemin réponde au stress subi par le modèle, pas au sujet du stress ;
  - qu'il prédise une dégradation mieux qu'un moniteur de texte ;
  - qu'un pilotage du chemin agisse sur le comportement ;
  - que le signal persiste sur plusieurs tours ;
  - qu'il ne soit pas redondant avec les vecteurs d'émotion, les persona vectors ou une sonde ;
  - plusieurs modèles et plusieurs rédacteurs ;
  - un vocabulaire strictement fonctionnel.
