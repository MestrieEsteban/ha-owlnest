/**
 * season/drifts.ts — la neige posée sur la maison : le haut des murs dehors,
 * les toits plats et leurs murets, les terrasses, les appuis de fenêtre, le
 * toit en pente.
 *
 * Tout tient dans une maille par étage construit, faite une seule fois : la
 * couche monte et fond dans le shader, et suit les murs quand ils s'abaissent.
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { type Pt, add, dot, mul, norm, perp, pointInPolygon, sub } from '../plan/geometry';
import { enclosed, faces, heightOf, isBoundary, openingFits, thicknessOf, wallEnds, wallLength } from '../plan/graph';
import { isBasement, shownFloors } from '../plan/floors';
import { PARAPET, ROOF_EAVE, ROOF_SLOPE, covered, footprintOf, indoorSides, openRuns } from '../plan/house';
import { hipRoof, offset, planOutline } from '../plan/roof';
import { NOISE, type OutdoorLook } from './look';

/** Une couche bien installée, en mètres. */
const DEEP = 0.075;
const wave = (x: number, z: number) => 0.5 + 0.25 * Math.sin(x * 2.3 + Math.sin(z * 1.7) * 1.4) + 0.25 * Math.sin(z * 2.9 + Math.sin(x * 1.3) * 1.7);

/** Ce qui s'accumule dans une seule géométrie. */
class Heap {
  private readonly pos: number[] = [];
  private readonly base: number[] = [];
  private readonly code: number[] = [];
  private readonly index: number[] = [];
  get empty() { return !this.index.length; }

  /** `base` : la hauteur de ce qui porte la neige ; `code` : son mur (+), l'appui d'un mur (−), ou rien (0). */
  private vertex(p: Pt, y: number, base: number, code: number): number {
    this.pos.push(p.x, y, p.y);
    this.base.push(base);
    this.code.push(code);
    return this.base.length - 1;
  }
  private quad(a: number, b: number, c: number, d: number) { this.index.push(a, b, c, a, c, d); }

  /** Un bourrelet le long d'un mur, arrondi sur les bords. */
  ridge(a: Pt, dir: Pt, from: number, to: number, half: number, y: number, code: number, deep = DEEP) {
    const n = perp(dir), long = to - from;
    if (long < 0.05) return;
    const steps = Math.max(2, Math.ceil(long / 0.3)), rows: number[][] = [];
    for (let i = 0; i <= steps; i++) {
      const u = from + (long * i) / steps, o = add(a, mul(dir, u)), k = wave(o.x * 1.1, o.y * 1.1), end = i === 0 || i === steps ? 0.72 : 1;
      const h = deep * (0.72 + 0.62 * k) * end, w = (half + 0.014 + 0.012 * k) * (end < 1 ? 0.97 : 1);
      rows.push(([[-1, -0.012], [-1.02, h * 0.5], [-0.66, h * 0.93], [0, h], [0.66, h * 0.93], [1.02, h * 0.5], [1, -0.012]] as const).map(([d, up]) => this.vertex(add(o, mul(n, d * w)), y + up, y, code)));
    }
    for (let i = 0; i < steps; i++) for (let j = 0; j < 6; j++) this.quad(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]);
    for (const [r, flip] of [[rows[0], true], [rows[steps], false]] as const) for (let j = 1; j < 6; j++) this.index.push(r[0], flip ? r[j + 1] : r[j], flip ? r[j] : r[j + 1]);
  }

  /** Une couche plate sur un contour. */
  sheet(poly: Pt[], y: number, deep = DEEP * 0.6) {
    const flat = poly.map((p) => new THREE.Vector2(p.x, p.y));
    const ids = poly.map((p) => this.vertex(p, y + deep, y, 0));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) this.up(ids[a], ids[b], ids[c]);
  }

  /** Une couche plate là où `open` dit oui : par bandes, d'une rangée à l'autre. */
  patchwork(polys: Pt[][], open: (p: Pt) => boolean, y: number, cell = 0.12) {
    const xs = polys.flat().map((p) => p.x), zs = polys.flat().map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    if (!Number.isFinite(x0) || (x1 - x0) * (z1 - z0) / (cell * cell) > 200000) return;
    for (let z = z0; z < z1; z += cell) {
      let start: number | null = null;
      for (let x = x0; ; x += cell) {
        const p = { x: x + cell / 2, y: z + cell / 2 }, on = x < x1 && polys.some((q) => pointInPolygon(p, q)) && open(p);
        if (on && start === null) start = x;
        if (!on && start !== null) {
          const [a, b, c, d] = [{ x: start, y: z }, { x, y: z }, { x, y: z + cell }, { x: start, y: z + cell }].map((q) => this.vertex(q, y + DEEP * 0.6, y, 0));
          this.up(a, b, c);
          this.up(a, c, d);
          start = null;
        }
        if (x >= x1) break;
      }
    }
  }

  /** Un pan de toit, et son épaisseur au bord de la gouttière. */
  pan(pts: Pt[], heights: number[], eave: boolean) {
    const low = pts.map((p, i) => this.vertex(p, heights[i] + DEEP * 1.25, heights[i], 0));
    this.up(low[0], low[1], low[2]);
    this.up(low[0], low[2], low[3]);
    if (!eave) return;
    const [a, b] = pts, h = heights[0], foot = [a, b].map((p) => this.vertex(p, h - 0.01, h, 0)), top = [a, b].map((p) => this.vertex(p, h + DEEP * 1.25, h, 0));
    this.index.push(foot[0], top[1], foot[1], foot[0], top[0], top[1]);
  }

  /** Un triangle qui regarde le ciel. */
  private up(a: number, b: number, c: number) {
    const x = (i: number) => this.pos[i * 3], z = (i: number) => this.pos[i * 3 + 2];
    const s = (x(b) - x(a)) * (z(c) - z(a)) - (x(c) - x(a)) * (z(b) - z(a));
    if (Math.abs(s) < 1e-9) return;
    if (s > 0) this.index.push(a, c, b); else this.index.push(a, b, c);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('owlBase', new THREE.Float32BufferAttribute(this.base, 1));
    g.setAttribute('owlWall', new THREE.Float32BufferAttribute(this.code, 1));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

/** Le haut des murs dehors et les appuis de fenêtre d'un niveau, dans son repère. */
function wallTops(doc: PlanDoc, heap: Heap, caps: boolean) {
  const rooms = covered(doc);
  const out = doc.walls.map((w, i) => ({ w, i, sides: isBoundary(doc, w) ? 2 : indoorSides(doc, rooms, w) })).filter((x) => x.sides < 2 && wallLength(doc, x.w) > 0.05);
  for (const { w, i } of out) {
    const [a, b] = wallEnds(doc, w), dir = norm(sub(b, a)), L = wallLength(doc, w), half = thicknessOf(doc, w) / 2, H = heightOf(doc, w);
    // Dans un angle, le bourrelet va jusqu'au nu de l'autre façade.
    const reach = (node: string) => Math.max(0, ...out.filter((o) => o.i !== i && (o.w.a === node || o.w.b === node)).map((o) => {
      const [p, q] = wallEnds(doc, o.w);
      return Math.abs(dot(norm(sub(q, p)), dir)) > 0.9 ? 0 : thicknessOf(doc, o.w) / 2 + 0.01;
    }));
    if (caps) heap.ridge(a, dir, -reach(w.a), L + reach(w.b), half, H, i + 1);
    for (const o of doc.openings) {
      if (o.wall !== w.id || o.sill < 0.2 || !openingFits(doc, o)) continue;
      const n = perp(dir), mid = add(a, mul(dir, o.offset)), indoor = (s: number) => rooms.some((r) => pointInPolygon(add(mid, mul(n, s * (half + 0.1))), r));
      const s = indoor(1) ? -1 : 1;
      heap.ridge(add(a, mul(n, s * (half + 0.045))), dir, o.offset - o.width / 2 + 0.03, o.offset + o.width / 2 - 0.03, 0.05, o.sill + 0.012, -(i + 1), DEEP * 0.62);
    }
  }
}

export interface Drifts { /** Dans le repère du niveau montré : suit ses murs. */ walls: THREE.BufferGeometry | null; /** Dans le repère de la maison. */ rest: THREE.BufferGeometry | null; /** Sur le toit en pente du niveau montré, dans son repère. */ roof: THREE.BufferGeometry | null }

/** La neige sur la maison telle qu'elle est construite, vue au niveau `active`. */
export function driftsOf(plan: PlanDoc, active: number, sloped: boolean): Drifts {
  const shown = shownFloors(plan, active), last = shown[shown.length - 1];
  if (!last || isBasement(last)) return { walls: null, rest: null, roof: null };
  const walls = new Heap(), rest = new Heap(), roof = new Heap();
  wallTops(last.doc, walls, true);
  shown.forEach((v, k) => {
    const up = shown[k + 1], over = up ? footprintOf(up.doc) : [], under = (p: Pt) => over.some((r) => pointInPolygon(p, r));
    // Terrasses et balcons : à ciel ouvert, sauf sous l'étage.
    for (const f of faces(v.doc)) if (!enclosed(v.doc, f.nodes)) { if (up) rest.patchwork([f.poly], (p) => !under(p), v.elevation + 0.012); else rest.sheet(f.poly, v.elevation + 0.012); }
    if (!up) return;
    const top = v.elevation + Math.max(up.elevation - v.elevation - 0.025, (v.doc.wallHeight ?? 2.5) + 0.05);
    rest.patchwork(covered(v.doc), (p) => !under(p), top);
    for (const r of openRuns(v.doc, over)) {
      const [a, b] = wallEnds(v.doc, r.wall), half = thicknessOf(v.doc, r.wall) / 2;
      rest.ridge(a, norm(sub(b, a)), r.from <= 0 ? -half : r.from, r.to >= r.length ? r.length + half : r.to, half, top + PARAPET, 0);
    }
  });
  if (sloped) {
    const doc = last.doc, outline = planOutline(doc), base = (doc.wallHeight ?? 2.5) - ROOF_EAVE * ROOF_SLOPE;
    if (outline.length >= 3) for (const s of hipRoof(offset(outline, ROOF_EAVE + 0.02), ROOF_SLOPE)) roof.pan(s.pts, [s.h0, s.h0, s.h1, s.h1].map((h) => base + h), s.h0 < 1e-4);
  }
  return { walls: walls.empty ? null : walls.geometry(), rest: rest.empty ? null : rest.geometry(), roof: roof.empty ? null : roof.geometry() };
}

/** La matière de cette neige : elle monte avec la couche, par plaques, et suit les murs qu'on abaisse. */
export function driftMaterial(look: OutdoorLook, walls: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, side: THREE.DoubleSide });
  m.color.setRGB(1.06, 1.1, 1.16);
  m.customProgramCacheKey = () => 'owlnest-drift';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, walls, { owlSnow: look.snow, owlUnit: look.unit, owlShine: look.shine });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
attribute float owlBase;
attribute float owlWall;
uniform float owlSnow;
uniform float owlUnit;
uniform sampler2D owlnestLowTex;
uniform float owlnestCut;
uniform float owlnestGhost;
uniform float owlRoofed;
varying vec3 vOwlPlace;
varying float vOwlGone;`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
transformed.y = owlBase + (transformed.y - owlBase) * clamp(owlSnow * 1.2, 0.0, 1.0);
vOwlGone = 0.0;
if (abs(owlWall) > 0.5) {
  float owlLow = texelFetch(owlnestLowTex, ivec2(int(abs(owlWall) - 0.5), 0), 0).r;
  if (owlWall < 0.0) vOwlGone = owlLow > 0.02 && (owlnestGhost > 0.5 || owlBase > owlnestCut) ? 1.0 : 0.0;
  else if (owlRoofed > 0.5) vOwlGone = 1.0;
  else if (owlnestGhost > 0.5) vOwlGone = owlLow > 0.5 ? 1.0 : 0.0;
  else transformed.y -= owlLow * max(owlBase - owlnestCut, 0.0);
}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvOwlPlace = (modelMatrix * vec4(transformed, 1.0)).xyz / owlUnit;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float owlSnow;\nuniform float owlShine;\nvarying vec3 vOwlPlace;\nvarying float vOwlGone;${NOISE}`)
      .replace('#include <clipping_planes_fragment>', /* glsl */ `#include <clipping_planes_fragment>
if (vOwlGone > 0.5) discard;
float owlPatch = owlField(vOwlPlace.xz * 1.6);
if (owlPatch > owlSnow * 1.5) discard;`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= (0.9 + 0.12 * owlPatch) * owlShine;');
  };
  return m;
}
