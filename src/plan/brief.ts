/**
 * plan/brief.ts — d'une description simple à un plan qui tient debout.
 *
 * Celui qui décrit (une IA devant une photo, le plus souvent) se trompe de
 * quelques pour cent : deux pièces voisines ne se touchent pas tout à fait,
 * une autre déborde sur sa voisine, le couloir est oublié. Copier ses chiffres
 * tels quels donnerait des murs en double et des trous.
 *
 * On procède donc comme un dessinateur :
 *   1. l'échelle, d'après les mesures écrites sur le plan (ou, à défaut, la
 *      taille habituelle des pièces) ;
 *   2. les bords qui devraient être le même mur sont réunis ;
 *   3. le sol est découpé en cases, et chaque case donnée à une seule pièce :
 *      plus de chevauchement possible, et les vides se voient ;
 *   4. les murs sont les frontières entre ces cases ;
 *   5. portes et fenêtres se posent sur le mur le plus proche qui convienne.
 *
 * Le résultat est un plan ordinaire, qu'on retouche dans l'éditeur.
 */

import { t } from '../i18n';
import { type Pt, sub, add, mul, norm, perp, dist, project, area, pointInPolygon, insidePoint, centroid, round3 } from './geometry';
import type { PlanDoc, PlanFloor, PlanOpening, PlanWall, PlanItem, PlanStair, OpeningKind } from './types';
import { emptyPlan, OPENING_DEFAULTS } from './types';
import {
  newId, faces, wallEnds, wallLength, wallAt, addWall, settle, closeGaps, cleanup, isBoundary, reconcileRooms, polygonArea, type Face,
} from './graph';
import { ROOM_TYPES, roomTypeOf, normalizeName, type RoomType } from './rooms';
import { SLAB, floorViews, byHeight } from './floors';
import { catalogItem } from './catalog';
import { stairRise, wellCorners } from './stairs';
import {
  readBrief, type HomeBrief, type BriefFloor, type BriefOpening, type BriefRoom, type Side,
} from './brief-read';

/** Un mur repéré sur l'image (voir trace.ts) : sa position, et d'où à où il va. */
export interface GuideLine { v: number; lo: number; hi: number }
export interface Guides { x: GuideLine[]; y: GuideLine[] }

export interface BriefOptions {
  /** Le plan qu'on modifie : couleurs, meubles et réglages sont repris de lui. */
  base?: PlanDoc;
  /** Hauteur sur largeur de l'image, si elle n'a pas été envoyée carrée. */
  aspect?: number;
  /** Les murs vus sur l'image, dans l'unité de la description : ils corrigent l'IA au pixel. */
  guides?: Guides;
  /** Ajouter portes et fenêtres quand la description n'en dit rien (oui par défaut). */
  complete?: boolean;
  /** Mètres par unité, quand la personne a donné une mesure elle-même. */
  unit?: number;
}

export interface BriefReport {
  floors: number;
  rooms: number;
  doors: number;
  windows: number;
  /** Surface habitable, en m² (sans garage ni terrasse). */
  area: number;
  /** Ouvertures décrites qu'aucun mur ne pouvait porter. */
  dropped: number;
  /** D'où vient l'échelle : dite, mesurée sur le plan, ou devinée. */
  scale: 'given' | 'measured' | 'guessed';
  /** Mètres par unité de la description. */
  unit: number;
  /** Désaccord entre les mesures lues (0,1 : elles diffèrent de 10 %). */
  spread: number;
  /** Portes et fenêtres ajoutées d'office. */
  added: number;
  notes?: string;
}

export interface BriefResult {
  plan: PlanDoc;
  report: BriefReport;
  /** Où tombe l'image de chaque niveau, en mètres : pour la glisser sous le plan. */
  image: { x: number; y: number; width: number; height: number }[];
  /** Les meubles et lampes demandés, pièce par pièce (posés par `furnish.ts`). */
  wanted: Map<string, string[]>;
  /** Les lampes à relier, avec la pièce où elles vont. */
  lights: { floor: number; room?: string; at?: Pt; entity?: string; item?: string }[];
}

// ── 1. L'échelle ───────────────────────────────────────────────────────────

/** Surface courante de chaque pièce, en m². Ne sert que si rien ne donne l'échelle. */
const USUAL: Record<RoomType, number> = {
  living: 24, kitchen: 10, dining: 13, bedroom: 11.5, bathroom: 5.5, toilet: 1.6, entrance: 5, corridor: 4.5,
  office: 9, laundry: 5, garage: 17, terrace: 12, storage: 3,
};

const bounds = (pts: readonly Pt[]) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
};

function median(list: { k: number; w: number }[]): number {
  const s = [...list].sort((a, b) => a.k - b.k);
  const half = s.reduce((n, x) => n + x.w, 0) / 2;
  let run = 0;
  for (const x of s) { run += x.w; if (run >= half) return x.k; }
  return s[s.length - 1]?.k ?? 1;
}

/** Combien de mètres vaut une unité de la description. */
function measureScale(brief: HomeBrief): { unit: number; how: BriefReport['scale']; spread: number } {
  const rooms = brief.floors.flatMap((f) => f.rooms);
  const box = bounds(rooms.flatMap((r) => r.polys.flat()));
  const surface = (r: BriefRoom) => r.polys.reduce((s, p) => s + Math.abs(area(p)), 0);
  const found: { k: number; w: number }[] = [];
  for (const r of rooms) {
    const b = bounds(r.polys.flat());
    if (b.w <= 0 || b.h <= 0) continue;
    if (r.width && r.depth) {
      // « 4,10 × 3,20 » : les plans n'écrivent pas toujours la largeur d'abord.
      const straight = [r.width / b.w, r.depth / b.h], turned = [r.depth / b.w, r.width / b.h];
      const off = (q: number[]) => Math.abs(Math.log(q[0] / q[1]));
      const best = off(straight) <= off(turned) + 0.05 ? straight : turned;
      found.push({ k: Math.sqrt(best[0] * best[1]), w: off(best) < 0.35 ? 2 : 0.5 });
    } else if (r.width) found.push({ k: r.width / b.w, w: 1 });
    else if (r.depth) found.push({ k: r.depth / b.h, w: 1 });
    if (r.area) found.push({ k: Math.sqrt(r.area / surface(r)), w: 2 });
  }
  if (brief.width) found.push({ k: brief.width / box.w, w: 3 });
  const inMeters = brief.units === 'm' && box.w < 80 && box.h < 80;
  if (inMeters) {
    // Des mètres annoncés : on les croit, sauf si les mesures écrites disent clairement autre chose.
    const k = found.length ? median(found) : 1;
    if (Math.abs(Math.log(k)) < 0.35) return { unit: 1, how: 'given', spread: 0 };
    return { unit: k, how: 'measured', spread: 0 };
  }
  if (found.length) {
    const k = median(found);
    return { unit: k, how: 'measured', spread: median(found.map((f) => ({ k: Math.abs(f.k / k - 1), w: f.w }))) };
  }
  const guess = median(rooms.filter((r) => surface(r) > 0).map((r) => ({
    k: Math.sqrt((r.type ? USUAL[r.type] : 10) / surface(r)),
    // Une chambre a partout à peu près la même taille ; un salon ou un garage, non.
    w: r.type === 'bedroom' || r.type === 'bathroom' ? 3 : r.type === 'toilet' ? 2 : 1,
  })));
  // Des centimètres ou des millimètres : la devinette tombe tout près d'une valeur ronde.
  if (brief.units === 'm') for (const round of [0.01, 0.001]) if (Math.abs(Math.log(guess / round)) < 0.5) return { unit: round, how: 'given', spread: 0 };
  return { unit: guess, how: 'guessed', spread: 0 };
}

// ── 2. Les bords qui sont le même mur ──────────────────────────────────────

/** Un bord de pièce : vertical (`axis` 0, à l'abscisse `v`) ou horizontal (1). */
interface Edge { axis: 0 | 1; v: number; lo: number; hi: number; side: 1 | -1; shape: number }

/** Un contour à angles droits : ses bords, tour à tour verticaux et horizontaux. `null` s'il a un vrai biais. */
function squareUp(poly: readonly Pt[]): { axis: 0 | 1; v: number; l: number }[] | null {
  const out: { axis: 0 | 1; v: number; l: number }[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const dx = Math.abs(q.x - p.x), dy = Math.abs(q.y - p.y), l = Math.hypot(dx, dy);
    if (l < 0.05) continue;
    if (dx <= l * 0.2) out.push({ axis: 0, v: (p.x + q.x) / 2, l });
    else if (dy <= l * 0.2) out.push({ axis: 1, v: (p.y + q.y) / 2, l });
    // Un petit pan coupé : le coin redevient droit.
    else if (l > 0.6) return null;
  }
  for (let i = 0; i < out.length && out.length > 1;) {
    const j = (i + 1) % out.length;
    if (out[i].axis !== out[j].axis) { i++; continue; }
    const a = out[i], b = out[j];
    out[i] = { axis: a.axis, v: (a.v * a.l + b.v * b.l) / (a.l + b.l), l: a.l + b.l };
    out.splice(j, 1);
    if (j < i) i--;
    i = Math.max(0, i - 1);
  }
  return out.length >= 4 && out.length % 2 === 0 ? out : null;
}

/** Les sommets d'un contour, depuis ses bords. */
const cornersOf = (edges: readonly { axis: 0 | 1; v: number }[]): Pt[] =>
  edges.map((e, i) => {
    const prev = edges[(i - 1 + edges.length) % edges.length];
    return e.axis === 0 ? { x: e.v, y: prev.v } : { x: prev.v, y: e.v };
  });

/**
 * Réunit les bords qui sont le même mur. Deux pièces face à face peuvent être
 * séparées par l'épaisseur du mur (`gap`) ; deux bords simplement alignés
 * doivent être presque confondus (`near`). Les deux bords opposés d'une même
 * pièce ne se rejoignent jamais : elle disparaîtrait.
 */
function align(edges: Edge[], near: number, gap: number): number[] {
  const parent = edges.map((_, i) => i);
  const members = edges.map((_, i) => [i]);
  const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const pairs: { i: number; j: number; cost: number }[] = [];
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const a = edges[i], b = edges[j];
      if (a.axis !== b.axis) continue;
      const d = Math.abs(a.v - b.v);
      if (d > gap) continue;
      const facing = a.side !== b.side && Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 0.2;
      if (!facing && d > near) continue;
      pairs.push({ i, j, cost: facing ? d * 0.5 : d });
    }
  }
  pairs.sort((p, q) => p.cost - q.cost);
  for (const { i, j } of pairs) {
    const a = find(i), b = find(j);
    if (a === b) continue;
    const all = [...members[a], ...members[b]];
    const vs = all.map((k) => edges[k].v);
    if (Math.max(...vs) - Math.min(...vs) > gap * 1.15) continue;
    if (all.some((p) => all.some((q) => p < q && edges[p].shape === edges[q].shape
      && (edges[p].side !== edges[q].side || Math.abs(edges[p].v - edges[q].v) > near)))) continue;
    parent[b] = a;
    members[a] = all;
  }
  return edges.map((_, i) => {
    const group = members[find(i)].map((k) => edges[k]);
    const mean = (list: Edge[]) => {
      const w = list.reduce((s, e) => s + Math.max(0.1, e.hi - e.lo), 0);
      return list.reduce((s, e) => s + e.v * Math.max(0.1, e.hi - e.lo), 0) / w;
    };
    // Le mur passe au milieu de l'écart entre les pièces de part et d'autre.
    const left = group.filter((e) => e.side < 0), right = group.filter((e) => e.side > 0);
    return left.length && right.length ? (mean(left) + mean(right)) / 2 : mean(group);
  });
}

/** Cale chaque position sur le mur vu dans l'image le plus proche, sans jamais croiser ses voisines. */
function snapToGuides(edges: Edge[], values: number[], guides: { x: GuideLine[]; y: GuideLine[] }, reach: number) {
  for (const axis of [0, 1] as const) {
    const lines = axis === 0 ? guides.x : guides.y;
    const spots = [...new Set(values.filter((_, i) => edges[i].axis === axis))].sort((a, b) => a - b);
    const options = spots.flatMap((v) => {
      const own = edges.filter((e, i) => e.axis === axis && values[i] === v);
      return lines.flatMap((g) => {
        const d = Math.abs(g.v - v);
        const shared = own.reduce((s, e) => s + Math.max(0, Math.min(e.hi, g.hi) - Math.max(e.lo, g.lo)), 0);
        return d <= reach && shared > 0.4 ? [{ v, to: g.v, cost: d - Math.min(shared, 6) * 0.03 }] : [];
      });
    }).sort((a, b) => a.cost - b.cost);
    const moved = new Map<number, number>();
    const used = new Set<number>();
    for (const o of options) {
      if (moved.has(o.v) || used.has(o.to)) continue;
      const now = (v: number) => moved.get(v) ?? v;
      const i = spots.indexOf(o.v);
      if ((i > 0 && now(spots[i - 1]) >= o.to - 0.05) || (i < spots.length - 1 && now(spots[i + 1]) <= o.to + 0.05)) continue;
      moved.set(o.v, o.to);
      used.add(o.to);
    }
    for (let i = 0; i < values.length; i++) if (edges[i].axis === axis) values[i] = moved.get(values[i]) ?? values[i];
  }
}

// ── 3 et 4. Les cases du sol, et leurs frontières ──────────────────────────

interface Cells { xs: number[]; ys: number[]; owner: Int32Array }

/** Personne : dehors. */
const NOBODY = -1;

/**
 * À qui est chaque case. Quand deux pièces se la disputent, la plus petite
 * l'emporte : une IA donne souvent à un salon en L le rectangle qui l'entoure,
 * cuisine comprise.
 */
function shareOut(shapes: Pt[][][], owners: number): Cells & { extra: number } {
  const xs = [...new Set(shapes.flat(2).map((p) => round3(p.x)))].sort((a, b) => a - b);
  const ys = [...new Set(shapes.flat(2).map((p) => round3(p.y)))].sort((a, b) => a - b);
  const nx = xs.length - 1, ny = ys.length - 1;
  const owner = new Int32Array(Math.max(0, nx * ny)).fill(NOBODY);
  const size = shapes.map((polys) => polys.reduce((s, p) => s + Math.abs(area(p)), 0));
  const order = shapes.map((_, i) => i).sort((a, b) => size[b] - size[a]);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const c = { x: (xs[i] + xs[i + 1]) / 2, y: (ys[j] + ys[j + 1]) / 2 };
      for (const r of order) if (shapes[r].some((p) => pointInPolygon(c, p))) owner[j * nx + i] = r;
    }
  }
  const cellArea = (k: number) => (xs[(k % nx) + 1] - xs[k % nx]) * (ys[Math.floor(k / nx) + 1] - ys[Math.floor(k / nx)]);
  const near = (k: number): { k: number; border: number }[] => {
    const i = k % nx, j = Math.floor(k / nx), w = xs[i + 1] - xs[i], h = ys[j + 1] - ys[j];
    return [
      ...(i > 0 ? [{ k: k - 1, border: h }] : []), ...(i < nx - 1 ? [{ k: k + 1, border: h }] : []),
      ...(j > 0 ? [{ k: k - nx, border: w }] : []), ...(j < ny - 1 ? [{ k: k + nx, border: w }] : []),
    ];
  };
  /** Les blocs d'un seul tenant de cases qui ont le même propriétaire. */
  const blocks = () => {
    const seen = new Uint8Array(owner.length);
    const out: { who: number; cells: number[]; area: number; edge: boolean }[] = [];
    for (let s = 0; s < owner.length; s++) {
      if (seen[s]) continue;
      const cells = [s];
      seen[s] = 1;
      let edge = false, total = 0;
      for (let q = 0; q < cells.length; q++) {
        const k = cells[q], i = k % nx, j = Math.floor(k / nx);
        total += cellArea(k);
        if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) edge = true;
        for (const o of near(k)) if (!seen[o.k] && owner[o.k] === owner[s]) { seen[o.k] = 1; cells.push(o.k); }
      }
      out.push({ who: owner[s], cells, area: total, edge });
    }
    return out;
  };
  /** Donne un bloc à la pièce qui le borde le plus longuement. */
  const giveAway = (cells: number[]) => {
    const inside = new Set(cells);
    const votes = new Map<number, number>();
    for (const k of cells) for (const o of near(k)) if (!inside.has(o.k) && owner[o.k] >= 0) votes.set(owner[o.k], (votes.get(owner[o.k]) ?? 0) + o.border);
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    for (const k of cells) owner[k] = best ? best[0] : NOBODY;
  };
  // Une pièce coupée en deux par une autre ne garde que son plus grand morceau.
  const biggest = new Map<number, number>();
  for (const b of blocks()) if (b.who >= 0) biggest.set(b.who, Math.max(biggest.get(b.who) ?? 0, b.area));
  for (const b of blocks()) if (b.who >= 0 && b.area < biggest.get(b.who)! - 1e-9) giveAway(b.cells);
  // Un vide entouré de pièces : un liseré se rend à sa voisine, un vrai espace
  // est une pièce oubliée (le couloir, presque toujours).
  let extra = 0;
  for (const b of blocks()) {
    if (b.who !== NOBODY || b.edge) continue;
    const box = bounds(b.cells.flatMap((k) => [{ x: xs[k % nx], y: ys[Math.floor(k / nx)] }, { x: xs[(k % nx) + 1], y: ys[Math.floor(k / nx) + 1] }]));
    if (b.area < 1.1 || Math.min(box.w, box.h) < 0.6) giveAway(b.cells);
    else { for (const k of b.cells) owner[k] = owners + extra; extra++; }
  }
  return { xs, ys, owner, extra };
}

/** Les murs entre les cases, d'un coin utile à l'autre. `open` : pas de mur entre ces deux pièces. */
function drawWalls(plan: PlanDoc, { xs, ys, owner }: Cells, open: (a: number, b: number) => boolean) {
  const nx = xs.length - 1, ny = ys.length - 1;
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= ny ? NOBODY : owner[j * nx + i]);
  /** 0 : rien ; 1 : un mur ; 2 : une limite sans mur. */
  const kind = (a: number, b: number) => (a === b ? 0 : a >= 0 && b >= 0 && open(a, b) ? 2 : 1);
  const down = (i: number, j: number) => (j < 0 || j >= ny ? 0 : kind(at(i - 1, j), at(i, j)));
  const right = (i: number, j: number) => (i < 0 || i >= nx ? 0 : kind(at(i, j - 1), at(i, j)));
  const nodes = new Map<string, string>();
  const isCorner = (i: number, j: number) => {
    const u = down(i, j - 1), d = down(i, j), l = right(i - 1, j), r = right(i, j);
    if (u + d + l + r === 0) return false;
    return !(u && u === d && !l && !r) && !(l && l === r && !u && !d);
  };
  const node = (i: number, j: number) => {
    const key = `${i},${j}`;
    let id = nodes.get(key);
    if (!id) { id = newId('n'); nodes.set(key, id); plan.nodes.push({ id, x: xs[i], y: ys[j] }); }
    return id;
  };
  const wall = (a: string, b: string, k: number) => plan.walls.push({ id: newId('w'), a, b, ...(k === 2 ? { height: 0 } : {}) });
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j < ny; j++) {
      const k = down(i, j);
      if (!k || !isCorner(i, j)) continue;
      let e = j + 1;
      while (!isCorner(i, e)) e++;
      wall(node(i, j), node(i, e), k);
    }
  }
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = right(i, j);
      if (!k || !isCorner(i, j)) continue;
      let e = i + 1;
      while (!isCorner(e, j)) e++;
      wall(node(i, j), node(e, j), k);
    }
  }
}

/** Des pièces en biais : chaque contour est tracé tel quel, puis le réseau est remis d'aplomb. */
function drawFree(plan: PlanDoc, shapes: Pt[][][]) {
  const taken: Pt[] = [];
  const settleAt = (p: Pt): Pt => {
    let best: Pt | null = null, bd = 0.45;
    for (const q of taken) { const d = dist(p, q); if (d < bd) { bd = d; best = q; } }
    if (!best) {
      const on = wallAt(plan, p, 0.3);
      if (on) { const [a, b] = wallEnds(plan, on.wall); best = project(p, a, b).p; }
    }
    const q = best ?? p;
    if (!taken.includes(q)) taken.push(q);
    return q;
  };
  for (const poly of shapes.flat()) {
    const pts = poly.map(settleAt);
    for (let i = 0; i < pts.length; i++) addWall(plan, pts[i], pts[(i + 1) % pts.length]);
  }
  settle(plan, 0.12);
  closeGaps(plan, 0.4);
}

// ── Qui est de part et d'autre d'un mur ────────────────────────────────────

/** Les pièces de chaque côté d'un mur : `front` (du côté de sa normale) et `back`. `null` : dehors. */
export function roomsBeside(plan: PlanDoc, wall: PlanWall, all: Face[] = faces(plan)): { front: string | null; back: string | null } {
  const [a, b] = wallEnds(plan, wall);
  const n = perp(norm(sub(b, a)));
  const roomAt = (p: Pt) => {
    const f = all.filter((g) => pointInPolygon(p, g.poly)).sort((x, y) => x.area - y.area)[0];
    if (!f) return null;
    return plan.rooms.find((r) => pointInPolygon(r.seed, f.poly) && !all.some((g) => g.area < f.area && pointInPolygon(r.seed, g.poly)))?.id ?? null;
  };
  const mid = mul(add(a, b), 0.5);
  return { front: roomAt(add(mid, mul(n, 0.06))), back: roomAt(add(mid, mul(n, -0.06))) };
}

// ── 5. Portes et fenêtres ──────────────────────────────────────────────────

/** Vers quelle pièce s'ouvre une porte : on entre dans une chambre, pas dans le couloir. */
const PRIVACY: Record<RoomType, number> = {
  terrace: -1, corridor: 0, entrance: 0, living: 1, dining: 2, kitchen: 3, garage: 4, office: 5, laundry: 6, bedroom: 6, bathroom: 7, storage: 7, toilet: 8,
};

/** Marge laissée entre une ouverture et le bout du mur. */
const EDGE = 0.06;

interface Placed { opening: PlanOpening; wall: PlanWall }

class OpeningPlacer {
  private all: Face[];
  private beside = new Map<string, { front: string | null; back: string | null }>();
  private types = new Map<string, RoomType | undefined>();
  private areas = new Map<string, number>();

  constructor(private plan: PlanDoc) {
    this.all = faces(plan);
    for (const w of plan.walls) this.beside.set(w.id, roomsBeside(plan, w, this.all));
    for (const r of plan.rooms) {
      this.types.set(r.id, roomTypeOf(r.name));
      const f = this.all.filter((g) => pointInPolygon(r.seed, g.poly)).sort((a, b) => a.area - b.area)[0];
      this.areas.set(r.id, f?.area ?? 0);
    }
  }

  sidesOf(w: PlanWall) { return this.beside.get(w.id)!; }
  typeOf(room: string | null) { return room ? this.types.get(room) : undefined; }
  areaOf(room: string) { return this.areas.get(room) ?? 0; }

  /** Un mur extérieur (ou qui donne sur une terrasse). */
  outer(w: PlanWall): boolean {
    const { front, back } = this.sidesOf(w);
    return (!front || this.typeOf(front) === 'terrace') !== (!back || this.typeOf(back) === 'terrace');
  }

  /** Les identifiants des pièces que ce nom peut désigner. */
  private named(ref: string): Set<string> {
    const s = normalizeName(ref);
    const exact = this.plan.rooms.filter((r) => normalizeName(r.name) === s);
    if (exact.length) return new Set(exact.map((r) => r.id));
    const part = this.plan.rooms.filter((r) => { const q = normalizeName(r.name); return q && (q.includes(s) || s.includes(q)); });
    if (part.length) return new Set(part.map((r) => r.id));
    const type = roomTypeOf(ref);
    return new Set(this.plan.rooms.filter((r) => type && roomTypeOf(r.name) === type).map((r) => r.id));
  }

  /** De combien ce mur s'écarte de ce qui est demandé (0 : il convient). */
  private mismatch(w: PlanWall, o: BriefOpening): number {
    const { front, back } = this.sidesOf(w);
    let cost = 0;
    const refs = o.between ?? [];
    if (refs.length) {
      const has = (ref: string) => (ref ? [front, back].some((r) => r && this.named(ref).has(r)) : !front || !back || this.outer(w));
      const missing = refs.filter((r) => !has(r)).length;
      cost += missing * 1.2;
      // Une seule pièce citée pour une fenêtre : c'est un mur extérieur.
    }
    if (o.side) {
      const [a, b] = wallEnds(this.plan, w);
      const flat = Math.abs(b.y - a.y) < Math.abs(b.x - a.x);
      const inside = refs.map((r) => this.named(r)).find((s) => s.size) ?? new Set<string>();
      const room = [front, back].find((r) => r && (inside.has(r) || !inside.size)) ?? null;
      const c = room ? centroid(this.all.find((f) => pointInPolygon(this.plan.rooms.find((q) => q.id === room)!.seed, f.poly))?.poly ?? [a, b, a]) : null;
      const m = mul(add(a, b), 0.5);
      const ok = c && ((o.side === 'n' && flat && m.y < c.y) || (o.side === 's' && flat && m.y > c.y) || (o.side === 'w' && !flat && m.x < c.x) || (o.side === 'e' && !flat && m.x > c.x));
      if (!ok) cost += 1.5;
    }
    if ((o.kind === 'window' || o.entry) && !this.outer(w)) cost += 0.8;
    return cost;
  }

  /** La place d'une ouverture : le mur le plus proche qui convienne. `null` si aucun ne peut la porter. */
  find(o: BriefOpening): { wall: PlanWall; offset: number; width: number } | null {
    const kind = o.kind as OpeningKind;
    const wish = Math.min(Math.max(o.width ?? OPENING_DEFAULTS[kind].width, 0.4), 8);
    let best: { wall: PlanWall; offset: number; cost: number } | null = null;
    for (const w of this.plan.walls) {
      if (isBoundary(this.plan, w)) continue;
      const L = wallLength(this.plan, w);
      const fits = Math.min(wish, L - 2 * EDGE);
      if (fits < Math.min(0.55, wish)) continue;
      const [a, b] = wallEnds(this.plan, w);
      let cost = this.mismatch(w, o) + (wish - fits) * 0.8;
      let offset = L / 2;
      if (o.at) {
        const pr = project(o.at, a, b);
        cost += pr.d;
        offset = pr.t * L;
      } else {
        // Sans position : le plus long mur qui convienne, au milieu ou à la fraction dite.
        cost -= Math.min(L, 8) * 0.02;
        if (o.along !== undefined) {
          const forward = Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? b.x > a.x : b.y > a.y;
          offset = (forward ? o.along : 1 - o.along) * L;
        }
      }
      if (!best || cost < best.cost) best = { wall: w, offset, cost };
    }
    // Trop loin de tout : mieux vaut l'oublier que la poser n'importe où.
    if (!best || best.cost > (o.at ? 1.7 : 1)) return null;
    const L = wallLength(this.plan, best.wall);
    const width = Math.min(wish, L - 2 * EDGE);
    return { wall: best.wall, offset: Math.min(Math.max(best.offset, width / 2 + EDGE), L - width / 2 - EDGE), width };
  }

  /** L'ouverture complète : gonds contre le mur d'à côté, battant vers la pièce qu'on rejoint. */
  make(kind: OpeningKind, spot: { wall: PlanWall; offset: number; width: number }, entry = false): PlanOpening {
    const { front, back } = this.sidesOf(spot.wall);
    const rank = (r: string | null) => (r ? PRIVACY[this.typeOf(r) ?? 'office'] + Math.min(this.areaOf(r), 60) / 100 : -2);
    let swing: PlanOpening['swing'] = rank(front) >= rank(back) ? 'front' : 'back';
    const into = swing === 'front' ? front : back, other = swing === 'front' ? back : front;
    // Des toilettes trop petites pour ouvrir dedans : la porte s'ouvre dehors.
    if (kind === 'door' && into && other && this.areaOf(into) < 1.7) swing = swing === 'front' ? 'back' : 'front';
    const L = wallLength(this.plan, spot.wall);
    const outside = this.outer(spot.wall) && kind === 'door';
    return {
      id: newId('o'), kind, wall: spot.wall.id, offset: round3(spot.offset),
      ...OPENING_DEFAULTS[kind],
      width: round3(spot.width),
      hinge: spot.offset <= L / 2 ? 'start' : 'end', swing,
      ...(kind === 'window' && spot.width >= 1.1 ? { double: true } : {}),
      ...(outside && (entry || !this.touches(spot.wall, 'terrace')) ? { style: 'entry' as const, height: 2.15 } : {}),
    };
  }

  private touches(w: PlanWall, type: RoomType) {
    const { front, back } = this.sidesOf(w);
    return this.typeOf(front) === type || this.typeOf(back) === type;
  }
}

/** Écarte les ouvertures d'un même mur qui se chevauchent ; rend celles qui n'ont pas trouvé de place. */
function unstack(plan: PlanDoc): number {
  let dropped = 0;
  for (const w of plan.walls) {
    const mine = plan.openings.filter((o) => o.wall === w.id).sort((a, b) => a.offset - b.offset);
    if (mine.length < 2) continue;
    const L = wallLength(plan, w), space = 0.08;
    // Trop serrées : on rétrécit, puis on retire la plus petite fenêtre.
    for (;;) {
      const need = mine.reduce((s, o) => s + o.width + space, space);
      if (need <= L) break;
      const k = (L - space * (mine.length + 1)) / mine.reduce((s, o) => s + o.width, 0);
      if (k >= 0.7) { for (const o of mine) o.width = round3(o.width * k - 0.001); break; }
      const loser = [...mine].sort((a, b) => Number(a.kind !== 'window') - Number(b.kind !== 'window') || a.width - b.width)[0];
      mine.splice(mine.indexOf(loser), 1);
      plan.openings = plan.openings.filter((o) => o !== loser);
      dropped++;
      if (mine.length < 2) break;
    }
    let edge = 0;
    for (const o of mine) { o.offset = Math.max(o.offset, edge + space + o.width / 2); edge = o.offset + o.width / 2; }
    edge = L;
    for (const o of [...mine].reverse()) { o.offset = round3(Math.min(o.offset, edge - space - o.width / 2)); edge = o.offset - o.width / 2; }
  }
  return dropped;
}

/** Les pièces où une porte de plus se justifie, de la plus naturelle à la moins. */
const HUB: RoomType[] = ['corridor', 'entrance', 'living', 'dining', 'kitchen', 'office', 'bedroom'];
const DAYLIGHT = new Set<RoomType | undefined>(['living', 'kitchen', 'dining', 'bedroom', 'office', 'bathroom', undefined]);

/**
 * Des portes pour que chaque pièce soit accessible, une entrée, et des
 * fenêtres : ce qu'une description ne dit pas toujours (« un salon de 5 par 4
 * avec la cuisine à droite »), mais sans quoi la maison ne ressemble à rien.
 * `only` : ces pièces seulement, les autres sont telles que la personne les a.
 */
export function completeOpenings(plan: PlanDoc, want: { doors: boolean; windows: boolean; entry: boolean; only?: Set<string> }, blocked: Pt[][] = []): number {
  const placer = new OpeningPlacer(plan);
  const byId = new Map(plan.walls.map((w) => [w.id, w]));
  let added = 0;
  const free = (w: PlanWall, width: number) => {
    // Le plus grand vide entre les ouvertures déjà là.
    const L = wallLength(plan, w);
    const mine = plan.openings.filter((o) => o.wall === w.id).sort((a, b) => a.offset - b.offset);
    let best = { from: 0, to: 0 }, edge = 0;
    for (const o of [...mine, { offset: L, width: 0 }]) {
      const end = o.offset - o.width / 2;
      if (end - edge > best.to - best.from) best = { from: edge, to: end };
      edge = o.offset + o.width / 2;
    }
    return best.to - best.from >= width + 2 * EDGE ? best : null;
  };
  const link = (o: PlanOpening): [string | null, string | null] => {
    const w = byId.get(o.wall);
    if (!w) return [null, null];
    const s = placer.sidesOf(w);
    return [s.front, s.back];
  };
  // Une porte se cale vers un bout du mur (on entre le long d'un mur, pas au milieu de la pièce).
  const door = (w: PlanWall, entry = false) => {
    const width = entry ? 0.9 : OPENING_DEFAULTS.door.width;
    const gap = free(w, width);
    if (!gap) return false;
    const [a, b] = wallEnds(plan, w), u = norm(sub(b, a)), n = perp(u);
    // Jamais face à un escalier.
    const clear = (s: number) => !blocked.some((p) => [0.3, 0.6, 0.9].some((d) => [-0.35, 0, 0.35].some((e) =>
      [1, -1].some((side) => pointInPolygon(add(add(a, mul(u, s + e)), mul(n, side * d)), p)))));
    const wide = gap.to - gap.from > 1.8, mid = (gap.from + gap.to) / 2;
    const offset = [...(wide ? [gap.from + 0.25 + width / 2, gap.to - 0.25 - width / 2] : []), mid].find(clear);
    if (offset === undefined) return false;
    plan.openings.push(placer.make('door', { wall: w, offset, width }, entry));
    added++;
    return true;
  };
  if (want.entry && !plan.openings.some((o) => o.kind === 'door' && placer.outer(byId.get(o.wall)!))) {
    const score = (w: PlanWall) => {
      const s = placer.sidesOf(w);
      const type = placer.typeOf(s.front ?? s.back);
      const i = ['entrance', 'corridor', 'living', 'kitchen', 'dining'].indexOf(type ?? '');
      return (i < 0 ? 9 : i) - Math.min(wallLength(plan, w), 4) * 0.1;
    };
    const walls = plan.walls.filter((w) => !isBoundary(plan, w) && placer.sidesOf(w).front !== placer.sidesOf(w).back
      && (!placer.sidesOf(w).front || !placer.sidesOf(w).back) && wallLength(plan, w) > 1.1).sort((a, b) => score(a) - score(b));
    walls.some((w) => door(w, true));
  }
  if (want.doors) {
    // On part des pièces déjà reliées à l'entrée, et on rattache les autres une à une.
    for (let guard = 0; guard < plan.rooms.length * 2; guard++) {
      const linked = new Map<string, Set<string>>();
      const join = (a: string | null, b: string | null) => {
        if (!a || !b) return;
        linked.set(a, (linked.get(a) ?? new Set()).add(b));
        linked.set(b, (linked.get(b) ?? new Set()).add(a));
      };
      for (const o of plan.openings) if (o.kind !== 'window') join(...link(o));
      for (const w of plan.walls) if (isBoundary(plan, w)) join(placer.sidesOf(w).front, placer.sidesOf(w).back);
      const hub = (id: string) => { const i = HUB.indexOf(placer.typeOf(id)!); return i < 0 ? 20 : i; };
      const start = [...plan.rooms].sort((a, b) => hub(a.id) - hub(b.id) || placer.areaOf(b.id) - placer.areaOf(a.id))[0];
      if (!start) break;
      // Un garage ou un cellier qui a sa porte dehors n'a pas besoin d'une autre dedans.
      const apart = plan.rooms.filter((r) => ['garage', 'storage', 'laundry'].includes(placer.typeOf(r.id) ?? '')
        && plan.openings.some((o) => o.kind !== 'window' && link(o).includes(r.id) && placer.outer(byId.get(o.wall)!)));
      const reached = new Set([start.id, ...apart.map((r) => r.id)]);
      for (const id of reached) for (const n of linked.get(id) ?? []) reached.add(n);
      const doors = plan.walls.flatMap((w) => {
        if (isBoundary(plan, w)) return [];
        const s = placer.sidesOf(w);
        if (!s.front || !s.back || reached.has(s.front) === reached.has(s.back)) return [];
        const from = reached.has(s.front) ? s.front : s.back, to = from === s.front ? s.back : s.front;
        if (want.only && !want.only.has(to)) return [];
        // Une terrasse a sa baie vitrée, pas une porte de chambre.
        const L = wallLength(plan, w);
        return L < 1 ? [] : [{ w, to, cost: hub(from) + (placer.typeOf(to) === 'terrace' ? 3 : 0) - Math.min(L, 3) * 0.2 }];
      }).sort((a, b) => a.cost - b.cost);
      const next = doors.find(({ w, to }) => {
        if (placer.typeOf(to) !== 'terrace') return door(w);
        const width = Math.min(2.2, wallLength(plan, w) - 2 * EDGE - 0.2), gap = free(w, width);
        if (!gap) return false;
        plan.openings.push(placer.make('slider', { wall: w, offset: (gap.from + gap.to) / 2, width }));
        added++;
        return true;
      });
      if (!next) break;
    }
  }
  if (want.windows) {
    for (const r of plan.rooms) {
      const type = placer.typeOf(r.id);
      if (!DAYLIGHT.has(type) || (want.only && !want.only.has(r.id))) continue;
      const walls = plan.walls.filter((w) => {
        const s = placer.sidesOf(w);
        return !isBoundary(plan, w) && (s.front === r.id || s.back === r.id) && placer.outer(w) && wallLength(plan, w) > 1;
      }).sort((a, b) => wallLength(plan, b) - wallLength(plan, a));
      // Une fenêtre pour 9 m² environ, une par mur d'abord.
      const count = Math.min(walls.length, Math.max(1, Math.round(placer.areaOf(r.id) / 11)));
      walls.slice(0, count).forEach((w, i) => {
        const L = wallLength(plan, w);
        const big = type === 'living' && i === 0 && L > 3 && !plan.openings.some((o) => o.kind === 'slider' && link(o).includes(r.id));
        const width = type === 'bathroom' ? 0.6 : big ? 2.2 : Math.min(L > 2.4 ? 1.4 : 1, L - 0.4);
        const gap = free(w, width);
        if (!gap) return;
        const o = placer.make(big ? 'slider' : 'window', { wall: w, offset: (gap.from + gap.to) / 2, width });
        plan.openings.push(type === 'bathroom' ? { ...o, height: 0.6, sill: 1.5 } : o);
        added++;
      });
    }
  }
  return added;
}

// ── Un niveau ──────────────────────────────────────────────────────────────

/** Le sol et le nom d'une pièce décrite ; ceux du plan modifié passent d'abord. */
function finish(name: string | undefined, type: RoomType | undefined, old: PlanDoc | undefined) {
  const label = name ?? (type ? t(ROOM_TYPES[type].label) : t('planRoom'));
  const before = old?.rooms.find((r) => normalizeName(r.name) === normalizeName(label));
  if (before) return { name: before.name, floor: before.floor, floorMaterial: before.floorMaterial, ...(before.wall ? { wall: before.wall } : {}) };
  const kind = type ?? roomTypeOf(name);
  return { name: label, floor: kind ? ROOM_TYPES[kind].floor : '#d8c3a5', floorMaterial: kind ? ROOM_TYPES[kind].material : 'wood' as const };
}

interface BuiltFloor { doc: PlanDoc; dropped: number; added: number }

/** Le plan d'un niveau, ses pièces déjà en mètres. */
function buildFloor(floor: BriefFloor, old: PlanDoc | undefined, exact: boolean, guides: Guides | undefined, complete: boolean, stairs: PlanStair[], below: PlanDoc | undefined): BuiltFloor {
  const start = emptyPlan();
  const doc: PlanDoc = {
    ...start,
    wallHeight: floor.wallHeight ?? old?.wallHeight ?? start.wallHeight,
    wallThickness: old?.wallThickness ?? start.wallThickness,
  };
  // Des chiffres donnés par quelqu'un restent les siens ; des positions lues sur une photo sont approximatives.
  const near = exact ? 0.12 : 0.28, gap = exact ? 0.42 : 0.6;
  const square = floor.rooms.map((r) => r.polys.map(squareUp));
  const rooms = floor.rooms;
  const labels = rooms.map((r) => finish(r.name, r.type, old));
  const nameOf = (i: number) => (i < rooms.length ? labels[i] : finish(undefined, 'corridor', undefined));
  const opens = floor.openings.filter((o) => o.kind === 'open' && (o.between?.filter(Boolean).length ?? 0) >= 2);
  // Un espace sans nom dans la description n'a pas de rang : il n'est ouvert sur rien.
  const same = (ref: string, i: number) => i >= 0 && i < rooms.length && (normalizeName(ref) === normalizeName(rooms[i].name ?? '')
    || (!!roomTypeOf(ref) && !rooms.some((r) => normalizeName(r.name ?? '') === normalizeName(ref)) && roomTypeOf(ref) === rooms[i].type));
  const isOpen = (a: number, b: number) => opens.some((o) => (same(o.between![0], a) && same(o.between![1], b)) || (same(o.between![0], b) && same(o.between![1], a)));

  if (square.every((polys) => polys.every((p) => p))) {
    const edges: Edge[] = [];
    let shape = 0;
    const refs: { edge: number }[][][] = square.map((polys) => polys.map((list) => {
      const pts = cornersOf(list!);
      const id = shape++;
      return list!.map((e, i) => {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        const mid = mul(add(p, q), 0.5);
        const inside = pointInPolygon(e.axis === 0 ? { x: mid.x + 0.01, y: mid.y } : { x: mid.x, y: mid.y + 0.01 }, pts);
        const lo = e.axis === 0 ? Math.min(p.y, q.y) : Math.min(p.x, q.x), hi = e.axis === 0 ? Math.max(p.y, q.y) : Math.max(p.x, q.x);
        edges.push({ axis: e.axis, v: e.v, lo, hi, side: inside ? 1 : -1, shape: id });
        return { edge: edges.length - 1 };
      });
    }));
    const values = align(edges, near, gap);
    if (guides) snapToGuides(edges, values, guides, 0.45);
    const shapes = refs.map((polys) => polys.map((list) => cornersOf(list.map(({ edge }) => ({ axis: edges[edge].axis, v: round3(values[edge]) })))));
    const cells = shareOut(shapes, rooms.length);
    drawWalls(doc, cells, isOpen);
    // Chaque espace fermé reprend le nom de la pièce à qui sont ses cases.
    const nx = cells.xs.length - 1;
    for (const f of faces(doc)) {
      const votes = new Map<number, number>();
      cells.owner.forEach((who, k) => {
        if (who < 0) return;
        const i = k % nx, j = Math.floor(k / nx);
        const c = { x: (cells.xs[i] + cells.xs[i + 1]) / 2, y: (cells.ys[j] + cells.ys[j + 1]) / 2 };
        if (pointInPolygon(c, f.poly)) votes.set(who, (votes.get(who) ?? 0) + (cells.xs[i + 1] - cells.xs[i]) * (cells.ys[j + 1] - cells.ys[j]));
      });
      const who = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (who === undefined) continue;
      const seed = insidePoint(f.poly);
      doc.rooms.push({ id: newId('r'), ...nameOf(who), seed: { x: round3(seed.x), y: round3(seed.y) } });
    }
  } else {
    drawFree(doc, rooms.map((r) => r.polys));
    const all = faces(doc);
    rooms.forEach((r, i) => {
      const at = insidePoint([...r.polys].sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0]);
      if (all.some((f) => pointInPolygon(at, f.poly))) doc.rooms.push({ id: newId('r'), ...labels[i], seed: { x: round3(at.x), y: round3(at.y) } });
    });
    reconcileRooms(doc, () => nameOf(rooms.length).name, () => ROOM_TYPES.corridor.floor);
    const idx = new Map(doc.rooms.map((r) => [r.id, labels.findIndex((l) => l.name === r.name)]));
    for (const w of doc.walls) {
      const s = roomsBeside(doc, w, all);
      if (s.front && s.back && isOpen(idx.get(s.front) ?? -1, idx.get(s.back) ?? -1)) w.height = 0;
    }
    cleanup(doc);
  }

  // Les murs qu'on avait réglés à la main (épaisseur, hauteur) le restent.
  if (old) {
    for (const w of doc.walls) {
      if (w.height === 0) continue;
      const [a, b] = wallEnds(doc, w);
      const twin = old.walls.find((q) => {
        if ((q.thickness === undefined && q.height === undefined) || q.height === 0) return false;
        const [c, d] = wallEnds(old, q);
        return project(a, c, d).d < 0.1 && project(b, c, d).d < 0.1;
      });
      if (twin) { if (twin.thickness !== undefined) w.thickness = twin.thickness; if (twin.height !== undefined) w.height = twin.height; }
    }
  }
  // Une terrasse n'a pas de murs : un garde-corps en hauteur, rien au jardin.
  const terrace = new Set(doc.rooms.filter((r) => roomTypeOf(r.name) === 'terrace').map((r) => r.id));
  if (terrace.size) {
    const all = faces(doc);
    for (const w of doc.walls) {
      if (w.height !== undefined) continue;
      const s = roomsBeside(doc, w, all);
      const inside = [s.front, s.back].filter((r): r is string => !!r);
      if (inside.length && inside.every((r) => terrace.has(r))) w.height = (floor.level ?? 0) > 0 ? 1 : 0;
    }
  }

  // Portes et fenêtres.
  const placer = new OpeningPlacer(doc);
  let dropped = 0;
  const wishes = floor.openings.filter((o) => o.kind !== 'open');
  const made: Placed[] = [];
  for (const o of wishes) {
    const spot = placer.find(o);
    if (!spot) { dropped++; continue; }
    // Décrite deux fois (une porte vue de chaque pièce) : une seule suffit.
    const twin = made.find((m) => m.wall === spot.wall && Math.abs(m.opening.offset - spot.offset) < Math.min(m.opening.width, spot.width) * 0.6 && (m.opening.kind === 'window') === (o.kind === 'window'));
    if (twin) continue;
    const opening = placer.make(o.kind as OpeningKind, spot, o.entry);
    made.push({ opening, wall: spot.wall });
    doc.openings.push(opening);
  }
  dropped += unstack(doc);
  if (old) keepOpeningLook(doc, old);
  let added = 0;
  if (complete) {
    const doors = wishes.some((o) => o.kind !== 'window'), windows = wishes.some((o) => o.kind === 'window' || o.kind === 'slider');
    const ground = (floor.level ?? 0) === 0, lit = (floor.level ?? 0) >= 0;
    // Une maison modifiée garde ses choix : seules ses pièces neuves se complètent.
    const known = old && doors && new Set(old.rooms.map((r) => normalizeName(r.name)));
    const only = known ? new Set(doc.rooms.filter((r) => !known.has(normalizeName(r.name))).map((r) => r.id)) : undefined;
    added = completeOpenings(doc, { doors: true, entry: ground && !only, windows: lit && (!windows || !!only), only }, [
      ...stairs.map((q) => wellCorners(q, stairRise(doc))), ...(below?.stairs ?? []).map((q) => wellCorners(q, stairRise(below!))),
    ]);
  }
  return { doc, dropped, added };
}

/** Une ouverture qui existait déjà au même endroit garde sa taille, son style et son sens. */
function keepOpeningLook(doc: PlanDoc, old: PlanDoc) {
  const at = (p: PlanDoc, o: PlanOpening) => {
    const w = p.walls.find((q) => q.id === o.wall);
    if (!w) return null;
    const [a, b] = wallEnds(p, w), d = norm(sub(b, a));
    return { p: add(a, mul(d, o.offset)), d };
  };
  for (const o of doc.openings) {
    const here = at(doc, o);
    if (!here) continue;
    const twin = old.openings.map((q) => ({ q, was: at(old, q) }))
      .filter((x) => x.was && x.q.kind === o.kind && dist(x.was.p, here.p) < 0.35)
      .sort((x, y) => dist(x.was!.p, here.p) - dist(y.was!.p, here.p))[0];
    if (!twin?.was) continue;
    // Le mur a pu être retracé dans l'autre sens : gonds et battant se retournent avec lui.
    const same = twin.was.d.x * here.d.x + twin.was.d.y * here.d.y >= 0;
    const { hinge, swing } = twin.q;
    o.height = twin.q.height; o.sill = twin.q.sill;
    o.hinge = same ? hinge : hinge === 'start' ? 'end' : 'start';
    o.swing = same ? swing : swing === 'front' ? 'back' : 'front';
    if (twin.q.style) o.style = twin.q.style; else delete o.style;
    if (twin.q.color) o.color = twin.q.color;
    if (twin.q.double) o.double = true; else delete o.double;
  }
}

// ── La maison ──────────────────────────────────────────────────────────────

/** Le rang d'un étage d'après son nom, quand la description ne le chiffre pas. */
function levelOf(name: string | undefined): number | undefined {
  const s = normalizeName(name ?? '');
  if (/sous sol|basement|\bcave\b|cellar|keller|souterrain|sotano|cantina|kelder/.test(s)) return -1;
  if (/rez|ground|\brdc\b|erdgeschoss|planta baja|piano terra|begane|main floor|\beg\b/.test(s)) return 0;
  if (/combles|grenier|attic|dachgeschoss|loft/.test(s)) return 9;
  const n = /(?:^| )(\d)(?:er|e|eme|st|nd|rd|th)?\b/.exec(s);
  if (n) return Number(n[1]);
  return /etage|upstairs|upper|obergeschoss|first/.test(s) ? 1 : undefined;
}

/** Range les niveaux du plus bas au plus haut, avec un rez-de-chaussée à 0. */
function stackLevels(floors: BriefFloor[]): (BriefFloor & { level: number })[] {
  const ranked = floors.map((f, i) => ({ ...f, level: f.level ?? levelOf(f.name) ?? (floors.length === 1 ? 0 : i) }));
  ranked.sort((a, b) => a.level - b.level);
  // Un « premier étage » américain est au sol : le plus bas des niveaux non enterrés est le rez-de-chaussée.
  const street = ranked.findIndex((f) => f.level >= 0);
  const ground = street < 0 ? ranked.length - 1 : street;
  return ranked.map((f, i) => ({ ...f, level: i - ground }));
}

/**
 * Deux niveaux dessinés côte à côte sur la même feuille : l'étage est ramené
 * au-dessus du rez-de-chaussée, là où le plus de murs se superposent.
 */
function stackOver(below: Pt[][], above: Pt[][]): Pt {
  const a = bounds(below.flat()), b = bounds(above.flat());
  const shared = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  if (shared > 0.6 * Math.min(a.w * a.h, b.w * b.h)) return { x: 0, y: 0 };
  const lines = (polys: Pt[][], axis: 0 | 1) => polys.flatMap((p) => p.flatMap((q, i) => {
    const r = p[(i + 1) % p.length];
    const [u, v, s, e] = axis === 0 ? [q.x, r.x, q.y, r.y] : [q.y, r.y, q.x, r.x];
    return Math.abs(u - v) < 0.05 && Math.abs(e - s) > 0.8 ? [{ v: u, l: Math.abs(e - s) }] : [];
  }));
  const shift = (axis: 0 | 1) => {
    const under = lines(below, axis), over = lines(above, axis);
    const [lo, hi, bl, bh] = axis === 0 ? [a.x0, a.x1, b.x0, b.x1] : [a.y0, a.y1, b.y0, b.y1];
    let best = lo - bl, score = -1;
    for (const u of under) for (const o of over) {
      const d = u.v - o.v;
      if (bl + d < lo - 1.5 || bh + d > hi + 1.5) continue;
      const s = over.reduce((n, q) => n + (under.some((w) => Math.abs(w.v - q.v - d) < 0.15) ? q.l : 0), 0);
      if (s > score) { score = s; best = d; }
    }
    return best;
  };
  return { x: shift(0), y: shift(1) };
}

/** Le plan d'une maison décrite. */
export function planFromBrief(input: HomeBrief | string | Record<string, unknown>, opts: BriefOptions = {}): BriefResult {
  const brief: HomeBrief = typeof input === 'object' && 'units' in input && Array.isArray((input as HomeBrief).floors) && 'openings' in ((input as HomeBrief).floors[0] ?? {})
    && Array.isArray((input as HomeBrief).floors[0].rooms?.[0]?.polys) ? input as HomeBrief : readBrief(input);
  const base = opts.base;
  const aspect = opts.aspect ?? 1;
  const stretch = (p: Pt): Pt => ({ x: p.x, y: p.y * aspect });
  const flat: HomeBrief = aspect === 1 ? brief : {
    ...brief,
    floors: brief.floors.map((f) => ({
      ...f,
      rooms: f.rooms.map((r) => ({ ...r, polys: r.polys.map((q) => q.map(stretch)) })),
      openings: f.openings.map((o) => ({ ...o, ...(o.at ? { at: stretch(o.at) } : {}) })),
      stairs: f.stairs.map((s) => ({ ...s, at: stretch(s.at) })),
      lights: f.lights.map((l) => ({ ...l, ...(l.at ? { at: stretch(l.at) } : {}) })),
      items: f.items.map((l) => ({ ...l, ...(l.at ? { at: stretch(l.at) } : {}) })),
    })),
  };
  const { unit, how, spread } = opts.unit ? { unit: opts.unit, how: 'measured' as const, spread: 0 } : measureScale(flat);
  const oldViews = base ? floorViews(base) : [];
  const levels = stackLevels(flat.floors);
  const exact = how === 'given';

  // Une maison neuve est posée au coin de la feuille ; une maison modifiée ne bouge pas.
  const groundAt = levels.findIndex((l) => l.level === 0);
  const ground = levels[groundAt];
  const first = bounds(ground.rooms.flatMap((r) => r.polys.flat()));
  const home: Pt = base ? { x: 0, y: 0 } : { x: -first.x0 * unit, y: -first.y0 * unit };
  const groundShapes = ground.rooms.flatMap((r) => r.polys.map((q) => q.map((p) => add(mul(p, unit), home))));

  let dropped = 0, added = 0;
  const image: BriefResult['image'] = [];
  const lights: BriefResult['lights'] = [];
  const wanted = new Map<string, string[]>();
  /** Le niveau construit juste avant : son escalier perce celui-ci. */
  let lower: PlanDoc | undefined;
  const built = levels.map((f) => {
    let shift = home;
    if (f !== ground) {
      const shapes = f.rooms.flatMap((r) => r.polys.map((q) => q.map((p) => add(mul(p, unit), home))));
      if (!base) shift = add(home, stackOver(groundShapes, shapes));
    }
    const move = (p: Pt): Pt => add(mul(p, unit), shift);
    const real: BriefFloor = {
      ...f,
      rooms: f.rooms.map((r) => ({ ...r, polys: r.polys.map((q) => q.map(move)) })),
      openings: f.openings.map((o) => ({ ...o, ...(o.at ? { at: move(o.at) } : {}), ...(o.width === undefined && o.span ? { width: o.span * unit } : {}) })),
      stairs: f.stairs.map((s) => ({ ...s, at: move(s.at) })),
      lights: f.lights.map((l) => ({ ...l, ...(l.at ? { at: move(l.at) } : {}) })),
      items: f.items.map((l) => ({ ...l, ...(l.at ? { at: move(l.at) } : {}) })),
    };
    const guides = opts.guides && {
      x: opts.guides.x.map((g) => ({ v: g.v * unit + shift.x, lo: g.lo * aspect * unit + shift.y, hi: g.hi * aspect * unit + shift.y })),
      y: opts.guides.y.map((g) => ({ v: g.v * aspect * unit + shift.y, lo: g.lo * unit + shift.x, hi: g.hi * unit + shift.x })),
    };
    const old = oldViews.find((v) => Math.sign(v.elevation) === Math.sign(f.level) && (f.level === 0 || normalizeName(v.name) === normalizeName(f.name ?? '')))?.doc
      ?? (base && f.level > 0 ? oldViews.filter((v) => v.elevation > 0)[f.level - 1]?.doc : undefined);
    // Un escalier monte : au dernier niveau, celui qu'on voit est la fin de celui du dessous.
    const stairs: PlanStair[] = f.level < levels[levels.length - 1].level && real.stairs.length ? real.stairs.map((s) => ({
      id: newId('s'), x: round3(s.at.x), y: round3(s.at.y), rotation: s.rotation ?? 0, width: s.width ?? (s.shape === 'spiral' ? 0.8 : 0.9),
      ...(s.shape && s.shape !== 'straight' ? { shape: s.shape } : {}),
    })) : old?.stairs ?? [];
    const out = buildFloor(real, old, exact, guides, opts.complete !== false, stairs, lower);
    dropped += out.dropped;
    added += out.added;
    const doc = out.doc;
    lower = doc;
    if (stairs.length) doc.stairs = stairs;
    if (old?.items?.length) doc.items = keepItems(old, doc);
    if (old?.background) doc.background = old.background;
    image.push({ x: shift.x, y: shift.y, width: 1000 * unit, height: 1000 * unit * aspect });
    real.rooms.forEach((r) => {
      if (!r.furniture?.length) return;
      const name = finish(r.name, r.type, old).name;
      const room = doc.rooms.find((q) => q.name === name && !wanted.has(q.id));
      if (room) wanted.set(room.id, r.furniture);
    });
    for (const it of real.items) {
      const room = it.room ? doc.rooms.find((q) => normalizeName(q.name) === normalizeName(it.room!)) : undefined;
      if (room) wanted.set(room.id, [...(wanted.get(room.id) ?? []), it.item]);
    }
    for (const l of real.lights) lights.push({ floor: f.level, ...l });
    return { f, doc };
  });

  const main = built[groundAt];
  const plan: PlanDoc = { ...main.doc };
  if (base) {
    for (const k of ['outside', 'facade', 'plinth', 'roof', 'roofColor', 'library', 'origin'] as const) if (base[k] !== undefined) (plan as unknown as Record<string, unknown>)[k] = base[k];
  }
  if (built.length > 1) {
    if (main.f.name) plan.groundName = main.f.name;
    const floors: PlanFloor[] = [];
    let up = plan.wallHeight + SLAB;
    for (const b of built.slice(groundAt + 1)) {
      floors.push({ id: newId('f'), name: b.f.name ?? `${t('floorUpper')} ${b.f.level}`, elevation: round3(up), doc: b.doc });
      up += b.doc.wallHeight + SLAB;
    }
    let down = 0;
    for (const b of built.slice(0, groundAt).reverse()) {
      down -= b.doc.wallHeight + SLAB;
      floors.unshift({ id: newId('f'), name: b.f.name ?? t('floorBasement'), elevation: round3(down), doc: b.doc });
    }
    plan.floors = floors;
  } else if (base?.floors) {
    // Un seul niveau décrit : les autres étages de la maison restent.
    plan.floors = base.floors;
    if (base.groundName) plan.groundName = base.groundName;
  }

  const report: BriefReport = {
    ...countHome(plan), floors: built.length, dropped, scale: how, unit, spread, added,
    ...(brief.notes ? { notes: brief.notes } : {}),
  };
  return { plan, report, image, wanted, lights };
}

/** Ce qu'il y a dans une maison, tous niveaux confondus. */
export function countHome(plan: PlanDoc): Pick<BriefReport, 'floors' | 'rooms' | 'doors' | 'windows' | 'area'> {
  const docs = [plan, ...(plan.floors ?? []).map((f) => f.doc)];
  const count = (f: (o: PlanOpening) => boolean) => docs.reduce((s, d) => s + d.openings.filter(f).length, 0);
  return {
    floors: docs.length,
    rooms: docs.reduce((s, d) => s + d.rooms.length, 0),
    doors: count((o) => o.kind === 'door' || o.kind === 'passage'),
    windows: count((o) => o.kind === 'window' || o.kind === 'slider'),
    area: Math.round(docs.reduce((s, d) => s + livingArea(d), 0) * 10) / 10,
  };
}

/** Surface habitable d'un niveau : ni garage, ni terrasse. */
export function livingArea(doc: PlanDoc): number {
  const all = faces(doc);
  return doc.rooms.reduce((s, r) => {
    const type = roomTypeOf(r.name);
    if (type === 'garage' || type === 'terrace') return s;
    const f = all.filter((g) => pointInPolygon(r.seed, g.poly)).sort((a, b) => a.area - b.area)[0];
    return s + (f ? polygonArea(f.poly) : 0);
  }, 0);
}

/**
 * Les meubles d'un plan modifié suivent leur pièce : si elle a glissé, ils
 * glissent avec ; si elle a rétréci, ceux qui tombent dehors sont ramenés
 * contre le mur qu'ils touchaient ; si elle a disparu, ils partent avec elle
 * (sauf une lampe reliée à Home Assistant, qu'on ne perd jamais en silence).
 */
function keepItems(old: PlanDoc, doc: PlanDoc): PlanItem[] {
  const shape = (p: PlanDoc, all: Face[], id: string) => {
    const r = p.rooms.find((q) => q.id === id);
    return r && all.filter((f) => pointInPolygon(r.seed, f.poly)).sort((a, b) => a.area - b.area)[0]?.poly;
  };
  const was = faces(old), now = faces(doc);
  return (old.items ?? []).flatMap((it) => {
    const from = old.rooms.map((r) => ({ r, poly: shape(old, was, r.id) })).filter((x) => x.poly && pointInPolygon(it, x.poly))
      .sort((a, b) => polygonArea(a.poly!) - polygonArea(b.poly!))[0];
    const to = from && doc.rooms.find((r) => normalizeName(r.name) === normalizeName(from.r.name));
    const poly = to && shape(doc, now, to.id);
    if (!from?.poly || !poly) return from && !it.entity && !now.some((f) => pointInPolygon(it, f.poly)) ? [] : [it];
    const a = bounds(from.poly), b = bounds(poly);
    const along = (v: number, a0: number, a1: number, b0: number, b1: number) => {
      // Près d'un bord, on garde la distance à ce bord ; au milieu, on suit la proportion.
      const l = v - a0, r = a1 - v, w = a1 - a0;
      if (l < w * 0.35) return b0 + l;
      if (r < w * 0.35) return b1 - r;
      return b0 + (l / w) * (b1 - b0);
    };
    const x = along(it.x, a.x0, a.x1, b.x0, b.x1), y = along(it.y, a.y0, a.y1, b.y0, b.y1);
    return [Math.abs(x - it.x) < 0.005 && Math.abs(y - it.y) < 0.005 ? it : { ...it, x: round3(x), y: round3(y) }];
  });
}

// ── Dans l'autre sens : décrire un plan ────────────────────────────────────

/**
 * La description d'un plan, dans le format qu'une IA sait lire et écrire. Elle
 * repart avec chaque demande de correction : l'IA voit la maison telle qu'elle
 * est, retouches à la main comprises, et ne change que ce qu'on lui demande.
 */
export function briefFromPlan(plan: PlanDoc, opts: { items?: boolean } = {}): Record<string, unknown> {
  const cm = (v: number) => Math.round(v * 100) / 100;
  // Du plus bas au plus haut : le rang donne le niveau, 0 à la rue.
  const floors = byHeight(floorViews(plan, t('floorGround')));
  const below = floors.filter((v) => v.elevation < 0).length;
  return {
    units: 'm',
    floors: floors.map((v, i) => {
      const doc = v.doc, all = faces(doc);
      const shape = (seed: Pt) => all.filter((f) => pointInPolygon(seed, f.poly)).sort((a, b) => a.area - b.area)[0]?.poly;
      const name = (id: string | null) => (id ? doc.rooms.find((r) => r.id === id)?.name ?? '' : 'outside');
      const rooms = doc.rooms.flatMap((r) => {
        const poly = shape(r.seed);
        if (!poly) return [];
        // Les sommets utiles : sans les coins où un mur voisin s'accroche.
        const pts = poly.filter((p, k) => {
          const a = poly[(k - 1 + poly.length) % poly.length], b = poly[(k + 1) % poly.length];
          return Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > 1e-3;
        });
        const b = bounds(pts), type = roomTypeOf(r.name);
        const box = pts.length === 4 && pts.every((p) => (Math.abs(p.x - b.x0) < 1e-3 || Math.abs(p.x - b.x1) < 1e-3) && (Math.abs(p.y - b.y0) < 1e-3 || Math.abs(p.y - b.y1) < 1e-3));
        return [{ name: r.name, ...(type ? { type } : {}), ...(box ? { box: [cm(b.x0), cm(b.y0), cm(b.x1), cm(b.y1)] } : { points: pts.map((p) => [cm(p.x), cm(p.y)]) }) }];
      });
      const openings: Record<string, unknown>[] = doc.openings.flatMap((o) => {
        const w = doc.walls.find((q) => q.id === o.wall);
        if (!w) return [];
        const [a, b] = wallEnds(doc, w), at = add(a, mul(norm(sub(b, a)), o.offset));
        const s = roomsBeside(doc, w, all);
        return [{ type: o.kind, at: [cm(at.x), cm(at.y)], width_m: cm(o.width), between: [name(s.front), name(s.back)] }];
      });
      const seen = new Set<string>();
      for (const w of doc.walls) {
        if (!isBoundary(doc, w)) continue;
        const s = roomsBeside(doc, w, all);
        const key = [s.front, s.back].sort().join('|');
        if (!s.front || !s.back || s.front === s.back || seen.has(key)) continue;
        seen.add(key);
        openings.push({ type: 'open', between: [name(s.front), name(s.back)] });
      }
      const roomAt = (p: Pt) => doc.rooms.find((r) => { const poly = shape(r.seed); return poly && pointInPolygon(p, poly); })?.name;
      const items = doc.items ?? [];
      const lights = items.filter((it) => catalogItem(it.model)?.light && it.entity)
        .map((it) => ({ room: roomAt(it), entity: it.entity, item: it.model, at: [cm(it.x), cm(it.y)] }));
      return {
        name: v.name, level: i - below,
        rooms, openings,
        ...(doc.stairs?.length ? { stairs: doc.stairs.map((s) => ({ at: [cm(s.x), cm(s.y)], rotation: s.rotation, ...(s.shape ? { shape: s.shape } : {}) })) } : {}),
        ...(lights.length ? { lights } : {}),
        ...(opts.items && items.length ? { furniture: items.filter((it) => !(catalogItem(it.model)?.light && it.entity)).map((it) => ({ room: roomAt(it), item: it.model, at: [cm(it.x), cm(it.y)], rotation: it.rotation })) } : {}),
      };
    }),
  };
}

export type { Side };
