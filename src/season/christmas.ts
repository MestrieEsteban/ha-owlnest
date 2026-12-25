/**
 * season/christmas.ts — les décorations de la maison : guirlandes sur les
 * façades, couronne sur la porte, bonhomme de neige, et les lumières des
 * sapins posés parmi les meubles (voir tree.ts).
 *
 * Aucune lampe de plus dans la scène (leur nombre est inscrit dans chaque
 * shader) : les ampoules sont des points lumineux, quelques appels de dessin
 * pour toute la maison.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PlanDoc, PlanItem } from '../plan/types';
import { type Pt, add, dist, mul, norm, perp, pointInPolygon, sub, toSegment } from '../plan/geometry';
import { enclosed, faces, openingFits, openingPoint, thicknessOf, wallEnds, wallLength, heightOf, isBoundary } from '../plan/graph';
import { floorViews, isBasement, shownFloors } from '../plan/floors';
import { PARAPET, ROOF_EAVE, ROOF_SLOPE, covered, footprintOf, indoorSides, openRuns } from '../plan/house';
import { offset, planOutline } from '../plan/roof';
import { FOLLOW, STILL, roomGlow } from '../plan/room-glow';
import { roomTypeOf } from '../plan/rooms';
import { leafName } from '../plan/build';
import { WALL_ATTR } from '../plan/low-walls';
import { ITEM_PREFIX, itemElevation, itemSize } from '../plan/furniture';
import { Bulbs, INKS, TREE_BULBS, TREE_MODEL, put, tinted } from './tree';
import type { OutdoorLook } from './look';

export interface ChristmasLook {
  lights?: boolean; wreath?: boolean; snowman?: boolean;
  /** La neige posée au sol et sur le toit, quel que soit le temps. */
  snow?: boolean;
  /** Ce qui allume les guirlandes dans Home Assistant ; vide : toujours allumées. */
  lights_entity?: string;
}
export type ChristmasPart = 'lights' | 'wreath' | 'snowman';
export const CHRISTMAS_PARTS: ChristmasPart[] = ['lights', 'wreath', 'snowman'];

/** Du 1er décembre au jour des Rois. */
export const inSeason = (d: Date) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
/** Il y a quelque chose à accrocher. */
export const decorated = (c: ChristmasLook | undefined): c is ChristmasLook => !!c && CHRISTMAS_PARTS.some((k) => c[k]);

// ── Où les mettre ───────────────────────────────────────────────────────────

/** La porte d'entrée : son nom, sinon celle de l'entrée, sinon la première qui donne dehors. */
export function frontDoor(doc: PlanDoc): { id: string; wall: number; at: Pt; out: Pt; along: Pt; half: number; side: 1 | -1 } | null {
  const rooms = covered(doc), named = doc.rooms.map((r) => ({ r, poly: faces(doc).find((f) => pointInPolygon(r.seed, f.poly))?.poly }));
  const list = doc.openings.flatMap((o) => {
    const wall = doc.walls.findIndex((w) => w.id === o.wall), w = doc.walls[wall];
    if (o.kind !== 'door' || !w || isBoundary(doc, w) || !openingFits(doc, o) || indoorSides(doc, rooms, w) !== 1) return [];
    const [a, b] = wallEnds(doc, w), along = norm(sub(b, a)), n = perp(along), half = thicknessOf(doc, w) / 2, at = add(a, mul(along, o.offset));
    const inside = (s: number) => add(at, mul(n, s * (half + 0.15))), side = rooms.some((r) => pointInPolygon(inside(1), r)) ? -1 : 1;
    const hall = named.some((x) => x.poly && roomTypeOf(x.r.name) === 'entrance' && pointInPolygon(inside(-side), x.poly));
    return [{ id: o.id, wall, at, out: mul(n, side), along, half, side: side as 1 | -1, rank: (o.style === 'entry' ? 0 : 2) + (hall ? 0 : 1) }];
  });
  return list.sort((a, b) => a.rank - b.rank)[0] ?? null;
}

/** Une place dans le jardin, près de l'entrée. */
export function gardenSpot(plan: PlanDoc): Pt | null {
  const door = frontDoor(plan), houses = floorViews(plan).filter((v) => !isBasement(v)).flatMap((v) => footprintOf(v.doc));
  if (!houses.length) return null;
  const free = (p: Pt) => !houses.some((h) => pointInPolygon(p, h) || h.some((q, i) => toSegment(p, q, h[(i + 1) % h.length]) < 0.75));
  const xs = houses.flat().map((p) => p.x), ys = houses.flat().map((p) => p.y);
  const from = door ?? { at: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.max(...ys) }, out: { x: 0, y: 1 }, along: { x: 1, y: 0 } };
  for (const [d, s] of [[2.1, 1.9], [2.1, -1.9], [2.8, 2.6], [2.8, -2.6], [3.6, 0], [4.5, 3], [4.5, -3]]) {
    const p = add(add(from.at, mul(from.out, d)), mul(from.along, s));
    if (free(p)) return p;
  }
  return null;
}

// ── Les formes ──────────────────────────────────────────────────────────────

export interface Garland { bulbs: THREE.BufferGeometry | null; wire: THREE.BufferGeometry | null }
/** Le long des façades : celles du niveau montré (qui suivent leurs murs), puis celles d'en dessous. */
export function garlandsOf(plan: PlanDoc, active: number, sloped: boolean): { walls: Garland; rest: Garland } {
  const shown = shownFloors(plan, active), last = shown[shown.length - 1];
  const make = () => ({ bulbs: new Bulbs(), wire: [] as number[], base: [] as number[], code: [] as number[] });
  const mine = make(), below = make();
  let k = 0;
  const hang = (to: ReturnType<typeof make>, a: Pt, b: Pt, y: number, base: number, code: number) => {
    const L = dist(a, b);
    if (L < 0.25) return;
    const spans = Math.max(1, Math.round(L / 0.95)), at = (u: number) => { const t = (u * spans) % 1, p = add(a, mul(sub(b, a), u)); return [p.x, y - 0.4 * t * (1 - t) * Math.min(1, L / spans), p.y] as const; };
    const n = Math.max(2, Math.round(L / 0.17)), fine = spans * 6;
    for (let i = 0; i < n; i++) { const [x, h, z] = at((i + 0.5) / n); to.bulbs.add(x, h - 0.02, z, INKS[k++ % INKS.length], 0.16, false, base, code); }
    for (let i = 0; i < fine; i++) { to.wire.push(...at(i / fine), ...at(Math.min((i + 1) / fine, 1 - 1e-6))); to.base.push(base, base); to.code.push(code, code); }
  };
  if (last && !isBasement(last)) {
    const facade = (doc: PlanDoc, w: PlanDoc['walls'][number], from: number, to: number, y: number, into: ReturnType<typeof make>, base: number, code: number) => {
      const [a, b] = wallEnds(doc, w), dir = norm(sub(b, a)), n = perp(dir), half = thicknessOf(doc, w) / 2 + 0.04, mid = add(a, mul(dir, wallLength(doc, w) / 2));
      const s = covered(doc).some((r) => pointInPolygon(add(mid, mul(n, half + 0.1)), r)) ? -1 : 1, at = (u: number) => add(add(a, mul(dir, u)), mul(n, s * half));
      hang(into, at(from), at(to), y, base, code);
    };
    const rooms = covered(last.doc);
    if (!sloped) last.doc.walls.forEach((w, i) => { if (!isBoundary(last.doc, w) && indoorSides(last.doc, rooms, w) === 1) { const H = heightOf(last.doc, w); facade(last.doc, w, 0, wallLength(last.doc, w), H - 0.05, mine, H, i + 1); } });
    else {
      const doc = last.doc, eave = offset(planOutline(doc), ROOF_EAVE + 0.04), y = (doc.wallHeight ?? 2.5) - ROOF_EAVE * ROOF_SLOPE - 0.03;
      eave.forEach((p, i) => hang(mine, p, eave[(i + 1) % eave.length], y, 0, 0));
    }
    shown.slice(0, -1).forEach((v, i) => {
      const up = shown[i + 1], top = v.elevation + Math.max(up.elevation - v.elevation - 0.025, (v.doc.wallHeight ?? 2.5) + 0.05) + PARAPET;
      for (const r of openRuns(v.doc, footprintOf(up.doc))) facade(v.doc, r.wall, r.from, r.to, top - 0.05, below, 0, 0);
    });
  }
  const done = (g: ReturnType<typeof make>): Garland => {
    if (!g.wire.length) return { bulbs: null, wire: null };
    const wire = new THREE.BufferGeometry();
    wire.setAttribute('position', new THREE.Float32BufferAttribute(g.wire, 3));
    wire.setAttribute('owlBase', new THREE.Float32BufferAttribute(g.base, 1));
    wire.setAttribute('owlWall', new THREE.Float32BufferAttribute(g.code, 1));
    return { bulbs: g.bulbs.geometry(), wire };
  };
  return { walls: done(mine), rest: done(below) };
}

/** La couronne et ses petites lumières, à plat dans x et y, tournée vers +z. */
function wreathShape(code: number): { body: THREE.BufferGeometry; bulbs: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [], bulbs = new Bulbs();
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2 + 0.2, r = i % 2 ? 0.165 : 0.225; bulbs.add(Math.cos(a) * r, Math.sin(a) * r, 0.085, INKS[0], 0.085, false, 0, code); }
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2, r = 0.19 + (i % 3 - 1) * 0.035;
    parts.push(tinted(new THREE.ConeGeometry(0.035, 0.13, 4), i % 3 ? '#1f5a35' : '#2f7a48', (m) => { m.makeRotationZ(a + (i % 2 ? 0.5 : -0.5)).setPosition(Math.cos(a) * r, Math.sin(a) * r, 0.03 + (i % 3) * 0.012); }));
    if (i % 5 === 0) parts.push(tinted(new THREE.IcosahedronGeometry(0.02, 1), '#d3182d', put(Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.075)));
  }
  for (const s of [-1, 1]) parts.push(tinted(new THREE.ConeGeometry(0.055, 0.13, 4), '#c8102e', (m) => { m.makeRotationZ(s * Math.PI / 2).setPosition(s * 0.06, -0.19, 0.08); }));
  parts.push(tinted(new THREE.IcosahedronGeometry(0.03, 1), '#a50d24', put(0, -0.19, 0.09)));
  return { body: mergeGeometries(parts)!, bulbs: bulbs.geometry()! };
}

/** La portée de la lueur du sapin, dans sa pièce. */
const GLOW = 2.7;

/** Le bonhomme de neige, tourné vers +z. */
function snowmanShape(): THREE.BufferGeometry {
  const ball = (r: number, y: number, c = '#f4f8ff', x = 0, z = 0, d = 4) => tinted(new THREE.IcosahedronGeometry(r, d), c, put(x, y, z));
  const parts = [ball(0.4, 0.34), ball(0.29, 0.92), ball(0.2, 1.34),
    ball(0.024, 1.4, '#16181c', -0.07, 0.18, 1), ball(0.024, 1.4, '#16181c', 0.07, 0.18, 1), ball(0.026, 1.02, '#16181c', 0, 0.275, 1), ball(0.026, 0.88, '#16181c', 0, 0.285, 1),
    tinted(new THREE.ConeGeometry(0.032, 0.2, 7), '#ff8a2b', (m) => { m.makeRotationX(Math.PI / 2).setPosition(0, 1.34, 0.27); }),
    tinted(new THREE.TorusGeometry(0.19, 0.045, 6, 16), '#c8102e', (m) => { m.makeRotationX(Math.PI / 2).setPosition(0, 1.16, 0); }), tinted(new THREE.BoxGeometry(0.09, 0.3, 0.04), '#c8102e', (m) => { m.makeRotationZ(0.16).setPosition(0.13, 1, 0.24); }),
    tinted(new THREE.CylinderGeometry(0.23, 0.23, 0.025, 16), '#1d2026', put(0, 1.5, 0)), tinted(new THREE.CylinderGeometry(0.14, 0.145, 0.22, 16), '#1d2026', put(0, 1.62, 0)), tinted(new THREE.CylinderGeometry(0.147, 0.147, 0.045, 16), '#c8102e', put(0, 1.54, 0))];
  for (const s of [-1, 1]) parts.push(tinted(new THREE.CylinderGeometry(0.012, 0.018, 0.5, 5), '#5b3b25', (m) => { m.makeRotationZ(-s * 1.05).setPosition(s * 0.46, 1.08, 0); }));
  return mergeGeometries(parts)!;
}

// ── À l'écran ───────────────────────────────────────────────────────────────

export interface ChristmasHost {
  root: THREE.Object3D;
  /** Le groupe du niveau montré, et celui de n'importe quel niveau construit. */
  active: THREE.Object3D;
  level: (k: number) => THREE.Object3D | null;
  plan: PlanDoc;
  index: number;
  sloped: boolean;
}

export class Christmas {
  private readonly all: THREE.Object3D[] = [];
  private readonly time = { value: 0 };
  private readonly size = { value: 800 };
  private readonly power = { value: 1 };
  /** Les guirlandes, puis chaque sapin : sa lumière, et ce qui l'allume. */
  private powers: { value: { value: number }; goal: number; entity?: string }[] = [];
  private readonly used: { dispose(): void }[] = [];
  /** Les ampoules des sapins, et leur matière d'avant. */
  private readonly lent: { points: THREE.Points; was: THREE.Material | THREE.Material[] }[] = [];
  private snowman: THREE.Mesh | null = null;
  private wait = 0;

  constructor(private readonly look: OutdoorLook, private readonly walls: Record<string, THREE.IUniform>) {}

  private keep<T extends { dispose(): void }>(x: T): T { this.used.push(x); return x; }

  private bulbs(on: { value: number }): THREE.ShaderMaterial {
    return this.keep(new THREE.ShaderMaterial({
      uniforms: { ...this.walls, uTime: this.time, uSize: this.size, uOn: on },
      vertexShader: /* glsl */ `
attribute vec3 ink;
attribute vec2 look;
uniform float uTime;
uniform float uSize;
uniform float uOn;
varying vec3 vInk;
varying float vStill;${FOLLOW}
void main() {
  float down = owlDrop();
  vec4 eye = modelViewMatrix * vec4(position - vec3(0.0, down, 0.0), 1.0);
  gl_Position = down > 1e3 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * eye;
  vStill = step(look.y, 0.0);
  float blink = mix(0.62 + 0.38 * sin(uTime * (1.4 + look.y) + look.y * 40.0), 1.0, vStill);
  vInk = ink * blink * uOn;
  gl_PointSize = clamp(look.x * uSize / max(-eye.z, 0.01), 2.0, 512.0);
}`,
      fragmentShader: /* glsl */ `
varying vec3 vInk;
varying float vStill;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0, core = smoothstep(0.34, 0.1, d) * (1.0 - vStill), halo = pow(max(0.0, 1.0 - d), 2.4);
  gl_FragColor = vec4(mix(vInk, vec3(dot(vInk, vec3(0.6))), core * 0.5) * (core * 1.5 + halo * 0.7), 1.0);
}`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
    }));
  }

  private lay(o: THREE.Object3D, on: THREE.Object3D): void {
    o.name = 'owlnest_christmas';
    o.userData.owlnestLive = o.userData.owlnestHelper = true;
    o.raycast = () => {};
    on.add(o);
    o.updateMatrixWorld(true);
    this.all.push(o);
  }

  build(h: ChristmasHost, want: ChristmasLook, ground: number) {
    this.clear();
    this.powers = [{ value: this.power, goal: this.power.value, entity: want.lights_entity }];
    this.garland = !!(want.lights || want.wreath);
    if (want.lights) {
      const g = garlandsOf(h.plan, h.index, h.sloped), points = this.bulbs(this.power);
      const wire = this.keep(new THREE.ShaderMaterial({
        uniforms: { ...this.walls }, vertexShader: `${FOLLOW}\nvoid main() { float down = owlDrop(); gl_Position = down > 1e3 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(position - vec3(0.0, down, 0.0), 1.0); }`,
        fragmentShader: 'void main() { gl_FragColor = vec4(0.03, 0.08, 0.045, 1.0); }',
      }));
      for (const [part, on] of [[g.walls, h.active], [g.rest, h.root]] as const) {
        if (part.wire) this.lay(new THREE.LineSegments(this.keep(part.wire), wire), on);
        if (part.bulbs) { const p = new THREE.Points(this.keep(part.bulbs), points); p.frustumCulled = false; p.renderOrder = 6; this.lay(p, on); }
      }
    }
    for (const v of floorViews(h.plan)) for (const item of v.doc.items ?? []) if (item.model === TREE_MODEL) this.light(h, v.index, v.doc, item);
    const door = want.wreath ? frontDoor(floorViews(h.plan)[0].doc) : null, leaf = door && h.root.getObjectByName(leafName(door.id, 1));
    if (door && leaf) {
      // Accrochée au vantail : elle suit la porte qui s'ouvre, et disparaît avec son mur.
      const s = wreathShape(-(door.wall + 1)), g = this.keep(s.body), n = g.getAttribute('position').count, x = leaf.children.find((c) => c.name.endsWith('_door'))?.position.x ?? 0;
      for (const part of [g, this.keep(s.bulbs)]) { part.rotateY(door.side > 0 ? 0 : Math.PI); part.translate(x, 1.5, door.side * 0.045); }
      g.setAttribute(WALL_ATTR, new THREE.BufferAttribute(new Float32Array(n).fill(-(door.wall + 1)), 1));
      const m = new THREE.Mesh(g, this.keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, emissive: '#16331f', emissiveIntensity: 0.5 })));
      m.castShadow = true;
      this.lay(m, leaf);
      this.wreath = m;
      const lights = new THREE.Points(s.bulbs, this.bulbs(this.power));
      lights.renderOrder = 6;
      this.lay(lights, leaf);
    }
    const spot = want.snowman ? gardenSpot(h.plan) : null;
    if (spot) {
      const m = new THREE.Mesh(this.keep(snowmanShape()), this.keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })));
      const d = frontDoor(h.plan);
      m.position.set(spot.x, ground, spot.y);
      // Il regarde ceux qui arrivent.
      m.rotation.y = d ? Math.atan2(d.out.x, d.out.y) : 0;
      m.castShadow = m.receiveShadow = true;
      this.snowman = m;
      this.lay(m, h.root);
    }
    this.fit();
  }

  /** Allume un sapin : ses ampoules scintillent, et sa lueur se pose dans sa pièce. */
  private light(h: ChristmasHost, k: number, doc: PlanDoc, item: PlanItem) {
    const floor = h.level(k), points = h.root.getObjectByName(ITEM_PREFIX + item.id)?.getObjectByName(TREE_BULBS) as THREE.Points | undefined;
    if (!floor || !points) return;
    const on = { value: 1 };
    this.powers.push({ value: on, goal: 1, entity: item.entity });
    this.lent.push({ points, was: points.material });
    points.material = this.bulbs(on);
    points.renderOrder = 6;
    points.geometry.setDrawRange(0, Infinity);
    const size = itemSize(item), reach = GLOW * Math.min(1.6, size.h / 2.1), lit = roomGlow(doc, { x: item.x, y: item.y }, reach);
    if (!lit) return;
    const g = new THREE.BufferGeometry();
    for (const [name, a, n] of [['position', lit.position, 3], ['owlBase', lit.base, 1], ['owlWall', lit.wall, 1]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    this.lay(new THREE.Mesh(this.keep(g), this.keep(new THREE.ShaderMaterial({
      uniforms: { ...(k === h.index ? this.walls : STILL), uOn: on, uAt: { value: new THREE.Vector3(item.x, itemElevation(doc, item) + size.h * 0.4, item.y) } },
      vertexShader: `varying vec3 vAt; uniform vec3 uAt;${FOLLOW}\nvoid main() { float down = owlDrop(); vec3 p = position - vec3(0.0, down, 0.0); vAt = p - uAt; gl_Position = down > 1e3 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uOn; varying vec3 vAt; void main() { float d = max(0.0, 1.0 - length(vAt) / ${reach.toFixed(2)}); gl_FragColor = vec4(vec3(1.0, 0.6, 0.27) * d * d * 0.6 * uOn, 1.0); }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    }))), floor);
  }

  /** La couronne, à préparer pour les murs qui descendent. */
  wreath: THREE.Mesh | null = null;

  /** Allumés ou éteints, comme dans Home Assistant. Rend `true` si ça change. */
  lit(on: (entity: string) => boolean, now = false): boolean {
    let moved = false;
    for (const p of this.powers) {
      const goal = !p.entity || on(p.entity) ? 1 : 0;
      if (goal !== p.goal) { p.goal = goal; moved = true; }
      if (now) p.value.value = goal;
    }
    return moved;
  }

  private fit() {
    if (this.snowman) (this.snowman.material as THREE.MeshStandardMaterial).color.setScalar(this.look.shine.value * 0.95);
  }

  /**
   * Rend `true` s'il faut redessiner. Les ampoules scintillent doucement, dix
   * fois par seconde : assez pour vivre, trop peu pour chauffer une tablette.
   */
  step(dt: number, camera: THREE.PerspectiveCamera, height: number, still: boolean): boolean {
    this.size.value = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    let moved = false;
    for (const { value: p, goal } of this.powers) {
      const d = goal - p.value;
      if (d) { p.value = Math.abs(d) < dt * 2.5 ? goal : p.value + Math.sign(d) * dt * 2.5; moved = true; }
    }
    this.fit();
    if (moved) return true;
    if (still || !this.busy()) return false;
    this.wait += dt;
    if (this.wait < 0.1) return false;
    this.time.value += this.wait;
    this.wait = 0;
    return true;
  }

  /** Quelque chose scintille. */
  private busy = () => (this.garland && this.power.value > 0) || this.lent.some((_, i) => this.powers[i + 1].value.value > 0);
  private garland = false;

  clear() {
    for (const o of this.all) o.removeFromParent();
    this.all.length = 0;
    this.used.forEach((x) => x.dispose());
    this.used.length = 0;
    this.snowman = this.wreath = null;
    for (const { points, was } of this.lent) {
      points.material = was;
      points.geometry.setDrawRange(0, points.geometry.getAttribute('position').count - 2);
    }
    this.lent.length = 0;
  }
}
