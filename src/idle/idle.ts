/**
 * idle/idle.ts — la carte au repos : un tableau vivant de la maison.
 *
 * Personne n'a touché l'écran depuis un moment : les commandes s'effacent, la
 * maison tourne lentement, l'heure s'affiche en grand. Un doigt, un mouvement
 * de souris ou un détecteur de présence la réveille, et la première touche ne
 * commande rien.
 */
import { getLang } from '../i18n';
import { icon } from '../ui/icons';

export interface IdleFacts {
  /** « 7° · Pluie ». */
  weather: string;
  /** Ce qui mérite d'être vu de loin. */
  line: { text: string; icon: string; ink: string } | null;
  /** 0 en plein jour, 1 en pleine nuit : l'écran baisse avec le soleil. */
  dark: number;
  /** La maison montrée est déjà dans la nuit : inutile de l'assombrir encore. */
  night: boolean;
  /** Format 12 heures, si c'est celui de Home Assistant. */
  h12: boolean;
}
export interface IdleHost {
  root: HTMLElement;
  canvas: () => HTMLCanvasElement | null;
  /** Minutes sans y toucher ; 0 : jamais. */
  after: () => number;
  /** Combien de fois plus longtemps attendre maintenant : 1 au repos, plus quand un mode est ouvert, l'infini en édition. */
  patience: () => number;
  facts: () => IdleFacts;
  /** La maison entière, vue pour tourner autour. `turn` : l'angle de départ. */
  begin: (turn: number) => void;
  orbit: (angle: number) => void;
  /** L'étage suivant, s'il y en a plusieurs. */
  nextFloor: () => void;
  end: () => void;
  /** Une petite tablette : des vues fixes qui se succèdent, plutôt qu'un mouvement continu. */
  stills: () => boolean;
}

/** Un tour de maison en quatre minutes. */
const TURN = (Math.PI * 2) / 240;
/** Durée d'une vue, en secondes. */
const VIEW = 60;
const FADE = 900;

export class Idle {
  private last = Date.now();
  private timer: ReturnType<typeof setInterval> | null = null;
  private screen: HTMLElement | null = null;
  private readonly time = document.createElement('time');
  private readonly date = document.createElement('span');
  private readonly weather = document.createElement('span');
  private readonly line = document.createElement('span');
  private since = 0;
  private views = 0;
  private fading = false;
  private painted = '';
  private from: { x: number; y: number } | null = null;

  constructor(private readonly host: IdleHost) {
    for (const type of ['pointerdown', 'wheel', 'keydown'] as const) window.addEventListener(type, this.touched, { capture: true, passive: true });
    window.addEventListener('pointermove', this.moved, { capture: true, passive: true });
    this.timer = setInterval(this.look, 1000);
  }

  get on(): boolean { return !!this.screen; }

  private touched = () => { this.last = Date.now(); if (this.screen) this.wake(); };
  /** Une souris qui tremble ne réveille pas un tableau. */
  private moved = (e: PointerEvent) => {
    if (!this.screen) { this.last = Date.now(); return; }
    if (!this.from) { this.from = { x: e.clientX, y: e.clientY }; return; }
    if (Math.hypot(e.clientX - this.from.x, e.clientY - this.from.y) > 14) this.touched();
  };

  /** Quelqu'un est passé devant : on se réveille, sans qu'il touche. */
  passed() { this.touched(); }

  private look = () => {
    if (this.screen) { this.paint(); return; }
    const after = this.host.after();
    if (after > 0 && Date.now() - this.last > after * 60_000 * this.host.patience()) this.sleep();
  };

  sleep() {
    if (this.screen || !Number.isFinite(this.host.patience())) return;
    const el = document.createElement('div'), face = document.createElement('div');
    el.className = 'ow-idle';
    // Le premier toucher réveille ; il n'allume pas la lampe qui se trouve dessous.
    for (const type of ['pointerdown', 'pointerup', 'click', 'touchstart'] as const) el.addEventListener(type, (e) => { e.stopPropagation(); if (type === 'touchstart') e.preventDefault(); }, { passive: false });
    face.className = 'ow-idle-face';
    this.line.className = 'ow-idle-line';
    face.append(this.time, this.date, this.weather, this.line);
    el.append(face);
    this.screen = el;
    this.from = null;
    this.since = Date.now();
    this.views = 0;
    this.painted = '';
    this.host.begin(0);
    this.host.root.append(el);
    this.paint();
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('ow-on')));
  }

  private wake() {
    const el = this.screen;
    if (!el) return;
    this.screen = null;
    el.classList.remove('ow-on');
    // Le calque reste le temps du geste : le doigt se lève sur lui, pas sur la maison.
    setTimeout(() => el.remove(), 450);
    const c = this.host.canvas();
    if (c) { c.style.transition = ''; c.style.opacity = ''; }
    this.fading = false;
    this.host.end();
  }

  /** À chaque image de la carte. */
  step(dt: number) {
    if (this.screen && !this.host.stills()) this.host.orbit(dt * TURN);
  }

  /** L'heure, la date et ce qu'il y a à dire ; appelé chaque seconde. */
  private paint() {
    const { host } = this, now = new Date(), f = host.facts(), lang = getLang();
    const key = [now.getHours(), now.getMinutes(), f.weather, f.line?.text, f.line?.ink, Math.round(f.dark * 20), f.night].join('|');
    if (key !== this.painted && this.screen) {
      this.painted = key;
      this.time.textContent = new Intl.DateTimeFormat(lang, { hour: f.h12 ? 'numeric' : '2-digit', minute: '2-digit', hour12: f.h12 }).format(now).replace(/\s*[AP]M$/i, '');
      this.date.textContent = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
      this.weather.textContent = f.weather;
      this.line.replaceChildren(...(f.line ? [icon(f.line.icon, 18), document.createTextNode(f.line.text)] : []));
      this.line.style.setProperty('--ink', f.line?.ink ?? '');
      this.screen.style.setProperty('--dark', f.dark.toFixed(2));
      this.screen.style.setProperty('--shade', (f.dark * (f.night ? 0.08 : 0.5)).toFixed(2));
      // Un chiffre blanc au même endroit pendant des mois marque un écran : le texte se déplace un peu chaque minute.
      const m = now.getHours() * 60 + now.getMinutes();
      this.screen.style.setProperty('--dx', `${(m % 7) * 3}px`);
      this.screen.style.setProperty('--dy', `${-(Math.floor(m / 7) % 5) * 4}px`);
    }
    this.turnPage();
  }

  /** Une autre vue de temps en temps : l'étage suivant, ou un autre angle. */
  private turnPage() {
    if (this.fading || (Date.now() - this.since) / 1000 < VIEW * (this.views + 1)) return;
    this.views++;
    if (!this.host.stills()) { this.host.nextFloor(); return; }
    const c = this.host.canvas();
    if (!c) return;
    this.fading = true;
    c.style.transition = `opacity ${FADE}ms`;
    c.style.opacity = '0';
    setTimeout(() => {
      if (!this.screen) return;
      this.host.nextFloor();
      this.host.begin(this.views * 1.15);
      setTimeout(() => { if (!this.screen) return; c.style.opacity = '1'; this.fading = false; }, 300);
    }, FADE);
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    for (const type of ['pointerdown', 'wheel', 'keydown'] as const) window.removeEventListener(type, this.touched, { capture: true });
    window.removeEventListener('pointermove', this.moved, { capture: true });
    if (this.screen) this.wake();
  }
}

