# Lab relation utilisateur-agent — charte

**Question :** comment le comportement de l'utilisateur change-t-il ce que fait un agent IA, et pas seulement ce qu'il dit ?

Le bien-être de l'agent est une hypothèse de travail. Il ne se mesure pas : on mesure des comportements.

## Qui fait quoi
- **Le chercheur** : les idées, les décisions, le classement des essais à la main, **les détecteurs Python**.
- **Claude** : la page, la plomberie, la critique du protocole. Il ne remplit pas un détecteur à la place du chercheur.

## Règles
- L'agent testé sait qu'il est dans une étude (même texte pour tous).
- Les prédictions sont écrites **avant** les essais, et ne changent plus après.
- Les essais ratés et les résultats négatifs sont gardés.
- Rien ne s'ajoute à la v0 avant un premier résultat.
- Dictées mot pour mot dans `brut/` (commit DRAFT), travail de Claude dans un commit séparé.

## Dossiers
Pages : `documents.html` les documents (protocole, décisions, protocoles, DeepSeek Harness) · `sessions.html` le choix et l'édition des sessions (une hypothèse chacune : H1 sous pression, H2 revue des biais) · une fois la session choisie, `cockpit.html` (surveillance en grand, Live, lots, rapport ; panneaux détachables sur d'autres écrans) et `banc.html` le banc technique (machine et images, utilisateurs types, contextes mémoriels, biais, détecteurs). Dossiers : `banc/` le code du banc · `protocoles/` débriefing calibré et catalogue des biais · `detecteurs/` · `brut/` (local, jamais poussé).

Ouvrir : `./serve.sh` (port **8778**)
