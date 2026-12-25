---
tags: [architecture]
---

# Volets et appareils vivants

`src/shades/` et `src/alive/`. Deux modules qui **montrent** ce que Home Assistant rapporte et ne commandent rien. Voir aussi [[Ouvrants]] pour ce qui était déjà animé dans un modèle importé.

## Une maille par étage

Tous les volets d'un étage tiennent dans une seule maille. Chaque sommet connaît sa place fermée et le chemin vers sa place ouverte ; une petite texture dit où en est chaque volet. Bouger un volet ne recalcule aucune géométrie. Même principe pour les appareils.

| Maison de démonstration | appels de dessin |
|---|---|
| avant | 218 |
| avec tous les volets | 219 |
| avec les appareils vivants | 221 |

Ce qui s'anime demande 10 images par seconde en qualité haute, 6 en équilibrée, **0 en basse** (`_livingPace`).

## Rien à régler

- Un volet posé dans une pièce habille la fenêtre la plus proche. Le plan peut le dire lui-même (`cover` d'une ouverture) : un moteur pour trois fenêtres, ou une fenêtre qui n'a rien.
- Un appareil posé sur son meuble, ou rangé dans la même pièce de Home Assistant, l'anime. Sinon, « S'anime avec » dans le plan.
- **Toucher un meuble ouvre sa fiche**, sans rien commander : une télé n'est pas un interrupteur.

## Les moteurs muets

Certains moteurs (Somfy RTS) ne disent jamais où ils en sont : leur état reste `unknown`. L'intégration retient le dernier ordre passé par Home Assistant (`orders.py`) et le dit aux cartes ouvertes. Un ordre donné avec la télécommande du volet reste inconnu, et la journée revue ne connaît pas leur passé.

## Dans le doute, rien ne bouge

Une prise toujours allumée ne prouve pas que le linge tourne : il faut un capteur « en marche » ou une puissance. La tournée du robot est plausible, pas exacte : Home Assistant dit qu'il travaille, parfois dans quelle pièce, jamais où.

## Limites

- Seulement sur un logement dessiné, avec les meubles du catalogue, 48 appareils à la fois au plus.
- L'inclinaison des lames n'est pas montrée.
- Une colonne lave-linge et sèche-linge choisie à la main suit un seul appareil pour les deux tambours.
- La pastille du robot reste à sa base, et une journée revue plafonne sa vitesse.
- On ne touche que les appareils du niveau regardé.
