/**
 * card/north.ts — dire où est le nord, en tournant une rose des vents autour du
 * plan, comme sur une carte.
 *
 * Home Assistant sait où est le soleil, pas dans quel sens est la maison. Une
 * fois le nord donné, le soleil entre par la bonne fenêtre à la bonne heure. Le
 * point jaune montre où il est en ce moment : un coup d'œil dehors suffit pour
 * vérifier.
 */
import { t } from '../i18n';

const NS = 'http://www.w3.org/2000/svg';
const STEP = 5;

/** De 0 à 359, par pas de cinq degrés. */
export const snapped = (deg: number): number => ((Math.round(deg / STEP) * STEP) % 360 + 360) % 360;

/** « nord », « nord-est »… : le nom de cette direction. */
export const heading = (deg: number): string => t('compassNames').split('|')[Math.round(snapped(deg) / 45) % 8];

/** L'angle d'un point autour du centre, en degrés depuis le haut, dans le sens d'une montre. */
export const turnOf = (x: number, y: number): number => (Math.atan2(x, -y) * 180) / Math.PI;

export type Line = [number, number, number, number];

export interface NorthDial {
  /** Vers où regarde le haut du plan, en degrés depuis le nord. */
  facing: number;
  /** Les murs du niveau de la rue, en mètres. */
  lines: Line[];
  /** Où est le soleil en ce moment, s'il est levé (degrés depuis le nord). */
  sun: number | null;
  /** `done` : le doigt s'est relevé. */
  onChange: (facing: number, done: boolean) => void;
}

function svg(tag: string, attrs: Record<string, string | number>, into?: Element): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  into?.appendChild(e);
  return e;
}

export function northDial(o: NorthDial): HTMLElement {
  let facing = snapped(o.facing);
  const box = document.createElement('div');
  box.className = 'ow-north';
  const root = svg('svg', { viewBox: '-64 -64 128 128', role: 'slider', tabindex: 0, 'aria-label': t('cfgNorth'), 'aria-valuemin': 0, 'aria-valuemax': 355 });
  svg('circle', { r: 58, class: 'ow-north-ring' }, root);

  // Le plan reste droit, comme on l'a dessiné ; c'est la rose qui tourne.
  const home = svg('g', { class: 'ow-north-home' }, root);
  const xs = o.lines.flatMap((l) => [l[0], l[2]]), ys = o.lines.flatMap((l) => [l[1], l[3]]);
  if (xs.length) {
    const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y, k = 50 / Math.max(1, Math.hypot(w, h));
    svg('path', { d: o.lines.map((l) => `M${((l[0] - x - w / 2) * k).toFixed(1)} ${((l[1] - y - h / 2) * k).toFixed(1)}L${((l[2] - x - w / 2) * k).toFixed(1)} ${((l[3] - y - h / 2) * k).toFixed(1)}`).join('') }, home);
  } else svg('rect', { x: -19, y: -14, width: 38, height: 28, rx: 2 }, home);

  const rose = svg('g', {}, root), letters: SVGElement[] = [];
  svg('path', { d: 'M0 -62l6 9h-12z', class: 'ow-north-tip' }, rose);
  for (let a = 0; a < 360; a += 15) svg('line', { x1: 0, x2: 0, y1: -57, y2: a % 45 ? -54.5 : -52, transform: `rotate(${a})`, class: 'ow-north-tick' }, rose);
  t('compassLetters').split('|').forEach((name, i) => {
    const l = svg('text', { class: i ? 'ow-north-letter' : 'ow-north-letter ow-north-n', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, rose);
    l.textContent = name;
    letters.push(l);
  });
  if (o.sun !== null) {
    const s = svg('g', { transform: `rotate(${o.sun.toFixed(1)})`, class: 'ow-north-sun' }, rose);
    svg('line', { x1: 0, x2: 0, y1: -47, y2: -30 }, s);
    svg('circle', { cy: -57.5, r: 5 }, s);
  }

  const say = document.createElement('div'), where = document.createElement('b'), hint = document.createElement('span');
  hint.textContent = t('cfgNorthHint') + (o.sun === null ? '' : ` ${t('cfgNorthSun')}`);
  say.append(where, hint);
  box.append(root as unknown as Node, say);

  const paint = () => {
    rose.setAttribute('transform', `rotate(${-facing})`);
    letters.forEach((l, i) => {
      // Les lettres restent droites : on les lit dans n'importe quel sens.
      const a = (i * 90 * Math.PI) / 180;
      l.setAttribute('transform', `translate(${(Math.sin(a) * 42).toFixed(1)} ${(-Math.cos(a) * 42).toFixed(1)}) rotate(${facing})`);
    });
    where.textContent = t('cfgNorthTop').replace('{dir}', heading(facing));
    root.setAttribute('aria-valuenow', String(facing));
    root.setAttribute('aria-valuetext', where.textContent);
  };
  const turnTo = (deg: number, done: boolean) => {
    const to = snapped(deg);
    if (to !== facing) { facing = to; paint(); o.onChange(facing, done); } else if (done) o.onChange(facing, true);
  };

  const at = (e: PointerEvent) => { const r = root.getBoundingClientRect(); return turnOf(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2); };
  let from: { turn: number; facing: number; moved: boolean } | null = null;
  root.addEventListener('pointerdown', (ev) => {
    const e = ev as PointerEvent;
    e.preventDefault();
    (root as unknown as HTMLElement).focus({ preventScroll: true });
    root.setPointerCapture(e.pointerId);
    from = { turn: at(e), facing, moved: false };
  });
  root.addEventListener('pointermove', (ev) => {
    if (!from) return;
    const delta = ((at(ev as PointerEvent) - from.turn + 540) % 360) - 180;
    if (Math.abs(delta) > 4) from.moved = true;
    if (from.moved) turnTo(from.facing - delta, false);
  });
  const end = (ev: Event) => {
    if (!from) return;
    // Une simple touche : le nord vient là où on a touché.
    turnTo(from.moved || ev.type === 'pointercancel' ? facing : -from.turn, true);
    from = null;
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  root.addEventListener('keydown', (ev) => {
    const key = (ev as KeyboardEvent).key, way = key === 'ArrowRight' || key === 'ArrowUp' ? 1 : key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : 0;
    if (!way) return;
    ev.preventDefault();
    ev.stopPropagation();
    turnTo(facing + way * STEP, true);
  });
  paint();
  return box;
}
