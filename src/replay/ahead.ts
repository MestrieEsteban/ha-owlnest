/**
 * Demain, avant l'heure : ce que la maison devrait vivre dans les prochaines
 * heures. Deux sources ici : les habitudes, lues dans les derniers jours, et la
 * météo annoncée. Les automatisations qui partent à heure fixe s'y ajoutent
 * (voir auto/foresee.ts).
 *
 * Le résultat a la forme d'un historique : tout ce qui sait montrer hier sait
 * montrer demain. Rien ici ne connaît la 3D ni l'écran.
 */
import type { HassState } from '../types';
import type { Step } from '../talk/forecast';
import { domainOf, isOn, isOpening, type Happening, type RawHistory, type Reading } from './past';

const MIN = 60_000, HOUR = 60 * MIN;
/** Finesse de la lecture des journées passées. */
const GRID = 2 * MIN;
/** Deux jours se ressemblent à vingt minutes près. */
const REACH = 10;
/** Une lampe allumée en ce moment le reste une demi-heure, puis l'habitude reprend. */
const SETTLE = 30 * MIN;
/** Une automatisation sait l'heure exacte de ce que l'habitude ne connaît qu'à peu près. */
const NEAR = 15 * MIN;
/** Combien de jours on relit. Home Assistant en garde dix, sauf réglage contraire. */
export const MODEL_DAYS = 8;

/** Ce qui l'annonce : l'habitude, ou une automatisation, par son nom. */
export interface Why { auto?: string }
export interface Change { t: number; state: string; attributes?: Record<string, unknown>; why?: Why }
export interface Span { from: number; to: number }

/** Le même moment, `k` jours plus tôt, à l'heure de la montre : deux jours par an n'ont pas 24 h. */
export function daysBefore(t: number, k: number): number { const d = new Date(t); d.setDate(d.getDate() - k); return d.getTime(); }
const weekend = (t: number) => { const d = new Date(t).getDay(); return d === 0 || d === 6; };

const HABITS = new Set(['light', 'switch', 'fan', 'input_boolean', 'media_player', 'cover', 'lock', 'vacuum', 'person', 'humidifier']);
/** Ce qui se répète d'un jour à l'autre. Un détecteur de mouvement n'a pas d'habitudes. */
export function hasHabits(id: string, attributes: Record<string, unknown> | undefined): boolean {
  return HABITS.has(domainOf(id)) || (domainOf(id) === 'binary_sensor' && isOpening(attributes));
}

/** Les journées passées, posées sur celle qu'on imagine : les mêmes heures, un, deux… huit jours plus tôt. */
export class Days {
  readonly slots: number;
  readonly at: Float64Array[] = [];
  readonly like: Uint8Array[] = [];
  constructor(readonly from: number, to: number, readonly now: number, count = MODEL_DAYS) {
    this.slots = Math.ceil((to - from) / GRID) + 2 * REACH;
    for (let k = 1; k <= count + 1; k++) {
      const at = new Float64Array(this.slots + 1), like = new Uint8Array(this.slots);
      for (let s = 0; s <= this.slots; s++) { const t = this.time(s); at[s] = daysBefore(t, k); if (s < this.slots) like[s] = weekend(t) === weekend(at[s]) ? 1 : 0; }
      if (at[0] >= now) continue;
      this.at.push(at);
      this.like.push(like);
    }
  }
  /** L'instant d'une case ; la grille déborde un peu de chaque côté. */
  time(slot: number): number { return this.from + (slot - REACH) * GRID; }
}

/**
 * Les moments où c'est allumé (ouvert, à la maison…) d'habitude ; `null` : trop
 * peu de jours pour le dire. Un moment compte s'il revient un jour sur deux, à
 * vingt minutes près ; il commence et finit à l'heure médiane. Les jours de la
 * même sorte (semaine, week-end) décident ; les autres les départagent.
 */
export function usual(list: Reading[], days: Days): Span[] | null {
  const n = days.slots, count = () => [new Uint8Array(n), new Uint8Array(n)];
  // Pour chaque case, combien de jours : [autre sorte, même sorte].
  const known = count(), near = count(), plain = count(), runs: { a: number; b: number }[] = [];
  days.at.forEach((at, day) => {
    const on = new Int8Array(n), wide = new Uint8Array(n), like = days.like[day];
    for (let s = 0, i = -1; s < n; s++) {
      while (i + 1 < list.length && list[i + 1].t <= at[s]) i++;
      let is = i < 0 || at[s] > days.now ? -1 : isOn(list[i].state) ? 1 : 0;
      // Une porte ouverte vingt secondes entre deux cases compte aussi.
      for (let j = i + 1; is === 0 && j < list.length && list[j].t < at[s + 1]; j++) if (isOn(list[j].state)) is = 1;
      on[s] = is;
    }
    for (let s = 0, a = -1; s <= n; s++) { const lit = s < n && on[s] === 1; if (lit && a < 0) a = s; else if (!lit && a >= 0) { runs.push({ a, b: s }); a = -1; } }
    // La même journée, élargie de vingt minutes de part et d'autre.
    for (let s = 0, last = -Infinity; s < n; s++) { if (on[s] === 1) last = s; if (s - last <= REACH) wide[s] = 1; }
    for (let s = n - 1, last = Infinity; s >= 0; s--) { if (on[s] === 1) last = s; if (last - s <= REACH) wide[s] = 1; }
    for (let s = 0; s < n; s++) if (on[s] >= 0) { const k = like[s]; known[k][s]++; near[k][s] += wide[s]; plain[k][s] += on[s]; }
  });
  /** La part des jours, ceux d'une autre sorte pesant au plus la moitié des bons. */
  const share = (what: Uint8Array[], s: number) => { const [o, l] = [known[0][s], known[1][s]], w = l ? Math.min(0.3, (0.5 * l) / Math.max(1, o)) : 1; return (what[1][s] + w * what[0][s]) / (l + w * o); };
  const often = (s: number) => near[0][s] + near[1][s] >= 2 && share(near, s) >= 0.5, out: Span[] = [];
  let sure = false;
  for (let s = 0; s < n && !sure; s++) sure = known[0][s] + known[1][s] >= 2;
  if (!sure) return null;
  for (let s = 0; s < n; s++) {
    if (!often(s)) continue;
    const a = s;
    while (s < n && often(s)) s++;
    let from = a ? a + REACH : 0, to = s < n ? s - REACH : n;
    const mine = runs.filter((r) => r.a < s && r.b > a).map((r) => r.b - r.a).sort((x, y) => x - y), typical = mine[mine.length >> 1] ?? 1;
    if (to <= from) {
      // Au bord de la fenêtre : c'est fini avant qu'elle commence, ou ça commence après.
      if (!a || s >= n) continue;
      from = Math.round((a + s - typical) / 2);
      to = from + typical;
    } else {
      let lit = 0;
      for (let x = from; x < to; x++) lit += share(plain, x);
      // Trois courses dans la soirée ne font pas une porte ouverte toute la soirée.
      if (lit / (to - from) < 0.45) to = Math.min(to, from + typical);
    }
    out.push({ from: from ? days.time(from) : -Infinity, to: to < n ? days.time(to) : Infinity });
  }
  return out;
}

/** Les mots de cet appareil : « playing » ou « on », « not_home » ou « Travail ». */
function wordsOf(list: Reading[], id: string): { on: string; off: string } {
  const count = new Map<string, number>();
  for (const r of list) count.set(r.state, (count.get(r.state) ?? 0) + 1);
  const best = (on: boolean) => [...count].filter(([s]) => isOn(s) === on && s !== 'opening' && s !== 'closing').sort((a, b) => b[1] - a[1])[0]?.[0];
  const d = domainOf(id);
  return {
    on: best(true) ?? (d === 'cover' ? 'open' : d === 'person' ? 'home' : d === 'lock' ? 'unlocked' : d === 'media_player' ? 'playing' : d === 'vacuum' ? 'cleaning' : 'on'),
    off: best(false) ?? (d === 'cover' ? 'closed' : d === 'person' ? 'not_home' : d === 'lock' ? 'locked' : d === 'vacuum' ? 'docked' : 'off'),
  };
}

/** Ce qui n'a de sens qu'à l'instant : le titre du film, la pochette. */
const FLEETING = ['media_title', 'media_artist', 'media_album_name', 'entity_picture_local', 'media_position', 'media_position_updated_at', 'media_duration', 'media_content_id'];

/** Les états à venir de tous les appareils montrés. */
export class Ahead {
  private readonly lines = new Map<string, Change[]>();
  /** Ce qui arrive sans qu'un appareil de la maison change : une automatisation qu'on ne sait pas lire. */
  readonly notes: Happening[] = [];

  constructor(readonly from: number, readonly to: number, readonly live: Record<string, HassState>) {}

  lay(id: string, changes: Change[]) { this.lines.set(id, [...changes].sort((a, b) => a.t - b.t)); }

  /**
   * L'habitude d'un appareil. `states` : ses derniers jours ; `rich` : ses
   * dernières heures, attributs compris (la couleur d'une lampe).
   */
  habit(id: string, states: Reading[], rich: Reading[], days: Days) {
    const live = this.live[id], real = states.filter((r) => r.state !== 'unavailable' && r.state !== 'unknown');
    // Deux minutes d'allumage ne sont pas une habitude ; deux minutes de porte ouverte, si.
    const brief = domainOf(id) === 'binary_sensor' || domainOf(id) === 'lock' ? 0 : 3 * MIN;
    const spans = real.length ? usual(real, days)?.filter((s) => s.to - s.from >= brief) ?? null : null, start: Change = { t: this.from, state: live?.state ?? 'unknown' }, now = this.from <= days.now + MIN;
    if (!spans) { this.lay(id, [start]); return; }
    const words = wordsOf(real, id), looks = (on: boolean) => {
      const last = [...rich].reverse().find((r) => isOn(r.state) === on && r.attributes && Object.keys(r.attributes).length)?.attributes, base = { ...(live?.attributes ?? {}), ...(last ?? {}) };
      if (domainOf(id) === 'media_player') for (const k of ['entity_picture', ...FLEETING]) delete base[k];
      if (domainOf(id) === 'cover' && typeof base.current_position === 'number') base.current_position = on ? base.current_position || 100 : 0;
      return base;
    };
    const change = (t: number, on: boolean, why?: Why): Change => ({ t, state: on ? words.on : words.off, attributes: looks(on), why });
    const inside = (t: number) => spans.some((s) => s.from <= t && t < s.to), steps: { t: number; on: boolean }[] = [];
    for (const s of spans) { if (s.from > this.from) steps.push({ t: s.from, on: true }); if (s.to > this.from) steps.push({ t: s.to, on: false }); }
    const line: Change[] = [];
    let is = inside(this.from);
    if (now && live && live.state !== 'unavailable' && live.state !== 'unknown') {
      line.push(start);
      is = isOn(live.state);
      const soon = this.from + SETTLE, calm = !steps.some((s) => s.t <= soon);
      if (calm && inside(soon) !== is) { line.push(change(soon, !is, {})); is = !is; }
    } else line.push(change(this.from, is));
    for (const s of steps.filter((x) => x.t < this.to).sort((a, b) => a.t - b.t)) if (s.on !== is) { line.push(change(s.t, s.on, {})); is = s.on; }
    this.lay(id, line);
  }

  /** Ce qui se mesure (une température, une consigne) : comme la dernière fois, à la même heure. */
  repeat(id: string, rich: Reading[], now: number) {
    const live = this.live[id], line: Change[] = [];
    if (this.from <= now + MIN && live) line.push({ t: this.from, state: live.state, attributes: live.attributes });
    const seen = rich.filter((r) => r.state !== 'unavailable' && r.state !== 'unknown');
    for (const k of [1, 2]) {
      // Hier jusqu'à cette heure-ci ; au-delà, avant-hier.
      const a = Math.max(this.from, k === 1 ? this.from : daysBefore(now, -1)), b = k === 1 ? Math.min(this.to, daysBefore(now, -1)) : this.to;
      if (b <= a) continue;
      const before = [...seen].reverse().find((r) => daysBefore(r.t, -k) <= a);
      if (before && !(k === 1 && line.length)) line.push({ t: a, state: before.state, attributes: before.attributes });
      for (const r of seen) { const t = daysBefore(r.t, -k); if (t > a && t < b) line.push({ t, state: r.state, attributes: r.attributes }); }
    }
    if (!line.length && live) line.push({ t: this.from, state: live.state, attributes: live.attributes });
    this.lay(id, line);
  }

  /** L'état attendu à cet instant. */
  at(id: string, t: number): HassState | undefined {
    let found: Change | undefined;
    for (const c of this.lines.get(id) ?? []) { if (c.t > t) break; found = c; }
    return found ? { state: found.state, attributes: found.attributes ?? this.live[id]?.attributes ?? {} } : this.live[id];
  }

  /** Depuis quand il est dans cet état, à cet instant ; `null` : depuis avant la fenêtre. */
  since(id: string, t: number): number | null {
    let at: number | null = null, state: string | null = null;
    for (const c of this.lines.get(id) ?? []) { if (c.t > t) break; if (c.state !== state) { at = state === null ? null : c.t; state = c.state; } }
    return at;
  }

  /** Une automatisation agit à l'heure dite : l'habitude qui disait la même chose au même moment s'efface. */
  plan(id: string, t: number, to: HassState, auto: string) {
    const line = this.lines.get(id) ?? [{ t: this.from, state: this.live[id]?.state ?? 'unknown', attributes: this.live[id]?.attributes }], on = isOn(to.state);
    const near = line.findIndex((c) => c.why && !c.why.auto && Math.abs(c.t - t) <= NEAR && isOn(c.state) === on);
    if (near >= 0) line.splice(near, 1);
    const i = line.findIndex((c) => c.t > t), change: Change = { t: Math.max(t, this.from), state: to.state, attributes: to.attributes, why: { auto } };
    if (i < 0) line.push(change); else line.splice(i, 0, change);
    this.lines.set(id, line);
  }

  /** Une automatisation qu'on ne sait pas lire, mais dont on connaît les appareils : ce qui change à son heure vient d'elle. */
  credit(ids: string[], t: number, auto: string): number {
    let n = 0;
    for (const id of ids) {
      const c = this.lines.get(id)?.find((x) => x.why && !x.why.auto && Math.abs(x.t - t) <= NEAR);
      if (!c) continue;
      c.t = Math.max(t, this.from + 1000);
      c.why = { auto };
      this.lines.get(id)!.sort((a, b) => a.t - b.t);
      n++;
    }
    return n;
  }

  /** Le tout, écrit comme Home Assistant écrit son historique. À la seconde : l'instant se relit exactement. */
  history(): RawHistory {
    const out: RawHistory = {};
    this.lines.forEach((line, id) => {
      const rows: RawHistory[string] = [];
      let last = '';
      for (const c of line) {
        const key = `${c.state}|${JSON.stringify(c.attributes ?? null)}`;
        if (key === last || c.t >= this.to) continue;
        last = key;
        rows.push({ s: c.state, a: c.attributes ?? this.live[id]?.attributes ?? {}, lu: Math.floor(c.t / 1000) });
      }
      if (rows.length) out[id] = rows;
    });
    return out;
  }

  /** Qui annonce ce changement ; vide : l'habitude. */
  why(id: string, t: number): Why | undefined { return this.lines.get(id)?.find((c) => Math.abs(c.t - t) < 1000)?.why; }
}

// ── Le temps qu'il fera ─────────────────────────────────────────────────────

/** Heure par heure tant que le service météo le sait, puis jour par jour. */
export function skyAhead(hours: Step[] | null, days: Step[] | null, live: HassState | undefined, from: number, to: number, now: number): Change[] {
  const read = (list: Step[] | null) => (list ?? []).map((s) => ({ t: Date.parse(s.datetime), s })).filter((x) => Number.isFinite(x.t) && x.s.condition).sort((a, b) => a.t - b.t);
  const base = live?.attributes ?? {}, out: Change[] = [], fine = read(hours), coarse = read(days);
  const add = (t: number, state: string, temperature: number | null | undefined) => out.push({ t, state, attributes: { ...base, ...(typeof temperature === 'number' ? { temperature: Math.round(temperature * 10) / 10 } : {}) } });
  const last = fine.length ? fine[fine.length - 1].t + HOUR : 0;
  for (const x of fine) if (x.t < to) add(x.t, x.s.condition!, x.s.temperature);
  // Au-delà : la journée annoncée, plus fraîche à l'aube, plus douce vers trois heures de l'après-midi.
  for (let t = Math.max(last, from - (from % HOUR)); coarse.length && t < to; t += HOUR) {
    const day = coarse.find((x) => new Date(x.t).toDateString() === new Date(t).toDateString());
    if (!day) continue;
    const { temperature: high, templow: low } = day.s, h = new Date(t).getHours(), x = h < 6 ? (6 - h) / 15 : h < 15 ? (h - 6) / 9 : 1 - (h - 15) / 15, warm = (1 - Math.cos(Math.PI * x)) / 2;
    add(t, day.s.condition!, typeof high !== 'number' ? null : typeof low === 'number' ? low + (high - low) * warm : high);
  }
  const line = out.sort((a, b) => a.t - b.t), before = line.filter((c) => c.t <= from).pop(), rest = line.filter((c) => c.t > from && c.t < to);
  const first: Change | null = from <= now + MIN && live ? { t: from, state: live.state, attributes: live.attributes } : before ? { ...before, t: from } : live ? { t: from, state: live.state, attributes: live.attributes } : null;
  return first ? [first, ...rest] : rest;
}
