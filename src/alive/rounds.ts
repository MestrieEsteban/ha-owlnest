/**
 * alive/rounds.ts — la tournée d'un robot, aspirateur ou tondeuse.
 *
 * Home Assistant dit qu'il travaille, parfois dans quelle pièce, jamais à quel
 * endroit. La tournée est donc vraisemblable, pas exacte : des allers et
 * retours dans chaque pièce, autour des meubles, puis la pièce suivante par la
 * porte. Une pièce ne se calcule que lorsque le robot y entre : une tablette
 * n'attend jamais la maison entière.
 */
import type { PlanDoc } from '../plan/types';
import { add, dist, mul, norm, perp, pointInPolygon, sub, type Pt } from '../plan/geometry';
import { planRooms, type RoomView } from '../plan/room-views';
import { CELL, Ground } from '../walk/ground';

/** Ce qu'il est : sa place, l'écart entre deux passages, sa vitesse en mètres par seconde. */
export interface Machine { radius: number; lane: number; speed: number }
export const VACUUM: Machine = { radius: 0.18, lane: 0.31, speed: 0.24 };
export const MOWER: Machine = { radius: 0.32, lane: 0.55, speed: 0.4 };

/** Une étape : une pièce, ou le retour à la base. `at` : la distance parcourue à chaque point. */
export interface Leg { pts: Pt[]; at: number[]; length: number }

export function legOf(pts: readonly Pt[]): Leg {
  const out: Pt[] = [], at: number[] = [];
  for (const p of pts) {
    const last = out[out.length - 1], d = last ? dist(last, p) : 0;
    if (last && d < 1e-3) continue;
    out.push(p);
    at.push(last ? at[at.length - 1] + d : 0);
  }
  return { pts: out, at, length: at.length ? at[at.length - 1] : 0 };
}

/** Le point à `s` mètres du départ, et vers où il va. */
export function along(leg: Leg, s: number): { p: Pt; dir: Pt } {
  const { pts, at } = leg, last = pts.length - 1;
  if (last < 1) return { p: pts[0] ?? { x: 0, y: 0 }, dir: { x: 0, y: 1 } };
  let lo = 0, hi = last;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= s) lo = m; else hi = m; }
  const k = Math.min(1, Math.max(0, (s - at[lo]) / (at[hi] - at[lo] || 1)));
  return { p: add(pts[lo], mul(sub(pts[hi], pts[lo]), k)), dir: norm(sub(pts[hi], pts[lo])) };
}

/** Les allers et retours qui couvrent un contour. `free` : le robot tient-il ici ? */
export function lanes(poly: readonly Pt[], width: number, free: (p: Pt) => boolean): [Pt, Pt][] {
  // Dans le sens du plus long mur, comme on passe l'aspirateur.
  let u: Pt = { x: 1, y: 0 }, longest = 0;
  poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], L = dist(p, q); if (L > longest) { longest = L; u = norm(sub(q, p)); } });
  const v = perp(u), us = poly.map((p) => p.x * u.x + p.y * u.y), vs = poly.map((p) => p.x * v.x + p.y * v.y);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), out: [Pt, Pt][] = [];
  const n = Math.max(1, Math.round((v1 - v0) / width)), gap = (v1 - v0) / n;
  for (let k = 0; k < n; k++) {
    const b = v0 + gap * (k + 0.5), at = (a: number): Pt => add(mul(u, a), mul(v, b));
    let from: number | null = null, to = 0;
    const close = () => { if (from !== null && to - from >= CELL) out.push([at(from), at(to)]); from = null; };
    for (let a = u0 + CELL / 2; a < u1; a += CELL) {
      const p = at(a);
      if (pointInPolygon(p, poly) && free(p)) { from ??= a; to = a; } else close();
    }
    close();
  }
  return out;
}

/** Enchaîne les passages : toujours le bout le plus proche, par où l'on peut passer. */
function chain(start: Pt, todo: [Pt, Pt][], link: (a: Pt, b: Pt) => Pt[] | null): Pt[] {
  const out = [start];
  let at = start;
  while (todo.length) {
    let best = 0, turn = false, near = Infinity;
    todo.forEach(([a, b], i) => {
      const da = dist(at, a), db = dist(at, b);
      if (da < near) { near = da; best = i; turn = false; }
      if (db < near) { near = db; best = i; turn = true; }
    });
    const [a, b] = todo.splice(best, 1)[0], from = turn ? b : a, to = turn ? a : b, way = link(at, from);
    // Un recoin qu'on ne peut pas atteindre reste sale, comme en vrai.
    if (!way) continue;
    out.push(...way, from, to);
    at = to;
  }
  return out;
}

interface Stop { id: string; /** Ce qu'on en a calculé. */ leg: Leg | null; /** Longueur supposée, avant calcul. */ guess: number }

export class Tour {
  private readonly ground: Ground;
  private readonly rooms: RoomView[];
  private stops: Stop[] = [];
  /** D'où part la tournée. */
  private from: Pt;
  /** Où il en est : l'étape, et les mètres faits dedans. */
  k = 0;
  s = 0;

  constructor(readonly doc: PlanDoc, readonly machine: Machine, private readonly dock: Pt, private readonly garden = false) {
    this.from = dock;
    this.ground = new Ground(doc, { outside: garden });
    this.rooms = planRooms(doc);
    this.go();
  }

  private readonly free = (p: Pt) => this.ground.clear(p, this.machine.radius) && (!this.garden || !this.rooms.some((r) => pointInPolygon(p, r.poly)));

  /** Le terrain autour de la maison. */
  private lawn(): Pt[] {
    const xs = this.doc.nodes.map((n) => n.x), ys = this.doc.nodes.map((n) => n.y), r = 5;
    const x0 = Math.min(...xs) - r, x1 = Math.max(...xs) + r, y0 = Math.min(...ys) - r, y1 = Math.max(...ys) + r;
    return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  }

  private zone(id: string): readonly Pt[] { return this.garden ? this.lawn() : this.rooms.find((r) => r.id === id)?.poly ?? []; }

  /** Repart pour une tournée, d'ici ou de la base : toute la maison, de proche en proche, ou ces pièces seulement. */
  go(only?: readonly string[], from: Pt = this.dock) {
    this.from = from;
    this.k = 0;
    this.s = 0;
    const area = (id: string) => (this.garden ? 300 : this.rooms.find((r) => r.id === id)?.area ?? 1);
    let ids: string[] = [];
    if (this.garden) ids = ['garden'];
    else {
      const mid = (r: RoomView): Pt => mul(r.poly.reduce(add, { x: 0, y: 0 }), 1 / r.poly.length);
      const left = this.rooms.filter((r) => (only ? only.includes(r.id) : this.ground.joinedNear(this.dock, mid(r))));
      for (let at = this.dock; left.length;) {
        left.sort((a, b) => dist(mid(a), at) - dist(mid(b), at));
        // La pièce de la base d'abord, même si son milieu est loin.
        const home = ids.length ? -1 : left.findIndex((r) => pointInPolygon(this.dock, r.poly));
        const r = left.splice(Math.max(0, home), 1)[0];
        ids.push(r.id);
        at = mid(r);
      }
    }
    this.stops = ids.map((id) => ({ id, leg: null, guess: Math.max(2, (area(id) * 0.75) / this.machine.lane) }));
  }

  /** La pièce où il est. */
  get room(): string | undefined { return this.stops[this.k]?.id; }

  /** Rejoint l'endroit où il serait après ce temps de travail, sans calculer les pièces déjà faites. */
  seek(seconds: number) {
    let left = seconds * this.machine.speed;
    const all = this.stops.reduce((a, s) => a + s.guess, 0);
    if (!all) return;
    left %= all;
    this.k = 0;
    while (this.k < this.stops.length - 1 && left > this.stops[this.k].guess) left -= this.stops[this.k++].guess;
    this.s = Math.min(left, this.leg.length);
  }

  /** L'étape en cours, calculée à l'instant où il y entre. */
  get leg(): Leg {
    const stop = this.stops[this.k];
    if (!stop) return legOf([this.dock]);
    if (!stop.leg) {
      const before = this.stops[this.k - 1]?.leg, todo = lanes(this.zone(stop.id), this.machine.lane, this.free);
      const start = before ? before.pts[before.pts.length - 1] : this.k ? todo[0]?.[0] ?? this.from : this.from;
      stop.leg = legOf(chain(start, todo, (a, b) => this.link(a, b)));
    }
    return stop.leg;
  }

  private link(a: Pt, b: Pt): Pt[] | null {
    const n = Math.ceil(dist(a, b) / CELL);
    for (let i = 1; i < n; i++) if (!this.free(add(a, mul(sub(b, a), i / n)))) return this.ground.path(a, b);
    return [];
  }

  /** Avance de ce temps. Faux quand la tournée est finie : il recommence. */
  step(seconds: number): boolean {
    this.s += seconds * this.machine.speed;
    if (this.s < this.leg.length) return true;
    if (this.k + 1 < this.stops.length) { this.k++; this.s = 0; return true; }
    this.stops.forEach((s) => { s.leg = null; });
    this.k = 0;
    this.s = 0;
    return false;
  }

  here() { return along(this.leg, this.s); }

  /** Le chemin de retour à la base. */
  home(from: Pt): Leg { return legOf([from, ...(this.ground.path(from, this.dock) ?? []), this.dock]); }
}

/** Contre quel mur de sa pièce poser la base : au plus près de sa pastille, sans meuble devant. */
export function dockIn(ground: Ground, poly: readonly Pt[], wish: Pt): { at: Pt; front: Pt } | null {
  let best: { at: Pt; front: Pt } | null = null, near = Infinity;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], L = dist(p, q), dir = norm(sub(q, p));
    for (let s = 0.35; s <= L - 0.35; s += CELL) for (const side of [1, -1]) {
      const n = mul(perp(dir), side), wall = add(p, mul(dir, s));
      // Du mur vers la pièce : le premier endroit où le robot tient.
      for (let d = 0.2; d <= 0.5; d += 0.05) {
        const at = add(wall, mul(n, d));
        if (!pointInPolygon(at, poly) || !ground.clear(at, 0.17)) continue;
        const far = dist(at, wish);
        if (far < near && ground.clear(add(at, mul(n, 0.35)), 0.17)) { near = far; best = { at, front: n }; }
        break;
      }
    }
  });
  return best;
}
