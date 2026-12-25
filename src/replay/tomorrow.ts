/**
 * Rassembler demain : tout ce que Home Assistant sait déjà de la suite, posé
 * sur les habitudes de la maison. Le calcul est dans `ahead.ts` et
 * `auto/foresee.ts` ; ici, on pose les questions, toutes à la fois.
 */
import type { Hass, HassState } from '../types';
import { readAutomation } from '../auto/links';
import { departures, play, type ForeHome, type Place, type Run } from '../auto/foresee';
import { linkHome, readConfigs, readScenes, stepsOf } from '../auto/read';
import { sceneStates } from '../moods/recipes';
import type { Sky } from '../season/cover';
import { readForecast, type Step } from '../talk/forecast';
import { Ahead, daysBefore, Days, hasHabits, MODEL_DAYS, skyAhead } from './ahead';
import { askHistory, domainOf, Past, readRows, type RawHistory } from './past';

const HOUR = 3_600_000;
/** Une automatisation dont on ne sait pas lire les conditions : elle partira si elle part déjà d'ordinaire à cette heure-là. */
const USUAL = 10 * 60_000;

export interface AheadAsk {
  hass: Hass;
  /** Les entités que la maison montre. */
  ids: string[];
  from: number;
  to: number;
  now: number;
  place: Place;
  /** L'entité météo de la carte ; `null` : elle n'en montre pas. */
  weather: string | null;
  devices: { id: string; name?: string | null }[];
  ofDevice: (device: string) => string[];
  ofArea: (area: string) => string[];
}
export interface Tomorrow { past: Past; /** Le temps annoncé, pour la neige au sol. */ sky: Sky[] }

/** Ce que Home Assistant a répondu. */
export interface Answers {
  /** Les états des derniers jours. */
  states: RawHistory;
  /** Les dernières heures, attributs compris. */
  rich: RawHistory;
  hours: Step[] | null;
  days: Step[] | null;
  configs: Map<string, unknown>;
  scripts: Map<string, unknown>;
  scenes: Map<string, unknown>;
}

/** Les automatisations en marche : celles qu'on a coupées ne partiront pas. */
export const running = (states: Record<string, HassState>) => Object.keys(states).filter((id) => id.startsWith('automation.') && states[id].state === 'on');

export async function lookAhead(ask: AheadAsk): Promise<Tomorrow> {
  const { hass, ids, now, weather } = ask, live = hass.states, quiet = <T>(p: Promise<T>, or: T) => p.catch((e) => { console.warn('[Owlnest] ahead', e); return or; });
  const known = ids.filter((id) => domainOf(id) !== 'weather'), used = known.filter((id) => hasHabits(id, live[id]?.attributes)), start = daysBefore(now, MODEL_DAYS);
  const autos = quiet(readConfigs(hass, running(live)), { configs: new Map<string, unknown>(), scripts: new Map<string, unknown>() })
    .then(async (c) => {
      // Une scène ne nous intéresse que si une automatisation à heure fixe la lance.
      const soon = [...c.configs].filter(([id, x]) => departures(id, x, ask.from, ask.to, { place: ask.place, live }).length).map(([, x]) => x);
      return { ...c, scenes: await quiet(readScenes(hass, [...soon, ...c.scripts.values()]), new Map<string, unknown>()) };
    });
  const [states, rich, hours, days, found] = await Promise.all([
    quiet(statesOf(hass, used, start, now), {} as RawHistory),
    askHistory(hass, known, Math.min(now - 24 * HOUR, daysBefore(ask.from, 2)), now),
    weather ? quiet(readForecast(hass, weather, 'hourly'), null) : null,
    weather ? quiet(readForecast(hass, weather, 'daily'), null) : null,
    autos,
  ]);
  return foretell(ask, { states, rich, hours, days, ...found });
}

/** Huit jours d'états, sans leurs attributs : ils pèseraient dix fois plus lourd. */
const statesOf = (hass: Hass, entity_ids: string[], from: number, to: number): Promise<RawHistory> => (entity_ids.length
  ? hass.callWS<RawHistory>({ type: 'history/history_during_period', start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(), entity_ids, minimal_response: true, no_attributes: true, significant_changes_only: false })
  : Promise.resolve({} as RawHistory));

/** De toutes ces réponses, la journée à venir. */
export function foretell(ask: AheadAsk, got: Answers): Tomorrow {
  const { ids, from, to, now, weather, place } = ask, live = ask.hass.states, ahead = new Ahead(from, to, live), model = new Days(from, to, now);
  for (const id of ids) {
    if (id === weather || domainOf(id) === 'weather') continue;
    const rich = readRows(got.rich[id]), lean = readRows(got.states[id]), a = live[id]?.attributes ?? {};
    // Un compteur ne redescend pas : on ne lui rejoue pas hier.
    const grows = a.state_class === 'total' || a.state_class === 'total_increasing';
    if (hasHabits(id, a)) ahead.habit(id, lean.length ? lean : rich, rich, model);
    else if (domainOf(id) === 'binary_sensor') ahead.lay(id, [{ t: from, state: live[id]?.state === 'unavailable' ? 'unavailable' : 'off', attributes: a }]);
    else if (grows || !rich.length) ahead.lay(id, [{ t: from, state: live[id]?.state ?? 'unknown', attributes: a }]);
    else ahead.repeat(id, rich, now);
  }
  const sky = weather ? skyAhead(got.hours, got.days, live[weather], from, to, now) : [];
  if (weather && sky.length) ahead.lay(weather, sky);

  const links = linkHome(ask.hass, ask.devices, ask.ofDevice, ask.ofArea, got.scripts), home: ForeHome = {
    place, live, ofDevice: ask.ofDevice, ofArea: ask.ofArea, script: stepsOf(got.scripts),
    scene: (id) => { const c = got.scenes.get(id); return c ? sceneStates(c, live) as Record<string, HassState> : null; },
  };
  const runs: Run[] = [...got.configs].flatMap(([id, c]) => departures(id, c, from, to, home)).sort((a, b) => a.t - b.t), here = new Set(ids);
  for (const run of runs) {
    const config = got.configs.get(run.auto), { effects, unsure, runs: goes } = play(config, run, home, ahead), attributes = live[run.auto]?.attributes ?? {};
    if (goes === false || (goes === null && !lately(attributes.last_triggered, run.t, now))) continue;
    const name = String(attributes.friendly_name ?? run.auto.split('.')[1]), before = new Map(effects.map((e) => [e.id, ahead.at(e.id, e.t - 1000)?.state]));
    for (const e of effects) if (e.t < to) ahead.plan(e.id, e.t, e.state, name);
    let seen = effects.filter((e) => here.has(e.id) && before.get(e.id) !== e.state.state).length;
    if (unsure) seen += ahead.credit(readAutomation(config, links).effects.flatMap((e) => (e.entity && here.has(e.entity) ? [e.entity] : [])), run.t, name);
    if (!seen) ahead.notes.push({ t: run.t, id: run.auto, kind: 'other', state: 'on', on: true });
  }
  const past = new Past(ahead.history(), ids, live, from, to, (id, t) => { const w = ahead.why(id, t); return w ? w.auto ?? '' : undefined; });
  past.note(ahead.notes);
  return { past, sky: sky.map((c) => ({ t: c.t, state: c.state, temp: celsius(c.attributes) })) };
}

const celsius = (a: Record<string, unknown> | undefined): number | null => { const v = a?.temperature; return typeof v !== 'number' ? null : /f/i.test(String(a?.temperature_unit ?? '')) ? ((v - 32) * 5) / 9 : v; };

/** Est-elle partie à cette heure-là, ces jours-ci ? */
function lately(last: unknown, t: number, now: number): boolean {
  const at = typeof last === 'string' ? Date.parse(last) : NaN;
  if (!Number.isFinite(at) || now - at > MODEL_DAYS * 24 * HOUR) return false;
  const clock = (x: number) => { const d = new Date(x); return (d.getHours() * 60 + d.getMinutes()) * 60_000; }, gap = Math.abs(clock(at) - clock(t));
  return Math.min(gap, 24 * HOUR - gap) <= USUAL;
}
