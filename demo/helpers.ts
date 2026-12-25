/**
 * helpers.ts — ce que fait la maison de démonstration sans qu'on le lui
 * demande : ses automatisations, ses scènes, et son petit assistant.
 *
 * Les automatisations s'exécutent pour de vrai, celles du visiteur comprises :
 * relier la porte à une lampe, ouvrir la porte, voir la lampe s'allumer.
 */

import type { HassState } from '../src/types';
import type { DemoLang } from './home';

type Bag = Record<string, unknown>;
type Names = [en: string, fr: string];
export interface Automation { id: string; uid: string; name: string; config: Bag; /** L'heure de son dernier passage. */ last: number | 'dusk' | null }
export interface Scene { id: string; uid: string; name: string; config: { name: string; icon?: string; entities: Record<string, Bag> } }

const name = (n: Names, lang: DemoLang) => n[lang === 'fr' ? 1 : 0];
const turn = (action: string, entity_id: string | string[], data?: Bag): Bag => ({ action, target: { entity_id }, ...(data ? { data } : {}) });

/** Les volets : ceux des chambres d'abord. */
export const SHUTTERS = ['cover.bedroom_shutter', 'cover.bedroom_2_shutter', 'cover.bedroom_3_shutter', 'cover.living_shutter', 'cover.living_curtains', 'cover.office_blind'];

export function demoAutomations(lang: DemoLang): Automation[] {
  const make = (id: string, names: Names, last: number | 'dusk', config: Bag): Automation => ({ id: `automation.${id}`, uid: `demo_${id}`, name: name(names, lang), last, config: { alias: name(names, lang), conditions: [], ...config } });
  return [
    make('terrace_at_dusk', ['Terrace light at sunset', 'Terrasse au coucher du soleil'], 'dusk', {
      triggers: [{ trigger: 'sun', event: 'sunset' }], actions: [turn('light.turn_on', 'light.terrace')],
    }),
    make('shutters_at_dusk', ['Bedroom shutters at sunset', 'Volets des chambres au coucher du soleil'], 'dusk', {
      triggers: [{ trigger: 'sun', event: 'sunset' }], actions: [turn('cover.close_cover', SHUTTERS.slice(0, 3))],
    }),
    make('film_night', ['Dim the lights for a film', 'Lumière douce pour un film'], 20.9, {
      triggers: [{ trigger: 'state', entity_id: 'media_player.tv', to: 'playing' }],
      conditions: [{ condition: 'state', entity_id: 'sun.sun', state: 'below_horizon' }],
      actions: [turn('light.turn_off', 'light.living_ceiling'), turn('light.turn_on', 'light.living_floor_lamp', { brightness_pct: 35 })],
    }),
    make('window_heating', ['No heating with the window open', 'Pas de chauffage fenêtre ouverte'], 8.1, {
      triggers: [{ trigger: 'state', entity_id: 'binary_sensor.bedroom_window', to: 'on', for: { minutes: 2 } }],
      actions: [turn('climate.turn_off', 'climate.bedroom'), { wait_for_trigger: [{ trigger: 'state', entity_id: 'binary_sensor.bedroom_window', to: 'off' }] }, turn('climate.turn_on', 'climate.bedroom')],
    }),
    make('morning_coffee', ['Morning coffee', 'Café du matin'], 7.2, {
      triggers: [{ trigger: 'time', at: '07:10:00' }], conditions: [{ condition: 'time', weekday: ['mon', 'tue', 'wed', 'thu', 'fri'] }], actions: [turn('switch.turn_on', 'switch.coffee_machine')],
    }),
    make('good_night', ['Good night', 'Bonne nuit'], 23.5, {
      triggers: [{ trigger: 'time', at: '23:30:00' }],
      actions: [turn('light.turn_off', ['light.living_ceiling', 'light.living_floor_lamp', 'light.kitchen', 'light.entrance', 'light.desk', 'light.bathroom', 'light.terrace'])],
    }),
  ];
}

const glow = (brightness: number, rgb_color: number[]) => ({ state: 'on', brightness, rgb_color });
const OFF = { state: 'off' };

export function demoScenes(lang: DemoLang): Scene[] {
  const make = (id: string, names: Names, icon: string, entities: Record<string, Bag>): Scene => ({ id: `scene.${id}`, uid: `demo_${id}`, name: name(names, lang), config: { name: name(names, lang), icon, entities } });
  return [
    make('dinner', ['Dinner', 'Dîner'], 'mdi:silverware-fork-knife', {
      'light.living_ceiling': glow(110, [255, 190, 120]), 'light.living_floor_lamp': glow(150, [255, 160, 80]), 'light.kitchen': glow(235, [255, 214, 170]), 'light.terrace': glow(120, [255, 150, 70]), 'light.desk': OFF, 'light.bedside_2': OFF,
    }),
    make('film', ['Film night', 'Soirée film'], 'mdi:movie-open', {
      'light.living_ceiling': OFF, 'light.living_floor_lamp': glow(60, [120, 90, 255]), 'light.kitchen': OFF, 'light.entrance': glow(40, [255, 140, 60]), 'light.terrace': OFF, 'light.desk': OFF,
    }),
  ];
}

// ── Les automatisations tournent ──────────────────────────────────────────

const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export interface EngineHost {
  state: (id: string) => HassState | undefined;
  call: (domain: string, service: string, data: Bag) => void;
  /** Elle vient de se déclencher. */
  ran: (id: string) => void;
}

/**
 * De quoi exécuter ce que la carte sait écrire : un état qui change, le soleil
 * qui se couche, une attente. Ici une minute dure une seconde.
 */
export class Engine {
  private readonly all = new Map<string, Bag>();
  private readonly off = new Set<string>();
  private readonly runs = new Map<string, number>();
  private readonly waiting = new Set<{ trigger: Bag; go: () => void }>();

  constructor(private readonly host: EngineHost) {}

  set(id: string, config: Bag) { this.all.set(id, config); }
  drop(id: string) { this.all.delete(id); }
  enable(id: string, on: boolean) { if (on) this.off.delete(id); else this.off.add(id); }

  /** Une entité vient de changer. */
  heard(id: string, from: string | undefined, to: string) {
    if (from === to) return;
    for (const w of [...this.waiting]) if (this.matches(w.trigger, id, from, to)) { this.waiting.delete(w); this.after(w.trigger, id, to, w.go); }
    for (const [auto, config] of this.all) if (!this.off.has(auto)) for (const tr of list(config.triggers ?? config.trigger) as Bag[]) if (this.matches(tr, id, from, to)) this.after(tr, id, to, () => this.start(auto));
  }

  private matches(tr: Bag, id: string, from: string | undefined, to: string): boolean {
    const kind = tr.trigger ?? tr.platform;
    if (kind === 'sun') return id === 'sun.sun' && to === (tr.event === 'sunset' ? 'below_horizon' : 'above_horizon') && from !== undefined;
    if (!list(tr.entity_id).includes(id)) return false;
    if (kind === 'state') return (tr.to === undefined || list(tr.to).includes(to)) && (tr.from === undefined || list(tr.from).includes(from));
    if (kind === 'numeric_state') { const was = Number(from), is = Number(to), ok = (v: number) => (tr.above === undefined || v > Number(tr.above)) && (tr.below === undefined || v < Number(tr.below)); return ok(is) && !ok(was); }
    return false;
  }

  /** « Depuis 2 minutes » : on attend, et on vérifie que rien n'a bougé. */
  private after(tr: Bag, id: string, to: string, go: () => void) {
    const wait = minutes(tr.for);
    if (!wait) go(); else setTimeout(() => { if (this.host.state(id)?.state === to) go(); }, wait * 1000);
  }

  private allowed(c: Bag): boolean {
    if (c.condition === 'state') return list(c.state).includes(this.host.state(String(c.entity_id))?.state);
    if (c.condition === 'numeric_state') { const v = Number(this.host.state(String(c.entity_id))?.state); return (c.above === undefined || v > Number(c.above)) && (c.below === undefined || v < Number(c.below)); }
    if (c.condition === 'time' && c.weekday) return list(c.weekday).includes(DAYS[new Date().getDay()]);
    return true;
  }

  private start(auto: string) {
    const config = this.all.get(auto);
    if (!config || !(list(config.conditions ?? config.condition) as Bag[]).every((c) => this.allowed(c))) return;
    const run = (this.runs.get(auto) ?? 0) + 1;
    // Un nouveau passage remplace le précédent, comme le mode « restart ».
    this.runs.set(auto, run);
    this.host.ran(auto);
    void this.play(list(config.actions ?? config.action) as Bag[], () => this.runs.get(auto) === run && this.all.has(auto));
  }

  private async play(steps: Bag[], alive: () => boolean) {
    for (const s of steps) {
      if (!alive()) return;
      const call = String(s.action ?? s.service ?? '');
      if (call) { const [domain, service] = call.split('.'); this.host.call(domain, service, { ...(s.target as Bag | undefined), ...(s.data as Bag | undefined) }); }
      else if (s.delay) await new Promise((go) => setTimeout(go, minutes(s.delay) * 1000));
      else if (s.wait_for_trigger) await new Promise<void>((go) => { for (const trigger of list(s.wait_for_trigger) as Bag[]) this.waiting.add({ trigger, go }); });
      else if (typeof s.wait_template === 'string') {
        const want = [...s.wait_template.matchAll(/is_state\('([^']+)', '([^']+)'\)/g)];
        while (alive() && !want.every(([, id, to]) => this.host.state(id)?.state === to)) await new Promise((go) => setTimeout(go, 300));
      }
    }
  }
}

function minutes(x: unknown): number {
  if (typeof x === 'string') { const [h, m, s] = x.split(':').map(Number); return (h || 0) * 60 + (m || 0) + (s || 0) / 60; }
  const b = (x ?? {}) as Bag;
  return Number(b.hours ?? 0) * 60 + Number(b.minutes ?? 0) + Number(b.seconds ?? 0) / 60;
}

// ── L'assistant ───────────────────────────────────────────────────────────

export interface Said { text: string; calls?: [domain: string, service: string, data: Bag][] }

const ALL = ['light.living_ceiling', 'light.living_floor_lamp', 'light.kitchen', 'light.entrance', 'light.bedside', 'light.bedside_2', 'light.bedroom_3', 'light.desk', 'light.bathroom', 'light.terrace'];
const PARTY = [[255, 60, 120], [90, 90, 255], [0, 210, 160], [255, 150, 0], [180, 60, 255]];

/** Quelques phrases que la carte laisse à l'assistant. Il ne se fait pas passer pour un autre : c'est une démo, et il le dit. */
export function assistant(text: string, lang: DemoLang, state: (id: string) => HassState | undefined): Said {
  const s = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), fr = lang === 'fr', off = (...keep: string[]) => ['light', 'turn_off', { entity_id: ALL.filter((x) => !keep.includes(x)) }] as [string, string, Bag];
  const wish = Number(state('climate.bedroom')?.attributes.temperature ?? 20), heat = (to: number) => ['climate', 'set_temperature', { entity_id: 'climate.bedroom', temperature: to }] as [string, string, Bag];
  // Une question ne commande rien : « où fait-il froid ? » ne monte pas le chauffage.
  const asks = /\?\s*$|^\s*(ou|pourquoi|est-ce|quel|combien|where|why|which|what|is|how)\b/.test(s);
  const degrees = (v: number) => (fr ? String(v).replace('.', ',') : String(v));
  if (/couche|dodo|dormir|bonne nuit|going to bed|sleep|good night/.test(s)) return { text: fr ? 'Bonne nuit. Tout est éteint, sauf la lampe de chevet, très douce. Les volets se ferment.' : 'Good night. Everything is off, except the bedside lamp, very dim. The shutters are closing.', calls: [['cover', 'close_cover', { entity_id: SHUTTERS }], off('light.bedside'), ['light', 'turn_on', { entity_id: 'light.bedside', brightness_pct: 18 }], ['media_player', 'turn_off', { entity_id: 'media_player.tv' }]] };
  if (/film|cinema|movie/.test(s)) return { text: fr ? 'C’est prêt : le salon est tamisé et la télé allumée.' : 'All set: the living room is dimmed and the TV is on.', calls: [['media_player', 'turn_on', { entity_id: 'media_player.tv' }], ['light', 'turn_off', { entity_id: ['light.living_ceiling', 'light.kitchen'] }], ['light', 'turn_on', { entity_id: 'light.living_floor_lamp', brightness_pct: 30 }]] };
  if (!asks && /froid|\bgele|\bcold|freezing/.test(s)) return { text: fr ? `Le chauffage de la chambre passe à ${degrees(wish + 1.5)}°. La chambre 3 est la plus froide de la maison : elle perd vite sa chaleur la nuit.` : `The bedroom heating goes up to ${degrees(wish + 1.5)}°. Bedroom 3 is the coldest room: it loses its heat fast at night.`, calls: [heat(wish + 1.5)] };
  if (!asks && /trop chaud|too (hot|warm)/.test(s)) return { text: fr ? `Le chauffage de la chambre descend à ${degrees(wish - 1.5)}°.` : `The bedroom heating goes down to ${degrees(wish - 1.5)}°.`, calls: [heat(wish - 1.5)] };
  if (/vacances|week.?end|\bpars\b|partons|holiday|leaving|going out/.test(s)) return { text: fr ? 'Bon voyage. Lumières et télé éteintes, volets fermés, chauffage à 16°. La fenêtre du bureau est restée ouverte.' : 'Have a good trip. Lights and TV are off, shutters closed, heating at 16°. The office window is still open.', calls: [['cover', 'close_cover', { entity_id: SHUTTERS }], off(), ['media_player', 'turn_off', { entity_id: 'media_player.tv' }], heat(16)] };
  if (/fete|anniversaire|party|birthday/.test(s)) return { text: fr ? 'Que la fête commence.' : 'Let the party begin.', calls: ALL.map((entity_id, i) => ['light', 'turn_on', { entity_id, brightness_pct: 100, rgb_color: PARTY[i % PARTY.length] }]) };
  if (/qui es|t.?es qui|comment tu t.?appelle|who are you|your name/.test(s)) return { text: fr ? 'Un petit assistant d’exemple, qui connaît quelques phrases. Dans un vrai Home Assistant, celui de la maison répond ici : le sien, Claude, Gemini, ou un modèle local.' : 'A small example assistant that knows a few sentences. In a real Home Assistant, the one of your home answers here: its own, Claude, Gemini, or a local model.' };
  if (/merci|thank/.test(s)) return { text: fr ? 'Avec plaisir.' : 'You are welcome.' };
  return { text: fr ? 'Cette démo ne connaît que quelques phrases, par exemple « je vais me coucher » ou « on regarde un film ». Dans un vrai Home Assistant, l’assistant de la maison répond ici.' : 'This demo only knows a few sentences, such as “I’m going to bed” or “let’s watch a movie”. In a real Home Assistant, the assistant of your home answers here.' };
}
