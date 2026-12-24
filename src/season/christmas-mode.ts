/**
 * season/christmas-mode.ts — décorer sa maison pour Noël.
 *
 * On choisit ce qu'on accroche, on touche le sol pour déplacer le sapin, et on
 * dit quelle prise l'allume vraiment. Le temps de décorer, la maison est
 * montrée un soir de neige.
 */
import type { Hass } from '../types';
import { t, type StringKey } from '../i18n';
import { icon } from '../ui/icons';
import { CHRISTMAS_PARTS, christmasPlugs, decorated, type ChristmasLook, type ChristmasPart } from './christmas';

export interface ChristmasModeHost {
  root: HTMLElement;
  /** Montre la maison ainsi décorée. */
  show: (look: ChristmasLook) => void;
  /** Garde ces décorations. */
  save: (look: ChristmasLook) => void;
  raise: (px: number) => void;
  close: () => void;
}

const NAMES: Record<ChristmasPart, StringKey> = { lights: 'xmasLights', tree: 'xmasTree', wreath: 'xmasWreath', snowman: 'xmasSnowman' };

export class ChristmasMode {
  private readonly bar = document.createElement('div');
  private readonly links = document.createElement('div');
  private readonly note = document.createElement('small');
  private look: ChristmasLook;
  private readonly before: string;
  private readonly size: ResizeObserver | null;
  private readonly key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); this.host.close(); };
  private readonly plugs: { entity: string; name: string }[];

  constructor(private readonly host: ChristmasModeHost, hass: Hass, look: ChristmasLook | undefined) {
    this.before = JSON.stringify(look ?? {});
    this.plugs = Object.entries(hass.states).filter(([id, s]) => /^(?:switch|light|input_boolean)\./.test(id) && (s.state !== 'unavailable' || id === look?.tree_entity || id === look?.lights_entity)).map(([entity, s]) => ({ entity, name: String(s.attributes?.friendly_name ?? entity) })).sort((a, b) => a.name.localeCompare(b.name));
    // La première fois : tout, et déjà relié aux prises qui en portent le nom.
    this.look = { ...(look ?? {}), ...(decorated(look) ? {} : { lights: true, tree: true, wreath: true, snowman: true }) };
    const found = christmasPlugs(this.plugs);
    this.look.tree_entity ??= found.tree ?? '';
    this.look.lights_entity ??= found.lights ?? '';
    host.root.append(this.build());
    this.size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => host.raise(this.bar.offsetHeight + 12));
    this.size?.observe(this.bar);
    window.addEventListener('keydown', this.key, true);
    host.show(this.look);
  }

  /** Le sapin va là ; `null` : il n'y rentre pas. */
  move(at: { floor: number; x: number; y: number } | null) {
    if (!this.look.tree) return;
    if (at) this.set({ at });
    else this.note.textContent = t('xmasNoRoom');
  }

  private set(patch: Partial<ChristmasLook>) {
    this.look = { ...this.look, ...patch };
    this.host.show(this.look);
    this.paint();
  }

  private paint() {
    this.note.textContent = t(this.look.tree ? 'xmasMove' : this.look.snowman ? 'xmasSnow' : 'xmasDates');
    const line = (part: 'tree' | 'lights') => {
      if (!this.look[part]) return [];
      const label = document.createElement('label'), pick = document.createElement('select'), key = `${part}_entity` as const;
      pick.className = 'ow-pick';
      pick.add(new Option(t('xmasAlways'), ''));
      this.plugs.forEach((p) => pick.add(new Option(p.name, p.entity)));
      pick.value = this.look[key] ?? '';
      pick.addEventListener('change', () => this.set({ [key]: pick.value }));
      label.append(icon(part === 'tree' ? 'tree' : 'plug', 17), document.createTextNode(t(part === 'tree' ? 'xmasTreeOn' : 'xmasLightsOn')), pick);
      return [label];
    };
    this.links.replaceChildren(...line('tree'), ...line('lights'));
    this.links.hidden = !this.links.childElementCount || !this.plugs.length;
  }

  private build(): HTMLElement {
    const { bar } = this, head = document.createElement('div'), row = document.createElement('div'), x = document.createElement('button');
    bar.className = 'ow-surface ow-mode ow-xmas';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', t('exploreChristmas'));
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    row.className = 'ow-layers-row';
    for (const part of CHRISTMAS_PARTS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ow-chip${this.look[part] ? ' ow-on' : ''}`;
      b.dataset.part = part;
      b.setAttribute('aria-pressed', String(!!this.look[part]));
      b.textContent = t(NAMES[part]);
      b.addEventListener('click', (e) => { e.stopPropagation(); const on = !this.look[part]; b.classList.toggle('ow-on', on); b.setAttribute('aria-pressed', String(on)); this.set({ [part]: on }); });
      row.append(b);
    }
    x.type = 'button';
    x.className = 'ow-btn ow-primary';
    x.textContent = t('xmasDone');
    x.addEventListener('click', (e) => { e.stopPropagation(); this.host.close(); });
    head.className = 'ow-layers-head';
    head.append(row, x);
    this.links.className = 'ow-xmas-links';
    this.note.className = 'ow-moods-note';
    this.paint();
    bar.append(head, this.links, this.note);
    return bar;
  }

  dispose() {
    this.size?.disconnect();
    window.removeEventListener('keydown', this.key, true);
    this.bar.remove();
    this.host.raise(0);
    if (JSON.stringify(this.look) !== this.before) this.host.save(this.look);
  }
}
