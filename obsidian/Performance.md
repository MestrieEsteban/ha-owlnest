---
tags: [architecture, contrainte]
---

# Performance

> [!important] La cible n'est pas la machine de dev
> Owlnest tourne sur une **tablette bon marché fixée au mur**. C'est la contrainte structurante du projet : on met rarement une bonne tablette en dashboard.

## Profils de qualité

`src/quality.ts` — `'auto' | 'high' | 'balanced' | 'low'`.

```ts
interface QualityProfile {
  anchorShadows: boolean; anchorShadowMap: number; sunShadowMap: number;
  shadowFilter: THREE.ShadowMapType; maxPixelRatio: number; antialias: boolean;
  particleScale: number; cardTextureWidth: number;
  maxFps: number; cameraRefreshMs: number;
}
```

`detectLevel()` décide d'après la chaîne GPU, `hardwareConcurrency` et le ratio de pixels.

> [!tip] Le gain le plus important, de loin
> `balanced` et `low` mettent `anchorShadows: false`.
>
> Une lumière ponctuelle qui projette une ombre fait rendre la scène **six fois** (cube map). C'est le premier poste de coût sur GPU faible, avant la résolution et l'antialiasing.

## Autres leviers en place

- **Rendu à la demande** : `_dirty` / `_requestRender()`. On ne dessine que si quelque chose a changé.
- **Plafond d'images par seconde** (`maxFps`), avec une tolérance pour ne pas rater une image quand le pas de l'écran ne divise pas l'intervalle.
- **Pause hors écran** : `_setupVisibility()` — onglet HA masqué, écran éteint, carte hors du viewport → aucun GPU consommé.
- **Ombres du soleil non recalculées en continu** : `shadowMap.autoUpdate = false` + `_requestShadowUpdate()`.
- **Frustum d'ombre ajusté au modèle** : `_fitSunShadow()`.
- Flux caméra cadencé par `cameraRefreshMs`.

## Les meubles de l'éditeur de plan

Ils se chargent **après** la maison, donc après la fusion des objets immobiles (`StaticBatch`). Sans refaire la fusion, chaque meuble coûte environ **3 appels de dessin** (612 maillages pour les 217 meubles du catalogue).

Mesuré dans `dev/plan-harness.html`, maison « Maison » et 40 meubles :

| | appels de dessin |
|---|---|
| maison seule | 75 |
| 40 meubles, sans refusion | 284 |
| 40 meubles, refusionnés | **79** |

La refusion coûte **6 ms**, une fois par reconstruction du plan.

## Le principe qui guide les nouveautés

**Le calcul lourd va dans l'éditeur ; la tablette lit un résultat.**

Illustration avec les [[Ouvrants]] : l'analyse en composantes connexes coûte ~70 ms pour 92 407 triangles. Elle a lieu **une fois, dans l'éditeur**. La scène ne mémorise qu'un triangle d'amorce par ouvrant, et l'exécution se contente de le retrouver.

Coûts mesurés :

| | |
|---|---|
| analyse complète du modèle | 68–94 ms |
| extraction d'une pièce | 3,5 ms |
| une image avec une porte en mouvement | 0,50 ms |

## Poids du bundle

1,20 Mo et 278 Ko compressé au début du projet, 3,4 Mo et 979 Ko le 25 décembre 2026. Voir plus bas.

## À surveiller

L'échelle en centimètres de [[Modele 3D]] fausse `lights.distance`, les limites d'orbite et la densité du brouillard d'un facteur ~100. Pas encore corrigé — voir [[Chantiers ouverts]].

## Tablette, 11 octobre 2026 (« ça bug vraiment trop »)

Quatre causes trouvées et corrigées :

- **Lampes allumées ou éteintes = shaders recompilés.** Chaque lampe crée une vraie lumière ; three.js recompile tous les programmes quand le nombre de lumières visibles change. Mesuré sur le PC de dev : près d'une seconde gelée au premier allumage (7 programmes compilés), bien plus sur tablette. Désormais un **budget de lumières** par niveau (`anchorLights` : 8 haute, 3 équilibrée, 0 basse) : les lumières du budget restent visibles en permanence, seule leur intensité varie (`owlnestReal`, `stepTransitions`), celles de l'étage regardé d'abord (`_applyFloorLights`). Au-delà, une lampe ne se voit que sur sa pastille et ses vitres la nuit. Plus aucune recompilation en usage.
- **Flou sous chaque pastille** (`backdrop-filter`) : 25 flous recalculés sur la 3D à chaque image de mouvement. Retiré.
- **Pastilles placées par `left`/`top`** : une mise en page de la page par image et par pastille. Placées par la propriété `translate` (`placeAt`, repli `left`/`top` sur les vieux navigateurs).
- **Flou derrière les barres** (`.ow-surface`) : gardé en qualité haute seulement (`CardHud.setLite`, classe `ow-lite`).
- En prime : hors qualité haute, les ombres suivent les murs bas une fois qu'ils ont fini de descendre, plus à chaque image.

**Compteur de performances** : Réglages → Performance → « Afficher les performances », retenu sur l'appareil (`owlnest_perf_hud`). Images par seconde, temps total par image et part du rendu, appels de dessin, triangles, résolution, pastilles, lumières, qualité, matériel détecté.

## Glisser dans le plan (14 octobre 2026)

Chaque mouvement du doigt pendant un glissé dans le plan reconstruisait toute la maison en 3D, puis la regroupait (fusion des objets immobiles) : le dessin saccadait, surtout sur tablette. Désormais l'aperçu 3D n'est appliqué qu'au plus toutes les 120 ms (le dernier état demandé gagne) et le regroupement attend la fin du geste (`_planPreviewing`). Mesure sur le banc de test, 30 mouvements d'affilée : 1,24 s avant, 0,55 s après (le rythme de l'écran).

**La vraie cause, trouvée le même jour.** Le délai ne venait pas de la reconstruction elle-même (5 à 10 ms) mais de l'image suivante : 36 ms sur la maison de test, 70 ms avec étage, pierre, toit et escalier, sur le PC de dev. `applyPlan` jetait les anciennes matières avant de construire les nouvelles ; three.js libérait alors les shaders devenus orphelins et les recompilait aussitôt pour la nouvelle maison, à chaque mouvement. Plus il y a de matières différentes (façade texturée, trémie, toit), plus c'est long, d'où l'impression que « ça ne le faisait pas au début ».

Correctif : l'ancienne maison est mise de côté (`_stale`) et jetée juste après la première image de la nouvelle (`_disposeStale`, appelé après `renderer.render`). Les nouvelles matières ont déjà repris les shaders : rien n'est recompilé. Image suivante : 1,7 ms au lieu de 70. Pas de fuite (géométries et programmes stables sur 20 reconstructions).

Règle à retenir : ne jamais jeter des matières avant que leurs remplaçantes aient été dessinées une fois.

## Changer d'étage (14 octobre 2026)

Même famille de problème. Chaque étage a des matières qui lui sont propres (toit en pente au dernier niveau, trémie et dalles percées, sous-face de dalle) : en quittant un étage, leurs shaders étaient libérés, puis recompilés au retour. Et la première visite d'un étage compilait ses shaders en bloquant la page.

- Les matières de l'ancienne maison ne sont plus jetées (`_disposeStale` ne libère que les géométries) : le ramasse-miettes s'en charge, et les shaders restent prêts. Leur nombre est borné : un par sorte de matière.
- `_setFloor` lance `renderer.compileAsync` et garde l'image précédente à l'écran le temps de la compilation (`_compiling`, garde-fou d'une seconde et demie).

Plus long gel mesuré pendant les changements d'étage (PC de dev, maison à deux étages, pierre, toit, escalier) : première visite 318 ms → 95 ms, puis 98 → 23 ms, retours 28-63 → 18-23 ms (la cadence normale d'une image).

## Les lampes et les shaders (nuit du 23 au 24 décembre 2026, issue 31)

> [!important] Le nombre de lumières visibles est gravé dans chaque shader
> Qu'il change, et la carte graphique recompile toutes les matières éclairées. Mesuré sous Windows (RTX 2060 SUPER, ANGLE/D3D11) avec 8 lampes à ombre : **0,7 à 0,9 s par matière, image figée**, dix secondes sur une maison meublée. `checkShaderErrors = false` n'y change rien.

- **`lamp-stage.ts`** : l'image en cours garde le nombre de lumières qu'elle connaît (des lumières noires tiennent les places libres) pendant que les nouveaux shaders se compilent en arrière-plan ; on bascule quand tout est prêt. Coût : 35 ms sur le moment, 15 programmes prêts en 2,3 s sans rien figer.
- **`lamp-shadows.ts`** : l'ombre d'une lampe ne dépend ni de la caméra ni de son intensité. On ne refait que celles des lampes allumées, une fois, quand un objet a fini de bouger. Avant, chaque mur qui s'abaissait refaisait toutes les ombres, jusqu'à six rendus par lampe.
- **Construction d'une maison avec 13 vraies lampes** : 16 images en 12 s (pire trou 3 362 ms) avant, **784 images** (pire trou 269 ms) après.
- **`punch.ts`** : la trémie d'un escalier perce vraiment la dalle, sans plan de coupe. Un shader de moins, et la dalle rejoint les regroupements.
- **L'orage** ajoutait une lampe à chaque éclair, donc recompilait tout. Il fait maintenant varier la lumière du ciel : 8 éclairs, pire image à 40 ms, aucun shader compilé.

Règle : **hors de `LampStage`, ne jamais ajouter, retirer ou masquer une lumière.** Faire varier son intensité.

## Moins net pendant qu'on tourne (24 décembre 2026)

`sharpness.ts` mesure le rythme pendant que la vue bouge. S'il est trop lent, la résolution baisse par crans (80, 65, 50 %) et revient à l'arrêt, au bout de 220 ms. Si baisser n'a rien changé (trop d'objets, processeur lent), on rend la netteté et on n'y revient pas. Les images d'une construction ne comptent pas.

Mesuré sur un rendu sans carte graphique (SwiftShader, 960 × 520) : 17,3 → **29,7** images par seconde en qualité haute, 18,2 → 24,3 en basse. **Pas encore mesuré sur une vraie tablette.**

## Les nouvelles vues (25 décembre 2026)

| | |
|---|---|
| carte, compressée | 671 Ko en 2.0.2, **979 Ko** maintenant |
| chargement et démarrage, processeur ralenti six fois | 148 → 166 ms |
| tous les volets de la démo | un appel de dessin |
| appareils vivants | un appel par étage |
| ciel | plus aucune image en mémoire (jusqu'à neuf de 16 Mo avant) |

Le poids est assumé : rien n'est chargé à part, une carte en morceaux casse à la première mise à jour mal rafraîchie. Le démarrage, lui, a peu bougé, parce que rien de tout ça ne s'exécute avant qu'on l'ouvre.

> [!important] Home Assistant ne compresse pas les fichiers d'une intégration
> Mesuré le 25 décembre 2026 sur une vraie installation : la carte partait **en entier** (2,8 Mo) à chaque première visite, même quand le navigateur accepte le gzip. HACS dépose une copie `.gz` à côté des cartes qu'il installe, pas à côté des nôtres. `frontend.py` la fabrique maintenant au démarrage (0,1 s) : 3,4 Mo deviennent moins d'un. La copie porte la somme de contrôle de l'original, vérifiée à chaque démarrage : une carte remplacée à la main n'est jamais cachée derrière l'ancienne.

> [!danger] `renderer.compileAsync` peut attendre pour toujours
> Si une matière est jetée pendant la compilation, la promesse ne se termine jamais. `compileReady` (`src/gpu-ready.ts`) l'attend sans s'y fier. À utiliser partout.

## Ce qui reste (issue 31)

- Le premier dessin de chaque variante de shader fige encore sous Linux/OpenGL, d'après la personne qui a ouvert l'issue ; pas vérifiable ici.
- Les ombres des lampes coûtent toujours pendant qu'on tourne en qualité haute.

## Comparaison 2.0.2 et 2.1.0 (26 décembre 2026)

Même maison, processeur ralenti 6 fois, bundles de production dans Chromium sur un PC avec carte graphique : ce n'est pas une vraie tablette.

- Ouverture : 6,8 s puis 5,3 s (une seule mesure par version).
- Rotation : identique, environ 74 images par seconde.
- Allumer une lampe : la 2.0.2 bloque 50 à 60 ms presque à chaque fois. La 2.1.0 bloque une fois, 130 à 175 ms au premier allumage, puis presque plus.
- Couper `renderer.debug.checkShaderErrors` : essayé trois fois avec et sans, aucun gain mesurable. Pas gardé.
