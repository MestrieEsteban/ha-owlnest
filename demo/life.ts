/**
 * life.ts — la vie de la maison de démonstration.
 *
 * Deux parents et deux enfants y habitent. Un vrai Home Assistant aurait gardé
 * leurs derniers jours : les lampes, les portes, les pas, la chaleur, la météo.
 * Ici, on les tire d'un emploi du temps. Chaque jour a ses petits décalages,
 * toujours les mêmes pour une date donnée : hier ne change pas d'une visite à
 * l'autre.
 */

import type { HassState } from '../src/types';
import { sunAt } from '../src/replay/sun';

/** La maison est à Paris : le soleil s'y lève et s'y couche pour de vrai. */
export const PLACE = { latitude: 48.86, longitude: 2.35 };

const HOUR = 3_600_000;
type Span = [from: number, to: number];
type Curve = [hour: number, value: number][];

/** Un hasard qui ne change pas, entre 0 et 1. */
function dice(day: number, word: string): number {
  let h = 2166136261 ^ day;
  for (const c of word) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const midnight = (at: number, days = 0) => { const d = new Date(at); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime(); };
const dayNumber = (start: number) => Math.round(start / 86_400_000);

/** L'heure où il fait presque nuit, ce jour-là. */
function duskOf(start: number): number {
  for (let h = 14; h < 23.5; h += 0.1) if (sunAt(start + h * HOUR, PLACE.latitude, PLACE.longitude).elevation < -1) return h;
  return 23.5;
}

/** Le prochain passage du soleil par l'horizon : `down`, il se couche ; sinon, il se lève. */
export function nextSun(now: number, down: boolean): string {
  const up = (at: number) => sunAt(at, PLACE.latitude, PLACE.longitude).elevation > -0.8;
  for (let at = now, was = up(now); at < now + 2 * 86_400_000; at += 60_000) { const is = up(at); if (is !== was && is !== down) return new Date(at).toISOString(); was = is; }
  return new Date(now).toISOString();
}

// ── L'emploi du temps ─────────────────────────────────────────────────────

/** Ce qui est allumé, ouvert ou occupé ce jour-là, en heures. */
function dayPlan(start: number): Map<string, Span[]> {
  const n = dayNumber(start), free = [0, 6].includes(new Date(start).getDay());
  const about = (hour: number, word: string, spread = 0.12) => hour + (dice(n, word) - 0.5) * 2 * spread;
  const out = new Map<string, Span[]>(), dusk = duskOf(start);
  const on = (id: string, ...spans: Span[]) => { out.set(id, [...(out.get(id) ?? []), ...spans.filter(([a, b]) => b > a)]); };
  const pass = (room: string, at: number) => on(`binary_sensor.${room}_motion`, [at, at + 0.02]);
  /** Quelqu'un reste là : son détecteur le voit par moments. */
  const stay = (room: string, from: number, to: number) => { for (let t = from, i = 0; t < to; i++) { const long = 0.05 + dice(n, `${room}${from}${i}`) * 0.12; on(`binary_sensor.${room}_motion`, [t, Math.min(to, t + long)]); t += long + 0.03 + dice(n, `${i}${room}`) * 0.1; } };
  const door = (at: number) => { on('binary_sensor.front_door', [at, at + 0.02]); on('light.entrance', [at - 0.04, at + 0.09]); stay('entrance', at - 0.05, at + 0.05); pass('hallway', at + 0.07); };
  const wash = (from: number, to: number) => { on('light.bathroom', [from, to]); stay('bathroom', from, to); pass('hallway', from - 0.02); };

  // Une nuit sur deux, quelqu'un se lève.
  if (dice(n, 'night') > 0.5) { const t = about(2.6, 'night2', 0.8); wash(t, t + 0.07); pass('hallway', t + 0.09); }

  const up = about(free ? 8.6 : 6.75, 'up');
  on('light.bedside', [up, up + 0.25]);
  wash(up + 0.15, up + 0.55);
  on('light.kitchen', [up + 0.45, up + (free ? 1.9 : 1.2)]);
  stay('kitchen', up + 0.45, up + (free ? 1.9 : 1.2));
  on('switch.coffee_machine', [up + 0.5, up + 0.58]);
  on('media_player.kitchen_speaker', [up + 0.45, up + 1.15], [18.9, 19.6]);
  on('light.bedroom_3', [up + 0.4, up + 1]);
  on('light.bedside_2', [up + 0.45, up + 1.05]);
  on('binary_sensor.bedroom_window', [up + 1.3, up + 1.75]);

  if (free) {
    const out1 = about(10.9, 'out'), in1 = about(12.4, 'in');
    door(out1);
    door(in1);
    on('vacuum.robot', [out1 + 0.1, in1 - 0.2]);
    on('person.emma', [0, out1], [in1, 24]);
    on('person.leo', [0, out1], [in1, 24]);
    on('light.kitchen', [12.6, 14.1]);
    stay('kitchen', 12.6, 13.3);
    stay('living', 13.3, 14.6);
    on('media_player.tv', [about(14.8, 'film'), 16.7]);
    stay('living', 14.8, 16.7);
    on('switch.coffee_machine', [16.8, 16.88]);
    door(about(17.3, 'friends'));
  } else {
    const gone = about(8.1, 'gone', 0.08), back = about(16.9, 'back');
    door(gone);
    door(back);
    // Le robot passe quand la maison est calme.
    on('vacuum.robot', [gone + 1.2, gone + 2.1]);
    // Emma emmène les enfants ; Léo travaille à la maison.
    on('person.emma', [0, gone], [back, 24]);
    on('person.leo', [0, 24]);
    on('light.desk', [8.7, 12.2], [13.5, 17.1]);
    stay('office', 8.7, 12.2);
    stay('office', 13.5, 17.1);
    on('binary_sensor.office_window', [15.4, 15.8]);
    on('switch.coffee_machine', [10.3, 10.38]);
    pass('kitchen', 10.3);
    on('light.kitchen', [12.25, 13.2], [back + 0.1, back + 0.7]);
    stay('kitchen', 12.25, 13.2);
    stay('kitchen', back + 0.1, back + 0.7);
    on('media_player.tv', [12.6, 13.2], [18, 18.8]);
    on('light.bedroom_3', [17.6, 18.8]);
    on('light.bedside_2', [17.7, 18.9]);
  }

  const lamps = Math.max(17.2, dusk - 0.3), end = about(free ? 23.6 : 22.7, 'end');
  on('light.living_floor_lamp', [lamps, end + 0.1]);
  on('light.terrace', [dusk + 0.25, 23.4]);
  on('light.kitchen', [18.9, 20.4]);
  stay('kitchen', 18.9, 19.6);
  on('light.living_ceiling', [Math.max(19.4, dusk), 20.8]);
  stay('living', 19.6, end);
  wash(20.1, 20.75);
  on('light.bedside_2', [20.7, 21.3]);
  on('light.bedroom_3', [20.7, 21.1]);
  on('media_player.tv', [about(20.9, 'tv'), end]);
  on('switch.living_socket', [lamps, end]);
  wash(end + 0.05, end + 0.25);
  on('light.bedside', [Math.min(23.4, end + 0.25), Math.min(23.95, end + 0.75)]);
  // Les volets : les enfants d'abord, le salon en dernier ; au matin, chacun ouvre le sien.
  const night = (id: string, close: number, open: number) => on(id, [0, open], [close, 24]);
  night('cover.bedroom_shutter', dusk + 0.2, up + 0.3);
  night('cover.bedroom_2_shutter', dusk + 0.2, up + 0.5);
  night('cover.bedroom_3_shutter', dusk + 0.2, up + 0.45);
  night('cover.office_blind', dusk + 0.6, free ? up + 1.4 : 8.6);
  night('cover.living_shutter', Math.max(21.6, dusk + 0.4), up + 0.7);
  night('cover.living_curtains', Math.max(20.9, dusk + 0.3), up + 0.75);
  // Une machine le lundi, le mercredi et le samedi.
  if ([1, 3, 6].includes(new Date(start).getDay())) on('washer', [10, 11.6]);
  return out;
}

// ── Ce que les pièces mesurent ────────────────────────────────────────────

/** De l'hiver chez soi : la chambre 3 perd vite sa chaleur, celle des parents manque d'air la nuit. */
const CURVES: Record<string, Curve> = {
  'sensor.living_temperature': [[0, 20.2], [5, 18.9], [6.5, 18.7], [8, 20.2], [12, 20.6], [17, 21], [21, 21.8], [23, 21.2]],
  'sensor.kitchen_temperature': [[0, 20], [6, 18.8], [8, 20.9], [10, 20], [12.8, 21.8], [16, 20.6], [19.8, 22.3], [22, 21.2]],
  'sensor.bedroom_temperature': [[0, 19.4], [7, 19], [8.1, 18.7], [8.7, 17.5], [11, 18.4], [18, 19], [22.5, 19.5]],
  'sensor.bedroom_2_temperature': [[0, 19.6], [7, 19.1], [13, 19.4], [19, 20.2], [21, 20.1]],
  'sensor.bedroom_3_temperature': [[0, 19.1], [3, 17.2], [6.5, 16.2], [8, 17.5], [13, 18.6], [18, 20.2], [21, 20]],
  'sensor.office_temperature': [[0, 18.2], [7, 17.6], [9, 19], [12, 20.4], [15.4, 20.8], [15.8, 19.4], [17, 20], [20, 19]],
  'sensor.bathroom_temperature': [[0, 20.6], [6, 19.6], [7.2, 22.2], [9.5, 21], [19, 20.8], [20.5, 22.3], [22.5, 21.3]],
  'sensor.living_humidity': [[0, 47], [7, 45], [13, 48], [20, 51], [23, 49]],
  'sensor.kitchen_humidity': [[0, 48], [7, 50], [10, 46], [13, 58], [16, 47], [19.5, 63], [21.5, 52]],
  'sensor.bedroom_humidity': [[0, 55], [6.8, 61], [8.7, 46], [15, 48], [22, 51]],
  'sensor.bathroom_humidity': [[0, 58], [6.5, 55], [7.3, 79], [9, 66], [11, 56], [19.9, 54], [20.6, 86], [22.6, 71]],
  'sensor.living_co2': [[0, 700], [6, 480], [17, 560], [19, 760], [21, 940], [22.8, 1060]],
  'sensor.bedroom_co2': [[0, 940], [3, 1280], [6.8, 1460], [8.1, 1350], [8.8, 490], [12, 450], [20, 520], [22.8, 660]],
  'sensor.office_co2': [[0, 480], [8.5, 500], [10, 820], [12.1, 1080], [13.5, 780], [15.4, 1040], [15.8, 560], [17, 780], [19, 560]],
};

/** Une courbe douce qui se referme sur 24 h. */
function along(curve: Curve, hour: number): number {
  const n = curve.length;
  let i = n - 1;
  while (i > 0 && curve[i][0] > hour) i--;
  const [a, va] = curve[i], [b0, vb] = curve[(i + 1) % n], b = i === n - 1 ? b0 + 24 : b0;
  const k = (hour - a) / (b - a);
  return va + (vb - va) * ((1 - Math.cos(Math.PI * Math.max(0, Math.min(1, k)))) / 2);
}

/** Dehors, mois par mois. L'hiver est assez froid pour que la neige tienne. */
const MONTHS = [-2.5, 2, 9, 12, 16, 20, 23, 22, 18, 13, 7, -2.5];

export function outside(at: number): number {
  const d = new Date(at), mean = MONTHS[d.getMonth()], swing = 2 + Math.max(0, mean) * 0.22;
  return Math.round((mean + swing * Math.cos(((d.getHours() + d.getMinutes() / 60 - 15) / 24) * 2 * Math.PI)) * 10) / 10;
}

/** Ce qu'annonce la météo : l'hiver il va neiger ce soir, l'été il fera beau, sinon il pleuvra demain matin. */
export function forecast(now: number, type: 'hourly' | 'daily'): { datetime: string; condition: string; temperature: number; templow?: number }[] {
  const month = new Date(now).getMonth(), cold = month === 11 || month < 2, warm = month > 4 && month < 8, start = new Date(now).setMinutes(0, 0, 0);
  const sky = (at: number) => {
    const d = new Date(at), h = d.getHours(), day = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000), dark = h < 7 || h > 20;
    if (cold) return (at - start) / 3_600_000 >= 3 && (at - start) / 3_600_000 < 9 ? 'snowy' : day ? (dark ? 'cloudy' : 'partlycloudy') : 'cloudy';
    if (warm) return dark ? 'clear-night' : 'sunny';
    return day === 1 && h >= 7 && h < 11 ? 'rainy' : dark ? 'cloudy' : 'partlycloudy';
  };
  const hours = Array.from({ length: 24 * 5 }, (_, i) => start + i * 3_600_000).map((at) => ({ datetime: new Date(at).toISOString(), condition: sky(at), temperature: outside(at), day: new Date(at).setHours(12, 0, 0, 0) }));
  if (type === 'hourly') return hours.slice(0, 48).map(({ day: _day, ...h }) => h);
  return [...new Set(hours.map((h) => h.day))].map((day) => {
    const mine = hours.filter((h) => h.day === day), t = mine.map((h) => h.temperature);
    return { datetime: new Date(day).toISOString(), condition: ['snowy', 'rainy', 'sunny', 'partlycloudy'].find((c) => mine.some((h) => h.condition === c)) ?? 'cloudy', temperature: Math.max(...t), templow: Math.min(...t) };
  });
}

/** L'été, on ne chauffe plus : les pièces suivent le dehors. */
const summer = (at: number) => Math.max(0, Math.min(1, (MONTHS[new Date(at).getMonth()] - 8) / 10));

const PLUGS: Record<string, { by: string; on: number; off: number }> = {
  'sensor.tv_power': { by: 'media_player.tv', on: 92, off: 1.6 },
  'sensor.coffee_power': { by: 'switch.coffee_machine', on: 1180, off: 0.7 },
  'sensor.desk_power': { by: 'light.desk', on: 118, off: 4 },
  'sensor.washer_power': { by: 'washer', on: 240, off: 0.9 },
};

/** Le ciel des derniers jours : `back` jours avant aujourd'hui. L'hiver il a neigé hier, l'été il y a eu un orage. */
function skyOf(month: number, back: number): [hour: number, state: string][] {
  const night = 'clear-night', fair: [number, string][] = [[0, night], [7.5, 'sunny'], [12, 'partlycloudy'], [20, night]];
  if (month === 11 || month < 2) return [[[0, 'cloudy'], [2, 'snowy'], [8, 'cloudy'], [10.5, 'partlycloudy'], [18, night]], [[0, 'cloudy'], [13, 'snowy'], [21, 'cloudy']], [[0, 'cloudy'], [10, 'partlycloudy'], [18, night]], [[0, 'rainy'], [11, 'cloudy']]][back] as [number, string][] ?? fair;
  if (month > 4 && month < 8) return back === 1 ? [[0, night], [6.5, 'sunny'], [17.4, 'lightning-rainy'], [19, 'partlycloudy'], [22, night]] : fair;
  return back === 1 ? [[0, 'cloudy'], [7, 'rainy'], [11, 'cloudy'], [13.5, 'partlycloudy'], [20.5, night]] : fair;
}

// ── L'historique ──────────────────────────────────────────────────────────

/** Une ligne telle que Home Assistant l'écrit : état, attributes, instant en secondes. */
interface Row { s: string; a?: Record<string, unknown>; lu: number }
const row = (at: number, s: string, a?: Record<string, unknown>): Row => ({ s, ...(a ? { a } : {}), lu: Math.round(at) / 1000 });

const WORDS: Record<string, [on: string, off: string]> = { person: ['home', 'not_home'], media_player: ['playing', 'off'], cover: ['closed', 'open'], vacuum: ['cleaning', 'docked'] };

export class Life {
  private readonly days = new Map<number, Map<string, Span[]>>();

  constructor(private readonly now = Date.now()) {}

  private day(start: number) {
    let d = this.days.get(start);
    if (!d) { d = dayPlan(start); this.days.set(start, d); }
    return d;
  }

  /** Allumé, ouvert ou présent à cet instant ? */
  on(id: string, at: number): boolean {
    const start = midnight(at), h = (at - start) / HOUR;
    return (this.day(start).get(id) ?? []).some(([a, b]) => h >= a && h < b);
  }

  /** Ce que dit un capteur à cet instant ; `null` : ce n'est pas un capteur qu'on sait simuler. */
  value(id: string, at: number): number | null {
    const start = midnight(at), hour = (at - start) / HOUR, curve = CURVES[id];
    if (curve) {
      const v = along(curve, hour) + (dice(dayNumber(start), `${id}${Math.floor(hour * 3)}`) - 0.5) * (id.endsWith('co2') ? 26 : id.endsWith('humidity') ? 1.4 : 0.16);
      if (!id.endsWith('temperature')) return Math.round(v);
      const k = summer(at), warm = 23.4 + (outside(at - 3 * HOUR) - 20) * 0.3 + (along(curve, 18) - 20) * 0.35;
      return Math.round((v * (1 - k) + warm * k) * 10) / 10;
    }
    // Le frigo ronronne un quart d'heure sur trois ; la box ne dort jamais.
    if (id === 'sensor.fridge_power') return (at / 60_000) % 45 < 15 ? 84 : 3;
    if (id === 'sensor.box_power') return 12;
    const plug = PLUGS[id];
    if (!plug) return null;
    // La machine à laver chauffe d'abord son eau.
    if (id === 'sensor.washer_power' && this.on('washer', at) && !this.on('washer', at - 0.35 * HOUR)) return 1950;
    return this.on(plug.by, at) ? plug.on : plug.off;
  }

  /** L'état d'une entité au fil d'une période, comme l'historique de Home Assistant. */
  private rows(id: string, from: number, to: number, live: HassState | undefined): Row[] {
    if (id.startsWith('weather.')) return this.weather(from, to);
    const known = this.value(id, from);
    if (known !== null) {
      const out: Row[] = [];
      // Une prise saute, une pièce change doucement : on relève la première plus souvent.
      const step = id.endsWith('_power') ? 2 * 60_000 : 10 * 60_000;
      for (let t = from, last = ''; t < to; t += step) { const v = String(this.value(id, t)); if (v !== last) out.push(row(t, v)); last = v; }
      return out;
    }
    if (id === 'climate.bedroom') return this.heating(from, to, live);
    const domain = id.split('.')[0], words = WORDS[domain] ?? ['on', 'off'];
    if (!['light', 'switch', 'binary_sensor', 'media_player', 'person', 'cover', 'vacuum'].includes(domain)) return live ? [row(from, live.state, live.attributes)] : [];
    // Vu une seconde plus tard : à l'instant pile, un arrondi suffirait à perdre le changement.
    const at = (t: number) => { const lit = this.lit(id, t + 1000); return row(t, words[Number(!lit)], this.look(id, lit, live)); }, out = [at(from)];
    for (let start = midnight(from); start < to; start = midnight(start, 1)) for (const [a, b] of this.spans(id, start)) for (const h of [a, b]) {
      const t = start + h * HOUR;
      if (t > from && t < to) out.push(at(t));
    }
    out.sort((x, y) => x.lu - y.lu);
    return out.filter((x, i) => !i || x.s !== out[i - 1].s);
  }

  /** Une lampe qu'on ne connaît pas (la maison d'un visiteur) s'allume le soir, chacune à son heure. */
  private spans(id: string, start: number): Span[] {
    const mine = this.day(start).get(id);
    if (mine || !/^light\.home_/.test(id)) return mine ?? [];
    const from = duskOf(start) - 0.2 + dice(dayNumber(start), id) * 2;
    return [[Math.min(23, from), Math.min(23.9, from + 1.5 + dice(dayNumber(start), `${id}b`) * 2.5)]];
  }

  private lit(id: string, at: number): boolean {
    const start = midnight(at), h = (at - start) / HOUR;
    return this.spans(id, start).some(([a, b]) => h >= a && h < b);
  }

  /** Une lampe allumée a sa couleur, une télé son programme. */
  private look(id: string, on: boolean, live: HassState | undefined): Record<string, unknown> | undefined {
    const a = live?.attributes;
    if (id.startsWith('light.')) return { ...a, ...(on ? { brightness: a?._demo_brightness, rgb_color: a?._demo_rgb, color_mode: 'rgb' } : { brightness: null, rgb_color: null, color_mode: null }) };
    if (id.startsWith('cover.')) return { ...a, current_position: on ? 0 : 100 };
    return id.startsWith('media_player.') ? { ...a } : undefined;
  }

  private heating(from: number, to: number, live: HassState | undefined): Row[] {
    const out: Row[] = [];
    let before = '';
    for (let t = from; t < to; t += 10 * 60_000) {
      const open = this.on('binary_sensor.bedroom_window', t), h = new Date(t).getHours(), want = h >= 6 && h < 22 ? 20 : 18.5, is = this.value('sensor.bedroom_temperature', t)!;
      const hot = !open && is < want && summer(t) < 0.5, key = `${open}${hot}${want}`;
      if (key !== before) out.push(row(t, open || summer(t) > 0.5 ? 'off' : 'heat', { ...live?.attributes, hvac_action: hot ? 'heating' : open ? 'off' : 'idle', current_temperature: is, temperature: want }));
      before = key;
    }
    return out;
  }

  private weather(from: number, to: number): Row[] {
    const out: Row[] = [], today = midnight(this.now);
    for (let start = midnight(from); start < to; start = midnight(start, 1)) {
      const back = Math.round((today - start) / 86_400_000), sky = skyOf(new Date(start).getMonth(), back);
      for (let h = 0; h < 24; h++) {
        const t = start + h * HOUR, state = [...sky].reverse().find(([a]) => a <= h)?.[1] ?? 'cloudy';
        if (t >= from - HOUR && t < to) out.push(row(Math.max(t, from), state, { temperature: outside(t), temperature_unit: '°C' }));
      }
    }
    return out;
  }

  history(ids: string[], from: number, to: number, states: Record<string, HassState>, lean: boolean): Record<string, Row[]> {
    const end = Math.min(to, this.now), out: Record<string, Row[]> = {};
    for (const id of ids) {
      const rows = from < end ? this.rows(id, from, end, states[id]) : [];
      if (rows.length) out[id] = lean ? rows.map(({ s, lu }) => ({ s, lu })) : rows;
    }
    return out;
  }

  /** La dernière fois qu'il était cette heure-là ; pour « il y a 3 h » sous une automatisation. */
  last(hour: number): number {
    const t = midnight(this.now) + hour * HOUR;
    return t < this.now ? t : midnight(this.now, -1) + hour * HOUR;
  }

  dusk(): number { return duskOf(midnight(this.now)); }
}
