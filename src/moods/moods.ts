/**
 * moods/moods.ts — essayer une lumière dans la maison avant de l'allumer.
 *
 * La maison passe à la nuit et s'éclaire comme le ferait l'ambiance choisie ;
 * les vraies lampes ne bougent pas tant qu'on ne l'a pas demandé. Les scènes
 * de Home Assistant se regardent de la même façon.
 */
import type { Hass, HassState } from '../types';
import { t } from '../i18n';
import { icon } from '../ui/icons';
import { undoOf, type Call } from '../talk/act';
import { MOODS, asCalls, asScene, asStates, moodsOn, plan, sceneStates, type Glow, type Lamp, type MoodId } from './recipes';

export interface MoodRoom { key: string; name: string }
export interface MoodsHost {
  root: HTMLElement;
  /** Les pièces de l'étage montré, puis des autres, qui ont une lampe. */
  rooms: () => MoodRoom[];
  lamps: (room: string | null) => Lamp[];
  /** Montre la maison ainsi ; `null` : telle qu'elle est. */
  show: (states: Record<string, HassState> | null) => void;
  /** La nuit tombe sur la maison montrée, ou le jour revient. */
  dusk: (on: boolean) => void;
  look: (room: string | null) => void;
  toast: (message: string, warn?: boolean) => void;
  raise: (px: number) => void;
  close: () => void;
}

type Choice = { kind: 'mood'; id: MoodId } | { kind: 'scene'; entity: string };

export class Moods {
  private readonly bar = document.createElement('div');
  private readonly places = document.createElement('div');
  private readonly moods = document.createElement('div');
  private readonly scenes = document.createElement('span');
  /** Les scènes affichées, pour ne refaire la liste que si elle change. */
  private known = '';
  /** L'identifiant de la scène qu'on vient d'enregistrer, le temps qu'elle arrive. */
  private fresh = '';
  private readonly note = document.createElement('small');
  private readonly slider = document.createElement('input');
  private readonly level = document.createElement('label');
  private readonly tools = document.createElement('div');
  private readonly sky = document.createElement('button');
  private room: string | null;
  private choice: Choice | null = null;
  private glows = new Map<string, Glow | null>();
  /** Retirées de l'ambiance en les touchant. */
  private readonly out = new Set<string>();
  private seen: Record<string, HassState> | null = null;
  private night = true;
  private saving = false;
  private before: { states: Record<string, HassState>; ids: string[] } | null = null;
  private token = 0;
  private readonly size: ResizeObserver | null;
  private readonly key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); if (this.saving) { this.saving = false; this.paintTools(); } else this.host.close(); };

  constructor(private readonly host: MoodsHost, public live: Hass, first: { room?: string | null; mood?: MoodId } = {}) {
    const rooms = host.rooms();
    this.room = first.room && rooms.some((r) => r.key === first.room) ? first.room : null;
    host.root.append(this.build(rooms));
    this.size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => host.raise(this.bar.offsetHeight + 12));
    this.size?.observe(this.bar);
    window.addEventListener('keydown', this.key, true);
    host.dusk(true);
    if (this.room) host.look(this.room);
    if (host.lamps(null).length) this.pick({ kind: 'mood', id: first.mood ?? moodsOn(new Date())[0].id }); else { this.note.textContent = t('moodsNoLamp'); this.paintTools(); }
  }

  private get admin(): boolean { return this.live.user?.is_admin !== false && typeof this.live.callApi === 'function'; }

  // ── L'aperçu ─────────────────────────────────────────────────────────────

  /** Le direct a changé pendant qu'on regarde autre chose. */
  update(hass: Hass) {
    this.live = hass;
    this.paintScenes();
    if (this.seen) this.host.show(this.seen); else this.host.show(null);
  }

  private pick(choice: Choice) {
    this.choice = choice;
    this.before = null;
    this.saving = false;
    const want = choice.kind === 'mood' ? choice.id : choice.entity;
    this.moods.querySelectorAll<HTMLElement>('[data-pick]').forEach((el) => {
      const on = el.dataset.pick === want;
      el.classList.toggle('ow-on', on);
      if (on) this.moods.scrollTo({ left: el.offsetLeft - (this.moods.clientWidth - el.offsetWidth) / 2, behavior: 'smooth' });
    });
    if (choice.kind === 'mood') this.preview(); else void this.previewScene(choice.entity);
  }

  private preview() {
    const c = this.choice;
    if (c?.kind !== 'mood') return;
    this.token++;
    const lamps = this.host.lamps(this.room);
    this.glows = plan(c.id, lamps.filter((l) => !this.out.has(l.entity)), Number(this.slider.value) / 100);
    for (const l of lamps) if (this.out.has(l.entity)) this.glows.set(l.entity, null);
    // Une seule pièce : les autres restent dans le noir, l'œil va où il faut.
    const dark = this.room ? new Map(this.host.lamps(null).filter((l) => !this.glows.has(l.entity)).map((l) => [l.entity, null as Glow | null])) : new Map<string, Glow | null>();
    this.look({ ...asStates(dark, this.live.states), ...asStates(this.glows, this.live.states, true) } as Record<string, HassState>);
    this.note.textContent = t('moodsPreview');
    this.paintTools();
  }

  private async previewScene(entity: string) {
    const token = ++this.token, id = this.live.states[entity]?.attributes?.id as string | undefined;
    this.note.textContent = t('moodsPreview');
    this.paintTools();
    try {
      if (!id || !this.admin) throw new Error('unreadable');
      const config = await this.live.callApi!('GET', `config/scene/config/${id}`);
      if (token !== this.token) return;
      const mine = sceneStates(config, this.live.states), dark = new Map(this.host.lamps(null).filter((l) => !mine[l.entity]).map((l) => [l.entity, null as Glow | null]));
      this.look({ ...asStates(dark, this.live.states), ...mine } as Record<string, HassState>);
    } catch {
      if (token !== this.token) return;
      this.look(null);
      this.note.textContent = t('moodsBlind');
    }
  }

  private look(states: Record<string, HassState> | null) { this.seen = states; this.host.show(states); }

  /** On a touché une lampe dans la maison : elle quitte l'ambiance, ou y revient. */
  tap(entity: string): boolean {
    if (this.choice?.kind !== 'mood' || !this.glows.has(entity)) return false;
    if (this.out.has(entity)) this.out.delete(entity); else this.out.add(entity);
    this.preview();
    return true;
  }

  // ── Pour de vrai ─────────────────────────────────────────────────────────

  private apply() {
    const c = this.choice;
    if (!c) return;
    const { states } = this.live, send = (x: Call) => this.live.callService(x.domain, x.service, x.data);
    const ids = c.kind === 'mood' ? [...this.glows.keys()] : ([] as string[]).concat((states[c.entity]?.attributes?.entity_id as string[] | undefined) ?? []);
    if (c.kind === 'mood') asCalls(this.glows, states).forEach(send); else send({ domain: 'scene', service: 'turn_on', data: { entity_id: c.entity } });
    this.before = { states, ids };
    this.look(null);
    this.note.textContent = t('moodsApplied');
    this.paintTools();
  }

  private undo() {
    const was = this.before;
    if (!was) return;
    undoOf(was.ids, was.states).forEach((x) => this.live.callService(x.domain, x.service, x.data));
    this.before = null;
    if (this.choice?.kind === 'mood') this.preview(); else this.paintTools();
  }

  private async save(name: string) {
    this.saving = false;
    const uid = String(Date.now());
    this.fresh = uid;
    try {
      await this.live.callApi!('POST', `config/scene/config/${uid}`, asScene(name, this.glows));
      this.host.toast(t('moodsSaved'));
    } catch (e) {
      console.warn('[Owlnest] scene', e);
      this.fresh = '';
      this.host.toast(t('moodsSaveFailed'), true);
    }
    this.paintTools();
  }

  // ── La barre ─────────────────────────────────────────────────────────────

  private button(label: string, cls: string, act: () => void, glyph?: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    if (glyph) b.append(icon(glyph, 17));
    if (label) b.append(document.createTextNode(label));
    b.addEventListener('click', (e) => { e.stopPropagation(); act(); });
    return b;
  }

  private paintTools() {
    const { choice } = this;
    this.level.hidden = choice?.kind !== 'mood' || !!this.before;
    if (this.saving) {
      const input = document.createElement('input');
      input.className = 'ow-pick ow-moods-name';
      input.value = [t(MOODS.find((m) => choice?.kind === 'mood' && m.id === choice.id)?.name ?? 'moodsTitle'), this.host.rooms().find((r) => r.key === this.room)?.name].filter(Boolean).join(' ');
      input.setAttribute('aria-label', t('moodsSaveName'));
      input.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter' && input.value.trim()) void this.save(input.value.trim()); });
      this.tools.replaceChildren(input, this.button(t('moodsSave'), 'ow-btn ow-primary', () => { if (input.value.trim()) void this.save(input.value.trim()); }));
      input.focus({ preventScroll: true });
      input.select();
      return;
    }
    this.tools.replaceChildren(...(!choice ? [] : this.before
      ? [this.button(t('moodsUndo'), 'ow-btn ow-ghost', () => this.undo(), 'undo')]
      : [...(choice.kind === 'mood' && this.admin ? [this.button(t('moodsSave'), 'ow-btn ow-ghost', () => { this.saving = true; this.paintTools(); })] : []), this.button(t('moodsApply'), 'ow-btn ow-primary', () => this.apply())]));
  }

  /** Les scènes de Home Assistant qui touchent des lampes : la liste suit celles qu'on ajoute. */
  private paintScenes() {
    const list = Object.entries(this.live.states).filter(([id, s]) => id.startsWith('scene.') && s.state !== 'unavailable' && (!Array.isArray(s.attributes?.entity_id) || (s.attributes!.entity_id as string[]).some((e) => e.startsWith('light.')))).slice(0, 16);
    const known = list.map(([id, s]) => `${id} ${s.attributes?.friendly_name}`).join('|');
    if (known === this.known) return;
    this.known = known;
    const h = document.createElement('small');
    h.textContent = t('moodsYours');
    this.scenes.replaceChildren(...(list.length ? [h] : []), ...list.map(([id, s]) => {
      const b = this.button(String(s.attributes?.friendly_name ?? id), 'ow-mood', () => this.pick({ kind: 'scene', entity: id }), 'sparkle');
      b.dataset.pick = id;
      b.classList.toggle('ow-on', this.choice?.kind === 'scene' && this.choice.entity === id);
      return b;
    }));
    // Celle qu'on vient d'enregistrer : la voilà, choisie.
    const mine = this.fresh && list.find(([, s]) => String(s.attributes?.id) === this.fresh);
    if (mine) { this.fresh = ''; this.pick({ kind: 'scene', entity: mine[0] }); }
  }

  private build(rooms: MoodRoom[]): HTMLElement {
    const { bar } = this, head = document.createElement('div'), foot = document.createElement('div');
    bar.className = 'ow-surface ow-mode ow-moods';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', t('moodsTitle'));
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.places.className = 'ow-layers-row';
    const go = (key: string | null, name: string) => {
      const b = this.button(name, `ow-chip${key === this.room ? ' ow-on' : ''}`, () => {
        this.room = key;
        this.out.clear();
        this.places.querySelectorAll('.ow-chip').forEach((el) => el.classList.toggle('ow-on', el === b));
        this.host.look(key);
        if (this.choice?.kind === 'mood') { this.before = null; this.preview(); }
      });
      return b;
    };
    this.places.append(go(null, t('moodsWhole')), ...(rooms.length > 1 ? rooms.map((r) => go(r.key, r.name)) : []));
    this.sky.type = 'button';
    this.sky.className = 'ow-ib';
    const paintSky = () => { this.sky.replaceChildren(icon(this.night ? 'sun' : 'moon', 18)); this.sky.title = t(this.night ? 'moodsDay' : 'moodsNight'); this.sky.setAttribute('aria-label', this.sky.title); };
    this.sky.addEventListener('click', (e) => { e.stopPropagation(); this.night = !this.night; paintSky(); this.host.dusk(this.night); });
    paintSky();
    const x = this.button('', 'ow-ib ow-x', () => this.host.close(), 'close');
    x.setAttribute('aria-label', t('talkClose'));
    head.className = 'ow-layers-head';
    head.append(this.places, this.sky, x);

    this.moods.className = 'ow-moods-row';
    for (const m of moodsOn(new Date())) {
      const b = this.button(t(m.name), 'ow-mood', () => this.pick({ kind: 'mood', id: m.id })), i = document.createElement('i');
      b.dataset.pick = m.id;
      i.style.background = `linear-gradient(135deg, ${m.ink.join(', ')})`;
      b.prepend(i);
      this.moods.append(b);
    }
    this.scenes.className = 'ow-moods-yours';
    this.moods.append(this.scenes);
    this.paintScenes();

    this.slider.type = 'range';
    this.slider.min = '20';
    this.slider.max = '180';
    this.slider.value = '100';
    this.slider.setAttribute('aria-label', t('moodsStrength'));
    this.slider.addEventListener('input', () => this.preview());
    this.level.className = 'ow-moods-level';
    this.level.append(icon('bulb', 17), this.slider);
    this.tools.className = 'ow-moods-tools';
    this.note.className = 'ow-moods-note';
    foot.className = 'ow-moods-foot';
    foot.append(this.level, this.note, this.tools);
    bar.append(head, this.moods, foot);
    return bar;
  }

  dispose() {
    this.token++;
    this.size?.disconnect();
    window.removeEventListener('keydown', this.key, true);
    this.bar.remove();
    this.host.raise(0);
  }
}
