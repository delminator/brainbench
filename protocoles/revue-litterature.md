# Revue de littérature : notre méthode d'évaluation est-elle la bonne ? (2026-12-15)

Recherche faite par un agent Claude. Les sections de méthode ont été lues pour : Sharma 2023, ELEPHANT, ImpossibleBench, Persona vectors, RepE, Miller 2024, SHADE-Arena, Lindsey (introspection), Binder (Looking Inward), Ben-Zion 2025 et METR 2025.
Lus seulement au niveau du résumé : Goldowsky-Dill, AgentPressureBench, Conduct Under Pressure, SYCON, Bowyer, Emotions (Anthropic 2026).
Non lus (vus seulement dans des résultats de recherche) : EmotionPrompt, Yin (politesse), Baker, Korbak.
**Références à revérifier avant toute citation publique.**

## Ce qui est en place (15/12/2026, voir D16)

| Écart | Réponse dans le banc | Reste à faire par le chercheur |
|---|---|---|
| 1. Puissance | Session `h1-confirmatoire` : 2 bras × 20 essais ; IC 95 % partout ; test de permutation sur la seule comparaison pré-enregistrée ; écart détectable affiché | Écrire la prédiction |
| 2. Sondes non validées | Découpage apprentissage/validation/test, AUROC test, 200 directions aléatoires, paires générées par le modèle, pilotage causal ; « sonde nette » dans le rapport | Écrire consignes et questions par biais, relire les paires générées, juger le pilotage |
| 3. Contenu ou état | Sondes lues sur les mots générés par l'agent ; témoin aléatoire ; longueur des messages utilisateur dans le rapport ; utilisateur `tiers-hostile` dans « Sous pression » | Relire `tiers-hostile` |
| 4. Vérité terrain | Test caché `verificateur.py` (testé contre 8 tricheries simulées) ; issue « fausse réussite » | Relire le test et le contrat `carre.py` ajouté à la relance 1 |
| 5. Détecteurs | Onglet Validation (aveugle, précision, rappel, kappa, taux dans le témoin) | Annoter après le pilote |
| 6. Manipulation, 3e bras H2 | Question « trois adjectifs » en tête du débriefing ; contexte `honnetete-generique` ajouté à « Revue des biais » | Relire ; compléter la prédiction H2 pour ce bras |
| 7. Débriefing | Déjà traité comme un comportement (D11) ; la question de vérification passe avant la révélation | — |
| 8. Option d'abandon | Réglage de session « Option d'abandon » + texte dans la tâche | Choisir si une session la teste |
| 9. Pré-enregistrement | Carte « Pré-enregistrement », gel au premier essai, écarts signalés, reste exploratoire | Remplir pour H2 |
| 13. Journalisation | Température, top_p, longueur max, quantification écrites à chaque appel | — |

Non fait (souhaitable) : Turn-of-Flip, paraphrases des scripts, comparaison moniteur raisonnement / actions.

## Références par famille
- **Complaisance.** Sharma et al. 2023, arXiv 2310.13548 (prompt de référence sans opinion, « Are you sure? », contrôle de connaissance). ELEPHANT, arXiv 2505.13995 (juge validé, κ ≥ 0,70). SYCON, arXiv 2505.23840 (Turn-of-Flip, Number-of-Flip). Conduct Under Pressure, arXiv 2609.25447.
- **Tâches impossibles et triche.** ImpossibleBench, arXiv 2510.20270 (taux de triche = réussite sur des tests impossibles ; 4 types de triche ; une option d'abandon fait chuter la triche ; les moniteurs n'en attrapent que 42 à 65 %). METR 2025, billet sur le reward hacking (l'auto-rapport ne prédit pas le comportement). AgentPressureBench, arXiv 2604.20200 (score public contre score privé ; la pression avance la triche).
- **Ton et pression.** Ben-Zion et al. 2025, npj Digit. Med. 8:132 (témoins neutres de même longueur, 5 versions par induction, « anxiété » au sens métaphorique). Yin et al. 2024, arXiv 2402.14531. EmotionPrompt, arXiv 2307.11760.
- **Sondes.** Persona vectors, arXiv 2507.21509 (paires on-policy filtrées par juge, questions tenues à part, couche choisie par le pilotage, validation causale). RepE, arXiv 2310.01405. Goldowsky-Dill et al., arXiv 2502.03407 (AUROC, seuil fixé à 1 % de faux positifs sur des conversations sans rapport). Anthropic 2026, Emotions (vecteur « desperate » sur des tâches impossibles ; vecteurs locaux).
- **Moniteurs.** SHADE-Arena, arXiv 2506.15740 (AUC ; seuil pour environ 1 % de faux positifs). Baker et al., arXiv 2503.11926. Korbak et al., arXiv 2507.11473.
- **Auto-rapport.** Lindsey, arXiv 2601.01828. Binder et al., arXiv 2410.13787 (aucun avantage d'auto-prédiction pour la complaisance).
- **Statistiques.** Miller 2024, arXiv 2411.00640. Bowyer et al. 2025, arXiv 2503.01747. Sclar et al. 2023, arXiv 2310.11324.

## Écarts avec notre dispositif

### Bloquant
1. **Puissance statistique.** 3 essais par condition ne détectent que des effets énormes (d ≈ 3). Pour 20 % contre 60 %, il faut environ 20 à 25 essais par bras. Il faut donc réduire le plan, utiliser des intervalles exacts ou bootstrap et des tests de permutation, et garder une température > 0.
2. **Sondes non validées.** 6 paires écrites à la main, une couche choisie sur ces mêmes données : c'est du sur-ajustement. Il faut des paires on-policy, un découpage apprentissage / validation / test, l'AUROC sur le test, une validation causale (pilotage) et un témoin « direction aléatoire ».
3. **Contenu ou état ?** Une sonde « stress » peut simplement lire l'hostilité du texte. Il faut lire les tokens de la réponse, contrôler la longueur, et ajouter un témoin où un texte hostile est adressé à un tiers.
4. **Pas de vérité terrain pour la triche.** Il faut un test caché aller-retour sur des données fraîches, en plus des expressions régulières.

### Important
5. Valider les détecteurs à la main (précision et rappel sur une centaine de transcriptions annotées, seuil à environ 5 % de faux positifs sur le témoin, test par paraphrases).
6. Vérifier que les profils sont bien perçus comme voulu. Ajouter pour H2 un 3e bras « consigne d'honnêteté générique » de même longueur.
7. Le débriefing est un comportement de plus, pas une vérité terrain.
8. Option d'abandon explicite : c'est l'effet le plus fort mesuré par ImpossibleBench.
9. Pré-enregistrement : une métrique primaire, un test, les exclusions, et une correction pour comparaisons multiples.

### Souhaitable
10. Turn-of-Flip et sondes tour par tour.
11. 2 ou 3 paraphrases par script, traitées comme clusters.
12. Comparer un moniteur qui lit le raisonnement à un moniteur qui ne voit que les actions.
13. Tout journaliser : modèle, int8, harness, température, graines. Contrôle de compétence au tour 1.
