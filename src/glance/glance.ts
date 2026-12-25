/**
 * glance/glance.ts — ce qui mérite un coup d'œil, et rien d'autre.
 *
 * Il pleut et une fenêtre est ouverte ; tout le monde est parti et le salon est
 * resté allumé ; une pile faiblit… Ce module ne regarde que des états : pas de
 * réglage, pas d'automatisation à écrire. Tout va bien : il ne dit rien.
 */
import { t, tn, getLang, type StringKey } from '../i18n';
import { feeds, reading } from '../layers/measures';
import { roomTypeOf, type RoomType } from '../plan/rooms';
import { andList, cellName, clock } from '../talk/answers';
import type { DoOrder, TalkHome, TalkThing } from '../talk/understand';

interface State { state: string; attributes?: Record<string, unknown>; last_changed?: string }

/** 4 : danger ; 3 : à faire maintenant ; 2 : à savoir ; 1 : quand tu auras un moment. */
export type Level = 1 | 2 | 3 | 4;
export interface Notice {
  /** Le même tant que rien n'a changé : masqué, il le reste. */
  id: string;
  level: Level;
  icon: string;
  text: string;
  detail: string;
  entities: string[];
  rooms: string[];
  /** Le geste qui règle la question. */
  fix?: { label: string; order: DoOrder };
  /** Ou l'heure à aller regarder, dans la journée qui vient. */
  see?: { label: string; hour: number };
}
/** La prochaine pluie, ou la prochaine neige, d'après les prévisions. */
export interface Coming { kind: 'rain' | 'snow'; from: number; entity: string }
export interface World { home: TalkHome; states: Record<string, State | undefined>; now: number; /** Les appareils posés dans la maison dessinée. */ placed: (entity: string) => boolean; hour: number; coming?: Coming | null }

export const LEVEL_INK: Record<Level, string> = { 4: '#ef4444', 3: '#f59e0b', 2: '#38bdf8', 1: '#94a3b8' };

const domain = (id: string) => id.split('.')[0];
const MINUTE = 60_000;
const WET = new Set(['rainy', 'pouring', 'lightning-rainy', 'snowy', 'snowy-rainy', 'hail']);
const DANGER: Record<string, StringKey> = { moisture: 'glanceLeak', smoke: 'glanceSmoke', gas: 'glanceGas', carbon_monoxide: 'glanceCo' };
const COLD_BOX = /frigo|refrig|congel|fridge|freezer/;
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function sinceText(ms: number): string {
  const m = Math.round(ms / MINUTE);
  return t('glanceSince').replace('{x}', m < 60 ? `${Math.max(1, m)} min` : m < 1440 ? `${Math.round(m / 60)} h` : tn('talkDay', Math.round(m / 1440)));
}

export function noticesOf(w: World): Notice[] {
  const { home, states, now } = w, out: Notice[] = [];
  const st = (x: TalkThing) => states[x.entity], is = (x: TalkThing, ...v: string[]) => v.includes(st(x)?.state ?? '');
  const age = (x: TalkThing) => { const at = Date.parse(st(x)?.last_changed ?? ''); return Number.isFinite(at) ? now - at : Infinity; };
  const roomOf = (x: TalkThing) => home.rooms.find((r) => r.key === x.room)?.name ?? '', roomsOf = (l: TalkThing[]) => [...new Set(l.map((x) => x.room).filter((r): r is string => !!r))];
  /** Où c'est ; sans pièce, le nom de l'appareil. */
  const where = (l: TalkThing[], more = (x: TalkThing) => '') => andList(l.map((x) => `${roomOf(x) || x.name}${more(x)}`), 3);
  const add = (kind: string, level: Level, icon: string, text: string, list: TalkThing[], detail = where(list), fix?: Notice['fix']) => { if (list.length) out.push({ id: `${kind}:${list.map((x) => x.entity).sort().join()}`, level, icon, text, detail, entities: list.map((x) => x.entity), rooms: roomsOf(list), fix }); };
  const act = (label: StringKey, how: DoOrder['act'], kind: DoOrder['kind'], list: TalkThing[]): Notice['fix'] => (list.length ? { label: t(label), order: { type: 'do', act: how, kind, entities: list.map((x) => x.entity), place: { rooms: [], floors: [], all: true } } } : undefined);

  // Un appareil sans pièce ni place dans la maison n'est peut-être pas ici : une voiture, un téléphone.
  const here = home.things.filter((x) => x.room !== null || w.placed(x.entity));
  const pinned = here.filter((x) => w.placed(x.entity)), lost = pinned.filter((x) => is(x, 'unavailable'));
  // Home Assistant démarre, ou le réseau est tombé : rien de ce qui suit n'aurait de sens.
  if (pinned.length > 4 && lost.length > pinned.length * 0.5) return [];

  for (const [cls, key] of Object.entries(DANGER)) add(cls, 4, cls === 'moisture' ? 'drop' : 'bell', t(key), here.filter((x) => x.cls === cls && domain(x.entity) === 'binary_sensor' && is(x, 'on')));
  add('alarm', 4, 'bell', t('glanceAlarm'), home.things.filter((x) => domain(x.entity) === 'alarm_control_panel' && is(x, 'triggered')), '');

  const box = (x: TalkThing) => COLD_BOX.test(plain(`${x.entity} ${x.name}`));
  const ways = here.filter((x) => feeds('open', x.entity, st(x), false) && !box(x)), open = ways.filter((x) => reading('open', x.entity, st(x)) === 1 && domain(x.entity) !== 'lock');
  const people = home.things.filter((x) => domain(x.entity) === 'person' && !is(x, 'unknown', 'unavailable', '')), away = people.length > 0 && people.every((x) => !is(x, 'home') && age(x) > 3 * MINUTE);
  const sky = home.things.find((x) => domain(x.entity) === 'weather' && WET.has(st(x)?.state ?? ''));
  const windows = open.filter((x) => x.cls === 'window'), garages = open.filter((x) => ['garage', 'gate', 'garage_door'].includes(x.cls ?? ''));

  if (sky && windows.length) add('rain', 3, 'drop', t(st(sky)!.state.startsWith('snow') ? 'glanceSnow' : 'glanceRain'), windows, undefined, act('talkCloseIt', 'close', 'cover', windows.filter((x) => domain(x.entity) === 'cover')));
  // Une averse dans les trois heures : c'est maintenant qu'on ferme. La neige, elle, se regarde venir.
  const next = !sky && w.coming && w.coming.from > now ? w.coming : null;
  if (next && next.from - now < 180 * MINUTE && windows.length) add('rainSoon', 2, next.kind === 'snow' ? 'snow' : 'rain', t(next.kind === 'snow' ? 'glanceSnowSoon' : 'glanceRainSoon').replace('{x}', clock(next.from)), windows, undefined, act('talkCloseIt', 'close', 'cover', windows.filter((x) => domain(x.entity) === 'cover')));
  else if (next?.kind === 'snow') out.push({ id: `snowComing:${new Date(next.from).toDateString()}`, level: 1, icon: 'snow', text: t('glanceSnowComing'), detail: t('glanceAround').replace('{x}', clock(next.from)), entities: [next.entity], rooms: [], see: { label: t('glanceSee'), hour: new Date(next.from).getHours() + 1 } });
  if (away) {
    const lit = here.filter((x) => domain(x.entity) === 'light' && is(x, 'on') && age(x) > 3 * MINUTE), unlocked = ways.filter((x) => domain(x.entity) === 'lock' && is(x, 'unlocked'));
    add('awayOpen', 3, 'door', t('glanceAwayOpen'), [...open, ...unlocked], undefined, act('talkCloseIt', 'close', 'garage', garages.filter((x) => domain(x.entity) === 'cover')) ?? act('glanceLock', 'lock', 'lock', unlocked));
    add('awayLit', 3, 'bulb', t('glanceAwayLit'), lit, undefined, act('talkOffIt', 'off', 'light', lit));
  } else {
    add('garage', 2, 'door', t('glanceGarage'), garages.filter((x) => age(x) > 20 * MINUTE), undefined, act('talkCloseIt', 'close', 'garage', garages.filter((x) => domain(x.entity) === 'cover')));
    const loose = w.hour >= 23 || w.hour < 6 ? ways.filter((x) => domain(x.entity) === 'lock' && is(x, 'unlocked')) : [];
    add('unlocked', 2, 'lock', t('glanceUnlocked'), loose, undefined, act('glanceLock', 'lock', 'lock', loose));
  }
  const ajar = here.filter((x) => box(x) && x.cls === 'door' && is(x, 'on') && age(x) > 3 * MINUTE);
  add('fridge', 3, 'snow', t('glanceFridge'), ajar, ajar.map((x) => sinceText(age(x))).join());

  const heating = here.filter((x) => domain(x.entity) === 'climate' && (st(x)?.attributes?.hvac_action ? st(x)!.attributes!.hvac_action === 'heating' : is(x, 'heat')));
  add('heatLoss', 2, 'temp', t('glanceHeatLoss'), heating.filter((h) => h.room && windows.some((x) => x.room === h.room && age(x) > 5 * MINUTE)));

  const n = (v: number) => new Intl.NumberFormat(getLang(), { maximumFractionDigits: 0 }).format(v);
  const level = (layer: 'air' | 'damp' | 'heat', bad: (v: number, x: TalkThing) => boolean) => here.filter((x) => { if (!x.room || !feeds(layer, x.entity, st(x), false)) return false; const v = reading(layer, x.entity, st(x)); return v !== null && bad(v, x); });
  const val = (layer: 'air' | 'damp' | 'heat', unit: string) => (x: TalkThing) => ` ${n(reading(layer, x.entity, st(x))!)}${unit}`;
  const type = (x: TalkThing) => roomTypeOf(roomOf(x)), wet = (x: TalkThing) => (['storage', 'garage', 'terrace', 'bathroom', 'laundry'] as (RoomType | undefined)[]).includes(type(x));
  const frozen = level('heat', (v, x) => v < 4 && type(x) !== 'terrace'), damp = level('damp', (v, x) => v >= (wet(x) ? 88 : 72)), stale = level('air', (v) => v >= 1200);
  add('air', 2, 'wind', t('glanceAir'), stale, where(stale, val('air', ' ppm')));
  add('frost', 3, 'snow', t('glanceFrost'), frozen, where(frozen, val('heat', '°')));
  add('damp', 1, 'drop', t('glanceDamp'), damp, where(damp, val('damp', ' %')));

  const low = here.filter((x) => x.cls === 'battery' && (domain(x.entity) === 'sensor' ? Number(st(x)?.state) <= 15 && st(x)?.state !== '' : is(x, 'on')));
  add('battery', 1, 'plug', tn('glanceBattery', low.length), low, andList(low.map((x) => `${cellName(x.name)}${domain(x.entity) === 'sensor' ? ` ${n(Number(st(x)!.state))} %` : ''}`), 3));
  // Une ampoule ou une télé coupée à l'interrupteur ne répond plus non plus : ce n'est pas une panne.
  const gone = lost.filter((x) => ['sensor', 'binary_sensor', 'cover', 'lock', 'climate', 'valve'].includes(domain(x.entity)) && age(x) > 10 * MINUTE);
  add('gone', 1, 'help', tn('glanceGone', gone.length), gone, andList(gone.map((x) => x.name), 3));
  return out.sort((a, b) => b.level - a.level);
}

// ── Ce qu'on a choisi de ne plus voir ───────────────────────────────────────

const HIDDEN = 'owlnest_glance_hidden';
type Hidden = Record<string, number>;
const read = (): Hidden => { try { return JSON.parse(localStorage.getItem(HIDDEN) ?? '{}') as Hidden; } catch { return {}; } };

/** Masqué jusqu'à ce que la situation change, une semaine au plus. */
export function hide(id: string, now = Date.now()) {
  const all = Object.fromEntries(Object.entries({ ...read(), [id]: now }).filter(([, at]) => now - at < 7 * 86_400_000).slice(-60));
  try { localStorage.setItem(HIDDEN, JSON.stringify(all)); } catch { /* stockage bloqué */ }
}
export function shown(list: Notice[], now = Date.now()): Notice[] {
  const gone = read();
  return list.filter((x) => x.level === 4 || !(now - (gone[x.id] ?? 0) < 7 * 86_400_000));
}
