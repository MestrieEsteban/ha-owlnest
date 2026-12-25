/**
 * Revoir une journée de la maison, en 3D : une barre du temps au bas de la
 * carte, le soleil qui traverse le ciel, les lampes et les portes telles
 * qu'elles étaient. Rien n'est commandé pendant ce temps : on regarde.
 *
 * Un cran plus loin que maintenant, la même barre montre ce qui vient : les
 * prochaines 24 heures, puis demain (voir `tomorrow.ts`).
 *
 * La carte donne de quoi afficher un état et rend la main à chaque image ; le
 * passé est lu dans `past.ts`.
 */
import type { Hass, HassState } from '../types';
import { t, getLang, type StringKey } from '../i18n';
import { WET } from '../talk/forecast';
import { icon } from '../ui/icons';
import { askHistory, Pace, Past, type Happening, type Kind } from './past';
import { sunAt, type SunPlace } from './sun';
import { Film, canFilm } from './film';

export interface ReplayHost {
  /** Le calque de la carte, où se pose la barre. */
  root: HTMLElement;
  /** Les entités que la maison montre. */
  ids: () => string[];
  /** Ce qui devrait arriver entre ces deux instants. */
  ahead: (from: number, to: number) => Promise<Past>;
  /** L'entité météo de la carte ; `null` : elle n'en montre pas. */
  weather: () => string | null;
  /** La maison telle qu'elle était : ses états et son soleil. */
  show: (states: Record<string, HassState>, sun: SunPlace) => void;
  /** Le soleil seul a bougé. */
  shine: (sun: SunPlace) => void;
  /** Un appareil vient de changer : sa pastille le fait voir. */
  pulse: (id: string) => void;
  /** Son nom, son icône et son état en clair. */
  tell: (id: string, state: HassState) => { name: string; icon: string; text: string };
  /** Tourne lentement autour de la maison, en radians. */
  orbit: (angle: number) => void;
  canvas: () => HTMLCanvasElement | null;
  toast: (message: string, warn?: boolean) => void;
  /** Le direct reprend. */
  close: () => void;
  /** Le soleil avance par pas, en degrés : chaque pas refait les ombres. */
  sunStep: () => number;
}

const DAY = 86_400_000;
/** Durées de lecture proposées, en secondes. */
const LENGTHS = [30, 60, 180];
const FILM_LENGTH = 24;
export const KIND_COLOR: Record<Kind, string> = { light: '#facc15', opening: '#38bdf8', motion: '#a78bfa', people: '#34d399', other: '#94a3b8' };
const KINDS: Kind[] = ['other', 'motion', 'people', 'opening', 'light'];

/** Le ciel sur la frise, selon la hauteur du soleil. */
const SKY: [number, number, number, number][] = [
  [-18, 10, 18, 44], [-8, 27, 34, 78], [-3, 92, 70, 118], [0, 214, 122, 88], [5, 240, 190, 130], [14, 142, 192, 232], [40, 110, 178, 232],
];
export function skyInk(elevation: number): string {
  let i = 0;
  while (i < SKY.length - 2 && elevation > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1], k = Math.min(1, Math.max(0, (elevation - a[0]) / (b[0] - a[0])));
  return `rgb(${[1, 2, 3].map((j) => Math.round(a[j] + (b[j] - a[j]) * k)).join(',')})`;
}

/** Demain, en nombre de jours « avant » : au-delà, on ne devine plus rien. */
export const TOMORROW = -2;

/** La fenêtre montrée : 0, les dernières 24 h, puis hier, avant-hier… en journées entières ; -1, les prochaines 24 h ; -2, demain. */
export function dayWindow(back: number, now: number): { from: number; to: number } {
  if (back === 0) return { from: now - DAY, to: now };
  if (back === -1) return { from: now, to: now + DAY };
  const d = new Date(now), k = back < 0 ? back + 1 : back;
  // Par le calendrier, pas par tranches de 24 h : deux journées par an n'en font pas 24.
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate() - k).getTime();
  return { from, to: new Date(d.getFullYear(), d.getMonth(), d.getDate() - k + 1).getTime() };
}

/** La dernière fois qu'il était cette heure-là, dans la fenêtre montrée ; `next` : la prochaine fois. */
export function momentIn(w: { from: number; to: number }, hour: number, next = false): number {
  if (next) {
    const d = new Date(w.from), on = (plus: number, h = hour) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus, h).getTime();
    const at = on(0) >= w.from ? on(0) : on(1);
    // « Ce soir », dit à 20 h : la soirée a commencé ; « cette nuit », dit à une heure du matin, aussi. Demain part de minuit : l'heure dite y est toujours.
    return w.from !== on(0, 0) && at - w.from > 18 * 3_600_000 && (d.getHours() > 4 || hour > 21) ? w.from : at;
  }
  const d = new Date(w.to - 1), at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour).getTime();
  const last = at <= w.to ? at : new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, hour).getTime();
  return Math.max(w.from, last);
}

export class Replay {
  /** Le direct, qui continue d'arriver pendant qu'on regarde le passé. */
  live: Hass;
  /** Le soleil de l'instant montré. */
  sun: SunPlace;
  private readonly bar: HTMLDivElement;
  private readonly clock = document.createElement('b');
  private readonly date = document.createElement('small');
  private readonly told = document.createElement('div');
  private readonly strip = document.createElement('canvas');
  private readonly play = document.createElement('button');
  private readonly dayName = document.createElement('span');
  private readonly next = document.createElement('button');
  private readonly filmBtn = document.createElement('button');
  private readonly lengths: HTMLButtonElement[] = [];
  private back = 0;
  private window: { from: number; to: number };
  private past: Past | null = null;
  private pace: Pace | null = null;
  private part = 0;
  private at: number;
  private shownAt: number | null = null;
  private playing = false;
  private length = 60;
  private token = 0;
  private film: Film | null = null;
  private backdrop: HTMLCanvasElement | null = null;
  private readonly resize: ResizeObserver | null;
  private closed = false;

  /** L'heure demandée à l'ouverture (« qu'est-ce qui s'est passé cette nuit ? »). */
  private hour: number | null;

  constructor(private readonly host: ReplayHost, live: Hass, start: { back?: number; hour?: number } = {}) {
    this.live = live;
    this.back = Math.max(TOMORROW, start.back ?? 0);
    this.hour = start.hour ?? null;
    this.window = dayWindow(this.back, Date.now());
    this.at = this.ahead ? this.window.from : this.window.to;
    this.sun = this.sunOf(this.at);
    this.bar = this.build();
    host.root.append(this.bar);
    this.resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { this.backdrop = null; this.paint(); });
    this.resize?.observe(this.strip);
    void this.load();
  }

  /** On regarde ce qui vient, pas ce qui est passé. */
  get ahead(): boolean { return this.back < 0; }

  private get place() {
    const c = this.live.config as { latitude?: number; longitude?: number } | undefined;
    // Sans adresse connue, Paris : un jour qui se lève et se couche vaut mieux que rien.
    return { lat: c?.latitude ?? 48.86, lon: c?.longitude ?? 2.35 };
  }

  private sunOf(at: number): SunPlace { return { ...sunAt(at, this.place.lat, this.place.lon), at }; }

  // ── La journée ───────────────────────────────────────────────────────────

  private async load() {
    const token = ++this.token;
    this.stopFilm(false);
    this.setPlaying(false);
    this.window = dayWindow(this.back, Date.now());
    this.past = null;
    this.pace = null;
    this.backdrop = null;
    this.bar.classList.add('ow-busy');
    this.bar.classList.toggle('ow-ahead', this.ahead);
    this.bar.setAttribute('aria-label', t(this.ahead ? 'exploreAhead' : 'replayTitle'));
    this.say(t(this.ahead ? 'aheadLoading' : 'replayLoading'));
    this.paintDay();
    this.paint();
    const { from, to } = this.window, ids = this.host.ids();
    let past: Past;
    try {
      past = this.ahead ? await this.host.ahead(from, to) : new Past(await askHistory(this.live, ids, from, to), ids, this.live.states, from, to);
    } catch (e) {
      if (token !== this.token || this.closed) return;
      console.warn('[Owlnest] history', e);
      this.bar.classList.remove('ow-busy');
      this.say(t('replayError'));
      return;
    }
    if (token !== this.token || this.closed) return;
    this.bar.classList.remove('ow-busy');
    this.past = past;
    this.backdrop = null;
    // Un lever ou un coucher de soleil se regarde, même quand la maison dort.
    this.pace = new Pace(from, to, past.happenings.map((h) => h.t), (at) => Math.max(0, 1.6 - Math.abs(this.sunOf(at).elevation - 2) / 6));
    this.shownAt = null;
    this.seek(this.hour === null ? 0 : this.pace.partOf(momentIn(this.window, this.hour, this.ahead)));
    this.hour = null;
    // Sans histoire à raconter, le soleil et la météo valent quand même le coup d'œil.
    if (this.ahead && !past.happenings.length) this.say(t('aheadNothing'));
    if (past.empty && !this.ahead) { this.say(t('replayEmpty')); return; }
    this.setPlaying(true);
  }

  private turnDay(by: number) {
    const back = this.back + by;
    if (back < TOMORROW) return;
    this.back = back;
    void this.load();
  }

  // ── Avancer dans le temps ────────────────────────────────────────────────

  /** Combien de temps passe dans la maison pendant une seconde à l'écran ; 0 à l'arrêt. */
  get rate(): number { return this.playing && this.pace ? (this.window.to - this.window.from) / 1000 / (this.film ? FILM_LENGTH : this.length) : 0; }

  /** À chaque image de la carte. */
  step(dt: number) {
    if (!this.playing || !this.pace) return;
    const part = this.part + dt / (this.film ? FILM_LENGTH : this.length);
    if (this.film) this.host.orbit(dt * 0.045);
    this.seek(Math.min(1, part), true);
    if (part >= 1) {
      if (this.film) this.stopFilm(true);
      this.setPlaying(false);
    }
  }

  /** Une image vient d'être dessinée : la vidéo la prend. */
  rendered() {
    const canvas = this.film ? this.host.canvas() : null;
    if (!this.film || !canvas) return;
    const h = this.past?.latest(this.at, 45 * 60_000) ?? null;
    const told = h ? this.words(h) : null;
    this.film.add(canvas, { clock: this.clock.textContent ?? '', date: this.date.textContent ?? '', part: this.part, told, ink: h ? KIND_COLOR[h.kind] : '' });
  }

  private seek(part: number, playing = false) {
    if (!this.pace || !this.past) return;
    this.part = part;
    const before = this.shownAt, at = this.pace.timeAt(part);
    this.at = at;
    const sun = this.sunOf(at);
    const moved = Math.abs(sun.elevation - this.sun.elevation) + Math.abs(sun.azimuth - this.sun.azimuth) * Math.cos((sun.elevation * Math.PI) / 180);
    if (before === null || this.past.changed(before, at)) {
      this.sun = sun;
      this.shownAt = at;
      this.host.show(this.past.statesAt(at, this.live.states), sun);
      if (playing && before !== null) for (const h of this.past.between(before, at)) this.host.pulse(h.id);
    } else if (moved >= this.host.sunStep()) {
      this.sun = sun;
      this.host.shine(sun);
    }
    if (this.shownAt === null || before === null || at !== before) this.shownAt = at;
    this.paintClock();
    this.paint();
  }

  private setPlaying(on: boolean) {
    if (on && this.part >= 1) this.seek(0);
    this.playing = on && !!this.pace;
    this.play.replaceChildren(icon(this.playing ? 'pause' : 'play', 20));
    this.play.setAttribute('aria-label', t(this.playing ? 'replayPause' : 'replayPlay'));
    this.play.title = t(this.playing ? 'replayPause' : 'replayPlay');
  }

  // ── Une vidéo de la journée ──────────────────────────────────────────────

  private startFilm() {
    const canvas = this.host.canvas();
    if (!canvas || !this.past || this.past.empty) return;
    if (this.film) { this.stopFilm(false); return; }
    try {
      this.film = new Film(canvas.width, canvas.height);
    } catch (e) {
      console.warn('[Owlnest] video', e);
      this.host.toast(t('replayFilmNo'), true);
      return;
    }
    this.filmBtn.classList.add('ow-rec');
    this.seek(0);
    this.setPlaying(true);
    this.say(t('replayFilming'));
  }

  private stopFilm(keep: boolean) {
    const film = this.film;
    if (!film) return;
    this.film = null;
    this.filmBtn.classList.remove('ow-rec');
    const name = `owlnest-${new Date(this.window.to).toISOString().slice(0, 10)}`;
    void film.finish(keep ? name : null).then((kept) => { if (kept && !this.closed) this.host.toast(t('replayFilmReady')); })
      .catch((e) => { console.warn('[Owlnest] video', e); if (!this.closed) this.host.toast(t('replayFilmNo'), true); });
  }

  // ── La barre ─────────────────────────────────────────────────────────────

  private build(): HTMLDivElement {
    const bar = document.createElement('div');
    bar.className = 'ow-surface ow-mode ow-replay';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', t('replayTitle'));
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    const button = (name: string, label: string, run: () => void, el = document.createElement('button')) => {
      el.type = 'button';
      el.className = 'ow-ib';
      el.title = label;
      el.setAttribute('aria-label', label);
      el.append(icon(name, 18));
      el.addEventListener('click', (e) => { e.stopPropagation(); run(); });
      return el;
    };
    button('play', t('replayPlay'), () => this.setPlaying(!this.playing), this.play);
    this.play.classList.add('ow-play');
    const when = document.createElement('div');
    when.className = 'ow-when';
    when.append(this.clock, this.date);
    this.told.className = 'ow-told';
    this.told.setAttribute('aria-live', 'polite');

    const day = document.createElement('div');
    day.className = 'ow-day';
    button('chevron', t('replayNext'), () => this.turnDay(-1), this.next);
    const prev = button('back', t('replayPrevious'), () => this.turnDay(1));
    day.append(prev, this.dayName, this.next);

    const speed = document.createElement('div');
    speed.className = 'ow-steps ow-len';
    speed.setAttribute('role', 'group');
    speed.setAttribute('aria-label', t('replayLength'));
    for (const s of LENGTHS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = s < 60 ? `${s} s` : `${s / 60} min`;
      b.addEventListener('click', (e) => { e.stopPropagation(); this.length = s; this.paintLengths(); });
      this.lengths.push(b);
      speed.append(b);
    }
    const tools = document.createElement('div');
    tools.className = 'ow-tools';
    tools.append(day, speed);
    if (canFilm()) tools.append(button('film', t('replayFilm'), () => this.startFilm(), this.filmBtn));
    const close = button('close', t('replayClose'), () => this.host.close());
    close.classList.add('ow-x');

    this.strip.className = 'ow-strip';
    this.strip.tabIndex = 0;
    this.strip.setAttribute('role', 'slider');
    this.strip.setAttribute('aria-label', t('replayTime'));
    this.strip.setAttribute('aria-valuemin', '0');
    this.strip.setAttribute('aria-valuemax', '100');
    const to = (e: PointerEvent) => {
      const r = this.strip.getBoundingClientRect(), { from, to: end } = this.window;
      const at = from + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (end - from);
      if (this.pace) this.seek(this.pace.partOf(at));
    };
    let held = false, was = false;
    this.strip.addEventListener('pointerdown', (e) => {
      if (this.film) return;
      e.preventDefault();
      held = true;
      was = this.playing;
      this.setPlaying(false);
      try { this.strip.setPointerCapture(e.pointerId); } catch { /* pointeur déjà parti */ }
      this.strip.focus({ preventScroll: true });
      to(e);
    });
    this.strip.addEventListener('pointermove', (e) => { if (held) to(e); });
    const free = () => { if (held) { held = false; if (was) this.setPlaying(true); } };
    this.strip.addEventListener('pointerup', free);
    this.strip.addEventListener('pointercancel', free);
    bar.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: -10, ArrowRight: 10, PageDown: -60, PageUp: 60 }[e.key];
      if (by && this.pace && !this.film) this.seek(this.pace.partOf(this.at + by * 60_000));
      else if (e.key === 'Escape') this.host.close();
      else if (e.key === ' ' && e.target === this.strip) this.setPlaying(!this.playing);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });

    bar.append(this.play, when, this.told, tools, close, this.strip);
    this.paintLengths();
    return bar;
  }

  private paintLengths() {
    this.lengths.forEach((b, i) => { const on = LENGTHS[i] === this.length; b.classList.toggle('ow-on', on); b.setAttribute('aria-pressed', String(on)); });
  }

  private paintDay() {
    const lang = getLang();
    const { from } = this.window;
    const named: Record<number, StringKey> = { [TOMORROW]: 'aheadTomorrow', [-1]: 'aheadNext', 0: 'replayLast', 1: 'replayYesterday' };
    this.dayName.textContent = this.back in named ? t(named[this.back])
      : new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(from);
    this.next.disabled = this.back <= TOMORROW;
  }

  private paintClock() {
    const lang = getLang();
    this.clock.textContent = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(this.at);
    this.date.textContent = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long' }).format(this.at);
    this.strip.setAttribute('aria-valuenow', String(Math.round(this.part * 100)));
    this.strip.setAttribute('aria-valuetext', `${this.date.textContent}, ${this.clock.textContent}`);
    if (this.film) return;
    const h = this.past?.latest(this.at) ?? null, sky = h ? null : this.skyNow();
    if (h) this.sayThat(h); else if (sky) this.sayThat(sky); else if (this.past?.happenings.length !== 0) this.say('');
  }

  /** Rien de particulier à cet instant : le temps qu'il faisait, ou qu'il fera. */
  private skyNow(): Happening | null {
    const id = this.host.weather(), s = id ? this.past?.stateAt(id, this.at) : undefined;
    return id && s && s.state !== 'unavailable' && s.state !== 'unknown' ? { t: 0, id, kind: 'other', state: s.state, on: true } : null;
  }

  /** Demain, on dit aussi d'où on le tient. */
  private source(h: Happening): string { return h.by === undefined ? '' : ` · ${h.by || t('aheadUsual')}`; }

  private words(h: Happening): string {
    const state = this.past?.stateAt(h.id, h.t) ?? { state: h.state, attributes: this.live.states[h.id]?.attributes ?? {} };
    const w = this.host.tell(h.id, state);
    return `${w.name} · ${w.text}${this.source(h)}`;
  }

  private lastTold = '';
  private say(text: string) {
    if (this.lastTold === text) return;
    this.lastTold = text;
    this.told.replaceChildren(document.createTextNode(text));
  }

  private sayThat(h: Happening) {
    // La météo n'a pas d'instant à elle : c'est celle du moment montré.
    const at = h.t || this.at, state = this.past?.stateAt(h.id, at) ?? { state: h.state, attributes: this.live.states[h.id]?.attributes ?? {} };
    const key = `${h.id}@${h.t || `${state.state}${String(state.attributes?.temperature)}`}`;
    if (this.lastTold === key) return;
    this.lastTold = key;
    const w = this.host.tell(h.id, state);
    const dot = document.createElement('i');
    dot.style.setProperty('--ink', KIND_COLOR[h.kind]);
    dot.append(icon(w.icon, 14));
    const name = document.createElement('span');
    name.textContent = w.name;
    const said = document.createElement('small');
    said.textContent = w.text + this.source(h);
    this.told.replaceChildren(dot, name, said);
  }

  /** La frise : le ciel de la journée, ce qui s'y est passé, et le curseur. */
  private paint() {
    const w = this.strip.clientWidth, h = this.strip.clientHeight, dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    if (!w || !h) return;
    if (!this.backdrop || this.backdrop.width !== Math.round(w * dpr)) this.backdrop = this.paintBackdrop(w, h, dpr);
    if (this.strip.width !== this.backdrop.width || this.strip.height !== this.backdrop.height) { this.strip.width = this.backdrop.width; this.strip.height = this.backdrop.height; }
    const ctx = this.strip.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.strip.width, this.strip.height);
    ctx.drawImage(this.backdrop, 0, 0);
    if (!this.pace) return;
    ctx.scale(dpr, dpr);
    const { from, to } = this.window, x = Math.min(w - 3, Math.max(3, ((this.at - from) / (to - from)) * w)), track = h - 16;
    // Ce qui reste à voir s'estompe.
    ctx.fillStyle = 'rgba(6,10,20,0.38)';
    ctx.beginPath();
    ctx.roundRect(x, 0, w - x, track, [0, 9, 9, 0]);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 5;
    ctx.beginPath();
    ctx.roundRect(x - 1.5, -2, 3, track + 4, 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, track / 2, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  private paintBackdrop(w: number, h: number, dpr: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const { from, to } = this.window, track = h - 16;
    const sky = ctx.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 96; i++) sky.addColorStop(i / 96, skyInk(this.sunOf(from + (i / 96) * (to - from)).elevation));
    ctx.fillStyle = sky;
    ctx.beginPath();
    ctx.roundRect(0, 0, w, track, 9);
    ctx.fill();
    ctx.save();
    ctx.clip();
    this.paintWet(ctx, w, track);
    if (this.past) {
      const n = Math.max(24, Math.min(144, Math.floor(w / 6))), slots = this.past.activity(n), bw = w / n;
      slots.forEach((s, i) => {
        let y = track;
        for (const k of KINDS) {
          if (!s[k]) continue;
          // Dix mouvements ne valent pas dix lampes : la hauteur grandit de moins en moins vite.
          const tall = Math.min(track * 0.4, 4 + 5 * Math.log2(s[k]));
          y -= tall;
          ctx.fillStyle = KIND_COLOR[k];
          ctx.fillRect(i * bw + 0.75, y, Math.max(1.5, bw - 1.5), tall - 0.75);
        }
      });
    }
    // Ce qui partira tout seul, à l'heure dite.
    for (const h of this.ahead ? this.past?.happenings ?? [] : []) {
      if (!h.by && !h.id.startsWith('automation.')) continue;
      const x = ((h.t - from) / (to - from)) * w;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(x - 4.5, 0);
      ctx.lineTo(x + 4.5, 0);
      ctx.lineTo(x, 6.5);
      ctx.fill();
    }
    ctx.restore();
    // Les heures, toutes les trois ou six heures selon la place.
    ctx.font = `600 10px ${getComputedStyle(this.bar).fontFamily || 'sans-serif'}`;
    ctx.textAlign = 'center';
    const every = w < 480 ? 6 : 3, ink = getComputedStyle(this.bar).getPropertyValue('--ow-muted') || '#94a3b8';
    const first = new Date(from);
    first.setMinutes(0, 0, 0);
    for (let k = first.getTime(); k <= to; k += 3_600_000) {
      const hour = new Date(k).getHours(), x = ((k - from) / (to - from)) * w;
      if (hour % every || x < 14 || x > w - 14) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x - 0.5, track - 4, 1, 4);
      ctx.fillStyle = ink;
      ctx.fillText(new Intl.DateTimeFormat(getLang(), { hour: 'numeric' }).format(k), x, h - 3);
    }
    return c;
  }

  /** La pluie et la neige sur la frise, en fines gouttes et en flocons. */
  private paintWet(ctx: CanvasRenderingContext2D, w: number, track: number) {
    const id = this.host.weather(), { from, to } = this.window;
    if (!id || !this.past) return;
    for (const s of this.past.stretches(id)) {
      const kind = WET[s.state];
      if (!kind) continue;
      const x0 = ((s.from - from) / (to - from)) * w, x1 = ((s.to - from) / (to - from)) * w, veil = ctx.createLinearGradient(0, 0, 0, track);
      veil.addColorStop(0, kind === 'snow' ? 'rgba(255,255,255,0.42)' : 'rgba(96,165,250,0.5)');
      veil.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = veil;
      ctx.fillRect(x0, 0, x1 - x0, track);
      ctx.fillStyle = ctx.strokeStyle = kind === 'snow' ? 'rgba(255,255,255,0.95)' : 'rgba(191,219,254,0.9)';
      ctx.lineWidth = 1.2;
      // Posées sur une grille calée sur le temps : les heures qui se suivent se raccordent.
      for (let i = Math.ceil(x0 / 5); i * 5 < x1; i++) {
        const x = i * 5 + 2, y = 4 + ((i * 7) % 5) * (track * 0.13);
        ctx.beginPath();
        if (kind === 'snow') { ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill(); } else { ctx.moveTo(x + 1, y - 2.5); ctx.lineTo(x - 1, y + 2.5); ctx.stroke(); }
      }
    }
  }

  /** Hauteur de la barre : la maison se cadre au-dessus. */
  get height(): number { return this.bar.offsetHeight; }

  dispose() {
    this.closed = true;
    this.token++;
    this.stopFilm(false);
    this.resize?.disconnect();
    this.bar.remove();
  }
}
