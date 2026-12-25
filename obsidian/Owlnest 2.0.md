---
tags: [backlog, roadmap]
---

# Owlnest 2.0

Feuille de route décidée la nuit du 9 au 10 octobre 2026, Esteban ayant laissé carte blanche (« prends les décisions, je veux que ça avance, on vise un Owlnest 2.0 »). Elle prolonge la refonte de l'[[Interface]].

## Le cap

Owlnest 1.x montrait la maison. Owlnest 2.0 doit **servir tous les jours sur une tablette murale** : on la regarde deux secondes, on touche, c'est fait. D'où trois axes :

1. **Rien à configurer pour que ça marche** : ce qui se déduit du plan se déduit (pièces, cadrages, lampes par pièce).
2. **Tout se fait au doigt** : pas de survol, pas de clic droit, pas de champ à taper quand une liste suffit.
3. **Un seul style** : plus aucun écran « barbare » hérité de l'ancien inspecteur.

## Fait cette nuit

- [x] État en direct dans l'éditeur (fiche d'un ouvrant, listes, sélecteur d'entités) — `entities/live.ts`.
- [x] « Ce qui bouge » en deuxième place dans la fiche d'un ouvrant.
- [x] **Module Pièces** : un bouton par pièce du plan, la caméra vole au-dessus d'elle, avec le nombre de lampes allumées dedans — `plan/room-views.ts`.
- [x] **Les pastilles au doigt** : nom au toucher, réglage « Noms des pastilles ».
- [x] **La fiche d'un appareil** refaite comme celle des ouvrants.
- [x] **L'éditeur de règles** dans le panneau élargi ; liste avec interrupteurs.
- [x] **Ambiance et Réglages** au nouveau style, sans le zoom de secours.
- [x] **Pastilles plus petites au loin.**
- [x] **Toucher deux fois une pièce dans la 3D** pour y aller (deux fois dehors, ou sur la même, pour revenir).
- [x] **Panneau de la pièce** : ses appareils avec un interrupteur, « Tout éteindre », la température dans le bouton de la pièce.
- [x] **Roue d'actions et visibilité conditionnelle** au nouveau style : plus aucun zoom de secours dans la fiche d'un appareil.
- [x] **Premiers pas** dans l'éditeur : une pastille de progression, cinq étapes qui se cochent seules, chacune mène au bon endroit.
- [x] **Carte étroite** : les modules face à face se partagent la ligne (`:has()` et requêtes de conteneur).
- [x] **Plus de tiret cadratin** dans les textes de l'interface ; « ancre » remplacé par « appareil » partout.
- [x] **Plus d'emoji** dans l'interface : icônes météo dessinées, mots dans les résumés de règles.
- [x] **Règles** : les morceaux de phrase au style commun (plus de zoom nulle part dans l'éditeur, sauf la simulation météo).
- [x] **Pastilles au thème** : fond, bordure et nom suivent le thème de la carte.
- [x] **Poser les appareils de chaque pièce** : une pièce du plan qui porte le nom (ou un alias) d'une pièce de Home Assistant reçoit ses lampes, capteurs et prises, répartis dans son contour (`plan/auto-place.ts`, testé). Une seule annulation retire tout.
- [x] **Import à plusieurs niveaux** : le fichier demande lequel importer.
- [x] **Parcours de contrôle** : un script parcourt tous les écrans du banc sans une erreur de console.
- [x] **Les étages** (10 octobre) : plusieurs niveaux dans le plan, empilés en 3D, un choix d'étage sur la carte et dans l'éditeur de plan, import Sweet Home 3D de tous les niveaux. Voir [[Etages]].

## Owlnest 2.1, la nuit du 23 au 24 décembre 2026

Même carte blanche (« au réveil je veux être impressionné, ne te limite pas à une seule »). Sur la branche `night-ai-plan`, rien de publié.

- [x] **Créer sa maison** à partir de ses pièces, d'une phrase, d'une photo ou d'une conversation. Voir [[Creer sa maison]] et [[Assistants]].
- [x] **La maison se construit sous les yeux**, meublée, avec ses vraies lampes.
- [x] **Meubler une pièce, ou toutes**, d'un bouton ; « Autre disposition ».
- [x] **Sous-sols** et niveau de la rue (issue 24). Voir [[Etages]].
- [x] **Plus de gel** quand une lampe s'allume, quand l'orage gronde ou quand un mur descend (issue 31, en partie). Voir [[Performance]].
- [x] **Moins net pendant qu'on tourne**, seulement si l'appareil peine.
- [x] Une carte neuve mène droit à la création ; téléphones mieux rangés.

La nuit suivante (« je veux que tu y ailles à fond ») :

- [x] **Dix façons de regarder sa maison.** Voir [[Explorer la maison]] et [[Voir demain]].
- [x] **Volets, télé, linge, robot** qui vivent en 3D avec les vrais. Voir [[Volets et appareils vivants]].
- [x] **La lumière** : heure dorée, heure bleue, neige qui tient, fenêtres qui éclairent le jardin. Voir [[La lumiere du jour]].
- [x] **Un vrai ciel** : soleil du bon côté, lune et étoiles, rose des vents, maison neuve qui suit le soleil sans réglage.
- [x] **La démo** a quatre jours de vie et mène droit à chaque vue. Voir [[La demo en ligne]].
- [x] **La carte arrive compressée.** Voir [[Performance]].

## La suite, dans l'ordre

1. Vivre quelques jours avec, sur le vrai Home Assistant d'Esteban.
2. Les vérifications listées dans [[Chantiers ouverts]] avant de publier la 2.1.

## Plus tard

- Pièces du plan reliées aux pièces de Home Assistant (appareils d'une pièce HA proposés dans le panneau de la pièce).
- Les morceaux de phrase des règles au nouveau style (aujourd'hui agrandis par `.ow-rule-body`).
