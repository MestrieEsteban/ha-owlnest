/**
 * Les appareils de Home Assistant, chacun à sa place dans la maison.
 *
 * Les lampes sont des meubles du plan (voir known-home.ts). Le reste se pose en
 * pastilles, là où on irait le chercher : la télé sur son meuble, la machine à
 * laver sur la sienne, un volet devant sa fenêtre, un thermostat contre le mur.
 * Une porte ou une fenêtre qui a un capteur est reliée à lui : elle s'ouvre
 * dans la 3D quand elle s'ouvre en vrai.
 */

import { spreadPoints } from './auto-place';
import { itemsIn, placeOne, placeTv } from './furnish';
import { itemElevation, itemSize } from './furniture';
import { floorDoc, floorViews, withFloorDoc } from './floors';
import { doorsOf, type Door } from './follow-rooms';
import { add, dist, mul, type Pt } from './geometry';
import { matchAreas, type HomeDevice, type KnownHome } from './known-home';
import { planRooms } from './room-views';
import { normalizeName, roomTypeOf } from './rooms';
import type { PlanDoc, PlanItem } from './types';
import { shadeKind } from '../shades/spots';
import { isRobot, type Role } from '../alive/spots';
import { dockIn } from '../alive/rounds';
import { Ground } from '../walk/ground';

export interface PlacedDevice { entity: string; name: string; floor: number; /** Sur le plan, en mètres. */ at: Pt; /** Au-dessus du sol de son étage. */ height: number }
export interface LinkedDoor { entity: string; name: string; opening: string; /** Ses battants. */ leaves: number }
export interface Settled { pins: PlacedDevice[]; doors: LinkedDoor[] }

/** Au-delà, une pièce disparaîtrait sous ses pastilles : les plus utiles d'abord. */
const PER_ROOM = 5;

/** Ce qu'un appareil est, d'après son nom, et le meuble qui le montre. */
const ON: [RegExp, RegExp][] = [
  [/lave linge|machine a laver|washing|washer/, /^washer$|washerDryer|WashingMachine/],
  [/seche linge|dryer/, /^dryer$|washerDryer/],
  [/lave vaisselle|dishwasher/, /kitchenSink|Kitchen_Sink/],
  [/frigo|refrigerat|fridge|congelateur|freezer/, /fridge/i],
  [/\bfour\b|\boven\b|plaque|cuisiniere|\bstove\b|\bhob\b/, /stove|oven/i],
  [/micro ?ondes?|microwave/, /microwave/i],
  [/cafe|coffee|espresso|expresso/, /coffeeMachine/i],
  [/bouilloire|kettle|grille pain|toaster|blender/, /toaster|blender/i],
  [/hotte|\bhood\b/, /^hood/],
  [/ordinateur|\bpc\b|computer|ecran|monitor|imprimante|printer/, /computerScreen|laptop|^desk/],
  [/radiateur|radiator/, /radiator/],
  [/cheminee|poele|fireplace/, /fireplace/i],
  [/aquarium/, /aquarium/],
  [/enceinte|speaker|sonos|homepod|\becho\b|\bnest\b|chaine hifi/, /speaker|radio/i],
  [/ventilateur|\bfan\b/, /ceilingFan/],
];

const domainOf = (d: HomeDevice) => d.entity.split('.')[0];
const said = (d: HomeDevice) => normalizeName(`${d.name} ${d.entity.split('.')[1]?.replace(/_/g, ' ') ?? ''}`);

/** L'ordre dans lequel on se dispute la place. */
const RANK: Record<string, number> = { climate: 0, media_player: 1, lock: 2, cover: 3, 'sensor.temperature': 4, vacuum: 4, binary_sensor: 5, fan: 6, switch: 7, sensor: 8 };
const rank = (d: HomeDevice) => RANK[`${domainOf(d)}.${d.kind}`] ?? RANK[domainOf(d)] ?? 9;

/** La hauteur où l'on trouve ce genre d'appareil. */
function heightOf(d: HomeDevice): number {
  if (d.kind === 'moisture') return 0.3;
  if (d.kind === 'motion' || d.kind === 'occupancy' || d.kind === 'presence' || d.kind === 'smoke') return 2.1;
  return domainOf(d) === 'switch' ? 0.9 : 1.4;
}

type Opens = 'door' | 'window' | 'garage';
/** Ce capteur parle d'une porte ou d'une fenêtre : laquelle chercher ? */
function opensWhat(d: HomeDevice): Opens | undefined {
  const domain = domainOf(d);
  if (domain === 'lock') return 'door';
  if (domain === 'binary_sensor') return d.kind === 'window' ? 'window' : d.kind === 'garage_door' ? 'garage' : d.kind === 'door' || d.kind === 'opening' ? 'door' : undefined;
  if (domain === 'cover') return d.kind === 'garage' ? 'garage' : d.kind === 'door' ? 'door' : d.kind === 'window' ? 'window' : undefined;
  return undefined;
}

/** Une porte-fenêtre se dit autrement qu'une porte. */
const GLASS = /baie|coulissant|slid|patio|porte fenetre|french|veranda|terrasse|terrace|balcon|jardin|garden/;
const PASSING = new Set(['corridor', 'entrance', 'living']);

/** L'ouverture dont parle ce capteur, parmi celles de sa pièce encore libres. Rien si l'on hésite. */
function openingFor(d: HomeDevice, what: Opens, room: string, doors: readonly Door[]): Door | undefined {
  const mine = doors.filter((o) => o.rooms.includes(room)), out = (o: Door) => o.rooms.length === 1;
  const of = (kind: string, outside?: boolean) => mine.filter((o) => o.opening.kind === kind && (outside === undefined || out(o) === outside));
  if (what === 'garage') return [...of('door', true), ...of('slider', true)].sort((a, b) => b.opening.width - a.opening.width)[0];
  const glass = GLASS.test(said(d));
  if (what === 'window') return (glass ? [...of('slider', true), ...of('window')] : [...of('window'), ...of('slider', true)])[0];
  if (glass) { const pane = of('slider', true)[0]; if (pane) return pane; }
  const front = of('door', true)[0];
  if (front) return front;
  // Une porte intérieure : la seule de la pièce, ou celle qui donne sur le passage.
  const inner = of('door', false);
  if (inner.length < 2) return inner[0] ?? of('slider', true)[0];
  const type = (name: string) => roomTypeOf(name);
  const toPassage = PASSING.has(type(mine[0].front) ?? '') && PASSING.has(type(mine[0].back) ?? '') ? [] : inner.filter((o) => PASSING.has(type(o.front) ?? '') || PASSING.has(type(o.back) ?? ''));
  return toPassage.length === 1 ? toPassage[0] : undefined;
}

/** Au-dessus d'un meuble, là où sa pastille se voit sans rien cacher : l'image de la télé reste entière. */
const above = (doc: PlanDoc, it: PlanItem) => Math.min(2.2, itemElevation(doc, it) + itemSize(it).h + 0.2);

/** Le meuble d'une machine ; `one` : la maison n'en a qu'une, sa place est celle que dit Home Assistant. */
const MACHINES: Partial<Record<Role, { is: RegExp; put: (doc: PlanDoc, room: string) => PlanItem[]; one?: boolean }>> = (() => {
  const put = (model: string) => (doc: PlanDoc, room: string) => { const it = placeOne(doc, room, model); return it ? [it] : []; };
  const washer = (doc: PlanDoc, room: string) => put(roomTypeOf(doc.rooms.find((r) => r.id === room)?.name ?? '') === 'bathroom' ? 'q_Bathroom_WashingMachine' : 'washer')(doc, room);
  return {
    heat: { is: /radiator/i, put: put('p_radiator') },
    wash: { is: /^washer|WashingMachine/, put: washer, one: true },
    dry: { is: /^dryer$|^washerDryer/, put: put('dryer'), one: true },
    screen: { is: /^television/, put: placeTv },
    fire: { is: /fireplace/i, put: put('q_Fireplace') },
    tank: { is: /aquarium/i, put: put('p_aquarium') },
  };
})();

/**
 * Ce que la maison possède d'après Home Assistant y est dessiné : le radiateur
 * d'une pièce chauffée (sous une fenêtre s'il peut), le lave-linge dans la
 * pièce de son capteur, la télé d'une chambre. Une machine sans place où tenir
 * est laissée de côté.
 */
export function withMachines(plan: PlanDoc, home: KnownHome): PlanDoc {
  const places = matchAreas(plan, home.areas);
  let out = plan;
  for (const { role, area } of home.machines ?? []) {
    const to = places.get(area), what = MACHINES[role];
    if (!to || !what) continue;
    const doc = floorDoc(out, to.floor), items = doc.items ?? [], here = itemsIn(doc, to.room);
    if (here.some((it) => what.is.test(it.model))) continue;
    let more = what.put(doc, to.room), gone: string[] = [];
    // Pas de place côte à côte : le sèche-linge se pose sur le lave-linge.
    const washer = role === 'dry' && !more.length ? here.find((it) => it.model === 'washer') : undefined;
    if (washer) { gone = [washer.id]; more = [{ ...washer, model: 'washerDryerStacked' }]; }
    if (!more.length) continue;
    out = withFloorDoc(out, to.floor, { ...doc, items: [...items.filter((it) => !gone.includes(it.id)), ...more] });
    if (!what.one) continue;
    // Celle que l'ameublement avait mise ailleurs s'en va, avec ce qu'on ne pose que là.
    const extra = new Set(more.map((it) => it.id));
    for (const v of floorViews(out)) {
      const left = (v.doc.items ?? []).filter((it) => extra.has(it.id) || !what.is.test(it.model));
      if (left.length !== (v.doc.items ?? []).length) out = withFloorDoc(out, v.index, { ...floorDoc(out, v.index), items: left });
    }
  }
  return out;
}

/** Pose les appareils des pièces que le plan montre. `taken` : ceux qui y sont déjà. */
export function placeDevices(plan: PlanDoc, home: KnownHome, taken: ReadonlySet<string> = new Set()): Settled {
  const places = matchAreas(plan, home.areas), views = floorViews(plan);
  const free = new Set(doorsOf(plan)), pins: PlacedDevice[] = [], doors: LinkedDoor[] = [];
  const byRoom = new Map<string, { floor: number; list: HomeDevice[] }>();
  for (const d of home.devices ?? []) {
    const to = taken.has(d.entity) ? undefined : places.get(d.area);
    if (!to) continue;
    const r = byRoom.get(to.room) ?? { floor: to.floor, list: [] };
    r.list.push(d);
    byRoom.set(to.room, r);
  }
  for (const [id, { floor, list }] of byRoom) {
    const doc = views[floor]?.doc, room = doc && planRooms(doc).find((r) => r.id === id);
    if (!doc || !room) continue;
    const items = itemsIn(doc, id), used = new Set<string>();
    const busy: Pt[] = items.filter((it) => it.entity).map((it) => ({ x: it.x, y: it.y }));
    const spots = spreadPoints(room.poly, 14, 0.45);
    let n = 0;
    const pin = (d: HomeDevice, at: Pt, height: number) => { if (n++ < PER_ROOM) { pins.push({ entity: d.entity, name: d.name, floor, at, height }); busy.push(at); } };
    /** De la place autour, loin des pastilles déjà posées. */
    const open = (p: Pt) => Math.min(9, ...busy.map((q) => dist(p, q)));
    const inward = (o: Door, by: number): Pt => add(o.at, mul(o.n, o.front === normalizeName(room.name) ? by : -by));
    for (const d of [...list].sort((a, b) => rank(a) - rank(b))) {
      const what = opensWhat(d);
      const door = what && openingFor(d, what, id, [...free].filter((o) => o.floor === floor));
      if (door) {
        // Une serrure se voit sur la porte, mais n'est pas ce qui l'ouvre.
        if (domainOf(d) !== 'lock') {
          free.delete(door);
          doors.push({ entity: d.entity, name: d.name, opening: door.opening.id, leaves: door.opening.kind === 'slider' || door.opening.double ? 2 : 1 });
        }
        // Une fenêtre ouverte se voit toute seule ; la porte d'entrée, on la surveille.
        if (door.rooms.length === 1 && what !== 'window') pin(d, inward(door, 0.1), Math.min(2.3, door.opening.sill + door.opening.height + 0.25));
        continue;
      }
      if (domainOf(d) === 'cover') {
        // Au-dessus de la vitre : on voit le volet descendre. Un rideau partage la fenêtre d'un volet, à côté de lui.
        const layer = shadeKind(d.entity, d.kind, d.name) ?? 'shutter', panes = doorsOf(plan).filter((o) => o.floor === floor && o.rooms.includes(id) && o.rooms.length === 1 && o.opening.kind !== 'door');
        const bare = (o: Door) => ![...used].some((u) => u.startsWith(`${o.opening.id}:`)), pane = panes.find(bare) ?? panes.find((o) => !used.has(`${o.opening.id}:${layer}`));
        if (pane) {
          const beside = bare(pane) ? 0 : 0.42;
          used.add(`${pane.opening.id}:${layer}`);
          pin(d, add(inward(pane, 0.2), mul({ x: -pane.n.y, y: pane.n.x }, beside)), Math.min(2.35, pane.opening.sill + pane.opening.height + 0.2));
          continue;
        }
      }
      if (isRobot(d.entity)) {
        // Sa pastille au-dessus de sa base, contre un mur ; dehors, là où il y a de la place.
        const dock = domainOf(d) === 'vacuum' ? dockIn(new Ground(doc, { outside: false }), room.poly, spots.slice().sort((a, b) => open(b) - open(a))[0] ?? { x: 0, y: 0 }) : null;
        if (dock) { pin(d, dock.at, 0.6); continue; }
      }
      const name = said(d), wanted = ON.find(([words]) => words.test(name))?.[1] ?? { media_player: /^television/, climate: /radiator/ }[domainOf(d)];
      const on = wanted && items.find((it) => wanted.test(it.model) && !used.has(it.id));
      if (on) { used.add(on.id); pin(d, { x: on.x, y: on.y }, above(doc, on)); continue; }
      // Rien ne le montre : une place libre, loin des lampes et des autres.
      const spot = spots.slice().sort((a, b) => open(b) - open(a))[0];
      if (spot) pin(d, spot, heightOf(d));
    }
  }
  return { pins, doors };
}
