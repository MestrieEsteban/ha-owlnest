/**
 * talk/answers.ts — ce que la maison répond, à partir de ce qu'elle sait déjà.
 */
import { t, tn, getLang, type StringKey } from '../i18n';
import { feeds, type LayerId } from '../layers/measures';
import type { AskOrder, DoOrder, Kind, Order, Place, TalkHome, TalkThing } from './understand';

interface State { state: string; attributes?: Record<string, unknown>; last_changed?: string }

/** Ce qu'une vue mesure : la valeur de chaque pièce, et comment l'écrire. */
export interface Measure { values: Map<string, number>; outside: number | null; show: (v: number) => string; ink: (v: number) => string }

export interface Source {
  home: TalkHome;
  states: Record<string, State | undefined>;
  measure: (layer: LayerId) => Measure;
  /** Un état, en clair : « Ouvert », « 21,3 °C ». */
  text: (entity: string) => string;
  weather: () => { text: string; entity: string } | null;
  /** Ce qui mérite un coup d'œil en ce moment (voir glance/glance.ts). */
  news: () => { text: string; detail: string; entities: string[]; rooms: string[]; fix?: { label: string; order: DoOrder } }[];
}

export interface Tag { room: string; text: string; ink: string }
export interface Answer {
  text: string;
  detail?: string;
  /** Ce que la maison fait voir pendant qu'elle répond. */
  entities: string[];
  rooms: string[];
  tags?: Tag[];
  /** Ce qu'on a souvent envie de faire ensuite. */
  offer?: { label: string; order: Order }[];
}

const domain = (id: string) => id.split('.')[0];
const NOWHERE: Place = { rooms: [], floors: [], all: false };
const OPEN = new Set(['on', 'open', 'opening', 'unlocked']);

export const andList = (names: string[], most = 3): string => {
  const list = [...new Set(names)];
  for (let i = 0; i < list.length; i++) list[i] = list[i].replace(/_/g, ' ');
  if (list.length > most) return `${list.slice(0, most).join(', ')} +${list.length - most}`;
  return list.length < 2 ? list[0] ?? '' : `${list.slice(0, -1).join(', ')} ${t('autoAnd')} ${list[list.length - 1]}`;
};

const within = (x: TalkThing, p: Place) => p.all || (!p.rooms.length && !p.floors.length) || (x.room !== null && p.rooms.includes(x.room)) || (x.floor !== null && p.floors.includes(x.floor));
const roomIn = (key: string, p: Place, home: TalkHome) => p.all || (!p.rooms.length && !p.floors.length) || p.rooms.includes(key) || p.floors.includes(home.rooms.find((r) => r.key === key)?.floor ?? -99);
const roomName = (home: TalkHome, key: string) => home.rooms.find((r) => r.key === key)?.name ?? '';
export const placeText = (p: Place, home: TalkHome) => andList([...p.rooms.map((k) => roomName(home, k)), ...p.floors.map((f) => home.floors.find((x) => x.index === f)?.name ?? '')].filter(Boolean));

export function agoText(from: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - from) / 60_000));
  if (m < 1) return t('talkJustNow');
  return t('layerAgo').replace('{x}', m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : tn('talkDay', Math.round(m / 1440)));
}

const roomsOf = (list: TalkThing[]) => [...new Set(list.map((x) => x.room).filter((r): r is string => !!r))];

export function answer(o: AskOrder, src: Source): Answer {
  const { home, states } = src, place = placeText(o.place, home), named = o.entities.map((id) => home.things.find((x) => x.entity === id)).filter((x): x is TalkThing => !!x);
  const things = home.things.filter((x) => within(x, o.place));
  switch (o.about) {
    case 'heat': case 'damp': case 'air': case 'power': {
      const m = src.measure(o.about), here = [...m.values].filter(([k]) => roomIn(k, o.place, home)).sort((a, b) => b[1] - a[1]);
      const tags = here.map(([room, v]) => ({ room, text: m.show(v), ink: m.ink(v) })), out = m.outside === null ? '' : `${t('layerOutside')} ${m.show(m.outside)}`;
      if (!here.length) return { text: place ? t('talkNoSensor').replace('{x}', place) : out || t('talkNoSensors'), entities: [], rooms: o.place.rooms };
      const offer = [{ label: t('talkSeeLayer'), order: { type: 'see', what: o.about, place: NOWHERE } as Order }];
      if (o.about === 'power') {
        const total = here.reduce((s, [, v]) => s + v, 0), top = here.filter(([, v]) => v >= 1).slice(0, 3);
        return { text: m.show(total), detail: top.length ? t('layerMostly').replace('{x}', andList(top.map(([k, v]) => `${roomName(home, k)} (${m.show(v)})`))) : place, entities: [], rooms: top.map(([k]) => k), tags, offer };
      }
      if (here.length === 1) return { text: m.show(here[0][1]), detail: [roomName(home, here[0][0]), place ? '' : out].filter(Boolean).join(' · '), entities: [], rooms: [here[0][0]], tags, offer };
      return { text: `${m.show(here[here.length - 1][1])} ${t('talkTo')} ${m.show(here[0][1])}`, detail: [...here.slice(0, 4).map(([k, v]) => `${roomName(home, k)} ${m.show(v)}`), out].filter(Boolean).join(' · '), entities: [], rooms: here.map(([k]) => k), tags, offer };
    }
    case 'lights': {
      const on = things.filter((x) => domain(x.entity) === 'light' && states[x.entity]?.state === 'on');
      if (!on.length) return { text: t('talkLightsNone'), detail: place, entities: [], rooms: o.place.rooms };
      const off: DoOrder = { type: 'do', act: 'off', kind: 'light', entities: on.map((x) => x.entity), place: o.place };
      return { text: tn('talkLightsOn', on.length), detail: andList(on.map((x) => x.name), 4), entities: on.map((x) => x.entity), rooms: roomsOf(on), offer: [{ label: t(on.length > 1 ? 'talkAllOff' : 'talkOffIt'), order: off }] };
    }
    case 'open': {
      const kinds: Kind[] = o.kind === 'cover' ? ['cover'] : ['door', 'window', 'lock'];
      const all = things.filter((x) => (kinds[0] === 'cover' ? domain(x.entity) === 'cover' && !feeds('open', x.entity, states[x.entity] as State, false)
        : feeds('open', x.entity, states[x.entity] as State, false) && (o.kind !== 'window' || x.cls === 'window') && (o.kind !== 'garage' || ['garage', 'gate', 'garage_door'].includes(x.cls ?? '')) && (o.kind !== 'door' || x.cls !== 'window')));
      if (!all.length) return { text: t('talkNoOpenings'), detail: place, entities: [], rooms: o.place.rooms };
      const open = all.filter((x) => OPEN.has(states[x.entity]?.state ?? ''));
      const close = open.filter((x) => domain(x.entity) === 'cover' || domain(x.entity) === 'lock');
      const shut = open.filter((x) => domain(x.entity) === 'cover');
      return open.length
        ? { text: tn(o.kind === 'cover' ? 'talkShuttersOpen' : 'talkOpenings', open.length), detail: andList(open.map((x) => x.name), 4), entities: open.map((x) => x.entity), rooms: roomsOf(open), ...(shut.length && close.length ? { offer: [{ label: t('talkCloseIt'), order: { type: 'do', act: 'close', kind: 'cover', entities: shut.map((x) => x.entity), place: o.place } as Order }] } : {}) }
        : { text: t('layerAllShut'), detail: place, entities: all.slice(0, 12).map((x) => x.entity), rooms: [] };
    }
    case 'who': {
      const known = (x: TalkThing) => !['unknown', 'unavailable', ''].includes(states[x.entity]?.state ?? '');
      const people = (named.length ? named : home.things.filter((x) => domain(x.entity) === 'person')).filter(known), home2 = people.filter((x) => states[x.entity]?.state === 'home');
      if (!people.length) return { text: t('talkWhoUnknown'), entities: [], rooms: [] };
      if (named.length === 1) {
        const s = states[people[0].entity]!.state;
        return { text: s === 'home' ? t('talkAtHome').replace('{x}', people[0].name) : s === 'not_home' ? t('talkAway').replace('{x}', people[0].name) : `${people[0].name} : ${s}`, entities: [people[0].entity], rooms: [] };
      }
      return { text: home2.length ? andList(home2.map((x) => x.name), 5) : t('talkNobodyHome'), detail: home2.length < people.length && home2.length ? t('talkOut').replace('{x}', andList(people.filter((x) => !home2.includes(x)).map((x) => x.name))) : undefined, entities: home2.map((x) => x.entity), rooms: [] };
    }
    case 'weather': { const w = src.weather(); return w ? { text: w.text, entities: [w.entity], rooms: [] } : { text: t('talkNoWeather'), entities: [], rooms: [] }; }
    case 'news': {
      const [first, ...more] = src.news();
      if (!first) return { text: t('glanceFine'), entities: [], rooms: [] };
      return { text: first.text, detail: [first.detail, ...more.map((n) => n.text)].filter(Boolean).join(' · '), entities: first.entities, rooms: first.rooms, offer: [first, ...more].flatMap((n) => (n.fix ? [n.fix] : [])).slice(0, 3) };
    }
    case 'battery': {
      const all = home.things.filter((x) => x.cls === 'battery' && domain(x.entity) === 'sensor').map((x) => ({ x, v: Number(states[x.entity]?.state) })).filter((y) => Number.isFinite(y.v)).sort((a, b) => a.v - b.v);
      if (!all.length) return { text: t('talkNoBattery'), entities: [], rooms: [] };
      const low = all.filter((y) => y.v <= 20), say = (y: { x: TalkThing; v: number }) => `${y.x.name.replace(/\s*(batterie|battery)\s*/i, ' ').trim()} ${Math.round(y.v)} %`;
      return low.length ? { text: tn('talkBatteriesLow', low.length), detail: andList(low.map(say), 4), entities: low.map((y) => y.x.entity), rooms: roomsOf(low.map((y) => y.x)) } : { text: t('talkBatteriesFine'), detail: t('talkLowest').replace('{x}', say(all[0])), entities: [all[0].x.entity], rooms: [] };
    }
    case 'state': {
      const say = (x: TalkThing) => { const s = states[x.entity], at = Date.parse(s?.last_changed ?? ''); return { now: src.text(x.entity), since: Number.isFinite(at) ? agoText(at) : '' }; };
      if (named.length === 1) { const s = say(named[0]); return { text: `${named[0].name} : ${s.now.toLocaleLowerCase(getLang())}`, detail: s.since ? t('talkSince').replace('{x}', s.since) : undefined, entities: [named[0].entity], rooms: roomsOf(named) }; }
      return { text: named.slice(0, 3).map((x) => `${x.name} : ${say(x).now.toLocaleLowerCase(getLang())}`).join(' · '), entities: named.map((x) => x.entity), rooms: roomsOf(named) };
    }
  }
}

/** Ce qui vient d'être fait : « C'est éteint. 3 lampes, Salon ». */
export function told(o: DoOrder, home: TalkHome, already: boolean): Answer {
  const list = o.entities.map((id) => home.things.find((x) => x.entity === id)).filter((x): x is TalkThing => !!x);
  const n = (v: number) => new Intl.NumberFormat(getLang(), { maximumFractionDigits: 1 }).format(v), hot = list.some((x) => ['climate', 'water_heater'].includes(domain(x.entity)));
  const key: Partial<Record<DoOrder['act'], StringKey>> = { on: 'talkOn', off: 'talkOff', open: 'talkOpened', close: 'talkClosed', lock: 'talkLocked', unlock: 'talkUnlocked', up: 'talkUp', down: 'talkDown', play: 'talkPlay', pause: 'talkPause', mute: 'talkMute', start: 'talkStart', dock: 'talkDock' };
  const text = already ? t('talkAlready') : o.act === 'set' ? (o.value !== undefined ? t('talkSet').replace('{x}', hot ? `${n(o.value)}°` : `${n(o.value)} %`) : t('talkColored')) : t(key[o.act]!);
  const kinds: [string, 'talkLights' | 'talkShutters'][] = [['light', 'talkLights'], ['cover', 'talkShutters']], same = kinds.find(([d]) => list.every((x) => domain(x.entity) === d));
  const where = placeText(o.place, home), what = list.length > 2 && same ? tn(same[1], list.length) : andList(list.map((x) => x.name));
  return { text, detail: [what, list.length > 2 ? where || (o.place.all ? t('uiRoomsHome') : '') : ''].filter(Boolean).join(' · '), entities: o.entities, rooms: roomsOf(list) };
}

const THE: [RegExp, string][] = [
  [/^(?:[aeiouhéèêâî])/i, 'l’'],
  [/^(?:salon|bureau|garage|couloir|grenier|dressing|cellier|jardin|balcon|séjour|palier|placard|sous-sol|studio)/i, 'le '],
  [/^(?:chambre|cuisine|salle|cave|buanderie|terrasse|véranda|mezzanine|piscine|lingerie|cour)/i, 'la '],
];
/** « le salon », « la cuisine », « the kitchen » ; un nom qu'on ne sait pas accorder reste tel quel. */
export function theRoom(name: string): string {
  const low = name.charAt(0).toLocaleLowerCase(getLang()) + name.slice(1);
  if (getLang() === 'en') return `the ${low}`;
  const the = THE.find(([r]) => r.test(name));
  return the ? the[1] + low : name;
}

/** Quelques phrases à essayer, avec les mots de cette maison. Elles changent d'une fois à l'autre. */
export function examples(home: TalkHome, layers: LayerId[], turn = 0): string[] {
  const has = (d: string) => home.things.some((x) => domain(x.entity) === d), first: string[] = [], out: string[] = [];
  const lit = home.things.filter((x) => domain(x.entity) === 'light' && x.on), rooms = home.rooms.filter((r) => r.floor !== null), pick = home.rooms.find((r) => r.key === home.here) ?? rooms[1] ?? rooms[0];
  if (lit.length) first.push(t('talkTryOff')); else if (has('light')) first.push(t('talkTryLights'));
  if (layers.includes('heat')) first.push(t('talkTryHeat'));
  if (has('cover')) out.push(t('talkTryShutters'));
  if (layers.includes('open')) out.push(t('talkTryOpen'));
  if (pick) out.push(t('talkTryShow').replace('{x}', theRoom(pick.name)));
  out.push(t('talkTryReplay'));
  if (pick && home.things.some((x) => domain(x.entity) === 'light' && x.room === pick.key)) out.push(t('talkTryMood').replace('{x}', theRoom(pick.name)));
  const from = (turn * 2) % out.length;
  return [...first, ...out.slice(from), ...out.slice(0, from)].slice(0, 4);
}
