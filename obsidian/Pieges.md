---
tags: [journal, debug]
---

# Pièges

Journal des bugs et de leurs **causes réelles**. La note la plus rentable du coffre : plusieurs de ces erreurs sont revenues sous un autre déguisement.

## Familles récurrentes

### Le module périmé

Un symptôme « la fonctionnalité ne marche pas » alors que le code est bon.

Deux occurrences distinctes :

1. `/local/floorplan.js` — un ancien bundle Owlnest définissait **le même nom d'élément**. Un garde `customElements.get` transformait le conflit en **silence total**. Corrigé en détectant le bundle de production **par son contenu** (on le télécharge et on y cherche `customElements.define("ha-3d-floorplan"`), et non par son nom de fichier.
2. Vite servait une **transformation périmée** sous Windows : l'observateur de fichiers ratait des écritures. Prouvé en lisant `card._createOverlays.toString()` dans la console. Corrigé par `watch: { usePolling: true }` — **qui ne prend effet qu'au redémarrage du serveur**.

> [!tip] Réflexe
> Avant de chercher un bug logique, vérifier que la page exécute bien le code écrit. `constructor.OWLNEST_BUILD` est là pour ça.

### Deux retouches de shader sur la même matière

`cutaway.ts` fixait `customProgramCacheKey` à une valeur constante. Les murs bas, branchés ensuite sur les mêmes matières, avaient leur propre clé : la coupe passant après l'a écrasée, et three.js a resservi le programme compilé sans les murs bas. Shader modifié, image identique, aucune erreur. Désormais chaque retouche **ajoute** sa marque à la clé précédente au lieu de la remplacer. Diagnostic : lire le source du programme compilé (`gl.getShaderSource`) et y chercher l'injection.

### Le cache qui ment

Home Assistant sert ses **404** avec `Cache-Control: public, max-age=2678400` — trente et un jours.

Conséquence : qui se trompe une fois de chemin de modèle voit la carte échouer **pendant un mois après avoir corrigé**. Le navigateur répond depuis son cache sans jamais redemander au serveur. Rien ne le laisse deviner : le fichier est bien là, `curl` renvoie 200, et la carte affiche 404.

Diagnostic : `curl` réussit là où le navigateur échoue. Cet écart **est** la signature — il ne reste alors plus qu'à lire les en-têtes de la réponse 404.

Deux corrections, ensemble :

1. **Le message porte le code HTTP.** « Échec du chargement » ne distinguait pas chemin faux, accès refusé et serveur en panne, alors que la marche à suivre diffère à chaque fois.
2. **Une seconde tentative sur 404 seulement**, avec un paramètre que le cache ne connaît pas. Si elle réussit, le fichier existait et c'est le cache qui mentait. Si elle échoue, c'est l'erreur d'origine qui remonte : parler de cache égarerait.

Voir `src/model-errors.ts`. Le `Ctrl+Maj+R` **ne suffit pas** ici : le rechargement forcé couvre la page et ses ressources de chargement, pas un `fetch()` déclenché plus tard.

> [!warning] Le piège du piège
> Le même mécanisme frappe ailleurs : la carte elle-même reste en cache après une mise à jour HACS, d'où l'étape de rafraîchissement forcé du README. Voir [[Chantiers ouverts]].

### L'animation qui ne finit jamais

Signalement #3 : une ancre « groupe d'entités » avec **deux entrées ou plus** ouvre sa roue, les pastilles « grandissent depuis le centre » en boucle, et au mieux une seule reste visible.

Cause : `ClusterOverlay.update()` reconstruisait le menu entier, et il est appelé depuis `_updateOverlayStates()`, c'est-à-dire **à chaque poussee d'état de Home Assistant**. Chaque pastille naît en `scale(0)` puis grandit via `setTimeout(…, idx * 35)` : la reconstruction les renvoyait à zéro avant la fin.

> [!tip] Le détail qui désigne la cause
> « Avec deux entités ou plus ». La pastille d'indice 0 a un délai **nul** : elle réapparaît immédiatement, les suivantes jamais. Un bug qui dépend du **rang** dans une liste pointe un délai indexé, pas une erreur de rendu.

Correction : rafraîchir sur place (couleur, valeur, halo, étiquette) et ne reconstruire que si le **nombre** d'entrées change. `transform` et `opacity` ne sont plus touchés hors construction — ce sont eux qui portent l'animation.

Deux pièges dans la correction elle-même :

- L'icône ne peut pas s'écrire dans `el.innerHTML` : l'étiquette en est un enfant et serait effacée. D'où un nœud `content` dédié.
- Les gestionnaires de clic ne doivent plus **capturer** `item`, sinon un rafraîchissement laisserait un clic déclencher l'action précédente. Ils lisent `entry.item`, réécrit à chaque passage.

Vérifié par A/B dans `dev/anchors-harness.html`, qui subit 34 poussées d'état en 400 ms : **0/3 pastilles ouvertes avant correction, 3/3 après**.

> [!warning] Sélecteur trompeur
> Le banc cherchait `div[style*="border-radius:50%"]` et ne trouvait rien : le navigateur **normalise** l'attribut en `border-radius: 50%`, avec une espace. Lire `el.style.borderRadius`, jamais la chaîne de style.

### La donnée perdue en silence

Trois fois le même schéma : une liste blanche de champs qui n'a pas suivi l'ajout de nouveaux champs.

- `AnchorSnap` (annulation) était une liste blanche → **8 champs effacés** par un Ctrl+Z. Remplacé par une copie structurelle.
- `_enterEditMode` en oubliait **5** → perte à l'entrée en édition, puis écrasement à l'enregistrement.
- Corrigé et **vérifié par `audit_fields.py`**, qui contrôle les 5 sites de conversion.

### Le plan effacé par l'éditeur d'ancres

`buildSceneFromEditor` (scene.ts) reconstruit la scène champ par champ et **oubliait `plan`**. Premier enregistrement depuis l'éditeur d'ancres : le logement dessiné disparaissait du stockage. Même famille que plus haut. Il renumérotait aussi les ancres (`anchor_000`…) : l'ancre d'une lampe posée perdait son `plan_lamp_…`, et la carte en recréait une seconde, d'où deux lumières. Corrigé par `planId`, recopié aux cinq endroits (types, scene.ts dans les deux sens, model.ts deux fois, entrée en édition), et verrouillé par `scene.test.mjs`.

### L'enregistrement avalé

```ts
if (this._savePending) return;   // ← perd la modification
```

Deux sauvegardes rapprochées et la seconde disparaissait. Remplacé par une **boucle de coalescence** qui reconstruit la scène à chaque passe.

### Le retour anticipé qui casse la suite

Un `return` dans la boucle de `TAB_DEFS` sautait la création d'un volet ; `tabPanes.get('cards')!` levait, et **tous les onglets suivants disparaissaient**. Le volet est désormais toujours créé, même masqué.

> [!warning] Toujours revérifier les six onglets après avoir touché à `TAB_DEFS`.

## Bugs de géométrie

### La hauteur sur le mauvais axe

Filtre de détection écrit avec la hauteur sur Y. Le modèle est en **Z-up** → **zéro** porte trouvée. Voir [[Modele 3D]].

### La hauteur absolue au lieu de relative

Filtre de fenêtres testant `z > 60` alors que le sol du modèle est à `z ≈ -216` → **zéro** fenêtre. Une hauteur d'appui se mesure toujours **par rapport au point le plus bas**.

### La vignette qui rétrécissait au zoom

Deux causes cumulées : le modèle est en **centimètres** (une largeur « 1,1 m » était toujours écrêtée), et le ratio choisi était trop petit. Les tailles sont maintenant **relatives à l'envergure du modèle**.

### Le réglage qui n'apparaissait qu'après enregistrement

L'axe, le sens et l'amplitude étaient calculés **au moment du découpage**. Corrigé par le **nœud pivot** : voir [[Ouvrants]].

### La remise à zéro accrochée au mauvais objet

`removeWeatherParticles()` réinitialisait aussi le brouillard et l'éclairage. Or
elle sort immédiatement quand il n'y a pas de particules — et `fog`, `cloudy`,
`exceptional` et `lightning-only` n'en créent aucune. **On ne pouvait jamais
sortir de ces quatre météos** : le brouillard gardait leur densité, et la scène
restait sombre.

> [!note] Leçon
> Une remise à zéro appartient à l'état qu'elle restaure, jamais à la fonction
> qui se trouvait passer par là. `_resetAtmosphere()` vit maintenant avec
> l'atmosphère.

### Les facteurs qui se cumulent

`hemiLight.intensity *= 0.6` à chaque changement de météo, sans jamais repartir
de la valeur de base. Passer de la pluie au beau temps puis à la pluie
assombrissait la scène un peu plus à chaque cycle.

Les facteurs sont désormais des **assignations** depuis la configuration relue.
Vérifié sur douze changements consécutifs : six retours au repos, tous identiques.

### Le triangle vide au milieu d'un T

Dans l'éditeur de plan, un mur qui arrive au milieu d'un mur droit laissait un petit triangle sans mur, visible en 3D comme une encoche sur le dessus. Les deux morceaux du mur droit étaient coupés en biais vers le mur qui arrive, et ce mur s'arrêtait à leur bord : rien ne couvrait le centre. Corrigé en faisant passer chaque extrémité de mur par le coin lui-même (`footprint.ts`). Les tests de `footprint.test.mjs` sondent un petit cercle autour de chaque coin des quatre modèles de logement.

> [!warning] Sonder sur un bord ne prouve rien
> Le premier test sondait le coin lui-même : il tombe pile sur le bord de toutes les semelles, et `pointInPolygon` y répond au hasard. Sonder à côté, sur des angles qui évitent les bords.

### `project` borne sa position au segment

`project(p, a, b)` de `geometry.ts` renvoie un `t` **ramené entre 0 et 1**. Tester `t < 0` pour savoir si un point est « en face » d'un mur ne marche donc jamais. Pris au piège par l'aimant des meubles : un mur intérieur lointain passait pour le mur voisin et décalait le meuble. Calculer la position sans borne (`dot(p - a, direction)`) quand on veut savoir si on dépasse.

### La maison qui se construit figeait trois secondes

Deux fausses pistes (les ombres, puis le nombre d'objets) avant la vraie cause : **des shaders recompilés**. Les lampes s'allumaient pendant la construction, leur nombre changeait, tout se recompilait. Et `renderer.compile()` ne sert à rien si la matière a des plans de coupe : il **ignore `material.clippingPlanes`** et prépare un shader qui ne servira pas. Les trémies d'escalier en avaient. Voir [[Performance]].

> [!tip] Compter les shaders avant d'accuser le reste
> `renderer.info.programs.length` avant et après un gel dit tout de suite si c'est une compilation.

### Un sous-sol n'est pas le niveau 0

`floorViews(plan)[0]` est toujours le rez-de-chaussée, même avec une cave. Compter les niveaux par leur position dans la liste a donné « RDC : niveau -1 » à l'assistant qui lisait la maison. Voir [[Etages]].

### L'image dessinée qui garde son ancienne taille

Une étiquette qui s'élargissait gardait la valeur d'avant. Une `CanvasTexture` dont le dessin change de **taille** doit être jetée (`dispose()`) avant `needsUpdate` : sinon la carte graphique garde l'ancienne place et refuse la nouvelle en silence.

### Une image de travers sur un trapèze

La lumière d'une fenêtre sur le jardin est un trapèze. Interpoler les coordonnées sur deux triangles y dessine une cassure en diagonale. Passer les coordonnées multipliées par la largeur, et diviser dans le shader de fragment.

### Le trait pointillé de lumière au coin des pièces sombres

Les ombres sont dessinées avec les faces arrière. Au coin de deux murs, la face arrière est trop loin de l'arête et le soleil passe. Dessiner les deux faces fait pire : des points noirs partout. Corrigé en rapprochant les murs de 4 cm pendant le dessin des ombres (`TIGHT`).

> [!warning] Seules les grandes faces se rapprochent
> Rapprocher aussi les tranches a dessiné un trait sombre à chaque jonction de murs. Elles portent une marque à part (`EDGE`, 0,125), à lire avec un arrondi **vers le bas**.

### Deux styles du même nom

La carte et l'éditeur vivent dans la même page. Une barre appelée `.ow-mode` d'un côté a empilé les boutons de l'autre en bas d'un onglet. Un test (`ui/styles.test.mjs`) refuse maintenant qu'un nom soit habillé des deux côtés.

### Le jour qui revenait pendant une ambiance

`this._moods = new Moods(…)` : le constructeur allume déjà une première lampe, donc rafraîchit la carte, alors que `_moods` est **encore vide**. La garde « une ambiance tient le ciel » ne voyait rien et le soleil revenait, une fois sur deux. Lever le drapeau (`_moodSky`) **avant** de construire.

### La vue rendue trop tard

Fermer un mode lance un retour de caméra. Ouvrir le suivant aussitôt retenait la position **du moment**, pas celle où la caméra allait, et le retour en cours écrasait le nouveau cadrage. `_viewNow()` retient la destination.

### Le menu qui sortait de l'écran

Aligné à droite sur son bouton, un menu large dépassait à gauche sur un téléphone. Placer par rapport au bouton, puis **ramener dans la carte**.

### Une matière changée après coup perd les murs bas

Les murs bas sont branchés sur les matières au chargement. Une matière posée plus tard doit l'être aussi (`LowWalls.patch`), sinon son objet reste debout tout seul quand les murs descendent.

### Tout enfant d'un étage est une pièce de la maison

La construction fait apparaître les enfants d'un étage un par un. Une aide (volet, neige, écran) ajoutée là s'est mise à tomber du ciel. Marquer `userData.owlnestHelper`.

### L'état lu pile sur une frontière

À l'instant exact où un état change, un arrondi donnait l'ancien : la phrase annonçait 60 % quand la lampe passait à 80. Lire l'état **du moment montré**, pas celui recalculé depuis l'heure.

### Des couleurs sombres qui prennent celle de la brume

Voir [[La lumiere du jour]].

### La brume vient après le rendu des couleurs

Dans three.js, `fog_fragment` suit `tonemapping_fragment` et `colorspace_fragment` : quand on dessine droit à l'écran, une brume s'affiche **telle qu'on la donne**. Une correction fondée sur l'inverse a tenu deux mois. Ce qui a tranché : lire la couleur d'un pixel et la comparer au calcul, plutôt que régler à l'œil.

### Une réponse collée, et rien ne se passe

Un mur en biais et un espace que la réponse ne nomme pas : `findIndex` rendait -1, et `rooms[-1]` faisait planter `planFromBrief`. L'appel partait d'un `setTimeout`, donc personne n'attrapait l'erreur et l'écran restait muet. Tout ce qui part d'un minuteur doit dire lui-même qu'il a échoué. Un premier test, sans mur en biais, passait déjà avant la correction : toujours vérifier qu'un test échoue sans elle.

### Le bouton caché sous la barre d'outils

Deux boutons de plus dans la barre, et la bulle du bas glissait dessous entre 640 et 1060 px, donc sur une tablette murale. Les modules du milieu passent maintenant au-dessus de ceux des coins dès qu'ils les toucheraient (`fit()` dans `card/hud.ts`) : on mesure, on ne devine plus un seuil. Un essai parcourt huit largeurs et trois dispositions.

## Bugs de sémantique

### Le capteur qui laissait la porte béante

`describeEntity('sensor.x').isOn` répond `() => true`. Correct pour un badge, désastreux pour un ouvrant. Voir [[Descripteurs]].

### Le déclencheur numérique sur attribut qui ne partait jamais

L'instantané ne gardait que la **chaîne d'état**, pas les attributs. Un seuil sur attribut ne pouvait donc jamais détecter de franchissement. Corrigé par `_prevNum` indexé par `entité|attribut`. **Attrapé par les tests avant livraison** — le seul de la liste.

## Bugs d'interface

### Le sélecteur derrière la fenêtre modale

Un `<dialog>` ouvert avec `showModal()` vit dans le **top layer** du navigateur : aucun `z-index` ne passe devant, et le reste de la page devient inerte. Le sélecteur d'entités est donc devenu lui-même une modale — deux modales s'empilent correctement.

### Les listes déroulantes illisibles

Une popup `<select>` native se dessine avec les couleurs du **système**, pas celles du `<select>`. Texte clair sur fond blanc. Corrigé par `color-scheme: dark` **plus** des styles sur chaque `<option>`, pour les navigateurs qui ignorent le premier.

### Le bandeau qui ne se cachait pas

`hidden = true` sur un élément stylé en ligne avec `display:flex` ne fait rien : le style en ligne l'emporte. Le bandeau de la démo restait par-dessus l'éditeur. Masquer par `style.display`. Voir [[Interface]].

### Le menu visible mais incliquable

Le calque `overlayContainer` est en `pointer-events:none` pour laisser passer les gestes vers la scène ; **chaque élément cliquable posé dedans doit remettre `pointer-events:auto`**. Le menu des [[Vues des murs]] l'avait oublié : il s'affichait, les clics traversaient. Même oubli sur l'écran de choix de scène (`_showSetupOverlay`). Mon banc ne l'avait pas vu parce qu'il cliquait avec `element.click()`, qui ignore `pointer-events` : **tester un menu avec `page.mouse.click` aux coordonnées de l'élément.**

### Une expression régulière qui empêche la carte de s'ouvrir

Safari avant 16.4 ne connaît pas `(?<=…)`. Ce n'est pas la recherche qui échoue, c'est **le fichier entier** qui ne se lit plus : carte blanche sur un iPad un peu ancien. Jamais de regard en arrière dans `src/` ni `demo/`.

## Outillage

### `npm run dev:ha -- --restore` lançait le mode dev

**PowerShell consomme le `--`.** Preuve : `npm warn Unknown cli config "--restore"`. Corrigé par des scripts npm dédiés.

### Rien n'était typé

`npm run dev` ne faisait rien (pas d'`index.html`) et **rien ne vérifiait les types** — esbuild les supprime sans les lire. `tsc --noEmit` a trouvé 3 erreurs dans 10 735 lignes au premier passage. Voir [[Tests]].

## Mes propres erreurs de méthode

À relire avant d'accuser le code.

- Dispatcher `mousedown`/`mouseup` là où le code écoute `click`.
- Cliquer un menu avec `element.click()` : il passe à travers `pointer-events:none`, donc le banc valide un menu que la souris ne peut pas atteindre.
- Placer une ancre **derrière la caméra** dans un banc, puis conclure à un bug de rendu.
- Lire `leaf.parent` en croyant tenir le nœud pivot, alors que `leaf` **était** le pivot → un test rouge sur du code juste.
- Conclure « modèle fusionné inexploitable » sur la foi d'**un nom de nœud unique**, sans regarder le contenu. La plus coûteuse : elle a failli faire renoncer aux [[Ouvrants]].
- Écrire un essai qui clique le premier `[data-floor="0"]` venu : c'était un bouton caché de la carte, pas celui de l'éditeur. Toujours partir du conteneur.
- Tester avec le banc **resté en mode édition**, où `set hass` saute volontairement l'évaluation des [[Regles]] — et en déduire que le moteur ne fonctionnait pas.

- Regarder une image de la démo et y voir une porte ouverte : le trou sombre était là avant. Le vantail visé n'existait pas (`leafName(id, 0)`, alors que les vantaux commencent à 1). **Mesurer l'angle avant et après.**
- Piloter la page avant que la visite ait démarré : elle a refermé l'éditeur. Le banc avait tort, mais un visiteur pressé aurait eu le même problème.
- Créer un fichier de test sans regarder s'il existait : il a remplacé l'ancien. **Le nombre de tests doit monter, jamais baisser.**
- Croire à un plantage quand un essai attendait la mauvaise page jusqu'à être coupé.

> [!note] Règle tirée de tout ça
> Quand un test échoue, suspecter le test avant le code. Quand l'utilisateur signale un bug, **mesurer** avant de supposer : lire la scène du backend en WebSocket a résolu trois signalements distincts en distinguant un bug d'enregistrement d'un bug de rendu.
