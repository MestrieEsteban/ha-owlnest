# Contributions externes

Octobre 2026 : neuf PR de Roberto (cacharritos), écrites sur la 1.5.4, intégrées en local dans la 2.0 par des fusions `--no-ff` (une par PR, `merge: #N ...`).

## Ce qui a demandé un arbitrage

- **Survol pendant un choix d'objet** : trois systèmes coexistaient (v2 `_queuePickHover`, lumières `_handlePartPickHover`, effets `_updatePickHover`). On garde celui de la v2 pour les ouvrants et les effets, celui des lumières en mode `lightHost`. Celui des effets a été retiré.
- **Arbre des objets** (`_partObjectSection`) : la multi-sélection des lumières (`multiSelect`) et les cibles en plus des effets (`extraFollowers`, `onModClick`, `hint`) vivent ensemble.
- **Lumières** : `animateLights` boucle sur toutes les lumières d'une ancre, en gardant les deux règles de la v2 (étage masqué éteint, `owlnestReal` pour ne pas recompiler les shaders).
- **Reflets** : rangés dans Look, Ciel et lumière, un interrupteur et les réglages fins seulement quand il est allumé (voir [[Interface]]).
- **Effets** : un onglet à part, après Ouvrants.
- **Chargement du modèle** : la garde `try/catch` de #18 est reposée sur le `_loadModel` de la v2, pas sur celui de la PR.

## Restes à reprendre

- Les fenêtres des effets et des lumières flottent au milieu, dans l'ancien style ; la v2 met tout dans le panneau de droite.
- La fenêtre des lumières répète l'intensité et le style déjà présents dans la fiche de l'appareil.
- Les PR visant `hotfix-1.5.4` (et #14, #15, qui ne sont pas des ancêtres de #16) ne se fermeront pas seules en poussant `main`.

## Deuxième vague (novembre 2026, PR #25 à #28)

- **#27** (glisser la barre des vues à la souris) : intégrée telle quelle.
- **#26** (lampes accrochées et budget) : intégrée, mais une lampe hors budget garde `owlnestReal = false`. La PR la laissait sans marque, donc elle redevenait visible en s'allumant et recompilait les shaders (gel sur tablette, et le profil bas à 0 lampe n'avait plus de sens). À la place, `_rerankLights` redonne les places du budget quand une lampe s'allume : le nombre de lumières visibles ne bouge pas.
- **#28** (pastilles en sprites) : pas intégrée. Dans la démo, les icônes disparaissent (elles sont lues sur `ha-icon`, absent hors HA), les lampes allumées perdent leur teinte, et elle ajoute un réglage d'apparence plus un réglage par pastille.
- **#25** (optimiseur de modèle) : pas intégrée. Près de 6 000 lignes, un second bundle, des dépendances natives (`sharp`), du Python, un catalogue A/B/C d'options. L'idée qui colle au cap (import sans effort) : une optimisation sans perte faite toute seule à l'import, sans écran de réglages.

## Issues de décembre 2026 (#29 à #32, #24)

- **#32** : en plein écran, `ha-card` quitte l'élément. Toujours passer par `_haCard`, jamais `this.querySelector('ha-card')`.
- **#29** : le budget fige toutes les lumières d'une ancre (spots et surfaces compris). `reassignLightSlots` échange de préférence des lampes de même forme.
- **#31** : `state-watch.ts` ne redessine que si une entité citée par la scène change, et ne refait les ombres que si le soleil ou la météo change. Restent à faire : couper les ombres des lampes pendant une rotation, réduire les draw calls.
- **#30** : réglée par la #26.
- **#24** : l'import Sweet Home 3D pose le niveau le plus bas au niveau du sol (`homeToHouse`, `base`). Un sous-sol enterré demande un niveau de rue dans le plan ; pas fait.
- **#28** : fusionnée pour la 2.0.1. Corrigé au passage : icônes en police, thème lu sur `overlayContainer` lui-même (pas dedans), halo identique à l'ancien `box-shadow`, contour net des pastilles éteintes, clic limité au disque (`DISC_HIT_RADIUS`).
