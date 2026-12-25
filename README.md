# playlist-course-web

Web app installable (PWA) qui porte le programme `playlist-course` : une course, une playlist Spotify dont **la durée se choisit de 20 min à 2 h** (pas de 5 min, 60 min par défaut), construite sur une **rubrique** problématisée (échauffement, actualité de moins de 30 jours avec repli à 90, idées, culture, intermèdes, retour au calme), en rotation espacée (4, 8, 16), écho musical, question de liaison, rappels n−1/n−3/n−7, aucun épisode rediffusé, marché FR, relecture de la playlist après création, fiche imprimable A4.

## Version 1.3 : émissions plus variées et mieux ciblées, choix par grande rubrique

- **Choix par grande rubrique** : l'écran « Nouvelle course » propose une liste déroulante des familles (Stratégie et défense, Puissance aérospatiale, Technologies, etc.), plus « Toutes les grandes rubriques ». Une famille choisie donne une de ses sous-rubriques, tirée selon la répétition espacée et l'historique. L'option « Thème aléatoire » reste, limitée à la famille choisie. Un ancien réglage dont les rubriques cochées appartenaient toutes à une même famille devient cette famille. L'historique et la migration ne changent pas.
- **Recherche d'émissions** : requêtes plus précises (expressions exactes et paires de mots-clés), recherche d'émissions spécialistes du thème en plus des épisodes, relecture de l'épisode pour connaître son émission et son éditeur.
- **Score** : pertinence (mots-clés de la rubrique dans le titre, la description et le nom de l'émission, plus les mots du titre et de la problématique), bonus pour une source de confiance publique (bonus, jamais filtre), fraîcheur pour l'actualité, pénalité si l'émission a été entendue dans les 8 dernières courses. Les épisodes sous le seuil de pertinence passent en fin de liste.
- **Diversité** : au plus un épisode d'une même émission et d'un même éditeur par playlist (donc un seul de The Economist), sauf si aucun autre épisode pertinent ne convient à la durée.
- Mesure avant/après sur un faux Spotify réaliste (données simulées) : voir les tests `tests/unit/selection.test.ts`.

## Version 1.2 : famille « Puissance aérospatiale »

- **49 rubriques en 10 familles** : une nouvelle famille, « Puissance aérospatiale », regroupe 7 rubriques sur l'emploi opérationnel de la puissance aérienne et spatiale : doctrine d'emploi air-espace (France et OTAN) ; entrée en premier, SEAD/DEAD et espace aérien contesté ; défense aérienne et antimissile intégrée (IAMD) ; commandement et opérations multi-milieux multi-champs ; espace militaire et opérations spatiales ; drones, masse et attrition dans le combat aérien ; activité, préparation opérationnelle, MCO et ressources humaines. Chacune pose une question, avec 6 mots-clés FR/EN pour la recherche d'émissions.
- **Aucun identifiant existant n'est modifié** (historique et réglages conservés tels quels) ; quelques renvois réciproques (« échos ») relient les rubriques voisines à la nouvelle famille.
- Famille, titres et problématiques viennent de `public/rubriques.json` : le code n'a pas changé.

## Version 1.1 : durée et rubriques au choix

- **Durée** : curseur, boutons − / + et durées usuelles (20 min, 30 min, 45 min, 1 h, 1 h 30, 2 h). Le canevas de référence (60 min) est mis à l'échelle : échauffement, parole maximale, durée des blocs et retour au calme proportionnels ; tolérance de ± 5 % (au moins 1 min : 60 min = ± 3 min, 20 min = ± 1 min, 120 min = ± 6 min). En dessous de 30 min, le bloc « culture » est omis (deux blocs parlés). Fraîcheur des actualités (30 jours, repli 90) et limite de 9 min par morceau inchangées.
- **Rubriques à chaque course** : l'écran « Nouvelle course » propose 42 rubriques en 9 familles (stratégie et défense, technologies, sciences et cognition, géopolitique, philosophie, littérature, économie, société et droit, musique). Chacune porte une problématique sous forme de question. Sélection multiple : la rotation espacée choisit la prochaine parmi les rubriques cochées (toutes si aucune). Le réglage est conservé d'un lancement à l'autre.
- **Thème aléatoire** : tirage pondéré parmi les rubriques cochées (ou toutes). Un rappel dû (retour à 4, 8 puis 16 courses) pèse plus qu'une rubrique neuve ; une rubrique pas encore due n'est tirée que si rien d'autre n'est éligible ; jamais deux fois de suite la même (sauf si c'est la seule cochée).
- **Migration** : à la première ouverture en 1.1, l'historique existant est sauvegardé (`pc.historique.v1` dans le stockage local), puis complété (durée choisie = 60 min, mode = auto). Les identifiants de thèmes de la 1.0 sont ceux des rubriques correspondantes ; un identifiant sans rubrique (historique importé d'ailleurs) est gardé tel quel. Rien n'est perdu : concepts, définitions, éléments, écho musical, titres d'origine.

## Fichiers de données

- `public/rubriques.json` : rubriques **génériques et publiques** (titre, famille, problématique, 3 à 6 mots-clés FR/EN, quelques notions de manuel). Aucun contenu de note personnelle, aucun titre de note, rien d'interne à une organisation. Une rubrique dont l'identifiant figure aussi dans `interets.json` reprend les concepts, questions et morceaux de cette fiche.
- `public/interets.json` : fiches de concepts et musique des fiches Mélomane, émissions de confiance, canevas de référence (60 min), modifiable sans reconstruire.
- Correspondance rubrique ↔ second cerveau : fichier **privé**, jamais dans ce dépôt.

## Technique

- Connexion Spotify par PKCE, sans secret ; jeton, historique, réglages et cache restent dans le navigateur (localStorage). La politique de sécurité (CSP) n'autorise que `api.spotify.com` et `accounts.spotify.com`. Recherche limitée à 10 résultats, marché FR.
- Historique exportable/importable, compatible avec `historique.json` du programme Mac/Windows (les champs ajoutés en 1.1 sont facultatifs).

```
npm ci
npm test            # tests unitaires (Vitest) : canevas, durées 20/45/60/90/120, tirage, migration, confidentialité
npm run build       # site statique dans dist/site/
npm run e2e         # parcours Playwright contre un faux Spotify (données SIMULÉES), captures dans dist/captures/
```

`VAULT_RO=/chemin/du/clone npm test` ajoute un contrôle : aucun titre de note du vault ne figure dans `rubriques.json`.

Déploiement : voir `DEPLOIEMENT.md`.
