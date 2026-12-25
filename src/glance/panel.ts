/**
 * glance/panel.ts — la liste « À voir » : toucher une ligne y emmène, un bouton
 * règle la question.
 */
import { t } from '../i18n';
import { icon } from '../ui/icons';
import { LEVEL_INK, hide, shown, type Notice } from './glance';
import type { DoOrder } from '../talk/understand';

export interface GlanceHost {
  root: HTMLElement;
  notices: () => Notice[];
  look: (n: Notice) => void;
  fix: (o: DoOrder) => void;
  /** Va voir la maison à cette heure-là, dans la journée qui vient. */
  see: (hour: number) => void;
  raise: (px: number) => void;
  close: () => void;
}

export class GlancePanel {
  private readonly bar = document.createElement('div');
  private readonly list = document.createElement('div');
  private readonly title = document.createElement('b');
  private shownIds = '';
  private picked: string | null = null;
  private leaving = 0;
  private readonly size: ResizeObserver | null;
  private readonly key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); this.host.close(); } };

  constructor(private readonly host: GlanceHost) {
    const { bar } = this, head = document.createElement('div'), x = document.createElement('button');
    bar.className = 'ow-surface ow-mode ow-glance';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', t('glanceTitle'));
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    head.className = 'ow-glance-head';
    x.type = 'button';
    x.className = 'ow-ib ow-x';
    x.setAttribute('aria-label', t('glanceClose'));
    x.append(icon('close', 18));
    x.addEventListener('click', (e) => { e.stopPropagation(); host.close(); });
    head.append(this.title, x);
    this.list.className = 'ow-glance-list';
    bar.append(head, this.list);
    host.root.append(bar);
    this.size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => host.raise(bar.offsetHeight + 12));
    this.size?.observe(bar);
    window.addEventListener('keydown', this.key, true);
    this.update();
    const first = shown(host.notices())[0];
    if (first) this.pick(first);
  }

  private pick(n: Notice) {
    this.picked = n.id;
    this.list.querySelectorAll<HTMLElement>('.ow-notice').forEach((el) => el.classList.toggle('ow-on', el.dataset.id === n.id));
    this.host.raise(this.bar.offsetHeight + 12);
    this.host.look(n);
  }

  /** La maison a changé : la liste suit. */
  update() {
    const all = shown(this.host.notices()), ids = all.map((n) => `${n.id}|${n.detail}`).join('\n');
    if (ids === this.shownIds && this.list.childElementCount) return;
    this.shownIds = ids;
    this.title.textContent = t(all.length ? 'glanceTitle' : 'glanceFine');
    this.bar.classList.toggle('ow-fine', !all.length);
    this.list.replaceChildren(...all.map((n) => this.row(n)));
    clearTimeout(this.leaving);
    if (!all.length) this.leaving = window.setTimeout(() => this.host.close(), 1800);
  }

  private row(n: Notice): HTMLElement {
    const el = document.createElement('div'), go = document.createElement('button'), mark = document.createElement('i'), text = document.createElement('span'), b = document.createElement('b'), small = document.createElement('small');
    el.className = `ow-notice${n.id === this.picked ? ' ow-on' : ''}`;
    el.dataset.id = n.id;
    el.style.setProperty('--ink', LEVEL_INK[n.level]);
    go.type = 'button';
    go.className = 'ow-notice-go';
    mark.append(icon(n.icon, 18));
    b.textContent = n.text;
    small.textContent = n.detail;
    text.append(b, ...(n.detail ? [small] : []));
    go.append(mark, text);
    go.addEventListener('click', (e) => { e.stopPropagation(); this.pick(n); });
    el.append(go);
    if (n.fix) {
      const { fix } = n, f = document.createElement('button');
      f.type = 'button';
      f.className = 'ow-btn ow-primary ow-small';
      f.textContent = fix.label;
      f.addEventListener('click', (e) => { e.stopPropagation(); f.disabled = true; this.pick(n); this.host.fix(fix.order); });
      el.append(f);
    }
    if (n.see) {
      const { see } = n, f = document.createElement('button');
      f.type = 'button';
      f.className = 'ow-btn ow-primary ow-small';
      f.textContent = see.label;
      f.addEventListener('click', (e) => { e.stopPropagation(); this.host.see(see.hour); });
      el.append(f);
    }
    if (n.level < 4) {
      const h = document.createElement('button');
      h.type = 'button';
      h.className = 'ow-ib';
      h.title = t('glanceHide');
      h.setAttribute('aria-label', `${t('glanceHide')} : ${n.text}`);
      h.append(icon('close', 15));
      h.addEventListener('click', (e) => { e.stopPropagation(); hide(n.id); this.update(); });
      el.append(h);
    }
    return el;
  }

  dispose() {
    clearTimeout(this.leaving);
    this.size?.disconnect();
    window.removeEventListener('keydown', this.key, true);
    this.bar.remove();
    this.host.raise(0);
  }
}
