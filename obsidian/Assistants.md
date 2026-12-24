---
tags: [architecture, integration]
---

# Assistants

Claude, ChatGPT ou un agent de Home Assistant dessine la maison en parlant avec la personne. Ajouté le 24 décembre 2026. Voir [[Creer sa maison]].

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

Une adresse en https joignable de l'extérieur (Home Assistant Cloud, ou son domaine) : Claude et ChatGPT répondent depuis leurs serveurs. Le guide « Avec mon abonnement Claude ou ChatGPT » coche tout seul les étapes déjà faites (`assistantAddress`, `assistantDoor`).

## Jamais essayé

La connexion d'un vrai Claude ou ChatGPT à un vrai Home Assistant : Docker ne démarre pas sur la machine de dev. Le banc fait tourner le vrai code Python derrière un faux serveur, avec les types de Home Assistant remplacés par des doublures. **À faire avant de publier.**
