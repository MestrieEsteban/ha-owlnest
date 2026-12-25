---
tags: [architecture, explorer]
---

# Explorer la maison

Le bouton « Explorer » ouvre dix façons de regarder sa maison. Écrites les 24 et 25 décembre 2026, essayables une par une dans [[La demo en ligne]] (`?show=…`).

## Ce que le menu montre

`_exploreItems()` ne propose que ce qui marche dans la maison : la journée et les automatisations demandent un appareil, « Voir demain » un appareil ou une météo, les ambiances une lampe posée, l'invisible une mesure rangée dans une pièce. Tant que le registre de Home Assistant n'est pas lu, l'invisible reste proposé. Sans aucun appareil il reste visiter, demain et imprimer.

## Une seule forme pour toutes

- **Une vue à la fois.** `_leaveModes()` ferme celle qui est ouverte. Une barre en bas, une croix pour sortir, et la maison revient comme elle était.
- Une classe par vue, qui reçoit un `host` (ce que la carte lui prête) et rend la main à chaque image : `step(dt)`, puis `dispose()`. Elle ne connaît pas la carte.
- **Le calcul vit à part, sans 3D ni écran**, dans un module testé : `ground.ts` pour la visite, `past.ts` et `ahead.ts` pour le temps, `measures.ts` pour l'invisible, `links.ts` et `recipe.ts` pour les automatisations, `understand.ts` pour la parole, `recipes.ts` pour les ambiances, `solid.ts` pour l'impression.

| Vue | Dossier | L'idée qui tient tout |
|---|---|---|
| Visiter à pied | `walk/` | un quadrillage de 10 cm par niveau, aucun rayon lancé sur la 3D |
| Revoir la journée | `replay/` | l'historique donne un état à tout instant, la carte affiche cet état comme s'il venait d'arriver |
| [[Voir demain]] | `replay/`, `auto/` | un faux historique du futur, joué par la même barre |
| Parler à sa maison | `talk/` | n'agir que si **chaque** mot est compris |
| Ambiances | `moods/` | montrer la lumière avant de l'allumer |
| Automatisations | `auto/` | un arc par lien, une phrase par automatisation |
| Voir l'invisible | `layers/` | une valeur par pièce et par tranche de cinq minutes |
| Imprimer en 3D | `export/` | un volume fermé par construction, sans support |
| À voir, mode veille | `glance/`, `idle/` | ne rien dire quand tout va bien |

## Les règles qu'on s'est données

> [!important] Regarder ne commande rien
> Ni la journée revue, ni demain, ni une ambiance, ni une automatisation à l'essai n'envoient quoi que ce soit. Un bouton le dit clairement quand ça devient vrai (« Allumer pour de vrai », « Créer »). Vérifié dans la démo : zéro ordre envoyé en parcourant les vues.

- **Dans le doute, rien ne bouge.** Une phrase à moitié comprise part chez l'assistant de Home Assistant, elle ne s'exécute pas à moitié.
- **Aucune lampe ajoutée à la scène.** Le nombre de lumières est gravé dans les shaders, voir [[Performance]]. Bougies, écrans, fenêtres et guirlandes sont des couleurs, pas des lumières.
- **Ouvrir une porte ou un garage à la voix demande toujours une confirmation.**
- « À voir » ne connaît que des états. Pas de réglage : s'il fallait régler, personne ne le ferait.

## Parler sans intelligence artificielle

La grammaire est faite à la main, en français et en anglais. Son intérêt n'est pas de tout comprendre, c'est de **savoir quand elle ne comprend pas**. « Éteins le salon dans dix minutes » n'éteint rien maintenant.

Une phrase au futur (« quand la porte s'ouvre, allume l'entrée ») devient une automatisation, relue dans la maison avant d'être créée.

## Ce qu'elles ne savent pas faire

- Elles demandent un logement **dessiné** ; un modèle `.glb` importé n'a ni visite, ni invisible, ni Noël, ni impression.
- Automatisations : seulement celles qui touchent un appareil posé dans la maison. Les bouts d'un modèle (blueprint) sont devinés par domaine. Créer demande un compte administrateur.
- Automatisations dites : un déclencheur et une sorte d'action. Pas de couleur, pas de déverrouillage. « À 22 h » sans « tous les… » n'en est pas une. « Quand je rentre » veut dire la première personne à la maison.
- Des phrases anglaises sur une maison nommée en français peuvent ne rien trouver.
- Le micro exige une page https.
- Une scène de Home Assistant dont la configuration ne se lit pas n'a pas d'aperçu.
- Veille : 30 images par seconde au plus, et immobile en qualité basse.
- Noël n'est plus dans Explorer : les décorations sont dans Apparence, le sapin parmi les meubles, voir [[Interface]].

## Imprimer : ce qui a été vérifié

Découpé par Bambu Studio 02.08.02.61, une A1, couches de 0,2 mm, échelle 1:100, quatre morceaux sur un plateau : **155 g** sans meubles, **172 g** avec, environ **4 h 40**. La carte annonçait 160 g. Aucun support demandé, aucune erreur de maillage.

Les meubles sont des blocs pleins vus du dessus : une chaise au 1:100 a des pieds de 0,3 mm, aucune imprimante ne les pose. Ce qui pend, ce qui est au mur et les tapis ne sont pas imprimés.

> [!warning] Jamais sorti d'une vraie imprimante
> Seulement d'un logiciel de découpe.
