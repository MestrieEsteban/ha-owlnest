---
tags: [architecture, plan]
---

# Créer sa maison

Ajouté la nuit du 23 au 24 décembre 2026 (branche `night-ai-plan`). Le but d'Esteban : « faciliter le plus possible aux utilisateurs la possibilité d'avoir leur maison en 3D ». Voir aussi [[Assistants]], [[Etages]], [[Performance]].

## Cinq portes, une seule feuille

La feuille « Crée ta maison » (`plan/magic-ui.ts`) s'ouvre du bandeau de la démo, de l'accueil du plan ou de « Mon logement ». Du moins d'effort au plus précis :

| porte | ce qu'il faut | qui dessine |
|---|---|---|
| Partir de mes pièces | rien : Home Assistant connaît les pièces, les étages, les lampes | `known-home.ts` puis `arrange.ts` |
| Une phrase | « Un T3 de 70 m² avec balcon » | `describe.ts` puis `arrange.ts`, sans IA ni réseau |
| Une photo du plan | l'IA reliée à Home Assistant (AI Task), ou un copier-coller avec la sienne | l'IA lit, `brief.ts` calcule |
| Parler à Claude ou ChatGPT | son abonnement, par le serveur MCP de Home Assistant | voir [[Assistants]] |
| Un exemple | rien | `ai/sample.ts`, réponse toute prête |

> [!important] L'IA lit, Owlnest calcule
> On ne demande jamais à une IA d'écrire notre plan (coins, murs, identifiants). Elle décrit des pièces par leurs bords, en unités de l'image, et recopie les cotes écrites. L'échelle, les murs communs, les vides et les portes sont calculés ici. Une erreur de 2 % sur une position ne se voit plus.

## La chaîne

1. `brief-read.ts` lit une réponse avec indulgence : phrases autour du JSON, virgules oubliées, « 5,20 m », réponse coupée.
2. `brief.ts` en fait un plan : échelle (médiane des cotes), bords réunis, sol découpé en cases, une case = une seule pièce, les murs sont les frontières. Il ajoute ce qui manque (toute pièce a une porte, toute pièce de vie une fenêtre) et le dit.
3. `furnish.ts` meuble chaque pièce par groupes (lit et chevets, canapé face à la télé) avec les emprises de `sizes.ts`. Aucune porte bloquée, rien de haut devant une fenêtre, et on circule d'une porte à l'autre. `looks.ts` donne un seul bois et un accent par pièce : le catalogue vient de trois kits aux couleurs qui jurent.
4. `known-home.ts` pose les vraies lampes dans les pièces du même nom ; elles s'allument dès la fin.
5. `construct.ts` montre la maison qui se construit : des matrices déplacées, aucun objet créé pour l'occasion.

Rien n'est enregistré avant « Je la garde » : la maison d'avant revient telle quelle.

## L'architecte sans IA

`arrange.ts` essaie toutes les répartitions en deux bandes le long d'un couloir (quelques dizaines de milliers, en quelques dizaines de millisecondes) et garde la mieux notée. Rien n'est tiré au sort : la même phrase donne la même maison, « Une autre idée » prend la suivante. `arrangeAnyway` agrandit la surface quand la demande ne tient pas, et le dit.

Les corrections réutilisent la même lecture : « ajoute un bureau », « 90 m² », « sans garage » s'appliquent à la demande d'avant.

## Partis pris

- **Pas de clé d'API dans Owlnest.** Sans IA reliée, le copier-coller marche avec un compte gratuit. Un abonnement Claude ou ChatGPT ne contient pas de clé, mais suffit par MCP.
- **Rien d'affirmé qu'on ne sait pas** : l'échelle devinée est annoncée, avec un champ pour donner une seule vraie mesure ; toute la maison suit.
- **Grand beau pendant la construction** (`_setFairWeather`) : on crée sa maison le soir, et des murs qui montent dans le noir n'impressionnent personne. Le vrai ciel revient ensuite.
- Avec « réduire les animations » dans l'appareil, la maison apparaît d'un coup.

## Jamais essayé

- Une vraie photo de plan avec une vraie IA (aucune clé sur la machine de dev). Les réponses ont été jouées à partir de réponses types.
- Un vrai Home Assistant avec AI Task.
