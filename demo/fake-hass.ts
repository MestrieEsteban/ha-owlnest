/**
 * fake-hass.ts — un Home Assistant minimal, en mémoire, pour la démo en ligne.
 *
 * La carte ne parle qu'à l'objet `hass` : ses états, `callService`, `callWS`,
 * `callApi`. On reproduit juste assez de ce contrat pour que la maison de
 * démonstration réagisse comme chez soi, sans serveur ni compte : les lampes
 * s'allument, le soleil se couche, les jours passés se relisent (life.ts), les
 * automatisations tournent et un petit assistant répond (helpers.ts).
 *
 * Chaque changement d'état produit un nouvel objet `hass`, comme le fait le
 * frontend de HA : la carte compare les références pour savoir quoi mettre à
 * jour.
 */

import type { Hass, HassState, OwlnestScene } from '../src/types';
import type { PlanDoc } from '../src/plan/types';
import { demoRegistries, demoScene, demoStates, lendLights, type DemoLang } from './home';
import { assistant, demoAutomations, demoScenes, Engine, type Said } from './helpers';
import { forecast, Life, outside, PLACE } from './life';

export type { DemoLang } from './home';

type Listener = (hass: Hass) => void;
type ServiceListener = (domain: string, service: string, entityIds: string[]) => void;
type Bag = Record<string, unknown>;

/** Un blanc, de la bougie au plein jour : nos lampes ne connaissent que les couleurs. */
const white = (kelvin: number) => { const k = Math.max(0, Math.min(1, (kelvin - 2000) / 4500)); return [255, Math.round(137 + 112 * k ** 0.6), Math.round(18 + 235 * k ** 0.8)]; };
const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60);

export class FakeHass {
  private states: Record<string, HassState> = {};
  private scene: OwlnestScene;
  private listeners: Listener[] = [];
  private serviceListeners: ServiceListener[] = [];
  private saveListeners: ((scene: OwlnestScene) => void)[] = [];
  private noteListeners: ((message: string) => void)[] = [];
  private readonly life = new Life();
  /** Ce qu'écrit l'éditeur de Home Assistant : une automatisation ou une scène, par numéro. */
  private readonly configs = new Map<string, Bag>();
  private readonly engine = new Engine({
    state: (id) => this.states[id],
    call: (domain, service, data) => this.callService(domain, service, data),
    ran: (id) => { if (this.states[id]) this.set(id, 'on', { last_triggered: new Date().toISOString() }); },
  });
  private registries: ReturnType<typeof demoRegistries>;
  private current!: Hass;
  lang: DemoLang;

  /** `shared` : la maison d'un lien, montrée à la place de la nôtre. */
  constructor(lang: DemoLang, shared?: PlanDoc | null) {
    this.lang = lang;
    const lent = shared ? lendLights(shared, lang) : null;
    this.states = { ...demoStates(lang), ...lent?.states };
    this.registries = demoRegistries(lang);
    this.scene = demoScene(lang, lent?.plan);
    // Les capteurs disent ce qu'ils disaient à l'instant, dans l'emploi du temps de la maison.
    for (const [id, s] of Object.entries(this.states)) { const v = this.life.value(id, Date.now()); if (v !== null) this.states[id] = { ...s, state: String(v) }; }
    for (const a of demoAutomations(lang)) {
      this.write('automation', a.uid, a.config, a.id);
      this.states[a.id].attributes.last_triggered = new Date(this.life.last(a.last === 'dusk' ? this.life.dusk() : a.last ?? 0)).toISOString();
    }
    for (const x of demoScenes(lang)) this.write('scene', x.uid, x.config, x.id);
    this.publish();
  }

  /** Le logement tel qu'il est enregistré : celui de la démo, ou celui que le visiteur vient de dessiner. */
  get plan(): PlanDoc | undefined {
    return this.scene.plan;
  }

  /** Prévient quand la carte enregistre. */
  onSave(fn: (scene: OwlnestScene) => void) {
    this.saveListeners.push(fn);
  }

  get hass(): Hass {
    return this.current;
  }

  onChange(fn: Listener) {
    this.listeners.push(fn);
  }

  /** Un message que la maison enverrait sur un téléphone. */
  onNote(fn: (message: string) => void) {
    this.noteListeners.push(fn);
  }

  /** Prévient quand la carte appelle un service (un appui sur une ancre). */
  onService(fn: ServiceListener) {
    this.serviceListeners.push(fn);
  }

  /** Met à jour une entité et republie un nouvel objet `hass`. */
  set(entityId: string, state: string, attributes: Record<string, unknown> = {}) {
    const prev = this.states[entityId] as HassState & { last_changed?: string };
    this.states = {
      ...this.states,
      [entityId]: {
        ...prev,
        state,
        attributes: { ...prev.attributes, ...attributes },
        last_changed: prev.state === state ? prev.last_changed : new Date().toISOString(),
      } as HassState,
    };
    this.publish();
    this.engine.heard(entityId, prev.state, state);
  }

  /** Il fait ce temps-là depuis ce matin : la neige a eu le temps de tenir, la pluie de tout mouiller. */
  setWeather(state: string) {
    const now = Date.now(), t = outside(now), temperature = state === 'snowy' ? Math.min(t, -2) : /rain|pouring/.test(state) ? Math.max(t, 11) : t;
    const prev = this.states['weather.home'];
    this.states = { ...this.states, 'weather.home': { ...prev, state, attributes: { ...prev.attributes, temperature }, last_changed: new Date(now - 9 * 3_600_000).toISOString() } as HassState };
    this.publish();
  }

  /** Enregistre une automatisation ou une scène, comme l'éditeur de Home Assistant. */
  private write(kind: 'automation' | 'scene', uid: string, config: Bag, id = `${kind}.${slug(String(config.alias ?? config.name ?? uid)) || uid}`) {
    this.configs.set(`${kind}/${uid}`, config);
    const entities = kind === 'scene' ? { entity_id: Object.keys((config.entities as Bag | undefined) ?? {}), icon: config.icon ?? 'mdi:palette' } : { last_triggered: null, mode: 'single' };
    this.states = { ...this.states, [id]: { state: kind === 'scene' ? new Date().toISOString() : 'on', attributes: { id: uid, friendly_name: String(config.alias ?? config.name ?? uid), ...entities } } };
    if (kind === 'automation') this.engine.set(id, config);
  }

  /** Allume ou éteint une entité ; une lampe retrouve sa couleur en se rallumant. */
  setOn(entityId: string, on: boolean) {
    if (entityId.startsWith('light.')) this.lightService(entityId, on ? 'turn_on' : 'turn_off', {});
    else this.set(entityId, on ? 'on' : 'off');
  }

  private publish() {
    const self = this;
    this.current = {
      states: this.states,
      language: this.lang,
      locale: { language: this.lang },
      user: { name: 'Demo', is_admin: true },
      config: { ...PLACE, components: ['assist_pipeline'], version: '2026.12.0' },
      services: { light: {}, switch: {}, climate: {}, cover: {}, media_player: {}, vacuum: {}, notify: { mobile_app_phone: {} } },
      ...this.registries,
      callService(domain: string, service: string, data: Record<string, unknown>) {
        self.byHand(domain, service, data);
      },
      callWS: <T>(msg: Record<string, unknown>) => self.callWS(msg) as Promise<T>,
      callApi: <T>(method: string, path: string, data?: Bag) => self.callApi(method, path, data) as Promise<T>,
      connection: { subscribeMessage: <T>(heard: (e: T) => void, msg: Bag) => self.subscribe(heard as (e: unknown) => void, msg) },
    } as unknown as Hass;
    for (const fn of this.listeners) fn(this.current);
  }

  private readonly idsOf = (data: Record<string, unknown>) => ([] as string[]).concat((data.entity_id as string | string[]) ?? []);

  /** Un geste du visiteur : la visite guidée le remarque. Une automatisation, elle, agit sans se faire féliciter. */
  private byHand(domain: string, service: string, data: Record<string, unknown>) {
    for (const fn of this.serviceListeners) fn(domain, service, this.idsOf(data));
    this.callService(domain, service, data);
  }

  private callService(domain: string, service: string, data: Record<string, unknown>) {
    const ids = this.idsOf(data);
    if (domain === 'notify' || domain === 'persistent_notification') { for (const fn of this.noteListeners) fn(String(data.message ?? '')); return; }
    for (const id of ids) {
      const d = id.split('.')[0];
      if (d === 'light') this.lightService(id, service, data);
      else if (d === 'media_player') this.mediaService(id, service);
      else if (d === 'climate') this.climateService(id, service, data);
      else if (d === 'cover') this.coverService(id, service, data);
      else if (d === 'vacuum') this.vacuumService(id, service);
      else if (d === 'scene') this.sceneService(id);
      else if (d === 'automation') this.automationService(id, service);
      else if (d === 'switch' || d === 'input_boolean' || d === 'binary_sensor' || domain === 'homeassistant') this.toggleService(id, service);
    }
  }

  private lightService(id: string, service: string, data: Record<string, unknown>) {
    const s = this.states[id];
    if (!s) return;
    const on = service === 'toggle' ? s.state !== 'on' : service === 'turn_on';
    if (!on) {
      this.set(id, 'off', { brightness: null, rgb_color: null, color_mode: null });
      return;
    }
    const a = s.attributes as Record<string, unknown>;
    const rgb = (data.rgb_color as number[] | undefined) ?? (typeof data.color_temp_kelvin === 'number' ? white(data.color_temp_kelvin) : undefined) ?? (a.rgb_color as number[] | null) ?? (a._demo_rgb as number[]);
    const brightness = (data.brightness as number | undefined)
      ?? (typeof data.brightness_pct === 'number' ? Math.round((data.brightness_pct as number) * 2.55) : undefined)
      ?? (a.brightness as number | null) ?? (a._demo_brightness as number);
    this.set(id, 'on', { rgb_color: rgb, brightness, color_mode: 'rgb', _demo_rgb: rgb, _demo_brightness: brightness });
  }

  private mediaService(id: string, service: string) {
    const s = this.states[id];
    if (!s) return;
    const playing = s.state === 'playing' || s.state === 'on';
    const next =
      service === 'turn_off' ? 'off'
      : service === 'turn_on' ? 'playing'
      : service === 'media_play_pause' ? (s.state === 'playing' ? 'paused' : 'playing')
      : playing ? 'off' : 'playing';
    this.set(id, next);
  }

  private climateService(id: string, service: string, data: Record<string, unknown>) {
    const s = this.states[id];
    if (!s) return;
    const a = s.attributes as Record<string, unknown>;
    if (service === 'set_temperature' && typeof data.temperature === 'number') {
      this.set(id, s.state, { temperature: data.temperature, hvac_action: data.temperature > (a.current_temperature as number) ? 'heating' : 'idle' });
      return;
    }
    const mode = service === 'set_hvac_mode' ? String(data.hvac_mode)
      : service === 'turn_off' ? 'off'
      : service === 'turn_on' ? 'heat'
      : s.state === 'off' ? 'heat' : 'off';
    this.set(id, mode, { hvac_action: mode === 'off' ? 'off' : 'heating' });
  }

  /** Le robot part, s'arrête, ou rentre : il met quelques secondes à retrouver sa base. */
  private vacuumService(id: string, service: string) {
    const s = this.states[id];
    if (!s) return;
    const busy = s.state === 'cleaning', next = service === 'start' || (!busy && (service === 'toggle' || service === 'turn_on' || service === 'start_pause')) ? 'cleaning'
      : service === 'pause' || service === 'start_pause' ? 'paused' : service === 'stop' ? 'idle' : 'returning';
    if (next === s.state || (next === 'returning' && s.state === 'docked')) return;
    this.set(id, next);
    if (next === 'returning') setTimeout(() => { if (this.states[id]?.state === 'returning') this.set(id, 'docked'); }, 9000);
  }

  private readonly moving = new Map<string, number>();

  /** Un volet met quelques secondes à descendre, et dit où il en est ; un ordre contraire l'arrête en route. */
  private coverService(id: string, service: string, data: Record<string, unknown>) {
    const s = this.states[id];
    if (!s) return;
    const at = Number(s.attributes.current_position ?? 100), was = this.moving.get(id);
    clearInterval(was);
    this.moving.delete(id);
    const rest = (p: number) => this.set(id, p > 0 ? 'open' : 'closed', { current_position: p });
    if (service === 'stop_cover' || (service === 'toggle' && was)) { rest(at); return; }
    const goal = service === 'open_cover' ? 100 : service === 'close_cover' ? 0 : service === 'set_cover_position' ? Math.max(0, Math.min(100, Number(data.position))) : at > 0 ? 0 : 100;
    if (goal === at) return;
    const way = Math.sign(goal - at);
    let p = at;
    this.set(id, way > 0 ? 'opening' : 'closing');
    this.moving.set(id, window.setInterval(() => {
      p += way * 5;
      if ((goal - p) * way > 0) { this.set(id, way > 0 ? 'opening' : 'closing', { current_position: p }); return; }
      clearInterval(this.moving.get(id));
      this.moving.delete(id);
      rest(goal);
    }, 220));
  }

  private toggleService(id: string, service: string) {
    const s = this.states[id];
    if (!s) return;
    const on = service === 'toggle' ? s.state !== 'on' : service === 'turn_on';
    this.set(id, on ? 'on' : 'off');
    // Un détecteur de mouvement se calme tout seul.
    if (on && s.attributes.device_class === 'motion') setTimeout(() => this.set(id, 'off'), 4000);
  }

  private sceneService(id: string) {
    const config = this.configs.get(`scene/${String(this.states[id]?.attributes.id)}`);
    for (const [entity, want] of Object.entries((config?.entities ?? {}) as Record<string, Bag>)) {
      const { state, ...data } = want;
      if (entity.startsWith('light.')) this.lightService(entity, state === 'on' ? 'turn_on' : 'turn_off', data); else if (this.states[entity]) this.set(entity, String(state));
    }
  }

  private automationService(id: string, service: string) {
    const s = this.states[id];
    if (!s || service === 'trigger') return;
    const on = service === 'toggle' ? s.state !== 'on' : service === 'turn_on';
    this.engine.enable(id, on);
    this.set(id, on ? 'on' : 'off');
  }

  private async callApi(method: string, path: string, data?: Bag): Promise<unknown> {
    const [, kind, uid] = path.match(/^config\/(automation|scene)\/config\/(.+)$/) ?? [], key = `${kind}/${uid}`;
    if (!kind) throw new Error(`Not available in the demo: ${path}`);
    if (method === 'GET') { const c = this.configs.get(key); if (!c) throw new Error('Not found'); return structuredClone(c); }
    const known = Object.keys(this.states).find((x) => x.startsWith(`${kind}.`) && this.states[x].attributes.id === uid);
    if (method === 'POST') this.write(kind as 'automation' | 'scene', uid, data ?? {}, known);
    else if (known) {
      this.configs.delete(key);
      this.engine.drop(known);
      this.states = Object.fromEntries(Object.entries(this.states).filter(([x]) => x !== known));
    }
    this.publish();
    return { result: 'ok' };
  }

  /** L'assistant répond mot à mot, comme un vrai modèle. */
  private async subscribe(heard: (e: unknown) => void, msg: Bag): Promise<() => void> {
    let over = false;
    if (msg.type === 'weather/subscribe_forecast') { const type = msg.forecast_type === 'daily' ? 'daily' : 'hourly'; setTimeout(() => { if (!over) heard({ type, forecast: forecast(Date.now(), type) }); }, 120); }
    if (msg.type === 'assist_pipeline/run') void (async () => {
      const wait = (ms: number) => new Promise((go) => setTimeout(go, ms));
      await wait(450);
      const said = this.answer(String((msg.input as Bag | undefined)?.text ?? ''));
      heard({ type: 'intent-progress', data: { chat_log_delta: { role: 'assistant' } } });
      for (const word of said.text.match(/\S+\s*/g) ?? []) { if (over) return; heard({ type: 'intent-progress', data: { chat_log_delta: { content: word } } }); await wait(38); }
      if (over) return;
      this.act(said);
      heard({ type: 'intent-end', data: { intent_output: this.output(said) } });
      heard({ type: 'run-end' });
    })();
    return () => { over = true; };
  }

  private answer(text: string): Said { return assistant(text, this.lang, (id) => this.states[id]); }
  private act(said: Said) { for (const [domain, service, data] of said.calls ?? []) this.byHand(domain, service, data); }
  private output(said: Said) { return { response: { response_type: 'action_done', speech: { plain: { speech: said.text } }, data: { success: [] } }, conversation_id: 'demo' }; }

  private async callWS(msg: Record<string, unknown>): Promise<unknown> {
    switch (msg.type) {
      case 'owlnest/load_scene':
        return structuredClone(this.scene);
      case 'owlnest/save_scene':
        // Les modifications faites dans l'éditeur vivent le temps de la visite.
        this.scene = structuredClone(msg.data as OwlnestScene);
        for (const fn of this.saveListeners) fn(this.scene);
        return { success: true };
      case 'owlnest/list_scenes':
        return { scenes: ['main'] };
      case 'owlnest/delete_scene':
        return { success: true };
      case 'history/history_during_period':
        return this.life.history(msg.entity_ids as string[], Date.parse(String(msg.start_time)), Date.parse(String(msg.end_time ?? new Date().toISOString())), this.states, !!msg.no_attributes);
      case 'automation/config':
        return { config: this.configs.get(`automation/${String(this.states[String(msg.entity_id)]?.attributes.id)}`) ?? null };
      case 'script/config':
        return { config: null };
      case 'assist_pipeline/pipeline/list':
        return { pipelines: [{ id: 'demo', name: 'Demo', language: this.lang, conversation_engine: 'conversation.demo', stt_engine: null, tts_engine: null }], preferred_pipeline: 'demo' };
      case 'conversation/process': {
        const said = this.answer(String(msg.text));
        this.act(said);
        return this.output(said);
      }
      default:
        if (String(msg.type).startsWith('config/')) return [];
        throw new Error(`Not available in the demo: ${String(msg.type)}`);
    }
  }
}
