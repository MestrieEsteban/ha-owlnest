---
tags: [architecture, explorer]
---

# Voir demain

La barre de « Revoir la journée », un cran plus loin que maintenant : les prochaines 24 heures, puis demain. Voir [[Explorer la maison]].

## Un historique du futur

On ne simule pas une maison : on **fabrique un historique** de ce qui devrait arriver, au même format que celui de Home Assistant. Tout ce qui sait montrer hier sait montrer demain, sans une ligne de plus : le soleil, les volets, la neige, la vidéo.

Trois sources, de la moins sûre à la plus sûre :

1. **Les habitudes** (`ahead.ts`) : les huit derniers jours, le même genre de jour d'abord (un samedi n'est pas un lundi). Il faut au moins deux jours d'historique.
2. **La météo annoncée**, heure par heure ou jour par jour.
3. **Les automatisations** (`auto/foresee.ts`) qui partent à une heure ou avec le soleil : on déroule leurs conditions et leurs actions sur la maison telle qu'elle devrait être à ce moment-là.

## Les règles

- **Dire d'où ça vient** : « d'habitude », ou le nom de l'automatisation. Sans ça, on croit à une promesse.
- **Moins de trois minutes n'est pas une habitude**, sauf pour les portes et les serrures. Trouvé sur une vraie maison : une lampe de deux minutes, sept jours sur huit, donnait un clignotement annoncé.
- **Une condition qu'on ne sait pas lire** (un modèle) ne vaut ni oui ni non. Rien ne bouge, mais si la chose arrive tous les jours à l'heure de l'automatisation, on la lui attribue.
- Les détecteurs de mouvement restent muets : annoncer « mouvement à 18 h 12 » n'aide personne.
- « Cette nuit », dit à une heure du matin, c'est **maintenant**.

## Mesuré

| | |
|---|---|
| maison de démonstration | 0,05 à 0,45 s |
| vraie maison, 36 appareils suivis | **0,96 s**, 6 s la toute première fois |
| météo annoncée, vraie maison | 0,25 s |
| moments trouvés, vraie maison | 42 sur 24 h, 46 pour demain |

## Ce qu'on ne sait pas prévoir

Les déclencheurs `time_pattern`, les `schedule`, les agendas, les réactions en chaîne (une automatisation qui en déclenche une autre) et les jours fériés. Les mesures (températures, puissances) rejouent la veille.
