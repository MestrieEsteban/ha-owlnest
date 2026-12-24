/**
 * shades/spots.ts — quel volet, store ou rideau habille quelle fenêtre.
 *
 * Rien à régler : un volet posé dans une pièce habille la fenêtre la plus
 * proche. Le plan peut aussi le dire lui-même (`cover` d'une ouverture) : un
 * moteur pour trois fenêtres, ou une fenêtre qui n'a rien.
 */
import type { PlanDoc, PlanOpening } from '../plan/types';
import { type Pt, add, dot, mul, norm, perp, pointInPolygon, sub } from '../plan/geometry';
import { faces, isBoundary, openingFits, thicknessOf, wallEnds } from '../plan/graph';
import { covered } from '../plan/house';

/** Volet roulant, store à lames, store en toile, rideaux, store banne. */
export type ShadeKind = 'shutter' | 'blind' | 'shade' | 'curtain' | 'awning';

/** Un volet de Home Assistant, posé sur le plan. */
export interface CoverPin { entity: string; kind: ShadeKind; at: Pt }
export interface ShadeSpot { entity: string; kind: ShadeKind; opening: string }

const KINDS: Record<string, ShadeKind | null> = {
  shutter: 'shutter', blind: 'blind', shade: 'shade', curtain: 'curtain', awning: 'awning',
  // Ceux-là ouvrent un passage : ce sont des ouvrants, pas des habillages.
  garage: null, door: null, gate: null, window: null, damper: null,
};

/** Ce qui descend devant la fenêtre. Sans classe dans Home Assistant, le nom le dit ; sinon, un volet roulant. */
export function shadeKind(entity: string, deviceClass?: string, name = ''): ShadeKind | null {
  if (!entity.startsWith('cover.')) return null;
  if (deviceClass && deviceClass in KINDS) return KINDS[deviceClass];
  const said = `${name} ${entity.slice(6)}`.toLowerCase();
  if (/garage|portail|portillon|\bgate\b|\bporte\b|\bdoor\b/.test(said)) return null;
  if (/banne|awning|pergola/.test(said)) return 'awning';
  if (/rideau|curtain|voilage/.test(said)) return 'curtain';
  if (/\bstore|blind/.test(said)) return 'shade';
  return 'shutter';
}

/** De combien une fenêtre est couverte, de 0 à 1 ; `null` quand la maison ne le dit pas. */
export function coverage(state: { state: string; attributes?: Record<string, unknown> } | undefined, kind: ShadeKind): number | null {
  if (!state || state.state === 'unavailable') return null;
  const pos = state.attributes?.current_position;
  const open = typeof pos === 'number' && Number.isFinite(pos) ? Math.min(1, Math.max(0, pos / 100))
    : state.state === 'open' || state.state === 'opening' ? 1 : state.state === 'closed' || state.state === 'closing' ? 0 : null;
  // Un store banne ouvert est déployé : il fait de l'ombre.
  return open === null ? null : kind === 'awning' ? open : 1 - open;
}

/** Une ouverture de façade, vue de dessus. */
export interface Facade {
  o: PlanOpening;
  /** Le numéro de son mur. */
  wall: number;
  mid: Pt;
  dir: Pt;
  /** Vers dehors. */
  out: Pt;
  half: number;
  /** Longueur du mur de part et d'autre du milieu, le long de `dir`. */
  before: number;
  after: number;
}

/** Les ouvertures d'un niveau qui donnent dehors : une pièce couverte d'un côté, rien de l'autre. */
export function facadesOf(doc: PlanDoc): Facade[] {
  const rooms = covered(doc), indoor = (p: Pt) => rooms.some((r) => pointInPolygon(p, r));
  return doc.openings.flatMap((o): Facade[] => {
    const wall = doc.walls.findIndex((w) => w.id === o.wall), w = doc.walls[wall];
    if (!w || o.kind === 'passage' || isBoundary(doc, w) || !openingFits(doc, o)) return [];
    const [a, b] = wallEnds(doc, w), dir = norm(sub(b, a)), n = perp(dir), half = thicknessOf(doc, w) / 2, mid = add(a, mul(dir, o.offset));
    const front = indoor(add(mid, mul(n, half + 0.1))), back = indoor(sub(mid, mul(n, half + 0.1)));
    if (front === back) return [];
    return [{ o, wall, mid, dir, out: front ? mul(n, -1) : n, half, before: o.offset, after: Math.hypot(b.x - a.x, b.y - a.y) - o.offset }];
  });
}

/** Au-delà, un volet posé dehors ne parle plus de cette fenêtre. */
const REACH = 1.5;

/** Ce qui habille chaque fenêtre d'un niveau. `kindOf` : ce qu'est un volet de Home Assistant que le plan nomme. */
export function dress(doc: PlanDoc, pins: readonly CoverPin[], kindOf: (entity: string) => ShadeKind | null): ShadeSpot[] {
  const walls = facadesOf(doc), out: ShadeSpot[] = [], said = new Set<string>();
  for (const { o } of walls) {
    if (!o.cover) continue;
    const kind = kindOf(o.cover);
    said.add(o.cover);
    if (kind) out.push({ entity: o.cover, kind, opening: o.id });
  }
  const rooms = faces(doc).map((f) => f.poly), taken = new Set<string>(), placed = new Set<string>();
  const pairs = pins.filter((p) => !said.has(p.entity)).flatMap((p) => {
    const room = rooms.find((r) => pointInPolygon(p.at, r));
    return walls.flatMap((f) => {
      // Le plan a déjà répondu pour cette fenêtre.
      if (f.o.cover !== undefined) return [];
      const d = sub(p.at, f.mid), along = Math.max(0, Math.abs(dot(d, f.dir)) - f.o.width / 2), far = Math.hypot(along, dot(d, f.out));
      const mine = !!room && pointInPolygon(sub(f.mid, mul(f.out, f.half + 0.1)), room);
      if (room ? !mine : far > REACH) return [];
      // Une porte pleine peut avoir un volet, mais une vitre passe avant elle.
      return [{ p, f, cost: far + (f.o.kind === 'door' && f.o.style !== 'glazed' ? (far > 0.8 ? 100 : 0.8) : 0) }];
    });
  }).filter((x) => x.cost < 100).sort((x, y) => x.cost - y.cost);
  for (const { p, f } of pairs) {
    // Deux moteurs sur la même fenêtre : un volet dehors et un rideau dedans, jamais deux volets.
    const spot = `${f.o.id}:${p.kind}`;
    if (placed.has(p.entity) || taken.has(spot)) continue;
    placed.add(p.entity);
    taken.add(spot);
    out.push({ entity: p.entity, kind: p.kind, opening: f.o.id });
  }
  return out;
}
