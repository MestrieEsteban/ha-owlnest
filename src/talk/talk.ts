/**
 * talk/talk.ts — parler à sa maison, et la voir répondre.
 *
 * On écrit ou on dit une phrase. La carte comprend seule les demandes simples ;
 * le reste part chez l'assistant de Home Assistant. Dans les deux cas la maison
 * montre de quoi il s'agit : la caméra y va, les appareils battent, la pièce
 * s'éclaire. Et tout ce qui a été fait peut être annulé.
 */
import type { Hass, HassState } from '../types';
import type { LayerId } from '../layers/measures';
import type { RoomMarks } from '../card/room-marks';
import { t, getLang } from '../i18n';
import { icon } from '../ui/icons';
import { chosen, understand, type DoOrder, type Memory, type Order, type SeeOrder, type TalkHome, type Understood } from './understand';
import type { Recipe } from '../auto/recipe';
import { changed, planOf, runOf, undoOf, type Call } from './act';
import type { Forecast } from './forecast';
import { whenever } from './whenever';
import { andList, answer, examples, told, type Answer, type Source } from './answers';
import { askAssist, hush, speak } from './assist';
import { earOf, type Ear, type Listening } from './listen';

export interface TalkHost {
  root: HTMLElement;
  hass: () => Hass;
  ready: () => Promise<void>;
  home: () => TalkHome;
  source: (home: TalkHome) => Source;
  layers: () => LayerId[];
  marks: RoomMarks;
  /** Tourne la maison vers ces appareils et ces pièces. */
  look: (entities: string[], rooms: string[]) => void;
  pulse: (entities: string[]) => void;
  /** Montre autre chose ; `false` : la conversation laisse la place. */
  see: (o: SeeOrder) => boolean;
  /** « Quand la porte s'ouvre… » : l'automatisation comprise, à relire dans la maison. */
  automate: (r: Recipe) => void;
  /** Ce qu'annonce la météo. */
  forecast: (ahead: 'soon' | 'tomorrow') => Promise<Forecast | null>;
  call: (c: Call) => void;
  raise: (px: number) => void;
  close: () => void;
}

/** Le temps que Home Assistant fasse ce qu'on lui a demandé, avant de regarder ce qui a changé. */
const SETTLE = 1600;
/** Combien de fois on a ouvert la conversation : les exemples proposés tournent. */
const OPENED = 'owlnest_talked';

export class Talk {
  private readonly bar = document.createElement('div');
  private readonly said = document.createElement('div');
  private readonly reply = document.createElement('div');
  private readonly detail = document.createElement('small');
  private readonly chips = document.createElement('div');
  private readonly input = document.createElement('input');
  private readonly mic = document.createElement('button');
  private readonly go = document.createElement('button');
  private memory: Memory | null = null;
  private past: { ids: string[]; before: Record<string, HassState> } | null = null;
  private conversation: string | null = null;
  private ear: Ear | null = null;
  private listening: Listening | null = null;
  /** La question est venue par la voix : la réponse aussi. */
  private aloud = false;
  private token = 0;
  private asked = '';
  private turn = 0;
  private closed = false;
  private readonly size: ResizeObserver | null;
  private readonly off: (() => void)[] = [];

  constructor(private readonly host: TalkHost, listen = false) {
    host.root.append(this.build());
    this.size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (!this.closed) host.raise(this.bar.offsetHeight + 12); });
    this.size?.observe(this.bar);
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); if (this.listening) this.quiet(); else host.close(); };
    window.addEventListener('keydown', key, true);
    this.off.push(() => window.removeEventListener('keydown', key, true));
    try { this.turn = Number(localStorage.getItem(OPENED)) || 0; localStorage.setItem(OPENED, String(this.turn + 1)); } catch { /* stockage bloqué */ }
    void this.begin(listen);
  }

  private get language(): string { const h = this.host.hass(); return h.locale?.language ?? h.language ?? getLang(); }

  private async begin(listen: boolean) {
    // Au doigt, le clavier cacherait la maison : il vient quand on touche le champ.
    if (!matchMedia('(pointer: coarse)').matches) this.input.focus({ preventScroll: true });
    await this.host.ready();
    if (this.closed) return;
    this.suggest();
    this.ear = await earOf(this.host.hass(), this.language);
    if (this.closed) return;
    this.mic.hidden = !this.ear;
    if (this.ear && listen) void this.listen();
  }

  // ── Une question ─────────────────────────────────────────────────────────

  async ask(text: string, aloud = false) {
    const words = text.trim();
    if (!words || this.closed) return;
    this.quiet();
    hush();
    const token = ++this.token, late = () => this.closed || token !== this.token;
    this.aloud = aloud;
    this.asked = words;
    this.input.value = '';
    this.go.classList.remove('ow-ready');
    this.paint(words, '', '');
    this.host.marks.show([]);
    this.host.marks.glow([]);
    const home = this.host.home(), later = whenever(words, home, this.host.hass().states);
    if (later) { this.host.automate(later); return; }
    const u = understand(words, home, this.memory);
    // « Merci », au milieu d'une conversation avec l'assistant : c'est à lui qu'on parle.
    const chat = !!u && !!this.conversation && u.orders.every((o) => o.type === 'ask' && (o.about === 'hello' || o.about === 'thanks'));
    if (u && !chat) { await this.obey(u, home, late); return; }
    await this.pass(words, home, late);
  }

  /** L'assistant de Home Assistant, puis ce qui a changé dans la maison. */
  private async pass(words: string, home: TalkHome, late: () => boolean) {
    this.busy(true);
    const before = this.host.hass().states;
    try {
      const heard = await askAssist(this.host.hass(), words, this.language, this.conversation, this.aloud, (soFar) => { if (!late()) this.paint(words, soFar, ''); });
      if (late()) return;
      this.conversation = heard.conversation;
      this.busy(false);
      if (heard.failed || !heard.text) { this.lost(words, heard.text, home); return; }
      const about = heard.entities.filter((id) => before[id]);
      this.tell({ text: heard.text, entities: about, rooms: this.roomsOf(about, home) }, heard.voice);
      const moved = await this.settle(before, late);
      if (late() || !moved.length) return;
      // Ce qu'il a changé se voit, et s'annule.
      const ids = [...new Set([...about, ...moved])];
      this.past = { ids: moved, before };
      this.show(ids, this.roomsOf(ids, home));
      this.offer([]);
    } catch (e) {
      if (late()) return;
      console.warn('[Owlnest] assist', e);
      this.busy(false);
      this.lost(words, t('talkFailed'), home);
    }
  }

  private settle(before: Record<string, HassState>, late: () => boolean): Promise<string[]> {
    return new Promise((done) => {
      const t0 = Date.now(), look = () => {
        if (late()) { done([]); return; }
        const list = changed(before, this.host.hass().states);
        if (list.length && Date.now() - t0 > 500) setTimeout(() => done(late() ? [] : changed(before, this.host.hass().states)), 350);
        else if (Date.now() - t0 > SETTLE) done(list); else setTimeout(look, 120);
      };
      look();
    });
  }

  private roomsOf(ids: string[], home: TalkHome) { return [...new Set(ids.map((id) => home.things.find((x) => x.entity === id)?.room).filter((r): r is string => !!r))]; }

  /** Exécute ce que la carte a compris seule. */
  private async obey(u: Understood, home: TalkHome, late: () => boolean, sure = false) {
    const { host } = this, states = host.hass().states;
    if (!sure && !u.which) for (const o of u.orders) {
      if (o.type !== 'do' || !planOf(o, states).risky) continue;
      const x = andList(o.entities.map((id) => home.things.find((y) => y.entity === id)?.name ?? id));
      this.paint(this.asked, t(o.act === 'unlock' ? 'talkSureUnlock' : 'talkSureOpen').replace('{x}', x), '');
      host.look(o.entities, this.roomsOf(o.entities, home));
      host.pulse(o.entities);
      this.choices([[t('talkYes'), () => void this.obey(u, home, late, true)], [t('talkNo'), () => { this.paint('', '', ''); this.suggest(); }]]);
      this.voice(this.reply.textContent ?? '');
      return;
    }
    let last: Answer | null = null;
    const ids: string[] = [], before = states;
    for (const o of u.orders) {
      if (o.type === 'undo') { this.undo(); return; }
      if (o.type === 'see') { if (!this.look(o, home)) return; last = { text: t('talkShown'), entities: [], rooms: o.place.rooms }; continue; }
      if (o.type === 'run') {
        host.call(runOf(o.entity));
        last = { text: t('talkRan'), detail: home.things.find((x) => x.entity === o.entity)?.name, entities: [], rooms: [] };
        this.tell(last);
        const moved = await this.settle(before, late);
        if (late()) return;
        if (moved.length) { ids.push(...moved); this.show(moved, this.roomsOf(moved, home)); }
        continue;
      }
      if (o.type === 'ask') {
        const src = host.source(home);
        if (o.about === 'weather' && o.ahead) { this.busy(true); src.forecast = await host.forecast(o.ahead); if (late()) return; this.busy(false); }
        last = answer(o, src);
        if (o.about === 'help') { this.paint(this.asked, last.text, ''); this.turn++; this.suggest(home); this.voice(last.text); return; }
        continue;
      }
      const plan = planOf(o, states);
      plan.calls.forEach((c) => host.call(c));
      ids.push(...plan.touched);
      const now = told(plan.touched.length && plan.touched.length < o.entities.length ? { ...o, entities: plan.touched } : o, home, plan.already);
      last = last ? { ...now, detail: [last.detail, now.detail].filter(Boolean).join(' · '), entities: [...last.entities, ...now.entities], rooms: [...last.rooms, ...now.rooms] } : now;
    }
    this.memory = { orders: u.orders };
    if (ids.length) this.past = { ids, before };
    if (u.which) {
      const { which } = u;
      this.paint(this.asked, t(which.by === 'room' ? 'talkWhichRoom' : 'talkWhichOne'), '');
      this.choices(which.options.map((o) => [o.label, () => { const order = chosen(which, o.id, this.host.home()); void this.obey({ orders: [order] }, this.host.home(), late); }]));
      if (which.by === 'room') host.marks.glow(which.options.map((o) => o.id), '#38bdf8', 4000); else host.pulse(which.options.map((o) => o.id));
      this.voice(this.reply.textContent ?? '');
      return;
    }
    if (last && !u.orders.some((o) => o.type === 'run')) this.tell(last); else this.offer([]);
  }

  /** Regarder ailleurs, sans quitter la conversation quand c'est possible. */
  private look(o: SeeOrder, home: TalkHome): boolean {
    if (!this.host.see(o)) return false;
    const room = o.what === 'room' ? home.rooms.find((r) => r.key === o.place.rooms[0]) : null;
    if (room) this.host.marks.glow(o.place.rooms);
    return true;
  }

  private undo() {
    const past = this.past;
    this.past = null;
    if (!past) { this.tell({ text: t('talkNothingToUndo'), entities: [], rooms: [] }); return; }
    undoOf(past.ids, past.before).forEach((c) => this.host.call(c));
    this.tell({ text: t('talkUndone'), entities: past.ids, rooms: this.roomsOf(past.ids, this.host.home()) });
  }

  /** Pas compris : ce qu'a dit l'assistant, et des phrases qui marchent. */
  private lost(words: string, said: string, home: TalkHome) {
    this.paint(words, said || t('talkLost'), said ? t('talkLost') : '');
    this.suggest(home);
    this.voice(said || t('talkLost'));
  }

  // ── Répondre ─────────────────────────────────────────────────────────────

  private tell(a: Answer, voice: string | null = null) {
    this.paint(this.asked, a.text, a.detail ?? '');
    this.offer(a.offer ?? []);
    this.show(a.entities, a.rooms);
    this.host.marks.show(a.tags ?? []);
    this.voice([a.text, a.detail].filter(Boolean).join('. '), voice);
  }

  private show(entities: string[], rooms: string[]) {
    if (!entities.length && !rooms.length) return;
    // La barre vient de changer de hauteur : la maison se cadre au-dessus.
    this.host.raise(this.bar.offsetHeight + 12);
    this.host.look(entities, rooms);
    this.host.pulse(entities);
    this.host.marks.glow(rooms);
  }

  private voice(text: string, url: string | null = null) {
    if (this.aloud) void speak(this.host.hass(), text.replace(/(\d)°/g, `$1 ${getLang() === 'fr' ? 'degrés' : 'degrees'}`).replace(/ · /g, ', '), this.language, url);
  }

  private busy(on: boolean) { this.bar.classList.toggle('ow-busy', on); this.host.marks.think(on); if (on && !this.reply.textContent) this.reply.textContent = t('talkThinking'); }

  private paint(said: string, text: string, detail: string) {
    this.said.textContent = said;
    this.said.hidden = !said;
    this.reply.textContent = text;
    this.reply.hidden = !text;
    this.reply.classList.toggle('ow-long', text.length > 90);
    this.detail.textContent = detail;
    this.detail.hidden = !detail;
    this.chips.replaceChildren();
  }

  private choices(list: [string, () => void][]) {
    this.chips.replaceChildren(...list.map(([label, act]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ow-say';
      b.textContent = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); act(); });
      return b;
    }));
  }

  private offer(list: { label: string; order: Order }[]) {
    const run = (order: Order) => () => { const token = ++this.token; this.aloud = false; void this.obey({ orders: [order] }, this.host.home(), () => this.closed || token !== this.token); };
    this.choices(list.map(({ label, order }) => [label, run(order)]));
    if (!this.past) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ow-say ow-undo';
    b.append(icon('undo', 15), document.createTextNode(t('talkUndo')));
    b.addEventListener('click', (e) => { e.stopPropagation(); this.token++; this.aloud = false; this.undo(); });
    this.chips.prepend(b);
  }

  private suggest(home = this.host.home()) {
    const list = examples(home, this.host.layers(), this.turn);
    this.choices(list.map((x) => [x, () => void this.ask(x)]));
  }

  // ── Écouter ──────────────────────────────────────────────────────────────

  private async listen() {
    if (!this.ear || this.closed) return;
    if (this.listening) { this.listening.stop(); return; }
    hush();
    const token = ++this.token, late = () => this.closed || token !== this.token;
    this.bar.classList.add('ow-listening');
    this.input.placeholder = t('talkListening');
    this.paintMic(true);
    const over = () => { this.listening = null; this.bar.classList.remove('ow-listening'); this.input.placeholder = t('talkPlaceholder'); this.input.value = ''; this.paintMic(false); };
    const hearing = await this.ear.start({
      level: (v) => this.mic.style.setProperty('--level', v.toFixed(2)),
      partial: (text) => { if (!late()) this.input.value = text; },
      done: (text) => { over(); if (!late()) void this.ask(text, true); },
      error: (kind) => { over(); if (!late()) this.paint('', t(kind === 'denied' ? 'talkDenied' : kind === 'nothing' ? 'talkNothingHeard' : 'talkFailed'), ''); },
    });
    if (this.closed) { hearing.cancel(); return; }
    if (this.bar.classList.contains('ow-listening')) this.listening = hearing;
  }

  /** On n'écoute plus. */
  private quiet() {
    const was = this.listening;
    this.listening = null;
    was?.cancel();
    this.bar.classList.remove('ow-listening');
    this.input.placeholder = t('talkPlaceholder');
    this.paintMic(false);
  }

  private paintMic(on: boolean) {
    this.mic.replaceChildren(icon(on ? 'check' : 'mic', 20));
    this.mic.title = t(on ? 'talkStop' : 'talkMic');
    this.mic.setAttribute('aria-label', this.mic.title);
    if (!on) this.mic.style.setProperty('--level', '0');
  }

  // ── La barre ─────────────────────────────────────────────────────────────

  private build(): HTMLElement {
    const { bar } = this;
    bar.className = 'ow-surface ow-mode ow-talk';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', t('talkTitle'));
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.said.className = 'ow-talk-said';
    this.reply.className = 'ow-talk-reply';
    this.reply.setAttribute('role', 'status');
    this.detail.className = 'ow-talk-detail';
    this.chips.className = 'ow-talk-chips';
    this.paint('', '', '');
    this.input.type = 'text';
    this.input.className = 'ow-talk-input';
    this.input.enterKeyHint = 'send';
    this.input.autocomplete = 'off';
    this.input.placeholder = t('talkPlaceholder');
    this.input.setAttribute('aria-label', t('talkPlaceholder'));
    this.input.addEventListener('keydown', (e) => {
      // Les raccourcis de Home Assistant ne doivent pas s'ouvrir pendant qu'on écrit.
      if (e.key !== 'Escape') e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); void this.ask(this.input.value); }
      if (e.key === 'ArrowUp' && !this.input.value && this.asked) { e.preventDefault(); this.input.value = this.asked; }
    });
    this.input.addEventListener('focus', () => { if (this.listening) this.quiet(); });
    this.input.addEventListener('input', () => this.go.classList.toggle('ow-ready', !!this.input.value.trim()));
    this.mic.type = this.go.type = 'button';
    this.mic.className = 'ow-ib ow-mic';
    this.mic.hidden = true;
    this.paintMic(false);
    this.mic.addEventListener('click', (e) => { e.stopPropagation(); void this.listen(); });
    this.go.className = 'ow-ib ow-go';
    this.go.title = t('talkSend');
    this.go.setAttribute('aria-label', t('talkSend'));
    this.go.append(icon('send', 18));
    this.go.addEventListener('click', (e) => { e.stopPropagation(); void this.ask(this.input.value); });
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ow-ib ow-x';
    close.title = t('talkClose');
    close.setAttribute('aria-label', t('talkClose'));
    close.append(icon('close', 18));
    close.addEventListener('click', (e) => { e.stopPropagation(); this.host.close(); });
    const line = document.createElement('div');
    line.className = 'ow-talk-line';
    line.append(this.mic, this.input, this.go, close);
    bar.append(this.said, this.reply, this.detail, this.chips, line);
    return bar;
  }

  dispose() {
    this.closed = true;
    this.quiet();
    hush();
    this.size?.disconnect();
    this.off.splice(0).forEach((f) => f());
    this.bar.remove();
    this.host.raise(0);
  }
}

export type { DoOrder };
