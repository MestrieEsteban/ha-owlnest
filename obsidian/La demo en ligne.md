---
tags: [demo]
---

# La demo en ligne

`demo/`, publiée sur GitHub Pages à chaque push sur `main` (`.github/workflows/demo.yml`). La vraie carte sur un Home Assistant simulé (`fake-hass.ts`). Refaite le 24 décembre 2026.

## Le scénario

Tourner, allumer la lampe de chevet, ouvrir la porte (règle + caméra), aller dans une pièce, changer le ciel, puis « Et la vôtre ? » : le visiteur écrit une phrase, sa maison se construit, il repart avec son lien. Une adresse avec `#home=` montre la maison de quelqu'un d'autre.

## Une vie de quatre jours (25 décembre 2026)

La maison simulée a un passé : quatre jours d'historique, des automatisations qui se déclenchent vraiment, une météo, de quoi remplir chaque vue de [[Explorer la maison]]. **Une minute y dure une seconde.** On lance un film, le robot, le linge ou les volets, et on regarde.

Une adresse mène droit à une vue : `?show=visit`, `replay`, `tomorrow`, `talk`, `moods`, `autos`, `layers`, `alive`, `print`, `christmas`. `?show=none` ouvre la maison sans visite, c'est ce qu'il faut pour la piloter depuis un essai.

> [!warning] Une étape ne compte que ce que fait le visiteur
> Une lampe allumée par une automatisation de la démo validait « allumez la lampe ». L'étape écoute maintenant l'ordre, pas l'état.

## Ce qui était cassé

- **La visite s'arrêtait à l'étape 6** : elle cherchait les boutons de l'ancien éditeur d'après leur texte (`⊕ 🚪 ⚡`). Viser des attributs (`data-…`), jamais un libellé.
- Les bulles d'accueil de la carte se posaient par-dessus : `owlnest_tour_seen` est mis à 1 avant de la charger.
- **La démo publiée n'avait aucun meuble** : la carte les demande à `/owlnest_frontend/`, qui n'existe que dans Home Assistant. `vite.demo.config.js` les copie (4 Mo, chargés un par un) et donne l'adresse par `VITE_FURNITURE_URL`.

> [!tip] Essayer la version publiée, pas celle de dev
> `npm run build:demo`, copier `dist-demo` dans un dossier `ha-owlnest`, servir le dossier parent. Mesuré : aucun fichier manquant, 1,8 Mo, accueil en 1,4 s.

## Une seule maison, celle que la carte dessine

`home.ts` ne contient aucun plan : une phrase, puis les mêmes fonctions que la carte (`arrange`, `furnish`, `placeLights`, `placeDevices`). La démo ne peut pas montrer mieux que le produit, et profite de chaque progrès.
