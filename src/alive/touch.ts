/**
 * alive/touch.ts — l'appareil sous le doigt.
 *
 * On touche la télé du salon comme en vrai : son meuble suffit, sans chercher
 * sa pastille. Un mur debout, une porte fermée ou une armoire devant arrêtent
 * le doigt ; une vitre, non.
 */
import type { PlanDoc, PlanItem } from '../plan/types';
import { segmentCross, type Pt } from '../plan/geometry';
import { heightOf, isBoundary, openingPoint, wallEnds } from '../plan/graph';
import { itemElevation, itemSize } from '../plan/furniture';
import { catalogItem } from '../plan/catalog';
import type { LiveSpot } from './spots';

/** Un point ou une direction dans le repère de l'étage : `y` est la hauteur, `z` le `y` du plan. */
export interface P3 { x: number; y: number; z: number }

export interface Seen {
  /** Ce qu'on voit de ce mur : un mur baissé n'arrête le doigt qu'à son pied. */
  tall: (wall: number) => number;
  /** Cette porte est-elle ouverte ? */
  open: (opening: string) => boolean;
  /** Ce meuble a disparu avec son mur. */
  hidden: (item: PlanItem) => boolean;
}

/** Un doigt est moins précis qu'un regard. */
const FINGER = 0.05;

/** À quelle distance ce rayon entre dans l'emprise d'un meuble ; `null` : il passe à côté. */
export function through(doc: PlanDoc, it: PlanItem, from: P3, dir: P3, slack = 0): number | null {
  const { w, d, h } = itemSize(it), y = itemElevation(doc, it), r = (it.rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const px = from.x - it.x, pz = from.z - it.y;
  const at = [px * c + pz * s, from.y - y, -px * s + pz * c], to = [dir.x * c + dir.z * s, dir.y, -dir.x * s + dir.z * c];
  const low = [-w / 2 - slack, -slack, -d / 2 - slack], high = [w / 2 + slack, h + slack, d / 2 + slack];
  let near = 0, far = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(to[i]) < 1e-9) { if (at[i] < low[i] || at[i] > high[i]) return null; continue; }
    const a = (low[i] - at[i]) / to[i], b = (high[i] - at[i]) / to[i];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : null;
}

/** Un mur arrête-t-il le rayon avant cette distance ? */
export function walled(doc: PlanDoc, from: P3, dir: P3, reach: number, seen: Pick<Seen, 'tall' | 'open'>): boolean {
  const a: Pt = { x: from.x, y: from.z }, b: Pt = { x: from.x + dir.x * reach, y: from.z + dir.z * reach };
  return doc.walls.some((w, i) => {
    if (isBoundary(doc, w)) return false;
    const [p, q] = wallEnds(doc, w), hit = segmentCross(a, b, p, q);
    if (!hit) return false;
    const y = from.y + dir.y * reach * hit.t;
    if (y < 0 || y > Math.min(seen.tall(i), heightOf(doc, w))) return false;
    // Par une fenêtre ou une porte ouverte, on voit la suite.
    return !doc.openings.some((o) => {
      if (o.wall !== w.id || y < o.sill || y > o.sill + o.height) return false;
      const m = openingPoint(doc, o);
      return !!m && Math.hypot(hit.p.x - m.x, hit.p.y - m.y) < o.width / 2 && (o.kind !== 'door' || o.style === 'glazed' || seen.open(o.id));
    });
  });
}

/** Une armoire cache ce qui est derrière elle ; une chaise ou une plante, non. (L'œil dans l'armoire voit au travers.) */
const hides = (it: PlanItem) => { const { w, d, h } = itemSize(it), c = catalogItem(it.model); return h > 1.2 && w > 0.4 && d > 0.25 && !c?.ceiling && !c?.light && !/plant/i.test(it.model); };

/** Le meuble vivant que ce rayon touche, et à quelle distance. `limit` : jusqu'où va le bras. */
export function touched(doc: PlanDoc, spots: readonly LiveSpot[], from: P3, dir: P3, seen: Seen, limit = Infinity): { spot: LiveSpot; at: number } | null {
  let best: { spot: LiveSpot; at: number } | null = null;
  for (const spot of spots) {
    if (!spot.item || !spot.entities.length || seen.hidden(spot.item)) continue;
    const at = through(doc, spot.item, from, dir, FINGER);
    if (at !== null && at < limit && (!best || at < best.at)) best = { spot, at };
  }
  if (!best || walled(doc, from, dir, best.at, seen)) return null;
  const { spot, at } = best;
  const behind = (doc.items ?? []).some((it) => { if (it.id === spot.item!.id || !hides(it) || seen.hidden(it)) return false; const d = through(doc, it, from, dir); return !!d && d < at - 0.1; });
  return behind ? null : best;
}
