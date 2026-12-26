---
tags: [architecture, integration]
---

# Assistants

Claude, ChatGPT ou un agent de Home Assistant dessine la maison en parlant avec la personne. Ajouté le 24 décembre 2026. Voir [[Creer sa maison]].

> [!important] L'action d'abord, le branchement ensuite
> Retour d'Esteban : « j'ai du mal avec l'IA, je trouve ça compliqué ». L'onglet s'ouvrait sur quatre méthodes de branchement et un mode d'emploi. Il commence par « Modifier ma maison » et « Dessiner depuis une photo », qui marchent sans rien relier. Toucher ChatGPT, Claude ou Gemini copie le texte et ouvre le site d'un seul geste. Les autres branchements sont en bas, nommés par ce que la personne possède.
>
> Puis : « la faut tout refaire, réimporter l'image ». Aucun site ne peut déposer une image dans ChatGPT. Le vrai remède est l'IA reliée à Home Assistant : la feuille la propose d'abord (`choose`), garde la photo pendant ce temps et continue toute seule. Pour le copier-coller qui reste : ChatGPT accepte le texte dans son adresse (`?q=`, moins de 6000 caractères), Claude ne le garantit plus, et « Copier la photo » demande une adresse en https. Un agent de conversation ne suffit pas, il faut une entité `ai_task` qui voit les images.

Les logos (`src/ai/brand.ts`) viennent du service d'images de Home Assistant, en version `dark_icon` : les autres sont noirs sur noir. Sans internet, il reste le nom. L'adresse de la maison ne part pas avec la demande (`no-referrer`).

## Le chemin

Assistant → serveur MCP de Home Assistant (`/api/mcp`) → outils de l'intégration (`llm_api.py`) → proposition (`drafts.py`) → carte ouverte (`ai/drafts.ts`) → « Je la garde ».

- Owlnest n'ouvre aucun serveur : il enregistre un jeu d'outils (`llm.async_register_api`), et le serveur MCP officiel de Home Assistant les expose. La personne n'a donc ni clé ni service de plus.
- Trois outils : `get_home_plan` (la maison, les pièces et lampes connues, le format), `draw_home_plan` (toute la maison, avec `change: true` pour une correction), `place_lights_on_plan`.
- `plan.py` décrit un plan enregistré dans le format que la carte relit. `checks/fixtures/home.json` tient les deux côtés d'accord : le même exemple est vérifié en Python et en TypeScript.

> [!important] Un assistant n'écrit jamais dans une scène
> Il propose. La carte d'un administrateur dit aussitôt ce qu'elle a compris (surfaces, portes, pièces à l'écart, ouvertures perdues), ce qui laisse l'assistant se corriger, puis la personne garde ou refuse. Mesuré avec le vrai code Python et la vraie carte : la réponse revient en 18 ms.

- Feuille de création ouverte : la maison s'affiche en direct. Sinon un bandeau discret, « Claude a dessiné ta maison », avec Voir et Non merci.
- Aucune carte ouverte : la proposition attend, l'assistant en est prévenu.
- Une seule proposition à la fois ; tout le monde l'oublie dès qu'on a répondu. Elle vit en mémoire : un redémarrage de Home Assistant l'efface.
- Réservé aux administrateurs, comme l'édition d'un tableau de bord. Chaque outil vérifie, en plus du serveur MCP.

## Ce qu'on a vérifié dans le code de Home Assistant (décembre 2026)

- `helpers.llm` existe depuis 2024.6, notre minimum est 2024.1 : l'import est gardé, et rien dans ces outils ne peut empêcher la carte de se charger.
- `ToolResult` est attendu par les versions récentes (un simple dictionnaire sera refusé en 2027.11), `integration` est obligatoire en 2027.10 : les deux sont fournis, avec repli pour les anciennes.
- Un appel MCP expire après 60 s ; nous répondons en 15 s au plus.
- Home Assistant 2026.9 a remplacé `voluptuous` par Probatio, l'ancien nom marche toujours.

## Ce que la personne doit avoir

Une adresse en https joignable de l'extérieur (Home Assistant Cloud, ou son domaine) : Claude et ChatGPT répondent depuis leurs serveurs. Le guide « Avec mon abonnement Claude ou ChatGPT » coche tout seul les étapes déjà faites (`assistantAddress`, `AssistantDoor`).

Et un serveur MCP **qui partage Owlnest**, ce qui n'est pas la même chose qu'un serveur MCP :

> [!warning] « C'est fait », alors que l'assistant ne voyait rien
> Trouvé au premier essai sur une vraie installation. Le guide cochait l'étape dès que l'intégration `mcp_server` était chargée. Or un serveur ajouté avant Owlnest ne donne que ce qui était coché ce jour-là : Claude se serait relié sans erreur, puis n'aurait trouvé aucune maison.

| Home Assistant | Ce que partage le serveur | Changer d'avis |
|---|---|---|
| jusqu'à 2026.9 | ce qu'on choisit en l'ajoutant, Assist par défaut | le supprimer et l'ajouter à nouveau |
| depuis 2026.10 | tout, pour un nouveau serveur ; un ancien garde sa liste | son formulaire de réglages |

`AssistantDoor` lit ce formulaire (ouvert, lu, refermé sans enregistrer, une seule fois tant que l'entrée n'a pas changé), et le bouton « Ajouter Owlnest » le renvoie avec une case de plus. Sans formulaire, le titre de l'entrée fait foi : Home Assistant y écrit ce qu'elle partage. Dans le doute, l'étape reste cochée : on n'arrête personne sur une supposition.

## Essayé sur un vrai Home Assistant (2026.12.3, le 25 décembre 2026)

- Le serveur MCP montre nos trois outils avec leur titre, leurs champs et la mention « lecture seule » au bon endroit. `get_home_plan` rend la maison en 91 ms, 7 Ko.
- Cocher Owlnest ne renomme aucun autre outil : un préfixe n'apparaît que si deux jeux d'outils portent le même nom. Les droits d'accès ne changent pas non plus.
- **Le texte d'accueil (`PROMPT`) n'est pas donné à la connexion.** Tout ce que l'assistant doit savoir tient donc dans la description des outils et dans la réponse de `get_home_plan`.

## Sans ouvrir la maison sur internet

Ce qui compte est la machine qui appelle Home Assistant, pas l'IA. Vérifié dans les docs officielles le 25 décembre 2026 :

- Les connecteurs de Claude partent de ses serveurs, **même depuis l'appli de bureau** : https joignable obligatoire.
- Un outil local (Codex, Claude Code) appelle depuis l'ordinateur : l'adresse locale suffit. Claude Code refuse la connexion par compte en http hors `localhost`, il lui faut un jeton.
- Le copier-coller et une IA reliée à Home Assistant n'ouvrent rien. C'est ce que le guide montre en premier.

## L'onglet IA

Le guide était caché au fond d'une feuille, et tout en texte : le premier utilisateur ne l'a pas trouvé, puis pas compris. Il a maintenant son onglet, avec un seul chemin à l'écran à la fois et une image par étape.

- `src/ai/guide.ts` sert à la fois dans l'onglet et dans la feuille « Crée ta maison » (qui reste nécessaire : sans maison, l'éditeur ne s'ouvre pas).
- `src/ai/shots.ts` dessine les images en SVG : elles suivent la langue, et ne se périment pas comme des captures des sites de Claude ou de ChatGPT.
- `AssistantDoor` retient ce qu'elle a lu : garder la même d'un tour à l'autre, sinon on rouvre le formulaire de Home Assistant toutes les 2,5 secondes.
- Le jeton collé pour Claude Code n'est ni gardé ni affiché ; il n'est que dans la ligne copiée.
- Devant l'onglet, une maison proposée s'ouvre toute seule. Ailleurs dans l'éditeur, elle attend qu'on en sorte.

## Le ton et le dessin

Première version de l'onglet : cartes à icône, pastilles « Le plus simple », ronds numérotés, dégradés, phrases qui rassurent. Verdict de l'utilisateur : « ça fait beaucoup IA ». Refait le jour même.

- Reprendre ce que la carte a déjà (des lignes qui s'ouvrent, comme dans Apparence et Réglages) avant d'inventer une présentation.
- Le bleu est réservé aux boutons et à ce qui est choisi. Pas de dégradé, de halo ni de baguette magique.
- Un texte dit quoi faire ou ce qui se passe. Pas de « et c'est tout », « un clic suffit », « sous tes yeux », et la carte ne dit pas « je » hors de la conversation.
- Pendant une lecture, un seul message vrai : les étapes qui défilaient sur un minuteur ne correspondaient à rien.

## Demander avec ses mots

Ajouté le 26 décembre 2026, après la question d'Esteban : « l'IA permet de faire des automatisations ? ». Elle ne servait qu'à dessiner. Elle passe maintenant par « Parler », un seul endroit pour tout demander.

- **Ordre des essais** : la carte seule (`understand`, `whenever`), puis l'IA reliée (`src/ai/helper.ts`), puis l'assistant de Home Assistant. Une phrase simple ne coûte donc rien et ne sort pas de la maison.
- **Ce qu'elle peut rendre** : une réponse, des ordres, une ou plusieurs automatisations, une réaction, un changement de la maison, une vue à montrer. `pass` quand ce n'est pas pour elle.
- **Le oui porte sur ce que la carte écrit**, jamais sur ce que l'IA raconte : `routineLines` et `proposed` partent des mêmes données que ce qui sera envoyé, avec tous les noms (pas de « +4 »).
- **Fausse par un bout, refusée en entier.** Un appareil inconnu, un volet « ouvert à 50 % » dans une automatisation, un état qui n'existe pas : rien n'est rogné en silence. Seule exception, une liste d'idées, où la mauvaise se retire.
- Une automatisation simple s'ouvre dans la vue des arcs, où elle se règle. À plusieurs temps, `src/auto/routine.ts` met bout à bout les morceaux des recettes.
- Une panne de l'IA (quota, internet) se dit telle quelle : « je n'ai pas compris » ferait croire que la phrase est mauvaise.
- La demande fait 5 000 caractères pour deux lampes, 33 000 pour une maison très équipée, 260 appareils au plus. Les noms d'appareils sont aplatis sur une ligne : ils ne peuvent pas passer pour une consigne.

La liste « Ce que tu peux demander » de l'onglet IA vient de `src/ai/asks.ts` et suit les appareils présents. Toucher une phrase la dépose dans « Parler » sans l'envoyer. Le tableau du README dit la même chose : changer l'un, c'est changer l'autre.

## Jamais essayé

- Une vraie IA dans « Parler » : tout a été essayé avec des réponses simulées, justes et fausses.

- Codex et Claude Code sur l'adresse locale : seul un appel direct avec un jeton a été fait.

- Un vrai Claude ou ChatGPT qui se relie par internet, avec la connexion à Home Assistant, puis dessine. **À faire avant de publier.**
- `draw_home_plan` et `place_lights_on_plan` sur un vrai Home Assistant. Le banc fait tourner le vrai code Python derrière un faux serveur, avec les types de Home Assistant remplacés par des doublures.
