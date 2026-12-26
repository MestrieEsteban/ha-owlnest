# Owlnest — guide complet

🇬🇧 [English version](guide.md) · ← [Retour au README](../README-FR.md)

- [Créer sa maison](#créer-sa-maison)
- [Dessiner sa maison](#dessiner-sa-maison)
- [Étages et escaliers](#étages-et-escaliers)
- [Apparence](#apparence)
- [Importer votre plan](#importer-votre-plan)
- [Explorer sa maison](#explorer-sa-maison)
- [Navigation dans la scène](#navigation-dans-la-scène)
- [Ancres](#ancres)
- [Ouvrants](#ouvrants)
- [Effets](#effets)
- [Vues caméra](#vues-caméra)
- [Réactions](#réactions)
- [Environnement](#environnement)
- [Rendu et apparence](#rendu-et-apparence)
- [Raccourcis clavier (mode édition)](#raccourcis-clavier-mode-édition)
- [Configuration YAML complète](#configuration-yaml-complète)

---

## Créer sa maison

Cliquez sur **Créer ma maison** sur la carte, ou sur **Créer ma maison** dans l'éditeur de plan. La maison se construit sous vos yeux en 3D, meublée, avec vos vraies lampes et vos appareils déjà dans les bonnes pièces. À vous de choisir le point de départ :

- **Depuis mes pièces** : Owlnest reprend les pièces de votre Home Assistant, leurs étages et leurs lampes. Il ne connaît pas leurs tailles : donnez la surface du logement, ou une seule mesure, et tout suit.
- **La décrire** : « Un T3 de 70 m² avec cuisine ouverte, deux chambres, une salle de bain et un balcon ». Owlnest comprend et dessine lui-même, sans aucune IA et sans rien envoyer. **Autre disposition** montre une autre disposition.
- **Depuis une photo** (**J'ai une photo du plan** tant qu'aucune IA n'est reliée) : un plan, un scan, une capture d'écran ou un croquis à la main. Il faut une IA pour la lire : celle reliée à votre Home Assistant (Google Gemini, Claude, ChatGPT, Ollama), ou celle que vous utilisez déjà, par copier-coller. Un compte gratuit suffit alors.
- **Utiliser une IA** : par copier-coller, ou en parlant à la vôtre pendant que la maison apparaît sur la carte. Voir plus bas.
- **Modèles et page blanche** : partez d'un studio, d'un T2, d'un T3 ou d'une maison et poussez les murs, ou tracez tout vous-même.
- **Coller un lien** : une maison dessinée dans la [démo en ligne](https://mestrieesteban.github.io/ha-owlnest/?lang=fr), ou partagée par quelqu'un. Collez-le là où vous décririez votre maison.

Vérifiez ensuite une mesure : changez la largeur d'une seule pièce, toute la maison suit. Vous pouvez aussi demander un changement en quelques mots (« ajoute un bureau », « 90 m² », « sans garage »). Rien n'est enregistré avant **Garder**, et tout reste modifiable ensuite. Pour une première maison, la carte montre alors **Modifier ma maison** : murs, meubles, appareils et apparence.

### Vos appareils viennent avec

Owlnest regarde dans quelle pièce Home Assistant range chaque appareil, et le pose là où vous iriez le chercher : la télé sur son meuble, la machine à café dans la cuisine, un volet devant sa fenêtre, les températures dans leurs pièces. Une porte ou une fenêtre qui a un capteur est reliée à lui : elle s'ouvre en 3D quand elle s'ouvre en vrai. Décochez **Mes appareils** pour commencer avec les lampes seules.

Les machines que Home Assistant connaît sont dessinées avec le reste : un radiateur dans chaque pièce chauffée, sous la fenêtre s'il y a la place, le lave-linge et le sèche-linge, la télé de la chambre, la cheminée, l'aquarium.

Si des appareils sont déjà posés dans votre maison, ils suivent leur pièce quand vous la redessinez ou demandez un changement. Vos vues enregistrées et vos capteurs de porte aussi.

### Partager sa maison

Dans le plan, ouvrez **Mon logement**, puis **Partager ma maison**. Toute votre maison tient dans un lien : n'importe qui peut l'ouvrir en 3D dans un navigateur, sans rien installer, ou le coller dans sa propre carte.

Le lien contient les murs, les meubles et les noms des pièces. Rien de Home Assistant n'y est : aucun appareil, aucun réglage, pas de photo du plan. La maison est écrite après le `#` de l'adresse, une partie que les navigateurs n'envoient jamais au site.

### Se servir d'une IA

Touchez le crayon, puis **IA** : vous y trouvez **Ce que tu peux demander**, avec une phrase prête à toucher pour chaque chose, et quatre façons de faire, chacune avec ses étapes en images. Ce qui est déjà en place porte la mention **Fait**.

**Rien ne vous oblige à ouvrir votre maison sur internet.** Tout dépend de qui appelle qui :

| Façon de faire | Maison joignable d'internet ? | Pour qui |
|---|---|---|
| Copier-coller avec Claude, ChatGPT ou Gemini | Non | Tout le monde, même avec un compte gratuit |
| IA reliée à Home Assistant (Gemini, Claude, ChatGPT, Ollama) | Non : c'est Home Assistant qui l'appelle | Tout faire depuis la carte : dessiner, créer des automatisations, poser des questions |
| Outil installé sur votre ordinateur, comme Codex ou Claude Code | Non : l'ordinateur parle à Home Assistant sur votre réseau | Ceux qui les utilisent déjà |
| Application ou site de Claude ou ChatGPT, en direct | Oui, en https | Parler à l'IA et voir la maison changer |

**Le plus simple, sans rien ouvrir :** dans l'onglet **IA**, choisissez **Dessiner depuis une photo**, ou **Modifier ma maison** pour écrire ce qui doit changer. Si aucune IA n'est reliée, la carte propose deux choix :

- **Relier une IA, une seule fois.** Créez une clé sur le site de Google Gemini (il a une offre gratuite), de Claude ou de ChatGPT, puis ajoutez-la à Home Assistant. La carte s'en aperçoit toute seule et continue avec votre photo. Ensuite, tout se passe sur la carte.
- **Copier-coller pour cette fois.** Touchez ChatGPT, Claude ou Gemini : le texte est copié et le site s'ouvre. Ajoutez la photo, envoyez, puis collez la réponse sur la carte. **Copier la photo** évite de la chercher à nouveau, si votre Home Assistant s'ouvre en https.

Dans tous les cas, sauf avec une IA qui tourne chez vous comme Ollama, la photo et la description partent chez le fournisseur de l'IA. C'est l'accès à votre Home Assistant qui reste fermé.

### Parler en direct à Claude ou à ChatGPT

Votre assistant peut dessiner la maison, la modifier et placer vos lampes, grâce au serveur MCP intégré à Home Assistant. Aucune clé à acheter. Dans l'onglet **IA**, ouvrez **J'ai un abonnement Claude ou ChatGPT** : les étapes déjà en place portent la mention **Fait**.

1. **Rendez votre maison joignable.** Leurs applications répondent depuis internet, même celle de Claude sur ordinateur : Home Assistant a besoin d'une adresse en https qui marche de l'extérieur, avec Home Assistant Cloud ou votre propre nom de domaine.
2. **Ajoutez le serveur MCP** dans **Paramètres → Appareils et services → Ajouter une intégration → Model Context Protocol Server**. S'il demande quoi partager, choisissez **Owlnest**. Si vous l'avez déjà, la carte vous dit quand Owlnest y manque, et **Ajouter Owlnest** l'y met sans rien changer d'autre (Home Assistant 2026.10 ou plus récent ; avant, supprimez le serveur puis ajoutez-le à nouveau).
3. **Reliez le vôtre.** Dans les réglages de Claude ou de ChatGPT, ajoutez un connecteur personnalisé avec l'adresse affichée sur la carte (`https://votre-adresse/api/mcp`), puis connectez-vous à Home Assistant avec un compte administrateur.
4. **Parlez-lui, avec votre photo** : « Voici le plan de ma maison. Dessine-la dans Owlnest. »

<details>
<summary>Sans internet, avec un outil sur votre ordinateur</summary>

L'onglet **IA → J'utilise Claude Code ou Codex** prépare la ligne à copier, avec la bonne adresse.

Faites l'étape 2, puis donnez à l'outil l'adresse locale de Home Assistant. L'ordinateur doit être sur le même réseau.

- **Codex** : `codex mcp add homeassistant --url http://homeassistant.local:8123/api/mcp`, puis connectez-vous dans la page qui s'ouvre.
- **Claude Code** refuse de se connecter par cette page sur une adresse en http. Créez un jeton d'accès longue durée dans votre profil Home Assistant, puis : `claude mcp add --transport http homeassistant http://homeassistant.local:8123/api/mcp --header "Authorization: Bearer VOTRE_JETON"`

Ce jeton donne les mêmes droits que votre compte : ne le partagez pas, et supprimez-le quand vous n'en avez plus besoin.

</details>

Ce qu'il dessine n'est qu'une proposition : elle apparaît sur votre carte, et vous la gardez ou non. Il ne modifie jamais tout seul une maison enregistrée.

> Le serveur MCP permet aussi à l'assistant d'utiliser ce que vous exposez à Assist dans Home Assistant. Choisissez ce que vous partagez dans **Paramètres → Assistants vocaux → Exposer**.

---

## Dessiner sa maison

<p align="center">
  <img src="../assets/draw.gif" alt="Partir d'un modèle, ajouter une fenêtre et pousser un mur pendant que la 3D suit" width="700" />
</p>

Cliquez sur **Dessiner mon logement** sur la carte, ou touchez le crayon puis **Murs et pièces**. Le plan est à gauche, la 3D à droite ; **Plan**, **Plan + 3D** et **3D** passent de l'un à l'autre.

- **Pour commencer** : une page blanche, un modèle (studio, une ou deux chambres, maison, meublés), ou **Depuis une image** : chargez un plan ou une photo, réglez son échelle en mesurant une longueur connue, et dessinez par-dessus.
- **Pièce** (R) : tirez un rectangle. **Mur** (M) : cliquez point après point, tapez une longueur au clavier si besoin, refermez sur un coin pour finir. **Limite** (L) : une ligne invisible qui sépare un espace ouvert en deux pièces (une cuisine ouverte et un salon).
- **Porte** (P), **Fenêtre** (F), **Baie** (B), **Passage** (O) : cliquez sur un mur. Faites-les glisser le long du mur ; inversez le côté des gonds ou le sens d'ouverture dans leur bulle.
- **Meubler** une pièce d'un clic : sélectionnez-la et choisissez **Meubler la pièce**, ou **Meubler toutes les pièces** dans **Mon logement**. Les portes restent dégagées et l'on peut circuler. **Autre disposition** essaie autre chose.
- **Meubles** (N) : plus de 200 meubles, rangés par pièce. Glissez-en un sur le plan ; il s'aimante aux murs et aux coins, et un petit objet posé sur une table reste dessus (Alt pour le placer librement). **Mes meubles** accueille vos propres fichiers GLB ou OBJ. Une lampe peut être reliée à une lumière de Home Assistant : son abat-jour s'allume avec elle.
- **Sélection** (V) : faites glisser un mur, un coin, une porte ou un meuble. Une pièce isolée se déplace d'un bloc. Double-cliquez sur une pièce pour la renommer, clic droit pour plus de choix. **Gomme** (E) efface ce que vous touchez.
- Sélectionnez une pièce pour régler son sol (uni, parquet, carrelage, béton, moquette), sa couleur et celle de ses murs.
- **Mon logement**, sans rien de sélectionné : hauteur et épaisseur des murs, image à décalquer et import Sweet Home 3D.

Tout est enregistré au fur et à mesure ; **Ctrl+Z** et **Ctrl+Y** annulent et rétablissent.

> Nommez vos pièces comme vos pièces de Home Assistant : dans **Appareils**, **Poser les appareils de chaque pièce** place alors les lampes, capteurs et prises de chaque pièce dans la pièce du plan du même nom.

### Volets, stores et rideaux

Un volet, un store ou un rideau de Home Assistant, posé dans une pièce, habille la fenêtre la plus proche et bouge en 3D avec le vrai, à la bonne hauteur. Owlnest reconnaît les volets roulants, les stores à lames, les stores en toile, les rideaux et les stores bannes.

Un seul moteur pour trois fenêtres, ou une fenêtre qui doit rester nue ? Touchez la fenêtre dans le plan, puis choisissez dans **Volet, store ou rideaux** : **Automatique**, un appareil précis, ou **Aucun**.

Certains moteurs ne disent jamais où ils en sont. Owlnest montre alors le dernier ordre passé par Home Assistant. Un ordre donné avec la télécommande du volet lui échappe.

### Les appareils prennent vie

La télé montre l'affiche du film et éclaire la pièce, le linge tourne dans la machine, le radiateur rougeoie quand il chauffe, le robot aspirateur fait sa tournée. Rien à régler : un appareil posé sur son meuble, ou rangé dans la même pièce de Home Assistant, lui donne vie. Touchez le meuble pour ouvrir le détail de l'appareil. Ce toucher ne commande rien.

- Un meuble suit le mauvais appareil ? Touchez-le dans le plan et changez **S'anime avec**.
- Pour tout arrêter, éteignez **Appareils vivants** dans **Apparence → Maison**.
- Dans le doute, rien ne bouge. Une prise toujours allumée ne dit pas que le lave-linge tourne ; son capteur « en marche » ou sa consommation, si.
- La tournée du robot est vraisemblable, pas exacte : Home Assistant dit qu'il travaille, parfois dans quelle pièce, jamais à quel endroit.
- Rien ne s'anime sur une tablette modeste, pour la garder fluide.

---

## Étages et escaliers

<p align="center">
  <img src="../assets/floors.gif" alt="Ajouter un étage et un escalier, puis passer d'un étage à l'autre sur la carte" width="700" />
</p>

- **Ajoutez un niveau** avec **+** dans la barre des niveaux, en haut à gauche du plan. **Étage au-dessus** reprend les murs et les pièces du niveau du dessous ; retirez ou déplacez ce qui change. Le niveau du dessous apparaît en pointillés, pour dessiner pile au-dessus. Touchez le niveau actif pour le renommer.
- **Sous-sol** se place sous terre, avec les murs extérieurs de la maison. Si vous aviez dessiné la cave en premier, touchez le niveau par lequel vous entrez et choisissez **C'est le niveau de la rue** : les niveaux en dessous passent sous terre.
- **Escalier** (H) : cliquez là où il commence. Dans sa bulle, choisissez la **forme** (droit, en L, en U, colimaçon), le côté où il **tourne**, la **largeur** (ou le **rayon** d'un colimaçon) et la **pente** (douce, normale, raide). Le nombre de marches et la longueur découlent de la hauteur : une marche ne dépasse jamais 20 cm. **Tourner** le fait pivoter d'un quart de tour, **Retourner** inverse le sens de montée.
- L'étage du dessus reçoit une **trémie** avec un **garde-corps**, ouverte du côté où l'on arrive. Sur son plan, la trémie est barrée.
- Sur la carte, le choix d'étage de la barre des pièces passe d'un niveau à l'autre ; les étages au-dessus de celui qu'on regarde sont masqués. Un toit en pente se voit au dernier étage, murs debout.
- Une pièce aux murs bas (moins de 1,30 m, comme un balcon) reste à ciel ouvert ; un toit plat reçoit un muret.

---

## Apparence

<p align="center">
  <img src="../assets/look.gif" alt="Essayer des styles de maison, puis tourner autour de la maison avec son toit" width="700" />
</p>

Crayon → **Apparence** rassemble tout ce qui se voit. **Afficher toutes les options** y ajoute les réglages fins.

- **Styles tout faits** : enduit clair, brique, bois, pierre, moderne, sombre. Un clic règle la façade, le soubassement, le toit, le jardin et la couleur du sol.
- **Maison** : couleur et matière de la façade (lisse, enduit, brique, bois, pierre), un soubassement plus sombre, le toit (ouvert pour voir dedans, ou en pente) et sa couverture (tuiles, ardoise, zinc). Ces réglages appartiennent à la maison dessinée et valent pour tous les étages.
- **Terrain** : un jardin (aucun, quelques arbres, fourni), le style du sol (carré, disque, podium, infini, aucun), sa couleur et sa taille, un fond transparent.
- **Ciel et lumière** : le ciel, l'intensité du soleil et de l'ambiance, l'exposition et les ombres, puis le vrai soleil, la boussole, la météo et la simulation de l'heure (voir [Environnement](#environnement)).

Le ciel est **Automatique** par défaut : dégagé par beau temps, quelques nuages par temps variable (ou sans entité météo), couvert quand il pleut ou neige, tout blanc dans le brouillard, et il suit le jour, le crépuscule et la nuit, avec la lune et les étoiles. **Dégagé** et **Nuageux** gardent le même ciel quel que soit le temps ; **Studio sombre** est un fond sombre uni ; **Simple** est l'ancien dégradé.

---

## Importer votre plan

[▶ Voir la vidéo de l'import](https://www.youtube.com/watch?v=4hBuNCvALFA) (2 min, en anglais).

Glissez votre plan sur la carte, ou cliquez sur **Importer mon plan** (bandeau de la démo, ou onglet **Réglages** de l'éditeur, avec toutes les options) et choisissez les fichiers. La carte accepte :

- le dossier exporté par **Sweet Home 3D** (**Vue 3D → Exporter au format OBJ**), ses fichiers sélectionnés ensemble, ou un zip de ce dossier ;
- un fichier `.glb`. Un `.gltf` ne s'importe pas tel quel : exportez plutôt un `.glb`.

La conversion se fait dans votre navigateur, textures comprises. Le modèle est ensuite envoyé à Home Assistant, rangé dans `config/owlnest/models/` et affiché aussitôt. Seuls les administrateurs peuvent importer ; la limite est de 300 Mo.

### Alléger un plan lourd

Quand un plan est lourd pour une tablette murale (plus de 150 000 triangles, ou des textures de plus de 1024 px), la carte propose de l'alléger avant la conversion, et affiche le gain attendu :

- les **petits objets très détaillés** (vaisselle, plantes, robinets) sont simplifiés, à 1 % de leur taille près ;
- les **grandes textures** sont réduites à 1024 px.

Murs, sols, portes et fenêtres ne sont jamais touchés : ouvrants et ancres restent exacts. L'option est décochée par défaut ; la carte retient votre dernier choix.

### Portes et fenêtres repérées pour vous

Sweet Home 3D nomme les gonds et les parties mobiles de ses portes et fenêtres. À l'import, la carte transforme chaque porte et fenêtre en ouvrant tout réglé : gonds du bon côté, ouverture vers l'intérieur du logement, vantaux coulissants l'un vers l'autre. Les portes de placard et d'électroménager sont laissées de côté. Il ne reste qu'à choisir le capteur de chaque ouvrant dans l'onglet **Ouvrants**.

Si la scène a déjà des ouvrants, la carte demande : **Garder les miens**, **Ajouter les nouveaux** ou **Remplacer**. Remplacer garde le capteur, le nom, les couleurs et le sens de chaque porte ou fenêtre encore présente, et retire les ouvrants de l'ancien modèle. Le même choix existe dans l'onglet **Ouvrants**.

### Importer à nouveau

Glissez à nouveau votre plan après l'avoir retouché dans Sweet Home 3D : ancres, réactions, cartes et vues caméra sont gardées, et la caméra cadre le nouveau modèle. Importer par-dessus la maison de démo repart d'une scène vierge. Un plan importé passe devant le `model_url` de la carte.

---

## Explorer sa maison

Le bouton **Explorer**, en bas de la carte, propose d'autres façons de regarder votre maison et d'y vivre. Seul ce qui marche chez vous y apparaît : sans lampe posée, pas d'ambiances ; sans capteur de température ou d'énergie, pas de vue de l'invisible. Tout s'essaie dans la [démo en ligne](https://mestrieesteban.github.io/ha-owlnest/?lang=fr), sans rien installer. Les vues qui ont besoin de murs et de pièces demandent une maison dessinée comme un plan ; un modèle `.glb` importé n'a pas la visite, l'invisible, Noël ni l'impression.

### Visiter à pied

La caméra descend devant la porte d'entrée, la porte s'ouvre et vous êtes chez vous, à hauteur d'yeux. Touchez le sol pour avancer, une porte pour la franchir, un escalier pour le prendre. Les flèches du clavier marchent aussi. Vos appareils restent actifs : vous allumez le salon depuis le salon. **Visite guidée** fait le tour toute seule, et la caméra à côté en fait une vidéo.

### Revoir la journée

Les dernières 24 heures de votre maison en une minute : les lampes s'allument, les portes s'ouvrent, le soleil traverse le ciel, et chaque événement s'affiche à son heure. Glissez sur la barre du temps pour aller à un moment précis, ou remontez aux jours précédents. Owlnest lit l'historique de Home Assistant, qui garde dix jours par défaut. Vous pouvez en faire une vidéo d'environ 25 secondes. Rien n'est commandé pendant ce temps : c'est le passé.

### Voir demain

La même barre du temps, au-delà de maintenant : les prochaines 24 heures, puis toute la journée de demain. Owlnest réunit ce qui se sait déjà : vos automatisations qui partent à une heure précise ou avec le soleil, la météo annoncée, et vos habitudes des huit derniers jours. Le salon s'allume vers 18 h, les volets descendent au coucher du soleil, la neige annoncée blanchit le jardin.

Pour chaque événement, la barre dit d'où il vient : « d'habitude », ou le nom de l'automatisation. Un triangle orange marque celles-ci. Votre samedi ne ressemble pas à votre lundi, et Owlnest en tient compte.

C'est une prévision : rien n'est commandé. Il lui faut au moins deux jours d'historique, et dans le doute rien ne bouge.

### Parler à sa maison

**Parler**, en bas de la carte, ouvre un champ. Écrivez ou dites ce que vous voulez, la maison vous le montre.

- **Demander** : « Où fait-il le plus froid ? », « Qu'est-ce qui est allumé ? », « Il va pleuvoir ? », « Tout va bien ? », « Je pars ».
- **Commander** : « Éteins la cuisine », « Ferme les volets de la chambre », « Mets 19 degrés dans le bureau ». **Annuler** remet tout comme avant.
- **Créer une automatisation** : « Quand la porte d'entrée s'ouvre, allume l'entrée », « Tous les soirs à 22 h, éteins tout ». La phrase devient une automatisation que vous relisez avant de choisir **Créer**.
- **Se déplacer** : « Montre la chambre », « Montre-moi hier », « Que va-t-il se passer cette nuit ? », « Une ambiance cosy dans le salon ».

La carte comprend ces phrases toute seule, sans IA et sans rien envoyer. Elle n'agit que si elle a compris chaque mot.

**Avec une IA reliée à Home Assistant**, vous pouvez aussi demander avec vos mots :

- **Une automatisation à plusieurs temps** : « Le soir, si la télé est éteinte, ferme les volets puis éteins le salon cinq minutes après ».
- **Des idées** : « Quelles automatisations iraient bien chez moi ? »
- **Une réaction de l'écran** : « Montre l'entrée quand la porte reste ouverte ».
- **Un changement de la maison** : « Ajoute une salle de bain à côté de la chambre ».
- **De l'aide** : « Où est-ce que je change la couleur des murs ? »

L'IA propose, rien ne se fait sans votre accord. La carte vérifie que chaque appareil existe et sait faire ce qui est demandé, puis écrit elle-même ce qui va se passer. Répondez **oui**, ou corrigez : « plutôt à 22 h ». L'IA reçoit votre phrase, le nom et l'état de vos pièces et appareils, et le nom de vos automatisations. Créer une automatisation ou une réaction demande un compte administrateur.

Sans IA reliée, ou quand la demande n'est pas pour elle, la phrase part chez l'assistant que vous avez choisi dans Home Assistant. Déverrouiller une porte ou ouvrir le garage demande toujours une confirmation.

Le navigateur ne donne le micro qu'aux pages en https. Sans https, le champ marche au clavier.

### Ambiances

Cosy, Cinéma, Lecture, Coucher de soleil : la maison s'éclaire en 3D et vos vraies lampes ne bougent pas. Choisissez une pièce, réglez l'intensité, touchez une lampe pour la laisser en dehors. **Allumer pour de vrai** envoie l'ambiance à vos lampes, **Enregistrer** en fait une scène de Home Assistant. Vos scènes existantes s'essaient de la même façon.

### Automatisations

Vos automatisations deviennent des arcs de lumière, de ce qui les déclenche vers ce qu'elles commandent. Quand l'une d'elles agit, une étincelle parcourt son arc. Touchez un appareil pour voir les siennes, les mettre en pause ou les lancer.

Pour en créer une, reliez deux appareils d'un trait, ou touchez l'un puis l'autre. Le soleil, une heure, les allées et venues et votre téléphone sont en haut de l'écran. La phrase s'écrit : « Quand Porte d'entrée s'ouvre, allumer Applique de la terrasse ». Ajustez-la, choisissez **Essayer** pour voir ce qu'elle fera, puis **Créer**. C'est une vraie automatisation, que vous pouvez ensuite ouvrir dans l'éditeur de Home Assistant. **Idées** propose celles qui manquent, d'après vos appareils. **L'écrire** ouvre la conversation : dites quand, puis quoi. La création demande un compte administrateur.

### Voir l'invisible

Chaleur, humidité, air, énergie, présence, ouvertures : chaque pièce prend la couleur de ce qu'elle mesure. Glissez sur la courbe des 24 dernières heures, la maison suit. Une phrase dit ce qu'il faut retenir : la pièce qui perd le plus vite sa chaleur, celle à aérer, ce que la maison consomme quand rien ne tourne. Seules apparaissent les vues pour lesquelles vous avez des capteurs, rangés par pièce dans Home Assistant.

### À voir, et la veille

**À voir** apparaît en haut de la carte quand quelque chose mérite un coup d'œil : une fuite d'eau, une fenêtre ouverte sous la pluie ou juste avant, une lampe restée allumée alors que tout le monde est parti, une pile faible. Quand la neige est annoncée, **Regarder** vous la montre à l'avance. Touchez la ligne pour y aller, ou son bouton pour régler la question. Quand tout va bien, rien ne s'affiche.

Pour une tablette au mur, choisissez une durée dans **Plus → Personnaliser la carte → Mode veille**. La maison tourne lentement, l'heure et la météo s'affichent en grand. Un doigt la réveille, ou un détecteur de mouvement si vous en choisissez un. Ce premier toucher ne commande rien.

### Décorer pour Noël

Crayon → **Apparence** → **Décorations de Noël** : guirlandes sur la façade, couronne sur la porte d'entrée, bonhomme de neige, et neige au sol même quand il ne neige pas chez vous. Aucun appareil n'est nécessaire. Ce que vous cochez reste en place jusqu'à ce que vous le décochiez.

**Le sapin est un meuble** : crayon → **Meubles**, cherchez « sapin » et posez-le où vous voulez, dans une pièce ou dans le jardin. Si le vôtre est branché sur une prise connectée, reliez-le comme une lampe : il s'allume en même temps.

### Imprimer sa maison en 3D

Un fichier prêt pour votre imprimante 3D, avec un morceau par étage et le toit, à empiler. Choisissez la taille, votre plateau, avec ou sans les meubles, murs entiers ou bas. **Télécharger** donne un 3MF à ouvrir dans Bambu Studio, PrusaSlicer ou Cura ; des fichiers STL sont disponibles aussi. Rien ne demande de support. Le poids annoncé est une estimation, votre logiciel d'impression donnera le vrai.

---

## Navigation dans la scène

| Action | Souris | Tactile |
|---|---|---|
| Orbiter | Clic gauche + glisser | Un doigt + glisser |
| Zoomer | Molette | Pincer |
| Panoramique | Clic droit + glisser | Deux doigts + glisser |

---

## Ancres

Les ancres sont des points interactifs placés dans la scène 3D. Chaque ancre est liée à une entité Home Assistant.

<p align="center">
  <img src="../assets/devices.gif" alt="Poser d'un clic chaque appareil dans sa pièce" width="600" />
</p>

### Domaines supportés

| Domaine | Comportement | Visuel |
|---|---|---|
| `light` | Crée une lumière 3D synchronisée (couleur + intensité) | Point lumineux avec ombre |
| `switch` | On/off toggle | Icône interrupteur |
| `sensor` | Affiche la valeur en temps réel | Étiquette avec valeur |
| `binary_sensor` | Indicateur on/off | Point coloré |
| `cover` | Reflète le % d'ouverture | Barre de progression |
| `climate` | Indicateur de mode (chauffage/refroidissement) | Orange/bleu selon l'action |
| `media_player` | Indicateur lecture/pause | Icône media |


### Styles de lumière

Pour les entités `light`, quatre styles sont disponibles :

| Style | Description |
|---|---|
| `point` | Lumière omnidirectionnelle (ampoule classique) |
| `spot` | Faisceau conique dirigé (spot encastré) |
| `beam` | Faisceau étroit et concentré (projecteur) |
| `mesh` | **Forme objet** : une lumière rectangulaire par hôte GLB choisi (approximation de la boîte englobante). Disponible seulement si au moins un objet hôte est sélectionné. |

On peut **activer plusieurs types à la fois** (ex. point + mesh). Persistance : `lightStyle` s’il n’y en a qu’un, sinon `lightStyles: [...]`. Le style, la direction et les options ci-dessous se règlent dans la **fenêtre de la lumière** (mode édition : choisir la lumière, puis **Modifier la lumière…** dans sa fiche).

### Modes, objet et émisivité

Une ancre lumière peut :

| Mode | Comment |
|---|---|
| **Lumière 3D seule** | Émettre une Point/Spot (défaut). Aucun objet GLB requis. |
| **Émisivité seule** | Décocher « Émettre une lumière 3D » et choisir une ou plusieurs mailles, les objets brillent, sans Point/Spot. |
| **Les deux** | Lumière 3D + maille(s) hôte(s) pour l’émisivité. |

- **Objet(s)** : optionnel sauf pour l’émisivité ou le style **forme objet** (alors au moins un). Clic sur le modèle ou arbre d’objets ; **Ctrl+clic** ajoute/retire une maille (clic simple remplace). Tout retirer fait repasser `mesh` en `point`.
- **Émisivité** : lueur sur **chaque** hôte choisi avec la **même couleur** que la lumière 3D ; curseur d’intensité ; liaison optionnelle à la luminosité HA.
- **Forme objet (`mesh`)** : éclaire via un rectangle calé sur la boîte englobante de chaque hôte (pas une vraie lumière maillée). Combinable avec point/spot/beam.
- **Ancrer la lumière à l’objet** : si des hôtes sont choisis et qu’un type positionnel (point/spot/beam) est actif, ces lumières passent au **centre AABB combiné**. Les rectangles mesh restent sur chaque hôte.
- **Couleur / intensité** : partagées par **tous** les casts sélectionnés et l’émisivité ; HA prime, sinon secours du panneau.


### Interactions

- **Clic court** → Toggle l'entité (allumer/éteindre la lumière, ouvrir/fermer le volet…)
- **Appui long** → Ouvre le panneau `more-info` de Home Assistant pour l'entité

### Visibilité conditionnelle

Chaque ancre peut être masquée/affichée selon l'état d'une entité :

> *Exemple : n'afficher le capteur de température de la chambre que lorsque la porte est ouverte.*

Dans l'éditeur, choisissez l'appareil, puis **Visibilité → Conditionner la visibilité**, et **Afficher si…** ou **Masquer si…**.

### Options avancées

| Option | Description |
|---|---|
| `label` | Texte personnalisé affiché sur l'étiquette |
| `icon` | Icône MDI personnalisée (ex: `mdi:thermometer`) |
| `precision` | Nombre de décimales pour les capteurs (ex: `0` → "18", `1` → "17.6") |
| `lightIntensity` | Multiplicateur d'intensité lumineuse (défaut: 1) |
| `castLight` | Émettre une Point/Spot 3D (`false` = émisivité seule) |
| `lightStyle` | Type de cast unique (`point` / `spot` / `beam` / `mesh`) |
| `lightStyles` | Plusieurs types de cast à la fois (si plus d’un) |
| `lightMesh` / `lightMeshIndex` / `lightTriangle` | Hôte GLB unique (historique / un seul) |
| `lightMeshes` | Plusieurs hôtes GLB `{ mesh, meshIndex?, triangle? }[]` (si plus d’un) |
| `emissiveLevel` | Intensité émissive max sur le(s) hôte(s) (défaut 0.8) |
| `linkEmissiveBrightness` | Émisivité × luminosité HA (défaut true s’il y a un hôte) |
| `attachLightToObject` | Placer la lumière 3D au centre AABB combiné des hôtes |
| `lightColor` / `lightColorTemp` | Couleur de secours (`#rrggbb`) / mireds pour la Point/Spot et l’émisivité |

---

## Ouvrants

<p align="center">
  <img src="../assets/openings.gif" alt="Une porte qui s'ouvre avec son entité, poignée et couleur d'état comprises" width="600" />
</p>

Les ouvrants sont des pièces de votre modèle (portes, fenêtres, volets, porte de lave-vaisselle ou de four, fauteuil inclinable) qui bougent quand une entité Home Assistant s'ouvre ou se ferme. Le fichier du modèle n'est pas modifié : pivoter, coulisser et se dérouler détachent la pièce dans la carte ; **Joue les animations du modèle** pose les nœuds déjà enregistrés dans le GLB.

> Plan importé depuis Sweet Home 3D ? Portes et fenêtres sont ajoutées pour vous, toutes réglées : voir [Portes et fenêtres repérées pour vous](#portes-et-fenêtres-repérées-pour-vous). Les étapes ci-dessous servent pour tout le reste.

### Ajouter un ouvrant

1. Crayon → **Afficher toutes les options** → onglet **Ouvrants** → **+ Ouvrant**
2. Cliquez la porte, la fenêtre ou le volet sur le modèle
3. Réglez-le dans le panneau qui s'ouvre, vérifiez le mouvement avec **Aperçu**, puis enregistrez la scène

Le panneau est une fenêtre flottante : déplacez-la par son en-tête pour voir le modèle derrière, et continuez à tourner autour pendant qu'elle est ouverte. **Annuler** (ou **Échap**) abandonne vos changements, ou supprime un ouvrant tout juste créé. Ouvrir un autre ouvrant conserve les réglages du précédent ; quitter le mode édition ferme le panneau.

### Choisir ce qui bouge

L'arborescence **Objet** liste les objets et groupes du modèle, comme l'outliner de Blender. Survolez une ligne pour la surligner dans la vue, cliquez-la pour en faire la pièce mobile : un groupe bouge avec tout son contenu. La pièce cliquée est révélée et sélectionnée à l'ouverture du panneau ; **Pièce cliquée** revient au seul morceau de maille. Le filtre recherche par nom.

### Options

| Option | Description |
|---|---|
| **Nom** | Affiché dans la liste des ouvrants et l'en-tête du panneau |
| **Entité** | Pilote le mouvement. Les entités `cover` suivent `current_position` ; `cover`, `valve`, `lock`, `binary_sensor`, `switch`, `light`, `input_boolean`, `fan` et `group` sont lues comme ouvert/fermé |
| **Mouvement** | **Pivote** (porte, fenêtre à battant), **Coulisse** (volet roulant, baie), **Se déroule** (store banne, store, rideau — voir plus bas) ou **Joue les animations du modèle** (pistes NLA de Blender dans le GLB — voir plus bas) |
| **Rotation** | Battants uniquement. **Verticale** pour une porte, **Horizontale** pour un lave-vaisselle, un four ou une fenêtre à soufflet |
| **Côté des gonds** | L'arête qui porte les gonds : un côté / l'autre, ou **En bas** / **En haut** pour une rotation horizontale |
| **S'ouvre vers** | Le côté du mur vers lequel pivote le vantail. Le modèle ne sait pas où est l'intérieur : vérifiez à l'aperçu et inversez si besoin |
| **Angle d'ouverture** / **Se retire vers** / **Course** | Amplitude et sens du mouvement |
| **Durée** | Durée de l'animation, en secondes |
| **Inverser** | Pour les entités dont « ouvert » dans Home Assistant signifie fermé à l'écran |
| **Couleur fermé** / **Couleur ouvert** | Teinte facultative de l'objet dans chaque état (**Aucune** pour désactiver). Entre les deux, la teinte suit le mouvement |

Pour supprimer un ouvrant, cliquez son bouton de suppression dans la liste, puis cliquez à nouveau dans les 3 secondes pour confirmer.

### Stores bannes, stores et rideaux (Se déroule)

Un ouvrant **Se déroule** replie l'objet choisi le long d'une direction, vers une arête fixe. Le modèle le montre **grand ouvert** ; en se fermant, il se replie vers l'arête fixe. Pour un store banne, choisissez seulement la **toile** dans l'arborescence « Objet », pas le coffre ni les bras : ce sont des objets séparés, ils ne sont donc pas écrasés.

En passant à **Se déroule**, Owlnest mesure la toile : son arête horizontale le long du mur, la direction qui descend en s'en éloignant, et son inclinaison. Tout reste modifiable, et **↺ Détecter à nouveau** revient aux valeurs mesurées.

| Option | Description |
|---|---|
| **Se replie le long de** | **Sortant du mur** (store banne, incliné selon l'inclinaison), **La verticale** (store, rideau qui se relève) ou **Le mur** (rideau qui se tire de côté). L'axe détecté est signalé |
| **Inclinaison sous l'horizontale** | Axe sortant du mur uniquement. 0° sort à plat, 90° descend le long du mur. Par défaut, celle de la toile |
| **Arête fixe** | L'arête qui ne bouge pas : contre le mur / en haut / à un bout par défaut, ou l'arête opposée |
| **Taille ouvert** / **Taille fermé** | Taille le long de l'axe à 100 % et à 0 %, par rapport au modèle. Par défaut 100 % et 0 %. Quelques pour cent une fois fermé laissent voir un liseré de toile |
| **Fermé à** | **0 %** pour un `cover` standard (100 % = grand ouvert). **100 %** pour un volet qui rapporte l'inverse. C'est le même réglage que **Inverser** |
| **Suit l'arête mobile** | Objets qui se déplacent avec l'arête libre sans être étirés, comme la barre de charge d'un store. Ceux qui touchent cette arête sont suggérés d'office (★). Ils sont surlignés en bleu dans la vue et prennent aussi la teinte d'état |

Un `cover` qui rapporte `current_position` s'affiche à cette position. Un `cover` sans position s'affiche grand ouvert ou fermé.

> **Exemple** : dans un modèle où chaque store est fait de `motor` (coffre), `tela` (toile) et `extremo` (barre de charge, enfant de la toile), choisissez `tela` puis **Se déroule**. L'inclinaison est détectée et `extremo` est proposé comme suiveur. Seule la toile se replie : la barre remonte jusqu'au coffre.

> **Astuce** : le gond est placé sur l'arête de la boîte englobante de la pièce, pas sur l'origine de l'objet dans Blender.

### Animations du modèle (NLA de Blender)

Si le GLB contient des animations glTF (option **NLA Tracks** à l'export Blender), un ouvrant peut **jouer ces animations** au lieu de pivoter, coulisser ou se dérouler. La position de l'entité parcourt la piste : 0 % est la première image clé, 100 % la dernière, et 40 % reste à 40 % du chemin — comme un volet. Choisissez une ou plusieurs animations ; elles avancent toutes ensemble.

Ce mouvement ne détache rien : les pistes posent les nœuds qu'elles animent déjà. L'arborescence Objet et les pièces emmenées par l'ouvrant sont masquées ; le surlignage et la teinte prennent le parent commun de ces nœuds (le canapé, pas toute la maison). La durée reprend celle de l'animation pour la jouer à la vitesse de Blender ; vous pouvez encore la changer.

On peut poser plusieurs de ces ouvrants sur le même objet (un `cover` pour l'inclinaison droite, un autre pour la gauche). Un clic ne rouvre un ouvrant que s'il tombe sur un nœud que cet ouvrant anime vraiment — pas le canapé entier.

Si deux ouvrants reçoivent des animations qui bougent le même nœud, c'est le dernier posé à chaque image qui l'emporte. Préférez des ensembles de pistes disjoints.

Exportez depuis Blender avec **Animation → NLA Tracks**. Les actions qui commencent à l'image 1 (et non 0) sont gérées. three.js assainit les noms (`tela.001` → `tela001`).

> **Exemple** : un fauteuil inclinable exporté en `Reclinar_Der`, `Reclinar_Izq`, `Cabezal_Der`, `Cabezal_Izq`. Liez le `cover` de droite à `Reclinar_Der` et `Cabezal_Der` : les deux mécanismes suivent la position de ce volet. Un second ouvrant avec le `cover` de gauche et les deux pistes `*_Izq` laisse le côté droit tranquille.

---

## Effets

Les effets teintent ou montrent / cachent des objets du modèle d'après une entité Home Assistant, sans les déplacer. Ils forment une liste de scène distincte des ouvrants.

### Ajouter un effet

1. Crayon → **Afficher toutes les options** → onglet **Effets** → **+ Effet**
2. Cliquez le premier objet sur le modèle (curseur en croix, comme pour les ouvrants). L'arborescence **Objet** permet de choisir un objet ou groupe Blender entier
3. Optionnel : ajoutez d'autres cibles (ex. tous les radiateurs) avec **+ Cliquer un objet du modèle**, ou **Ctrl+clic** (**⌘+clic** sur Mac) dans l'arborescence **Objet**
4. Choisissez le type, liez une entité. Tant que le panneau est ouvert, l'effet s'affiche **en direct** sur le modèle ; **Annuler** restaure l'état précédent

| Type | Description |
|---|---|
| **Matériau** | Met en évidence le ou les objets quand la condition est vraie (ex. radiateurs tant que le `climate` rapporte `hvac_action: heating`). **Rendu** : **Remplissage** teinte toute la surface (couleur + lueur) ; **Contour** ne dessine que les arêtes colorées |
| **Visibilité** | Montre le ou les objets quand la condition est vraie, les cache sinon (ex. une silhouette quand un capteur de présence est on). **Inverser** reverse ce sens |

**Visible à travers les murs** dessine l'objet (ou son contour) par-dessus le modèle tant que l'effet est actif (sans test de profondeur), pour le lire derrière un mur, comme le surlignage de l'éditeur.

**Durée** (facultatif) fond l'apparence quand la condition s'allume ou s'éteint (teinte, contour, see-through et opacité de visibilité). Laissez à 0 pour un basculement instantané, le défaut des scènes plus anciennes.

**Attribut** (facultatif) lit un attribut d'entité à la place de l'état, pour un thermostat, indiquez `hvac_action` et sélectionnez `heating` sous **Actif quand**. Laissez **Actif quand** vide pour le repli d'Owlnest (on/off selon le type d'entité, ou toute valeur d'attribut hors arrêt). Si une valeur manque dans la liste proposée, saisissez-la sous **Ajouter une valeur** (virgules acceptées) ; les entrées personnalisées sont enregistrées dans `when` comme les puces.

---

## Vues caméra

Les vues caméra vous permettent de sauvegarder des points de vue et de naviguer entre eux avec une animation fluide.

### Utilisation

1. Crayon → **Afficher toutes les options** → onglet **Vues**
2. Positionnez la caméra où vous voulez
3. Cliquez **Sauvegarder la vue actuelle** et donnez un nom
4. La vue devient un bouton dans la barre en haut de la carte, après les pièces

Dans l'onglet **Vues** vous pouvez **renommer** une vue (✎), la **réordonner** (↑ / ↓), la masquer de la barre ou la supprimer. La barre met en évidence la dernière vue atteinte ; s'il y en a beaucoup, glissez horizontalement pour faire défiler.

<p align="center">
  <img src="../assets/rules.gif" alt="Navigation entre vues caméra" width="600" />
</p>

### Vues cachées

Une vue peut être marquée comme **cachée** : elle n'apparaît pas dans la barre de navigation mais reste utilisable dans les réactions (ex : « aller à la cuisine quand un mouvement est détecté »).

### Vue de départ et verrouillage

Dans **Réglages → Caméra et pastilles** :

- **Vue au démarrage** : la vue sur laquelle la carte s'ouvre, sur tous les appareils. Sans vue, chaque appareil repart d'où il était.
- **Démarrer caméra verrouillée** : la caméra ne bouge plus tant que vous ne la déverrouillez pas avec le bouton **Débloquer**, en bas de la carte. Pratique sur un petit écran ou une tablette lente.


---

<a id="moteur-de-règles"></a>

## Réactions

Quand il se passe quelque chose chez vous, ou à une heure choisie, la carte montre la pièce ou affiche un message. Une porte s'ouvre : elle montre l'entrée. Il est 22 h : elle revient à toute la maison.

Les réactions ne concernent que ce que la carte affiche. Pour allumer une lampe toute seule, créez une automatisation : **Explorer**, puis **Automatisations**. Avec une IA reliée, **La décrire en une phrase** évite de remplir le formulaire.

### Partir d'une idée

**Modifier**, puis **Afficher toutes les options**, puis **Réactions**. La carte propose des idées toutes prêtes, avec vos pièces et vos appareils :

| Idée | Il faut |
|---|---|
| Un détecteur de fuite, de fumée ou de gaz donne l'alerte | ce détecteur |
| Une porte ou une fenêtre s'ouvre | un capteur d'ouverture |
| Une lampe est restée allumée deux heures | une lampe |
| Quelqu'un passe devant un détecteur | un détecteur de mouvement |
| Quelqu'un rentre à la maison | une personne dans Home Assistant |
| Chaque soir à 22 h, revenir à toute la maison | rien |

**Essayer** montre tout de suite le résultat. **Ajouter** garde l'idée ; touchez-la ensuite dans la liste pour la modifier.

### Écrire la vôtre

| Partie | Ce que vous choisissez |
|---|---|
| **Quand** | Un appareil change, une mesure passe une limite, ou une heure |
| **Seulement si** (facultatif) | Un appareil est dans un certain état, ou l'heure est entre deux heures |
| **Alors** | Montrer une pièce, afficher un message, faire clignoter un appareil, aller à une vue enregistrée, ou envoyer un ordre à Home Assistant (`light.turn_on`) |

Si la carte est en veille, une réaction la réveille. Rien ne se déclenche pendant que vous modifiez la maison.

<p align="center">
  <img src="../assets/rules.gif" alt="La caméra va à l'entrée quand quelqu'un arrive" width="600" />
</p>

---

## Environnement

Une maison que vous dessinez suit d'elle-même le vrai soleil et la météo de chez vous. Pour une maison faite avec une version précédente, ouvrez **Premiers pas** en haut de l'éditeur et touchez **Le vrai soleil**. Vous pouvez aussi activer **Suivre le vrai soleil** dans **Apparence**, section **Ciel et lumière**.

### Soleil, lune et étoiles

Le matin et le soir, les murs se dorent et les ombres s'allongent, puis la lumière bleuit peu à peu jusqu'à la nuit. En hiver, le soleil reste bas et entre loin dans les pièces. La nuit, les étoiles apparaissent et la lune se lève là où elle est vraiment, avec sa vraie phase. Presque pleine, elle dessine des ombres dans le jardin.

Pendant que vous dessinez votre plan, il fait toujours grand jour.

### Où est le nord ?

Home Assistant sait où est le soleil, pas dans quel sens est votre maison. Tournez la rose des vents jusqu'à ce que N pointe vers le nord, comme sur une carte : le soleil entre alors par la bonne fenêtre, à la bonne heure. Le point jaune montre où il est en ce moment : un coup d'œil dehors suffit pour vérifier.

La rose des vents est dans **Apparence**, section **Ciel et lumière**, et sur le plan, au-dessus des boutons de zoom. C'est le même réglage.

| Mode solaire | Description |
|---|---|
| **Vitrine** | Lumière douce et flatteuse |
| **Réaliste** | Moins de lumière du ciel, des contrastes plus francs |

En YAML, le soleil s'écrit `sun_entity: sun.sun`, et `house_orientation`, sous `rendering`, donne la direction vers laquelle regarde le haut du plan, en degrés : `0` nord, `90` est, `180` sud, `270` ouest.

### Météo

La météo vient de `weather_entity`, par exemple `weather.maison` :

| État HA | Effet visuel |
|---|---|
| Ensoleillé / Nuit claire | Aucun effet |
| Nuageux | Lumière douce sans ombres nettes, brume légère |
| Pluie | Particules de pluie, sol mouillé et flaques |
| Pluie forte | Pluie dense |
| Orage | Pluie + éclairs |
| Neige | Particules de neige, et la neige s'accumule dehors |
| Brouillard | Un voile blanc qui avale le jardin |
| Grêle | Particules de grêle |
| Vent | Effet de vent |

La neige qui tombe reste : elle blanchit le jardin, le toit, le haut des murs et les appuis de fenêtre, tient tant qu'il gèle et fond avec le redoux. Owlnest relit pour cela les quatre derniers jours de votre entité météo. La nuit, une fenêtre éclairée pose sa lumière sur la neige ou sur l'herbe.


<p align="center">
  <img src="../assets/weather.gif" alt="Effets météo et soleil" width="600" />
</p>

---

## Rendu et apparence

Tous les paramètres de rendu se configurent dans l'éditeur, onglets **Apparence** et **Réglages**. Cochez d'abord **Afficher toutes les options**.

**Réglages → Mes maisons** garde plusieurs maisons, par exemple un chalet. Les trois points d'une maison servent à la renommer, la dupliquer ou la télécharger.

| Paramètre | Description | Défaut |
|---|---|---|
| `shadows` | Active les ombres portées | `false` |
| `reflections` | Les métaux et les miroirs reflètent une pièce procédurale au lieu de s'afficher en noir. Les autres matériaux ne changent pas. | `false` |
| `reflection_intensity` | Force avec laquelle ces métaux et ces miroirs reflètent la pièce procédurale. `0` masque le reflet sans désactiver l'option. | `1` |
| `reflection_metalness` | Métal minimum pour qu'un matériau reçoive le reflet. Plus bas inclut davantage de surfaces. | `0.5` |
| `reflection_hdri` | URL facultative d'un .hdr équirectangulaire reflété par les métaux et les miroirs. Vide : la pièce procédurale, sans téléchargement. Un fichier 1k dans `/config/www`, en chemin `/local/….hdr`, suffit. | |
| `exposure` | Luminosité globale (tone mapping) | — |
| `fog_density` | Densité du brouillard ambiant | `0.018` |
| `transparent_background` | Fond transparent (laisse voir le dashboard) | `false` |
| `sky` | Ciel atmosphérique | `false` |
| `sun_intensity` | Intensité du soleil | `0.8` |
| `ambient_intensity` | Intensité de la lumière ambiante | `0.7` |
| `light_occlusion` | Empêche le soleil d'entrer par le toit ouvert | `none` |

### Styles de sol

| Style | Description |
|---|---|
| `none` | Pas de sol |
| `square` | Plan carré |
| `disc` | Disque circulaire |
| `infinite` | Plan infini |
| `podium` | Socle surélevé |

Le sol est configurable en couleur et en échelle via `ground_color` et `ground_scale`.

---

## Raccourcis clavier (mode édition)

| Touche | Action |
|---|---|
| **S** | Outil sélection |
| **G** | Mode grab (déplacement libre) |
| **X** / **Y** / **Z** | Pendant un déplacement (G) : suivre un seul axe |
| **Ctrl+Z** | Annuler |
| **Ctrl+Maj+Z** ou **Ctrl+Y** | Rétablir |
| **R** | Orienter |
| **A** | Ajouter un appareil |
| **H** | Masquer ou afficher l'appareil sélectionné |
| **Ctrl+D** | Dupliquer |
| **Suppr** | Supprimer l'appareil sélectionné |

---

## Configuration YAML complète

Voici l'ensemble des options disponibles :

```yaml
type: custom:ha-3d-floorplan
scene_id: ma_maison
model_url: /local/models/maison.glb
```

> **Note** : La plupart de ces options sont configurables directement depuis l'éditeur visuel. Le YAML n'est nécessaire que pour la configuration initiale (`scene_id` et `model_url`).
