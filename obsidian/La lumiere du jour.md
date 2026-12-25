---
tags: [architecture, rendu]
---

# La lumière du jour

`src/card/daylight.ts` : à chaque hauteur du soleil, sa lumière. Refaite le 25 décembre 2026.

## Pourquoi

La force du soleil suivait sa hauteur divisée par 60. En France, tout un après-midi d'hiver se passe sous 20° : la maison y était **brune et terne pendant des mois**. La nuit tombait d'un coup à −2°, et un temps couvert était plus sombre que la pluie.

## Des images clés, pas une formule

Une ligne par hauteur : force et couleur du ciel, couleur renvoyée par le sol, force et couleur du rayon. Entre deux lignes, on passe en douceur. Deux jeux : « vitrine » et « réaliste ».

- sous −8° : la nuit ;
- autour de −4° : l'heure bleue ;
- de 0 à 10° : l'heure dorée, rayon bas et fort, ciel faible ;
- à partir de 32° : le plein jour.

Un test vérifie qu'**aucun degré ne fait un saut visible**.

## Les trois surprises

> [!warning] ACES écrase les couleurs sombres
> Une pelouse éclairée par un soleil rasant devenait presque noire, donc de la couleur de la brume : brune avec une brume orange. La brume du crépuscule est maintenant tirée vers le mauve, et l'herbe vire au bleu-vert pendant que la maison dore.

- **Un sol plat ne prend presque rien d'un soleil rasant**, alors qu'une vraie pelouse, faite de brins debout, s'allume. La normale du sol est donc penchée vers le soleil, dans le shader (`owlLean`, `season/look.ts`). C'est ce qui rend les longues ombres visibles.
- **Les ombres longues sortaient du cadre** : la caméra d'ombre voit maintenant cinq fois plus loin que la maison (`_fitSunShadow`).

## La neige, la nuit

Elle réfléchissait tant qu'une nuit enneigée paraissait en plein jour. Sa teinte est atténuée avec la clarté (`clarity()`).

La neige au sol n'existe pas dans Home Assistant, qui dit s'il neige et pas s'il en reste. On la recalcule sur quatre jours de météo : 40 minutes pour couvrir, presque aucune fonte sous −1 °C. Il faut une entité météo. Un modèle importé n'en reçoit que sur le terrain et le jardin.

## Ce qui reste

Le ciel peint change encore en trois temps (jour, crépuscule, nuit), sans fondu entre les deux.
