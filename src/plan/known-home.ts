/**
 * plan/known-home.ts — ce que Home Assistant sait déjà du logement.
 *
 * Il connaît les pièces, souvent leurs étages, et les lampes de chacune. C'est
 * assez pour dessiner une première maison sans rien demander, puis pour y
 * poser les vraies lampes : la maison s'allume dès qu'elle est construite.
 *
 * Tout est ici sans affichage ni réseau : la carte donne les registres,
 * `magic-ui.ts` montre le résultat.
 */

import type { Hass } from '../types';
import { areaOf, deviceOf, displayName, floorOf, isTechnical, type Registry } from '../entities/registry';
import { pointInPolygon, insidePoint, dist, round3, type Pt } from './geometry';
import type { PlanDoc, PlanItem } from './types';
import { faces, newId } from './graph';
import { evokes, normalizeName, roomTypeOf, type RoomType } from './rooms';
import { floorDoc, floorViews, withFloorDoc } from './floors';
import { catalogItem } from './catalog';
import { SIZES } from './sizes';
import { ceilingLamp, itemsIn, placeOne } from './furnish';
import { onePerDevice, placeable, spreadPoints } from './auto-place';
import { readWords, type HomeWish, type WishRoom } from './describe';
import { tells, type Role } from '../alive/spots';

/** Une pièce de Home Assistant. `level` : 0 au rez-de-chaussée, 1 au-dessus, -1 au sous-sol ; absent, on ne sait pas. */
export interface HomeArea { id: string; name: string; aliases?: string[]; level?: number }
export interface HomeLight { entity: string; name: string; /** Identifiant de sa pièce. */ area?: string }
/** Tout ce qui n'est pas une lampe et a sa place sur la carte ; `kind` : sa classe dans Home Assistant (« door », « temperature »). */
export interface HomeDevice { entity: string; name: string; area: string; kind?: string }
/** Une machine que la maison possède, d'après ses capteurs : un lave-linge dans la buanderie. */
export interface HomeMachine { role: Role; area: string }
export interface KnownHome { areas: HomeArea[]; lights: HomeLight[]; devices?: HomeDevice[]; machines?: HomeMachine[] }

// ── Lire les registres ─────────────────────────────────────────────────────

/** Au-delà, une pièce montre ses groupes de lampes plutôt que chaque ampoule. */
const MANY = 6;

/** Les pièces de Home Assistant, avec leur étage. */
export function homeAreas(reg: Registry): HomeArea[] {
  // Les étages sont numérotés comme on veut dans Home Assistant (0, 1, 2 ou 1, 2, 3) : on les range.
  const floors = [...reg.floors.values()];
  const guess = (f: { name: string; level?: number | null }) => {
    const s = normalizeName(f.name);
    if (typeof f.level === 'number') return f.level;
    return /sous sol|basement|cave|cellar|keller/.test(s) ? -1 : /rez|ground|\brdc\b|erdgeschoss|downstairs|main/.test(s) ? 0 : /etage|upstairs|first|1er|obergeschoss|grenier|attic|combles/.test(s) ? 1 : 0;
  };
  const up = [...new Set(floors.map(guess).filter((n) => n >= 0))].sort((a, b) => a - b);
  const levelOf = new Map(floors.map((f) => { const g = guess(f); return [f.floor_id, g < 0 ? -1 : up.indexOf(g)] as const; }));
  return [...reg.areas.values()].map((a): HomeArea => {
    const level = levelOf.get(floorOf(reg, a)?.floor_id ?? '');
    return { id: a.area_id, name: a.name.trim(), ...(a.aliases?.length ? { aliases: a.aliases } : {}), ...(level !== undefined ? { level } : {}) };
  });
}

/** Les pièces et les lampes de Home Assistant, sans les doublons ni les réglages. */
export function knownHome(reg: Registry, hass: Pick<Hass, 'states'>): KnownHome {
  const areas = homeAreas(reg);

  const ids = Object.keys(hass.states).filter((id) => {
    const e = reg.entities.get(id);
    return id.startsWith('light.') && !e?.hidden && !e?.disabled && !isTechnical(reg, id) && !deviceOf(reg, id)?.service;
  });
  const known = new Set(ids), out = new Set(ids);
  const areaId = (id: string) => areaOf(reg, id)?.area_id;
  const crowd = new Map<string, number>();
  for (const id of ids) { const a = areaId(id); if (a) crowd.set(a, (crowd.get(a) ?? 0) + 1); }
  for (const id of ids) {
    // Un groupe et ses ampoules, c'est la même lumière : on garde les ampoules,
    // ou le groupe là où elles sont trop nombreuses pour tenir au plafond.
    const members = hass.states[id]?.attributes?.entity_id;
    if (!Array.isArray(members)) continue;
    const mine = (members as unknown[]).filter((m): m is string => typeof m === 'string' && known.has(m));
    if (!mine.length) continue;
    const place = areaId(id) ?? areaId(mine[0]);
    if (place && (crowd.get(place) ?? 0) > MANY && mine.length > 1 && mine.every((m) => areaId(m) === place)) mine.forEach((m) => out.delete(m));
    else out.delete(id);
  }
  const lights = [...out].map((id): HomeLight => { const area = areaId(id); return { entity: id, name: displayName(reg, hass as Hass, id), ...(area ? { area } : {}) }; });
  // Le reste n'a pas de forme dans la maison : sans pièce, on ne saurait pas où le mettre.
  const kindOf = (id: string) => { const k = hass.states[id]?.attributes?.device_class; return typeof k === 'string' ? k : undefined; };
  const rest = Object.keys(hass.states).filter((id) => {
    const e = reg.entities.get(id);
    return !id.startsWith('light.') && !e?.hidden && !e?.disabled && !isTechnical(reg, id) && !deviceOf(reg, id)?.service && !!areaId(id) && placeable(id, hass.states[id]?.attributes ?? {});
  });
  const devices = onePerDevice(rest, (id) => deviceOf(reg, id)?.id, kindOf).map((id): HomeDevice => { const kind = kindOf(id); return { entity: id, name: displayName(reg, hass as Hass, id), area: areaId(id)!, ...(kind ? { kind } : {}) }; });
  // Un capteur « lave-linge en marche » n'a pas de pastille ; il dit qu'une machine est là.
  const seen = new Set<string>(), machines = Object.keys(hass.states).flatMap((id): HomeMachine[] => {
    const e = reg.entities.get(id), area = areaId(id);
    if (!area || e?.hidden || e?.disabled || isTechnical(reg, id) || deviceOf(reg, id)?.service) return [];
    return tells({ entity: id, name: displayName(reg, hass as Hass, id), kind: kindOf(id) }).flatMap((role) => { const key = `${role}|${area}`; return seen.has(key) ? [] : (seen.add(key), [{ role, area }]); });
  });
  return { areas, lights, devices, ...(machines.length ? { machines } : {}) };
}

// ── Des pièces à une demande ───────────────────────────────────────────────

const MASTER = /parent|master|principal|main bed|suite/, CHILD = /enfant|kid|child|bebe|baby|nursery|fille|garcon|\bamis?\b|guest/;
const UNDER = /\bcave\b|cellar|basement|sous sol|keller/;
const ATTIC = /grenier|\battic|combles|\bloft\b/;

/** La sorte d'une pièce de Home Assistant, d'après son nom. */
export const areaType = (name: string): RoomType | undefined => roomTypeOf(name) ?? readWords(name).wish.rooms[0]?.type;

/**
 * Les pièces de Home Assistant, comme si la personne les avait énumérées. Ce
 * qui n'est pas une pièce (« Réseau », « Voiture ») est mis de côté.
 */
export function wishFromAreas(areas: readonly HomeArea[]): { wish: HomeWish; skipped: string[] } {
  const rooms: WishRoom[] = [], skipped: string[] = [], seen = new Set<string>();
  const top = Math.max(0, ...areas.map((a) => a.level ?? 0));
  let open: boolean | undefined;
  for (const a of areas) {
    const s = normalizeName(a.name), type = areaType(a.name);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    if (!type || (ATTIC.test(s) && a.level === undefined)) { skipped.push(a.name); continue; }
    // Le couloir naît du plan ; il prendra son nom ensuite.
    if (type === 'corridor') continue;
    const level = a.level ?? (UNDER.test(s) ? -1 : undefined);
    // La chambre des parents est la plus grande, celles des enfants les plus petites.
    const scale = type !== 'bedroom' ? 1 : MASTER.test(s) ? 1.2 : CHILD.test(s) ? 0.92 : 1;
    rooms.push({ type, name: a.name, ...(scale !== 1 ? { scale } : {}), ...(level !== undefined ? { level } : {}) });
    // « Séjour cuisine » : la cuisine est dedans.
    if (type === 'living' && evokes(a.name, 'kitchen')) open = true;
  }
  const kitchen = rooms.some((r) => r.type === 'kitchen');
  return {
    wish: {
      rooms,
      ...(top > 0 ? { levels: Math.min(3, top + 1) } : {}),
      ...(open && !kitchen ? { open: true, without: ['kitchen'] } : {}),
    },
    skipped,
  };
}

// ── Chaque pièce de Home Assistant dans le plan ────────────────────────────

const SMALL = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'a', 'au', 'the', 'of', 'for', 's', 'room']);
/** Les mots qui comptent dans un nom : « Chambre de Léa » et « chambre Léa » disent la même chose. */
const words = (name: string) => normalizeName(name).split(' ').filter((w) => w && !SMALL.has(w));
const alike = (a: string, b: string) => { const x = words(a), y = words(b); return x.length > 0 && x.length === y.length && x.every((w) => y.includes(w)); };

const COMMON = new Set([
  'salon', 'sejour', 'living', 'livingroom', 'lounge', 'cuisine', 'kitchen', 'chambre', 'bedroom', 'bed', 'salle', 'bain', 'bains', 'eau', 'bathroom', 'bath', 'wc', 'toilet', 'toilets', 'toilettes',
  'entree', 'entrance', 'entry', 'hall', 'hallway', 'couloir', 'corridor', 'palier', 'landing', 'bureau', 'office', 'study', 'garage', 'buanderie', 'laundry', 'manger', 'dining', 'terrasse', 'terrace',
  'balcon', 'balcony', 'rangement', 'storage', 'piece', 'vie',
]);
/** Un nom qui ne dit que la sorte de pièce (« Chambre 2 ») : celui de Home Assistant dit mieux. */
export const isPlain = (name: string) => words(name).every((w) => COMMON.has(w) || /^\d+$/.test(w));

/** Où vont les lampes d'une pièce que le plan ne montre pas à part. */
const NEXT_DOOR: Partial<Record<RoomType, RoomType[]>> = {
  dining: ['living', 'kitchen'], kitchen: ['living'], living: ['dining', 'kitchen'], corridor: ['entrance'], entrance: ['corridor', 'living'], toilet: ['bathroom'], bathroom: ['toilet'],
  laundry: ['kitchen', 'bathroom'], storage: ['corridor'],
};

export interface Place { floor: number; room: string; /** Cette pièce est bien celle de Home Assistant, et pas une voisine qui l'accueille. */ own: boolean }

/** Pour chaque pièce de Home Assistant, celle du plan : par le nom, sinon par la sorte et l'étage. */
export function matchAreas(plan: PlanDoc, areas: readonly HomeArea[]): Map<string, Place> {
  const views = floorViews(plan);
  const rooms = views.flatMap((v) => {
    const all = faces(v.doc);
    return v.doc.rooms.map((r) => ({
      floor: v.index, level: v.elevation < 0 ? -1 : views.filter((q) => q.elevation >= 0 && q.elevation < v.elevation).length,
      id: r.id, name: r.name, type: roomTypeOf(r.name) ?? areaType(r.name),
      area: all.filter((f) => pointInPolygon(r.seed, f.poly)).sort((a, b) => a.area - b.area)[0]?.area ?? 0,
    }));
  });
  const largest = rooms.filter((r) => r.type === 'bedroom').sort((a, b) => b.area - a.area)[0];
  const pairs = areas.flatMap((a, i) => {
    const names = [a.name, ...(a.aliases ?? [])], s = normalizeName(a.name), type = areaType(a.name);
    return rooms.map((r, k) => {
      const same = names.some((n) => alike(n, r.name));
      // Deux noms qui en disent long et ne se ressemblent pas : ce sont deux pièces.
      if (!same && (!type || type !== r.type || (!isPlain(r.name) && !isPlain(a.name)))) return null;
      let cost = same ? 0 : 1;
      if (a.level !== undefined && a.level !== r.level) cost += 3;
      if (type === 'bedroom' && !same) cost += MASTER.test(s) ? (r === largest ? 0 : 1) : CHILD.test(s) ? (r === largest ? 0.8 : 0) : 0;
      return { a, r, cost: cost + (i + k) * 0.001 + Math.abs(i - k) * 0.0001 };
    }).filter((x): x is NonNullable<typeof x> => !!x);
  }).sort((x, y) => x.cost - y.cost);
  const out = new Map<string, Place>(), taken = new Set<string>();
  for (const { a, r } of pairs) {
    if (out.has(a.id) || taken.has(r.id)) continue;
    out.set(a.id, { floor: r.floor, room: r.id, own: true });
    taken.add(r.id);
  }
  for (const a of areas) {
    const type = areaType(a.name);
    if (out.has(a.id) || !type) continue;
    const near = [type, ...(NEXT_DOOR[type] ?? [])];
    const host = rooms.filter((r) => r.type && near.includes(r.type) && (r.type !== type || isPlain(r.name) || isPlain(a.name)))
      .sort((p, q) => (a.level === undefined ? 0 : Number(p.level !== a.level) - Number(q.level !== a.level)) || near.indexOf(p.type!) - near.indexOf(q.type!) || q.area - p.area)[0];
    if (host) out.set(a.id, { floor: host.floor, room: host.id, own: false });
  }
  return out;
}

/** « Chambre 2 » devient « Chambre de Léa », comme dans Home Assistant. Un nom choisi par la personne reste. */
export function adoptNames(plan: PlanDoc, areas: readonly HomeArea[], places = matchAreas(plan, areas)): PlanDoc {
  let out = plan;
  for (const a of areas) {
    const p = places.get(a.id);
    if (!p?.own) continue;
    const doc = floorDoc(out, p.floor), room = doc.rooms.find((r) => r.id === p.room);
    if (!room || room.name === a.name || !isPlain(room.name)) continue;
    if (floorViews(out).some((v) => v.doc.rooms.some((r) => r.id !== room.id && normalizeName(r.name) === normalizeName(a.name)))) continue;
    out = withFloorDoc(out, p.floor, { ...doc, rooms: doc.rooms.map((r) => (r === room ? { ...r, name: a.name } : r)) });
  }
  return out;
}

// ── Les lampes ─────────────────────────────────────────────────────────────

type Shape = 'ceiling' | 'spot' | 'floor' | 'table' | 'wall';

const SHAPES: [Shape, RegExp][] = [
  ['floor', /lampadaire|floor lamp|floorlamp|standing|stehl|torchiere/],
  ['table', /chevet|bedside|nightstand|nachttisch|table lamp|lampe (?:de |a )?(?:table|poser|bureau)|desk (?:lamp|light)|abat jour|liseuse/],
  ['wall', /applique|wall (?:lamp|light)|sconce|wandl|miroir|mirror/],
  ['spot', /\bspots?\b|downlight|encastre|recessed/],
  ['ceiling', /plafon|ceiling|lustre|suspension|pendant|chandelier|deckenl/],
];

/** À quoi ressemble une lampe, d'après son nom. */
export function lampShape(name: string): Shape | undefined {
  const s = normalizeName(name);
  return SHAPES.find(([, re]) => re.test(s))?.[0];
}

const shapeOf = (model: string): Shape => {
  const c = catalogItem(model);
  return model === SPOT ? 'spot' : c?.ceiling ? 'ceiling' : c?.wall !== undefined ? 'wall' : c?.top ? 'table' : 'floor';
};
const SPOT = 'q_Light_Small', STANDING = 'lampRoundFloor', TABLE = 'lampRoundTable', WALL = 'lampWall';

/** L'emprise d'un meuble contient-elle ce point ? */
function under(it: PlanItem, p: Pt): boolean {
  const [w, d] = it.size ?? SIZES[it.model] ?? [0.6, 0.6, 0.6], k = it.size ? 1 : it.scale ?? 1, a = (it.rotation * Math.PI) / 180;
  const x = (p.x - it.x) * Math.cos(a) + (p.y - it.y) * Math.sin(a), y = -(p.x - it.x) * Math.sin(a) + (p.y - it.y) * Math.cos(a);
  return Math.abs(x) <= (w * k) / 2 && Math.abs(y) <= (d * k) / 2;
}

/** Une lampe de plus dans cette pièce, là où elle a un sens. */
function newLamp(doc: PlanDoc, room: string, shape: Shape, items: PlanItem[], poly: Pt[]): PlanItem {
  const type = roomTypeOf(doc.rooms.find((r) => r.id === room)?.name);
  if (shape === 'table') {
    // Sur un chevet, un bureau, un buffet : un meuble dont le dessus est libre.
    const top = items.filter((it) => catalogItem(it.model)?.surface && !items.some((q) => q !== it && catalogItem(q.model)?.top && under(it, q)))
      .sort((a, b) => Number(!/nightstand|cabinetbed|desk|side/i.test(a.model)) - Number(!/nightstand|cabinetbed|desk|side/i.test(b.model)))[0];
    if (top) return { id: newId('i'), model: TABLE, x: top.x, y: top.y, rotation: top.rotation };
  }
  if (shape === 'floor' || shape === 'table' || shape === 'wall') {
    const it = placeOne(doc, room, shape === 'wall' ? WALL : STANDING);
    if (it) return it;
  }
  const hung = items.filter((it) => catalogItem(it.model)?.ceiling);
  if (!hung.length && shape !== 'spot') {
    const c = insidePoint(poly);
    return { id: newId('i'), model: ceilingLamp(type), x: round3(c.x), y: round3(c.y), rotation: 0 };
  }
  // Au plafond, loin de celles qui y sont déjà.
  const spots = spreadPoints(poly, hung.length + 4, 0.35);
  const far = (p: Pt) => Math.min(9, ...hung.map((q) => dist(p, q)));
  const best = [...spots].sort((a, b) => far(b) - far(a))[0] ?? insidePoint(poly);
  return { id: newId('i'), model: SPOT, x: round3(best.x), y: round3(best.y), rotation: 0 };
}

/** La pièce d'une lampe rangée nulle part dans Home Assistant, d'après son nom : « Plafonnier cuisine ». */
function fromName(light: HomeLight, rooms: { id: string; floor: number; name: string }[]): Place | undefined {
  const said = new Set([...words(light.name), ...words(light.entity.split('.')[1].replace(/_/g, ' '))]);
  const named = rooms.filter((r) => { const w = words(r.name); return w.length > 0 && w.every((x) => said.has(x)); }).sort((a, b) => words(b.name).length - words(a.name).length)[0];
  if (named) return { floor: named.floor, room: named.id, own: false };
  const type = roomTypeOf(light.name), same = type ? rooms.filter((r) => roomTypeOf(r.name) === type) : [];
  return same.length === 1 ? { floor: same[0].floor, room: same[0].id, own: false } : undefined;
}

export interface Lit { plan: PlanDoc; /** Lampes posées, et dans combien de pièces. */ placed: number; rooms: number; /** Celles dont on ignore la pièce. */ left: HomeLight[] }

/**
 * Pose les lampes de Home Assistant dans leur pièce : chacune prend la place
 * d'une lampe déjà dessinée qui lui ressemble, ou en ajoute une.
 */
export function placeLights(plan: PlanDoc, home: KnownHome): Lit {
  const views = floorViews(plan), places = matchAreas(plan, home.areas);
  const rooms = views.flatMap((v) => v.doc.rooms.map((r) => ({ id: r.id, name: r.name, floor: v.index })));
  const already = new Set(views.flatMap((v) => (v.doc.items ?? []).map((it) => it.entity)).filter(Boolean));
  const byRoom = new Map<string, { floor: number; lights: HomeLight[] }>(), left: HomeLight[] = [];
  for (const l of home.lights) {
    if (already.has(l.entity)) continue;
    const at = (l.area !== undefined && places.get(l.area)) || fromName(l, rooms);
    if (!at) { left.push(l); continue; }
    const list = byRoom.get(at.room) ?? { floor: at.floor, lights: [] };
    list.lights.push(l);
    byRoom.set(at.room, list);
  }
  let out = plan, placed = 0;
  for (const [room, { floor, lights }] of byRoom) {
    let doc = floorDoc(out, floor);
    const info = doc.rooms.find((r) => r.id === room)!;
    const face = faces(doc).filter((f) => pointInPolygon(info.seed, f.poly)).sort((a, b) => a.area - b.area)[0];
    if (!face) { left.push(...lights); continue; }
    const mine = itemsIn(doc, room);
    // Dehors, pas de plafond où accrocher une lampe.
    const sky = roomTypeOf(info.name) === 'terrace';
    const shape = (l: HomeLight): Shape | undefined => {
      const s = lampShape(l.name) ?? lampShape(l.entity.split('.')[1]);
      return sky && (!s || s === 'ceiling' || s === 'spot') ? 'wall' : s;
    };
    const link = (l: HomeLight, model: PlanItem) => {
      const lit = { ...model, entity: l.entity };
      const at = mine.findIndex((it) => it.id === model.id);
      if (at >= 0) mine[at] = lit; else mine.push(lit);
      const items = doc.items ?? [];
      doc = { ...doc, items: items.some((it) => it.id === model.id) ? items.map((it) => (it.id === model.id ? lit : it)) : [...items, lit] };
      placed++;
    };
    const free = (want?: Shape) => mine.find((it) => catalogItem(it.model)?.light && !it.entity && (!want || shapeOf(it.model) === want));
    for (const l of lights.filter(shape)) { const s = shape(l)!; link(l, free(s) ?? newLamp(doc, room, s, mine, face.poly)); }
    for (const l of lights.filter((q) => !shape(q))) {
      // Sans indice : le plafonnier d'abord, puis les lampes de la pièce, puis des spots.
      const hung = mine.some((it) => catalogItem(it.model)?.ceiling);
      link(l, free('ceiling') ?? (hung ? free() : undefined) ?? newLamp(doc, room, hung ? 'spot' : 'ceiling', mine, face.poly));
    }
    out = withFloorDoc(out, floor, doc);
  }
  return { plan: out, placed, rooms: byRoom.size, left };
}

/** Une lampe à mettre dans une pièce qu'on nomme : ce que demande un assistant. */
export interface AskedLight { entity: string; room: string; name?: string }

/**
 * Pose ou déplace des lampes dans les pièces demandées. Celles qui y sont déjà
 * ne bougent pas ; une lampe qui change de pièce laisse son luminaire, qui
 * n'est plus relié à rien. `left` : celles dont la pièce n'est pas sur le plan.
 */
export function lightsInRooms(plan: PlanDoc, asked: readonly AskedLight[]): Lit {
  const key = (room: string) => normalizeName(room);
  const areas = [...new Map(asked.map((l) => [key(l.room), l.room.trim()]))].filter(([id]) => id).map(([id, name]): HomeArea => ({ id, name }));
  const places = matchAreas(plan, areas);
  const left: HomeLight[] = [], move: HomeLight[] = [];
  let kept = 0, out = plan;
  for (const l of new Map(asked.map((q) => [q.entity, q])).values()) {
    const light: HomeLight = { entity: l.entity, name: l.name ?? l.entity, area: key(l.room) }, to = places.get(key(l.room));
    if (!to?.own) { left.push(light); continue; }
    const at = floorViews(out).flatMap((v) => (v.doc.items ?? []).filter((it) => it.entity === l.entity).map((it) => ({ it, floor: v.index, doc: v.doc })))[0];
    if (at) {
      if (at.floor === to.floor && itemsIn(at.doc, to.room).some((it) => it.id === at.it.id)) { kept++; continue; }
      const { entity: _e, ...bare } = at.it;
      out = withFloorDoc(out, at.floor, { ...at.doc, items: at.doc.items!.map((it) => (it.id === at.it.id ? bare : it)) });
    }
    move.push(light);
  }
  const lit = placeLights(out, { areas: areas.filter((a) => places.get(a.id)?.own), lights: move });
  return { plan: lit.plan, placed: lit.placed + kept, rooms: [...places.values()].filter((p) => p.own).length, left: [...left, ...lit.left] };
}
