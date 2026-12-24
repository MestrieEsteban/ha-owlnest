/**
 * season/christmas.ts — Noël à la maison : les guirlandes sur les façades, le
 * sapin au salon, la couronne sur la porte et, s'il a neigé, le bonhomme.
 *
 * Aucune lampe de plus dans la scène (leur nombre est inscrit dans chaque
 * shader) : les ampoules sont des points lumineux, quelques appels de dessin
 * pour toute la maison. Elles suivent les vraies prises de Home Assistant.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PlanDoc } from '../plan/types';
import { type Pt, add, dist, mul, norm, perp, pointInPolygon, sub } from '../plan/geometry';
import { enclosed, faces, openingFits, openingPoint, thicknessOf, wallEnds, wallLength, heightOf, isBoundary } from '../plan/graph';
import { floorViews, isBasement, shownFloors } from '../plan/floors';
import { PARAPET, ROOF_EAVE, ROOF_SLOPE, covered, footprintOf, indoorSides, openRuns } from '../plan/house';
import { offset, planOutline } from '../plan/roof';
import { insetRoom, wallsAround } from '../plan/inset';
import { isFlat, overItem } from '../plan/furniture';
import { roomTypeOf } from '../plan/rooms';
import { leafName } from '../plan/build';
import { WALL_ATTR } from '../plan/low-walls';
import type { OutdoorLook } from './look';

export interface ChristmasLook {
  lights?: boolean; tree?: boolean; wreath?: boolean; snowman?: boolean;
  /** Le sapin, quand on l'a déplacé : l'étage, et le point du plan. */
  at?: { floor: number; x: number; y: number };
  /** Ce qui les allume dans Home Assistant ; `''` : rien, ils restent allumés. */
  tree_entity?: string;
  lights_entity?: string;
}
export type ChristmasPart = 'lights' | 'tree' | 'wreath' | 'snowman';
export const CHRISTMAS_PARTS: ChristmasPart[] = ['lights', 'tree', 'wreath', 'snowman'];

/** Du 1er décembre au jour des Rois. */
export const inSeason = (d: Date) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
/** Rien de choisi : la maison n'est pas décorée. */
export const decorated = (c: ChristmasLook | undefined): c is ChristmasLook => !!c && CHRISTMAS_PARTS.some((k) => c[k]);

const TREE = /\b(?:sapin|christmas ?tree|xmas ?tree|arbre de noel)\b/, LIGHTS = /\b(?:guirlandes?|fairy lights?|string lights?|illuminations?)\b/;
const XMAS = /\b(?:noel|christmas|xmas)\b/, OUTSIDE = /\b(?:dehors|exterieure?s?|outdoors?|outside|facades?|jardin|garden|terrasse|balcon|gouttieres?|toit|roof)\b/;
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * La prise du sapin et celle des guirlandes. Le nom seul compte : une prise
 * garde son identifiant quand elle change d'usage, et celle du sapin de l'an
 * dernier fait peut-être tourner l'aquarium.
 */
export function christmasPlugs(things: { entity: string; name: string }[]): { tree: string | null; lights: string | null } {
  const can = things.filter((x) => /^(?:switch|light|input_boolean)\./.test(x.entity)).map((x) => ({ id: x.entity, name: plain(x.name === x.entity ? x.entity.split('.')[1] : x.name) }));
  const best = (rank: (name: string) => number) => can.map((x) => ({ id: x.id, r: rank(x.name), n: x.name.length })).filter((x) => x.r).sort((a, b) => a.r - b.r || a.n - b.n)[0]?.id ?? null;
  return {
    tree: best((n) => (TREE.test(n) ? 1 : 0)),
    // Celles de la façade d'abord, puis n'importe quelle guirlande, puis « la déco de Noël ».
    lights: best((n) => (TREE.test(n) || !(LIGHTS.test(n) || XMAS.test(n)) ? 0 : OUTSIDE.test(n) ? 1 : LIGHTS.test(n) ? 2 : 3)),
  };
}

// ── Où les mettre ───────────────────────────────────────────────────────────

const ROOM = 0.52;
/** Un sapin tient ici : dans une pièce, loin des portes, sans traverser un meuble. */
export function treeFits(doc: PlanDoc, p: Pt, room = faces(doc).find((f) => pointInPolygon(p, f.poly))): boolean {
  if (!room || !pointInPolygon(p, insetRoom(doc, room.nodes, room.poly, ROOM * 0.8))) return false;
  if ((doc.items ?? []).some((i) => !isFlat(i) && overItem(i, p, ROOM * 0.75))) return false;
  return !doc.openings.some((o) => { const at = o.kind !== 'window' && openingPoint(doc, o); return at && dist(at, p) < o.width / 2 + ROOM + 0.15; });
}

/** Là où on a touché, ou tout près : on montre un coin, il s'y range. */
export function treeNear(doc: PlanDoc, p: Pt): Pt | null {
  const room = faces(doc).find((f) => pointInPolygon(p, f.poly));
  if (room) for (let r = 0; r < 0.95; r += 0.15) for (let i = 0; i < (r ? 16 : 1); i++) {
    const a = (i / 8) * Math.PI, q = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
    if (treeFits(doc, q, room)) return q;
  }
  return null;
}

/** Un coin libre du salon ; à défaut, de la plus grande pièce. */
export function treeSpot(plan: PlanDoc): { floor: number; x: number; y: number } | null {
  const rank = (name: string) => ({ living: 0, dining: 1, entrance: 2 } as Record<string, number>)[roomTypeOf(name) ?? ''] ?? 3;
  const rooms = floorViews(plan).filter((v) => !isBasement(v)).flatMap((v) => faces(v.doc).filter((f) => enclosed(v.doc, f.nodes)).map((f) => ({ v, f, name: v.doc.rooms.find((r) => pointInPolygon(r.seed, f.poly))?.name ?? '' })))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.v.index - b.v.index || b.f.area - a.f.area);
  for (const { v, f } of rooms) {
    const doc = v.doc, corners = insetRoom(doc, f.nodes, f.poly, ROOM + 0.04), glass = doc.openings.filter((o) => o.kind !== 'door' && o.kind !== 'passage').map((o) => openingPoint(doc, o)).filter((p): p is Pt => !!p);
    // Les coins d'abord, puis le long des murs ; près d'une fenêtre : on le voit de dehors.
    const along = corners.flatMap((p, i) => { const q = corners[(i + 1) % corners.length], n = Math.max(1, Math.round(dist(p, q) / 0.35)); return Array.from({ length: n }, (_, k) => ({ p: add(p, mul(sub(q, p), k / n)), edge: k ? 1 : 0 })); });
    const near = (p: Pt) => Math.min(4, ...glass.map((g) => dist(g, p)));
    const best = along.filter(({ p }) => treeFits(doc, p, f)).sort((a, b) => a.edge * 1.5 + near(a.p) - (b.edge * 1.5 + near(b.p)))[0];
    if (best) return { floor: v.index, x: best.p.x, y: best.p.y };
  }
  return null;
}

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
  const free = (p: Pt) => !houses.some((h) => pointInPolygon(p, h) || h.some((q, i) => near(p, q, h[(i + 1) % h.length]) < 0.75));
  const xs = houses.flat().map((p) => p.x), ys = houses.flat().map((p) => p.y);
  const from = door ?? { at: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.max(...ys) }, out: { x: 0, y: 1 }, along: { x: 1, y: 0 } };
  for (const [d, s] of [[2.1, 1.9], [2.1, -1.9], [2.8, 2.6], [2.8, -2.6], [3.6, 0], [4.5, 3], [4.5, -3]]) {
    const p = add(add(from.at, mul(from.out, d)), mul(from.along, s));
    if (free(p)) return p;
  }
  return null;
}
const near = (p: Pt, a: Pt, b: Pt) => { const v = sub(b, a), t = Math.max(0, Math.min(1, ((p.x - a.x) * v.x + (p.y - a.y) * v.y) / (v.x * v.x + v.y * v.y || 1))); return dist(p, add(a, mul(v, t))); };

// ── Les formes ──────────────────────────────────────────────────────────────

const INKS = ['#ffb347', '#ff2a3a', '#ffb347', '#1fd15a', '#ffb347', '#3f8cff'].map((c) => new THREE.Color(c));

/** Des ampoules : place, couleur, taille, et le mur qu'elles suivent. */
class Bulbs {
  readonly pos: number[] = [];
  private readonly ink: number[] = [];
  private readonly look: number[] = [];
  private readonly base: number[] = [];
  private readonly code: number[] = [];
  /** `still` : une lueur qui ne scintille pas. */
  add(x: number, y: number, z: number, ink: THREE.Color, size: number, still = false, base = 0, code = 0) {
    this.pos.push(x, y, z);
    this.ink.push(ink.r, ink.g, ink.b);
    this.look.push(size, still ? -1 : (this.pos.length * 0.618) % 1);
    this.base.push(base);
    this.code.push(code);
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry(), set = (k: string, a: number[], n: number) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    set('position', this.pos, 3); set('ink', this.ink, 3); set('look', this.look, 2); set('owlBase', this.base, 1); set('owlWall', this.code, 1);
    return g;
  }
}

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

/** Une forme d'une seule couleur, prête à être fondue avec les autres. */
function tinted(geo: THREE.BufferGeometry, color: string, move?: (m: THREE.Matrix4) => void): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (move) { const m = new THREE.Matrix4(); move(m); g.applyMatrix4(m); }
  const c = new THREE.Color(color), n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}
const put = (x: number, y: number, z: number, turn = 0, s = 1) => (m: THREE.Matrix4) => { m.makeRotationY(turn).setPosition(x, y, z).scale(new THREE.Vector3(s, s, s)); };

/** Le sapin, ses boules, son étoile et ses cadeaux, posé à l'origine. */
export function treeShape(h = 1.95): { body: THREE.BufferGeometry; star: THREE.BufferGeometry; bulbs: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [], bulbs = new Bulbs(), balls = ['#c8102e', '#e0b13a', '#c8102e', '#d8dde6'];
  parts.push(tinted(new THREE.CylinderGeometry(0.17, 0.13, 0.2, 12), '#8c2f2b', put(0, 0.1, 0)), tinted(new THREE.CylinderGeometry(0.045, 0.055, 0.3, 7), '#5b3b25', put(0, 0.3, 0)));
  const tiers = 6, low = 0.32, step = (h - low - 0.34) / (tiers - 1);
  const green = [new THREE.Color('#174a2c'), new THREE.Color('#2c7a49')];
  for (let i = 0; i < tiers; i++) {
    const y = low + i * step, r = 0.56 * (1 - i / (tiers + 0.35)), up = 0.46 - i * 0.02, teeth = 18 - i * 2, pos: number[] = [], col: number[] = [];
    const rim = Array.from({ length: teeth }, (_, k) => { const a = (k / teeth) * Math.PI * 2 + i * 0.37, out = k % 2 ? 0.8 : 1; return new THREE.Vector3(Math.cos(a) * r * out, y - (k % 2 ? 0 : 0.055), Math.sin(a) * r * out); });
    rim.forEach((p, k) => {
      const q = rim[(k + 1) % teeth];
      pos.push(0, y + up, 0, q.x, q.y, q.z, p.x, p.y, p.z, 0, y + 0.1, 0, p.x, p.y, p.z, q.x, q.y, q.z);
      for (const [c, f] of [[0, 1], [1, 1], [1, 1], [0, 0.6], [0, 0.6], [0, 0.6]]) col.push(green[c].r * f, green[c].g * f, green[c].b * f);
      if (k % 4 === (i % 2 ? 2 : 0)) parts.push(tinted(new THREE.IcosahedronGeometry(0.036, 1), balls[(k / 2 + i) % balls.length | 0], put(p.x * 0.97, p.y - 0.035, p.z * 0.97)));
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    parts.push(g);
  }
  for (const [x, z, w, tall, color, band, turn] of [[0.42, 0.3, 0.26, 0.2, '#b3202c', '#f1e3b2', 0.3], [0.1, 0.52, 0.2, 0.28, '#24597a', '#e8e8ee', -0.2], [-0.36, 0.42, 0.3, 0.14, '#d9b24c', '#8f1d26', 0.9], [0.5, -0.12, 0.18, 0.16, '#2d6b47', '#f1e3b2', 1.2]] as const) {
    parts.push(tinted(new THREE.BoxGeometry(w, tall, w * 0.8), color, put(x, tall / 2 + 0.004, z, turn)), tinted(new THREE.BoxGeometry(w * 0.16, tall + 0.008, w * 0.8 + 0.008), band, put(x, tall / 2 + 0.004, z, turn)), tinted(new THREE.BoxGeometry(w + 0.008, tall + 0.008, w * 0.13), band, put(x, tall / 2 + 0.004, z, turn)));
  }
  const n = 84, top = low + (tiers - 1) * step + 0.36;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), a = t * Math.PI * 2 * 7, r = 0.55 * (1 - t) ** 0.92 + 0.035;
    bulbs.add(Math.cos(a) * r, low + 0.02 + t * (top - low - 0.06), Math.sin(a) * r, INKS[(i * 5) % INKS.length], 0.12);
  }
  bulbs.add(0, top + 0.1, 0, new THREE.Color('#ffd36b'), 0.5, true);
  bulbs.add(0, 0.95, 0, new THREE.Color('#5a3a16'), 2.6, true);
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.055 : 0.13; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  const flat = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }), cross = flat.clone().rotateY(Math.PI / 2);
  const star = mergeGeometries([flat.translate(0, top + 0.09, -0.015), cross.translate(-0.015, top + 0.09, 0)])!;
  return { body: mergeGeometries(parts)!, star, bulbs: bulbs.geometry()! };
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

/** La lueur du sapin sur le sol et les murs de sa pièce, et nulle part ailleurs. */
function glowShape(doc: PlanDoc, at: Pt): THREE.BufferGeometry | null {
  const room = faces(doc).find((f) => pointInPolygon(at, f.poly));
  if (!room) return null;
  const walls = wallsAround(doc, room.nodes), poly = insetRoom(doc, room.nodes, room.poly, 0.006, walls), pos: number[] = [], base: number[] = [], code: number[] = [];
  const v = (p: Pt, y: number, b = 0, c = 0) => { pos.push(p.x, y, p.y); base.push(b); code.push(c); };
  for (const t of THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p.x, p.y)), [])) t.forEach((i) => v(poly[i], 0.014));
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], w = walls[i];
    if (!w || isBoundary(doc, w) || near(at, p, q) > GLOW) return;
    const H = heightOf(doc, w), c = doc.walls.indexOf(w) + 1;
    v(p, 0.014); v(q, 0.014); v(q, H, H, c); v(p, 0.014); v(q, H, H, c); v(p, H, H, c);
  });
  const g = new THREE.BufferGeometry(), set = (k: string, a: number[], n: number) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  set('position', pos, 3); set('owlBase', base, 1); set('owlWall', code, 1);
  return g;
}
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

const FOLLOW = /* glsl */ `
attribute float owlBase;
attribute float owlWall;
uniform sampler2D owlnestLowTex;
uniform float owlnestCut;
uniform float owlnestGhost;
/** Le mur descend : ce qui y est accroché aussi. */
float owlDrop() {
  if (abs(owlWall) < 0.5) return 0.0;
  float low = texelFetch(owlnestLowTex, ivec2(int(abs(owlWall) - 0.5), 0), 0).r;
  // Un code négatif : sur une porte, qui disparaît avec son mur.
  if (owlWall < 0.0) return low > 0.5 ? 1e4 : 0.0;
  return owlnestGhost > 0.5 ? (low > 0.5 ? 1e4 : 0.0) : low * max(owlBase - owlnestCut, 0.0);
}`;

const STAR = '#ffd36b';
/** Les murs d'un niveau du dessous ne descendent jamais. */
const STILL = { owlnestLowTex: { value: new THREE.DataTexture(new Uint8Array(1024 * 4), 1024, 1) }, owlnestCut: { value: 0 }, owlnestGhost: { value: 0 } };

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
  private readonly power = { lights: { value: 1 }, tree: { value: 1 } };
  private readonly goal = { lights: 1, tree: 1 };
  private readonly used: { dispose(): void }[] = [];
  private treeBody: THREE.Mesh | null = null;
  private star: THREE.MeshBasicMaterial | null = null;
  private snowman: THREE.Mesh | null = null;
  private wait = 0;
  /** Où est le sapin, une fois posé. */
  treeAt: { floor: number; x: number; y: number } | null = null;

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
    if (o !== this.treeBody) o.raycast = () => {};
    on.add(o);
    o.updateMatrixWorld(true);
    this.all.push(o);
  }

  build(h: ChristmasHost, want: ChristmasLook, ground: number) {
    this.clear();
    if (want.lights) {
      const g = garlandsOf(h.plan, h.index, h.sloped), points = this.bulbs(this.power.lights);
      const wire = this.keep(new THREE.ShaderMaterial({
        uniforms: { ...this.walls }, vertexShader: `${FOLLOW}\nvoid main() { float down = owlDrop(); gl_Position = down > 1e3 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(position - vec3(0.0, down, 0.0), 1.0); }`,
        fragmentShader: 'void main() { gl_FragColor = vec4(0.03, 0.08, 0.045, 1.0); }',
      }));
      for (const [part, on] of [[g.walls, h.active], [g.rest, h.root]] as const) {
        if (part.wire) this.lay(new THREE.LineSegments(this.keep(part.wire), wire), on);
        if (part.bulbs) { const p = new THREE.Points(this.keep(part.bulbs), points); p.frustumCulled = false; p.renderOrder = 6; this.lay(p, on); }
      }
    }
    const at = want.tree ? want.at ?? treeSpot(h.plan) : null, floor = at && h.level(at.floor);
    this.treeAt = at;
    if (at && floor) {
      const s = treeShape(), place = (o: THREE.Object3D) => { o.position.set(at.x, 0, at.y); };
      const body = new THREE.Mesh(this.keep(s.body), this.keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05, emissive: '#1d4a2c' })));
      body.castShadow = body.receiveShadow = true;
      this.treeBody = body;
      const star = new THREE.Mesh(this.keep(s.star), this.star = this.keep(new THREE.MeshBasicMaterial({ color: STAR, toneMapped: false })));
      const glow = new THREE.Points(this.keep(s.bulbs), this.bulbs(this.power.tree));
      glow.renderOrder = 6;
      for (const o of [body, star, glow]) { place(o); this.lay(o, floor); }
      const g = glowShape(floorViews(h.plan)[at.floor].doc, at);
      if (g) this.lay(new THREE.Mesh(this.keep(g), this.keep(new THREE.ShaderMaterial({
        uniforms: { ...(at.floor === h.index ? this.walls : STILL), uOn: this.power.tree, uAt: { value: new THREE.Vector3(at.x, 0.85, at.y) } },
        vertexShader: `varying vec3 vAt; uniform vec3 uAt;${FOLLOW}\nvoid main() { float down = owlDrop(); vec3 p = position - vec3(0.0, down, 0.0); vAt = p - uAt; gl_Position = down > 1e3 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
        fragmentShader: `uniform float uOn; varying vec3 vAt; void main() { float d = max(0.0, 1.0 - length(vAt) / ${GLOW.toFixed(1)}); gl_FragColor = vec4(vec3(1.0, 0.6, 0.27) * d * d * 0.6 * uOn, 1.0); }`,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      }))), floor);
    }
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
      const lights = new THREE.Points(s.bulbs, this.bulbs(this.power.lights));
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

  /** La couronne, à préparer pour les murs qui descendent. */
  wreath: THREE.Mesh | null = null;

  /** Allumés ou éteints, comme les vraies prises. Rend `true` si ça change. */
  lit(lights: boolean, tree: boolean): boolean {
    const was = this.goal.lights + this.goal.tree * 2;
    this.goal.lights = lights ? 1 : 0;
    this.goal.tree = tree ? 1 : 0;
    return was !== this.goal.lights + this.goal.tree * 2;
  }

  private fit() {
    const t = this.power.tree.value;
    if (this.treeBody) (this.treeBody.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5 * t;
    this.star?.color.set(STAR).multiplyScalar(0.3 + 0.7 * t);
    if (this.snowman) {
      const s = this.look.snow.value, k = Math.min(1, Math.max(0, (s - 0.3) / 0.45));
      this.snowman.visible = k > 0;
      this.snowman.scale.set(0.8 + 0.2 * k, k, 0.8 + 0.2 * k);
      (this.snowman.material as THREE.MeshStandardMaterial).color.setScalar(this.look.shine.value * 0.95);
    }
  }

  /**
   * Rend `true` s'il faut redessiner. Les ampoules scintillent doucement, dix
   * fois par seconde : assez pour vivre, trop peu pour chauffer une tablette.
   */
  step(dt: number, camera: THREE.PerspectiveCamera, height: number, still: boolean): boolean {
    this.size.value = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    let moved = false;
    for (const k of ['lights', 'tree'] as const) {
      const p = this.power[k], d = this.goal[k] - p.value;
      if (d) { p.value = Math.abs(d) < dt * 2.5 ? this.goal[k] : p.value + Math.sign(d) * dt * 2.5; moved = true; }
    }
    this.fit();
    if (moved) return true;
    if (still || !(this.power.lights.value || this.power.tree.value)) return false;
    this.wait += dt;
    if (this.wait < 0.1) return false;
    this.time.value += this.wait;
    this.wait = 0;
    return true;
  }

  /** Le sapin est sous ce rayon ? */
  hit(ray: THREE.Raycaster): number | null {
    return this.treeBody ? ray.intersectObject(this.treeBody, false)[0]?.distance ?? null : null;
  }

  clear() {
    for (const o of this.all) o.removeFromParent();
    this.all.length = 0;
    this.used.forEach((x) => x.dispose());
    this.used.length = 0;
    this.treeBody = this.snowman = this.wreath = this.star = null;
    this.treeAt = null;
  }
}
