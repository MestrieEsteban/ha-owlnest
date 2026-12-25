/**
 * walk/ground.ts — où l'on peut marcher dans un niveau, et par où passer.
 *
 * Le niveau est vu comme un quadrillage de 10 cm : un mur arrête, une porte
 * laisse passer, un meuble se contourne. Tout le reste en découle, sans jamais
 * lancer un rayon sur la 3D : le chemin d'une pièce à l'autre, l'endroit qu'on
 * montre du doigt, le meilleur coin d'où regarder une pièce. Une tablette le
 * calcule en quelques millisecondes, une fois par niveau.
 *
 * Les murs sont durs, les meubles sont « chers » : on les évite tant qu'il y a
 * un autre passage, mais un salon trop meublé ne rend jamais une pièce
 * inaccessible.
 */
import type { PlanDoc, PlanOpening, PlanStair } from '../plan/types';
import { faces, heightOf, isBoundary, thicknessOf, wallEnds } from '../plan/graph';
import { type Pt, add, mul, norm, perp, pointInPolygon, sub } from '../plan/geometry';
import { isFlat, itemElevation, itemSize } from '../plan/furniture';
import { layout, toPlan, wellCorners } from '../plan/stairs';

/** Côté d'une case, en mètres. */
export const CELL = 0.1;
/** La place que prend un visiteur, du centre aux épaules. */
export const BODY = 0.2;
/** Combien on peut s'éloigner de la maison, dehors. */
const GARDEN = 6;
/** Au-dessus, un meuble ne gêne pas : un tableau, un lustre, un meuble haut. */
const HEAD = 1.3;

const FREE = 0, THING = 1, WALL = 2, VOID = 3;

/** Une ouverture qu'on franchit : porte, passage, moitié ouvrante d'une baie. */
export interface Gate {
  id: string;
  /** Un vantail la ferme (il s'ouvrira devant le visiteur). */
  leaf: boolean;
  /** On voit à travers, même fermée. */
  glass: boolean;
  at: Pt;
  /** Perpendiculaire au mur, longueur 1. */
  normal: Pt;
  height: number;
}

/** Un escalier vu par celui qui marche : son pied, sa ligne de marche, son arrivée. */
export interface Flight {
  id: string;
  /** Du pied à l'arrivée ; `h` est la hauteur au-dessus du niveau du bas. */
  line: { x: number; y: number; h: number }[];
}

/** La ligne de marche d'un escalier, avec un pas d'élan en bas et en haut. */
export function flightOf(s: PlanStair, rise: number): Flight {
  const { steps, well } = layout(s, rise);
  const mid = (poly: Pt[]) => mul(poly.reduce(add, { x: 0, y: 0 }), 1 / poly.length);
  const pts = steps.map((st) => ({ ...mid(st.poly), h: st.top }));
  const a = pts[0], b = pts[1] ?? { x: a.x, y: a.y + 1 };
  const start = norm(sub(a, b));
  const out = { x0: { x: -1, y: 0 }, x1: { x: 1, y: 0 }, z0: { x: 0, y: -1 }, z1: { x: 0, y: 1 } }[well.exit.side];
  const z = pts[pts.length - 1];
  // Le bord de la trémie, puis un pas de plus sur le palier.
  const edge = { x0: z.x - well.x0, x1: well.x1 - z.x, z0: z.y - well.z0, z1: well.z1 - z.y }[well.exit.side];
  const line = [
    { ...add(a, mul(start, 0.6)), h: 0 },
    { ...add(a, mul(start, 0.2)), h: 0 },
    ...pts,
    { ...add(z, mul(out, Math.max(0, edge) + 0.15)), h: rise },
    { ...add(z, mul(out, Math.max(0, edge) + 0.5)), h: rise },
  ];
  return { id: s.id, line: line.map((p) => ({ ...toPlan(s, p), h: p.h })) };
}

export interface GroundOptions {
  /** On peut sortir : le niveau de la rue. */
  outside: boolean;
  /** Hauteur à monter jusqu'au niveau du dessus, s'il existe. */
  rise?: number;
  /** Les escaliers qui arrivent ici depuis le niveau du dessous. */
  from?: { stairs: readonly PlanStair[]; rise: number };
}

/** Ce qu'on montre du doigt. */
export type Aim =
  | { kind: 'floor'; at: Pt }
  /** Une porte fermée : on la franchit, `at` est de l'autre côté. */
  | { kind: 'gate'; at: Pt; gate: Gate }
  | { kind: 'stairs'; at: Pt; id: string; up: boolean }
  | { kind: 'wall'; at: Pt };

/** Un endroit d'où regarder, et vers où. */
export interface Spot { x: number; y: number; yaw: number }

/** Vers où l'on regarde : 0 va vers les y décroissants (le haut du plan), positif tourne à gauche. */
export const yawTo = (a: Pt, b: Pt) => Math.atan2(-(b.x - a.x), -(b.y - a.y));
export const aheadOf = (yaw: number): Pt => ({ x: -Math.sin(yaw), y: -Math.cos(yaw) });

export class Ground {
  readonly w: number;
  readonly h: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly kind: Uint8Array;
  /** Jusqu'où monte ce qui occupe la case : au-delà, le regard passe. */
  private readonly top: Float32Array;
  private readonly gateOf: Int16Array;
  private readonly stairOf: Int16Array;
  /** Distance au mur le plus proche, puis à n'importe quoi. */
  private readonly wallGap: Float32Array;
  private readonly gap: Float32Array;
  /** Les cases qui se touchent portent le même numéro. */
  private readonly zone: Int32Array;
  readonly gates: Gate[] = [];
  /** Les escaliers qui montent d'ici, et ceux qui en descendent. */
  readonly up: Flight[];
  readonly down: Flight[];
  private readonly wells: Pt[][];

  constructor(readonly doc: PlanDoc, opts: GroundOptions) {
    const xs = doc.nodes.map((n) => n.x), ys = doc.nodes.map((n) => n.y);
    const pad = opts.outside ? GARDEN : 0.6;
    const min = (l: number[]) => l.reduce((a, b) => Math.min(a, b), Infinity), max = (l: number[]) => l.reduce((a, b) => Math.max(a, b), -Infinity);
    this.x0 = (xs.length ? min(xs) : 0) - pad;
    this.y0 = (ys.length ? min(ys) : 0) - pad;
    this.w = Math.max(1, Math.ceil(((xs.length ? max(xs) : 0) + pad - this.x0) / CELL));
    this.h = Math.max(1, Math.ceil(((ys.length ? max(ys) : 0) + pad - this.y0) / CELL));
    const n = this.w * this.h;
    this.kind = new Uint8Array(n).fill(opts.outside ? FREE : VOID);
    this.top = new Float32Array(n);
    this.gateOf = new Int16Array(n).fill(-1);
    this.stairOf = new Int16Array(n).fill(-1);
    const stairs = doc.stairs ?? [], rise = opts.rise;
    this.up = rise ? stairs.map((s) => flightOf(s, rise)) : [];
    this.down = (opts.from?.stairs ?? []).map((s) => flightOf(s, opts.from!.rise));
    this.wells = (opts.from?.stairs ?? []).map((s) => wellCorners(s, opts.from!.rise));

    if (!opts.outside) for (const f of faces(doc)) this.fill(f.poly, (i) => { this.kind[i] = FREE; });
    for (const it of doc.items ?? []) this.setThing(it);
    stairs.forEach((s, k) => {
      for (const st of layout(s, rise ?? doc.wallHeight + 0.2).steps) {
        this.fill(st.poly.map((p) => toPlan(s, p)), (i) => { this.kind[i] = THING; this.top[i] = Math.max(this.top[i], st.top); this.stairOf[i] = k; });
      }
    });
    for (const w of this.wells) this.fill(w, (i) => { this.kind[i] = VOID; this.top[i] = 0; });
    this.buildWalls();
    this.wallGap = this.distances((k) => k >= WALL);
    this.gap = this.distances((k) => k !== FREE);
    this.zone = this.regions();
  }

  // ── Le quadrillage ───────────────────────────────────────────────────────

  private index(x: number, y: number): number {
    const i = Math.floor((x - this.x0) / CELL), j = Math.floor((y - this.y0) / CELL);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }

  private center(i: number): Pt {
    return { x: this.x0 + ((i % this.w) + 0.5) * CELL, y: this.y0 + (Math.floor(i / this.w) + 0.5) * CELL };
  }

  private box(x0: number, y0: number, x1: number, y1: number, each: (i: number, p: Pt) => void) {
    const i0 = Math.max(0, Math.floor((x0 - this.x0) / CELL)), i1 = Math.min(this.w - 1, Math.floor((x1 - this.x0) / CELL));
    const j0 = Math.max(0, Math.floor((y0 - this.y0) / CELL)), j1 = Math.min(this.h - 1, Math.floor((y1 - this.y0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) each(j * this.w + i, { x: this.x0 + (i + 0.5) * CELL, y: this.y0 + (j + 0.5) * CELL });
  }

  private fill(poly: readonly Pt[], set: (i: number) => void) {
    const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
    this.box(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (i, p) => { if (pointInPolygon(p, poly)) set(i); });
  }

  private setThing(it: NonNullable<PlanDoc['items']>[number]) {
    if (isFlat(it)) return;
    const low = itemElevation(this.doc, it), { w, d, h } = itemSize(it);
    if (low > HEAD) return;
    const a = (it.rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), r = Math.hypot(w, d) / 2;
    this.box(it.x - r, it.y - r, it.x + r, it.y + r, (i, p) => {
      const vx = p.x - it.x, vy = p.y - it.y;
      if (Math.abs(vx * c + vy * s) > w / 2 || Math.abs(-vx * s + vy * c) > d / 2) return;
      if (this.kind[i] === FREE) this.kind[i] = THING;
      this.top[i] = Math.max(this.top[i], low + h);
    });
  }

  private buildWalls() {
    const { doc } = this;
    const open = new Map<string, { from: number; to: number; gate: number }[]>();
    for (const o of doc.openings) {
      const w = doc.walls.find((x) => x.id === o.wall);
      if (!w || !passable(o)) continue;
      const [a, b] = wallEnds(doc, w), dir = norm(sub(b, a));
      // Une baie glisse vers son premier panneau : c'est l'autre moitié qui se libère.
      const at = o.kind === 'slider' ? o.offset + o.width / 4 : o.offset, half = o.kind === 'slider' ? o.width / 4 : o.width / 2;
      this.gates.push({
        id: o.id, leaf: o.kind !== 'passage', glass: o.kind !== 'door' || o.style === 'glazed',
        at: add(a, mul(dir, at)), normal: perp(dir), height: o.sill + o.height,
      });
      open.set(w.id, [...(open.get(w.id) ?? []), { from: at - half, to: at + half, gate: this.gates.length - 1 }]);
    }
    const through = new Map<number, number>();
    for (const w of doc.walls) {
      if (isBoundary(doc, w)) continue;
      const [a, b] = wallEnds(doc, w), dir = sub(b, a), L = Math.hypot(dir.x, dir.y);
      if (L < 1e-3) continue;
      // Assez épais pour qu'aucune diagonale ne passe entre deux cases.
      const half = Math.max(thicknessOf(doc, w) / 2, CELL * 0.72), tall = heightOf(doc, w), holes = open.get(w.id) ?? [];
      this.box(Math.min(a.x, b.x) - half, Math.min(a.y, b.y) - half, Math.max(a.x, b.x) + half, Math.max(a.y, b.y) + half, (i, p) => {
        const u = ((p.x - a.x) * dir.x + (p.y - a.y) * dir.y) / L, k = Math.min(L, Math.max(0, u));
        const q = { x: a.x + (dir.x / L) * k, y: a.y + (dir.y / L) * k };
        if (Math.hypot(p.x - q.x, p.y - q.y) > half) return;
        const hole = holes.find((x) => u > x.from && u < x.to);
        if (hole) { if (!through.has(i)) through.set(i, hole.gate); return; }
        this.kind[i] = WALL;
        this.top[i] = Math.max(tall, 0);
        through.set(i, -1);
      });
    }
    through.forEach((g, i) => { if (g >= 0) { this.gateOf[i] = g; this.kind[i] = FREE; this.top[i] = 0; } });
  }

  /** Distance de chaque case à la plus proche case `blocked`, en deux passes. */
  private distances(blocked: (kind: number) => boolean): Float32Array {
    const { w, h, kind } = this, D = CELL * Math.SQRT2, out = new Float32Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = blocked(kind[i]) ? 0 : 1e3;
    const relax = (i: number, j: number, d: number) => { if (out[j] + d < out[i]) out[i] = out[j] + d; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x) relax(i, i - 1, CELL);
      if (y) { relax(i, i - w, CELL); if (x) relax(i, i - w - 1, D); if (x < w - 1) relax(i, i - w + 1, D); }
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (x < w - 1) relax(i, i + 1, CELL);
      if (y < h - 1) { relax(i, i + w, CELL); if (x < w - 1) relax(i, i + w + 1, D); if (x) relax(i, i + w - 1, D); }
    }
    for (let i = 0; i < out.length; i++) out[i] = Math.max(0, out[i] - CELL / 2);
    return out;
  }

  private regions(): Int32Array {
    const out = new Int32Array(this.w * this.h).fill(-1);
    let k = 0;
    for (let i = 0; i < out.length; i++) {
      if (out[i] >= 0 || this.wallGap[i] < BODY) continue;
      const todo = [i];
      out[i] = k;
      while (todo.length) for (const [j] of this.around(todo.pop()!)) if (out[j] < 0 && this.wallGap[j] >= BODY) { out[j] = k; todo.push(j); }
      k++;
    }
    return out;
  }

  private around(i: number): [number, number][] {
    const { w, h } = this, x = i % w, y = (i - x) / w, out: [number, number][] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h) continue;
      out.push([i + dy * w + dx, dx && dy ? CELL * Math.SQRT2 : CELL]);
    }
    return out;
  }

  // ── Se tenir quelque part ────────────────────────────────────────────────

  /** On tient debout ici, sans toucher un mur ni un meuble. */
  stands(p: Pt): boolean {
    const i = this.index(p.x, p.y);
    return i >= 0 && this.wallGap[i] >= BODY && this.kind[i] === FREE && this.gap[i] >= 0.05;
  }

  /** Un robot de ce rayon tient ici, sans toucher un mur ni un meuble. */
  clear(p: Pt, r: number): boolean {
    const i = this.index(p.x, p.y);
    return i >= 0 && this.kind[i] === FREE && this.wallGap[i] >= Math.max(r, BODY) && this.gap[i] >= r;
  }

  /** Peut-on aller de l'un à l'autre, en partant des places libres les plus proches ? */
  joinedNear(a: Pt, b: Pt): boolean {
    const i = this.zoneNear(a);
    return i >= 0 && i === this.zoneNear(b);
  }

  /** On ne traverse aucun mur ici (un meuble, si). */
  passes(p: Pt): boolean {
    const i = this.index(p.x, p.y);
    return i >= 0 && this.wallGap[i] >= BODY;
  }

  /** L'ouverture dans laquelle on se trouve. */
  gateAt(p: Pt): Gate | null {
    const i = this.index(p.x, p.y), g = i < 0 ? -1 : this.gateOf[i];
    return g < 0 ? null : this.gates[g];
  }

  /** Peut-on aller de l'un à l'autre à pied ? */
  joined(a: Pt, b: Pt): boolean {
    const i = this.index(a.x, a.y), j = this.index(b.x, b.y);
    return i >= 0 && j >= 0 && this.zone[i] >= 0 && this.zone[i] === this.zone[j];
  }

  /**
   * La place libre la plus proche d'un point. `from` : d'où l'on vient, pour ne
   * jamais proposer l'autre côté d'un mur.
   */
  nearest(p: Pt, from?: Pt, reach = 3): Pt | null {
    const home = from ? this.zoneNear(from) : -1;
    let best: Pt | null = null, d0 = Infinity;
    this.box(p.x - reach, p.y - reach, p.x + reach, p.y + reach, (i, c) => {
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d >= d0 || d > reach || this.kind[i] !== FREE || this.wallGap[i] < BODY || this.gap[i] < 0.05) return;
      if (home >= 0 && this.zone[i] !== home) return;
      best = c;
      d0 = d;
    });
    return best;
  }

  private zoneNear(p: Pt): number {
    let best = -1, d0 = Infinity;
    this.box(p.x - 1, p.y - 1, p.x + 1, p.y + 1, (i, c) => {
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (this.zone[i] >= 0 && d < d0) { best = this.zone[i]; d0 = d; }
    });
    return best;
  }

  /**
   * Avancer d'un pas : le long d'un mur on glisse, on ne s'y colle pas. Déjà
   * dans un meuble (on y est arrivé par un chemin), on peut toujours en sortir.
   */
  slide(a: Pt, b: Pt): Pt {
    const from = this.index(a.x, a.y), soft = from >= 0 && this.kind[from] === THING;
    const ok = (p: Pt) => { const i = this.index(p.x, p.y); return i >= 0 && this.wallGap[i] >= BODY && (soft || this.kind[i] === FREE); };
    if (ok(b)) return b;
    for (const p of [{ x: b.x, y: a.y }, { x: a.x, y: b.y }]) if (ok(p)) return p;
    // Le long d'un mur en biais : la moitié du pas, un peu tournée.
    const d = sub(b, a);
    for (const k of [0.6, -0.6, 1.1, -1.1]) {
      const c = Math.cos(k), s = Math.sin(k), p = add(a, mul({ x: d.x * c - d.y * s, y: d.x * s + d.y * c }, 0.6));
      if (ok(p)) return p;
    }
    return a;
  }

  // ── Le chemin ────────────────────────────────────────────────────────────

  private price(i: number): number {
    const g = this.wallGap[i];
    if (g < BODY) return Infinity;
    // Au milieu du couloir plutôt que contre le mur, autour de la table plutôt qu'à travers.
    const near = g < 0.45 ? 1 + (0.45 - g) * 2 : 1;
    return this.kind[i] === THING ? near * 14 : this.gap[i] < 0.15 ? near * 2.2 : near;
  }

  /** Le chemin de `a` à `b`, déjà arrondi. `null` : aucun passage. */
  path(a: Pt, b: Pt): Pt[] | null {
    const s = this.index(a.x, a.y), e = this.index(b.x, b.y);
    if (s < 0 || e < 0 || this.wallGap[e] < BODY) return null;
    const { came, cost } = this.flood(s, e);
    if (!Number.isFinite(cost[e])) return null;
    const cells: Pt[] = [b];
    for (let i = came[e]; i !== s && i >= 0; i = came[i]) cells.push(this.center(i));
    cells.push(a);
    return round(this.taut(cells.reverse()));
  }

  /** Longueur à pied (en coût) de `a` vers chaque point, en une seule recherche. */
  reach(a: Pt, to: readonly Pt[]): number[] {
    const { cost } = this.flood(this.index(a.x, a.y), -1);
    return to.map((p) => { const i = this.index(p.x, p.y); return i < 0 ? Infinity : cost[i]; });
  }

  private flood(s: number, e: number): { came: Int32Array; cost: Float32Array } {
    const n = this.w * this.h, came = new Int32Array(n).fill(-1), cost = new Float32Array(n).fill(Infinity);
    if (s < 0) return { came, cost };
    const goal = e >= 0 ? this.center(e) : null, heap = new Heap();
    cost[s] = 0;
    heap.push(s, 0);
    const done = new Uint8Array(n);
    for (let i = heap.pop(); i >= 0; i = heap.pop()) {
      if (done[i]) continue;
      done[i] = 1;
      if (i === e) break;
      for (const [j, d] of this.around(i)) {
        if (done[j]) continue;
        const p = this.price(j);
        // On part parfois collé à un mur : les premiers pas l'en décollent.
        const step = Number.isFinite(p) ? p : this.kind[j] < WALL && this.wallGap[j] > this.wallGap[i] ? 8 : Infinity;
        const c = cost[i] + d * step;
        if (c >= cost[j]) continue;
        cost[j] = c;
        came[j] = i;
        const q = goal && this.center(j);
        heap.push(j, q ? c + Math.hypot(q.x - goal!.x, q.y - goal!.y) : c);
      }
    }
    return { came, cost };
  }

  /** On va tout droit de l'un à l'autre, sans frôler un mur ni enjamber un meuble. */
  private straight(a: Pt, b: Pt): boolean {
    const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(L / (CELL * 0.5));
    for (let k = 1; k < n; k++) {
      const i = this.index(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n);
      if (i < 0 || this.wallGap[i] < BODY || this.kind[i] !== FREE || this.gap[i] < 0.1) return false;
    }
    return true;
  }

  /** Tend la corde : seuls restent les points où l'on tourne. */
  private taut(cells: Pt[]): Pt[] {
    const out = [cells[0]];
    let i = 0;
    while (i < cells.length - 1) {
      let j = i + 1;
      while (j + 1 < cells.length && this.straight(cells[i], cells[j + 1])) j++;
      out.push(cells[j]);
      i = j;
    }
    return out;
  }

  // ── Le regard ────────────────────────────────────────────────────────────

  /**
   * Ce que vise un regard parti de l'œil, à la hauteur `eye`. `shut` dit si une
   * porte est fermée. Rien au bout (le ciel, l'horizon) : `null`.
   */
  aim(from: Pt, eye: number, d: { x: number; y: number; h: number }, shut: (id: string) => boolean): Aim | null {
    const STEP = 0.04;
    let past: Pt = from;
    for (let s = 0.12; s < 40; s += STEP) {
      const p = { x: from.x + d.x * s, y: from.y + d.y * s }, y = eye + d.h * s;
      if (y <= 0) {
        const well = this.wells.findIndex((w) => pointInPolygon(p, w));
        if (well >= 0) return { kind: 'stairs', at: p, id: this.down[well].id, up: false };
        return { kind: 'floor', at: p };
      }
      const i = this.index(p.x, p.y);
      if (i < 0) {
        if (d.h >= 0) return null;
        // Au-delà du jardin : aussi loin qu'on peut aller dans cette direction.
        return { kind: 'floor', at: past };
      }
      if (y < this.top[i]) {
        if (this.stairOf[i] >= 0 && this.kind[i] === THING && this.up[this.stairOf[i]]) return { kind: 'stairs', at: p, id: this.up[this.stairOf[i]].id, up: true };
        return this.kind[i] >= WALL ? { kind: 'wall', at: past } : { kind: 'floor', at: p };
      }
      const g = this.gateOf[i];
      if (g >= 0) {
        const gate = this.gates[g];
        if (y > gate.height) return { kind: 'wall', at: past };
        if (gate.leaf && !gate.glass && shut(gate.id)) return { kind: 'gate', at: this.beyond(gate, from), gate };
      }
      past = p;
    }
    return null;
  }

  /** De l'autre côté d'une ouverture, vue d'ici. */
  beyond(g: Gate, from: Pt, far = 1.1): Pt {
    const side = (from.x - g.at.x) * g.normal.x + (from.y - g.at.y) * g.normal.y > 0 ? -1 : 1;
    return add(g.at, mul(g.normal, side * far));
  }

  /** Voit-on ce point d'ici, sans mur ni porte fermée entre les deux ? */
  sees(a: Pt, b: Pt, shut: (id: string) => boolean): boolean {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    // Le dernier pas ne compte pas : un interrupteur est dans l'épaisseur du mur.
    for (let s = 0.1; s < L - 0.22; s += 0.07) {
      const i = this.index(a.x + ((b.x - a.x) * s) / L, a.y + ((b.y - a.y) * s) / L);
      if (i < 0) continue;
      if (this.kind[i] === WALL && this.top[i] > 1.9) return false;
      const g = this.gateOf[i];
      if (g >= 0 && this.gates[g].leaf && !this.gates[g].glass && shut(this.gates[g].id)) return false;
    }
    return true;
  }

  /** Jusqu'où porte le regard dans une direction, à hauteur d'yeux. */
  view(from: Pt, yaw: number, far = 9): number {
    const d = aheadOf(yaw);
    for (let s = 0.15; s < far; s += 0.1) {
      const i = this.index(from.x + d.x * s, from.y + d.y * s);
      if (i < 0) return s;
      if (this.kind[i] === WALL && this.top[i] > 1.5) return s;
      if (this.kind[i] === THING && this.top[i] > 1.5) return s;
    }
    return far;
  }

  /** Où porter le regard en arrivant ici : devant soi, là où il va le plus loin. */
  lookAhead(from: Pt, ahead: Pt): number {
    const straight = yawTo({ x: 0, y: 0 }, ahead);
    let best = straight, most = -1;
    for (let k = -5; k <= 5; k++) {
      let sum = 0;
      for (let q = -2; q <= 2; q++) sum += this.view(from, straight + k * 0.16 + q * 0.2);
      sum *= 0.6 + 0.4 * Math.cos(k * 0.16);
      if (sum > most) { most = sum; best = straight + k * 0.16; }
    }
    return best;
  }

  /**
   * Le coin d'une pièce d'où on la voit le mieux, et la direction où regarder.
   * On ne juge que ce que la pièce montre d'elle-même : pas le jardin.
   */
  bestSpot(poly: readonly Pt[], from?: Pt): Spot | null {
    const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
    const home = from ? this.zoneNear(from) : -1;
    const spots: Pt[] = [];
    const width = Math.max(...xs) - Math.min(...xs), depth = Math.max(...ys) - Math.min(...ys);
    const every = Math.max(2, Math.round(Math.sqrt(Math.max(1, width * depth) / 90) / CELL));
    this.box(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (i, p) => {
      if ((i % this.w) % every || Math.floor(i / this.w) % every) return;
      if (this.kind[i] !== FREE || this.wallGap[i] < BODY + 0.05 || this.gap[i] < 0.08 || this.gateOf[i] >= 0 || !pointInPolygon(p, poly)) return;
      if (home >= 0 && this.zone[i] !== home) return;
      spots.push(p);
    });
    // Une pièce trop meublée : on se tient où l'on peut, quitte à frôler un meuble.
    if (!spots.length) this.box(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (i, p) => {
      if (this.wallGap[i] >= BODY && pointInPolygon(p, poly) && (home < 0 || this.zone[i] === home)) spots.push(p);
    });
    const RAYS = 32, wide = 7;
    let best: Spot | null = null, most = -Infinity;
    for (const p of spots) {
      const seen = Array.from({ length: RAYS }, (_, k) => {
        const yaw = (k / RAYS) * Math.PI * 2, far = this.view(p, yaw, 7.5), d = aheadOf(yaw);
        // On s'arrête au bord de la pièce : la suivante aura son tour.
        let s = 0;
        while (s < far && pointInPolygon({ x: p.x + d.x * s, y: p.y + d.y * s }, poly)) s += 0.2;
        return Math.min(s, far);
      });
      for (let k = 0; k < RAYS; k++) {
        let sum = 0;
        for (let q = -(wide - 1) / 2; q <= (wide - 1) / 2; q++) { const v = seen[(k + q + RAYS) % RAYS]; sum += v * v * (q === 0 ? 1.3 : 1); }
        // Pas le nez dans un meuble.
        const i = this.index(p.x, p.y);
        sum *= this.gap[i] < 0.3 ? 0.9 : 1;
        if (sum > most) { most = sum; best = { x: p.x, y: p.y, yaw: (k / RAYS) * Math.PI * 2 }; }
      }
    }
    return best;
  }
}

/** Une ouverture par où l'on passe : une porte, un passage, une baie, une porte-fenêtre. */
export function passable(o: PlanOpening): boolean {
  return o.kind === 'window' ? o.sill <= 0.12 && o.height >= 1.9 : o.sill <= 0.12;
}

/** Arrondit les angles d'un chemin : on ne tourne pas sur place, on prend le virage. */
function round(line: Pt[]): Pt[] {
  let out = line;
  for (let pass = 0; pass < 2; pass++) {
    if (out.length < 3) return out;
    const next = [out[0]];
    for (let i = 1; i < out.length - 1; i++) {
      const p = out[i];
      for (const q of [out[i - 1], out[i + 1]]) {
        const L = Math.hypot(q.x - p.x, q.y - p.y) || 1, cut = Math.min(0.28 / (pass + 1), L * 0.3);
        next.push({ x: p.x + ((q.x - p.x) / L) * cut, y: p.y + ((q.y - p.y) / L) * cut });
      }
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

/** Un tas : toujours la case la moins chère d'abord. */
class Heap {
  private readonly ids: number[] = [];
  private readonly keys: number[] = [];

  push(id: number, key: number) {
    const { ids, keys } = this;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p]; keys[i] = keys[p];
      i = p;
    }
    ids[i] = id; keys[i] = key;
  }

  pop(): number {
    const { ids, keys } = this;
    if (!ids.length) return -1;
    const out = ids[0], id = ids.pop()!, key = keys.pop()!;
    if (!ids.length) return out;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= ids.length) break;
      if (c + 1 < ids.length && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= key) break;
      ids[i] = ids[c]; keys[i] = keys[c];
      i = c;
    }
    ids[i] = id; keys[i] = key;
    return out;
  }
}
