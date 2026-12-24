/**
 * light-budget.ts — choix des ancres qui éclairent vraiment la scène.
 *
 * Three.js recompile les shaders dès que le nombre de lumières *visibles*
 * change. On garde donc un ensemble fixe (`owlnestReal`) borné par le profil
 * qualité ; hors budget, seule la pastille (et les vitres la nuit) réagit.
 */

export interface LightBudgetOpts<T> {
  floorOf: (entry: T) => number;
  activeFloor: number;
  /** Allumée côté HA / intensité cible — prioritaire sur une lampe éteinte. */
  isOn: (entry: T) => boolean;
}

/**
 * Ordre d'attribution du budget : étage actif, puis allumées, puis ordre d'origine.
 * Stable : à égalité, l'indice d'entrée départage.
 */
export function rankLightBudgetEntries<T>(
  entries: readonly T[],
  opts: LightBudgetOpts<T>,
): T[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const aFloor = opts.floorOf(a.entry) === opts.activeFloor ? 0 : 1;
      const bFloor = opts.floorOf(b.entry) === opts.activeFloor ? 0 : 1;
      if (aFloor !== bFloor) return aFloor - bFloor;
      const aOn = opts.isOn(a.entry) ? 0 : 1;
      const bOn = opts.isOn(b.entry) ? 0 : 1;
      if (aOn !== bOn) return aOn - bOn;
      return a.index - b.index;
    })
    .map(({ entry }) => entry);
}

export interface LightSlotOpts<T> extends LightBudgetOpts<T> {
  /** Ce que l'ancre apporte au rendu (types de lumières, ombres). */
  shapeOf: (entry: T) => string;
}

/**
 * Redonne les places quand des lampes s'allument, en bougeant le moins possible.
 *
 * Une lampe allumée sans place prend celle d'une lampe qui n'éclaire pas l'étage
 * regardé, de préférence de la même forme : échanger un spot contre un point
 * change le nombre de lumières de chaque type, et recompile tous les shaders.
 */
export function reassignLightSlots<T>(entries: readonly T[], held: ReadonlySet<T>, opts: LightSlotOpts<T>): Set<T> {
  const next = new Set(held);
  const useful = (e: T) => opts.isOn(e) && opts.floorOf(e) === opts.activeFloor;
  for (const e of entries) {
    if (next.has(e) || !useful(e)) continue;
    const free = [...next].filter((h) => !useful(h));
    const victim = free.find((h) => opts.shapeOf(h) === opts.shapeOf(e)) ?? free[0];
    if (victim === undefined) break;
    next.delete(victim);
    next.add(e);
  }
  return next;
}
