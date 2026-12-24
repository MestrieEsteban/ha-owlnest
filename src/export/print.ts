/**
 * export/print.ts — sa maison en morceaux à imprimer.
 *
 * Un morceau par niveau (sa dalle, ses murs percés, ses escaliers, ses meubles)
 * et le toit, à empiler comme des boîtes : on soulève l'étage pour voir le
 * rez-de-chaussée. Chaque dalle ferme aussi ce qui dépasse en dessous (le toit
 * plat du garage). Rien ne demande de support : tout est droit, et les portes
 * sont des ponts d'un centimètre.
 */
import type { PlanDoc, PlanItem } from '../plan/types';
import { type Pt, clipAlong, norm, sub } from '../plan/geometry';
import { heightOf, isBoundary, openingFits, wallEnds } from '../plan/graph';
import { SLAB, byHeight, floorViews, isBasement, type FloorView } from '../plan/floors';
import { PARAPET, ROOF_EAVE, ROOF_SLOPE, covered, footprintOf, indoorSides, openRuns } from '../plan/house';
import { hipRoof, offset, planOutline } from '../plan/roof';
import { wallFootprints } from '../plan/footprint';
import { layout, stairRise, toPlan, wellCorners } from '../plan/stairs';
import { isFlat, itemElevation, itemSize, supportOf } from '../plan/furniture';
import { catalogItem } from '../plan/catalog';
import { type Shape, relief } from './relief';
import { type Slab, heal, weld } from './solid';

export interface PrintOptions {
  /** 100 : au 1:100, un mètre fait un centimètre. */
  scale: number;
  /** Les murs coupés à mi-hauteur, pour bien voir les pièces. */
  low: boolean;
  furniture: boolean;
}

export interface PrintPiece {
  id: string;
  name: string;
  /** En millimètres, posé dans le coin (0, 0, 0) : x à droite, y au fond, z en haut. Trois sommets par triangle. */
  tris: Float32Array;
  /** Où commence chaque volume fermé, en triangles : la maison, puis chaque meuble. */
  shells: number[];
  size: [number, number, number];
  /** Poids de plastique, à peu près. */
  grams: number;
}

/** Le mur le plus fin qui s'imprime bien avec une buse de 0,4. */
const THIN = 1;
const LOW = 1.2;
const PLA = 1.24e-3;
// Les densités (`dense`) viennent d'une vraie découpe dans Bambu Studio : 155 g sans meubles, 172 g avec.
/** Un détail de meuble plus petit ne se verrait pas. */
const CELL = 0.5, MAX_NODES = 140_000;

/** Des murs assez épais pour l'imprimante, sans toucher au plan. */
function thick(doc: PlanDoc, min: number): PlanDoc {
  return { ...doc, wallThickness: Math.max(doc.wallThickness, min), walls: doc.walls.map((w) => (w.thickness === undefined ? w : { ...w, thickness: Math.max(w.thickness, min) })) };
}

/** Les murs d'un niveau, percés : pleins entre les ouvertures, allège dessous, linteau dessus. */
function walls(doc: PlanDoc, y0: number, cut: number): Slab[] {
  const feet = wallFootprints(doc), out: Slab[] = [];
  for (const w of doc.walls) {
    const foot = feet.get(w.id);
    if (!foot || foot.length < 3 || isBoundary(doc, w)) continue;
    const [a, b] = wallEnds(doc, w), dir = norm(sub(b, a)), full = heightOf(doc, w), H = Math.min(full, cut);
    const holes = doc.openings.filter((o) => o.wall === w.id && openingFits(doc, o)).map((o) => ({ u0: o.offset - o.width / 2, u1: o.offset + o.width / 2, sill: Math.min(o.sill, H), top: Math.min(o.sill + o.height, H) })).sort((p, q) => p.u0 - q.u0);
    const block = (from: number, to: number, z0: number, z1: number) => { if (z1 - z0 > 0.02 && to > from) out.push({ poly: clipAlong(foot, a, dir, from, to), z0: y0 + z0, z1: y0 + z1 }); };
    let at = -1e3;
    for (const h of holes) {
      block(at, h.u0, 0, H);
      block(h.u0, h.u1, 0, h.sill);
      block(h.u0, h.u1, h.top, H);
      at = Math.max(at, h.u1);
    }
    block(at, 1e3, 0, H);
  }
  return out;
}

/** Ce qui ferme un niveau par le dessus : ses pièces couvertes, ses façades, et le muret là où rien ne se pose. */
function lid(doc: PlanDoc, above: Pt[][], thickness: number, edge: boolean): Slab[] {
  const rooms = covered(doc), feet = wallFootprints(doc), out: Slab[] = rooms.map((poly) => ({ poly, z0: 0, z1: thickness }));
  for (const w of doc.walls) { const foot = feet.get(w.id); if (foot && foot.length > 2 && !isBoundary(doc, w) && indoorSides(doc, rooms, w)) out.push({ poly: foot, z0: 0, z1: thickness }); }
  if (edge) for (const r of openRuns(doc, above)) {
    const [a, b] = wallEnds(doc, r.wall);
    out.push({ poly: clipAlong(r.foot, a, norm(sub(b, a)), r.from <= 0 ? -1e3 : r.from, r.to >= r.length ? 1e3 : r.to), z0: 0, z1: thickness + PARAPET });
  }
  return out;
}

/** Le toit en pente, plein, sur un dessous plat : il s'imprime tel quel. */
function slopedRoof(doc: PlanDoc, skirt: number): { tris: Float64Array; volume: number } | null {
  const outline = planOutline(doc);
  if (outline.length < 3) return null;
  const strips = hipRoof(offset(outline, ROOF_EAVE), ROOF_SLOPE);
  if (!strips.length) return null;
  const out: number[] = [];
  let volume = 0;
  const tri = (a: [Pt, number], b: [Pt, number], c: [Pt, number]) => {
    const s = (b[0].x - a[0].x) * (c[0].y - a[0].y) - (c[0].x - a[0].x) * (b[0].y - a[0].y);
    if (Math.abs(s) < 1e-9) return;
    const [p, q, r] = s > 0 ? [a, b, c] : [a, c, b];
    out.push(p[0].x, p[0].y, skirt + p[1], q[0].x, q[0].y, skirt + q[1], r[0].x, r[0].y, skirt + r[1]);
    // La même forme, à plat, dessous.
    out.push(p[0].x, p[0].y, 0, r[0].x, r[0].y, 0, q[0].x, q[0].y, 0);
    volume += (Math.abs(s) / 2) * (skirt + (p[1] + q[1] + r[1]) / 3);
  };
  for (const { pts: [a, b, c, d], h0, h1 } of strips) {
    tri([a, h0], [b, h0], [c, h1]);
    tri([a, h0], [c, h1], [d, h1]);
    if (h0 > 1e-9) continue;
    // Le chant, tout autour : un bord mince comme une lame ne tiendrait pas sur le plateau.
    const turn = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y) > 0, [p, q] = turn ? [a, b] : [b, a];
    out.push(p.x, p.y, 0, q.x, q.y, 0, q.x, q.y, skirt, p.x, p.y, 0, q.x, q.y, skirt, p.x, p.y, skirt);
  }
  return { tris: heal(Float64Array.from(out)), volume };
}

/** Les meubles qui se tiennent debout : pas les tapis, ni ce qui pend ou s'accroche. */
export function standing(doc: PlanDoc): PlanItem[] {
  const stands = (i: PlanItem, depth = 0): boolean => {
    const c = catalogItem(i.model);
    if (c?.ceiling || c?.wall !== undefined || isFlat(i) || depth > 4) return false;
    if (itemElevation(doc, i) < 0.3) return true;
    // Posé sur un meuble : seulement si ce meuble s'imprime aussi.
    const under = supportOf(doc, i);
    return !!under && stands(under, depth + 1);
  };
  return (doc.items ?? []).filter((i) => stands(i));
}

/** Tout ce qui se pose sur un plan, du bas vers le haut, prêt pour l'imprimante. */
export function printPieces(plan: PlanDoc, o: PrintOptions, shapes: ReadonlyMap<string, Shape> = new Map(), names: { ground: string; roof: string } = { ground: 'RDC', roof: 'Toit' }): PrintPiece[] {
  const mm = 1000 / o.scale, min = THIN / mm, slab = Math.min(3, Math.max(1.2, SLAB * mm)) / mm, cut = o.low ? LOW : Infinity;
  const views = byHeight(floorViews(plan, names.ground)).map((v) => ({ ...v, doc: thick(v.doc, min) })).filter((v) => v.doc.walls.some((w) => !isBoundary(v.doc, w)));
  const out: PrintPiece[] = [];
  const pack = (id: string, name: string, parts: { tris: ArrayLike<number>; volume: number; dense: number }[]) => {
    const total = parts.reduce((s, p) => s + p.tris.length, 0);
    if (!total) return;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], tris = new Float32Array(total), shells: number[] = [];
    let at = 0;
    for (const p of parts) {
      if (!p.tris.length) continue;
      // Deux meubles de cuisine côte à côte ont des coins au même point exact : un logiciel les prendrait pour une seule
      // forme mal cousue. Chacun est décalé de quelques millièmes de millimètre.
      const n = shells.push(at / 9) - 1, dx = 0.004 * (n % 13), dy = 0.004 * (Math.floor(n / 13) % 13), dz = 0.003 * (n % 7);
      for (let t = 0; t < p.tris.length; t += 9) {
        // Le plan se lit vers le bas : on le retourne, et chaque triangle avec lui.
        for (const k of [0, 6, 3]) { tris[at++] = p.tris[t + k] * mm + dx; tris[at++] = -p.tris[t + k + 1] * mm + dy; tris[at++] = p.tris[t + k + 2] * mm + dz; }
      }
    }
    for (let i = 0; i < tris.length; i++) { lo[i % 3] = Math.min(lo[i % 3], tris[i]); hi[i % 3] = Math.max(hi[i % 3], tris[i]); }
    for (let i = 0; i < tris.length; i++) tris[i] -= lo[i % 3];
    out.push({ id, name, tris, shells, size: [0, 1, 2].map((k) => hi[k] - lo[k]) as [number, number, number], grams: parts.reduce((s, p) => s + p.volume * p.dense, 0) * mm ** 3 * PLA });
  };
  // Un relief trop fin pèserait des dizaines de mégaoctets : le pas s'élargit avec la surface à couvrir.
  const area = o.furniture ? views.reduce((s, v) => s + standing(v.doc).reduce((q, i) => { const z = itemSize(i); return q + z.w * z.d; }, 0), 0) : 0;
  const cell = Math.max(CELL / mm, Math.sqrt(area / MAX_NODES));
  views.forEach((v: FloorView, k) => {
    const { doc } = v, below = views[k - 1], up = views[k + 1], slabs: Slab[] = footprintOf(doc).map((poly) => ({ poly, z0: 0, z1: slab })), cuts: Slab[] = [];
    if (below && !o.low) slabs.push(...lid(below.doc, footprintOf(doc), slab, !isBasement(below)));
    for (const s of below?.doc.stairs ?? []) cuts.push({ poly: wellCorners(s, v.elevation - below.elevation), z0: -1, z1: slab });
    slabs.push(...walls(doc, slab, cut));
    for (const s of doc.stairs ?? []) {
      // Les dernières marches s'arrêtent sous la dalle d'au-dessus : dans la trémie, elles empêcheraient l'étage de se poser.
      const rise = up ? up.elevation - v.elevation : stairRise(doc), most = up && !o.low ? rise - SLAB : rise;
      for (const step of layout(s, rise).steps) slabs.push({ poly: step.poly.map((p) => toPlan(s, p)), z0: 0, z1: slab + Math.min(step.top, most) });
    }
    const house = weld(slabs, cuts), parts = [{ ...house, dense: 0.95 }];
    if (o.furniture) for (const i of standing(doc)) {
      const shape = shapes.get(i.model), base = slab + itemElevation(doc, i);
      // Le pied d'un meuble plonge dans la dalle, même posé sur un tapis qu'on n'imprime pas.
      if (shape) parts.push({ ...relief(shape, i, itemSize(i), cell, base, base < slab + 0.3 ? slab / 2 : base - 0.06), dense: 0.3 });
    }
    pack(v.id, v.name, parts);
  });
  const top = views[views.length - 1];
  if (top && !o.low && !isBasement(top)) {
    const sloped = plan.roof === 'hip' ? slopedRoof(top.doc, THIN / mm) : null;
    pack('roof', names.roof, [sloped ? { ...sloped, dense: 0.3 } : { ...weld(lid(top.doc, [], slab, true)), dense: 0.95 }]);
  }
  return out;
}

// ── Sur le plateau ──────────────────────────────────────────────────────────

export interface Placed { piece: number; plate: number; x: number; y: number; turned: boolean }
const MARGIN = 4, GAP = 6;

interface Layout { placed: Placed[]; plates: number; big: number[] }

/** Range les morceaux sur un ou plusieurs plateaux. `big` : ceux qui n'y tiennent pas. */
export function arrange(sizes: readonly (readonly [number, number])[], bed: number): Layout {
  const by = (f: (s: readonly [number, number]) => number) => sizes.map((_, i) => i).sort((a, b) => f(sizes[b]) - f(sizes[a]));
  // Quelques ordres possibles, et on garde celui qui prend le moins de plateaux.
  return [by((s) => Math.max(...s)), by((s) => s[1]), by((s) => s[0]), by((s) => s[0] * s[1]), sizes.map((_, i) => i)].map((o) => shelve(sizes, bed, o)).reduce((a, b) => (b.plates < a.plates ? b : a));
}

/** Par rangées, dans cet ordre ; la dernière rangée d'un plateau peut encore s'épaissir. */
function shelve(sizes: readonly (readonly [number, number])[], bed: number, order: number[]): Layout {
  const room = bed - 2 * MARGIN, fits = (w: number, d: number) => w <= room + 1e-6 && d <= room + 1e-6;
  const rows: { plate: number; x: number; y: number; d: number }[] = [], tall: number[] = [];
  const placed: Placed[] = [], big: number[] = [];
  for (const i of order) {
    const [w, d] = sizes[i], ways: [number, number, boolean][] = [[w, d, false], [d, w, true]];
    if (!fits(w, d)) { big.push(i); const plate = tall.length; tall.push(Infinity); placed.push({ piece: i, plate, x: (bed - w) / 2, y: (bed - d) / 2, turned: false }); continue; }
    let done = false;
    for (const row of rows) for (const [a, b, turned] of ways) {
      const last = tall[row.plate] === row.y + row.d + GAP;
      if (done || row.x + a > room + 1e-6 || b > (last ? room - row.y : row.d) + 1e-6) continue;
      placed.push({ piece: i, plate: row.plate, x: MARGIN + row.x, y: MARGIN + row.y, turned });
      row.x += a + GAP;
      if (b > row.d) { row.d = b; tall[row.plate] = row.y + b + GAP; }
      done = true;
    }
    for (let plate = 0; !done; plate++) {
      const y = tall[plate] ?? 0;
      const way = ways.find(([a, b]) => a <= room + 1e-6 && y + b <= room + 1e-6);
      if (!way && plate < tall.length) continue;
      const [a, b, turned] = way ?? ways[0];
      placed.push({ piece: i, plate, x: MARGIN, y: MARGIN + y, turned });
      rows.push({ plate, x: a + GAP, y, d: b });
      tall[plate] = y + b + GAP;
      done = true;
    }
  }
  return { placed, plates: Math.max(1, tall.length), big };
}

/** Les échelles proposées, de la plus grande maison à la plus petite. */
export const SCALES = [25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000];

/** L'emprise de la plus grande pièce à poser sur le plateau, en mètres. */
export function reach(plan: PlanDoc): [number, number] {
  let w = 0, d = 0;
  for (const v of floorViews(plan)) {
    const pts = footprintOf(v.doc).flat();
    if (!pts.length) continue;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), more = plan.roof === 'hip' ? 2 * ROOF_EAVE : 0;
    w = Math.max(w, Math.max(...xs) - Math.min(...xs) + more);
    d = Math.max(d, Math.max(...ys) - Math.min(...ys) + more);
  }
  return [w, d];
}

/** Trois tailles : la plus grande qui tient sur le plateau, et les deux suivantes. */
export function scalesFor(plan: PlanDoc, bed: number): number[] {
  const long = Math.max(...reach(plan)), i = SCALES.findIndex((s) => (long * 1000) / s <= bed - 2 * MARGIN - 1);
  const k = i < 0 ? SCALES.length - 3 : Math.min(i, SCALES.length - 3);
  return SCALES.slice(k, k + 3);
}

