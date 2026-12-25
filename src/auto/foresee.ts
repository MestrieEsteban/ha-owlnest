/**
 * auto/foresee.ts — les automatisations de demain.
 *
 * Celles qui partent à une heure ou avec le soleil se prévoient : on déroule
 * leurs conditions et leurs actions sur la maison telle qu'elle devrait être à
 * ce moment-là. Une condition qu'on ne sait pas lire (un modèle) ne vaut ni oui
 * ni non : dans le doute, rien ne bouge.
 *
 * Rien n'est envoyé à Home Assistant.
 */
import type { HassState } from '../types';
import { isOn } from '../replay/past';
import { sunAt } from '../replay/sun';

type Bag = Record<string, unknown>;
const isBag = (x: unknown): x is Bag => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);
const words = (x: unknown): string[] => list(x).filter((v): v is string => typeof v === 'string').flatMap((v) => v.split(',').map((w) => w.trim())).filter(Boolean);
const templated = (x: unknown): boolean => typeof x === 'string' && /\{[{%]/.test(x);
const domainOf = (id: string) => id.split('.')[0];

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export interface Place { lat: number; lon: number }

/** Un départ prévu. */
export interface Run {
  /** L'entité `automation.…`. */
  auto: string;
  t: number;
  /** Le déclencheur : son numéro d'ordre et le nom qu'on lui a donné. */
  trigger: string[];
}

/** « 00:45:00 », « -01:30:00 », 90 (secondes), { minutes: -15 }. En millisecondes ; `null` : illisible. */
export function span(x: unknown): number | null {
  if (x === undefined || x === null || x === '') return 0;
  if (typeof x === 'number') return x * 1000;
  if (typeof x === 'string') {
    const m = /^([+-]?)(\d+):(\d+)(?::(\d+(?:\.\d+)?))?$/.exec(x.trim());
    if (m) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4] ?? 0)) * 1000;
    return /^[+-]?\d+(\.\d+)?$/.test(x.trim()) ? Number(x) * 1000 : null;
  }
  if (!isBag(x)) return null;
  let ms = 0;
  for (const [k, by] of [['days', DAY], ['hours', HOUR], ['minutes', MIN], ['seconds', 1000], ['milliseconds', 1]] as const) {
    if (x[k] === undefined) continue;
    const v = Number(x[k]);
    if (!Number.isFinite(v)) return null;
    ms += v * by;
  }
  return ms;
}

/** Les heures où le soleil passe cette hauteur, en montant ou en descendant, ce jour-là. */
export function sunPasses(day: number, place: Place, height: number, rising: boolean): number | null {
  const d = new Date(day), start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), up = (t: number) => sunAt(t, place.lat, place.lon).elevation > height;
  for (let t = start, was = up(t); t < start + DAY; t += 10 * MIN) {
    const is = up(t + 10 * MIN);
    if (is !== was && is === rising) { let a = t, b = t + 10 * MIN; while (b - a > 5000) { const m = (a + b) / 2; if (up(m) === was) a = m; else b = m; } return Math.round(b / 1000) * 1000; }
    was = is;
  }
  return null;
}
/** Le bord du soleil touche l'horizon, réfraction comprise : l'heure que donne Home Assistant. */
const EDGE = -0.22;
const sunEvent = (day: number, place: Place, event: unknown) => sunPasses(day, place, EDGE, event === 'sunrise');

/** Ce qu'il faut savoir de la maison pour jouer une automatisation. */
export interface ForeHome {
  place: Place;
  live: Record<string, HassState>;
  ofDevice: (device: string) => string[];
  ofArea: (area: string) => string[];
  /** Les étapes d'un script, si on les a lues. */
  script: (entity: string) => unknown;
  /** Ce que règle une scène, si on l'a lue. */
  scene: (entity: string) => Record<string, HassState> | null;
}

/** Une heure écrite dans un déclencheur : « 07:10:00 », ou une aide (`input_datetime.reveil`), avec un décalage. */
function clocks(x: unknown, live: Record<string, HassState>): { h: number; m: number; s: number; shift: number }[] {
  return list(x).flatMap((raw) => {
    const shift = isBag(raw) ? span(raw.offset) : 0, at = isBag(raw) ? raw.entity_id : raw;
    if (typeof at !== 'string' || shift === null) return [];
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(at.trim());
    if (m) return [{ h: Number(m[1]), m: Number(m[2]), s: Number(m[3] ?? 0), shift }];
    const s = live[at], a = s?.attributes ?? {};
    // Une aide « heure » revient chaque jour ; avec une date, ou un capteur d'instant, elle ne sert qu'une fois (voir `once`).
    if (domainOf(at) === 'input_datetime' && a.has_time && !a.has_date) { const n = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s!.state); return n ? [{ h: Number(n[1]), m: Number(n[2]), s: Number(n[3] ?? 0), shift }] : []; }
    return [];
  });
}
function once(x: unknown, live: Record<string, HassState>): number[] {
  return list(x).flatMap((raw) => {
    const shift = isBag(raw) ? span(raw.offset) : 0, at = isBag(raw) ? raw.entity_id : raw, s = typeof at === 'string' ? live[at] : undefined;
    if (!s || shift === null) return [];
    const t = domainOf(String(at)) === 'input_datetime' && s.attributes?.has_date ? Date.parse(s.state.replace(' ', 'T')) : domainOf(String(at)) === 'sensor' ? Date.parse(s.state) : NaN;
    return Number.isFinite(t) ? [t + shift] : [];
  });
}

/** Quand cette automatisation partira, entre ces deux instants. */
export function departures(auto: string, config: unknown, from: number, to: number, home: Pick<ForeHome, 'place' | 'live'>): Run[] {
  if (!isBag(config)) return [];
  const out: Run[] = [], days: number[] = [];
  const d0 = new Date(from);
  for (let k = -1; k < 4; k++) { const d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + k).getTime(); if (d < to) days.push(d); }
  let index = 0;
  const read = (raw: unknown) => {
    if (!isBag(raw)) return;
    if (Array.isArray(raw.triggers)) { raw.triggers.forEach(read); return; }
    const name = [String(index++), ...(typeof raw.id === 'string' || typeof raw.id === 'number' ? [String(raw.id)] : [])];
    if (raw.enabled === false) return;
    const kind = String(raw.trigger ?? raw.platform ?? ''), add = (t: number | null) => { if (t !== null && t > from && t < to) out.push({ auto, t, trigger: name }); };
    if (kind === 'time') {
      const only = words(raw.weekday);
      for (const c of clocks(raw.at, home.live)) for (const d of days) {
        const x = new Date(d), t = new Date(x.getFullYear(), x.getMonth(), x.getDate(), c.h, c.m, c.s).getTime();
        if (!only.length || only.includes(WEEK[x.getDay()])) add(t + c.shift);
      }
      once(raw.at, home.live).forEach(add);
    } else if (kind === 'sun') {
      const shift = span(raw.offset);
      if (shift !== null) for (const d of days) { const t = sunEvent(d, home.place, raw.event); if (t !== null) add(t + shift); }
    } else if (words(raw.entity_id).includes('sun.sun')) {
      const wait = span(raw.for) ?? 0;
      if (kind === 'numeric_state' && raw.attribute === 'elevation') {
        for (const d of days) for (const [key, up] of [['above', true], ['below', false]] as const) { const v = Number(raw[key]); if (raw[key] !== undefined && Number.isFinite(v)) { const t = sunPasses(d, home.place, v, up); if (t !== null) add(t + wait); } }
      } else if (kind === 'state' && raw.attribute === undefined) {
        const want = words(raw.to);
        for (const d of days) for (const event of ['sunrise', 'sunset']) if (!want.length || want.includes(event === 'sunrise' ? 'above_horizon' : 'below_horizon')) { const t = sunEvent(d, home.place, event); if (t !== null) add(t + wait); }
      }
    }
  };
  list(config.triggers ?? config.trigger).forEach(read);
  // Deux déclencheurs à la même minute ne font qu'un départ.
  return out.sort((a, b) => a.t - b.t).filter((r, i, l) => !i || r.t - l[i - 1].t > 1000 || r.trigger[0] !== l[i - 1].trigger[0]);
}

// ── Les conditions : oui, non, ou je ne sais pas ────────────────────────────

type Maybe = boolean | null;
const not = (x: Maybe): Maybe => (x === null ? null : !x);
const every = (l: Maybe[]): Maybe => (l.includes(false) ? false : l.includes(null) ? null : true);
const some = (l: Maybe[]): Maybe => (l.includes(true) ? true : l.includes(null) ? null : false);

/** La maison telle qu'elle devrait être, à un instant donné. */
export interface Stage {
  at: (id: string, t: number) => HassState | undefined;
  since: (id: string, t: number) => number | null;
}
interface Moment { t: number; trigger: string[] }

/** Un modèle court : `is_state(…)`, `states(…) == …`, `trigger.id == …`, reliés par « and », « or », « not ». Le reste ne se devine pas. */
export function template(text: string, at: (id: string) => HassState | undefined, trigger: string[]): Maybe {
  const m = /^\s*\{\{-?([\s\S]*?)-?\}\}\s*$/.exec(text);
  if (!m) return /^\s*true\s*$/i.test(text) ? true : /^\s*false\s*$/i.test(text) ? false : null;
  const bit = (x: Maybe) => ` ${x === null ? 'null' : x} `, q = `\\s*['"]([^'"]*)['"]\\s*`;
  const state = (id: string) => at(id)?.state;
  const left = m[1]
    .replace(new RegExp(`is_state\\(${q},${q}\\)`, 'g'), (_, id: string, v: string) => bit(state(id) === undefined ? null : state(id) === v))
    .replace(new RegExp(`is_state_attr\\(${q},${q},${q}\\)`, 'g'), (_, id: string, k: string, v: string) => bit(at(id) ? String(at(id)!.attributes?.[k]) === v : null))
    .replace(new RegExp(`states\\(${q}\\)\\s*(==|!=)${q}`, 'g'), (_, id: string, op: string, v: string) => bit(state(id) === undefined ? null : (state(id) === v) === (op === '==')))
    .replace(new RegExp(`states\\(${q}\\)\\s*\\|\\s*(?:float|int)(?:\\([^)]*\\))?\\s*(<=|>=|<|>)\\s*(-?\\d+(?:\\.\\d+)?)`, 'g'), (_, id: string, op: string, v: string) => { const n = Number(state(id)), x = Number(v); return bit(state(id) === undefined || !Number.isFinite(n) ? null : op === '<' ? n < x : op === '>' ? n > x : op === '<=' ? n <= x : n >= x); })
    .replace(new RegExp(`trigger\\.id\\s*(==|!=)${q}`, 'g'), (_, op: string, v: string) => bit(trigger.includes(v) === (op === '==')))
    .trim();
  // Il ne reste que des oui, des non et des mots de liaison.
  const words = left.replace(/[()]/g, (c) => ` ${c} `).split(/\s+/).filter(Boolean);
  if (!words.length || words.some((w) => !/^(?:true|false|null|and|or|not|\(|\))$/i.test(w))) return null;
  let i = 0;
  const any = (): Maybe => { const l = [all()]; while (words[i] === 'or') { i++; l.push(all()); } return some(l); };
  const all = (): Maybe => { const l = [one()]; while (words[i] === 'and') { i++; l.push(one()); } return every(l); };
  const one = (): Maybe => {
    const w = (words[i++] ?? '').toLowerCase();
    if (w === 'not') return not(one());
    if (w === '(') { const v = any(); i++; return v; }
    return w === 'true' ? true : w === 'false' ? false : null;
  };
  const v = any();
  return i >= words.length ? v : null;
}

export function holds(c: unknown, home: ForeHome, stage: Stage, when: Moment): Maybe {
  const { t, trigger } = when, at = (id: string) => stage.at(id, t), again = (x: unknown) => holds(x, home, stage, when);
  if (typeof c === 'string') return template(c, at, trigger);
  if (typeof c === 'boolean') return c;
  if (!isBag(c)) return null;
  if (c.enabled === false) return true;
  for (const key of ['and', 'or', 'not'] as const) if (c[key] !== undefined && c.condition === undefined) return again({ condition: key, conditions: c[key] });
  const inner = () => list(c.conditions).map(again);
  const number = (x: unknown): number | null => { if (x === undefined) return null; const n = typeof x === 'string' && x.includes('.') && at(x) ? Number(at(x)!.state) : Number(x); return Number.isFinite(n) ? n : NaN; };
  switch (c.condition) {
    case 'and': return every(inner());
    case 'or': return some(inner());
    case 'not': return not(some(inner()));
    case 'trigger': return words(c.id).some((x) => trigger.includes(x)) || list(c.id).some((x) => trigger.includes(String(x)));
    case 'template': return template(String(c.value_template ?? ''), at, trigger);
    case 'state': {
      const ids = words(c.entity_id), wanted = list(c.state).map((x) => String(x === true ? 'on' : x === false ? 'off' : x)), wait = span(c.for);
      if (!ids.length || wait === null) return null;
      const each = ids.map((id): Maybe => {
        const s = at(id);
        if (!s || s.state === 'unavailable' || s.state === 'unknown') return null;
        // Le soleil suit l'heure qu'on imagine.
        const is = id === 'sun.sun' && !c.attribute ? (sunAt(t, home.place.lat, home.place.lon).elevation > EDGE ? 'above_horizon' : 'below_horizon') : c.attribute ? String(s.attributes?.[String(c.attribute)]) : s.state;
        if (!wanted.includes(is) && !wanted.some((w) => home.live[w]?.state === is)) return false;
        const since = wait ? stage.since(id, t) : null;
        return since !== null ? t - since >= wait : true;
      });
      return c.match === 'any' ? some(each) : every(each);
    }
    case 'numeric_state': {
      const above = number(c.above), below = number(c.below);
      if (c.value_template !== undefined || Number.isNaN(above) || Number.isNaN(below)) return null;
      return every(words(c.entity_id).map((id): Maybe => {
        const s = at(id), v = id === 'sun.sun' && c.attribute === 'elevation' ? sunAt(t, home.place.lat, home.place.lon).elevation : Number(c.attribute ? s?.attributes?.[String(c.attribute)] : s?.state);
        return Number.isFinite(v) ? (above === null || v > above) && (below === null || v < below) : null;
      }));
    }
    case 'time': {
      const d = new Date(t), now = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(), of = (x: unknown) => { const k = clocks(x, home.live)[0]; return k ? k.h * 3600 + k.m * 60 + k.s : null; };
      const after = c.after === undefined ? 0 : of(c.after), before = c.before === undefined ? 86_400 : of(c.before);
      if (after === null || before === null) return null;
      const days = words(c.weekday);
      if (days.length && !days.includes(WEEK[d.getDay()])) return false;
      return after < before ? now >= after && now < before : now >= after || now < before;
    }
    case 'sun': {
      const limit = (event: unknown, offset: unknown) => { const s = sunEvent(t, home.place, event), k = span(offset); return s === null || k === null ? null : s + k; };
      const after = c.after ? limit(c.after, c.after_offset) : -Infinity, before = c.before ? limit(c.before, c.before_offset) : Infinity;
      if (after === null || before === null) return null;
      // « Après le coucher, avant le lever » : la nuit, d'un jour à l'autre.
      return c.after === 'sunset' && c.before === 'sunrise' ? t >= after || t < before : t >= after && t < before;
    }
    case 'zone': {
      const zones = words(c.zone);
      return every(words(c.entity_id).map((id): Maybe => { const s = at(id)?.state; return s === undefined ? null : zones.some((z) => (z === 'zone.home' ? s === 'home' : s === (home.live[z]?.attributes?.friendly_name ?? z.slice(5)))); }));
    }
    default: return null;
  }
}

// ── Les actions ─────────────────────────────────────────────────────────────

/** Un changement que l'automatisation fera, et quand. */
export interface Effect { t: number; id: string; state: HassState }
export interface Outcome {
  effects: Effect[];
  /** Une partie n'a pas pu être lue : elle fera peut-être autre chose. */
  unsure: boolean;
  /** Ses conditions ne seront pas remplies : elle ne partira pas. `null` : on ne sait pas. */
  runs: Maybe;
}

const TINTS = ['rgb_color', 'rgbw_color', 'rgbww_color', 'hs_color', 'xy_color', 'color_temp', 'color_temp_kelvin', 'color_name'];
/** Services sans effet visible : ils ne rendent pas la suite incertaine. */
const QUIET = /^(?:notify|persistent_notification|tts|logbook|system_log|mqtt|input_text|input_number|input_datetime|input_select|input_button|counter|timer|automation|homeassistant\.(?:update_entity|reload\w*)|update|recorder|todo|button|assist_satellite|remote|camera|calendar|conversation|rest_command|shell_command|browser_mod|number|select|text|variable|var|ai_task|google_assistant_sdk|telegram_bot|pyscript|python_script|event|adaptive_lighting|browser)(?:\.|$)/;

/** Ce que devient un appareil quand on lui demande cela ; `null` : on ne sait pas, ou rien ne change. */
export function effect(id: string, service: string, data: Bag, now: HassState | undefined): HassState | null {
  if (!now) return null;
  const domain = domainOf(id), [, verb = ''] = service.split('.'), a = { ...now.attributes } as Bag, as = (state: string, more: Bag = {}): HassState => ({ state, attributes: { ...a, ...more } });
  const lit = isOn(now.state), on = verb === 'turn_on' || (verb === 'toggle' && !lit), off = verb === 'turn_off' || (verb === 'toggle' && lit);
  switch (domain) {
    case 'light': {
      if (off) { delete a.brightness; return as('off'); }
      if (!on) return null;
      const tint = TINTS.filter((k) => data[k] !== undefined && !templated(data[k]));
      if (tint.length) for (const k of TINTS) delete a[k];
      const pct = Number(data.brightness_pct), level = Number(data.brightness);
      if (Number.isFinite(pct) && data.brightness_pct !== undefined) a.brightness = Math.round((pct * 255) / 100); else if (Number.isFinite(level) && data.brightness !== undefined) a.brightness = level;
      if (data.kelvin !== undefined) { for (const k of TINTS) delete a[k]; a.color_temp_kelvin = Number(data.kelvin); }
      if (a.brightness === 0) return as('off');
      return as('on', Object.fromEntries(tint.map((k) => [k, data[k]])));
    }
    case 'cover': case 'valve': {
      const [open, closed] = ['open', 'closed'], known = typeof a.current_position === 'number', place = (p: number) => as(p > 0 ? open : closed, known || verb.startsWith('set_') ? { current_position: p } : {});
      if (/^set_\w*position$/.test(verb)) { const p = Number(data.position); return Number.isFinite(p) ? place(p) : null; }
      if (/^open_/.test(verb) || (on && verb !== 'toggle')) return place(100);
      if (/^close_/.test(verb) || (off && verb !== 'toggle')) return place(0);
      return verb === 'toggle' ? place(now.state === closed ? 100 : 0) : null;
    }
    case 'lock': return verb === 'lock' ? as('locked') : verb === 'unlock' || verb === 'open' ? as('unlocked') : null;
    case 'media_player': return off || verb === 'media_stop' ? as('off') : verb === 'play_media' || verb === 'media_play' ? as('playing') : verb === 'media_pause' ? as('paused') : on ? as('on') : null;
    case 'climate': case 'water_heater': {
      const mode = typeof data.hvac_mode === 'string' && !templated(data.hvac_mode) ? data.hvac_mode : null, target = Number(data.temperature), usual = list(a.hvac_modes).find((m) => m === 'heat' || m === 'heat_cool' || m === 'auto');
      if (off) return as('off');
      if (on) return as(now.state === 'off' ? String(usual ?? 'heat') : now.state);
      if (verb === 'set_hvac_mode') return mode ? as(mode) : null;
      if (verb === 'set_temperature') return Number.isFinite(target) && data.temperature !== undefined ? as(mode ?? now.state, { temperature: target }) : null;
      return verb === 'set_preset_mode' && typeof data.preset_mode === 'string' ? as(now.state, { preset_mode: data.preset_mode }) : null;
    }
    case 'vacuum': return verb === 'start' ? as('cleaning') : verb === 'return_to_base' || verb === 'stop' ? as('docked') : null;
    case 'alarm_control_panel': {
      if (verb === 'alarm_disarm' || verb === 'disarm') return as('disarmed');
      const mode = verb === 'arm' ? String(data.mode ?? 'away') : /^alarm_arm_(\w+)$/.exec(verb)?.[1];
      return mode ? as(`armed_${mode}`) : null;
    }
    default: return on ? as('on') : off ? as('off') : null;
  }
}

/** Déroule une automatisation à l'heure dite, sur la maison telle qu'elle devrait être. */
export function play(config: unknown, run: Run, home: ForeHome, stage: Stage): Outcome {
  const out: Outcome = { effects: [], unsure: false, runs: true };
  if (!isBag(config)) return { ...out, runs: null, unsure: true };
  let t = run.t;
  // Ce que ses propres gestes ont déjà changé compte pour la suite.
  const mine = new Map<string, HassState>(), view: Stage = { at: (id, at) => mine.get(id) ?? stage.at(id, at), since: (id, at) => (mine.has(id) ? at : stage.since(id, at)) };
  const asks = (c: unknown) => holds(c, home, view, { t, trigger: run.trigger });
  const does = (id: string, state: HassState | null) => {
    if (!state) return;
    mine.set(id, state);
    out.effects.push({ t, id, state });
    // Un groupe entraîne ses lampes.
    const members = home.live[id]?.attributes?.entity_id;
    if (Array.isArray(members) && domainOf(id) !== 'scene') for (const m of members) if (typeof m === 'string' && domainOf(m) === domainOf(id) && home.live[m]) { const s = state.state === 'on' || state.state === 'off' ? effect(m, `${domainOf(m)}.turn_${state.state}`, {}, view.at(m, t)) : null; if (s) { mine.set(m, s); out.effects.push({ t, id: m, state: s }); } }
  };
  /** Faux : on s'arrête là. */
  const steps = (raw: unknown, depth: number): boolean => {
    if (depth > 10) { out.unsure = true; return false; }
    for (const s of list(raw)) {
      if (typeof s === 'string') { const v = asks(s); if (v !== true) { if (v === null) out.unsure = true; return false; } continue; }
      if (!isBag(s) || s.enabled === false) continue;
      if (s.delay !== undefined) { const d = templated(s.delay) ? null : span(s.delay); if (d === null) { out.unsure = true; return false; } t += d; continue; }
      if (s.stop !== undefined) return false;
      if (s.wait_template !== undefined || s.wait_for_trigger !== undefined) { out.unsure = true; return false; }
      if (s.if !== undefined) {
        const v = every(list(s.if).map(asks));
        if (v === null) { out.unsure = true; continue; }
        if (!steps(v ? s.then : s.else, depth + 1)) return false;
        continue;
      }
      if (s.choose !== undefined) {
        let done = false;
        for (const o of list(s.choose)) {
          const v = isBag(o) ? every(list(o.conditions ?? o.condition).map(asks)) : null;
          if (v === false) continue;
          done = true;
          if (v === null) out.unsure = true; else if (!steps((o as Bag).sequence, depth + 1)) return false;
          break;
        }
        if (!done && s.default !== undefined && !steps(s.default, depth + 1)) return false;
        continue;
      }
      if (s.repeat !== undefined) {
        const r = isBag(s.repeat) ? s.repeat : {}, n = Number(r.count);
        if (!Number.isFinite(n) || r.count === undefined || n > 50) { out.unsure = true; continue; }
        for (let k = 0; k < n; k++) if (!steps(r.sequence, depth + 1)) return false;
        continue;
      }
      if (s.parallel !== undefined) { const start = t; let end = t; for (const b of list(s.parallel)) { t = start; steps(isBag(b) && b.sequence !== undefined ? b.sequence : [b], depth + 1); end = Math.max(end, t); } t = end; continue; }
      if (s.sequence !== undefined && s.action === undefined && s.service === undefined) { if (!steps(s.sequence, depth + 1)) return false; continue; }
      if (typeof s.scene === 'string') { scene(s.scene); continue; }
      const service = s.action ?? s.service;
      if (service === undefined) {
        if (s.condition !== undefined || s.and !== undefined || s.or !== undefined || s.not !== undefined) { const v = asks(s); if (v !== true) { if (v === null) out.unsure = true; return false; } }
        // Une action « sur un appareil », écrite par l'éditeur visuel.
        else if (typeof s.device_id === 'string' && typeof s.type === 'string') { const id = typeof s.entity_id === 'string' && home.live[s.entity_id] ? s.entity_id : home.ofDevice(s.device_id).find((x) => x.startsWith(`${String(s.domain)}.`)); if (id) call(`${String(s.domain)}.${s.type === 'open' || s.type === 'close' ? `${s.type}_cover` : s.type}`, [id], s, depth); else out.unsure = true; }
        continue;
      }
      if (templated(service) || typeof service !== 'string') { out.unsure = true; continue; }
      const target = isBag(s.target) ? s.target : {}, data = isBag(s.data) ? s.data : {}, domain = domainOf(service);
      const given = [target.entity_id, data.entity_id, s.entity_id], same = (x: string) => domain === 'homeassistant' || x.startsWith(`${domain}.`);
      if (given.some((x) => list(x).some(templated)) || target.label_id !== undefined || target.floor_id !== undefined) out.unsure = true;
      const ids = given.flatMap(words).filter((x) => !templated(x));
      for (const x of words(target.area_id)) ids.push(...home.ofArea(x).filter(same));
      for (const x of words(target.device_id)) ids.push(...home.ofDevice(x).filter(same));
      call(service, ids, data, depth);
    }
    return true;
  };
  const scene = (id: string) => { const all = home.scene(id); if (!all) { out.unsure = true; return; } for (const [x, state] of Object.entries(all)) does(x, state); };
  const call = (service: string, ids: string[], data: Bag, depth: number) => {
    const domain = domainOf(service);
    if (service === 'scene.apply' && isBag(data.entities)) { for (const [x, v] of Object.entries(data.entities)) { const state = isBag(v) ? String(v.state ?? 'on') : v === true ? 'on' : v === false ? 'off' : String(v); does(x, home.live[x] ? { state, attributes: { ...home.live[x].attributes, ...(isBag(v) ? v : {}) } } : null); } return; }
    if (domain === 'script' && !['script.turn_on', 'script.toggle', 'script.turn_off', 'script.reload'].includes(service)) { const inner = home.script(service); if (inner) steps(inner, depth + 1); else out.unsure = true; return; }
    if (service === 'alarmo.arm' || service === 'alarmo.disarm') ids = ids.length ? ids : ['alarm_control_panel.alarmo'];
    if (QUIET.test(service)) return;
    if (!ids.length) { if (domain !== 'scene' || service !== 'scene.create') out.unsure = true; return; }
    for (const id of ids) {
      if (id.startsWith('scene.')) scene(id);
      else if (id.startsWith('script.')) { const inner = home.script(id); if (service !== 'script.turn_off') { if (inner) steps(inner, depth + 1); else out.unsure = true; } }
      else if (id === 'all') { for (const x of Object.keys(home.live)) if (x.startsWith(`${domain}.`)) does(x, effect(x, service, data, view.at(x, t))); }
      else { const s = effect(id, service, data, view.at(id, t)); if (s) does(id, s); else if (home.live[id]) out.unsure = true; }
    }
  };
  const ok = every(list(config.conditions ?? config.condition).map(asks));
  if (ok === false) return { effects: [], unsure: false, runs: false };
  steps(config.actions ?? config.action, 0);
  return ok === null ? { effects: out.effects, unsure: true, runs: null } : out;
}
