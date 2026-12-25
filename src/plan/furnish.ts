/**
 * plan/furnish.ts — meubler une pièce tout seul.
 *
 * On raisonne comme quelqu'un qui emménage : les meubles vont par groupes (le
 * lit et ses chevets, le canapé face à la télé, la table et ses chaises), le
 * plus important se place d'abord, et chacun a besoin de place autour de lui.
 *
 * Une disposition n'est retenue que si on pourrait y vivre : les portes
 * s'ouvrent, rien de haut ne bouche une fenêtre, rien ne traverse un mur, et
 * on passe d'une porte à l'autre sans enjamber le canapé. Parmi celles qui
 * respectent tout cela, on garde les plus agréables ; demander « une autre »
 * passe à la suivante.
 *
 * Aucun appel réseau, aucune IA : les dimensions viennent de `sizes.ts`.
 */

import type { PlanDoc, PlanItem } from './types';
import { type Pt, add, sub, mul, dot, cross, norm, perp, dist, area, insidePoint, pointInPolygon, round3 } from './geometry';
import { faces, wallEnds, isBoundary, newId, type Face } from './graph';
import { roomsBeside } from './brief';
import { evokes, normalizeName, roomTypeOf, type RoomType } from './rooms';
import { layout, toPlan, wellCorners, stairRise, stairAxes } from './stairs';
import { catalogItem } from './catalog';
import { floorViews, floorDoc, withFloorDoc } from './floors';
import { SIZES } from './sizes';
import { accentOf, dress } from './looks';

// ── Ce qu'on pose ──────────────────────────────────────────────────────────

/** À quoi sert un groupe : on n'ajoute pas un second lit à une chambre qui en a un. */
export type Kind =
  | 'sofa' | 'dining' | 'bed' | 'wardrobe' | 'dresser' | 'desk' | 'shelf' | 'kitchen' | 'bath' | 'sink'
  | 'toilet' | 'washer' | 'coat' | 'mat' | 'plant' | 'lamp' | 'curtain' | 'rug' | 'frame' | 'other';

type Size = [number, number, number];

/** Un meuble dans le repère de son groupe : `x` le long du mur, `y` en s'en éloignant. */
interface Part {
  m: string;
  x: number;
  y: number;
  /** Tourné par rapport au groupe ; 0 : dos au mur. */
  rot?: number;
  size?: Size;
  /** Hauteur du bas, s'il n'est pas posé au sol. */
  up?: number;
  /** Sans lui, le groupe reste valable (un cadre, un meuble haut là où passe la fenêtre). */
  extra?: boolean;
}

/** Un espace à garder libre, dans le même repère : son milieu et ses côtés. */
interface Zone { x: number; y: number; w: number; d: number }

interface Group {
  parts: Part[];
  clear: Zone[];
  /** Les points d'où l'on s'en sert : on doit pouvoir en atteindre un. Par défaut, les espaces libres. */
  reach?: Pt[];
  /** Emprise le long du mur. */
  x0: number;
  x1: number;
  /** 0 pour la version la plus belle, davantage pour les versions réduites. */
  rank: number;
  /** Se cale dans un angle, du côté de `x0`. */
  corner?: boolean;
  /** En dernier recours : la porte peut le frôler (des WC sans cuvette seraient pires). */
  tight?: boolean;
}

const dims = (m: string) => { const s = SIZES[m] ?? [0.6, 0.6, 0.6]; return { w: s[0], d: s[1], h: s[2] }; };
const sizeOf = (p: Part) => (p.size ? { w: p.size[0], d: p.size[1], h: p.size[2] } : dims(p.m));

/** Le même groupe, vu dans un miroir. */
const mirror = (g: Group): Group => ({
  ...g, x0: -g.x1, x1: -g.x0,
  parts: g.parts.map((p) => ({ ...p, x: -p.x, ...(p.rot ? { rot: -p.rot } : {}) })),
  clear: g.clear.map((z) => ({ ...z, x: -z.x })),
  ...(g.reach ? { reach: g.reach.map((p) => ({ x: -p.x, y: p.y })) } : {}),
});

// ── La pièce ───────────────────────────────────────────────────────────────

/** Un volume occupé ou réservé : son contour au sol, et de quelle hauteur à quelle hauteur. */
interface Block { poly: Pt[]; lo: number; hi: number; x0: number; y0: number; x1: number; y1: number }

function block(contour: Pt[], lo = 0, hi = 2.4): Block {
  const poly = area(contour) < 0 ? [...contour].reverse() : contour;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of poly) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  return { poly, lo, hi, x0, y0, x1, y1 };
}

/** Un rectangle du plan : son milieu, la direction de sa largeur, ses côtés. */
function rect(c: Pt, u: Pt, w: number, d: number): Pt[] {
  const a = mul(u, w / 2), b = mul(perp(u), d / 2);
  return [sub(sub(c, a), b), sub(add(c, a), b), add(add(c, a), b), add(sub(c, a), b)];
}

/** Deux contours convexes se recouvrent-ils de plus de `slack` ? */
function collide(a: Block, b: Block, slack = 0.012): boolean {
  if (a.x1 <= b.x0 + slack || b.x1 <= a.x0 + slack || a.y1 <= b.y0 + slack || b.y1 <= a.y0 + slack) return false;
  if (a.hi <= b.lo + 0.01 || b.hi <= a.lo + 0.01) return false;
  for (const [p, q] of [[a.poly, b.poly], [b.poly, a.poly]]) {
    for (let i = 0; i < p.length; i++) {
      const n = perp(norm(sub(p[(i + 1) % p.length], p[i])));
      let pa = Infinity, pb = -Infinity, qa = Infinity, qb = -Infinity;
      for (const v of p) { const k = dot(v, n); pa = Math.min(pa, k); pb = Math.max(pb, k); }
      for (const v of q) { const k = dot(v, n); qa = Math.min(qa, k); qb = Math.max(qb, k); }
      if (pb <= qa + slack || qb <= pa + slack) return false;
    }
  }
  return true;
}

/** Un pan de mur d'un seul tenant, vu de la pièce. */
interface Run {
  /** Origine, direction, et direction vers la pièce. */
  o: Pt; u: Pt; n: Pt;
  len: number;
  /** De l'axe du mur à sa face intérieure. */
  inset: number;
  /** Une limite sans mur : on n'y adosse rien. */
  open: boolean;
  /** L'angle avec le pan précédent (`start`) et le suivant est un vrai coin de pièce. */
  start: boolean; end: boolean;
  /** Une fenêtre, une porte : où, le long du pan. */
  holes: { from: number; to: number; kind: string }[];
}

/** Un repère posé contre un mur ou au milieu de la pièce. */
interface Frame { o: Pt; u: Pt; n: Pt; rot: number }
const frame = (o: Pt, rot: number): Frame => {
  const a = (rot * Math.PI) / 180;
  return { o, rot, u: { x: Math.cos(a), y: Math.sin(a) }, n: { x: -Math.sin(a), y: Math.cos(a) } };
};
const at = (f: Frame, x: number, y: number): Pt => add(f.o, add(mul(f.u, x), mul(f.n, y)));
const degrees = (r: number) => { const d = ((Math.round(r * 100) / 100) % 360 + 360) % 360; return d > 180 ? d - 360 : d; };

/** Une ouverture par laquelle on passe : on doit pouvoir y arriver. */
interface Way { p: Pt; n: Pt; w: number; to: RoomType | 'outside' | undefined; entry: boolean }

const CELL = 0.12;
/** Demi-largeur d'une personne qui passe. */
const BODY = 0.24;

class Space {
  runs: Run[] = [];
  solid: Block[] = [];
  clear: Block[] = [];
  /** Le strict nécessaire devant les portes, quand la pièce est minuscule. */
  narrow: Block[] = [];
  ways: Way[] = [];
  windows: { p: Pt; n: Pt; w: number; sill: number; head: number; kind: string }[] = [];
  center: Pt;
  area: number;
  /** La direction du plus long mur : les tables s'alignent dessus. */
  main = 0;
  private grid: { x: number; y: number; nx: number; ny: number; free: Uint8Array };
  /** Les portes qu'on relie déjà dans la pièce vide : les autres (derrière un escalier) ne comptent pas. */
  private joined: boolean[] = [];

  constructor(private doc: PlanDoc, readonly face: Face, below?: PlanDoc) {
    const { poly } = face;
    this.area = face.area;
    this.center = insidePoint(poly);
    this.readRuns();
    this.readWalls();
    this.readOpenings();
    for (const s of doc.stairs ?? []) {
      const rise = stairRise(doc);
      for (const st of layout(s, rise).steps) this.solid.push(block(st.poly.map((p) => toPlan(s, p)), 0, 2.4));
      // Le pied de l'escalier : on doit pouvoir s'y engager.
      const foot = layout(s, rise).steps[0].poly.map((p) => toPlan(s, p));
      const c = mul(foot.reduce(add, { x: 0, y: 0 }), 1 / foot.length), { along } = stairAxes(s);
      this.clear.push(block(rect(add(c, mul(along, -0.55)), perp(along), s.width, 0.8)));
    }
    for (const s of below?.stairs ?? []) this.solid.push(block(wellCorners(s, stairRise(below!)), 0, 2.4));
    this.grid = this.makeGrid();
    const { doors, seen } = this.flood(this.grid.free);
    this.joined = doors.map((c) => c >= 0 && seen[c] === 1);
  }

  private readRuns() {
    const { nodes, poly } = this.face;
    const n = poly.length;
    const walls = new Map(this.doc.walls.flatMap((w) => [[`${w.a}>${w.b}`, w], [`${w.b}>${w.a}`, w]]));
    const list: Run[] = [];
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const w = walls.get(`${nodes[i]}>${nodes[(i + 1) % n]}`);
      const u = norm(sub(b, a)), l = dist(a, b);
      const open = !w || isBoundary(this.doc, w);
      const inset = open || !w ? 0 : (w.thickness ?? this.doc.wallThickness) / 2;
      const last = list[list.length - 1];
      // Un coin où seul un mur voisin s'accroche ne coupe pas le pan.
      if (last && cross(last.u, u) === 0 ? dot(last.u, u) > 0 : last && Math.abs(cross(last.u, u)) < 0.01 && dot(last.u, u) > 0) {
        if (last.open === open && Math.abs(last.inset - inset) < 0.005) { last.len += l; continue; }
      }
      list.push({ o: a, u, n: perp(u), len: l, inset, open, start: false, end: false, holes: [] });
    }
    const first = list[0], last = list[list.length - 1];
    if (list.length > 1 && Math.abs(cross(last.u, first.u)) < 0.01 && dot(last.u, first.u) > 0 && last.open === first.open && Math.abs(last.inset - first.inset) < 0.005) {
      first.o = last.o; first.len += last.len; list.pop();
    }
    list.forEach((r, i) => {
      const prev = list[(i - 1 + list.length) % list.length], next = list[(i + 1) % list.length];
      // Un coin rentrant de la pièce : les deux pans tournent vers l'intérieur.
      r.start = cross(prev.u, r.u) > 0.95 && !prev.open;
      r.end = cross(r.u, next.u) > 0.95 && !next.open;
    });
    this.runs = list;
    const long = [...list].filter((r) => !r.open).sort((a, b) => b.len - a.len)[0] ?? list[0];
    this.main = degrees((Math.atan2(long.u.y, long.u.x) * 180) / Math.PI);
  }

  /** L'intervalle utilisable d'un pan : entre les faces des murs qui le bordent. */
  usable(i: number): [number, number] {
    const r = this.runs[i], n = this.runs.length;
    const prev = this.runs[(i - 1 + n) % n], next = this.runs[(i + 1) % n];
    return [r.start ? prev.inset : 0, r.len - (r.end ? next.inset : 0)];
  }

  private readWalls() {
    const f = block(this.face.poly);
    for (const w of this.doc.walls) {
      const [a, b] = wallEnds(this.doc, w);
      if (Math.max(a.x, b.x) < f.x0 - 0.3 || Math.min(a.x, b.x) > f.x1 + 0.3 || Math.max(a.y, b.y) < f.y0 - 0.3 || Math.min(a.y, b.y) > f.y1 + 0.3) continue;
      const open = isBoundary(this.doc, w);
      const t = open ? 0.02 : w.thickness ?? this.doc.wallThickness;
      this.solid.push(block(rect(mul(add(a, b), 0.5), norm(sub(b, a)), dist(a, b) + (open ? 0 : t), t), 0, 3));
    }
  }

  private readOpenings() {
    const inside = (p: Pt) => pointInPolygon(p, this.face.poly);
    const all = faces(this.doc);
    for (const o of this.doc.openings) {
      const w = this.doc.walls.find((q) => q.id === o.wall);
      if (!w) continue;
      const [a, b] = wallEnds(this.doc, w), u = norm(sub(b, a)), front = perp(u);
      const c = add(a, mul(u, o.offset)), half = (w.thickness ?? this.doc.wallThickness) / 2;
      const n = inside(add(c, mul(front, half + 0.05))) ? front : inside(add(c, mul(front, -half - 0.05))) ? mul(front, -1) : null;
      if (!n) continue;
      const face = add(c, mul(n, half));
      const run = this.runs.find((r) => Math.abs(cross(r.u, u)) < 0.02 && dot(r.n, n) > 0.9 && Math.abs(dot(sub(c, r.o), r.n)) < 0.05
        && dot(sub(c, r.o), r.u) > 0 && dot(sub(c, r.o), r.u) < r.len);
      const s = run ? dot(sub(c, run.o), run.u) : 0;
      run?.holes.push({ from: s - o.width / 2, to: s + o.width / 2, kind: o.kind });
      const strip = (depth: number, extra = 0) => rect(add(face, mul(n, depth / 2)), u, o.width + extra, depth);
      if (o.kind === 'window') {
        // On peut s'adosser sous une fenêtre, pas devant.
        this.solid.push(block(strip(0.22), o.sill + 0.14, o.sill + o.height));
        this.windows.push({ p: face, n, w: o.width, sill: o.sill, head: o.sill + o.height, kind: o.kind });
        continue;
      }
      if (o.kind === 'slider') this.windows.push({ p: face, n, w: o.width, sill: 0, head: o.height, kind: o.kind });
      const s2 = roomsBeside(this.doc, w, all);
      const other = dot(n, front) > 0 ? s2.back : s2.front;
      const to = other ? roomTypeOf(this.doc.rooms.find((r) => r.id === other)?.name) : 'outside' as const;
      const entry = o.kind === 'door' && (o.style === 'entry' || to === 'outside');
      // Une porte qui s'ouvre dans cette pièce balaie un quart de disque ; sinon il faut juste passer.
      const sweeps = o.kind === 'door' && (o.swing === 'front') === (dot(n, front) > 0);
      if (sweeps) {
        const sign = o.hinge === 'start' ? 1 : -1, hinge = sub(face, mul(u, (sign * o.width) / 2)), r = o.width + 0.05;
        const arc = [0, 1, 2, 3, 4, 5, 6].map((k) => {
          const a = (k * Math.PI) / 12;
          return add(hinge, add(mul(u, sign * r * Math.cos(a)), mul(n, r * Math.sin(a))));
        });
        this.clear.push(block([hinge, ...arc]));
        if (this.area > 5) this.clear.push(block(strip(0.6)));
      } else this.clear.push(block(strip(o.kind === 'slider' ? 0.55 : this.area < 4 ? 0.55 : 0.75, 0.06)));
      this.narrow.push(block(strip(0.42, -0.1)));
      this.ways.push({ p: face, n, w: o.width, to, entry });
    }
    // Une limite sans mur est un grand passage.
    for (const r of this.runs) {
      if (!r.open || r.len < 0.7) continue;
      const c = add(r.o, mul(r.u, r.len / 2));
      const s = this.doc.walls.map((w) => ({ w, e: wallEnds(this.doc, w) })).find(({ w, e }) => isBoundary(this.doc, w) && dist(mul(add(e[0], e[1]), 0.5), c) < 0.05);
      const sides = s && roomsBeside(this.doc, s.w, all);
      const names = sides ? [sides.front, sides.back].map((id) => roomTypeOf(this.doc.rooms.find((q) => q.id === id)?.name)) : [];
      const me = roomTypeOf(this.doc.rooms.find((q) => pointInPolygon(q.seed, this.face.poly))?.name);
      this.ways.push({ p: c, n: r.n, w: Math.min(r.len, 1.4), to: names.find((x) => x !== me), entry: false });
    }
  }

  // ── Circuler ─────────────────────────────────────────────────────────────

  private makeGrid() {
    const b = block(this.face.poly);
    const nx = Math.max(1, Math.ceil((b.x1 - b.x0) / CELL)), ny = Math.max(1, Math.ceil((b.y1 - b.y0) / CELL));
    const g = { x: b.x0, y: b.y0, nx, ny, free: new Uint8Array(nx * ny) };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (pointInPolygon({ x: b.x0 + (i + 0.5) * CELL, y: b.y0 + (j + 0.5) * CELL }, this.face.poly)) g.free[j * nx + i] = 1;
    }
    for (const s of this.solid) if (s.lo < 1.6) this.stamp(g, g.free, s);
    return g;
  }

  /** Bouche les cases trop proches d'un volume pour qu'on y passe. */
  private stamp(g: { x: number; y: number; nx: number; ny: number }, free: Uint8Array, b: Block) {
    const i0 = Math.max(0, Math.floor((b.x0 - BODY - g.x) / CELL)), i1 = Math.min(g.nx - 1, Math.ceil((b.x1 + BODY - g.x) / CELL));
    const j0 = Math.max(0, Math.floor((b.y0 - BODY - g.y) / CELL)), j1 = Math.min(g.ny - 1, Math.ceil((b.y1 + BODY - g.y) / CELL));
    const n = b.poly.length, r2 = BODY * BODY;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * g.nx + i;
      if (!free[k]) continue;
      const px = g.x + (i + 0.5) * CELL, py = g.y + (j + 0.5) * CELL;
      // Contour convexe, parcouru dans le sens des aires positives : dedans si
      // l'on est du même côté de tous les bords.
      let inside = true, near = false;
      for (let e = 0; e < n && !near; e++) {
        const a = b.poly[e], c = b.poly[e + 1 === n ? 0 : e + 1];
        const ex = c.x - a.x, ey = c.y - a.y, dx = px - a.x, dy = py - a.y;
        if (ex * dy - ey * dx < 0) inside = false;
        const t = Math.max(0, Math.min(1, (dx * ex + dy * ey) / (ex * ex + ey * ey || 1)));
        const qx = dx - t * ex, qy = dy - t * ey;
        near = qx * qx + qy * qy < r2;
      }
      if (near || inside) free[k] = 0;
    }
  }

  /** La case libre la plus proche d'un point. */
  private cell(free: Uint8Array, p: Pt, r: number): number {
    const g = this.grid, ci = Math.floor((p.x - g.x) / CELL), cj = Math.floor((p.y - g.y) / CELL);
    for (let d = 0; d <= r; d++) for (let j = cj - d; j <= cj + d; j++) for (let i = ci - d; i <= ci + d; i++) {
      if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) === d && i >= 0 && j >= 0 && i < g.nx && j < g.ny && free[j * g.nx + i]) return j * g.nx + i;
    }
    return -1;
  }

  /** Tout ce qu'on atteint à pied depuis la porte la mieux reliée. */
  private flood(free: Uint8Array): { doors: number[]; seen: Uint8Array } {
    const { nx } = this.grid;
    const doors = this.ways.map((w) => this.cell(free, add(w.p, mul(w.n, 0.4)), 4));
    let best = { doors, seen: new Uint8Array(free.length) }, most = 0;
    const tried = new Uint8Array(free.length);
    for (const start of doors) {
      if (start < 0 || tried[start]) continue;
      const seen = new Uint8Array(free.length), queue = [start];
      const visit = (k: number) => { if (free[k] && !seen[k]) { seen[k] = tried[k] = 1; queue.push(k); } };
      visit(start);
      for (let q = 0; q < queue.length; q++) {
        const k = queue[q], i = k % nx;
        if (i > 0) visit(k - 1);
        if (i < nx - 1) visit(k + 1);
        if (k >= nx) visit(k - nx);
        if (k + nx < free.length) visit(k + nx);
      }
      const n = doors.filter((c) => c >= 0 && seen[c]).length * 1e6 + queue.length;
      if (n > most) { most = n; best = { doors, seen }; }
    }
    return best;
  }

  /** Peut-on encore aller d'une porte à l'autre, et approcher de chaque groupe ? */
  walkable(placed: Block[], reach: Pt[][]): boolean {
    if (this.area < 3 || !this.joined.some((x) => x)) return true;
    const free = this.grid.free.slice();
    for (const b of placed) if (b.lo < 1.6 && b.hi > 0.06) this.stamp(this.grid, free, b);
    const { doors, seen } = this.flood(free);
    if (doors.some((c, i) => this.joined[i] && (c < 0 || !seen[c]))) return false;
    return reach.every((points) => !points.length || points.some((p) => { const c = this.cell(free, p, 2); return c >= 0 && seen[c] === 1; }));
  }

  /** Distance libre devant un point, jusqu'au mur d'en face. */
  depth(p: Pt, n: Pt): number {
    let best = Infinity;
    for (const r of this.runs) {
      const den = cross(n, r.u);
      if (Math.abs(den) < 1e-6) continue;
      const d = sub(r.o, p), t = cross(d, r.u) / den, s = cross(d, n) / den;
      if (t > 0.05 && s > -1e-6 && s < r.len + 1e-6) best = Math.min(best, t - (r.open ? 0 : r.inset / Math.max(0.2, Math.abs(den))));
    }
    return best;
  }

  /** Où se trouve une pièce voisine : sa porte ou son passage. */
  toward(...types: (RoomType | 'outside')[]): Pt | null {
    const w = this.ways.find((q) => q.to && types.includes(q.to));
    return w ? w.p : null;
  }

  inside(b: Block, c: Pt): boolean {
    return pointInPolygon(c, this.face.poly) && !this.solid.some((s) => collide(b, s));
  }
}

// ── Les groupes de meubles ─────────────────────────────────────────────────

const LAMP = 'lampRoundTable';

/** La même chose, pour une pièce où rien d'autre ne tient. */
const squeezed = (g: Group): Group => ({ ...g, tight: true, rank: g.rank + 3, clear: g.clear.map((z) => ({ ...z, d: Math.min(z.d, 0.3), y: z.y - Math.max(0, z.d - 0.3) / 2 })) });

/** Un lit et ses chevets. `corner` : contre le mur d'à côté, un seul chevet. */
function bed(model: string, stands: 0 | 1 | 2, rank: number, stand = 'q_NightStand_1', corner = false): Group {
  const b = dims(model), n = dims(stand), gap = 0.03;
  const parts: Part[] = [{ m: model, x: 0, y: b.d / 2 }];
  const sides = stands === 2 ? [-1, 1] : stands === 1 ? [1] : [];
  for (const s of sides) {
    const x = s * (b.w / 2 + n.w / 2 + gap);
    parts.push({ m: stand, x, y: n.d / 2 }, { m: LAMP, x, y: n.d / 2, up: n.h });
  }
  const reach = (s: number) => ({ x: s * (b.w / 2 + 0.27), y: b.d * 0.62, w: 0.5, d: b.d * 0.6 });
  const clear: Zone[] = corner ? [reach(1)] : [reach(1), reach(-1)];
  // Un grand lit garde un passage à ses pieds.
  if (!corner) clear.push({ x: 0, y: b.d + 0.25, w: b.w, d: 0.5 });
  parts.push({ m: 'p_frame', x: 0, y: 0.03, up: 1.3, extra: true });
  const wide = b.w / 2 + n.w + gap, bare = b.w / 2 + 0.5;
  return {
    parts, clear, rank, corner,
    x0: corner ? -b.w / 2 : stands === 2 ? -wide : -bare,
    x1: stands ? wide : bare,
  };
}

/** Des meubles alignés contre le mur, avec de la place devant pour les ouvrir. */
function row(models: string[], rank: number, front = 0.6, top: Part[] = []): Group {
  const w = models.reduce((s, m) => s + dims(m).w, 0);
  const parts: Part[] = [];
  let x = -w / 2;
  for (const m of models) { const s = dims(m); parts.push({ m, x: x + s.w / 2, y: s.d / 2 }); x += s.w; }
  const d = Math.max(...models.map((m) => dims(m).d));
  return { parts: [...parts, ...top], clear: front ? [{ x: 0, y: d + front / 2, w, d: front }] : [], x0: -w / 2, x1: w / 2, rank };
}

/** Un bureau, sa chaise et son écran. */
function desk(rank: number): Group {
  const d = dims('desk');
  return {
    parts: [
      { m: 'desk', x: 0, y: d.d / 2 },
      { m: 'chairDesk', x: 0, y: d.d / 2 + 0.55, rot: 180 },
      { m: 'computerScreen', x: -0.1, y: 0.24, up: d.h },
      { m: 'q_Light_Desk', x: d.w / 2 - 0.16, y: 0.24, up: d.h },
    ],
    clear: [{ x: 0, y: d.d + 0.75, w: 0.8, d: 0.6 }], x0: -d.w / 2, x1: d.w / 2, rank,
  };
}

/**
 * Le canapé face à la télé. `gap` : de l'un à l'autre. Si le mur d'en face est
 * à la bonne distance, le canapé s'y adosse ; sinon il flotte dans la pièce,
 * avec un passage derrière lui.
 */
function lounge(sofa: string, chair: string | null, depth: number, rank: number, ideal = 2.5): Group | null {
  const tv = dims('cabinetTelevision'), s = dims(sofa), table = dims('tableCoffee');
  const against = depth - tv.d - s.d;
  const wall = against >= 1.25 && against <= 3.3;
  // Trop de place pour s'adosser : le canapé se rapproche, et on passe derrière.
  const gap = wall ? against - 0.02 : ideal;
  if (!wall && depth < tv.d + gap + s.d + 0.75) return null;
  const seat = tv.d + gap;
  const parts: Part[] = [
    { m: 'cabinetTelevision', x: 0, y: tv.d / 2 },
    { m: 'televisionModern', x: 0, y: tv.d / 2, up: tv.h },
    { m: sofa, x: 0, y: seat + s.d / 2, rot: 180 },
  ];
  const clear: Zone[] = [];
  const low = seat - 0.42 - table.d / 2;
  if (gap >= 1.7) {
    parts.push({ m: 'rugRectangle', x: 0, y: Math.min(low + 0.15, seat - 0.6) }, { m: 'tableCoffee', x: 0, y: low });
    clear.push({ x: 0, y: tv.d + 0.25, w: tv.w, d: 0.5 });
  } else clear.push({ x: 0, y: tv.d + gap / 2, w: tv.w, d: gap - 0.05 });
  if (!wall) clear.push({ x: 0, y: seat + s.d + 0.36, w: s.w, d: 0.7 });
  else parts.push({ m: 'p_frame', x: 0, y: depth - 0.03, rot: 180, up: 1.45, extra: true });
  // Le lampadaire au bout du canapé, et un fauteuil de l'autre côté de la table.
  const lamp = dims('lampRoundFloor');
  parts.push({ m: 'lampRoundFloor', x: s.w / 2 + lamp.w / 2 + 0.06, y: seat + s.d / 2 + 0.15, rot: 180, extra: true });
  let x0 = -Math.max(tv.w, s.w) / 2;
  if (chair && gap >= 2) {
    const c = dims(chair), x = -(table.w / 2 + 0.38 + c.d / 2);
    parts.push({ m: chair, x, y: low - 0.05, rot: -90 });
    x0 = Math.min(x0, x - c.d / 2);
  }
  return { parts, clear, x0, x1: Math.max(tv.w, s.w) / 2, rank };
}

/** Un canapé seul contre un mur, avec sa table basse : quand la télé ne tient pas en face. */
function nook(sofa: string, rank: number): Group {
  const s = dims(sofa), t = dims('tableCoffeeSquare');
  return {
    parts: [{ m: sofa, x: 0, y: s.d / 2 }, { m: 'tableCoffeeSquare', x: 0, y: s.d + 0.4 + t.d / 2 }, { m: 'p_frame', x: 0, y: 0.03, up: 1.45, extra: true }],
    clear: [{ x: 0, y: s.d + 0.2, w: s.w, d: 0.35 }], x0: -s.w / 2, x1: s.w / 2, rank,
    reach: [{ x: -t.w / 2 - 0.35, y: s.d + 0.4 }, { x: t.w / 2 + 0.35, y: s.d + 0.4 }],
  };
}

/** Une table et ses chaises, au milieu d'un espace. */
function dining(table: string, chairs: 2 | 4 | 6, rank: number, room = 0.3, chair = 'q_Chair_1'): Group {
  const t = dims(table), c = dims(chair), off = 0.24;
  const parts: Part[] = [{ m: table, x: 0, y: 0 }];
  const side = (x: number, s: number) => parts.push({ m: chair, x, y: s * (t.d / 2 + off), rot: s > 0 ? 180 : 0 });
  if (chairs === 6 || (chairs === 4 && t.w > 1.5)) for (const s of [-1, 1]) for (const k of [-1, 1]) side(k * t.w * 0.22, s);
  else for (const s of [-1, 1]) side(0, s);
  const ends = chairs === 6 || (chairs === 4 && t.w <= 1.5);
  if (ends) for (const s of [-1, 1]) parts.push({ m: chair, x: s * (t.w / 2 + off), y: 0, rot: s > 0 ? 90 : -90 });
  const w = t.w + (ends ? 2 * (off + c.d / 2) : 0), d = t.d + 2 * (off + c.d / 2);
  parts.push({ m: 'q_Houseplant_5', x: 0, y: 0, up: t.h, extra: true });
  return { parts, clear: [{ x: 0, y: 0, w: w + 2 * room, d: d + 2 * room }], x0: -w / 2, x1: w / 2, rank,
    reach: [{ x: 0, y: d / 2 + 0.3 }, { x: 0, y: -d / 2 - 0.3 }, { x: w / 2 + 0.3, y: 0 }, { x: -w / 2 - 0.3, y: 0 }] };
}

/** Une petite table contre le mur, une chaise à chaque bout et une devant. */
function snack(rank: number, chair = 'q_Chair_1'): Group {
  const t = dims('table'), c = dims(chair), off = 0.2, w = t.w + 2 * (off + c.d / 2);
  return {
    parts: [
      { m: 'table', x: 0, y: t.d / 2 }, { m: chair, x: 0, y: t.d + off, rot: 180 },
      { m: chair, x: -t.w / 2 - off, y: t.d / 2, rot: -90 }, { m: chair, x: t.w / 2 + off, y: t.d / 2, rot: 90 },
    ],
    clear: [{ x: 0, y: t.d + off + 0.45, w: 0.8, d: 0.5 }], x0: -w / 2, x1: w / 2, rank,
  };
}

/** Un élément de cuisine de 60 cm, comme en vrai (ceux du kit sont plus gros). */
const UNIT: Size = [0.6, 0.62, 0.9];
const FRIDGE: Size = [0.68, 0.64, 1.86];

/** Les éléments bas, de gauche à droite, pour chaque longueur de plan de travail. */
const LINES: Record<number, string[]> = {
  2: ['kitchenSink', 'kitchenStove'],
  3: ['kitchenSink', 'kitchenCabinetDrawer', 'kitchenStove'],
  4: ['kitchenCabinet', 'kitchenSink', 'kitchenCabinetDrawer', 'kitchenStove'],
  5: ['kitchenCabinet', 'kitchenSink', 'kitchenCabinet', 'kitchenStove', 'kitchenCabinetDrawer'],
  6: ['kitchenCabinet', 'kitchenSink', 'kitchenCabinet', 'kitchenCabinetDrawer', 'kitchenStove', 'kitchenCabinet'],
};

/** Un élément bas, et ce qui va au-dessus. */
function unit(m: string, x: number, y: number, rot: number, above: string | null): Part[] {
  const out: Part[] = [{ m, x, y, rot, size: m === 'kitchenSink' ? [UNIT[0], UNIT[1], 0.98] : UNIT }];
  if (!above) return out;
  // Le fond du meuble haut touche le mur : il est moins profond que le bas.
  const d = 0.36, back = UNIT[1] / 2 - d / 2;
  const a = (rot * Math.PI) / 180;
  const p = { x: x + Math.sin(a) * back, y: y - Math.cos(a) * back };
  out.push(above === 'hoodModern'
    ? { m: above, ...p, rot, size: [0.6, 0.4, 0.75], up: 1.5, extra: true }
    : { m: above, ...p, rot, size: [0.6, d, 0.72], up: 1.45, extra: true });
  return out;
}
const aboveOf = (m: string) => (m === 'kitchenStove' ? 'hoodModern' : m === 'kitchenSink' ? null : 'kitchenCabinetUpper');

/** Une cuisine en ligne : le frigo au bout, l'évier, la cuisson. */
function kitchenLine(n: number, rank: number): Group {
  const line = LINES[n], w = FRIDGE[0] + n * UNIT[0];
  const parts: Part[] = [{ m: 'kitchenFridge', x: -w / 2 + FRIDGE[0] / 2, y: FRIDGE[1] / 2, size: FRIDGE }];
  line.forEach((m, i) => parts.push(...unit(m, -w / 2 + FRIDGE[0] + (i + 0.5) * UNIT[0], UNIT[1] / 2, 0, aboveOf(m))));
  const cabinet = line.indexOf('kitchenCabinet');
  if (cabinet >= 0) parts.push({ m: 'kitchenCoffeeMachine', x: -w / 2 + FRIDGE[0] + (cabinet + 0.5) * UNIT[0], y: 0.3, up: UNIT[2], extra: true });
  return { parts, clear: [{ x: 0, y: UNIT[1] + 0.45, w, d: 0.9 }], x0: -w / 2, x1: w / 2, rank };
}

/** Une cuisine en angle : le plan de travail tourne le long du second mur. */
function kitchenCorner(a: number, b: number, rank: number): Group {
  const first = a >= 4 ? ['kitchenCabinet', 'kitchenCabinet', 'kitchenSink', 'kitchenCabinetDrawer'] : ['kitchenCabinet', 'kitchenCabinet', 'kitchenSink'];
  const second = b >= 3 ? ['kitchenCabinetDrawer', 'kitchenStove', 'kitchenCabinet'] : ['kitchenCabinetDrawer', 'kitchenStove'];
  const parts: Part[] = [];
  first.forEach((m, i) => parts.push(...unit(m, (i + 0.5) * UNIT[0], UNIT[1] / 2, 0, aboveOf(m))));
  second.forEach((m, j) => parts.push(...unit(m, UNIT[1] / 2, UNIT[1] + (j + 0.5) * UNIT[0], -90, aboveOf(m))));
  // Le frigo ferme la ligne du premier mur.
  const w = first.length * UNIT[0];
  parts.push({ m: 'kitchenFridge', x: w + FRIDGE[0] / 2, y: FRIDGE[1] / 2, size: FRIDGE });
  parts.push({ m: 'kitchenCoffeeMachine', x: 0.32, y: 0.32, rot: -45, up: UNIT[2], extra: true });
  const deep = UNIT[1] + second.length * UNIT[0];
  return {
    parts, x0: 0, x1: w + FRIDGE[0], rank, corner: true,
    clear: [{ x: UNIT[1] + (w + FRIDGE[0] - UNIT[1]) / 2, y: UNIT[1] + 0.42, w: w + FRIDGE[0] - UNIT[1], d: 0.84 }, { x: UNIT[1] + 0.42, y: (UNIT[1] + deep) / 2, w: 0.84, d: deep - UNIT[1] }],
  };
}

/** Une baignoire, le long côté contre le mur. */
function bathtub(rank: number): Group {
  const b = dims('q_Bathroom_Bathtub');
  return {
    parts: [{ m: 'q_Bathroom_Bathtub', x: 0, y: b.w / 2, rot: 90 }],
    clear: [{ x: 0, y: b.w + 0.28, w: b.d * 0.7, d: 0.55 }], x0: -b.d / 2, x1: b.d / 2, rank, corner: true,
  };
}

function shower(rank: number): Group {
  const s = dims('q_Bathroom_Shower1');
  return { ...row(['q_Bathroom_Shower1'], rank, 0.5), corner: true, x0: -s.w / 2, x1: s.w / 2 };
}

/** Un lavabo sous son miroir. */
function basin(model: string, rank: number): Group {
  const s = dims(model);
  const mirror = model === 'bathroomSinkSquare' ? 'bathroomMirror' : 'q_Bathroom_Mirror1';
  return row([model], rank, 0.55, [{ m: mirror, x: 0, y: dims(mirror).d / 2, up: Math.max(1.2, s.h + 0.02), extra: true }]);
}

function toilet(model: string, rank: number): Group {
  const s = dims(model);
  return {
    parts: [{ m: model, x: 0, y: s.d / 2 }],
    clear: [{ x: 0, y: s.d + 0.25, w: s.w, d: 0.5 }], x0: -s.w / 2 - 0.08, x1: s.w / 2 + 0.08, rank,
  };
}

// ── Ce qu'il faut dans chaque pièce ────────────────────────────────────────

/** Un emplacement envisagé pour un groupe. */
interface Spot { g: Group; f: Frame; run: number; s: number; cost: number; version: number }

interface Step {
  kind: Kind;
  /** Importance : ce qu'on perd à s'en passer. */
  weight: number;
  /** Du plus beau au plus petit ; `depth` : la place devant le mur. */
  make: ((depth: number) => Group | null)[];
  /** Au milieu de la pièce plutôt que contre un mur. */
  free?: boolean;
  cost?: (s: Spot, space: Space) => number;
  /** Combien d'exemplaires (deux étagères au garage). */
  times?: number;
  /** Plusieurs exemplaires s'éloignent les uns des autres. */
  apart?: boolean;
}

/** La largeur du groupe tombe-t-elle devant une fenêtre ou près d'une porte ? */
const behind = (s: Spot, space: Space, kind: 'window' | 'door') => space.runs[s.run]?.holes.some((h) =>
  (kind === 'window' ? h.kind === 'window' || h.kind === 'slider' : h.kind === 'door' || h.kind === 'passage')
  && h.to > s.s - s.g.x1 - 0.05 && h.from < s.s - s.g.x0 + 0.05) ?? false;

/** 0 au milieu du mur, 1 à un bout. */
const offCenter = (s: Spot, space: Space) => {
  const [a, b] = space.usable(s.run), half = (s.g.x1 - s.g.x0) / 2, room = (b - a) / 2 - half;
  return room < 0.05 ? 0 : Math.min(1, Math.abs(s.s - (a + b) / 2) / room);
};
const nearestWay = (p: Pt, space: Space) => Math.min(9, ...space.ways.map((w) => dist(w.p, p)));

/** Une chambre d'enfant, d'après son nom ou sa taille. */
const isChild = (name: string, area: number, largest: boolean) =>
  /enfant|child|kid|bebe|baby|nursery|kinder|fils|fille|ado|teen/.test(normalizeName(name)) || (!largest && area < 12);

interface Context {
  type: RoomType | undefined;
  name: string;
  area: number;
  /** Les pièces qui existent ailleurs dans la maison. */
  house: Set<RoomType>;
  /** La plus grande chambre. */
  largest: boolean;
  /** Ce qu'on a vu sur la photo, en mots simples. */
  hints: string;
}

function lounging(ctx: Context): Step {
  const corner = /angle|corner|sectional|en l\b|ecksofa/.test(ctx.hints);
  const sets: [string, string | null][] = corner
    ? [['q_Couch_L', null], ['q_Couch_Medium1', null], ['loungeSofa', null]]
    : ctx.area > 26 ? [['q_Couch_Medium1', 'q_Couch_Small1'], ['q_Couch_Large2', null], ['q_Couch_Medium2', null], ['loungeSofa', null]]
      : [['q_Couch_Medium1', null], ['q_Couch_Medium2', null], ['loungeSofa', null]];
  return {
    kind: 'sofa', weight: 12,
    make: sets.flatMap(([sofa, chair], i) => [
      (d: number) => lounge(sofa, chair, d, i * 0.5),
      // Le même, sans s'adosser au mur d'en face.
      ...(ctx.area > 24 ? [(d: number) => (d > 4.9 ? lounge(sofa, chair, 20, i * 0.5 + 0.1) : null), (d: number) => (d > 4.5 ? lounge(sofa, null, 20, i * 0.5 + 0.4, 2.1) : null)] : []),
    ]),
    cost: (s, space) => {
      const sofa = s.g.parts[2], back = at(s.f, 0, sofa.y);
      let c = offCenter(s, space) * 0.7 + (behind(s, space, 'door') ? 0.5 : 0);
      // Les fenêtres dans le dos du canapé se reflètent dans la télé.
      if (space.windows.some((w) => dot(w.n, s.f.n) < -0.7)) c += 0.3;
      // On évite de s'asseoir en plein passage.
      c += Math.max(0, 1.1 - nearestWay(back, space)) * 0.8;
      // Une pièce plus longue que large : on regarde dans le sens de la largeur, et l'autre bout reste libre.
      const kitchen = space.toward('kitchen', 'dining');
      if (kitchen && ctx.area > 22) c += Math.max(0, 4 - dist(kitchen, back)) * 0.25;
      return c;
    },
  };
}

const eating = (ctx: Context, weight: number, sizes: (2 | 4 | 6)[]): Step => ({
  kind: 'dining', weight, free: true,
  make: sizes.flatMap((n) => (n === 6 ? [() => dining('q_Table_RoundLarge', 6, 0)] : n === 4
    ? [() => dining('table', 4, 0.3), () => dining('q_Table_RoundSmall', 4, 0.4), () => dining('table', 4, 1, 0.12)]
    : [() => dining('q_Table_RoundSmall', 2, 0.9), () => dining('q_Table_RoundSmall', 2, 1.4, 0.1)])),
  cost: (s, space) => {
    const kitchen = ctx.type === 'kitchen' ? null : space.toward('kitchen');
    return (kitchen ? Math.max(0, dist(kitchen, s.f.o) - 1.6) * 0.45 : dist(space.center, s.f.o) * (ctx.type === 'dining' ? 1 : 0.3));
  },
});

const cooking = (ctx: Context, most = 6): Step => ({
  kind: 'kitchen', weight: 14,
  make: [
    ...(ctx.area >= 8.5 ? [() => kitchenCorner(4, 3, 0), () => kitchenCorner(4, 2, 0.2), () => kitchenCorner(3, 2, 0.4)] : []),
    ...[6, 5, 4, 3, 2].filter((n) => n <= most).map((n) => () => kitchenLine(n, 0.5 + (most - n) * 0.35)),
  ],
  cost: (s, space) => {
    let c = 0;
    // L'évier sous la fenêtre.
    const sink = s.g.parts.find((p) => p.m === 'kitchenSink');
    const win = space.windows.filter((w) => w.kind === 'window');
    if (sink && win.length) c += Math.min(1.2, ...win.map((w) => dist(w.p, at(s.f, sink.x, 0)))) * 0.5;
    // Calé dans un angle : une cuisine ne flotte pas au milieu d'un mur.
    const [a, b] = space.usable(s.run);
    c += Math.min(s.s - s.g.x1 - a, b - (s.s - s.g.x0), s.s + s.g.x0 - a, b - (s.s + s.g.x1), 1) * 0.4;
    // Le salon ouvert reste ouvert : pas de frigo à la frontière.
    const living = space.toward('living', 'dining');
    if (living) c += Math.max(0, 1.6 - dist(living, at(s.f, 0, 0.3))) * 0.5;
    return c;
  },
});

const plants = (n: number): Step => ({
  kind: 'plant', weight: 1, times: n, apart: true,
  make: ['pottedPlant', 'q_Houseplant_7', 'q_Houseplant_8'].map((m, i) => () => ({ ...row([m], i * 0.15, 0), corner: true })),
  cost: (s, space) => (space.windows.length ? Math.min(3, ...space.windows.map((w) => dist(w.p, s.f.o))) * 0.12 : 0) + Math.max(0, 1 - nearestWay(s.f.o, space)) * 0.6,
});

/** Le long d'un mur, plutôt au milieu et loin des portes. */
const alongWall = (s: Spot, space: Space) => offCenter(s, space) * 0.4 + (behind(s, space, 'window') ? 0.35 : 0) + Math.max(0, 0.9 - nearestWay(s.f.o, space)) * 0.5;
/** Juste sous une fenêtre, comme un radiateur. */
const underWindow = (s: Spot, space: Space) => Math.min(2 + alongWall(s, space), ...space.windows.filter((w) => w.kind === 'window' && w.sill > 0.7 && Math.abs(dot(sub(w.p, s.f.o), s.f.n)) < 0.4).map((w) => Math.abs(dot(sub(w.p, s.f.o), s.f.u))));
/** En face de là où l'on s'assoit ou se couche : la place d'une télé. */
const facing = (seat: PlanItem | undefined) => {
  if (!seat) return alongWall;
  const a = (seat.rotation * Math.PI) / 180, f = { x: -Math.sin(a), y: Math.cos(a) }, u = { x: Math.cos(a), y: Math.sin(a) };
  return (s: Spot, space: Space) => { const d = sub(s.f.o, seat); return (1 + dot(s.f.n, f)) * 2 + (dot(d, f) < 0 ? 2 : 0) + Math.abs(dot(d, u)) * 0.5 + (behind(s, space, 'window') ? 0.4 : 0); };
};
/** Dans un coin, loin des portes. */
const inCorner = (s: Spot, space: Space) => (1 - offCenter(s, space)) * 0.5 + (behind(s, space, 'window') ? 0.35 : 0) + Math.max(0, 0.9 - nearestWay(s.f.o, space)) * 0.4;

const shelves = (n: number, weight = 2, models = ['q_Bookshelf', 'bookcaseClosedDoors']): Step => ({
  kind: 'shelf', weight, times: n, make: models.map((m, i) => () => row([m], i * 0.3, 0.45)), cost: inCorner,
});

const facingDoor = (s: Spot, space: Space) => space.ways.some((w) => { const d = sub(w.p, s.f.o); return dot(d, s.f.n) > 0.5 && Math.abs(dot(d, s.f.u)) < 0.7; });

function sleeping(ctx: Context): Step[] {
  const single = /simple|single|une place|1 place|einzel/.test(ctx.hints), bunk = /superpos|bunk|etagen/.test(ctx.hints);
  const child = bunk || single || (isChild(ctx.name, ctx.area, ctx.largest) && !/double|king|queen|grand lit|matrimon/.test(ctx.hints));
  const small = [() => bed('q_Bed_Single', 1, 0, 'q_NightStand_1', true), () => bed('q_Bed_Single', 0, 0.5, 'q_NightStand_1', true)];
  const big = [() => bed('q_Bed_King', 2, 0), () => bed('q_Bed_King', 1, 0.7), () => bed('q_Bed_King', 0, 1.2)];
  const make = bunk ? [() => bed('q_Bed_Bunk', 1, 0, 'q_NightStand_1', true), ...small] : child ? small : [...big, ...small.map((g) => () => ({ ...g(), rank: g().rank + 2 }))];
  return [
    {
      kind: 'bed', weight: 14, make,
      cost: (s, space) => (behind(s, space, 'window') ? 0.6 : 0) + (behind(s, space, 'door') ? 0.7 : 0)
        + (s.g.corner ? 0 : offCenter(s, space) * 0.9)
        // On ne dort ni les pieds vers la porte, ni la tête contre elle.
        + (facingDoor(s, space) ? 0.35 : 0) + Math.max(0, 1.2 - nearestWay(at(s.f, 0, 0.5), space)) * 0.6,
    },
    { kind: 'wardrobe', weight: 6, cost: inCorner, make: [
      ...(ctx.area > 13 ? [() => row(['bookcaseClosedDoors', 'bookcaseClosedDoors', 'bookcaseClosedDoors'], 0)] : []),
      () => row(['bookcaseClosedDoors', 'bookcaseClosedDoors'], 0.2), () => row(['bookcaseClosedDoors'], 0.8),
    ] },
    ...(child || (ctx.area > 13 && !ctx.house.has('office') && ctx.largest) ? [{ kind: 'desk' as const, weight: 3, cost: byWindow, make: [() => desk(0)] }] : []),
    ...(!child && ctx.area > 10 ? [{ kind: 'dresser' as const, weight: 3, cost: alongWall, make: [() => row(['q_Drawer_1'], 0, 0.5, [{ m: 'p_mirror', x: 0, y: 0.03, up: 1.15, extra: true }]), () => row(['sideTableDrawers'], 0.4, 0.5)] }] : []),
  ];
}

/** Un bureau : la fenêtre sur le côté ou en face, jamais dans l'écran. */
const byWindow = (s: Spot, space: Space) => (space.windows.length ? Math.min(3, ...space.windows.map((w) => dist(w.p, s.f.o))) * 0.2 : 0)
  + Math.max(0, 0.9 - nearestWay(s.f.o, space)) * 0.5 + (facingDoor(s, space) ? 0.1 : 0);

function program(ctx: Context): Step[] {
  const { type, area, house } = ctx;
  const mat: Step = { kind: 'mat', weight: 1, make: [() => row(['rugDoormat'], 0, 0)] };
  switch (type) {
    case 'living': {
      // Un studio : tout se passe ici. On ne le suppose que devant un logement
      // complet (il a sa salle de bain) : un salon dessiné seul reste un salon.
      const whole = house.has('bathroom');
      const studio = /studio/.test(normalizeName(ctx.name)) || /\b(lit|bed|bett)\b/.test(ctx.hints)
        || (whole && !house.has('bedroom') && !house.has('office') && !house.has('dining'));
      const cook = evokes(ctx.name, 'kitchen') || /studio/.test(normalizeName(ctx.name)) || /cuisine|kitchen|evier|stove|fridge/.test(ctx.hints)
        || (whole && !house.has('kitchen'));
      const eat = !house.has('dining');
      return [
        ...(cook ? [cooking({ ...ctx, area: Math.min(area / 2, 8) }, area < 28 ? 4 : 5)] : []),
        ...(studio ? [{ ...sleeping({ ...ctx, area: 9, largest: true })[0], make: [() => bed('q_Bed_King', 1, 0, 'q_NightStand_1', true), () => bed('q_Bed_King', 2, 0.6), () => bed('q_Bed_Single', 1, 1.5, 'q_NightStand_1', true)] }] : []),
        lounging(studio || cook ? { ...ctx, area: Math.min(area, 20) } : ctx),
        { kind: 'sofa', weight: 7, cost: alongWall, make: [() => nook('q_Couch_Medium2', 0), () => nook('q_Couch_Small1', 0.6), () => nook('loungeChair', 1.2)] },
        ...(eat && area >= (studio ? 16 : 17) ? [eating(ctx, 6, area >= 30 ? [6, 4, 2] : [4, 2]), { kind: 'dining' as const, weight: 4, cost: alongWall, make: [() => snack(0.5)] }] : []),
        ...(area > 18 ? [shelves(1)] : []), plants(area > 25 ? 2 : 1),
      ];
    }
    case 'kitchen': return [
      cooking(ctx), ...(area >= 8 ? [eating(ctx, 5, [4, 2]), { kind: 'dining' as const, weight: 4, cost: alongWall, make: [() => snack(0.5)] }] : []), plants(1),
    ];
    case 'dining': return [eating(ctx, 12, area >= 11 ? [6, 4, 2] : [4, 2]), { kind: 'dresser', weight: 4, cost: alongWall, make: [() => row(['q_Drawer_3'], 0, 0.5), () => row(['q_Drawer_1'], 0.3, 0.5)] }, plants(1)];
    case 'bedroom': return [...sleeping(ctx), plants(area > 11 ? 1 : 0)];
    case 'office': return [
      { kind: 'desk', weight: 12, make: [() => desk(0)], cost: byWindow }, shelves(area > 9 ? 2 : 1, 3), plants(1),
    ];
    case 'bathroom': {
      const tub = /baign|bath ?tub|tub|vasca|badewanne/.test(ctx.hints) || (!/douche|shower|dusche/.test(ctx.hints) && area >= 5);
      return [
        { kind: 'bath', weight: 12, cost: (s, space) => inCorner(s, space) + (behind(s, space, 'window') ? 0.2 : 0), make: [...(tub ? [() => bathtub(0)] : []), () => shower(tub ? 1 : 0), () => squeezed(shower(1)), () => squeezed({ ...shower(1.5), corner: false })] },
        { kind: 'sink', weight: 9, cost: (s, space) => (behind(s, space, 'window') ? 0.5 : 0) + offCenter(s, space) * 0.2, make: [() => basin('bathroomSinkSquare', 0), () => basin('q_Bathroom_Sink', 0.4), () => squeezed(basin('q_Bathroom_Sink', 1))] },
        ...(house.has('toilet') ? [] : [{ kind: 'toilet' as const, weight: 9, cost: alongWall, make: [() => toilet('q_Bathroom_Toilet', 0), () => toilet('q_Bathroom_Toilet2', 0.2), () => squeezed(toilet('q_Bathroom_Toilet2', 0.5))] }]),
        ...(house.has('laundry') || area < 4.5 ? [] : [{ kind: 'washer' as const, weight: 3, cost: inCorner, make: [() => row(['q_Bathroom_WashingMachine'], 0, 0.5)] }]),
        { kind: 'other', weight: 1, make: [() => ({ ...row(['q_Bathroom_Towel'], 0, 0), parts: [{ m: 'q_Bathroom_Towel', x: 0, y: 0.045, up: 0.9 }] })], cost: (s, space) => (behind(s, space, 'window') ? 1 : 0) },
      ];
    }
    case 'toilet': return [
      { kind: 'toilet', weight: 12, make: [() => toilet('q_Bathroom_Toilet', 0), () => toilet('q_Bathroom_Toilet2', 0.2), () => squeezed(toilet('q_Bathroom_Toilet2', 0.5))],
        cost: (s, space) => offCenter(s, space) * 0.4 - Math.min(2, nearestWay(s.f.o, space)) * 0.4 - (facingDoor(s, space) ? 0.3 : 0) },
      ...(area > 1.5 ? [{ kind: 'sink' as const, weight: 3, cost: inCorner, make: [() => basin('q_Bathroom_Sink', 0)] }] : []),
    ];
    case 'entrance': return [
      { kind: 'coat', weight: 6, cost: inCorner, make: [() => row(['coatRackStanding'], 0, 0.3)] },
      ...(area > 5 ? [{ kind: 'dresser' as const, weight: 4, cost: alongWall, make: [() => row(['sideTable'], 0, 0.4, [{ m: 'p_mirror', x: 0, y: 0.03, up: 1.15, extra: true }])] }] : []),
      mat, plants(area > 6 ? 1 : 0),
    ];
    case 'corridor': return [
      ...(area > 6 ? [{ kind: 'dresser' as const, weight: 2, cost: alongWall, make: [() => row(['sideTable'], 0, 0.5)] }] : []),
      { kind: 'frame', weight: 1, apart: true, times: area > 5 ? 2 : 1, cost: (s, space) => offCenter(s, space) * 0.3, make: [() => ({ ...row(['p_frame'], 0, 0), parts: [{ m: 'p_frame', x: 0, y: 0.03, up: 1.3 }] })] },
    ];
    case 'laundry': return [
      { kind: 'washer', weight: 10, cost: inCorner, make: [() => row(['washer', 'dryer'], 0), () => row(['washerDryerStacked'], 0.3), () => row(['washer'], 0.5)] },
      shelves(1, 4, ['q_Shelf_2', 'bookcaseOpen']),
    ];
    case 'garage': return [shelves(2, 5, ['q_Shelf_Large', 'q_Shelf_2']), { kind: 'other', weight: 2, cost: inCorner, make: [() => row(['q_Trashcan_Green'], 0, 0.3)] }];
    case 'storage': return [shelves(area > 4 ? 3 : 2, 6, ['q_Shelf_Large', 'q_Shelf_2', 'bookcaseOpen'])];
    case 'terrace': return [
      eating(ctx, 8, area > 14 ? [4, 2] : [4, 2]),
      { ...plants(3), make: ['pottedPlant', 'q_Houseplant_8', 'q_Houseplant_6'].map((m, i) => () => row([m], i * 0.1, 0)) },
    ];
    default: return area > 7 ? [shelves(1), plants(1)] : [plants(1)];
  }
}

/** Le plafonnier de chaque pièce. */
const CEILING: Partial<Record<RoomType, string>> = {
  living: 'q_Light_Ceiling4', dining: 'q_Light_Ceiling1', kitchen: 'q_Light_Ceiling3', bedroom: 'q_Light_Ceiling3', office: 'q_Light_Ceiling3',
};
const FLUSH = 'q_Light_Ceiling5';
/** Le plafonnier d'une pièce, pour qui n'a pas d'autre idée. */
export const ceilingLamp = (type: RoomType | undefined) => (type && CEILING[type]) ?? FLUSH;

/** À quoi sert un meuble du catalogue. */
export function kindOf(model: string): Kind {
  const c = catalogItem(model);
  if (c?.light) return 'lamp';
  if (/coffee|side|bedside|nightstand|cabinetBed/i.test(model)) return 'other';
  if (/couch|sofa/i.test(model)) return 'sofa';
  if (/_bed_|^bed(double|single|bunk)/i.test(model)) return 'bed';
  if (/^table|_table_/i.test(model)) return 'dining';
  if (/^desk/i.test(model)) return 'desk';
  if (/^kitchen(sink|stove|cabinet|fridge)|q_kitchen/i.test(model)) return 'kitchen';
  if (/bathtub|shower/i.test(model)) return 'bath';
  if (/toilet(?!paper)/i.test(model)) return 'toilet';
  if (/sink/i.test(model)) return 'sink';
  if (/washer|washingmachine/i.test(model)) return 'washer';
  if (/bookcaseClosedDoors/i.test(model)) return 'wardrobe';
  if (/bookcase|bookshelf|shelf_(large|[12])/i.test(model)) return 'shelf';
  if (/drawer/i.test(model)) return 'dresser';
  if (/coatrack/i.test(model)) return 'coat';
  if (/plant/i.test(model)) return 'plant';
  if (/curtain/i.test(model)) return 'curtain';
  if (/doormat/i.test(model)) return 'mat';
  return 'other';
}

// ── La recherche ───────────────────────────────────────────────────────────

/** Un tirage reproductible entre 0 et 1. */
function noise(a: number, b: number, c: number): number {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 7, 668265263) ^ Math.imul(c + 13, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface Placed { step: number; spot: Spot; parts: Part[]; bodies: Block[]; zones: Block[] }

const flat = (p: Part) => sizeOf(p).h < 0.05;

function bodyOf(f: Frame, p: Part): Block {
  const s = sizeOf(p), a = ((f.rot + (p.rot ?? 0)) * Math.PI) / 180;
  const lo = p.up ?? 0;
  return block(rect(at(f, p.x, p.y), { x: Math.cos(a), y: Math.sin(a) }, s.w, s.d), lo, lo + s.h);
}

/** Tous les emplacements d'une étape qui tiennent dans la pièce vide. */
function spotsOf(step: Step, space: Space): Spot[] {
  const out: Spot[] = [];
  const consider = (g: Group | null, f: Frame, run: number, s: number, version: number) => {
    if (!g) return;
    if (g.clear.some((z) => { const b = block(rect(at(f, z.x, z.y), f.u, z.w, z.d)); return space.solid.some((q) => q.lo < 1.9 && collide(b, q, 0.06)); })) return;
    const spot: Spot = { g, f, run, s, cost: 0, version };
    // Les parties facultatives qui ne passent pas s'effacent.
    const parts = g.parts.filter((p) => {
      const b = bodyOf(f, p), c = at(f, p.x, p.y);
      if (flat(p)) return pointInPolygon(c, space.face.poly) && !space.solid.some((q) => q.hi >= 3 && collide(b, q));
      return space.inside(b, c) && (b.lo > 1 || !(g.tight ? space.narrow : space.clear).some((z) => collide(b, z)));
    });
    if (g.parts.some((p) => !p.extra && !flat(p) && !parts.includes(p))) return;
    spot.g = parts.length === g.parts.length ? g : { ...g, parts };
    // Un groupe aminci de ses parties facultatives plaît un peu moins.
    spot.cost = g.rank + (g.parts.length - parts.length) * 0.12 + (step.cost?.(spot, space) ?? 0);
    out.push(spot);
  };
  if (step.free) {
    const b = block(space.face.poly);
    step.make.forEach((make, version) => {
      const g = make(20), step = space.area > 16 ? 0.2 : 0.12;
      for (let y = b.y0 + 0.4; y < b.y1; y += step) for (let x = b.x0 + 0.4; x < b.x1; x += step) {
        if (!pointInPolygon({ x, y }, space.face.poly)) continue;
        for (const r of [0, 90]) consider(g, frame({ x, y }, degrees(space.main + r)), r, 0, version);
      }
    });
    return out;
  }
  space.runs.forEach((r, i) => {
    if (r.open) return;
    const [a, b] = space.usable(i);
    const rot = degrees((Math.atan2(-r.n.x, r.n.y) * 180) / Math.PI);
    step.make.forEach((make, version) => {
      const probe = make(20) ?? make(4);
      if (!probe) return;
      for (const flip of [false, true]) {
        const shape = flip ? mirror(probe) : probe;
        // Un groupe symétrique n'a pas besoin de son reflet.
        if (flip && !probe.corner && probe.parts.every((p) => probe.parts.some((q) => q.m === p.m && Math.abs(q.x + p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6))) continue;
        // Le repère regarde vers la pièce : son axe x remonte le pan de mur à l'envers.
        const dir = Math.cos((rot * Math.PI) / 180) * r.u.x + Math.sin((rot * Math.PI) / 180) * r.u.y > 0 ? 1 : -1;
        const lo = a + (dir > 0 ? -shape.x0 : shape.x1) + 0.004, hi = b - (dir > 0 ? shape.x1 : -shape.x0) - 0.004;
        if (hi < lo - 1e-6) continue;
        const stops = new Set([lo, hi, (lo + hi) / 2]);
        if (!shape.corner) for (let s = lo + 0.12; s < hi; s += 0.12) stops.add(s);
        for (const s of stops) {
          if (shape.corner) {
            // Il lui faut un vrai angle, de son côté fermé (x0, ou x1 dans le miroir).
            const closed = (flip ? -1 : 1) * dir;
            if (s === (lo + hi) / 2 || (closed > 0 ? s !== lo || !r.start : s !== hi || !r.end)) continue;
          }
          const o = add(add(r.o, mul(r.u, s)), mul(r.n, r.inset + 0.006));
          const depth = Math.min(space.depth(o, r.n), space.depth(add(o, mul(r.u, 0.5)), r.n), space.depth(add(o, mul(r.u, -0.5)), r.n));
          const g = make(depth);
          consider(g && flip ? mirror(g) : g, frame(o, rot), i, s, version * 2 + (flip ? 1 : 0));
        }
      }
    });
  });
  return out;
}

export interface FurnishOptions {
  /** Un numéro de disposition : le même redonne la même, le suivant en propose une autre. */
  variant?: number;
  /** Ce qu'on a vu sur la photo de cette pièce (« lit double », « baignoire »). */
  hints?: string[];
  /** Le niveau du dessous : la trémie de son escalier. */
  below?: PlanDoc;
  /** Les sortes de pièces de toute la maison, tous niveaux confondus. */
  house?: Set<RoomType>;
  /** Ajouter un plafonnier s'il n'y en a pas (oui par défaut). */
  lamp?: boolean;
}

const smallest = (doc: PlanDoc, seed: Pt, all: Face[]) => all.filter((f) => pointInPolygon(seed, f.poly)).sort((a, b) => a.area - b.area)[0];

/** Les sortes de pièces d'un ou plusieurs niveaux. */
export function roomTypes(...docs: PlanDoc[]): Set<RoomType> {
  return new Set(docs.flatMap((d) => d.rooms.map((r) => roomTypeOf(r.name))).filter((x): x is RoomType => !!x));
}

/** Les meubles d'un niveau qui sont dans cette pièce. */
export function itemsIn(doc: PlanDoc, room: string): PlanItem[] {
  const r = doc.rooms.find((q) => q.id === room), all = faces(doc);
  const f = r && smallest(doc, r.seed, all);
  return f ? (doc.items ?? []).filter((it) => smallest(doc, it, all) === f) : [];
}

/** La place que prend un meuble posé ; rien pour un tapis. */
function bulk(doc: PlanDoc, it: PlanItem): Block | null {
  const [w, d, h] = it.size ?? SIZES[it.model] ?? [0.6, 0.6, 0.6], c = catalogItem(it.model), k = it.size ? 1 : it.scale ?? 1;
  if (h * k < 0.05) return null;
  const lo = it.elevation ?? (c?.ceiling ? Math.max(0, doc.wallHeight - h * k) : c?.wall ?? 0), a = (it.rotation * Math.PI) / 180;
  return block(rect(it, { x: Math.cos(a), y: Math.sin(a) }, w * k, d * k), lo, lo + h * k);
}

/** Le lit d'une chambre, le canapé d'un salon. */
const seatOf = (items: readonly PlanItem[]) => items.find((it) => /^q_Bed|^bed(Single|Double|Bunk)/.test(it.model)) ?? items.find((it) => /couch|sofa/i.test(it.model));

/** Un objet de plus dans une pièce déjà meublée : contre un mur, sans gêner le passage. */
export function placeOne(doc: PlanDoc, room: string, model: string, below?: PlanDoc): PlanItem | null { return bestSpot(doc, room, model, below)?.item ?? null; }

/** `raise` : accroché au mur à cette hauteur, il ne prend pas de place au sol. */
function bestSpot(doc: PlanDoc, room: string, model: string, below?: PlanDoc, raise?: number): { item: PlanItem; cost: number } | null {
  const all = faces(doc), info = doc.rooms.find((r) => r.id === room), face = info && smallest(doc, info.seed, all);
  if (!face) return null;
  const space = new Space(doc, face, below), up = raise ?? catalogItem(model)?.wall, { w, d } = dims(model);
  // Un radiateur se glisse derrière les rideaux.
  const bodies = itemsIn(doc, room).filter((it) => model !== 'p_radiator' || !/curtains/i.test(it.model)).flatMap((it) => bulk(doc, it) ?? []);
  space.solid.push(...bodies);
  const step: Step = {
    kind: 'other', weight: 1, cost: /^(cabinetT|t)elevision/.test(model) ? facing(seatOf(itemsIn(doc, room))) : model === 'q_Fireplace' ? alongWall : up === undefined ? inCorner : model === 'p_radiator' ? underWindow : alongWall,
    make: [() => ({ parts: [{ m: model, x: 0, y: d / 2, ...(up !== undefined ? { up } : {}) }], clear: [], x0: -w / 2, x1: w / 2, rank: 0 })],
  };
  const low = bodies.filter((b) => b.lo < 1);
  for (const s of spotsOf(step, space).sort((a, b) => a.cost - b.cost).slice(0, 60)) {
    if (up === undefined && !space.walkable([...low, bodyOf(s.f, s.g.parts[0])], [])) continue;
    const c = at(s.f, 0, d / 2);
    return { item: { id: newId('i'), model, x: round3(c.x), y: round3(c.y), rotation: degrees(s.f.rot), ...(raise !== undefined ? { elevation: raise } : {}) }, cost: s.cost };
  }
  return null;
}

/** Une télé dans une pièce qui n'en a pas : sur son meuble, en face du lit ou du canapé, sinon sur une commode, sinon au mur. */
export function placeTv(doc: PlanDoc, room: string): PlanItem[] {
  const on = (it: PlanItem): PlanItem => ({ id: newId('i'), model: 'televisionModern', x: it.x, y: it.y, rotation: it.rotation });
  const stand = bestSpot(doc, room, 'cabinetTelevision');
  if (stand && stand.cost < 1.6) return [stand.item, on(stand.item)];
  const items = itemsIn(doc, room), bare = items.find((it) => /^q_Drawer_|^sideTableDrawers$/.test(it.model) && !items.some((q) => q.id !== it.id && dist(q, it) < 0.35));
  if (bare) return [on(bare)];
  const wall = bestSpot(doc, room, 'televisionModern', undefined, 1.15);
  return wall && wall.cost < 1.6 ? [wall.item] : stand ? [stand.item, on(stand.item)] : wall ? [wall.item] : [];
}

/**
 * De quoi meubler une pièce, en tenant compte de ce qui s'y trouve déjà. Les
 * meubles rendus sont à ajouter au plan.
 */
export function furnishRoom(doc: PlanDoc, room: string, opts: FurnishOptions = {}): PlanItem[] {
  const all = faces(doc), info = doc.rooms.find((r) => r.id === room);
  const face = info && smallest(doc, info.seed, all);
  if (!info || !face) return [];
  const space = new Space(doc, face, opts.below);
  const already = itemsIn(doc, room), have = new Set(already.map((it) => kindOf(it.model)));
  space.solid.push(...already.flatMap((it) => bulk(doc, it) ?? []));
  const type = roomTypeOf(info.name);
  const rooms = doc.rooms.filter((r) => roomTypeOf(r.name) === 'bedroom').map((r) => ({ id: r.id, a: smallest(doc, r.seed, all)?.area ?? 0 })).sort((a, b) => b.a - a.a);
  const ctx: Context = {
    type, name: info.name, area: space.area, house: opts.house ?? roomTypes(doc), largest: rooms[0]?.id === room,
    hints: normalizeName((opts.hints ?? []).join(' ')),
  };
  const steps = program(ctx).flatMap((s) => Array.from({ length: s.times ?? 1 }, () => s)).filter((s) => !have.has(s.kind) || s.kind === 'other');
  const cache = new Map<Step, Spot[]>();
  const spots = steps.map((s) => { let l = cache.get(s); if (!l) { l = spotsOf(s, space); cache.set(s, l); } return l; });

  const attempt = (seed: number): { score: number; placed: Placed[]; key: string } => {
    const placed: Placed[] = [];
    let score = 0;
    steps.forEach((step, k) => {
      // Un premier choix qui a trouvé sa place rend le second inutile.
      if (step.kind !== 'other' && placed.some((p) => steps[p.step].kind === step.kind && steps[p.step] !== step)) return;
      const twins = step.apart ? placed.filter((p) => steps[p.step] === step) : [];
      const jitter = (s: Spot) => (seed ? noise(seed, k, s.run) * 1.1 + noise(seed, k + 50, s.version) * 0.5 : 0)
        + twins.reduce((c, p) => c + Math.max(0, 2.5 - dist(p.spot.f.o, s.f.o)) * 0.7, 0);
      const order = spots[k].map((s) => ({ s, c: s.cost + jitter(s) })).sort((a, b) => a.c - b.c);
      let walks = 0;
      for (const { s } of order) {
        const bodies = s.g.parts.map((p) => bodyOf(s.f, p));
        const low = (b: Block, p: Part) => b.lo < 1 && !flat(p);
        const clash = (b: Block, p: Part) => !flat(p) && placed.some((q) =>
          q.bodies.some((x, i) => !flat(q.parts[i]) && collide(b, x)) || (low(b, p) && q.zones.some((z) => collide(b, z, 0.03))));
        if (s.g.parts.some((p, i) => !p.extra && clash(bodies[i], p))) continue;
        const zones = s.g.clear.map((z) => block(rect(at(s.f, z.x, z.y), s.f.u, z.w, z.d)));
        if (zones.some((z) => placed.some((q) => q.bodies.some((x, i) => low(x, q.parts[i]) && collide(z, x, 0.03))))) continue;
        const keep = s.g.parts.map((p, i) => !p.extra || !clash(bodies[i], p));
        const next: Placed = { step: k, spot: s, parts: s.g.parts.filter((_, i) => keep[i]), bodies: bodies.filter((_, i) => keep[i]), zones };
        const solids = [...placed, next].flatMap((q) => q.bodies.filter((b, i) => low(b, q.parts[i])));
        if (!space.walkable(solids, [...placed, next].map((q) => (q.spot.g.reach ?? q.spot.g.clear).map((z) => at(q.spot.f, z.x, z.y))))) {
          if (++walks > 24) break;
          continue;
        }
        placed.push(next);
        score += step.weight - s.cost;
        return;
      }
    });
    const lead = placed[0]?.spot;
    return { score, placed, key: placed.filter((p) => steps[p.step].weight > 2).map((p) => `${p.step}:${Math.round(p.spot.f.o.x * 2)},${Math.round(p.spot.f.o.y * 2)},${p.spot.f.rot}`).join('|') + (lead ? '' : '-') };
  };

  // Plusieurs essais, chacun avec d'autres préférences ; on garde les
  // dispositions vraiment différentes, de la meilleure à la moins bonne.
  const tries: ReturnType<typeof attempt>[] = [];
  const needed = steps.filter((s) => s.weight >= 6).length;
  for (let i = 0; i < 28; i++) {
    tries.push(attempt(i));
    // La première demande s'arrête dès que tout l'important a trouvé sa place.
    if (!opts.variant && i >= 9 && tries.some((q) => new Set(q.placed.filter((x) => steps[x.step].weight >= 6).map((x) => x.step)).size >= needed)) break;
  }
  tries.sort((a, b) => b.score - a.score);
  const distinct = tries.filter((t, i) => tries.findIndex((q) => q.key === t.key) === i);
  const good = distinct.filter((t) => t.score > distinct[0].score - 6);
  const best = good[(opts.variant ?? 0) % Math.max(1, good.length)];
  if (!best) return [];

  const accent = accentOf(type, rooms.findIndex((r) => r.id === room), opts.variant ?? 0);
  const out: PlanItem[] = best.placed.flatMap((p) => p.parts.map((q): PlanItem => {
    const c = at(p.spot.f, q.x, q.y), wall = catalogItem(q.m)?.wall;
    return {
      id: newId('i'), model: q.m, x: round3(c.x), y: round3(c.y), rotation: degrees(p.spot.f.rot + (q.rot ?? 0)),
      ...(q.size ? { size: q.size } : {}),
      ...(wall !== undefined && q.up !== undefined && Math.abs(wall - q.up) > 0.01 ? { elevation: q.up } : {}),
    };
  }));
  out.push(...curtains(space, best.placed, type, doc.wallHeight));
  const matted = out.find((it) => it.model === 'rugDoormat');
  const door = space.ways.find((w) => w.entry);
  if (matted && door) Object.assign(matted, { x: round3(door.p.x + door.n.x * 0.32), y: round3(door.p.y + door.n.y * 0.32), rotation: degrees((Math.atan2(-door.n.x, door.n.y) * 180) / Math.PI) });
  if (opts.lamp !== false && type !== 'terrace' && !already.some((it) => catalogItem(it.model)?.ceiling)) {
    // Au-dessus de la table s'il y en a une dans une salle à manger, sinon au milieu.
    const table = type === 'dining' && best.placed.find((p) => steps[p.step].kind === 'dining');
    const p = table ? table.spot.f.o : space.center;
    out.push({ id: newId('i'), model: ceilingLamp(type), x: round3(p.x), y: round3(p.y), rotation: 0 });
  }
  return out.map((it) => { const colors = dress(it.model, accent); return colors ? { ...it, colors } : it; });
}

/** Des rideaux aux fenêtres, là où aucun meuble n'est contre. */
function curtains(space: Space, placed: Placed[], type: RoomType | undefined, wallHeight: number): PlanItem[] {
  if (!type || !['living', 'bedroom', 'dining', 'office'].includes(type)) return [];
  return space.windows.flatMap((w): PlanItem[] => {
    if (w.sill > 1.2 || w.w < 0.9) return [];
    const rot = degrees((Math.atan2(-w.n.x, w.n.y) * 180) / Math.PI);
    const h = Math.min(wallHeight - 0.12, w.head + 0.2);
    for (const extra of [0.5, 0.3, 0.1]) {
      const size: Size = [round3(w.w + extra), 0.14, round3(h)];
      const f = frame(add(w.p, mul(w.n, 0.075)), rot), b = bodyOf(f, { m: 'q_Curtains_Double', x: 0, y: 0, size });
      // Les murs et la fenêtre elle-même ne comptent pas : on cherche les meubles.
      if (space.solid.some((s) => s.hi >= 3 && collide(b, s, 0.03)) || placed.some((p) => p.bodies.some((q) => collide(b, q, 0.02)))) continue;
      return [{ id: newId('i'), model: 'q_Curtains_Double', x: round3(f.o.x), y: round3(f.o.y), rotation: rot, size }];
    }
    return [];
  });
}

/** Meuble d'un coup toutes les pièces d'un niveau qui sont encore vides. */
export function furnishFloor(doc: PlanDoc, opts: Omit<FurnishOptions, 'hints'> & { hints?: Map<string, string[]> } = {}): PlanItem[] {
  const out: PlanItem[] = [];
  for (const r of doc.rooms) {
    if (itemsIn(doc, r.id).some((it) => !catalogItem(it.model)?.light)) continue;
    out.push(...furnishRoom(doc, r.id, { ...opts, hints: opts.hints?.get(r.id) }));
  }
  return out;
}

/** Meuble tous les niveaux d'un logement, pièces vides seulement. `hints` : ce qu'on y a vu, par pièce. */
export function furnishHouse(plan: PlanDoc, hints?: Map<string, string[]>): PlanDoc {
  const views = floorViews(plan), house = roomTypes(...views.map((v) => v.doc));
  let out = plan;
  views.forEach((v, k) => {
    const below = views.filter((q) => q.elevation < v.elevation).sort((a, b) => b.elevation - a.elevation)[0]?.doc;
    const added = furnishFloor(v.doc, { below, house, hints });
    if (added.length) out = withFloorDoc(out, k, { ...floorDoc(out, k), items: [...(v.doc.items ?? []), ...added] });
  });
  return out;
}
