/**
 * plan/punch.ts — percer un sol, pour de vrai.
 *
 * La trémie d'un escalier était gommée par des plans de coupe : la carte
 * graphique dessinait la dalle entière puis jetait les points du trou. Il
 * fallait un shader rien que pour ces dalles, elles ne se regroupaient avec
 * rien, le soleil ne passait pas par le trou et un clic y touchait un sol
 * invisible. Ici, on enlève vraiment la matière.
 */

import * as THREE from 'three';
import type { Pt } from './geometry';

/** Un sommet : tous ses attributs bout à bout, la position en premier. */
type Vert = number[];

const EPS = 1e-6;

/** Coupe un polygone par une droite verticale : ce qui est dehors, ce qui est dedans. */
function split(poly: Vert[], side: (v: Vert) => number): { out: Vert[]; rest: Vert[] } {
  const out: Vert[] = [], rest: Vert[] = [];
  const d = poly.map((v) => { const x = side(v); return Math.abs(x) < EPS ? 0 : x; });
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length, a = poly[i], b = poly[j];
    if (d[i] >= 0) out.push(a);
    if (d[i] <= 0) rest.push(a);
    if (d[i] * d[j] < 0) {
      // Toujours calculé dans le même sens : deux triangles voisins trouvent exactement le même point.
      const flip = a[0] > b[0] || (a[0] === b[0] && (a[2] > b[2] || (a[2] === b[2] && a[1] > b[1])));
      const [p, q, dp, dq] = flip ? [b, a, d[j], d[i]] : [a, b, d[i], d[j]];
      const t = dp / (dp - dq), v = p.map((x, k) => x + (q[k] - x) * t);
      out.push(v);
      rest.push(v);
    }
  }
  const flat = (list: Vert[], sign: number) => list.length < 3 || !d.some((x) => x * sign > 0);
  return { out: flat(out, 1) ? [] : out, rest: flat(rest, -1) ? [] : rest };
}

/** Un triangle et le trou sont-ils séparés par un côté du triangle ? */
function apart(tri: Vert[], hole: readonly Pt[]): boolean {
  for (let i = 0; i < 3; i++) {
    const a = tri[i], b = tri[(i + 1) % 3], c = tri[(i + 2) % 3];
    const nx = b[2] - a[2], nz = a[0] - b[0];
    const inner = nx * (c[0] - a[0]) + nz * (c[2] - a[2]);
    if (Math.abs(inner) < EPS) continue;
    if (hole.every((p) => (nx * (p.x - a[0]) + nz * (p.y - a[2])) * Math.sign(inner) <= EPS)) return true;
  }
  return false;
}

/**
 * Retire d'une géométrie tout ce qui tombe dans un quadrilatère convexe, sur
 * toute la hauteur (`x` et `y` du plan : x et z de la scène). Rend la géométrie
 * d'origine si rien n'est touché.
 */
export function punch(geo: THREE.BufferGeometry, hole: readonly Pt[]): THREE.BufferGeometry {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const names = ['position', ...Object.keys(src.attributes).filter((n) => n !== 'position')];
  const attrs = names.map((n) => src.getAttribute(n) as THREE.BufferAttribute);
  const cx = hole.reduce((s, p) => s + p.x, 0) / hole.length, cy = hole.reduce((s, p) => s + p.y, 0) / hole.length;
  const sides = hole.map((p, i) => {
    const q = hole[(i + 1) % hole.length], L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    let nx = (q.y - p.y) / L, ny = -(q.x - p.x) / L;
    if (nx * (cx - p.x) + ny * (cy - p.y) > 0) { nx = -nx; ny = -ny; }
    return (v: Vert) => nx * (v[0] - p.x) + ny * (v[2] - p.y);
  });
  const polys: Vert[][] = [], cuts: Vert[] = [];
  let hit = false;
  for (let i = 0; i + 2 < attrs[0].count; i += 3) {
    const tri = [i, i + 1, i + 2].map((k) => attrs.flatMap((a) => Array.from({ length: a.itemSize }, (_, c) => a.getComponent(k, c))));
    if (sides.some((s) => tri.every((v) => s(v) >= -EPS)) || apart(tri, hole)) { polys.push(tri); continue; }
    let rest = tri;
    for (const s of sides) {
      const r = split(rest, s);
      if (r.out.length) { polys.push(r.out); cuts.push(...r.out.filter((v) => !tri.includes(v))); }
      rest = r.rest;
      if (!rest.length) break;
    }
    hit = true;
  }
  if (!hit) return geo;

  // Un sommet posé au milieu du bord d'un voisin laisserait passer un point de
  // lumière : le voisin le reprend à son compte.
  const values: number[][] = attrs.map(() => []);
  const emit = (v: Vert) => { let at = 0; attrs.forEach((a, k) => { for (let c = 0; c < a.itemSize; c++) values[k].push(v[at++]); }); };
  for (const poly of polys) {
    const full: Vert[] = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      full.push(a);
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L2 = dx * dx + dy * dy + dz * dz;
      if (L2 < EPS * EPS) return;
      const on: number[] = [];
      for (const v of cuts) {
        const t = ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy + (v[2] - a[2]) * dz) / L2;
        if (t < 1e-5 || t > 1 - 1e-5 || on.some((u) => Math.abs(u - t) < 1e-5)) continue;
        if (Math.hypot(v[0] - a[0] - dx * t, v[1] - a[1] - dy * t, v[2] - a[2] - dz * t) < 1e-5) on.push(t);
      }
      for (const t of on.sort((p, q) => p - q)) full.push(a.map((x, k) => x + (b[k] - x) * t));
    });
    if (full.length === 3) { full.forEach(emit); continue; }
    const mid = full[0].map((_, k) => full.reduce((s, v) => s + v[k], 0) / full.length);
    full.forEach((v, i) => { emit(mid); emit(v); emit(full[(i + 1) % full.length]); });
  }
  const out = new THREE.BufferGeometry();
  names.forEach((n, k) => out.setAttribute(n, new THREE.Float32BufferAttribute(values[k], attrs[k].itemSize)));
  return out;
}
