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

Un test vérifie qu'**aucun degré ne fait un saut visible**, et que la lumière ne fait que baisser du jour à la nuit.

> [!warning] Le crépuscule était plus sombre que la nuit
> La clarté du sol descendait à 4,6 au coucher du soleil, puis **remontait** à 5,4 la nuit : chaque ligne avait été réglée à l'œil, seule. Mesurer toute la journée d'un trait (une image tous les deux ou trois degrés, clarté moyenne du sol) l'a montré tout de suite.

Même leçon à midi en hiver : un rayon trop jaune sur un mur crème donne du **kaki**. Rayon plus neutre entre 12 et 32°.

## Les trois surprises

> [!warning] ACES écrase les couleurs sombres
> Une pelouse éclairée par un soleil rasant devenait presque noire, donc de la couleur de la brume : brune avec une brume orange. La brume du crépuscule est maintenant tirée vers le mauve, et l'herbe vire au bleu-vert pendant que la maison dore.

- **Un sol plat ne prend presque rien d'un soleil rasant**, alors qu'une vraie pelouse, faite de brins debout, s'allume. La normale du sol est donc penchée vers le soleil, dans le shader (`owlLean`, `season/look.ts`). C'est ce qui rend les longues ombres visibles.
- **Les ombres longues sortaient du cadre** : la caméra d'ombre voit maintenant cinq fois plus loin que la maison (`_fitSunShadow`).
- **De l'herbe verte sous une lumière orange, c'est du marron.** Une vraie pelouse laisse passer la lumière et vire à l'or vert : `owlGold` (`goldAt`) lui rend son vert quand le soleil est bas.
- **La nuit, le jardin était un trou noir** autour de la maison. `owlDark` y ajoute juste de quoi le deviner.

## Les jours gris

> [!warning] Un jour couvert ressemblait à une nuit
> Trouvé en ouvrant une vraie maison, en mode réaliste, un 25 décembre sous les nuages : clarté moyenne de la maison 44 sur 255 à midi, contre 66 au soleil, et 24 dans le brouillard. La démo montre surtout du beau temps, on ne l'avait jamais vu. **Regarder chaque temps à plusieurs hauteurs de soleil, dans les deux modes**, pas seulement le plus joli.

Les nuages retiraient la lumière du soleil sans rien rendre. En vrai, ils l'étalent. `veiled()` (`card/daylight.ts`) tient en trois nombres par temps : ce que garde le ciel, ce que garde le soleil, ce que le ciel rend du soleil arrêté. Un soleil au ras de l'horizon éclaire les nuages par la tranche, ils rendent alors moins (`onClouds`), sinon un soir gris devenait plus clair qu'un soir dégagé.

| Midi d'hiver, mode réaliste | Avant | Après |
|---|---|---|
| Nuageux | 44 | 75 |
| Brouillard | 24 | 108 |
| Pluie | 38 | 64 |
| Orage | 28 | 42 |

- **Le sol renvoie la lumière vers les murs** (`_bounce`) : un peu de gris sous les nuages, beaucoup de blanc dans la neige.
- **Le brouillard a son ciel à lui** (`mist`) : un voile partout, sans nuages ni horizon, et il se voit même si la brume est réglée au plus bas.
- **L'herbe mouillée fonce moins** : le rendu écrase déjà les couleurs sombres.

## La neige, la nuit

Elle réfléchissait tant qu'une nuit enneigée paraissait en plein jour. Sa teinte est atténuée avec la clarté (`clarity()`).

La neige au sol n'existe pas dans Home Assistant, qui dit s'il neige et pas s'il en reste. On la recalcule sur quatre jours de météo : 40 minutes pour couvrir, presque aucune fonte sous −1 °C. Il faut une entité météo. Un modèle importé n'en reçoit que sur le terrain et le jardin.

## Le ciel, la lune, les étoiles

Un seul petit shader (`card/sky-paint.ts`) : trois palettes qui se fondent selon la hauteur du soleil, le disque du soleil et celui de la lune à leur vraie place, des étoiles. Avant, neuf images peintes d'avance, et trois temps sans fondu entre eux.

La lune (`moonAt`, `replay/sun.ts`) donne sa phase sans calcul à part : c'est l'angle entre elle et le soleil. Près de la pleine lune, **la lampe du soleil devient celle de la lune** : ajouter une lumière recompilerait tous les shaders, voir [[Performance]].

## Le nord

> [!danger] Le soleil se levait à l'ouest
> Depuis mars 2026, l'est et l'ouest étaient échangés. Personne ne l'avait signalé : sans repère, une lumière du mauvais côté passe pour un réglage. Trouvé en mettant deux fois le même soir côte à côte.

Le plan se lit comme une carte : en haut le nord, à droite l'est. `house_orientation` dit vers où regarde le haut du plan, et `towards()` fait tout le reste. Le réglage était un nombre de degrés caché dans Apparence ; c'est maintenant une rose des vents qu'on tourne (`card/north.ts`), avec un point jaune à la place du soleil en ce moment : un coup d'œil dehors suffit pour vérifier.

## Une maison neuve suit le vrai soleil

`ownSky` (`card/own-sky.ts`) choisit `sun.sun` et la météo de la maison au moment où un dessin devient une vraie maison. Avant, elle restait figée à midi tant qu'on n'avait pas trouvé le champ « Entité soleil ».

- Une maison **existante ne change jamais toute seule** : elle reçoit une étape « Le vrai soleil » dans les premiers pas.
- **Pendant qu'on dessine, il fait grand jour**, même à minuit (`_setFairWeather`).
- Couper le vrai soleil la nuit doit rendre le jour : la lumière de départ est gardée (`_toRest`).

## Ce qui reste

- L'orientation d'un fichier Sweet Home 3D n'est pas reprise : le sens de rotation de sa boussole n'a pas pu être confirmé.
- La lune éclaire un peu plus fort qu'en vrai, exprès.
