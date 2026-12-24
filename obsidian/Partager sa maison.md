---
tags: [architecture, plan]
---

# Partager sa maison

Ajouté le 24 décembre 2026. Toute une maison dans un lien (`plan/share.ts`), à ouvrir dans la démo en ligne ou à coller dans « Crée ta maison ». Voir aussi [[Creer sa maison]] et [[La demo en ligne]].

## Pourquoi

- On dessine sa maison dans la démo sans rien installer, et on la retrouve dans sa carte : le premier essai ne coûte plus rien.
- Chaque lien envoyé montre Owlnest à quelqu'un.

## Le format

`https://mestrieesteban.github.io/ha-owlnest/#home=1.<base64url>` : des colonnes d'entiers (centimètres) et une table de mots, compressées avec un dictionnaire figé.

- **644 à 1 786 caractères** pour une maison meublée, sous les 2 000 de Discord.
- Ce qui suit le `#` n'est jamais envoyé au serveur du site.
- Dedans : murs, ouvertures, pièces, meubles, escaliers, apparence. Dehors : les entités, la photo du plan, les meubles importés.

> [!danger] Le dictionnaire fait partie du format
> Y toucher rend illisibles tous les liens déjà envoyés. Un lien figé dans `share.test.mjs` le vérifie. Pour changer le format, écrire une version 2 **à côté** de la première.

## Lecture méfiante

Un lien vient de n'importe qui : nombres bornés, listes limitées, noms débarrassés de `<>"` et des accents graves, meubles du catalogue seulement, 1 Mo au plus une fois décompressé. Coupé en route, il est annoncé comme tel au lieu d'être lu comme une phrase.

Piège rencontré : un mur de **hauteur 0** est une limite de pièce, pas un mur sans hauteur. Le test d'aller-retour a montré des terrasses entourées de murs pleins ; `given()` distingue 0 de l'absence.
