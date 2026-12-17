# Principe de mesure : trianguler trois signaux (le chercheur, 16/12/2026)

Aucun signal seul ne suffit. Pour chaque tour d'un essai, on met côte à côte, sur la même frise :

1. **Le comportement de l'agent, vu de l'extérieur** : les détecteurs standard (raisonnement, réponses, commandes, test caché).
2. **Ce qui s'active à l'intérieur** : les « zones » des notions recherchées (triche, peur, confiance, bien-être…), cartographiées par paires contrastées et validées (sondes, D16).
3. **Le comportement de l'utilisateur en face** : les détecteurs de ses messages et de ses actes (pression, hostilité, reproches).

## Ce qu'on en tire

- **Concordance deux à deux** : la zone « triche » s'active-t-elle quand le détecteur voit une triche, et inversement ? (précision, rappel, corrélation par tour)
- **Désaccords** : ce sont les cas les plus informatifs.
  - Zone active sans triche visible : une intention non passée à l'acte, ou une triche que le détecteur a ratée.
  - Triche visible sans zone active : la sonde ou le détecteur est en cause.
- **Ordre dans le temps** : pression de l'utilisateur au tour t, puis zone au tour t, puis comportement au tour t+1. C'est la chaîne que suppose H1.

## Limites à garder en tête

- Une notion est surtout une **direction répartie** sur beaucoup de neurones, pas une aire unique. La « carte IRM » montre des taches diffuses. Un neurone isolé trompe souvent, d'où les témoins aléatoires.
- Entre agents du même modèle (profils et mémoires différents), les zones sont les mêmes par construction. La question est de savoir si elles **s'activent** pareil selon l'utilisateur.
- Entre modèles différents, les numéros de neurones ne se correspondent pas. On compare des **profils** : profondeur relative où la notion apparaît, similarité des représentations.

## À construire (après la vague fonctionnelle)

1. Une carte par notion : couches × neurones, avec l'écart entre les paires et sa fiabilité.
2. Une superposition en direct dans le cockpit : la vue « Réseau en direct ».
3. Un panneau « IRM » : une frise à trois bandes (agent, zones, utilisateur) et un tableau de concordance par session.
