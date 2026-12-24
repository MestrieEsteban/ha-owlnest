/**
 * Quand la maison est redessinée, ce qu'on y avait posé suit sa pièce.
 *
 * Une pastille, une vue enregistrée, un capteur de porte sont accrochés à un
 * endroit de la scène, pas à une pièce. Demander « agrandis le salon », ou
 * recommencer la maison, laissait donc la télé au milieu du jardin et la porte
 * d'entrée sans son capteur. Ici chacun retrouve la pièce où il était : par son
 * nom, sinon par celle où Home Assistant le range, à la même place dedans.
 *
 * Une simple retouche du plan ne passe pas par là : pousser un mur ne doit rien
 * déplacer d'autre que ce mur.
 */

import { levelAt, floorViews } from './floors';
import { openingPoint, wallEnds } from './graph';
import { add, mul, norm, perp, pointInPolygon, sub, type Pt } from './geometry';
import { spreadPoints } from './auto-place';
import { leafName, PLAN_LEAF } from './build';
import { planRooms, type RoomView } from './room-views';
import { normalizeName, roomTypeOf } from './rooms';
import type { PlanDoc, PlanOpening } from './types';

type Triple = [number, number, number];

export interface Redrawn {
  before: PlanDoc;
  after: PlanDoc;
  /** Le point de chaque plan posé au centre de la scène. */
  from: Pt;
  to: Pt;
  /** Le sol du rez-de-chaussée dans la scène. */
  ground: number;
  /** La pièce du nouveau plan où Home Assistant range cet appareil. */
  placeOf?: (entity: string) => { floor: number; room: string } | undefined;
}

interface Level { elevation: number; height: number; rooms: RoomView[] }

const levelsOf = (plan: PlanDoc): Level[] => floorViews(plan).map((v) => ({ elevation: v.elevation, height: v.doc.wallHeight ?? 2.5, rooms: planRooms(v.doc) }));

const boxOf = (poly: Pt[]) => {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

/** La même place dans une autre pièce : près de la même fenêtre, au milieu si c'était au milieu. */
function sameSpot(p: Pt, was: RoomView, now: RoomView): Pt {
  const a = boxOf(was.poly), b = boxOf(now.poly);
  const spot = { x: b.x + ((p.x - a.x) / (a.w || 1)) * b.w, y: b.y + ((p.y - a.y) / (a.h || 1)) * b.h };
  return pointInPolygon(spot, now.poly) ? spot : spreadPoints(now.poly, 1)[0] ?? spot;
}

/** À moins de cette distance d'une porte ou d'une fenêtre, c'est d'elle qu'une pastille parle. */
const AT_DOOR = 0.8;

/** Où va un point de la scène quand la maison change ; `null` : il n'a pas à bouger. */
export function mover(h: Redrawn): (at: Triple, entity?: string) => Triple | null {
  const A = levelsOf(h.before), B = levelsOf(h.after);
  const doors = doorsOf(h.before), next = matchDoors(doors, doorsOf(h.after));
  const inside = (l: Level | undefined, p: Pt) => l?.rooms.slice().reverse().find((r) => pointInPolygon(p, r.poly));
  const all = B.flatMap((l, floor) => l.rooms.map((room) => ({ floor, room })));
  return (at, entity) => {
    const k = levelAt(A.map((l) => l.elevation), at[1] - h.ground), p = { x: at[0] + h.from.x, y: at[2] + h.from.y };
    const above = at[1] - h.ground - A[k].elevation;
    const put = (spot: Pt, floor: number): Triple | null => {
      const height = above > B[floor].height && above <= A[k].height ? B[floor].height - 0.05 : above;
      const to = [spot.x - h.to.x, h.ground + B[floor].elevation + height, spot.y - h.to.y].map((v) => Math.round(v * 1000) / 1000) as Triple;
      return to.every((v, i) => Math.abs(v - at[i]) < 0.01) ? null : to;
    };
    // Le capteur d'une porte la suit, qu'on l'ait posé dedans ou sur le seuil.
    const door = doors.filter((d) => d.floor === k && Math.hypot(d.at.x - p.x, d.at.y - p.y) < AT_DOOR).sort((x, y) => Math.hypot(x.at.x - p.x, x.at.y - p.y) - Math.hypot(y.at.x - p.x, y.at.y - p.y))[0];
    const there = door && next.get(door);
    if (door && there) {
      const off = sub(p, door.at), t = perp(door.n), out = off.x * door.n.x + off.y * door.n.y, along = off.x * t.x + off.y * t.y;
      const side = out >= 0 ? door.front : door.back;
      // Le mur peut être dessiné dans l'autre sens : c'est la pièce qui dit de quel côté on est.
      const turn = (there.front === side || (there.back !== side && out >= 0)) === out >= 0 ? 1 : -1;
      return put(add(there.at, add(mul(there.n, out * turn), mul(perp(there.n), along * turn))), there.floor);
    }
    const was = inside(A[k], p);
    // Dehors (le portail, une lampe de jardin) : rien ne dit où le mettre.
    if (!was) return null;
    const named = all.filter((x) => normalizeName(x.room.name) === normalizeName(was.name));
    let to: (typeof all)[number] | undefined = named.find((x) => x.floor === k) ?? named[0];
    if (!to && entity) {
      const place = h.placeOf?.(entity);
      to = place && all.find((x) => x.floor === place.floor && x.room.id === place.room);
    }
    if (!to) {
      const type = roomTypeOf(was.name);
      const alike = type ? all.filter((x) => roomTypeOf(x.room.name) === type) : [];
      to = alike.find((x) => x.floor === k) ?? alike[0];
    }
    if (!to) {
      // Sa pièce n'existe plus : la plus proche, plutôt que le milieu d'un mur ou du jardin.
      const here = { x: at[0] + h.to.x, y: at[2] + h.to.y }, level = B[k] ? k : 0;
      if (inside(B[level], here)) return null;
      const far = (r: RoomView) => { const b = boxOf(r.poly); return Math.hypot(b.x + b.w / 2 - here.x, b.y + b.h / 2 - here.y); };
      to = all.filter((x) => x.floor === level).sort((x, y) => far(x.room) - far(y.room))[0];
      if (!to) return null;
    }
    return put(sameSpot(p, was, to.room), to.floor);
  };
}

interface Pin { id: string; entity: string; position: Triple }

/** Ce qui désigne un objet de l'ancienne 3D : il n'existe plus dans la nouvelle. */
const HOSTS = ['lightMesh', 'lightMeshIndex', 'lightTriangle', 'lightMeshes'] as const;

/**
 * Les pastilles après un nouveau dessin. `lamps` : les lampes que le nouveau
 * plan montre lui-même. Celle qu'on avait posée à la main devient la leur et
 * garde ses réglages (nom, couleur, faisceau), au lieu de faire doublon.
 */
export function followRooms<T extends Pin>(pins: readonly T[], move: (at: Triple, entity?: string) => Triple | null, lamps: readonly { id: string; entity: string }[] = [], prefix = 'plan_lamp_'): T[] {
  const lampOf = new Map(lamps.map((l) => [l.entity, prefix + l.id])), taken = new Set<string>(), out: T[] = [];
  // Une pastille déjà au bon endroit passe avant celle qui voudrait sa place.
  for (const p of pins) if (lampOf.get(p.entity) === p.id) taken.add(p.id);
  for (const p of pins) {
    const lamp = lampOf.get(p.entity);
    if (lamp && lamp !== p.id) {
      if (taken.has(lamp)) continue;
      taken.add(lamp);
      const next = { ...p, id: lamp } as T;
      for (const k of HOSTS) delete (next as Record<string, unknown>)[k];
      out.push(next);
      continue;
    }
    // Une lampe de l'ancien plan que le nouveau ne montre pas reste une pastille, dans sa pièce.
    const at = move(p.position, p.entity);
    const own = p.id.startsWith(prefix) && !lamp ? { ...p, id: `anchor_${p.id.slice(prefix.length)}` } : p;
    out.push(at ? { ...own, position: at } : own);
  }
  return out;
}

/** Les vues enregistrées regardent toujours la même pièce, du même côté. */
export function followViews<T extends { position: Triple; target: Triple }>(views: readonly T[], move: (at: Triple) => Triple | null): T[] {
  return views.map((v) => {
    const at = move(v.target);
    return at ? { ...v, target: at, position: v.position.map((c, i) => Math.round((c + at[i] - v.target[i]) * 1000) / 1000) as Triple } : v;
  });
}

/** Une porte ou une fenêtre, et ce qu'elle relie. */
export interface Door {
  opening: PlanOpening;
  floor: number;
  at: Pt;
  /** Perpendiculaire au mur, et la pièce de chaque côté (rien : dehors). */
  n: Pt;
  front: string;
  back: string;
  /** Les identifiants de ces deux pièces ; un seul, si l'autre côté est dehors. */
  rooms: string[];
  /** Sa place dans la maison, de 0 à 1 : départage deux fenêtres d'une même pièce. */
  spot: Pt;
}

export function doorsOf(plan: PlanDoc): Door[] {
  return floorViews(plan).flatMap((v) => {
    const rooms = planRooms(v.doc), frame = boxOf(v.doc.nodes.length ? v.doc.nodes : [{ x: 0, y: 0 }]);
    const roomAt = (p: Pt) => rooms.slice().reverse().find((r) => pointInPolygon(p, r.poly));
    return v.doc.openings.flatMap((opening) => {
      const wall = v.doc.walls.find((w) => w.id === opening.wall), at = openingPoint(v.doc, opening);
      if (!wall || !at) return [];
      const [a, b] = wallEnds(v.doc, wall), n = norm(perp(sub(b, a)));
      const front = roomAt(add(at, mul(n, 0.35))), back = roomAt(sub(at, mul(n, 0.35)));
      return [{ opening, floor: v.index, at, n, front: normalizeName(front?.name ?? ''), back: normalizeName(back?.name ?? ''), rooms: [front, back].flatMap((r) => (r ? [r.id] : [])), spot: { x: (at.x - frame.x) / (frame.w || 1), y: (at.y - frame.y) / (frame.h || 1) } }];
    });
  });
}

/** Chaque ouverture d'avant, et celle qui la remplace : même sorte, entre les deux mêmes pièces. */
function matchDoors(olds: Door[], news: Door[]): Map<Door, Door> {
  const out = new Map<Door, Door>(), taken = new Set<Door>();
  const take = (was: Door, to: Door | undefined) => { if (to) { out.set(was, to); taken.add(to); } };
  // Celle qui n'a pas bougé d'abord : elle garde son identifiant.
  for (const d of olds) take(d, news.find((q) => q.opening.id === d.opening.id));
  const sides = (d: Door) => [d.front, d.back].sort().join('|'), outside = (d: Door) => !d.front || !d.back;
  const far = (a: Door, b: Door) => Math.hypot(a.spot.x - b.spot.x, a.spot.y - b.spot.y) + (a.floor === b.floor ? 0 : 2);
  const fits: ((was: Door, d: Door) => boolean)[] = [
    (was, d) => sides(d) === sides(was),
    // La cuisine s'est ouverte sur le séjour : un seul côté porte encore le même nom.
    (was, d) => outside(d) === outside(was) && [d.front, d.back].some((s) => s && (s === was.front || s === was.back)),
  ];
  for (const fit of fits) {
    const pairs = olds.filter((o) => !out.has(o)).flatMap((o) => news.filter((d) => !taken.has(d) && d.opening.kind === o.opening.kind && fit(o, d)).map((d) => ({ o, d, cost: far(o, d) })));
    for (const { o, d } of pairs.sort((x, y) => x.cost - y.cost)) if (!out.has(o) && !taken.has(d)) take(o, d);
  }
  return out;
}

/**
 * Les portes reliées à un capteur le restent : celle du nouveau plan qui joint
 * les deux mêmes pièces reprend ses réglages (capteur, nom, couleurs, durée).
 */
export function followDoors<T extends { node?: string; entity: string }>(parts: readonly T[], before: PlanDoc, after: PlanDoc): T[] {
  const next = new Map([...matchDoors(doorsOf(before), doorsOf(after))].map(([was, d]) => [was.opening.id, d.opening.id]));
  return parts.map((p) => {
    if (!p.node?.startsWith(PLAN_LEAF)) return p;
    const cut = p.node.lastIndexOf('_'), id = p.node.slice(PLAN_LEAF.length, cut), to = next.get(id);
    return to && to !== id ? { ...p, node: leafName(to, Number(p.node.slice(cut + 1))) } : p;
  });
}
