---
tags: [moc]
---

# Owlnest

Carte Lovelace pour Home Assistant : un plan 3D interactif de la maison, plus une petite intégration Python qui persiste les scènes.

Ce dossier est un **second cerveau**, pas une documentation d'API. On y consigne ce qui ne se lit pas dans le code : les mesures, les raisons d'un choix, et les pièges dans lesquels on est déjà tombé.

## Les briques

- [[Modele 3D]] — ce que contient vraiment le GLB de la maison. **À lire avant de toucher à la géométrie.**
- [[Ouvrants]] — portes, fenêtres et volets animés par les entités.
- [[Ancres]] — les pastilles posées dans l'espace, leurs natures.
- [[Regles]] — automatisations de la *vue*, jamais de la maison.
- [[Descripteurs]] — la sémantique par domaine d'entité, source de vérité unique.
- [[Performance]] — profils de qualité, cible matérielle.
- [[Echelle du modele]] — pourquoi rien n'est exprimé en mètres. **À lire avant tout réglage de distance.**
- [[Creer sa maison]] — ses pièces, une phrase, une photo ou une conversation deviennent une maison meublée.
- [[Partager sa maison]] — toute une maison dans un lien, à ouvrir en ligne ou à coller dans une carte.
- [[La demo en ligne]] — la vraie carte sur un Home Assistant simulé : on visite, puis on dessine la sienne.
- [[Explorer la maison]] — visiter, revoir la journée, parler, ambiances, automatisations, invisible, impression 3D, Noël.
- [[Voir demain]] — habitudes, météo et automatisations, jouées avant l'heure.
- [[Volets et appareils vivants]] — ce qui bouge en 3D avec le vrai.
- [[La lumiere du jour]] — l'heure dorée, l'heure bleue, la neige la nuit.
- [[Assistants]] — Claude ou ChatGPT dessine à travers Home Assistant (MCP).
- [[Import sh3d]] — un fichier Sweet Home 3D devenu plan modifiable, et la compatibilité avec l'ancien import OBJ.
- [[Vues des murs]] — murs coupés, fantômes, bas, comme dans les Sims : les règles et les essais écartés.
- [[Interface]] — thèmes, modules déplaçables, éditeur en onglets, plein écran, tutoriels.
- [[Owlnest 2.0]] — la feuille de route : ce qui est fait, la suite, dans l'ordre.

## L'atelier

- [[Boucle de dev]] — pousser vers Home Assistant automatiquement.
- [[Tests]] — plus de 850 tests, sans framework ni dépendance ajoutée.
- [[Bancs de test]] — vérifier soi-même au lieu de demander à l'utilisateur de regarder.

## Mémoire des erreurs

- [[Pieges]] — le journal des bugs et de leurs causes réelles. **La note la plus utile du coffre.**
- [[Chantiers ouverts]] — ce qui est à 70 % et attend.
- [[floor3d-card]] — le projet voisin, ce qu'il fait mieux et pourquoi.

## Les deux règles du projet

**Ne pas dupliquer Home Assistant.** Les règles Owlnest pilotent l'affichage : une caméra qui vole vers la cuisine, une ancre mise en évidence. Elles n'allument pas les lampes — HA le fait déjà, et mieux.

**Refermer avant d'ouvrir.** Le projet a accumulé des fonctionnalités à 70 %. Voir [[Chantiers ouverts]].
