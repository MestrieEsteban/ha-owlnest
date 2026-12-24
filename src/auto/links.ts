/**
 * auto/links.ts — ce que relient les automatisations de la maison.
 *
 * Home Assistant décrit une automatisation par ses déclencheurs et ses actions.
 * On n'en garde que ce qui se dessine : de quel appareil elle part, sur lequel
 * elle agit. Ce qui n'a pas de place dans la maison (le soleil, une heure, une
 * notification) devient une cause ou un effet « sans objet ».
 */
export type Outside = 'sun' | 'time' | 'home' | 'button' | 'notify' | 'other';

/** Un bout du lien : une entité, ou quelque chose qui n'est pas dans la maison. */
export interface End { entity?: string; outside?: Outside; text?: string }

export interface AutoLink {
  /** L'entité `automation.…`. */
  id: string;
  /** Son numéro dans l'éditeur de Home Assistant. */
  uid: string | null;
  name: string;
  on: boolean;
  /** Dernier déclenchement, en millisecondes. */
  last: number | null;
  causes: End[];
  effects: End[];
}

/** Ce qu'il faut savoir de la maison pour suivre un lien. */
export interface LinkHome {
  known: (entity: string) => boolean;
  ofDevice: (device: string) => string[];
  ofArea: (area: string) => string[];
  /** L'appareil qui porte ce nom (les messages MQTT ne donnent que lui). */
  named: (name: string) => string[];
  /** Ce que règle une scène. */
  scene: (entity: string) => string[];
  /** Les étapes d'un script, si on les a lues. */
  script: (entity: string) => unknown;
}

type Bag = Record<string, unknown>;
const isBag = (x: unknown): x is Bag => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);
const words = (x: unknown): string[] => list(x).filter((v): v is string => typeof v === 'string');
const ENTITY = /\b([a-z_]+\.[a-z0-9_]+)\b/g;

/** Les entités nommées dans un modèle Jinja (`states('sensor.x')`, `is_state(…)`). */
export function entitiesIn(template: string, known: (id: string) => boolean): string[] {
  const out = new Set<string>();
  for (const m of template.matchAll(ENTITY)) if (known(m[1])) out.add(m[1]);
  // « states.sensor.x.state » : le nom est après « states. ».
  for (const m of template.matchAll(/\bstates\.([a-z_]+)\.([a-z0-9_]+)/g)) if (known(`${m[1]}.${m[2]}`)) out.add(`${m[1]}.${m[2]}`);
  return [...out];
}

class Ends {
  readonly list: End[] = [];
  private readonly seen = new Set<string>();
  entity(id: string) { this.push(`e:${id}`, { entity: id }); }
  outside(kind: Outside, text?: string) { this.push(`o:${kind}:${text ?? ''}`, { outside: kind, ...(text ? { text } : {}) }); }
  private push(key: string, end: End) {
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.list.push(end);
  }
}

/** Les entités visées par `entity_id`, un modèle compris. */
function named(x: unknown, home: LinkHome): string[] {
  return words(x).flatMap((s) => (s.includes('{') ? entitiesIn(s, home.known) : s.split(',').map((v) => v.trim()).filter(home.known)));
}

/** « zigbee2mqtt/Interrupteur couloir/action » : l'appareil est dans le chemin. */
function fromTopic(topic: unknown, home: LinkHome): string[] {
  if (typeof topic !== 'string') return [];
  for (const part of topic.split('/').slice(1).reverse()) {
    const found = part.length > 2 ? home.named(part) : [];
    if (found.length) return found;
  }
  return [];
}

/** Parmi les entités d'un appareil, celles qui le représentent : pas ses dix réglages. */
const FACES = ['light', 'switch', 'cover', 'fan', 'lock', 'climate', 'media_player', 'vacuum', 'siren', 'humidifier', 'valve', 'event', 'button', 'camera', 'alarm_control_panel'];
function face(ids: string[], domains = FACES): string[] {
  for (const d of domains) {
    const hit = ids.filter((id) => id.startsWith(`${d}.`));
    if (hit.length) return hit.slice(0, 2);
  }
  return ids.slice(0, 1);
}

function readTrigger(raw: unknown, home: LinkHome, out: Ends) {
  if (!isBag(raw)) return;
  // Un groupe de déclencheurs (« triggers: [...] » dans un déclencheur).
  if (Array.isArray(raw.triggers)) { raw.triggers.forEach((x) => readTrigger(x, home, out)); return; }
  const kind = String(raw.trigger ?? raw.platform ?? '');
  const ids = named(raw.entity_id, home);
  if (kind === 'sun') { out.outside('sun', raw.event === 'sunrise' ? 'sunrise' : 'sunset'); return; }
  if (kind === 'time' || kind === 'time_pattern' || kind === 'calendar') {
    const at = words(raw.at).filter((x) => /^\d/.test(x))[0];
    out.outside('time', at ? at.slice(0, 5) : undefined);
    return;
  }
  if (kind === 'zone' || ids.some((x) => x.startsWith('zone.'))) { ids.filter((x) => !x.startsWith('zone.')).forEach((x) => out.entity(x)); out.outside('home'); return; }
  if (kind === 'template') { entitiesIn(String(raw.value_template ?? ''), home.known).forEach((x) => (x.startsWith('sun.') ? out.outside('sun') : out.entity(x))); return; }
  if (kind === 'device') {
    const dev = typeof raw.device_id === 'string' ? home.ofDevice(raw.device_id) : [];
    const own = ids.length ? ids : face(dev.filter((x) => !raw.domain || x.startsWith(`${String(raw.domain)}.`)).concat(dev), ['binary_sensor', 'event', ...FACES]);
    if (own.length) own.forEach((x) => out.entity(x)); else out.outside('button');
    return;
  }
  if (kind === 'mqtt') {
    const own = face(fromTopic(raw.topic, home), ['event', 'binary_sensor', ...FACES]);
    if (own.length) own.forEach((x) => out.entity(x)); else out.outside('other');
    return;
  }
  if (ids.length) { ids.forEach((x) => (x.startsWith('sun.') ? out.outside('sun') : out.entity(x))); return; }
  if (kind) out.outside('other');
}

/** Services qui n'agissent sur rien de visible. */
const SILENT = ['input_', 'timer.', 'counter.', 'logbook.', 'system_log.', 'recorder.', 'automation.', 'update.', 'homeassistant.update_entity', 'homeassistant.reload', 'todo.', 'variable.', 'python_script.', 'shell_command.', 'rest_command.', 'zha.', 'frontend.', 'browser_mod.', 'adaptive_lighting.'];

function readSteps(steps: unknown, home: LinkHome, out: Ends, depth = 0) {
  if (depth > 12) return;
  for (const s of list(steps)) {
    if (!isBag(s) || s.enabled === false) continue;
    const down = (x: unknown) => readSteps(x, home, out, depth + 1);
    // Ce qui enveloppe d'autres étapes.
    list(s.choose).forEach((c) => isBag(c) && down(c.sequence));
    down(s.default);
    down(s.then);
    down(s.else);
    down(s.sequence);
    down(s.parallel);
    if (isBag(s.repeat)) down(s.repeat.sequence);
    const service = String(s.action ?? s.service ?? '');
    const scene = typeof s.scene === 'string' ? [s.scene] : [];
    const target = isBag(s.target) ? s.target : {}, data = isBag(s.data) ? s.data : {};
    const ids = [...named(target.entity_id, home), ...named(data.entity_id, home), ...named(s.entity_id, home), ...scene];
    const domain = service.split('.')[0];
    const same = (x: string) => !domain || domain === 'homeassistant' || x.startsWith(`${domain}.`);
    for (const a of words(target.area_id)) ids.push(...home.ofArea(a).filter(same));
    for (const d of [...words(target.device_id), ...words(s.device_id)]) ids.push(...face(home.ofDevice(d).filter((x) => same(x) || !service)));
    if (service.startsWith('notify.') || domain === 'persistent_notification') { out.outside('notify'); continue; }
    if (service === 'mqtt.publish') { face(fromTopic(data.topic, home)).forEach((x) => out.entity(x)); continue; }
    if (domain === 'script' && service !== 'script.turn_on' && service !== 'script.toggle') ids.push(service);
    if (service.startsWith('tts.')) ids.push(...named(data.media_player_entity_id, home));
    if (domain === 'alarmo') ids.push('alarm_control_panel.alarmo');
    if (SILENT.some((x) => service.startsWith(x))) continue;
    for (const id of ids) {
      if (id.startsWith('scene.')) { const all = home.scene(id); if (all.length) all.forEach((x) => out.entity(x)); else out.entity(id); }
      else if (id.startsWith('script.')) { const inner = home.script(id); if (inner) down(inner); else out.entity(id); }
      else if (home.known(id)) out.entity(id);
    }
  }
}

/** Domaines qui préviennent, et domaines qui agissent : un plan de quelqu'un d'autre (blueprint) ne le dit pas. */
const FEELS = ['binary_sensor', 'sensor', 'event', 'person', 'device_tracker', 'button', 'input_button', 'sun', 'zone'];

/** Les deux bouts d'une automatisation, lus dans sa configuration. */
export function readAutomation(config: unknown, home: LinkHome): { causes: End[]; effects: End[] } {
  const causes = new Ends(), effects = new Ends();
  if (!isBag(config)) return { causes: [], effects: [] };
  const plan = config.use_blueprint;
  if (isBag(plan)) {
    for (const v of Object.values(isBag(plan.input) ? plan.input : {})) {
      const ids = isBag(v) ? [...named(v.entity_id, home), ...words(v.area_id).flatMap(home.ofArea), ...words(v.device_id).flatMap((d) => face(home.ofDevice(d)))] : named(v, home);
      for (const id of ids) (FEELS.includes(id.split('.')[0]) ? causes : effects).entity(id);
      if (typeof v === 'string' && v.startsWith('notify.')) effects.outside('notify');
    }
    return { causes: causes.list, effects: effects.list };
  }
  list(config.triggers ?? config.trigger).forEach((x) => readTrigger(x, home, causes));
  readSteps(config.actions ?? config.action, home, effects);
  // Ce qui se déclenche soi-même ne fait pas une flèche vers soi.
  return { causes: causes.list, effects: effects.list };
}

/** Les scripts appelés par une automatisation : leurs étapes sont à lire aussi. */
export function scriptsIn(config: unknown): string[] {
  const out = new Set<string>();
  const dig = (x: unknown, depth: number) => {
    if (depth > 14) return;
    if (Array.isArray(x)) { x.forEach((v) => dig(v, depth + 1)); return; }
    if (typeof x === 'string') { if (/^script\.(?!turn_on$|turn_off$|toggle$|reload$)[a-z0-9_]+$/.test(x)) out.add(x); return; }
    if (isBag(x)) Object.values(x).forEach((v) => dig(v, depth + 1));
  };
  dig(config, 0);
  return [...out];
}
