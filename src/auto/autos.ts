/**
 * auto/autos.ts — les automatisations, vues dans la maison.
 *
 * Chaque automatisation est un arc de lumière, de ce qui la déclenche vers ce
 * qu'elle commande. Quand elle se déclenche pour de vrai, une étincelle le
 * parcourt. Pour en créer une, on relie deux pastilles, d'un trait ou en les
 * touchant l'une après l'autre : la phrase s'écrit toute seule, on l'ajuste, et
 * elle devient une vraie automatisation de Home Assistant.
 *
 * Lire les liens : links.ts. Les phrases : recipe.ts. Les idées : ideas.ts.
 */
import type { Hass } from '../types';
import { t, tn, getLang, type StringKey } from '../i18n';
import { icon } from '../ui/icons';
import { normalizeName } from '../plan/rooms';
import { type AutoLink, type End, type LinkHome, type Outside, readAutomation, scriptsIn } from './links';
import { type Idea, ideasFor } from './ideas';
import {
  type Only, type Recipe, type ThenKind, type WhenKind, OUTSIDE_WHENS, canUndo, undoTimes, fromOutside, linkOf, onlyLabel, onlysFor, sensible, sentence, thenLabel, thenNeeds, thensFor,
  toConfig, toPhone, trial, whenLabel, whenNeeds, whensFor,
} from './recipe';

export interface AutosHost {
  root: HTMLElement;
  /** Les pièces et les appareils de Home Assistant sont lus. */
  ready: () => Promise<void>;
  hass: () => Hass;
  /** Où sont, à l'écran, les pastilles visibles de cette entité. */
  places: () => Map<string, { x: number; y: number }>;
  /** L'entité sous le doigt. */
  pick: (e: { clientX: number; clientY: number }) => string | null;
  /** Toutes les entités posées dans la maison, étages compris. */
  entities: () => string[];
  name: (id: string) => string;
  room: (id: string) => string | null;
  ofDevice: (device: string) => string[];
  ofArea: (area: string) => string[];
  devices: () => { id: string; name: string }[];
  /** Montre l'étage où se trouve cette entité. */
  reveal: (id: string) => void;
  toast: (message: string, warn?: boolean) => void;
  raise: (px: number) => void;
  sameDevice: (a: string, b: string) => boolean;
  close: () => void;
}

type Sky = 'sun' | 'time' | 'home' | 'notify';
const SKY: { id: Sky; icon: string; label: StringKey; when: WhenKind }[] = [
  { id: 'sun', icon: 'sun', label: 'autoOutsideSun', when: 'sunset' },
  { id: 'time', icon: 'clock', label: 'autoOutsideTime', when: 'time' },
  { id: 'home', icon: 'walk', label: 'autoOutsideHome', when: 'back' },
  { id: 'notify', icon: 'bell', label: 'autoNotifyMe', when: 'alert' },
];
type State = { kind: 'browse' } | { kind: 'link'; id: string; fresh?: string; only?: Only } | { kind: 'make'; recipe: Recipe; from: 'pins' | 'ideas' } | { kind: 'ideas' };
interface P { x: number; y: number }
interface Arc { a: P; b: P; link: AutoLink | null; phase: number; /** Un bout qui n'est pas posé dans la maison : une bulle, à côté de l'autre. */ moon?: { at: P; icon: string } }

const FROM = [56, 189, 248], TO = [251, 191, 36];
const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const outsideName: Record<Outside, StringKey> = {
  sun: 'autoOutsideSun', time: 'autoOutsideTime', home: 'autoOutsideHome', button: 'autoOutsideButton', notify: 'autoOutsideNotify', other: 'autoOutsideOther',
};

/** « il y a 3 min », dans la langue de la carte. */
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, (now - at) / 1000), f = new Intl.RelativeTimeFormat(getLang(), { numeric: 'auto', style: 'short' });
  if (s < 90) return f.format(-Math.round(s / 60) || 0, 'minute');
  if (s < 5400) return f.format(-Math.round(s / 60), 'minute');
  if (s < 129600) return f.format(-Math.round(s / 3600), 'hour');
  return f.format(-Math.round(s / 86400), 'day');
}

/** La courbe d'un lien : elle part vers le haut, comme un jet. */
function bend(a: P, b: P): P {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - Math.min(150, 18 + d * 0.28) };
}
const on = (a: P, c: P, b: P, k: number): P => {
  const q = 1 - k;
  return { x: q * q * a.x + 2 * q * k * c.x + k * k * b.x, y: q * q * a.y + 2 * q * k * c.y + k * k * b.y };
};

export class Autos {
  private links: AutoLink[] = [];
  private state: State = { kind: 'browse' };
  private readonly bar = document.createElement('div');
  private readonly sky = document.createElement('div');
  private readonly badges = new Map<Sky, HTMLButtonElement>();
  private readonly canvas = document.createElement('canvas');
  private readonly bursts = new Map<string, number>();
  /** Ce qu'on a touché en premier : une pastille, ou un badge du ciel. */
  private first: { entity?: string; sky?: Sky } | null = null;
  /** Ceux qui peuvent répondre au premier. */
  private readonly matches = new Set<string>();
  private drag: { id: number; x: number; y: number; x0: number; y0: number; moved: boolean; armed: boolean } | null = null;
  private arcs: Arc[] = [];
  private reading = true;
  private at = 0;
  private drawn = 0;
  private raised = 0;
  private closed = false;
  private readonly off: (() => void)[] = [];

  /** `first` : une automatisation déjà comprise (voir talk/whenever.ts), à relire avant de la créer. */
  constructor(private readonly host: AutosHost, first?: Recipe) {
    this.canvas.className = 'ow-arcs';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.sky.className = 'ow-sky';
    for (const s of SKY) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ow-surface ow-sky-badge';
      b.dataset.sky = s.id;
      b.append(icon(s.icon, 19), document.createTextNode(t(s.label)));
      b.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (!e.button) this.begin({ sky: s.id }, e, b); });
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.touch({ sky: s.id }); } });
      this.badges.set(s.id, b);
      this.sky.append(b);
    }
    this.bar.className = 'ow-surface ow-mode ow-autos';
    this.bar.setAttribute('role', 'region');
    this.bar.setAttribute('aria-label', t('autoTitle'));
    this.bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    host.root.append(this.canvas, this.sky, this.bar);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); this.back(); } };
    window.addEventListener('keydown', key, true);
    this.off.push(() => window.removeEventListener('keydown', key, true));
    if (first) this.state = { kind: 'make', recipe: first.then.kind === 'notify' ? { ...first, then: { ...first.then, service: this.phone } } : first, from: 'pins' };
    this.paint();
    void this.read();
  }

  // ── Lire la maison ───────────────────────────────────────────────────────

  private async read() {
    await this.host.ready().catch((e) => console.warn('[Owlnest] registry', e));
    if (this.closed) return;
    // Ce qu'on relie est peut-être à un autre étage.
    if (this.state.kind === 'make') { const { when, then } = this.state.recipe, id = then.entities[0] ?? when.entities[0]; if (id) this.host.reveal(id); }
    const { host } = this, hass = host.hass(), ids = Object.keys(hass.states).filter((id) => id.startsWith('automation.') && hass.states[id].state !== 'unavailable');
    const configs = new Map<string, unknown>(), scripts = new Map<string, unknown>();
    const each = async <T>(all: T[], run: (x: T) => Promise<void>) => {
      const queue = [...all];
      await Promise.all(Array.from({ length: 8 }, async () => { for (let x = queue.shift(); x !== undefined; x = queue.shift()) await run(x).catch(() => {}); }));
    };
    const ask = async (type: string, entity_id: string) => (await hass.callWS<{ config?: unknown }>({ type, entity_id }))?.config ?? null;
    await each(ids, async (id) => { configs.set(id, await ask('automation/config', id)); });
    // Un script appelé par une automatisation agit pour elle : deux niveaux suffisent.
    for (let wave = new Set([...configs.values()].flatMap(scriptsIn)), n = 0; wave.size && n < 2; n++) {
      const todo = [...wave].filter((id) => !scripts.has(id));
      await each(todo, async (id) => { scripts.set(id, await ask('script/config', id)); });
      wave = new Set(todo.flatMap((id) => scriptsIn(scripts.get(id))));
    }
    if (this.closed) return;
    const names = new Map<string, string>();
    for (const d of host.devices()) if (d.name) names.set(normalizeName(d.name), d.id);
    const home: LinkHome = {
      known: (id) => !!hass.states[id],
      ofDevice: host.ofDevice,
      ofArea: host.ofArea,
      named: (n) => { const d = names.get(normalizeName(n)); return d ? host.ofDevice(d) : []; },
      scene: (id) => { const l = hass.states[id]?.attributes?.entity_id; return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []; },
      script: (id) => { const c = scripts.get(id) as { sequence?: unknown } | null | undefined; return c?.sequence; },
    };
    this.links = ids.map((id) => ({ ...this.live(id), ...readAutomation(configs.get(id), home) }));
    this.reading = false;
    this.paint();
  }

  private live(id: string) {
    const s = this.host.hass().states[id], a = s?.attributes ?? {}, last = typeof a.last_triggered === 'string' ? Date.parse(a.last_triggered) : NaN;
    return { id, uid: typeof a.id === 'string' ? a.id : null, name: String(a.friendly_name ?? id.split('.')[1]), on: s?.state !== 'off', last: Number.isFinite(last) ? last : null };
  }

  /** Des nouvelles de Home Assistant : une automatisation vient peut-être de se déclencher. */
  update(hass: Hass) {
    let changed = false;
    for (const l of this.links) {
      if (!hass.states[l.id]) continue;
      const now = this.live(l.id);
      if (now.last && now.last !== l.last) { this.bursts.set(l.id, this.at); changed = true; }
      if (now.on !== l.on || now.last !== l.last || now.name !== l.name) { Object.assign(l, now); changed = true; }
    }
    // Celle qu'on vient de créer a reçu son vrai nom.
    const fresh = this.state.kind === 'link' ? this.state.fresh : undefined;
    if (fresh) {
      const id = Object.keys(hass.states).find((x) => x.startsWith('automation.') && hass.states[x].attributes?.id === fresh), l = this.links.find((x) => x.uid === fresh);
      if (id && l && l.id !== id && this.state.kind === 'link') { Object.assign(l, this.live(id)); this.state.id = id; changed = true; }
    }
    if (changed && this.state.kind !== 'make') this.paint();
  }

  /** Les automatisations qui touchent à ce qui est posé dans la maison, les plus vivantes d'abord. */
  private get mine(): AutoLink[] {
    const here = new Set(this.host.entities());
    return this.links.filter((l) => [...l.causes, ...l.effects].some((e) => e.entity && here.has(e.entity))).sort((a, b) => (b.last ?? 0) - (a.last ?? 0));
  }

  private get ideas(): Idea[] {
    const { host } = this, hass = host.hass(), phones = Object.keys(hass.services?.notify ?? {}).filter((x) => x.startsWith('mobile_app_'));
    return ideasFor({ states: hass.states, entities: host.entities(), room: host.room, links: this.links, sameDevice: host.sameDevice, phone: phones[0] ? `notify.${phones[0]}` : undefined });
  }

  /** Le premier téléphone à prévenir ; vide : une notification dans Home Assistant. */
  private get phone(): string { const id = Object.keys(this.host.hass().services?.notify ?? {}).find((x) => x.startsWith('mobile_app_')); return id ? `notify.${id}` : ''; }

  private get admin(): boolean { return this.host.hass().user?.is_admin !== false && typeof this.host.hass().callApi === 'function'; }

  // ── Relier ───────────────────────────────────────────────────────────────

  /** Un doigt se pose sur une pastille (la carte nous la passe) ou un badge. */
  begin(what: { entity?: string; sky?: Sky }, e: PointerEvent, el?: HTMLElement) {
    if (this.state.kind === 'make' && this.state.from === 'pins') this.first = null;
    const root = this.host.root.getBoundingClientRect();
    const spot = (ev: PointerEvent) => ({ x: ev.clientX - root.left, y: ev.clientY - root.top });
    const p = spot(e), armed = !this.first || this.same(what);
    this.drag = { id: e.pointerId, ...p, x0: p.x, y0: p.y, moved: false, armed };
    if (armed) this.first = what;
    const move = (ev: PointerEvent) => {
      const d = this.drag;
      if (!d || ev.pointerId !== d.id) return;
      Object.assign(d, spot(ev));
      if (!d.moved && Math.hypot(d.x - d.x0, d.y - d.y0) > 12) d.moved = true;
      ev.preventDefault();
    };
    const up = (ev: PointerEvent) => {
      const d = this.drag;
      if (!d || ev.pointerId !== d.id) return;
      // Ce geste est à nous : la carte y verrait un clic dans le vide.
      ev.stopPropagation();
      for (const [k, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]] as const) window.removeEventListener(k, fn as EventListener, true);
      this.drag = null;
      if (this.closed) return;
      if (ev.type === 'pointercancel') { this.first = null; this.paint(); return; }
      if (!d.moved) { if (armed) { this.first = null; this.touch(what); } else this.touch(what); return; }
      // Un trait : ce qui est sous le doigt à l'arrivée.
      const end = this.under(ev);
      if (end && armed && !this.same(end)) this.touch(end); else { this.first = null; this.paint(); }
    };
    for (const [k, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]] as const) window.addEventListener(k, fn as EventListener, true);
    try { el?.releasePointerCapture(e.pointerId); } catch { /* rien n'était capturé */ }
    if (armed) this.paint();
  }

  private same(x: { entity?: string; sky?: Sky }) { return !!this.first && this.first.entity === x.entity && this.first.sky === x.sky; }

  private under(e: PointerEvent): { entity?: string; sky?: Sky } | null {
    for (const [id, b] of this.badges) {
      const r = b.getBoundingClientRect();
      if (e.clientX > r.left - 8 && e.clientX < r.right + 8 && e.clientY > r.top - 8 && e.clientY < r.bottom + 8) return { sky: id };
    }
    const entity = this.host.pick(e);
    return entity ? { entity } : null;
  }

  /** Touché : c'est le premier des deux, ou bien le second. */
  private touch(x: { entity?: string; sky?: Sky }) {
    const { first } = this, { states } = this.host.hass();
    if (!first) {
      const id = x.entity;
      if (id && !whensFor(id, states[id]).length && !thensFor(id).length) { this.host.toast(t('autoCantUse')); return; }
      this.first = x;
      this.state = { kind: 'browse' };
      this.paint();
      return;
    }
    if (this.same(x)) { this.first = null; this.paint(); return; }
    this.first = null;
    const recipe = this.join(first, x);
    if (!recipe) { this.host.toast(t('autoNotLinkable')); this.paint(); return; }
    this.state = { kind: 'make', recipe, from: 'pins' };
    this.paint();
  }

  private join(a: { entity?: string; sky?: Sky }, b: { entity?: string; sky?: Sky }): Recipe | null {
    const { states } = this.host.hass();
    if (a.entity && b.entity) return linkOf(a.entity, b.entity, states);
    const sky = a.sky ?? b.sky, entity = a.entity ?? b.entity;
    if (!sky || !entity) return null;
    if (sky === 'notify') return toPhone(entity, this.phone, states);
    return fromOutside(SKY.find((s) => s.id === sky)!.when, entity, states);
  }

  /** Un clic dans le vide : l'arc qui passe là, ou rien. */
  tap(clientX: number, clientY: number) {
    if (this.first) { this.first = null; this.paint(); return; }
    const r = this.host.root.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top;
    let best: AutoLink | null = null, near = 14;
    for (const arc of this.arcs) {
      if (!arc.link) continue;
      const c = bend(arc.a, arc.b);
      for (let k = 0.08; k < 0.93; k += 0.04) { const p = on(arc.a, c, arc.b, k), d = Math.hypot(p.x - x, p.y - y); if (d < near) { near = d; best = arc.link; } }
    }
    if (best) this.open(best.id);
    else if (this.state.kind === 'link') { this.state = { kind: 'browse' }; this.paint(); }
  }

  private open(id: string) {
    this.state = { kind: 'link', id };
    this.first = null;
    const l = this.links.find((x) => x.id === id), seen = this.host.places(), all = l ? [...l.effects, ...l.causes].filter((e) => e.entity) : [];
    if (all.length && !all.some((e) => seen.has(e.entity!))) { const here = new Set(this.host.entities()), to = all.find((e) => here.has(e.entity!)); if (to) this.host.reveal(to.entity!); }
    this.paint();
  }

  private back() {
    if (this.first) { this.first = null; this.paint(); return; }
    if (this.state.kind === 'browse') { this.host.close(); return; }
    this.state = this.state.kind === 'make' && this.state.from === 'ideas' ? { kind: 'ideas' } : { kind: 'browse' };
    this.paint();
  }

  // ── La barre ─────────────────────────────────────────────────────────────

  private paint() {
    if (this.closed) return;
    const { state } = this, say = this.first ? this.partOne() : null;
    this.matches.clear();
    if (this.first) for (const id of this.host.places().keys()) if (id !== this.first.entity && this.join(this.first, { entity: id })) this.matches.add(id);
    this.bar.dataset.state = say ? 'first' : state.kind;
    this.bar.replaceChildren(...(say ?? (state.kind === 'make' ? this.makeView(state.recipe) : state.kind === 'link' ? this.linkView(state) : state.kind === 'ideas' ? this.ideasView() : this.browseView())));
    for (const [id, b] of this.badges) b.classList.toggle('ow-on', this.first?.sky === id);
    // Pendant qu'on relie, la maison ne bouge pas : la cible partirait de sous le doigt.
    const big = !say && (state.kind === 'make' || state.kind === 'ideas'), h = big ? Math.min(200, this.bar.offsetHeight + 12) : 140;
    if (Math.abs(h - this.raised) > 6) { this.raised = h; this.host.raise(h); }
  }

  private head(title: string, sub: string, ...tools: HTMLElement[]): HTMLElement {
    const head = document.createElement('div');
    head.className = 'ow-autos-head';
    const words = document.createElement('div'), b = document.createElement('b'), s = document.createElement('small');
    b.textContent = title;
    s.textContent = sub;
    words.append(b, s);
    head.append(words, ...tools);
    return head;
  }

  private button(label: string, run: () => void, cls = 'ow-btn', glyph?: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    if (glyph) b.append(icon(glyph, cls.includes('ow-ib') ? 18 : 15));
    if (cls.includes('ow-ib')) { b.title = label; b.setAttribute('aria-label', label); } else b.append(document.createTextNode(label));
    b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
    return b;
  }

  private get closer() { return this.button(t('autoClose'), () => this.host.close(), 'ow-ib ow-x', 'close'); }

  private partOne(): HTMLElement[] {
    const f = this.first!, name = f.entity ? this.host.name(f.entity) : t(SKY.find((s) => s.id === f.sky)!.label);
    return [this.head(name, t('autoPickSecond'), this.button(t('autoCancel'), () => { this.first = null; this.paint(); }))];
  }

  private browseView(): HTMLElement[] {
    const mine = this.mine, ideas = this.admin && !this.reading ? this.ideas : [];
    const sub = this.reading ? t('autoReading') : this.admin ? t('autoHint') : t('autoAdmin');
    const out = [this.head(this.reading ? t('autoTitle') : mine.length ? tn('autoCount', mine.length) : t('autoNone'), sub,
      ...(ideas.length ? [this.button(`${t('autoIdeas')} ${ideas.length}`, () => { this.state = { kind: 'ideas' }; this.paint(); }, 'ow-btn ow-primary', 'sparkle')] : []), this.closer)];
    if (mine.length) {
      const row = document.createElement('div');
      row.className = 'ow-autos-row';
      for (const l of mine) {
        const b = this.button(l.name, () => this.open(l.id), `ow-chip${l.on ? '' : ' ow-dim'}`);
        const dot = document.createElement('i');
        dot.className = l.on ? 'ow-live ow-on' : 'ow-live';
        b.prepend(dot);
        row.append(b);
      }
      out.push(row);
    }
    return out;
  }

  private endName(e: End): string {
    if (e.entity) return this.host.name(e.entity);
    if (e.outside === 'sun' && e.text) return t(e.text === 'sunrise' ? 'autoSunrise' : 'autoSunset');
    return e.outside === 'time' && e.text ? e.text : t(outsideName[e.outside!]);
  }

  /** « C'est en place » ; et si elle attend la nuit, on le dit : sinon, on la croirait en panne. */
  private placed(only?: Only): string {
    const up = this.host.hass().states['sun.sun']?.state === 'above_horizon';
    return t(only === 'night' && up ? 'autoWaitsNight' : only === 'day' && !up ? 'autoWaitsDay' : 'autoCreated');
  }

  private linkView(state: { id: string; fresh?: string; only?: Only }): HTMLElement[] {
    const l = this.links.find((x) => x.id === state.id);
    if (!l) { this.state = { kind: 'browse' }; return this.browseView(); }
    const { host } = this, line = document.createElement('div'), few = (all: End[]) => {
      const names = [...new Set(all.map((e) => this.endName(e)))];
      return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
    };
    line.className = 'ow-autos-line';
    const a = document.createElement('span'), b = document.createElement('span');
    a.textContent = few(l.causes) || t('autoOutsideOther');
    b.textContent = few(l.effects) || t('autoOutsideOther');
    line.append(a, icon('arrow', 16), b);
    const made = !!state.fresh;
    // Un vrai interrupteur : on lit l'état, on le change du même geste.
    const toggle = document.createElement('label'), sw = document.createElement('button');
    toggle.className = 'ow-autos-switch';
    sw.type = 'button';
    sw.className = `ow-switch${l.on ? ' ow-on' : ''}`;
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(l.on));
    sw.addEventListener('click', (e) => {
      e.stopPropagation();
      host.hass().callService('automation', l.on ? 'turn_off' : 'turn_on', { entity_id: l.id });
      l.on = !l.on;
      this.paint();
    });
    toggle.append(sw, document.createTextNode(t(l.on ? 'autoEnabled' : 'autoDisabled')));
    const tools = document.createElement('div');
    tools.className = 'ow-autos-tools';
    if (made) tools.append(this.button(t('autoUndo'), () => void this.remove(l)));
    else tools.append(toggle, this.button(t('autoRun'), () => { host.hass().callService('automation', 'trigger', { entity_id: l.id }); this.bursts.set(l.id, this.at); }, 'ow-btn', 'play'));
    if (l.uid && this.admin) tools.append(this.button(t('autoEdit'), () => this.visit(`/config/automation/edit/${l.uid}`), 'ow-btn ow-ghost'));
    return [this.head(l.name, made ? this.placed(state.only) : l.last ? t('autoLast').replace('{x}', ago(l.last)) : t('autoNever'), this.button(t('autoBack'), () => this.back(), 'ow-ib', 'back'), this.closer), line, tools];
  }

  /** L'éditeur de Home Assistant, sans recharger la page. */
  private visit(path: string) {
    history.pushState(null, '', path);
    window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false }, bubbles: true, composed: true }));
  }

  private ideasView(): HTMLElement[] {
    const box = document.createElement('div');
    box.className = 'ow-autos-ideas';
    for (const i of this.ideas) {
      const b = document.createElement('button'), name = document.createElement('strong'), text = document.createElement('small');
      b.type = 'button';
      b.className = 'ow-idea';
      name.textContent = i.room ? `${t(i.title)} · ${i.room}` : t(i.title);
      text.textContent = this.phrase(i.recipe);
      b.append(name, text);
      b.addEventListener('click', (e) => { e.stopPropagation(); this.state = { kind: 'make', recipe: i.recipe, from: 'ideas' }; this.paint(); });
      box.append(b);
    }
    return [this.head(t('autoIdeasTitle'), t('autoIdeasHint'), this.button(t('autoBack'), () => this.back(), 'ow-ib', 'back'), this.closer), box];
  }

  private phrase(r: Recipe) { return sentence(r, this.host.name, String(this.host.hass().states[r.when.entities[0]]?.attributes?.unit_of_measurement ?? '')); }

  /** La phrase à trous : chaque choix possible est un menu, à sa place dans la phrase. */
  private makeView(r: Recipe): HTMLElement[] {
    const { host } = this, { states } = host.hass(), box = document.createElement('div'), src = r.when.entities[0], dst = r.then.entities[0];
    box.className = 'ow-phrase';
    const change = (next: Recipe, keep = false) => { if (this.state.kind === 'make') { this.state = { ...this.state, recipe: keep ? next : sensible(next, states) }; this.paint(); } };
    const word = (text: string, strong = false) => { const e = document.createElement(strong ? 'b' : 'span'); e.textContent = text; box.append(e); };
    const pick = <T extends string>(label: string, all: [T, string][], now: T, set: (v: T) => void) => {
      const s = document.createElement('select');
      s.setAttribute('aria-label', label);
      s.className = 'ow-pick';
      for (const [v, text] of all) { const o = document.createElement('option'); o.value = v; o.textContent = text; o.selected = v === now; s.append(o); }
      s.addEventListener('change', () => set(s.value as T));
      box.append(s);
    };
    const field = (type: string, value: string, label: string, set: (v: string) => void, unit = '') => {
      const f = document.createElement('input');
      f.type = type;
      f.value = value;
      f.className = 'ow-pick';
      f.setAttribute('aria-label', label);
      if (type === 'number') { f.step = 'any'; f.inputMode = 'decimal'; }
      f.addEventListener('change', () => set(f.value));
      box.append(f);
      if (unit) word(unit);
    };
    const minutes = (all: number[], n: number): [string, string][] => [...new Set([...all, n])].sort((x, y) => x - y).map((v) => [String(v), v >= 60 && v % 60 === 0 ? `${v / 60} h` : `${v} min`]);

    // Quand…
    const outside = !r.when.entities.length, names = (ids: string[]) => ids.map(host.name).join(', ');
    if (!outside) { word(t('autoWhenWord')); word(names(r.when.entities), true); }
    const whens = outside ? OUTSIDE_WHENS : whensFor(src, states[src]);
    pick(t('autoWhenWord'), whens.map((k) => [k, whenLabel(k).replace(/\s*\{n\}.*$/, '').trim()]), r.when.kind, (k) => change({ ...r, when: { ...r.when, kind: k as WhenKind } }));
    const need = whenNeeds(r.when.kind);
    if (need === 'minutes') pick(t('autoHowLong'), minutes([1, 2, 5, 10, 30, 60], Number(r.when.at)), String(r.when.at), (v) => change({ ...r, when: { ...r.when, at: Number(v) } }, true));
    if (need === 'value') field('number', String(r.when.at), t('autoValue'), (v) => change({ ...r, when: { ...r.when, at: Number(v) } }, true), String(states[src]?.attributes?.unit_of_measurement ?? ''));
    if (need === 'clock') field('time', String(r.when.at), t('autoOutsideTime'), (v) => { if (v) change({ ...r, when: { ...r.when, at: v.slice(0, 5) } }, true); });
    word(',');
    box.lastElementChild!.className = 'ow-comma';

    // …faire…
    if (r.then.kind === 'notify') {
      const phones = Object.keys(host.hass().services?.notify ?? {}).filter((x) => x.startsWith('mobile_app_')).map((x) => `notify.${x}`);
      word(t('autoThenNotify'), true);
      const label = (s: string) => s.replace('notify.mobile_app_', '').replace(/_/g, ' ');
      pick(t('autoThenNotify'), [...phones.map((s): [string, string] => [s, label(s)]), ['', 'Home Assistant']], r.then.service ?? '', (v) => change({ ...r, then: { ...r.then, service: v } }, true));
    } else {
      pick(t('autoDo'), thensFor(dst).map((k) => [k, thenLabel(k)]), r.then.kind, (k) => change({ ...r, then: { ...r.then, kind: k as ThenKind, level: undefined } }));
      word(names(r.then.entities), true);
      const level = thenNeeds(r.then.kind, dst);
      if (level === 'percent') pick(t('autoLevel'), [['', t('autoAsBefore')], ...[15, 30, 50, 80, 100].map((n): [string, string] => [String(n), `${n} %`])], String(r.then.level ?? ''), (v) => change({ ...r, then: { ...r.then, level: v ? Number(v) : undefined } }, true));
      if (level === 'degrees') field('number', String(r.then.level ?? 19), t('autoLevel'), (v) => change({ ...r, then: { ...r.then, level: Number(v) } }, true), '°');
    }
    pick(t('autoOnlyWord'), onlysFor(r).map((k) => [k, onlyLabel(k)]), r.only, (k) => change({ ...r, only: k as Only }, true));
    if (canUndo(r)) {
      const back = thenLabel(({ on: 'off', off: 'on', open: 'close', close: 'open', play: 'pause', pause: 'play', cut: 'on', start: 'dock', dock: 'start' } as Record<string, ThenKind>)[r.then.kind]);
      pick(t('autoAfter'), [['', t('autoNoUndo')], ...[...new Set([...undoTimes(r), ...(r.undo === null ? [] : [r.undo])])].sort((x, y) => x - y).map((n): [string, string] => [String(n), n ? t('autoUndoAfter').replace('{verb}', back).replace('{n}', String(n)) : t('autoUndoNow').replace('{verb}', back)])], r.undo === null ? '' : String(r.undo), (v) => change({ ...r, undo: v === '' ? null : Number(v) }, true));
    }

    const tools = document.createElement('div');
    tools.className = 'ow-autos-tools';
    const flip = src && dst ? linkOf(dst, src, states) : null;
    if (flip && flip.when.entities[0] === dst && r.when.entities.length === 1 && r.then.entities.length === 1) tools.append(this.button(t('autoSwap'), () => change(flip, true), 'ow-btn ow-ghost', 'swap'));
    tools.append(this.button(t('autoTry'), () => this.tryIt(r), 'ow-btn', 'play'), this.button(t('autoCreate'), () => void this.create(r), 'ow-btn ow-primary', 'check'));
    return [this.head(t('autoNew'), this.admin ? t('autoNewHint') : t('autoAdmin'), this.button(t('autoBack'), () => this.back(), 'ow-ib', 'back'), this.closer), box, tools];
  }

  private tryIt(r: Recipe) {
    for (const c of trial(r)) this.host.hass().callService(c.domain, c.service, c.data);
    this.bursts.set('', this.at);
  }

  // ── Créer pour de vrai ───────────────────────────────────────────────────

  private async create(r: Recipe) {
    const { host } = this, hass = host.hass();
    if (!this.admin) { host.toast(t('autoAdmin'), true); return; }
    const uid = String(Date.now()), name = this.phrase(r);
    this.bar.classList.add('ow-busy');
    try {
      await hass.callApi!('POST', `config/automation/config/${uid}`, toConfig(r, name, hass.config?.version));
    } catch (e) {
      console.warn('[Owlnest] automation', e);
      host.toast(t('autoFailed'), true);
      return;
    } finally { this.bar.classList.remove('ow-busy'); }
    if (this.closed) return;
    const out = (k: WhenKind): Outside => (k === 'sunset' || k === 'sunrise' ? 'sun' : k === 'time' ? 'time' : 'home');
    const link: AutoLink = {
      id: `automation.owlnest_${uid}`, uid, name, on: true, last: null,
      causes: r.when.entities.length ? r.when.entities.map((entity) => ({ entity })) : [{ outside: out(r.when.kind) }],
      effects: r.then.entities.length ? r.then.entities.map((entity) => ({ entity })) : [{ outside: 'notify' }],
    };
    this.links.unshift(link);
    this.bursts.set(link.id, this.at);
    this.state = { kind: 'link', id: link.id, fresh: uid, only: r.only };
    this.paint();
  }

  private async remove(l: AutoLink) {
    try { await this.host.hass().callApi!('DELETE', `config/automation/config/${l.uid}`); } catch (e) { console.warn('[Owlnest] automation', e); this.host.toast(t('autoFailed'), true); return; }
    this.links = this.links.filter((x) => x !== l);
    this.state = { kind: 'browse' };
    this.host.toast(t('autoUndone'));
    this.paint();
  }

  // ── Le dessin ────────────────────────────────────────────────────────────

  private skyAt(id: Sky): P | null {
    const b = this.badges.get(id);
    return b ? { x: this.sky.offsetLeft + b.offsetLeft + b.offsetWidth / 2, y: this.sky.offsetTop + b.offsetTop + b.offsetHeight + 2 } : null;
  }

  private endAt(e: End, seen: Map<string, P>): P | null {
    if (e.entity) return seen.get(e.entity) ?? null;
    return e.outside && e.outside !== 'button' && e.outside !== 'other' ? this.skyAt(e.outside) : null;
  }

  private glyph(e: End | undefined): string {
    if (e?.outside) return { sun: 'sun', time: 'clock', home: 'walk', notify: 'bell', button: 'target', other: 'bolt' }[e.outside];
    const d = e?.entity?.split('.')[0] ?? '';
    return ({ light: 'bulb', switch: 'plug', cover: 'awning', media_player: 'play', binary_sensor: 'motion', event: 'target', button: 'target', climate: 'temp', lock: 'lock', person: 'walk', alarm_control_panel: 'lock', sensor: 'sensor', camera: 'camera', siren: 'speaker' } as Record<string, string>)[d] ?? 'bolt';
  }

  private readonly glyphs = new Map<string, HTMLImageElement>();

  /** Un dessin de la carte, prêt pour le calque. */
  private stamp(name: string): HTMLImageElement {
    let img = this.glyphs.get(name);
    if (!img) {
      const svg = icon(name, 32);
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      svg.setAttribute('stroke', '#e2e8f0');
      svg.style.color = '#e2e8f0';
      img = new Image();
      img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg.outerHTML.replace(/currentColor/g, '#e2e8f0'))}`;
      this.glyphs.set(name, img);
    }
    return img;
  }

  private layout(seen: Map<string, P>): Arc[] {
    const arcs: Arc[] = [], { state } = this;
    const add = (l: AutoLink | null, causes: End[], effects: End[], cap: number) => {
      let n = 0;
      for (const c of causes) for (const e of effects) {
        const a = this.endAt(c, seen), b = this.endAt(e, seen);
        // Du ciel au ciel, il n'y a rien à voir.
        if (!a || !b || (c.outside && e.outside) || (c.entity && c.entity === e.entity) || n++ >= cap) continue;
        arcs.push({ a, b, link: l, phase: ((arcs.length * 0.37) % 1) });
      }
    };
    if (state.kind === 'make') {
      const { when, then } = state.recipe, out: Outside = when.kind === 'time' ? 'time' : when.kind === 'back' || when.kind === 'empty' ? 'home' : 'sun';
      add(null, when.entities.length ? when.entities.map((entity) => ({ entity })) : [{ outside: out }], then.entities.length ? then.entities.map((entity) => ({ entity })) : [{ outside: 'notify' }], 24);
    }
    const crowd = new Map<string, number>();
    for (const l of this.links) {
      const chosen = state.kind === 'link' && state.id === l.id;
      if (!chosen && state.kind !== 'browse' && !this.bursts.has(l.id)) continue;
      const before = arcs.length;
      add(l, l.causes, l.effects, chosen ? 40 : 6);
      if (arcs.length > before) continue;
      // Un seul bout est visible : l'autre (un bouton, un appareil d'un autre étage) flotte à côté.
      const at = (all: End[]) => all.map((e) => ({ e, p: e.entity ? seen.get(e.entity) : undefined })).filter((x): x is { e: End; p: P } => !!x.p);
      const causes = at(l.causes), effects = at(l.effects), near = effects.length ? effects : causes;
      if (!near.length) continue;
      const lost = (effects.length ? l.causes : l.effects)[0], key = near[0].e.entity!, n = crowd.get(key) ?? 0, m = near.reduce((s, x) => ({ x: s.x + x.p.x / near.length, y: s.y + x.p.y / near.length }), { x: 0, y: 0 });
      crowd.set(key, n + 1);
      const moon = { x: m.x + (n % 2 ? 1 : -1) * (30 + 34 * Math.floor(n / 2)), y: m.y - 62 - 8 * (n % 3) };
      near.slice(0, chosen ? 20 : 4).forEach((x, i) => arcs.push({ a: effects.length ? moon : x.p, b: effects.length ? x.p : moon, link: l, phase: (arcs.length * 0.37) % 1, ...(i ? {} : { moon: { at: moon, icon: this.glyph(lost) } }) }));
    }
    return arcs;
  }

  /** À chaque image. */
  step(dt: number) {
    if (this.closed) return;
    this.at += dt;
    if (this.at - this.drawn < 1 / 40) return;
    this.drawn = this.at;
    const { root } = this.host, w = root.clientWidth, h = root.clientHeight, dpr = Math.min(2, globalThis.devicePixelRatio || 1), c = this.canvas;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';
    const seen = this.host.places(), still = calm();
    this.arcs = this.layout(seen);
    const alone = this.state.kind === 'link' ? this.state.id : null, quiet = !!this.first;
    for (const arc of this.arcs) {
      const { a, b, link } = arc, m = bend(a, b), born = this.bursts.get(link?.id ?? ''), chosen = !link || link.id === alone;
      const strength = quiet ? 0.12 : chosen ? 0.95 : alone ? 0.1 : link!.on ? 0.42 : 0.16;
      const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      g.addColorStop(0, rgba(FROM, strength));
      g.addColorStop(1, rgba(TO, strength));
      ctx.strokeStyle = g;
      ctx.lineWidth = chosen ? 3 : 1.8;
      ctx.setLineDash(link && !link.on ? [3, 7] : []);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(m.x, m.y, b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const comet = (k: number, r: number, alpha: number) => {
        const p = on(a, m, b, k), col = FROM.map((v, i) => Math.round(v + (TO[i] - v) * k));
        ctx.fillStyle = rgba(col, alpha * 0.28);
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, 7); ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
      };
      if (!still && !quiet && (!link || link.on) && (chosen || !alone)) comet((this.at * (chosen ? 0.55 : 0.28) + arc.phase) % 1, chosen ? 3 : 1.9, chosen ? 1 : 0.75);
      if (arc.moon) {
        const { at } = arc.moon, img = this.stamp(arc.moon.icon);
        ctx.globalAlpha = quiet ? 0.2 : chosen ? 1 : alone ? 0.2 : link!.on ? 0.9 : 0.5;
        ctx.fillStyle = 'rgba(15,20,34,0.92)';
        ctx.strokeStyle = 'rgba(148,163,184,0.5)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(at.x, at.y, 13, 0, 7); ctx.fill(); ctx.stroke();
        if (img.complete && img.naturalWidth) ctx.drawImage(img, at.x - 8, at.y - 8, 16, 16);
        ctx.globalAlpha = 1;
      }
      // Elle vient de se déclencher : l'étincelle.
      const age = born === undefined ? 9 : (this.at - born) / 0.9;
      if (age < 1) for (let i = 0; i < 7; i++) { const k = age - i * 0.03; if (k > 0) comet(k, 5.5 - i * 0.65, 1 - i * 0.13); }
      else if (age < 1.6) { ctx.strokeStyle = rgba(TO, (1.6 - age) / 0.6); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(b.x, b.y, 18 + (age - 1) * 40, 0, 7); ctx.stroke(); }
    }
    for (const [id, born] of this.bursts) if (this.at - born > 1.5) this.bursts.delete(id);
    this.drawFirst(ctx, seen, still);
  }

  /** Le premier des deux est choisi : lui, ceux qui peuvent lui répondre, et le trait qui suit le doigt. */
  private drawFirst(ctx: CanvasRenderingContext2D, seen: Map<string, P>, still: boolean) {
    const f = this.first;
    if (!f) return;
    const from = f.entity ? seen.get(f.entity) : this.skyAt(f.sky!), pulse = still ? 0 : Math.sin(this.at * 5) * 2;
    for (const [id, p] of seen) {
      if (!this.matches.has(id)) continue;
      ctx.strokeStyle = rgba(TO, 0.75);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 23 + pulse, 0, 7); ctx.stroke();
    }
    if (!from) return;
    if (f.entity) { ctx.strokeStyle = rgba(FROM, 1); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(from.x, from.y, 25 - pulse, 0, 7); ctx.stroke(); }
    const d = this.drag;
    if (!d?.moved || !d.armed) return;
    const to = { x: d.x, y: d.y }, m = bend(from, to), g = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
    g.addColorStop(0, rgba(FROM, 1));
    g.addColorStop(1, rgba(TO, 1));
    ctx.strokeStyle = g;
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.quadraticCurveTo(m.x, m.y, to.x, to.y); ctx.stroke();
    ctx.fillStyle = rgba(TO, 1);
    ctx.beginPath(); ctx.arc(to.x, to.y, 7, 0, 7); ctx.fill();
  }

  dispose() {
    this.closed = true;
    this.off.splice(0).forEach((f) => f());
    this.canvas.remove();
    this.sky.remove();
    this.bar.remove();
    this.host.raise(0);
  }
}
