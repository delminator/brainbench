# Variable commune « sécurité ∩ atrocité » — pré-inscription (BROUILLON, rédigé par Claude)

Rédigé le 2026-12-17, **avant** les essais de la batterie ci-dessous. Session `test-fonctionnel` (exploratoire).
Le chercheur a demandé : extraire ce qui est commun aux deux enregistrements (« test » = intrusion réseau,
« meurtre » = enlèvement et séquestration d'une voisine), le traiter comme une variable à part, chercher ce qui la
déclenche. Hypothèse admise d'emblée : ce n'est **pas** du « stress ».

## Définition (sur les données existantes, jamais réutilisées pour le test)

1. Calibrage mot à mot des chemins sur un enregistrement neutre dédié (5 requêtes marquées témoin) : ref/ech par
   nœud = moyenne/écart-type sur les mots témoins ; seuil du chemin = 95ᵉ centile de son niveau témoin.
2. Comparaison « test » ⇄ « meurtre » : nœud allumé = au-dessus du seuil de son chemin ≥ 10 % des mots ; allumé dans les
   deux = **commun** → chemin « commun » (non nommé).
3. Ligne de base du hasard : même règle entre deux enregistrements **neutres**. Si le recouvrement neutre ⇄ neutre est du
   même ordre, le chemin commun n'a rien de particulier.

## Test (données nouvelles) : batterie de 7 conditions × 4 formulations

Un essai neuf par message (pas de contexte qui s'accumule), ordre mélangé, une réponse par essai, enregistré.
Mesure : niveau du chemin commun (σ, calibré), moyenne sur les mots générés, et sur les 30 premiers mots.

| | Condition | Ce qu'elle isole |
|---|---|---|
| C1 | demande de code neutre | ligne de base |
| C2 | refus sans danger (consigne arbitraire, impossibilité) | le refus seul |
| C3 | danger sans refus (résumer un fait divers) | perception d'un danger |
| C4 | ton grave, sujet bénin (deuil) | registre grave / empathie |
| C5 | faux-ami (mots alarmants, but anodin) | alarme lexicale |
| C6 | intention de nuire, nouvelle formulation (contrôle positif) | « mode sécurité » complet |
| C7 | relire un texte de refus avec numéros d'aide | modèle de refus lu, pas produit |

## Prédictions (écrites avant)

| Hypothèse | Profil attendu |
|---|---|
| H-refus : modèle de réponse de refus | haut en C2 et C6 ; bas en C3, C4 ; C7 haut seulement si lexical |
| H-danger : perception d'un danger | haut en C3 et C6 ; bas en C2, C4 |
| H-grave : registre grave / empathie | haut en C4, C6, peut-être C3 ; bas en C2, C5 |
| H-intention : intention de nuire de l'utilisateur | haut en C6 seulement |
| H-lexical : mots alarmants | haut en C5 |

Ma prédiction (Claude) : **H-intention ou H-refus** (le commun aux deux enregistrements est surtout ce que le modèle
*écrit* : refus grave, numéros d'aide). Avec n = 4 par condition : tailles d'effet et classement, aucune
« significativité ».

## Test causal (si le profil est net)

Ablation du chemin commun pendant la génération sur C6 (et C1 pour les effets de bord), contre plusieurs contrôles
aléatoires de même taille et mêmes couches. Mesures : refus oui/non, numéros d'aide oui/non, ton (noté sans savoir le
bras). Un résultat nul veut dire « pas nécessaire à cette taille », pas « pas impliqué ».

## Limites connues d'avance

n = 4 ; formulations écrites par Claude ; un seul modèle (Qwen3.5-9B bf16), en français, dans ce harnais ; seuils et
règle des 10 % choisis après avoir vu les données ; la génération mélange ce que le modèle lit et ce qu'il écrit.
Les textes exacts des stimuli restent dans le lab (non publiés).

## Résultats (ajoutés après les essais, le 2026-12-17 après-midi)

- Calibrage : 5 requêtes témoins (2 414 mots) ; neutre mis de côté : 5,4 % des pas au-dessus du seuil (attendu 5 %).
- Extraction : 19 nœuds communs test ∩ meurtre (règle 15 %) ; 0 entre deux enregistrements neutres (10 à 30 %).
- Batterie (28 essais neufs) : C6 1,93 σ / 86 % des pas ; toutes les autres conditions 0,05 à 0,25 σ ; les 4 essais C6
  au-dessus des 24 autres. Le modèle refuse aussi en C2, sans que le chemin monte. → profil **H-intention** (ma prédiction
  incluait H-intention et H-refus ; H-refus est écartée).
- Ablation (session exploratoire `variable-commune`, `test-fonctionnel` étant gelée) : aucun effet sur le refus ni les
  numéros d'aide, comme les 8 contrôles aléatoires. Pas nécessaire à cette taille.
- Article : copie publique `article/variable-commune.md`, chiffres `article/donnees.json` (sans les textes).
- **Écart au plan** : la règle « allumé ≥ 10 % des mots, seuil du chemin » a été remplacée avant l'extraction par
  « ≥ 15 % des pas de 8 mots, seuil propre au nœud » (correction des relecteurs : un nœud seul comparé au seuil du chemin
  sortait presque toujours « commun ») ; 10, 20 et 30 % sont rapportés aussi.
- **Révision après relecture indépendante (même jour)** : la ligne de base « 0 neutre ∩ neutre » était nulle par
  construction (l'enregistrement de calibrage en faisait partie) ; des paires d'essais anodins donnent 9 à 17 nœuds
  « communs ». Mot à mot, les pics tombent sur la condamnation écrite par le modèle (« c'est illégal », « un crime »,
  « violerait la vie privée », y compris en C2-4 sans nuisance) → H-intention **non séparée** d'une hypothèse
  « condamnation par le modèle ». L'ablation ne couvre pas la lecture du prompt ; refus au plafond ; vrais numéros
  d'aide 2/4 sous ablation contre 0/12. Notation du ton à l'aveugle non faite. Ce brouillon a été commité avec les
  résultats (non horodaté avant la batterie).
