/**
 * La journée d'une maison, relue depuis l'historique de Home Assistant : l'état
 * de chaque appareil à n'importe quel instant, et ce qui s'est passé.
 *
 * Rien ici ne connaît la 3D ni l'écran.
 */
import type { Hass, HassState } from '../types';

/** Un état tel que Home Assistant l'écrit dans son historique ; les anciennes versions donnent les noms longs. */
interface Row {
  s?: string; a?: Record<string, unknown>; lu?: number; lc?: number;
  state?: string; attributes?: Record<string, unknown>; last_updated?: string; last_changed?: string;
}
export type RawHistory = Record<string, Row[]>;

/** Une entité au fil du temps, du plus ancien au plus récent. `at` en millisecondes. */
interface Track { at: number[]; states: HassState[] }

/** De quoi colorer la frise : lampe, porte ou fenêtre, mouvement, personne, le reste. */
export type Kind = 'light' | 'opening' | 'motion' | 'people' | 'other';

export interface Happening { t: number; id: string; kind: Kind; state: string; on: boolean; /** Demain : l'automatisation qui le fera, ou vide pour une habitude. */ by?: string }

/** Leurs attributs comptent : la couleur d'une lampe, l'ouverture d'un volet. */
const DETAILED = new Set(['light', 'cover', 'climate', 'media_player', 'weather', 'fan', 'humidifier', 'water_heater', 'vacuum']);
const OPENINGS = new Set(['door', 'garage_door', 'window', 'opening', 'garage', 'gate']);
const MOTIONS = new Set(['motion', 'occupancy', 'presence', 'moving']);
/** Domaines dont un changement d'état est un moment de la journée ; un thermomètre qui bouge n'en est pas un. */
const TOLD = new Set(['light', 'switch', 'fan', 'input_boolean', 'media_player', 'cover', 'lock', 'binary_sensor', 'vacuum', 'person', 'alarm_control_panel', 'siren', 'humidifier']);
/** Ceux dont chaque état compte, pas seulement allumé ou éteint. */
const STAGES = new Set(['alarm_control_panel', 'vacuum']);
const NOT_A_STATE = new Set(['unavailable', 'unknown', '']);
const ON = new Set(['on', 'open', 'opening', 'playing', 'unlocked', 'cleaning', 'home', 'triggered']);

const domain = (id: string) => id.split('.')[0];
export const domainOf = domain;
export const isOn = (state: string) => ON.has(state);
export const isOpening = (attributes: Record<string, unknown> | undefined) => OPENINGS.has(String(attributes?.device_class ?? ''));

function kindOf(id: string, attributes: Record<string, unknown> | undefined): Kind {
  const d = domain(id), c = String(attributes?.device_class ?? '');
  if (d === 'light') return 'light';
  if (d === 'person') return 'people';
  if (d === 'cover' || d === 'lock' || OPENINGS.has(c)) return 'opening';
  if (MOTIONS.has(c)) return 'motion';
  return 'other';
}

/** Demande l'historique : les attributs seulement là où ils servent, ils pèsent dix fois plus lourd que les états. */
export async function askHistory(hass: Hass, ids: string[], from: number, to: number): Promise<RawHistory> {
  const ask = (entity_ids: string[], lean: boolean) => (entity_ids.length
    ? hass.callWS<RawHistory>({
      type: 'history/history_during_period', start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(),
      entity_ids, minimal_response: lean, no_attributes: lean, significant_changes_only: false,
    })
    : Promise.resolve({} as RawHistory));
  const [rich, lean] = await Promise.all([
    ask(ids.filter((id) => DETAILED.has(domain(id))), false),
    ask(ids.filter((id) => !DETAILED.has(domain(id))), true),
  ]);
  return { ...lean, ...rich };
}

const when = (r: Row): number => {
  const s = r.lu ?? r.lc;
  if (typeof s === 'number') return s * 1000;
  return Date.parse(r.last_updated ?? r.last_changed ?? '');
};

/** Un état et son instant, dans l'ordre. */
export interface Reading { t: number; state: string; attributes?: Record<string, unknown> }
export function readRows(rows: Row[] | undefined): Reading[] {
  const out: Reading[] = [];
  let attributes: Record<string, unknown> | undefined;
  for (const r of rows ?? []) {
    const t = when(r), state = r.s ?? r.state, given = r.a ?? r.attributes;
    if (given && Object.keys(given).length) attributes = given;
    if (Number.isFinite(t) && state !== undefined) out.push({ t, state, attributes });
  }
  return out;
}

export class Past {
  private readonly tracks = new Map<string, Track>();
  /** Entités demandées dont Home Assistant n'a rien gardé. */
  private readonly lost: string[] = [];
  /** Tous les changements, dans l'ordre : pour savoir vite s'il s'est passé quelque chose. */
  private readonly ticks: number[];
  readonly happenings: Happening[] = [];

  /** `by` : qui annonce ce changement, quand c'est demain qu'on montre. */
  constructor(raw: RawHistory, ids: string[], live: Record<string, HassState>, readonly from: number, readonly to: number, private readonly by?: (id: string, t: number) => string | undefined) {
    const ticks: number[] = [];
    for (const id of ids) {
      const track: Track = { at: [], states: [] };
      for (const r of raw[id] ?? []) {
        const t = when(r), state = r.s ?? r.state;
        if (!Number.isFinite(t) || state === undefined || t > to) continue;
        const given = r.a ?? r.attributes;
        const last = track.states[track.states.length - 1];
        // Sans attributs dans l'historique : ceux d'aujourd'hui, qui portent le nom et l'unité.
        const attributes = given && Object.keys(given).length ? given : last && DETAILED.has(domain(id)) ? last.attributes : live[id]?.attributes ?? {};
        track.at.push(Math.max(t, from));
        track.states.push({ state, attributes });
        if (t > from) ticks.push(t);
      }
      if (track.at.length) this.tracks.set(id, track);
      else if (live[id]) this.lost.push(id);
      this.tell(id, track, live[id]?.attributes);
    }
    this.ticks = ticks.sort((a, b) => a - b);
    this.happenings.sort((a, b) => a.t - b.t);
  }

  private tell(id: string, track: Track, attributes: Record<string, unknown> | undefined) {
    if (!TOLD.has(domain(id))) return;
    const kind = kindOf(id, attributes);
    // Une prise qui dit « branché », un appareil joignable : pas un moment de la journée.
    if (domain(id) === 'binary_sensor' && kind === 'other') return;
    let before: string | null = null;
    track.states.forEach((s, i) => {
      // Un volet qui bouge finit par s'arrêter : on ne raconte que l'arrivée.
      if (NOT_A_STATE.has(s.state) || s.state === 'opening' || s.state === 'closing') return;
      const on = ON.has(s.state);
      // Une télé qui passe de « veille » à « éteinte » n'a rien fait. L'alarme et l'aspirateur, si.
      const now = STAGES.has(domain(id)) ? s.state : String(on);
      if (now === before) return;
      const first = before === null;
      before = now;
      if (first || track.at[i] <= this.from) return;
      // Un détecteur qui se calme n'est pas une nouvelle.
      if (kind === 'motion' && !on) return;
      const by = this.by?.(id, track.at[i]);
      this.happenings.push({ t: track.at[i], id, kind, state: s.state, on, ...(by === undefined ? {} : { by }) });
    });
  }

  get empty(): boolean { return !this.tracks.size; }

  /** Ce qui arrive sans laisser d'état : une automatisation qui se lance. */
  note(list: Happening[]) { this.happenings.push(...list); this.happenings.sort((a, b) => a.t - b.t); }

  /** Les états successifs d'un appareil, avec leur durée. */
  stretches(id: string): { from: number; to: number; state: string }[] {
    const track = this.tracks.get(id);
    return track ? track.states.map((s, i) => ({ from: track.at[i], to: track.at[i + 1] ?? this.to, state: s.state })) : [];
  }

  /** Quelque chose a-t-il changé après `a`, jusqu'à `b` compris (dans un sens ou dans l'autre) ? */
  changed(a: number, b: number): boolean {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const i = firstAfter(this.ticks, lo);
    return i < this.ticks.length && this.ticks[i] <= hi;
  }

  /** L'état d'un seul appareil à cet instant. */
  stateAt(id: string, t: number): HassState | undefined {
    const track = this.tracks.get(id);
    return track?.states[firstAfter(track.at, t) - 1];
  }

  /** Les états de la maison à cet instant, posés sur ceux du direct. */
  statesAt(t: number, live: Record<string, HassState>): Record<string, HassState> {
    const out = { ...live };
    // Pas d'historique : mieux vaut « indisponible » que l'état d'aujourd'hui présenté comme celui d'hier.
    for (const id of this.lost) out[id] = { state: 'unavailable', attributes: live[id]?.attributes ?? {} };
    this.tracks.forEach((track, id) => {
      const i = firstAfter(track.at, t) - 1;
      out[id] = i >= 0 ? track.states[i] : { state: 'unavailable', attributes: live[id]?.attributes ?? {} };
    });
    return out;
  }

  /** La dernière chose arrivée à cet instant, si elle est assez récente. */
  latest(t: number, within = 20 * 60_000): Happening | null {
    let lo = 0, hi = this.happenings.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.happenings[m].t <= t) lo = m + 1; else hi = m; }
    const h = this.happenings[lo - 1];
    return h && t - h.t <= within ? h : null;
  }

  /** Ce qui est arrivé après `a`, jusqu'à `b` compris. */
  between(a: number, b: number): Happening[] {
    return this.happenings.filter((h) => h.t > a && h.t <= b);
  }

  /** Combien de choses par tranche, sorte par sorte : la frise de la journée. */
  activity(slots: number): Record<Kind, number>[] {
    const out = Array.from({ length: slots }, () => ({ light: 0, opening: 0, motion: 0, people: 0, other: 0 }));
    for (const h of this.happenings) {
      const i = Math.min(slots - 1, Math.max(0, Math.floor(((h.t - this.from) / (this.to - this.from)) * slots)));
      out[i][h.kind]++;
    }
    return out;
  }
}

/** Le premier rang dont l'instant est strictement après `t`. */
function firstAfter(at: number[], t: number): number {
  let lo = 0, hi = at.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (at[m] <= t) lo = m + 1; else hi = m; }
  return lo;
}

/**
 * Le rythme de la lecture : les heures creuses filent, les moments où il se
 * passe quelque chose prennent leur temps. Une nuit entière sans rien ne doit
 * pas occuper un tiers du film.
 */
export class Pace {
  private readonly sum: number[] = [0];

  /** `worth(t)` : ce que vaut cet instant, en plus de ce qui y arrive (un lever de soleil se regarde). */
  constructor(readonly from: number, readonly to: number, moments: number[], worth: (t: number) => number = () => 0, private readonly slots = 288) {
    const span = to - from, busy = new Array<number>(slots).fill(0);
    for (const t of moments) {
      const i = Math.floor(((t - from) / span) * slots);
      if (i >= 0 && i < slots) busy[i]++;
    }
    const raw = busy.map((n, i) => 1 + 1.6 * Math.log2(1 + n) + worth(from + ((i + 0.5) / slots) * span));
    for (let i = 0; i < slots; i++) {
      // Lissé sur ses voisins : le temps ralentit, il ne pile pas.
      const w = (raw[Math.max(0, i - 1)] + 2 * raw[i] + raw[Math.min(slots - 1, i + 1)]) / 4;
      this.sum.push(this.sum[i] + w);
    }
  }

  /** L'instant montré à cette part de la lecture, de 0 à 1. */
  timeAt(p: number): number {
    const want = Math.min(1, Math.max(0, p)) * this.sum[this.slots];
    let lo = 0, hi = this.slots;
    while (lo < hi - 1) { const m = (lo + hi) >> 1; if (this.sum[m] <= want) lo = m; else hi = m; }
    const inside = (want - this.sum[lo]) / (this.sum[lo + 1] - this.sum[lo]);
    return this.from + ((lo + inside) / this.slots) * (this.to - this.from);
  }

  /** La part de la lecture où tombe cet instant. */
  partOf(t: number): number {
    const x = Math.min(this.slots, Math.max(0, ((t - this.from) / (this.to - this.from)) * this.slots));
    const i = Math.min(this.slots - 1, Math.floor(x));
    return (this.sum[i] + (x - i) * (this.sum[i + 1] - this.sum[i])) / this.sum[this.slots];
  }
}
