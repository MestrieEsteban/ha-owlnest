# Étages

Ajoutés le 10 octobre 2026. Voir [[Owlnest 2.0]], [[Import sh3d]], [[Vues des murs]].

## Le modèle (`plan/floors.ts`, testé)

- Le plan d'origine **reste le rez-de-chaussée** : tout le code qui lit un plan continue de marcher, et un plan enregistré avant n'a rien à convertir.
- Les étages sont dans `plan.floors` : `{ id, name, elevation, doc }`, `doc` étant un plan complet sans `floors`. `groundName` renomme le rez-de-chaussée.
- Tous les niveaux partagent **l'origine du rez-de-chaussée** : un mur dessiné au même endroit tombe pile dessus.
- `floorViews` liste les niveaux du bas vers le haut, `floorDoc` / `withFloorDoc` lisent et remplacent un niveau, `addFloor` en ajoute un au-dessus du dernier (murs et pièces repris, sans portes ni meubles, à `hauteur des murs + SLAB` (20 cm)), `removeFloor`, `renameFloor`, `floorOfHeight` (le niveau d'une hauteur, à 10 cm près), `allOpenings` (toutes les portes, pour accorder les ouvrants : « Porte 4 » continue d'un étage à l'autre).

## La 3D (`plan/house.ts`)

- `buildHouse(plan, actif)` construit le rez-de-chaussée et les étages **jusqu'à l'étage montré** : ceux du dessus ne sont pas construits, on voit dans l'étage comme dans un plain-pied.
- Chaque étage est un groupe `plan_floor_<id>` à `y = elevation`.
- Seul l'étage montré garde le marquage des murs bas : les numéros de mur sont propres à chaque plan, ceux d'un autre niveau désigneraient de mauvais murs.
- **Dalles** : chaque niveau sous l'étage montré est fermé par une dalle (`plan_slab_<id>`, pièces et murs, du haut de ses murs jusqu'à 2,5 cm sous le sol du niveau suivant). Là où l'étage est plus petit, on voit un toit plat gris béton au lieu de pièces à ciel ouvert (retour d'Esteban : « c'est pas très beau »). Les sols d'un étage ont l'épaisseur d'une dalle (`plan_under_<id>`), un balcon a l'air porté.
- **Toit plat soigné** (retour d'Esteban : « pas très beau de l'extérieur ») : seul le dessus des pièces est gris béton ; au-dessus des murs de façade, la dalle prend la couleur de la façade, qui monte ainsi d'un seul tenant jusqu'au **muret** (`PARAPET`, 35 cm) posé sur les façades, sauf sous l'emprise de l'étage (`parapets`, par tronçons de 10 cm le long de chaque mur). Les murs intérieurs restent gris toit. Une façade est un mur qui a une pièce d'un seul côté (`isFacade`).
- La maison est **centrée sur le rez-de-chaussée seul** (`groundBox`) : changer d'étage ne déplace rien de ce qui est posé.
- Les meubles sont posés par niveau, dans le groupe de leur étage. La libération de la mémoire ne descend jamais dans un `plan_items` (les meubles partagent les modèles en cache), quelle que soit sa profondeur.

## La carte

- L'étage montré est retenu par appareil et par scène (`owlnest_floor_<scène>` dans le stockage du navigateur).
- Le choix d'étage est **en tête de la barre des pièces** (pas un module de plus à placer). Il n'apparaît qu'avec deux niveaux ou plus.
- Changer d'étage reconstruit la maison et déplace la caméra de la différence de hauteur.
- Pièces, panneau de pièce, lampes allumées et température : seulement l'étage montré. Une pastille d'un autre étage est masquée ; une lampe d'un étage masqué reste éteinte (`light.userData.owlnestFloorOff`, respecté par `stepTransitions` dans `lights.ts`), sinon elle éclairerait l'étage du dessous.
- L'étage d'un appareil se déduit de sa hauteur (`floorOfHeight`) : rien à enregistrer de plus dans les ancres.

## L'éditeur de la maison (Appareils, Ouvrants…)

- Un **choix d'étage flottant** en haut à gauche de la 3D (`EditPanel.refreshFloors`, `floors` fourni par la carte), puisque la barre des pièces est cachée en édition.
- Seuls les **repères de l'étage regardé** sont montrés (`AnchorEditor.setMarkerFilter`) ; un repère caché sort des calques et n'arrête plus les clics. L'appareil sélectionné reste toujours visible.
- Les listes portent une **étiquette d'étage** sur ce qui est à un autre niveau (`partFloor`, `anchorFloor`) ; choisir un appareil ou ouvrir un ouvrant d'un autre étage y amène la 3D.
- La pose automatique pose à la hauteur de l'étage regardé (son sol, sa hauteur sous plafond).

## Garanties vérifiées (10 octobre, audit du week-end)

- Les **ouvrants d'un étage non construit sont gardés** tels quels, capteur compris (`syncPlanParts` ne garde que ce qu'il trouve dans la 3D : il les perdait au retour au rez-de-chaussée). Ils ne sont pas montés (`_mountParts` les écarte, sans avertissement).
- Les **lampes posées comme meubles** à l'étage ont leur pastille, même quand l'étage n'est pas construit (`_syncLampAnchors` parcourt tous les niveaux).
- Une **vue enregistrée à un autre étage** y fait monter avant le vol (étage déduit de la cible de la vue).
- **Effacer tout le rez-de-chaussée** ne fait pas disparaître les étages (`hasWalls`).
- Changer la **hauteur des murs** d'un niveau fait monter ou descendre les étages du dessus (`withFloorDoc`).
- Le toit caché n'arrête pas les clics (calques désactivés).
- Les hauteurs des niveaux sont gardées en cache pour les recherches par pastille et par image (`_floorOfY`).

## L'éditeur de plan

- Il dessine **un niveau à la fois**. La barre des niveaux est en haut à gauche du dessin : toucher un autre niveau y passe, toucher le niveau actif le renomme, « + » ajoute un étage, la corbeille retire l'étage actif (jamais le rez-de-chaussée).
- Le niveau du dessous est montré **en filigrane** (pointillés) pour dessiner pile au-dessus.
- Changer de niveau vide l'historique : annuler ne traverse pas les étages.
- Il faut un rez-de-chaussée dessiné pour ajouter un étage.

## Le toit en pente (option)

- Réglage **Réglages → Présentation de la scène → Toit** : « Ouvert (voir dedans) » (défaut) ou « En pente » (`rendering.roof = 'hip'`), et sa couverture : tuiles, ardoise ou zinc (`rendering.roof_color`, `ROOF_COLORS`).
- Posé sur le **dernier niveau, quand c'est lui qu'on regarde**, et visible seulement **murs debout**, hors édition (`_syncRoof`, `_updateRoofVisibility`) : les autres vues des murs servent à voir dedans.
- Calcul (`plan/roof.ts`, testé) : le contour extérieur du niveau (`planOutline` : arêtes des pièces qui n'appartiennent qu'à une pièce, au nu extérieur des murs), débord de 30 cm, puis un **squelette droit** : chaque façade recule en montant (pente 35°), avec deux sortes d'évènements, une façade qui disparaît et un angle rentrant qui coupe une façade (le contour se scinde). Chaque façade laisse des bandes, ce sont les pans. Marche pour rectangle, L, T, sommets au milieu d'une façade.
- **Robustesse** (10 octobre, sur les vrais plans d'Esteban, qui faisaient des pics) : trois corrections. `prune` retire les pointes de largeur nulle quand une aile se ferme en faîtage ; `settle` coupe le contour à tout sommet posé sur une autre façade après un évènement (évènements simultanés, façades parallèles qui se superposent) ; les normales des façades se relisent sur la géométrie après chaque coupe. Un test essaie 300 contours au hasard (étoiles à murs en biais, assemblages de pièces sur grille) et vérifie que les pans couvrent exactement le contour. Garde-fou dans `buildRoof` : si la couverture s'écarte de plus de 1 %, pas de toit.
- **Balcons et terrasses** restent découverts : `planOutline` ne garde que les pièces dont au moins la moitié du tour est en murs entiers (une limite de pièce compte comme fermée).
- Rendu : un seul maillage hors fusion (`owlnestLive`), une nuance par orientation de pan et un trait sur les arêtes, pour lire la forme même quand le soleil éclaire deux pans pareil.
- Le petit jour entre l'étage et la façade du dessous est bouché : la façade monte jusqu'au sol de l'étage.

## Reste à faire

- Une cave éclairée par un soupirail, une rampe de garage : rien de prévu.
- Les sous-sols n'ont pas été essayés sur le vrai Home Assistant.

## Escaliers (14 octobre 2026)

Outil « Escalier » dans le plan (raccourci H). Un escalier droit se pose sur un niveau (`doc.stairs`, type `PlanStair` : milieu, sens de montée en degrés, largeur) et monte jusqu'au niveau suivant. Code : `plan/stairs.ts`, branché dans `buildHouse` (`plan/house.ts`).

- **Formes** : droit, en L (quart tournant, palier carré), en U (demi-tournant, deux volées côte à côte), colimaçon (marches en part de tarte autour d'un poteau, un peu moins d'un tour). Pour L, U et colimaçon, on choisit le côté où il tourne (miroir). Tout est décrit dans le repère de l'escalier par `layout()` : la liste des marches (contour, hauteur du dessus) et la trémie avec son côté d'arrivée.
- **Taille** : la largeur d'une volée (le rayon pour un colimaçon). Pas de longueur à régler : elle découle de la hauteur à monter et de la pente choisie (douce, normale, raide : marches de 30, 25 ou 21 cm de profondeur), avec des marches de 20 cm de haut au plus (14 marches pour 2,7 m).
- **La trémie** est un rectangle : toute l'emprise pour un droit, un U ou un colimaçon ; le palier et la seconde volée pour un L. Le garde-corps fait le tour, sauf du côté où l'on arrive.
- **La trémie perce vraiment les sols** (`plan/punch.ts`, décembre 2026) : sol de l'étage, son épaisseur et dalle du niveau de départ perdent leur matière dans le trou. Avant, quatre plans de coupe gommaient le trou à l'image ; il fallait un shader rien que pour ces dalles, elles ne se regroupaient avec rien, le soleil ne passait pas et un clic y touchait un sol invisible.
- **À l'étage** : l'épaisseur de dalle autour du trou et un garde-corps sur les trois côtés où l'on ne monte pas. Dans le plan de l'étage, la trémie de l'escalier du dessous est dessinée en pointillés barrés.
- **Limites** : pas de quart tournant à marches balancées (le L a un palier) ; un escalier posé contre un mur ou à cheval sur lui n'est pas corrigé ; le dernier niveau peut porter un escalier, qui monte alors de la hauteur d'un étage dans le vide.

## Sous-sols et niveau de la rue (24 décembre 2026, issue 24)

- Un niveau peut avoir une `elevation` **négative**. `floorViews` garde le rez-de-chaussée en premier (index 0, celui du plan racine), les autres triés par hauteur : **un sous-sol a donc un index supérieur à 0**. Pour montrer les niveaux dans l'ordre de l'ascenseur, passer par `byHeight` ; pour savoir quoi construire, par `shownFloors`.
- Le « + » de la barre des niveaux propose « Étage au-dessus » ou « Sous-sol ». Un sous-sol reprend les murs extérieurs seulement, avec une seule pièce (`addBasement`) : recopier les cloisons du dessus n'avait pas de sens.
- **« C'est le niveau de la rue »** (toucher le niveau actif pour ouvrir son petit menu) : une maison dessinée avec sa cave comme rez-de-chaussée se remet à la bonne hauteur (`setStreetLevel`). Appareils et vues enregistrées suivent.
- La pelouse se pose sous le niveau construit le plus bas, l'import Sweet Home 3D garde les niveaux sous zéro comme sous-sols.
