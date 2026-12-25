/**
 * alive/spots.ts — quels meubles prennent vie, et avec quel appareil.
 *
 * La télé du plan s'allume avec la vraie, le tambour tourne avec le lave-linge,
 * le radiateur rougeoie quand il chauffe. Rien à régler : un appareil posé sur
 * un meuble, ou rangé dans la même pièce de Home Assistant, lui donne vie.
 *
 * Une règle : dans le doute, rien ne bouge. Une machine qui tourne à l'écran
 * doit tourner en vrai ; la prise d'un lave-linge, toujours allumée, ne le dit
 * pas, son capteur « en marche » ou sa consommation, oui.
 */
import type { PlanDoc, PlanItem } from '../plan/types';
import { dist, pointInPolygon, type Pt } from '../plan/geometry';
import { catalogItem } from '../plan/catalog';
import { planRooms } from '../plan/room-views';
import { normalizeName } from '../plan/rooms';

/** Ce qu'un meuble sait faire. */
export type Role = 'screen' | 'desk' | 'music' | 'wash' | 'dry' | 'heat' | 'fire' | 'steam' | 'blades' | 'tank';

const SHAPES: [RegExp, Role[]][] = [
  [/^television/, ['screen']], [/^(computerScreen|laptop)$/, ['desk']], [/^(speaker|speakerSmall|radio)$/, ['music']],
  [/^washer$|WashingMachine/, ['wash']], [/^dryer$/, ['dry']], [/^washerDryerStacked$/, ['wash', 'dry']],
  [/radiator/i, ['heat']], [/fireplace/i, ['fire']], [/coffeeMachine/i, ['steam']], [/^ceilingFan$/, ['blades']], [/aquarium/i, ['tank']],
];
export const rolesOf = (model: string): Role[] => (catalogItem(model) ? SHAPES.find(([m]) => m.test(model))?.[1] ?? [] : []);

export const ROLES: readonly Role[] = ['screen', 'desk', 'music', 'wash', 'dry', 'heat', 'fire', 'steam', 'blades', 'tank'];

/** Un robot aspirateur, ou une tondeuse. */
export const isRobot = (entity: string) => entity.startsWith('vacuum.') || entity.startsWith('lawn_mower.');

const NAMED: Record<Role, RegExp> = {
  screen: /\b(tv|tele|televis\w*|bravia|shield|chromecast|roku|kodi|plex|projecteur|projector|videoprojecteur)\b/,
  desk: /\b(pc|ordinateur|ordi|computer|desktop|laptop|macbook|imac|ecran|monitor|moniteur|workstation)\b/,
  music: /\b(enceintes?|speakers?|sonos|homepod|echo|nest|hi ?fi|radio|ampli\w*|receiver|soundbar|barre de son|platine)\b/,
  wash: /lave linge|machine a laver|washing machine|\bwasher\b/,
  dry: /seche linge|\bdryer\b|tumble/,
  heat: /radiateur|radiator|chauffage|heating|\bheater\b|thermostat|convecteur/,
  fire: /cheminee|\bpoele\b|fireplace|\binsert\b|wood stove/,
  steam: /\bcafe\b|cafetiere|coffee|espresso|expresso|nespresso|dolce gusto/,
  blades: /ventil|\bfan\b/,
  tank: /aquarium|fish tank/,
};

/** Un appareil, tel qu'on le connaît : `kind` est sa classe, `unit` son unité. */
export interface Thing { entity: string; name: string; kind?: string; unit?: string }

const said = (t: Thing) => normalizeName(`${t.name} ${t.entity.split('.')[1]}`);
/** « Dish washer » lave la vaisselle, « hair dryer » ne sèche pas le linge. */
const NOT: Partial<Record<Role, RegExp>> = { wash: /\bdish|vaisselle/, dry: /\bhair|cheveux|\bhand\b|\bmains\b/ };
const called = (role: Role, name: string) => NAMED[role].test(name) && !NOT[role]?.test(name);
const isWatts = (t: Thing) => /^k?w$/i.test(t.unit ?? '');

/** À quel point cet appareil dit ce que fait ce meuble : 0, il n'en dit rien ; 10, c'est lui. */
export function fits(role: Role, t: Thing): number {
  const d = t.entity.split('.')[0], name = said(t), named = called(role, name);
  if (d === 'media_player') {
    const sound = t.kind === 'speaker' || t.kind === 'receiver', tv = t.kind === 'tv' || (!sound && NAMED.screen.test(name));
    if (role === 'screen') return t.kind === 'tv' ? 10 : tv ? 9 : 0;
    return role === 'music' && !tv ? (sound || named ? 10 : 7) : 0;
  }
  if (role === 'blades' && d === 'fan') return /purif|hotte|\bhood\b|\bvmc\b|extract/.test(name) ? 0 : 10;
  if (role === 'heat' && d === 'climate') return /\bclim\w*|air con|\bac\b/.test(name) ? 0 : 10;
  if (!named) return 0;
  switch (d) {
    case 'binary_sensor': return !t.kind || ['running', 'power', 'heat', 'moving', 'vibration'].includes(t.kind) || (role === 'desk' && t.kind === 'connectivity') ? 9 : 0;
    case 'sensor': return isWatts(t) ? 7 : t.unit || t.kind ? 0 : 6;
    // Une prise n'est pas une machine : celle du lave-linge reste allumée toute l'année.
    case 'switch': return role === 'wash' || role === 'dry' ? 0 : role === 'screen' ? 3 : 8;
    case 'light': return role === 'tank' || role === 'fire' ? 7 : 0;
    case 'climate': return role === 'fire' ? 9 : 0;
    case 'device_tracker': return role === 'desk' ? 5 : 0;
    default: return 0;
  }
}

/** Peut-on le choisir à la main ? Plus large que `fits` : on sait ce que l'on branche. */
export function follows(role: Role, t: Thing): boolean {
  if (fits(role, t)) return true;
  const d = t.entity.split('.')[0];
  if (d === 'sensor') return isWatts(t) || (!t.unit && !t.kind);
  return ['binary_sensor', 'switch', 'input_boolean', 'light'].includes(d) || (d === 'media_player' && (role === 'screen' || role === 'music')) || (d === 'climate' && role === 'heat') || (d === 'fan' && role === 'blades');
}

/** Un chauffage qui ne passe pas par un radiateur. */
const NO_RADIATOR = /plancher|\bsol\b|floor|pompe a chaleur|heat pump|\bpac\b|chaudiere|boiler/;

/**
 * Les meubles dont cet appareil prouve l'existence : personne n'a de capteur
 * « lave-linge » sans lave-linge. Sa prise suffit, même toujours allumée.
 */
export function tells(t: Thing): Role[] {
  const d = t.entity.split('.')[0], name = said(t);
  if (d === 'media_player') return fits('screen', t) ? ['screen'] : [];
  if (d === 'climate') return called('fire', name) ? ['fire'] : fits('heat', t) && !NO_RADIATOR.test(name) ? ['heat'] : [];
  return d === 'switch' || d === 'binary_sensor' || d === 'sensor' ? (['wash', 'dry', 'fire', 'tank'] as const).filter((r) => called(r, name)) : [];
}

// ── Ce que fait l'appareil en ce moment ─────────────────────────────────────

export interface LiveState { state: string; attributes?: Record<string, unknown> }
export interface Activity {
  /** En marche. */
  on: boolean;
  /** Il s'y passe quelque chose : un film, de la musique. */
  busy: boolean;
  /** Sa vitesse ou sa force, de 0 à 1. */
  pace: number;
  /** L'image du film ou de l'album. */
  picture?: string;
}

/** Au-dessus, en watts, l'appareil travaille ; en dessous, il attend. */
const WORKS: Record<Role, number> = { screen: 20, desk: 15, music: 5, wash: 8, dry: 30, heat: 30, fire: 30, steam: 40, blades: 3, tank: 3 };
const RUNNING = /^(on|run\w*|active|in use|(main |pre )?wash\w*|rins\w*|spin\w*|dry\w*|tumbl\w*|heat\w*|brew\w*|en marche|en cours|lavage|rincage|essorage|sechage)$/;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const part = (v: number) => Math.min(1, Math.max(0, v));

/** `null` : on n'en sait rien. */
export function activity(role: Role, entity: string, s: LiveState | undefined): Activity | null {
  if (!s || s.state === 'unavailable' || s.state === 'unknown') return null;
  const d = entity.split('.')[0], a = s.attributes ?? {}, is = (on: boolean, pace = 0.6): Activity => ({ on, busy: on, pace });
  if (d === 'media_player') {
    const on = !['off', 'standby'].includes(s.state), busy = s.state === 'playing' || s.state === 'buffering' || (s.state === 'on' && role === 'screen');
    const pic = a.entity_picture;
    return { on: role === 'music' ? busy : on, busy, pace: num(a.volume_level) ?? 0.5, ...(typeof pic === 'string' && pic && s.state !== 'idle' ? { picture: pic } : {}) };
  }
  if (d === 'climate') {
    const now = num(a.current_temperature), want = num(a.temperature), short = now !== null && want !== null ? want - now : null;
    const on = typeof a.hvac_action === 'string' ? /heating$|^defrosting$/.test(a.hvac_action) : s.state !== 'off' && s.state !== 'cool' && s.state !== 'fan_only' && s.state !== 'dry' && (short === null ? s.state === 'heat' : short > 0.2);
    return is(on, short === null ? 0.7 : 0.5 + part(short / 3) / 2);
  }
  if (d === 'sensor') {
    const v = Number(s.state);
    if (s.state.trim() !== '' && Number.isFinite(v)) { const w = /^kw$/i.test(String(a.unit_of_measurement ?? '')) ? v * 1000 : v; return is(w > WORKS[role]); }
    return is(RUNNING.test(normalizeName(s.state)));
  }
  const on = s.state === 'on' || s.state === 'home';
  if (d === 'fan') return is(on, num(a.percentage) === null ? 0.6 : part(num(a.percentage)! / 100));
  return is(on, num(a.brightness) === null ? 0.6 : part(num(a.brightness)! / 255));
}

/** Une même télé a souvent plusieurs lecteurs : on suit celui qui joue. Pour le reste, le premier qui répond. */
export function leading(role: Role, entities: readonly string[], states: Record<string, LiveState | undefined>): { entity: string; does: Activity } | null {
  let best: { entity: string; does: Activity } | null = null;
  const worth = (a: Activity) => (a.on ? 1 : 0) + (a.busy ? 2 : 0) + (a.busy && a.picture ? 1 : 0);
  for (const e of entities) {
    const a = activity(role, e, states[e]);
    if (!a) continue;
    if (role !== 'screen' && role !== 'music') return { entity: e, does: a };
    if (!best || worth(a) > worth(best.does)) best = { entity: e, does: a };
  }
  return best;
}

export const living = (role: Role, entities: readonly string[], states: Record<string, LiveState | undefined>): Activity | null => leading(role, entities, states)?.does ?? null;

// ── À chaque meuble son appareil ────────────────────────────────────────────

/** Un appareil posé dans la maison. */
export interface LivePin extends Thing { floor: number; at: Pt }
/** Un appareil de Home Assistant qu'on n'a pas posé. `room` : sa pièce du plan ; `elsewhere` : il est rangé ailleurs. */
export interface LiveThing extends Thing { floor?: number; room?: string; elsewhere?: boolean }

export interface LiveSpot {
  key: string;
  role: Role;
  floor: number;
  /** Le meuble, ou rien : la musique monte alors de la pastille de l'enceinte. */
  item: PlanItem | null;
  at: Pt;
  /** Les appareils qui disent ce qu'il fait, le plus sûr d'abord. */
  entities: string[];
}

/** Posé dessus, ou tout comme. */
const ON = 0.8;

export function enliven(views: readonly { index: number; doc: PlanDoc }[], pins: readonly LivePin[], things: readonly LiveThing[] = []): LiveSpot[] {
  const spots: (LiveSpot & { room: string })[] = [], names = new Map<string, string>();
  const roomAt = new Map(views.map((v) => { const rooms = planRooms(v.doc); for (const r of rooms) names.set(` ${normalizeName(r.name)} `, `${v.index}:${r.id}`); return [v.index, rooms] as const; }));
  const where = (floor: number, p: Pt) => { const r = [...(roomAt.get(floor) ?? [])].reverse().find((q) => pointInPolygon(p, q.poly)); return r ? `${floor}:${r.id}` : ''; };
  for (const { index, doc } of views) for (const item of doc.items ?? []) for (const role of item.follows === '' ? [] : rolesOf(item.model)) {
    spots.push({ key: `${item.id}:${role}`, role, floor: index, item, at: { x: item.x, y: item.y }, entities: item.follows ? [item.follows] : [], room: where(index, item) });
  }

  const placed = new Set(pins.map((p) => p.entity)), chosen = new Set(spots.flatMap((s) => s.entities));
  const all: (LiveThing & { at?: Pt })[] = [
    ...pins.map((p) => ({ ...p, room: where(p.floor, p.at) })),
    ...things.filter((t) => !placed.has(t.entity)).map((t) => ({ ...t, room: t.room === undefined ? undefined : `${t.floor}:${t.room}` })),
  ].filter((t) => !chosen.has(t.entity));
  const only = (role: Role) => spots.filter((s) => s.role === role).length === 1;
  /** « Téléviseur salon » dit sa pièce dans son nom. */
  const told = (t: Thing) => { const s = ` ${said(t)} `; for (const [name, room] of names) if (name.length > 3 && s.includes(name)) return room; return ''; };
  const near = (s: (typeof spots)[number], t: (typeof all)[number]): number => {
    if (t.at) { if (t.floor !== s.floor) return 0; const d = dist(t.at, s.at); return d < ON ? 100 - d : t.room && t.room === s.room ? 60 - d : 0; }
    if (t.room !== undefined) return t.room === s.room ? 40 : 0;
    if (t.elsewhere) return 0;
    const room = told(t);
    return room ? (room === s.room ? 30 : 0) : only(s.role) ? 15 : 0;
  };
  const pairs = spots.filter((s) => !s.entities.length).flatMap((s) => all.flatMap((t) => { const fit = fits(s.role, t), place = fit && near(s, t); return place ? [{ s, t, fit, score: place + fit }] : []; }))
    .sort((a, b) => b.score - a.score);
  // Un appareil par meuble d'abord ; les suivants renforcent le leur (une télé et ses trois lecteurs).
  const used = new Set<string>(), kept = new Map<string, { entity: string; fit: number }[]>();
  for (const first of [true, false]) for (const { s, t, fit } of pairs) {
    const mine = kept.get(s.key) ?? [], id = `${s.role}|${t.entity}`;
    if (used.has(id) || (first && mine.length)) continue;
    used.add(id);
    kept.set(s.key, [...mine, { entity: t.entity, fit }]);
  }
  for (const s of spots) {
    const mine = kept.get(s.key)?.sort((a, b) => b.fit - a.fit);
    if (mine) s.entities = mine.filter((m) => m.fit >= mine[0].fit - 2).slice(0, 4).map((m) => m.entity);
  }
  // Une enceinte ou un chauffage sans meuble : leur pastille dit où ils sont.
  const busy = new Set(spots.flatMap((s) => s.entities));
  const bare = pins.flatMap((p): LiveSpot[] => {
    const role = busy.has(p.entity) ? null : p.entity.startsWith('media_player.') && fits('music', p) ? 'music' : p.entity.startsWith('climate.') && fits('heat', p) ? 'heat' : null;
    return role ? [{ key: `${p.entity}:${role}`, role, floor: p.floor, item: null, at: p.at, entities: [p.entity] }] : [];
  });
  // Un écran que rien n'allume reste là, éteint : un verre noir plutôt que le gris du modèle.
  return [...spots.filter((s) => s.entities.length || s.role === 'screen' || s.role === 'desk').map(({ room: _room, ...s }) => s), ...bare];
}
