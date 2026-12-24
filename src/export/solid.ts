/**
 * export/solid.ts — des formes plates empilées, fondues en un seul volume fermé.
 *
 * Une imprimante veut une peau étanche : pas de murs qui se croisent, pas de
 * face cachée à l'intérieur, chaque arête partagée par exactement deux faces.
 * On découpe le plan en cases avec toutes les arêtes de toutes les formes, on
 * regarde tranche par tranche quelles cases sont pleines, et on ne garde que
 * la frontière entre le plein et le vide. Fermé par construction : quelle que
 * soit la case jugée pleine, sa frontière n'a jamais de trou.
 */
import * as THREE from 'three';
import { type Pt, area, pointInPolygon } from '../plan/geometry';

/** Une forme plate, épaisse de `z0` à `z1`. */
export interface Slab { poly: readonly Pt[]; z0: number; z1: number }

/** Trois sommets par triangle (x, y du plan, puis la hauteur), et le volume plein. */
export interface Solid { tris: Float64Array; volume: number }

/** Le pas de la grille où tout se pose : un dixième de millimètre dans la vraie maison. */
const GRID = 1e-4;

type Seg = [number, number, number, number];

/** Toutes les arêtes, coupées là où elles se touchent ou se croisent. */
function cutEdges(polys: readonly (readonly Pt[])[]): Map<string, [number, number]> & { xy: number[][] } {
  const snap = (v: number) => Math.round(v / GRID);
  let segs: Seg[] = [];
  const add = (into: Seg[], seen: Set<string>, ax: number, ay: number, bx: number, by: number) => {
    if (ax === bx && ay === by) return;
    const flip = ax > bx || (ax === bx && ay > by), s: Seg = flip ? [bx, by, ax, ay] : [ax, ay, bx, by], k = s.join();
    if (!seen.has(k)) { seen.add(k); into.push(s); }
  };
  let seen = new Set<string>();
  for (const p of polys) p.forEach((a, i) => { const b = p[(i + 1) % p.length]; add(segs, seen, snap(a.x), snap(a.y), snap(b.x), snap(b.y)); });
  // Poser une intersection sur la grille déplace un rien les deux arêtes : on revérifie, jusqu'à ce que plus rien ne bouge.
  for (let pass = 0; pass < 6; pass++) {
    const at: [number, number, number][][] = segs.map(() => []);
    let more = false;
    const on = (i: number, x: number, y: number) => {
      const [ax, ay, bx, by] = segs[i], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = ((x - ax) * dx + (y - ay) * dy) / l2;
      if (t <= 0 || t >= 1 || (x === ax && y === ay) || (x === bx && y === by)) return;
      if (Math.abs((x - ax) * dy - (y - ay) * dx) > 0.75 * Math.sqrt(l2)) return;
      at[i].push([t, x, y]);
      more = true;
    };
    // De gauche à droite : on ne compare que des arêtes qui se recouvrent.
    const order = segs.map((_, i) => i).sort((i, j) => segs[i][0] - segs[j][0]);
    for (let n = 0; n < order.length; n++) {
      const i = order[n], a = segs[i], aLow = Math.min(a[1], a[3]) - 1, aHigh = Math.max(a[1], a[3]) + 1;
      for (let m = n + 1; m < order.length; m++) {
        const j = order[m], b = segs[j];
        if (b[0] > a[2] + 1) break;
        if (Math.min(b[1], b[3]) > aHigh || Math.max(b[1], b[3]) < aLow) continue;
        on(i, b[0], b[1]); on(i, b[2], b[3]); on(j, a[0], a[1]); on(j, a[2], a[3]);
        const dx = a[2] - a[0], dy = a[3] - a[1], ex = b[2] - b[0], ey = b[3] - b[1], den = dx * ey - dy * ex;
        if (!den) continue;
        const t = ((b[0] - a[0]) * ey - (b[1] - a[1]) * ex) / den, u = ((b[0] - a[0]) * dy - (b[1] - a[1]) * dx) / den;
        if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
        const x = Math.round(a[0] + dx * t), y = Math.round(a[1] + dy * t);
        on(i, x, y); on(j, x, y);
      }
    }
    if (!more) break;
    const next: Seg[] = [];
    seen = new Set();
    segs.forEach((s, i) => {
      let x = s[0], y = s[1];
      for (const [, px, py] of at[i].sort((p, q) => p[0] - q[0])) { add(next, seen, x, y, px, py); x = px; y = py; }
      add(next, seen, x, y, s[2], s[3]);
    });
    segs = next;
  }
  const ids = new Map<string, number>(), xy: number[][] = [], id = (x: number, y: number) => {
    const k = `${x},${y}`;
    let i = ids.get(k);
    if (i === undefined) { i = xy.length; ids.set(k, i); xy.push([x, y]); }
    return i;
  };
  return Object.assign(new Map(segs.map((s) => [s.join(), [id(s[0], s[1]), id(s[2], s[3])] as [number, number]])), { xy });
}

interface Cell { loops: number[][]; tris: [number, number, number][]; at: Pt; area: number }

/** Les cases du découpage : chacune son tour, ses trous, et ses triangles. */
function cellsOf(polys: readonly (readonly Pt[])[]): { pts: Pt[]; cells: Cell[] } {
  const edges = cutEdges(polys), pts = edges.xy.map(([x, y]) => ({ x: x * GRID, y: y * GRID }));
  const around: number[][] = pts.map(() => []), group = pts.map((_, i) => i);
  const root = (i: number): number => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
  for (const [a, b] of edges.values()) { around[a].push(b); around[b].push(a); group[root(a)] = root(b); }
  around.forEach((list, i) => list.sort((p, q) => Math.atan2(pts[p].y - pts[i].y, pts[p].x - pts[i].x) - Math.atan2(pts[q].y - pts[i].y, pts[q].x - pts[i].x)));
  const done = new Set<string>(), inner: { loop: number[]; area: number }[] = [], outer: number[][] = [];
  around.forEach((list, start) => list.forEach((first) => {
    if (done.has(`${start}>${first}`)) return;
    const loop: number[] = [];
    // La case à gauche de l'arête : à chaque coin, on tourne au plus serré.
    for (let a = start, b = first; !done.has(`${a}>${b}`);) {
      done.add(`${a}>${b}`);
      loop.push(a);
      const next = around[b], k = next.indexOf(a);
      [a, b] = [b, next[(k - 1 + next.length) % next.length]];
    }
    const s = area(loop.map((i) => pts[i]));
    if (s > 0) inner.push({ loop, area: s }); else outer.push(loop);
  }));
  inner.sort((a, b) => a.area - b.area);
  const cells = inner.map((c) => ({ loops: [c.loop], tris: [] as Cell['tris'], at: pts[c.loop[0]], area: 0 }));
  // Un îlot (un escalier au milieu d'une pièce) est un trou dans la case qui l'entoure.
  for (const loop of outer) {
    const g = root(loop[0]), k = inner.findIndex((c) => root(c.loop[0]) !== g && pointInPolygon(pts[loop[0]], c.loop.map((i) => pts[i])));
    if (k >= 0) cells[k].loops.push(loop);
  }
  for (const c of cells) {
    const [own, ...holes] = c.loops, flat = c.loops.flat(), v = (i: number) => new THREE.Vector2(pts[i].x, pts[i].y);
    let best = -1;
    for (const t of whole(THREE.ShapeUtils.triangulateShape(own.map(v), holes.map((h) => h.map(v))).map((x) => x.map((i) => flat[i])), c.loops, pts)) {
      const [p, q, r] = t.map((i) => pts[i]), s = ((q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y)) / 2;
      if (!s) continue;
      c.tris.push((s > 0 ? t : [t[0], t[2], t[1]]) as [number, number, number]);
      c.area += Math.abs(s);
      if (Math.abs(s) > best) { best = Math.abs(s); c.at = { x: (p.x + q.x + r.x) / 3, y: (p.y + q.y + r.y) / 3 }; }
    }
  }
  return { pts, cells };
}

/**
 * Le découpage en triangles saute parfois un sommet posé au milieu d'un bord
 * droit : la face voisine, elle, l'utilise, et il resterait une fente. On
 * recoupe les triangles à ces sommets.
 */
function whole(tris: number[][], loops: number[][], pts: Pt[]): number[][] {
  const used = new Set(tris.flat()), lost = [...new Set(loops.flat())].filter((i) => !used.has(i));
  for (const i of lost) {
    const p = pts[i];
    for (let k = 0; k < tris.length; k++) {
      const e = [0, 1, 2].find((n) => {
        const a = pts[tris[k][n]], b = pts[tris[k][(n + 1) % 3]], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
        return t > 0 && t < 1 && Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) < 1e-9 * Math.max(1, l2) + GRID * 0.1 * Math.sqrt(l2);
      });
      if (e === undefined) continue;
      const [a, b, c] = [tris[k][e], tris[k][(e + 1) % 3], tris[k][(e + 2) % 3]];
      tris.splice(k, 1, [a, i, c], [i, b, c]);
      k++;
    }
  }
  return tris;
}

/** Fond toutes ces formes en un seul volume ; `cuts` y creuse des trous. */
export function weld(slabs: readonly Slab[], cuts: readonly Slab[] = []): Solid {
  const all = [...slabs, ...cuts].filter((s) => s.poly.length > 2 && s.z1 - s.z0 > GRID);
  if (!slabs.length || !all.length) return { tris: new Float64Array(0), volume: 0 };
  const snap = (v: number) => Math.round(v / GRID) * GRID, { pts, cells } = cellsOf(all.map((s) => s.poly));
  const levels = [...new Set(all.flatMap((s) => [snap(s.z0), snap(s.z1)]))].sort((a, b) => a - b), bands = levels.length - 1;
  const spans = (list: readonly Slab[], at: Pt) => list.filter((s) => s.poly.length > 2 && pointInPolygon(at, s.poly)).map((s) => [snap(s.z0), snap(s.z1)]);
  const full = cells.map((c) => {
    const plus = spans(slabs, c.at), minus = plus.length ? spans(cuts, c.at) : [];
    return Array.from({ length: bands }, (_, k) => { const mid = (levels[k] + levels[k + 1]) / 2, has = (l: number[][]) => l.some(([a, b]) => a < mid && mid < b); return has(plus) && !has(minus); });
  });
  const out: number[] = [], v = (i: number, z: number) => { out.push(pts[i].x, pts[i].y, z); };
  let volume = 0;
  const side = new Map<string, number>();
  cells.forEach((c, n) => {
    for (const loop of c.loops) loop.forEach((a, i) => side.set(`${a}>${loop[(i + 1) % loop.length]}`, n));
    for (let k = 0; k <= bands; k++) {
      const under = k > 0 && full[n][k - 1], over = k < bands && full[n][k], z = levels[k];
      if (over) volume += c.area * (levels[k + 1] - z);
      if (under === over) continue;
      for (const [a, b, d] of c.tris) { v(a, z); if (under) { v(b, z); v(d, z); } else { v(d, z); v(b, z); } }
    }
  });
  // Les parois : entre une case pleine et une case vide, le dehors compris.
  for (const [key, n] of side) {
    const [a, b] = key.split('>').map(Number), other = side.get(`${b}>${a}`);
    for (let k = 0; k < bands; k++) if (full[n][k] && !(other !== undefined && full[other][k])) {
      const z0 = levels[k], z1 = levels[k + 1];
      v(a, z0); v(b, z0); v(b, z1); v(a, z0); v(b, z1); v(a, z1);
    }
  }
  return { tris: Float64Array.from(out), volume };
}

/**
 * Un sommet posé au milieu du bord d'un triangle voisin laisse une fente : le
 * triangle est recoupé à cet endroit. Pour les formes qui ne viennent pas de
 * `weld` (les pans d'un toit).
 */
export function heal(tris: Float64Array, grid = GRID): Float64Array {
  const q = (v: number) => Math.round(v / grid), name = (p: number[]) => p.map(q).join();
  let list: number[][][] = [];
  for (let t = 0; t < tris.length; t += 9) list.push([0, 3, 6].map((k) => [tris[t + k], tris[t + k + 1], tris[t + k + 2]]));
  for (let pass = 0; pass < 8; pass++) {
    const open = new Map<string, [number, number]>();
    list.forEach((t, n) => t.forEach((p, i) => {
      const a = name(p), b = name(t[(i + 1) % 3]);
      if (a !== b && !open.delete(`${b}|${a}`)) open.set(`${a}|${b}`, [n, i]);
    }));
    const ends = [...new Map([...open.values()].flatMap(([n, i]) => [list[n][i], list[n][(i + 1) % 3]]).map((p) => [name(p), p])).values()];
    const split = new Map<number, { i: number; p: number[] }>();
    for (const [n, i] of open.values()) {
      if (split.has(n)) continue;
      const a = list[n][i], b = list[n][(i + 1) % 3], ab = b.map((v, k) => v - a[k]), l2 = ab.reduce((s, v) => s + v * v, 0);
      const p = ends.find((e) => {
        const ap = e.map((v, k) => v - a[k]), t = ap.reduce((s, v, k) => s + v * ab[k], 0) / l2;
        return t > 1e-6 && t < 1 - 1e-6 && name(e) !== name(a) && name(e) !== name(b) && ap.reduce((s, v, k) => s + (v - ab[k] * t) ** 2, 0) < (grid * 3) ** 2;
      });
      if (p) split.set(n, { i, p });
    }
    if (!split.size) break;
    list = list.flatMap((t, n) => { const s = split.get(n); if (!s) return [t]; const a = t[s.i], b = t[(s.i + 1) % 3], c = t[(s.i + 2) % 3]; return [[a, s.p, c], [s.p, b, c]]; });
  }
  return Float64Array.from(list.flat(2));
}

/** Les arêtes sans vis-à-vis : 0 pour une peau étanche. */
export function leaks(tris: ArrayLike<number>, grid = GRID): number {
  const open = new Map<string, number>(), key = (i: number) => `${Math.round(tris[i] / grid)},${Math.round(tris[i + 1] / grid)},${Math.round(tris[i + 2] / grid)}`;
  for (let t = 0; t < tris.length; t += 9) {
    const p = [key(t), key(t + 3), key(t + 6)];
    for (let i = 0; i < 3; i++) {
      const a = p[i], b = p[(i + 1) % 3];
      if (a === b) continue;
      const back = `${b}|${a}`, n = open.get(back);
      if (n) { if (n === 1) open.delete(back); else open.set(back, n - 1); } else open.set(`${a}|${b}`, (open.get(`${a}|${b}`) ?? 0) + 1);
    }
  }
  return [...open.values()].reduce((s, n) => s + n, 0);
}
