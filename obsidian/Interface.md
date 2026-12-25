---
tags: [fonctionnalite, interface]
---

# Interface

Refonte d'octobre 2026, demandée par Esteban : « plus friendly », modulaire, dans le style de l'éditeur de plan, avec un plein écran pour éditer et des tutoriels partout. Maquette validée avant le code (artefact « Owlnest, nouvelle interface »).

## Les briques

- `src/ui/icons.ts` : **toutes** les icônes, au trait (grille 24, trait 1,8). Plus d'emojis dans l'interface, sauf les icônes personnalisées du YAML (`ui.icons`), affichées en texte.
- `src/ui/theme.ts` : les quatre thèmes (Nuit, Papier, Verre, Home Assistant), l'accent, les préférences `UiPrefs` et la feuille de styles commune (préfixe `ow-`, injectée une fois dans la carte).
- `src/ui/tour.ts` : les visites guidées. Un projecteur, une bulle, une animation **en CSS seulement** par geste (`orbit`, `tap`, `walls`, `views`, `layout`, `full`, `add`, `rule`, `plan`, `door`, `sun`, `gear`). Respecte `prefers-reduced-motion`.
- `src/card/hud.ts` : les modules hors édition (outils, vues enregistrées, météo et état), leurs six emplacements et le panneau « Personnaliser ».
- `src/ui/editor-styles.ts` : la coquille de l'éditeur (barre d'onglets, panneau ancré à droite).

## La carte, hors édition

Trois modules dans six emplacements (`tl tc tr bl bc br`) : **Outils** (murs, recentrer, plein écran, verrou, aide, personnaliser, modifier), **Pièces et vues** et **Météo et état** (lampes allumées, météo de `weather_entity`).

**Pièces et vues** (10 octobre 2026) : une seule barre pour aller quelque part, dans l'ordre étages, « Maison » et les pièces du plan, un séparateur, puis les vues enregistrées (icône caméra). Avant, les vues avaient leur propre module en bas au centre et les deux barres se confondaient. Le réglage « Vues enregistrées » les masque dans la barre. Une place enregistrée pour l'ancien module Vues est oubliée (`uiPrefs`). Une vue choisie éteint toutes les puces de pièce, « Maison » comprise. La bulle de bienvenue se pose dans une place libre (en bas au centre d'abord) pour ne plus recouvrir la barre. Les outils peuvent s'effacer au repos (réglage, activé par défaut comme avant).

Les préférences (thème, accent, emplacements, modules affichés) vont dans **`scene.settings.ui`** : elles suivent la carte d'un appareil à l'autre et passent par l'enregistrement normal de la scène (le backend accepte un dict libre).

Le plein écran a des **raisons** (`_fsReasons` : `user`, `plan`, `edit`) : il dure tant qu'il en reste une. Passer du plan à l'éditeur ajoute la nouvelle raison **avant** de retirer l'ancienne, sinon la carte clignote hors du plein écran. Échap quitte le plein écran demandé par l'utilisateur.

## L'éditeur

Onglets en haut : **Plan · Appareils · Ouvrants · Règles · Caméra · Ambiance · Réglages** (`editorTabs()` dans `edit-panel.ts`, partagé avec l'éditeur de plan, qui affiche les mêmes onglets). Ce qui a bougé depuis l'ancien inspecteur :

| Avant | Maintenant |
| --- | --- |
| Rail d'icônes à gauche du panneau | Onglets dans la barre du haut |
| Panneau flottant de 264 px | Panneau ancré à droite, 340 px ; la 3D se décale (`_viewShift` négatif) |
| Barre du bas : outil, annuler, vues, Terminé, raccourcis | Annuler, aide, Terminé en haut ; raccourcis dans le menu d'aide |
| Onglet Caméra (vues dans un coin du panneau) | **Caméra** : vues enregistrées ; aller, renommer, remplacer par la vue actuelle, monter, masquer, supprimer en deux temps |
| Onglet Config | **Réglages** |
| Onglet Météo | **Ambiance** |
| Liste plate d'ancres, nom technique | **Appareils** groupés par pièce (registre HA), état en clair, recherche |
| « + Ajouter » dans l'en-tête | Choisir · Orienter · Retirer · **Ajouter**, juste au-dessus de la liste |

Sur une carte de moins de 760 px, le panneau passe par-dessus la 3D et s'ouvre par un bouton « Panneau ». Sur une carte de moins de 900 px, « Modifier » propose d'abord le plein écran (« Ne plus me demander » retient le choix).

**Ouvrants** : la fenêtre flottante avec l'arborescence brute du modèle est devenue une fiche dans le panneau, dans l'ordre de ce qu'on fait : relier le capteur (un grand bouton, plus d'identifiant à taper), **Essayer** (le curseur qui fait bouger l'ouvrant), puis le mouvement (tuiles Pivote, Coulisse, Se déroule, Animation, et boutons côte à côte au lieu des listes déroulantes). Couleurs et « Ce qui bouge » (l'arborescence, les pièces qui suivent) sont repliés. Toute la logique d'avant est gardée : réglages appliqués en direct, Annuler qui revient à l'état d'origine (ou retire un ouvrant tout neuf), enregistrement différé de 600 ms.

Le contenu repris tel quel de l'ancien inspecteur (fiches des appareils, liste des règles, Ambiance, Réglages, arborescence des ouvrants) était écrit en 9 à 11 px : il est agrandi d'un bloc par `zoom: 1.18` (`.ow-legacy`) plutôt que réécrit. **À reprendre au fil de l'eau**, fiche par fiche.

## Tutoriels

- Carte : invitation discrète au premier lancement (ou bouton « Visite guidée » dans l'accueil de la démo), puis le bouton d'aide des outils.
- Éditeur : invitation au premier passage, puis le menu d'aide (visite de l'onglet, raccourcis clavier).
- Éditeur de plan : bouton d'aide dans sa barre.

Mémoire par appareil : `owlnest_tour_seen`, `owlnest_tour_editor_seen`.

## Fiches refaites (nuit du 9 au 10 octobre)

- **Appareil** : en-tête fixe (retour, icône, nom), cartes « Ce que c'est » (type en boutons, grand bouton de choix d'appareil, nom), « Apparence » (icône, couleur, vignette, précision en exemples « 18 / 17,6 / 17,58 »), « Lumière » (intensité, tuiles Ambiante / Spot / Rayon, orientation), « Au toucher », « Visibilité » repliée, Dupliquer / Retirer.
- **Règle** : dans le panneau, élargi à 470 px le temps de l'édition (la 3D se recentre), avec le même pied que les autres fiches. La liste des règles a un interrupteur par règle.
- **Ambiance et Réglages** : sections en cartes, libellés en 12 px, champs et boutons au nouveau style. Plus de zoom.
- **État en direct** : `entities/live.ts`. La carte publie chaque `hass`, les écrans ouverts s'abonnent (fiche d'ouvrant, listes, sélecteur d'entités) au plus toutes les 300 à 500 ms.

## La carte (nuit du 9 au 10 octobre)

- **Module Pièces** : un bouton par pièce du plan (de la plus grande à la plus petite, homonymes numérotés), avec le nombre de lampes allumées. La caméra vole au-dessus (`plan/room-views.ts`, testé). Défaut : en haut à gauche ; l'état passe en haut à droite.
- **Noms des pastilles** : au toucher, et en permanence au choix (`.ow-names .ow-pin-label`). Les emplacements à relier de la démo gardent leur « + » et leur nom (`AnchorOverlay.setGlyph`).
- **Profondeur** : pastilles plus petites et plus pâles au fond.
- **Double toucher** sur une pièce de la 3D : la caméra y va. La pièce se trouve en coupant le rayon de la caméra avec le sol (`_modelBox.min.y`), sans lancer de rayon sur les objets.
- **Panneau de la pièce** : ouvert quand une pièce est montrée. Appareils dont la pastille tombe dans le contour, interrupteur pour ceux qui se basculent, « Tout éteindre ». **Décision** : commander une lampe depuis la carte reste dans l'esprit d'Owlnest (la pastille le faisait déjà) ; ce sont les *règles* qui ne pilotent que la vue.
- **Premiers pas** : `SetupStep` dans `edit-panel.ts`, étapes lues sur la scène par la carte (`_setupSteps`).
- **Carte étroite** : `.ow-ui` est un conteneur ; deux modules face à face se partagent la ligne, l'état se réduit sous 640 px, les vues du bas montent au-dessus des coins.
- **Valeurs des capteurs** (`entities/format.ts`, testé) : précision réglée sur l'appareil dans Owlnest, sinon celle de Home Assistant (`hass.entities[id].display_precision`, présent dès le premier affichage, sinon le registre lu par Owlnest), sinon un arrondi lisible (1 décimale, 0 au-delà de 100, 2 sous 1) ; virgule française. Utilisé par les pastilles, le panneau de pièce, les badges d'action et la liste des appareils de l'éditeur.
- **Pastilles au thème** : `overlay.ts` lit `--ow-chrome`, `--ow-line`, `--ow-text` (avec un repli sombre si la carte n'a pas encore posé ses variables).
- **Poser les appareils de chaque pièce** (menu « … » de la liste, ou la liste vide) : `matchRooms` (nom ou alias, sans accents ni majuscules), `placeable` (lampes, prises, volets, climat, médias, serrures, capteurs de porte, fenêtre, mouvement, fumée, fuite, température, humidité, CO₂, luminosité ; jamais batterie ni signal), `spreadPoints` (grille dans le contour, à 50 cm des murs). Lampes à 35 cm sous le plafond, capteurs à 1,40 m. `AnchorEditor.addMany` : une seule annulation. Essayé le 10 octobre sur la vraie maison (rejouée en lecture seule) : 25 appareils proposés, dont 4 interrupteurs Adaptive Lighting par pièce et deux fois la même télé. Depuis : un appareil « service » (`entry_type: service`, intégrations logicielles) est ignoré, et `onePerDevice` ne garde qu'une entité par appareil et par domaine (les capteurs départagés par `device_class` : température et humidité d'un même boîtier restent deux). Résultat : 20 appareils, tous physiques. Sur un logement à étages, la pose vise l'étage regardé.

## Langue

Tout le français est au **« tu »** depuis le 9 octobre 2026, et chaque texte a son anglais. Un nouveau texte s'ajoute dans les deux langues (`i18n.test.mjs` vérifie que les clés correspondent).

## Pièges rencontrés

- Un script Python passé par un heredoc dans l'outil Bash perd ses barres obliques d'échappement : trois traductions cassées d'un coup. Écrire ces scripts dans un fichier.

- Un élément posé dans `overlayContainer` doit remettre `pointer-events:auto` (voir [[Pieges]]). Les classes `ow-surface`, `ow-sheet`, `ow-scrim`, `ow-menu`, `ow-pill` le font.
- Un `display:flex` écrit en ligne l'emporte sur l'attribut `hidden` : pour masquer un élément stylé en ligne, passer par `style.display`.
- Le banc de la démo levait une erreur sans `code: 'not_found'` : la carte la prenait pour une intégration en panne. Corrigé dans `dev/demo-harness.html`.

## Reste à faire

- La simulation météo de l'onglet Ambiance garde son ancien style, agrandi (`zoom: 1.15`), avec des icônes au trait.

## Un sujet, un endroit (13 octobre 2026)

Retour d'Esteban après une journée d'ajouts : « il y a des options partout, l'utilisateur va se perdre ». L'apparence de la maison se réglait à trois endroits (bulle du plan, onglet Ambiance, onglet Réglages). Rangement retenu, une question par endroit :

- **Plan : la forme.** Murs, pièces, portes, hauteur et épaisseur des murs, image à calquer. Plus aucune option d'apparence, sauf la couleur d'une pièce quand on la sélectionne. Le plan garde sa bulle flottante et sa barre sur la moitié gauche : le panneau ancré à droite, essayé le même jour, a été retiré à sa demande.
- **Apparence** (l'ancien onglet Ambiance, renommé) : tout ce qui se voit. En haut, six **styles tout faits** (Enduit clair, Brique, Bois, Pierre, Moderne, Sombre) : un clic règle façade, soubassement, toit, jardin et couleur du sol. En dessous, trois groupes repliés par défaut : Maison, Terrain, Ciel et lumière (ciel, intensités, ombres, puis soleil, météo et simulation).
- **Réglages : la technique.** Scène, Caméra et pastilles, Performance, Langue. Rien de visuel.

Dans le code : `_buildConfigTab(container, look)` dans `card/edit-panel.ts` construit les deux onglets avec les mêmes contrôles ; `HOUSE_STYLES` porte les styles ; `getPlanLook` / `setPlanLook` lisent et écrivent l'apparence sur le plan (façade et toit restent des données du plan, valables pour tous les niveaux), le reste est dans `rendering`. Sans plan (modèle importé), les styles et le groupe Maison n'apparaissent pas.

Leçon : « tout mettre dans le plan » avait été demandé le matin et c'est ce qui a surchargé le plan. Dessiner et décorer sont deux moments différents. Avant d'ajouter un réglage, se demander s'il mérite d'être visible, ou s'il peut être couvert par un style tout fait.

## Simple d'abord (25 décembre 2026)

Retour d'Esteban : « des options un peu partout », il veut du « plug and play », assisté, avec un mode expert. Et : « tu as pris mon cas comme un cas de figure générique ». Mesuré avant : 9 onglets, 68 commandes dans Apparence.

- **L'accueil de « Modifier »** (`src/card/edit-home.ts`) : Murs et pièces, Meubles, Appareils, Apparence, puis IA. Pas d'onglets ; chaque écran a une flèche de retour, l'éditeur de plan aussi (`onHome`).
- **Une pièce touchée** (dans la 3D ou la liste) : la meubler, y ajouter un appareil, changer son nom et ses couleurs. `AnchorEditor.onEmptyTap` distingue la touche du geste qui tourne la maison (6 px). La pièce reste éclairée sans redessin continu (`RoomMarks.hold`).
- **« Afficher toutes les options »** : `settings.show_all`. Sans choix, `showsAll` le déduit : règles, effets, vues enregistrées ou porte reliée à un capteur. Il ne va pas dans `settings.ui`, que « Réinitialiser » efface et dont la présence coche un premier pas.
- **Sans appareil, on n'en parle pas** : `hasDevices` s'appuie sur `placeable`. Soleil, personnes et météo ne comptent pas.
- Apparence passe de 68 à 43 commandes (dont 6 styles et les pastilles de couleur).
- **Essayer sur trois maisons** : sans appareil, avec deux lampes, très équipée. Celle d'Esteban n'est pas le cas général.
- Un meuble ajouté arrive au milieu de ce que rien ne couvre (`clear`), donc de la pièce choisie. Avant, le calcul du cadrage et celui de la pose différaient.
- Téléphone : l'accueil et les fiches du plan se mettent en bas, la maison se cadre au-dessus.

## Noël sans mode à part (25 décembre 2026)

Retour d'Esteban : « j'ai rien compris », le sapin « on peut pas le mettre partout », et tout le monde n'a pas de prise de Noël. Mesuré avant : le sapin n'acceptait le point touché que sur 0 à 9 % du rez-de-chaussée, jamais dehors.

- **Le sapin est un meuble** du catalogue (`p_christmas_tree`, forme dans `src/season/tree.ts`) : tous les gestes des meubles, jardin compris. `glows` dans le catalogue : il se relie comme une lampe (`linkable`) sans compter comme un éclairage. Un grand reste au sol, un petit va sur une table.
- **Guirlandes, couronne, bonhomme, neige** : quatre interrupteurs dans Apparence (`settings.christmas`). Plus de dates : ce qui est coché se voit.
- **La neige choisie** passe par `Environment.alwaysSnow`, qui garde à côté ce que dit la météo. Coupée pendant qu'on dessine le plan.
- Les ampoules sont des `THREE.Points` du modèle ; `Christmas` leur prête sa matière animée et la reprend. Sans `raycast` neutre, des points arrêtent un clic à un mètre à la ronde.
- La prise n'est proposée que si la maison a des appareils ; celle des guirlandes, seulement avec toutes les options.

« Règles » s'appelle « Réactions », avec des idées prêtes : voir [[Regles]]. Le menu Explorer ne montre que ce qui marche dans la maison : voir [[Explorer la maison]].

**Une couleur par famille** (`src/ui/hues.ts`), demandée par Esteban : « tous les menus se ressemblent ». Maison ambre, appareils vert, apparence rose, temps indigo, IA violet, technique gris. Elle ne porte que l'icône, mêlée à 18 % de la couleur du texte pour rester lisible sur les thèmes clairs. Le bleu reste celui des boutons et du choix en cours. La liste de « Modifier » et les onglets suivent le même ordre, famille par famille (`homeRows`, `editorTabs`). Dans le plan : ambre pour les murs, turquoise pour ce qui les perce, rose pour les meubles.

**« Scène » n'existe plus dans les textes** : ce sont « Mes maisons », avec un menu à trois points au lieu de cinq signes. Ouvrants et Effets disparaissent sans appareil.

**La barre du bas a des noms** : Explorer, Parler, Murs, Modifier, Plus. Neuf icônes muettes ne se devinaient pas, et neuf icônes nommées ne tiennent pas sur un téléphone. Le reste (`more` sur `DockButton`) est dans « Plus ». Une vue verrouillée remet son bouton « Débloquer » dans la barre, sinon personne ne saurait pourquoi la maison ne bouge plus. Barre : 288 px de large, 56 de haut, à toutes les tailles.
