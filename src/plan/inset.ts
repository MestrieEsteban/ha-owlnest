/**
 * plan/inset.ts — le contour d'une pièce, au nu de ses murs.
 *
 * Le contour d'une pièce passe au milieu des murs. Pour peindre son sol ou ses
 * angles, il faut le rentrer de la moitié de chaque épaisseur, qui peut changer
 * d'un mur à l'autre.
 */
import type { PlanDoc, PlanWall } from './types';
import { isBoundary, thicknessOf } from './graph';
import { type Pt, add, mul, norm, perp, sub } from './geometry';

/** Le mur de chaque côté du contour ; `undefined` : aucun. */
export function wallsAround(doc: PlanDoc, nodes: readonly string[]): (PlanWall | undefined)[] {
  const n = nodes.length;
  return nodes.map((id, i) => { const next = nodes[(i + 1) % n]; return doc.walls.find((w) => (w.a === id && w.b === next) || (w.b === id && w.a === next)); });
}

/** Le contour rentré au nu des murs, plus `extra` mètres. */
export function insetRoom(doc: PlanDoc, nodes: readonly string[], poly: readonly Pt[], extra = 0, walls = wallsAround(doc, nodes)): Pt[] {
  const n = poly.length;
  let turn = 0;
  poly.forEach((p, i) => { const q = poly[(i + 1) % n]; turn += p.x * q.y - q.x * p.y; });
  const side = turn > 0 ? 1 : -1, gap = walls.map((w) => (w && !isBoundary(doc, w) ? thicknessOf(doc, w) / 2 : 0) + extra);
  return poly.map((p, i) => {
    const before = poly[(i + n - 1) % n], after = poly[(i + 1) % n], u = norm(sub(p, before)), v = norm(sub(after, p));
    const nu = mul(perp(u), side), nv = mul(perp(v), side), g0 = gap[(i + n - 1) % n], g1 = gap[i], den = u.x * v.y - u.y * v.x;
    if (Math.abs(den) < 1e-3) return add(p, mul(nv, g1));
    // Là où se croisent les deux côtés rentrés.
    const a = add(p, mul(nu, g0)), b = add(p, mul(nv, g1)), t = ((b.x - a.x) * v.y - (b.y - a.y) * v.x) / den;
    return add(a, mul(u, t));
  });
}
