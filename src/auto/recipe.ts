/**
 * auto/recipe.ts — une automatisation qui tient en une phrase.
 *
 * « Quand Mouvement couloir détecte quelqu'un, allumer Plafonnier, seulement la
 * nuit, puis éteindre 2 min après. » On choisit parmi ce qui a un sens pour les
 * deux appareils reliés, et la phrase devient une vraie automatisation de Home
 * Assistant, la même que si on l'avait écrite dans son éditeur.
 */
import { t, type StringKey } from '../i18n';

type Bag = Record<string, unknown>;
interface State { state: string; attributes?: Record<string, unknown> }

export type WhenKind =
  | 'seen' | 'quiet' | 'opens' | 'closes' | 'left' | 'alert' | 'on' | 'off' | 'stays' | 'above' | 'below'
  | 'arrives' | 'leaves' | 'plays' | 'stops' | 'unlocks' | 'locks' | 'pressed' | 'armed' | 'disarmed' | 'rings' | 'docked'
  | 'sunset' | 'sunrise' | 'time' | 'empty' | 'back';
export type ThenKind = 'on' | 'off' | 'toggle' | 'open' | 'close' | 'lock' | 'play' | 'pause' | 'heat' | 'cut' | 'press' | 'run' | 'scene' | 'start' | 'dock' | 'notify';
export type Only = 'always' | 'night' | 'day' | 'home' | 'away' | 'weekdays' | 'weekend';

export interface Recipe {
  when: { kind: WhenKind; entities: string[]; at?: number | string };
  /** `level` : une intensité en %, ou des degrés. `service` : le téléphone à prévenir. */
  then: { kind: ThenKind; entities: string[]; level?: number; service?: string };
  only: Only;
  /** Faire l'inverse, tant de minutes après la fin du déclencheur. `null` : non. */
  undo: number | null;
}

interface WhenSpec {
  label: StringKey;
  /** L'état attendu ; un tableau : l'un d'eux. */
  to?: string | string[];
  from?: string;
  numeric?: 'above' | 'below';
  /** Ce que règle `at` : des minutes d'attente, un seuil, une heure. */
  at?: 'minutes' | 'value' | 'clock';
  /** Ce qui y met fin. */
  end?: WhenKind;
  /** Sans appareil : le soleil, l'heure, la maison vide. */
  outside?: boolean;
}

const WHEN: Record<WhenKind, WhenSpec> = {
  seen: { label: 'autoWhenSeen', to: 'on', end: 'quiet' },
  quiet: { label: 'autoWhenQuiet', to: 'off', at: 'minutes' },
  opens: { label: 'autoWhenOpens', to: ['on', 'open'], end: 'closes' },
  closes: { label: 'autoWhenCloses', to: ['off', 'closed'] },
  left: { label: 'autoWhenLeft', to: ['on', 'open'], at: 'minutes', end: 'closes' },
  alert: { label: 'autoWhenAlert', to: 'on' },
  on: { label: 'autoWhenOn', to: 'on', end: 'off' },
  off: { label: 'autoWhenOff', to: 'off' },
  stays: { label: 'autoWhenStays', to: 'on', at: 'minutes' },
  above: { label: 'autoWhenAbove', numeric: 'above', at: 'value', end: 'below' },
  below: { label: 'autoWhenBelow', numeric: 'below', at: 'value', end: 'above' },
  arrives: { label: 'autoWhenArrives', to: 'home' },
  leaves: { label: 'autoWhenLeaves', from: 'home' },
  plays: { label: 'autoWhenPlays', to: 'playing', end: 'stops' },
  stops: { label: 'autoWhenStops', to: ['paused', 'idle', 'off', 'standby'] },
  unlocks: { label: 'autoWhenUnlocks', to: 'unlocked', end: 'locks' },
  locks: { label: 'autoWhenLocks', to: 'locked' },
  pressed: { label: 'autoWhenPressed' },
  armed: { label: 'autoWhenArmed', to: ['armed_away', 'armed_home', 'armed_night'] },
  disarmed: { label: 'autoWhenDisarmed', to: 'disarmed' },
  rings: { label: 'autoWhenRings', to: 'triggered' },
  docked: { label: 'autoWhenDocked', to: 'docked' },
  sunset: { label: 'autoWhenSunset', outside: true },
  sunrise: { label: 'autoWhenSunrise', outside: true },
  time: { label: 'autoWhenTime', at: 'clock', outside: true },
  empty: { label: 'autoWhenEmpty', outside: true },
  back: { label: 'autoWhenBack', outside: true },
};
export const OUTSIDE_WHENS: WhenKind[] = ['sunset', 'sunrise', 'time', 'back', 'empty'];

interface ThenSpec { label: StringKey; service: string; inverse?: ThenKind; level?: 'percent' | 'degrees' }
/** `*` : le domaine de l'appareil. */
const THEN: Record<ThenKind, ThenSpec> = {
  on: { label: 'autoThenOn', service: '*.turn_on', inverse: 'off' },
  off: { label: 'autoThenOff', service: '*.turn_off', inverse: 'on' },
  toggle: { label: 'autoThenToggle', service: '*.toggle' },
  open: { label: 'autoThenOpen', service: '*.open_*', inverse: 'close' },
  close: { label: 'autoThenClose', service: '*.close_*', inverse: 'open' },
  lock: { label: 'autoThenLock', service: 'lock.lock' },
  play: { label: 'autoThenPlay', service: 'media_player.media_play', inverse: 'pause' },
  pause: { label: 'autoThenPause', service: 'media_player.media_pause', inverse: 'play' },
  heat: { label: 'autoThenHeat', service: 'climate.set_temperature', level: 'degrees' },
  cut: { label: 'autoThenCut', service: 'climate.turn_off', inverse: 'on' },
  press: { label: 'autoThenPress', service: '*.press' },
  run: { label: 'autoThenRun', service: 'script.turn_on' },
  scene: { label: 'autoThenScene', service: 'scene.turn_on' },
  start: { label: 'autoThenStart', service: 'vacuum.start', inverse: 'dock' },
  dock: { label: 'autoThenDock', service: 'vacuum.return_to_base', inverse: 'start' },
  notify: { label: 'autoThenNotify', service: 'notify' },
};

const ONLY: Record<Only, StringKey> = {
  always: 'autoOnlyAlways', night: 'autoOnlyNight', day: 'autoOnlyDay', home: 'autoOnlyHome', away: 'autoOnlyAway', weekdays: 'autoOnlyWeekdays', weekend: 'autoOnlyWeekend',
};

const domainOf = (id: string) => id.split('.')[0];
const cls = (s: State | undefined) => String(s?.attributes?.device_class ?? '');
const MOTION = ['motion', 'occupancy', 'presence', 'moving', 'sound', 'vibration'];
const OPENING = ['door', 'garage_door', 'window', 'opening', 'lock'];
const ALERT = ['smoke', 'gas', 'carbon_monoxide', 'moisture', 'problem', 'safety', 'tamper', 'battery', 'heat', 'cold'];

export const isMotion = (id: string, s: State | undefined) => domainOf(id) === 'binary_sensor' && MOTION.slice(0, 4).includes(cls(s));
export const isOpening = (id: string, s: State | undefined) => domainOf(id) === 'binary_sensor' && OPENING.slice(0, 4).includes(cls(s));
export const isAlert = (id: string, s: State | undefined) => domainOf(id) === 'binary_sensor' && ALERT.slice(0, 4).includes(cls(s));

/** Ce qui peut arriver à un appareil, le plus parlant en premier. */
export function whensFor(id: string, s: State | undefined): WhenKind[] {
  switch (domainOf(id)) {
    case 'binary_sensor': {
      const c = cls(s);
      return MOTION.includes(c) ? ['seen', 'quiet'] : OPENING.includes(c) ? ['opens', 'closes', 'left'] : ALERT.includes(c) ? ['alert', 'off'] : ['on', 'off', 'stays'];
    }
    case 'light': case 'switch': case 'input_boolean': case 'fan': case 'siren': case 'humidifier': return ['on', 'off', 'stays'];
    case 'cover': case 'valve': return ['opens', 'closes', 'left'];
    case 'lock': return ['unlocks', 'locks'];
    case 'person': case 'device_tracker': return ['arrives', 'leaves'];
    case 'media_player': return ['plays', 'stops'];
    case 'event': case 'button': case 'input_button': return ['pressed'];
    case 'alarm_control_panel': return ['armed', 'disarmed', 'rings'];
    case 'vacuum': return ['docked'];
    case 'sensor': case 'number': case 'input_number': return s && s.state.trim() !== '' && Number.isFinite(Number(s.state)) ? ['above', 'below'] : [];
    default: return [];
  }
}

/** Ce qu'on peut demander à un appareil. Une serrure se ferme toute seule, elle ne s'ouvre pas toute seule. */
export function thensFor(id: string): ThenKind[] {
  switch (domainOf(id)) {
    case 'light': case 'switch': case 'input_boolean': case 'fan': case 'siren': case 'humidifier': return ['on', 'off', 'toggle'];
    case 'cover': case 'valve': return ['open', 'close'];
    case 'lock': return ['lock'];
    case 'media_player': return ['play', 'pause', 'on', 'off'];
    case 'climate': return ['heat', 'cut'];
    case 'button': case 'input_button': return ['press'];
    case 'script': return ['run'];
    case 'scene': return ['scene'];
    case 'vacuum': return ['start', 'dock'];
    default: return [];
  }
}

export const whenNeeds = (k: WhenKind) => WHEN[k].at;
export const thenNeeds = (k: ThenKind, id = '') => THEN[k].level ?? (k === 'on' && domainOf(id) === 'light' ? 'percent' : undefined);

/** Peut-on faire l'inverse après ? Une fois le déclencheur passé, ou un moment plus tard s'il n'a pas de fin (une heure, le soleil). */
export const canUndo = (r: Recipe): boolean => !!THEN[r.then.kind].inverse && r.then.kind !== 'toggle';
export const undoTimes = (r: Recipe): number[] => (WHEN[r.when.kind].end ? [0, 1, 2, 5, 10, 30] : [5, 10, 20, 30, 60, 120]);

export function onlysFor(r: Recipe): Only[] {
  const k = r.when.kind;
  if (k === 'time') return ['always', 'weekdays', 'weekend', 'home'];
  if (k === 'sunset' || k === 'sunrise') return ['always', 'home', 'away', 'weekdays', 'weekend'];
  if (k === 'empty') return ['always', 'night', 'day'];
  return ['always', 'night', 'day', 'home', 'away'];
}

// ── Relier deux appareils ───────────────────────────────────────────────────

const round = (v: number) => (Math.abs(v) >= 100 ? Math.round(v / 10) * 10 : Math.round(v));

/** Les réglages qu'on choisirait le plus souvent pour ce lien. */
export function sensible(r: Recipe, states: Record<string, State | undefined>): Recipe {
  const { when, then } = r, need = WHEN[when.kind].at, a = when.entities[0], b = then.entities[0] ?? '';
  const out: Recipe = { when: { ...when }, then: { ...then }, only: 'always', undo: null };
  if (need === 'minutes') out.when.at = when.kind === 'left' ? 10 : when.kind === 'stays' ? 60 : 10;
  else if (need === 'value') out.when.at = round(Number(states[a]?.state ?? 0) * (when.kind === 'above' ? 1.08 : 0.92));
  else if (need === 'clock') out.when.at = '07:30';
  else delete out.when.at;
  if (then.kind === 'heat') out.then.level = 19;
  const light = b.startsWith('light.') && then.kind === 'on';
  if (light && ['seen', 'opens', 'back', 'arrives'].includes(when.kind)) out.only = 'night';
  if (when.kind === 'seen' && then.kind === 'on') out.undo = 2;
  if (then.kind === 'cut' && (when.kind === 'opens' || when.kind === 'left')) { out.when = { ...out.when, kind: 'left', at: 2 }; out.undo = 0; }
  if (then.kind === 'on' && when.kind === 'above' && !light) out.undo = 0;
  return out;
}

/** Deux pastilles touchées l'une après l'autre. `null` : ces deux-là ne peuvent rien se dire. */
export function linkOf(first: string, second: string, states: Record<string, State | undefined>): Recipe | null {
  const make = (a: string, b: string): Recipe | null => {
    const w = whensFor(a, states[a])[0], h = thensFor(b)[0];
    return w && h && a !== b ? sensible({ when: { kind: w, entities: [a] }, then: { kind: preferred(w, b, h), entities: [b] }, only: 'always', undo: null }, states) : null;
  };
  // La première commande, sauf si seule la seconde sait prévenir.
  return make(first, second) ?? make(second, first);
}

/** Une fenêtre ouverte coupe le chauffage plutôt qu'elle ne le règle ; un film qui commence éteint. */
function preferred(when: WhenKind, target: string, first: ThenKind): ThenKind {
  const d = domainOf(target);
  if (d === 'climate' && (when === 'opens' || when === 'left' || when === 'leaves')) return 'cut';
  if (d === 'light' && (when === 'plays' || when === 'leaves')) return 'off';
  if (d === 'media_player') return 'pause';
  if (d === 'cover' && (when === 'plays' || when === 'leaves')) return 'close';
  return first;
}

export const fromOutside = (kind: WhenKind, target: string, states: Record<string, State | undefined>): Recipe | null => {
  const all = thensFor(target);
  if (!all.length) return null;
  const d = domainOf(target);
  const then: ThenKind = d === 'cover' ? (kind === 'sunset' || kind === 'empty' ? 'close' : 'open')
    : kind === 'empty' ? (d === 'climate' ? 'cut' : all.includes('off') ? 'off' : all.includes('start') ? 'start' : all[0])
    : kind === 'sunrise' && all.includes('off') ? 'off' : all[0];
  return sensible({ when: { kind, entities: [] }, then: { kind: then, entities: [target] }, only: 'always', undo: null }, states);
};

export function toPhone(source: string, service: string, states: Record<string, State | undefined>): Recipe | null {
  const all = whensFor(source, states[source]);
  if (!all.length) return null;
  // Une porte qui s'ouvre n'inquiète personne ; une porte restée ouverte, si.
  return sensible({ when: { kind: all.includes('left') ? 'left' : all[0], entities: [source] }, then: { kind: 'notify', entities: [], service }, only: 'always', undo: null }, states);
}

// ── En toutes lettres ───────────────────────────────────────────────────────

const fill = (key: StringKey, vars: Record<string, string>) => t(key).replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
export const andList = (names: string[], link: StringKey = 'autoAnd'): string => (names.length < 2 ? names[0] ?? '' : names.length > 3 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : `${names.slice(0, -1).join(', ')} ${t(link)} ${names[names.length - 1]}`);

export const whenLabel = (k: WhenKind) => t(WHEN[k].label);
export const thenLabel = (k: ThenKind) => t(THEN[k].label);
export const onlyLabel = (k: Only) => t(ONLY[k]);

export function whenText(r: Recipe, name: (id: string) => string, unit = ''): string {
  const spec = WHEN[r.when.kind], verb = fill(spec.label, { n: String(r.when.at ?? ''), u: unit ? ` ${unit}` : '' });
  return spec.outside ? verb : fill('autoWhen', { x: andList(r.when.entities.map(name), r.when.kind === 'quiet' ? 'autoAnd' : 'autoOr'), verb });
}

export function thenText(r: Recipe, name: (id: string) => string): string {
  const { kind, level } = r.then;
  if (kind === 'notify') return t('autoThenNotify');
  const extra = level === undefined ? '' : THEN[kind].level === 'degrees' ? ` ${fill('autoAtDegrees', { n: String(level) })}` : ` ${fill('autoAtPercent', { n: String(level) })}`;
  return `${thenLabel(kind)} ${andList(r.then.entities.map(name))}${extra}`;
}

/** La phrase entière : c'est aussi le nom de l'automatisation dans Home Assistant. */
export function sentence(r: Recipe, name: (id: string) => string, unit = ''): string {
  const head = whenText(r, name, unit), only = r.only === 'always' ? '' : ` (${onlyLabel(r.only)})`;
  return `${head.charAt(0).toUpperCase()}${head.slice(1)}, ${thenText(r, name)}${only}`;
}

// ── Pour Home Assistant ─────────────────────────────────────────────────────

/** Depuis 2024.10, Home Assistant écrit « triggers » et « action » ; avant, « trigger » et « service ». */
export const speaksPlural = (version: string | undefined): boolean => {
  const [y, m] = (version ?? '').split('.').map(Number);
  return !(y < 2024 || (y === 2024 && m < 10));
};

export function toConfig(r: Recipe, alias: string, version?: string): Bag {
  const modern = speaksPlural(version), P = modern ? 'trigger' : 'platform', S = modern ? 'action' : 'service';
  const pack = (x: string[]) => (x.length === 1 ? x[0] : x);
  const minutes = (n: number) => ({ minutes: n });
  const trigger = (kind: WhenKind, wait?: number): Bag => {
    const w = WHEN[kind], ids = pack(r.when.entities);
    if (kind === 'sunset' || kind === 'sunrise') return { [P]: 'sun', event: kind };
    if (kind === 'time') return { [P]: 'time', at: `${String(r.when.at)}:00` };
    if (kind === 'empty') return { [P]: 'numeric_state', entity_id: 'zone.home', below: 1 };
    if (kind === 'back') return { [P]: 'numeric_state', entity_id: 'zone.home', above: 0 };
    if (kind === 'pressed') return { [P]: 'state', entity_id: ids, not_from: ['unavailable', 'unknown'], not_to: ['unavailable', 'unknown'] };
    if (w.numeric) return { [P]: 'numeric_state', entity_id: ids, [w.numeric]: Number(r.when.at), ...(wait ? { for: minutes(wait) } : {}) };
    const hold = wait ?? (w.at === 'minutes' ? Number(r.when.at) : 0);
    // Un capteur dit « on », un volet dit « open » : on n'écrit que ce que cet appareil sait dire.
    const cover = r.when.entities.some((id) => /^(cover|valve)\./.test(id));
    const to = Array.isArray(w.to) ? (kind === 'opens' || kind === 'left' || kind === 'closes' ? w.to[cover ? 1 : 0] : w.to) : w.to;
    return { [P]: 'state', entity_id: ids, ...(w.from ? { from: w.from } : {}), ...(to ? { to } : {}), ...(hold ? { for: minutes(hold) } : {}) };
  };
  const step = (kind: ThenKind, level?: number): Bag[] => {
    if (kind === 'notify') {
      const message = alias.split(', ').slice(0, -1).join(', ') || alias;
      return r.then.service
        ? [{ [S]: r.then.service, data: { title: 'Owlnest', message } }]
        : [{ [S]: 'persistent_notification.create', data: { title: 'Owlnest', message } }];
    }
    const by = new Map<string, string[]>();
    for (const id of r.then.entities) by.set(domainOf(id), [...(by.get(domainOf(id)) ?? []), id]);
    return [...by].map(([domain, ids]) => {
      const service = THEN[kind].service.replace('*', domain).replace('_*', domain === 'valve' ? '_valve' : '_cover');
      const data = kind === 'heat' ? { temperature: level ?? 19 } : kind === 'on' && domain === 'light' && level ? { brightness_pct: level } : null;
      return { [S]: service, target: { entity_id: pack(ids) }, ...(data ? { data } : {}) };
    });
  };
  const only: Record<Only, Bag | null> = {
    always: null,
    night: { condition: 'state', entity_id: 'sun.sun', state: 'below_horizon' },
    day: { condition: 'state', entity_id: 'sun.sun', state: 'above_horizon' },
    home: { condition: 'numeric_state', entity_id: 'zone.home', above: 0 },
    away: { condition: 'numeric_state', entity_id: 'zone.home', below: 1 },
    weekdays: { condition: 'time', weekday: ['mon', 'tue', 'wed', 'thu', 'fri'] },
    weekend: { condition: 'time', weekday: ['sat', 'sun'] },
  };
  const actions = step(r.then.kind, r.then.level), end = WHEN[r.when.kind].end, inverse = THEN[r.then.kind].inverse;
  const undo = r.undo !== null && inverse && (end || r.undo > 0);
  if (undo && !end) actions.push({ delay: minutes(r.undo!) }, ...step(inverse));
  else if (undo && end) {
    // Avec plusieurs détecteurs, c'est quand le dernier s'est tu qu'on éteint.
    if (r.when.entities.length > 1 && !WHEN[end].numeric) {
      const calm = Array.isArray(WHEN[end].to) ? WHEN[end].to![0] : WHEN[end].to;
      actions.push({ wait_template: `{{ ${r.when.entities.map((id) => `is_state('${id}', '${String(calm)}')`).join(' and ')} }}` });
      if (r.undo) actions.push({ delay: minutes(r.undo) });
    } else actions.push({ wait_for_trigger: [trigger(end, r.undo || 0)] });
    actions.push(...step(inverse));
  }
  const cond = only[r.only] ? [only[r.only]!] : [];
  // Plus personne : tous les détecteurs, pas seulement celui qui vient de se taire.
  if (r.when.kind === 'quiet' && r.when.entities.length > 1) cond.push({ condition: 'state', entity_id: r.when.entities, state: 'off' });
  return {
    alias,
    description: t('autoMadeWith'),
    [modern ? 'triggers' : 'trigger']: [trigger(r.when.kind)],
    [modern ? 'conditions' : 'condition']: cond,
    [modern ? 'actions' : 'action']: actions,
    // Un nouveau passage relance le compte à rebours.
    mode: undo ? 'restart' : 'single',
  };
}

/** L'action seule, pour l'essayer tout de suite. */
export function trial(r: Recipe): { domain: string; service: string; data: Bag }[] {
  const c = toConfig({ ...r, undo: null, only: 'always' }, t('autoTrial'), '2026.1') as { actions: Bag[] };
  return c.actions.map((a) => {
    const [domain, service] = String(a.action).split('.');
    return { domain, service, data: { ...((a.target as Bag | undefined) ?? {}), ...((a.data as Bag | undefined) ?? {}) } };
  });
}
