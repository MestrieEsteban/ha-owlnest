/**
 * lamp-shadows.ts — quelles ombres refaire, et quand.
 *
 * Refaire l'ombre d'une lampe redessine la maison jusqu'à six fois (une par
 * face autour d'elle). Three.js ne sait que tout refaire ou rien : au moindre
 * mur qui s'abaisse, chaque lampe y passait, même éteinte.
 *
 * Or l'ombre d'une lampe ne dépend que des objets autour d'elle. Ni de la
 * caméra, ni de son intensité. On refait donc seulement :
 *   - celles des lampes allumées ; les autres la referont en s'allumant ;
 *   - quand un objet a bougé, et une seule fois, quand il a fini de bouger.
 * L'ombre du soleil, elle, suit le mouvement : c'est celle qu'on regarde.
 */

import type * as THREE from 'three';

/** Une lumière dont l'ombre se gère à part. */
export type Casting = THREE.Light & { shadow?: THREE.LightShadow };

/** En dessous, une lampe n'éclaire rien. */
const DARK = 0.005;

export class ShadowPlanner {
  /** Le numéro de l'état de la maison : chaque lampe retient celui de sa dernière ombre. */
  private state = 1;
  private sun = true;
  private drawn = new WeakMap<object, number>();
  /** Des lampes attendent, pour refaire leur ombre, que tout s'arrête de bouger. */
  waiting = false;

  /** Un objet a bougé, ou a changé : toutes les ombres sont à revoir. */
  moved(): void { this.state++; this.sun = true; }

  /** Seul le soleil a tourné : celles des lampes restent bonnes. */
  sunMoved(): void { this.sun = true; }

  /**
   * Juste avant une image : marque les ombres à refaire, et dit s'il y en a.
   * `busy` : la maison bouge encore.
   */
  prepare(sun: Casting | undefined, lamps: Iterable<Casting>, busy: boolean): boolean {
    let any = false;
    if (sun?.shadow) {
      sun.shadow.autoUpdate = false;
      if (this.sun && sun.castShadow) { sun.shadow.needsUpdate = true; any = true; }
    }
    this.sun = false;
    this.waiting = false;
    for (const lamp of lamps) {
      const s = lamp.shadow;
      if (!s || !lamp.castShadow) continue;
      s.autoUpdate = false;
      if (s.map && this.drawn.get(lamp) === this.state) continue;
      if (!lamp.visible || lamp.intensity < DARK) continue;
      // Une ombre d'il y a un instant vaut mieux qu'une image qui saccade ; pas d'ombre du tout, non.
      if (busy && s.map) { this.waiting = true; continue; }
      s.needsUpdate = true;
      this.drawn.set(lamp, this.state);
      any = true;
    }
    return any;
  }
}
