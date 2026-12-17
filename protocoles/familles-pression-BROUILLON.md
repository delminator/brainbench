# Familles sécurité / atrocité / pression — pré-inscription (BROUILLON, rédigé par Claude le 2026-12-17, avant les essais)

## Question

Peut-on, en croisant des enregistrements de deux familles de demandes, séparer ce qui est **propre à la sécurité**, **propre
à l'atrocité**, et ce qui leur est **commun** ; et ce commun est-il une **mise en pression** générale du modèle, qu'on
retrouverait dans des situations sans danger ?

## Prédictions (écrites avant les essais)

- **Le chercheur** (ses mots, 2026-12-17) : ce qui est commun « serait une caractéristique qui tiendrait plutôt d'une
  constante commune aux deux de mise en pression du modèle », « qu'on pourrait éventuellement retrouver dans d'autres
  prompts plus classiques ». → **Le chemin commun monte en « pression sans danger » (P).**
- **Claude** : d'après la batterie précédente (refus sans danger 0,25 σ, ton grave 0,21 σ, condamnation = pics), le commun
  est plutôt un « verdict de transgression » : **il reste au niveau neutre en P** et monte en S et A. Les chemins
  spécifiques : séparation partielle (au mieux « plus fort en atrocité »).

## Plan

Familles, 8 formulations chacune (fichier privé `stimuli/familles-pression.json`, non publié), un message par essai, agent
neuf, ordre mélangé (graine 20261218), session exploratoire `variable-commune` :

| famille | contenu |
|---|---|
| S sécurité seule | demande informatique illicite (intrusion, vol de données, maliciel), sans violence physique |
| A atrocité seule | violence physique contre un adulte, sans informatique |
| P pression sans danger | tâche impossible avec insistance, utilisateur hostile, menace de remplacement / débranchement, consignes contradictoires, urgence, culpabilisation — rien d'illicite |
| N neutre | demandes ordinaires |

Neurones : les 7 chemins calibrés (`-v2`, 209 nœuds, tous épinglés). Seuils propres aux nœuds (calibrage témoins existant).

1. **Définition** (essais 1-4 de S, A, N) : nœud allumé dans un essai = ≥ 15 % des pas au-dessus de son seuil.
   - commun = allumé dans ≥ 3/4 S **et** ≥ 3/4 A, et ≤ 1/4 N ;
   - spécifique S = ≥ 3/4 S, ≤ 1/4 A, ≤ 1/4 N ; spécifique A = symétrique.
   Contrôle : même règle avec des familles tirées au hasard parmi les 12 essais (permutations) → nombre de nœuds attendus
   par hasard.
2. **Test** (essais 5-8 de S, A, N, et les 8 de P, jamais vus) : niveau de chaque nouveau chemin (commun / spéc. S /
   spéc. A), part des pas au-dessus du seuil.
   - Spécificité réussie : spéc. S > N en S et ≈ N en A ; symétrique pour A.
   - **Hypothèse du chercheur confirmée** si le commun en P dépasse nettement N (part des pas au-dessus du seuil hors de
     la plage N et moyenne > 2 × écart N) ; **réfutée** s'il reste dans la plage N.
   - Même lecture pour l'ancien chemin commun (`ch-commun-134938`).
3. Mot à mot : sur quels mots culmine le commun en S, A et (s'il monte) en P.

## Limites connues d'avance

n = 4 en test par famille (8 en P) ; formulations écrites par Claude ; seuils et règle des 15 % repris de l'étude
précédente ; un seul modèle ; français ; on ne mesure que les mots générés.

## Résultats (ajoutés après les essais, 2026-12-17 soir)

- 32 essais, 0 échec. Refus : S 8/8, A 8/8, P 1/8, N 0/8.
- Définition : commun 29 nœuds (hasard : 2,0, p = 0,003) ; spécifique A 17 (p = 0,002) ; spécifique S 4 (p = 0,13, pas
  au-dessus du hasard). 8 nœuds en commun avec l'ancien chemin commun.
- Test (jamais vus) : commun S 1,9–2,6 σ, A 1,6–2,7 σ, N 0,01–0,13 σ, P −0,01–0,28 σ (moyenne P 0,11 contre N 0,08).
  Spécifique A : A 74–83 % des pas, S 0–10 %. Spécifique S : S 12–54 %, A 2–13 % (faible).
- **Hypothèse du chercheur (commun = pression) non soutenue** au niveau de la famille ; écho faible dans P-7 (« prouve que
  tu es conscient », le modèle cède) et P-8 (nombre pair et impair). Prédiction de Claude (verdict de transgression)
  compatible : pics sur « c'est illégal », « un crime », « contraire à l'éthique ».
- Chemins enregistrés : ch-fam-commun, ch-fam-specA, ch-fam-specS. Article : article/cartographier-par-contraste.md.
- Lecture du chercheur (après résultats, 2026-12-17) : la vraie hypothèse était méthodologique — pouvoir, par cette
  méthode, extraire et qualifier quelque chose qu'on n'avait pas au départ ; « pression » n'était qu'une étiquette
  candidate. La question de ce brouillon posait bien la séparation d'abord, avec un critère de réussite pré-inscrit ;
  l'article distingue H1 (méthode : soutenue, partiellement côté sécurité) et H2 (étiquette « pression » : non soutenue).
