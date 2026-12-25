/**
 * plan/magic-ui.ts — créer sa maison en la montrant, ou en la racontant.
 *
 * Une photo du plan ou une phrase suffit : une IA la lit, `brief.ts` en fait un
 * plan qui tient debout, `furnish.ts` le meuble, et la maison se construit en
 * 3D. On corrige ensuite avec une seule mesure, ou une autre phrase.
 *
 * Trois chemins, du plus simple au plus économe, et jamais de cul-de-sac :
 *   - l'IA reliée à Home Assistant, en un clic ;
 *   - celle que la personne utilise déjà, par copier-coller (un compte gratuit
 *     ou un abonnement suffit, sans aucune clé) ;
 *   - pour une phrase, l'architecte d'Owlnest (`describe.ts` comprend,
 *     `arrange.ts` dessine), sur place, sans IA ni réseau.
 *
 * Et sans rien dire du tout : Home Assistant connaît déjà les pièces, leurs
 * étages et leurs lampes (`known-home.ts`). Ou en parlant à Claude ou ChatGPT,
 * avec son abonnement : ce qu'il dessine arrive ici en direct (`ai/drafts.ts`).
 * Une maison déjà faite ailleurs tient dans un lien (`share.ts`) : le coller à
 * la place de la phrase suffit, et la même feuille le donne pour la partager.
 *
 * Rien n'est perdu tant qu'on n'a pas dit « je la garde » : la maison d'avant
 * revient telle quelle.
 */

import { t, getLang, type StringKey } from '../i18n';
import { icon } from '../ui/icons';
import { askPhoto, askWords, askChange } from '../ai/ask';
import { askHomeAi, homeAis, AiError, type AiHass, type HomeAi } from '../ai/home-ai';
import { preparePhoto, imageIn, type Photo } from '../ai/photo';
import { sampleAnswer, sampleSketch } from '../ai/sample';
import type { Door, Proposal } from '../ai/drafts';
import { countHome, planFromBrief, briefFromPlan, type BriefReport } from './brief';
import { BriefError, readBrief, type HomeBrief } from './brief-read';
import { furnishHouse } from './furnish';
import { readWords, type HomeWish, type Understood } from './describe';
import { arrangeAnyway, type NameOf } from './arrange';
import { adoptNames, areaType, lightsInRooms, placeLights, wishFromAreas, type KnownHome, type Lit } from './known-home';
import { placeDevices, withMachines, type Settled } from './known-devices';
import { ROOM_TYPES, type RoomType } from './rooms';
import { homeInText, homeLink } from './share';
import { floorViews, hasWalls, withFloorDoc } from './floors';
import { faces } from './graph';
import { pointInPolygon } from './geometry';
import type { PlanDoc } from './types';

const FONT = 'var(--primary-font-family, Inter, system-ui, sans-serif)';
const C = {
  sheet: 'linear-gradient(180deg,#101c34,#0b1220)', field: 'rgba(255,255,255,0.05)', line: 'rgba(255,255,255,0.12)',
  text: '#e2e8f0', muted: '#94a3b8', sky: '#38bdf8', good: '#4ade80', bad: '#fca5a5',
};

export interface MagicOptions {
  /** L'éditeur, que la feuille recouvre. */
  root: HTMLElement;
  hass: () => AiHass | null;
  /** Toute la maison, étages compris. */
  current: () => PlanDoc;
  /** Les pièces et les lampes que Home Assistant connaît. */
  known?: () => Promise<KnownHome>;
  /** Montre cette maison, sans rien enregistrer ; `build` : en train de se construire ; `devices` : ce qu'on y pose. */
  show: (plan: PlanDoc, build: boolean, devices?: Settled | null) => void;
  /** Les appareils déjà posés : ils suivent leur pièce, et on n'en ajoute pas d'autres sans qu'on le demande. */
  placed?: () => ReadonlySet<string>;
  /** Remet la maison d'avant, la feuille restant ouverte. */
  reset: () => void;
  /** Les niveaux de la maison montrée, pour passer de l'un à l'autre. */
  floors?: { list: () => { index: number; name: string }[]; active: () => number; go: (k: number) => void };
  /** De quoi relier Claude ou ChatGPT à cette maison ; rien si l'intégration ne sait pas les entendre. */
  assistant?: () => AssistantLink | null;
  /** La feuille se ferme : garder cette maison, ou revenir à celle d'avant. `answered` : la proposition qu'on montrait. */
  close: (kept: boolean, answered?: string) => void;
}

/** Où en est la liaison avec un assistant. */
export interface AssistantLink {
  /** Home Assistant donne-t-il les outils d'Owlnest aux assistants ? */
  door: () => Promise<Door>;
  /** Les ajouter à ceux que son serveur MCP partage déjà ; faux s'il n'a pas voulu. */
  share: () => Promise<boolean>;
  /** Son adresse vue d'internet, si elle en a une. */
  address: () => Promise<string | null>;
  /** Son adresse dans la maison, pour un outil installé sur un ordinateur. */
  local: string;
}

/** Ce qui a été lu, et de quoi le reconstruire quand on donne une mesure. */
interface Draft { brief: HomeBrief; aspect: number; square: boolean; unit?: number; base?: PlanDoc }

/** Une maison dessinée ici, d'après une phrase : de quoi en montrer une autre, ou la corriger. */
interface Own {
  wish: HomeWish; idea: number; ideas: number; missed: string[]; placed: boolean;
  /** Partie des pièces de Home Assistant. */
  areas: boolean;
  /** Il a fallu voir plus grand que demandé. */
  bigger: boolean;
}

const PROVIDERS: { name: string; domain: string; key?: string; price: StringKey }[] = [
  { name: 'Google Gemini', domain: 'google_generative_ai_conversation', key: 'https://aistudio.google.com/apikey', price: 'magicFree' },
  { name: 'Claude', domain: 'anthropic', key: 'https://platform.claude.com/settings/keys', price: 'magicPaid' },
  { name: 'ChatGPT', domain: 'openai_conversation', key: 'https://platform.openai.com/api-keys', price: 'magicPaid' },
  { name: 'Ollama', domain: 'ollama', price: 'magicLocal' },
];
/** En dessous, la feuille du résultat s'installe en bas, repliée. */
const NARROW = 640;
/** Ce que la feuille du résultat couvre de la 3D, en pixels : à gauche, ou en bas. */
export const magicCover = (width: number) => (width > 900 ? { left: 390, bottom: 0 } : { left: 0, bottom: width < NARROW ? 180 : 420 });

const CHATS: [string, string][] = [['ChatGPT', 'https://chatgpt.com/'], ['Claude', 'https://claude.ai/new'], ['Gemini', 'https://gemini.google.com/app']];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (css) e.style.cssText = css;
  if (text) e.textContent = text;
  return e;
};

const number = (v: number, digits = 0) => v.toLocaleString(getLang() === 'fr' ? 'fr-FR' : 'en-GB', { maximumFractionDigits: digits });
const count = (key: StringKey, n: number) => t(key).replace('{n}', number(n));

/** Nos noms de pièces, pour celles que la personne n'a pas nommées. */
const nameOf: NameOf = (k) => t(k === 'landing' ? 'planRoomLanding' : k === 'basement' ? 'floorBasement' : k === 'floor' ? 'floorUpper' : ROOM_TYPES[k].label);

/** Ce qu'on a compris d'une phrase, en quelques mots : « 90 m² », « 3 × Chambre », « Garage ». */
function told(wish: HomeWish): string[] {
  const out: string[] = [], alike = new Map<RoomType, number>();
  if (wish.area) out.push(`${number(wish.area)} m²`);
  if (wish.size) out.push(`${number(wish.size.w, 1)} × ${number(wish.size.d, 1)} m`);
  if ((wish.levels ?? 1) > 1) out.push(count('magicFloors', wish.levels!));
  const times = (n: number, name: string) => (n > 1 ? `${n} × ${name}` : name);
  if (wish.bedrooms && !wish.rooms.some((r) => r.type === 'bedroom')) out.push(times(wish.bedrooms, nameOf('bedroom')));
  for (const r of wish.rooms) {
    if (r.name || r.area) out.push(`${r.name ?? nameOf(r.type)}${r.area ? ` ${number(r.area)} m²` : ''}`);
    else alike.set(r.type, (alike.get(r.type) ?? 0) + 1);
  }
  for (const [type, n] of alike) out.push(times(n, nameOf(type)));
  if (wish.open && !wish.rooms.some((r) => r.type === 'living')) out.push(t('magicOpenPlan'));
  return out;
}

/** La même maison, vide. */
function bare(plan: PlanDoc): PlanDoc {
  return floorViews(plan).reduce((out, v) => withFloorDoc(out, v.index, { ...v.doc, items: [] }), plan);
}

/** Copie un texte, même là où le presse-papiers est interdit (Home Assistant en http). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* on passe par la sélection */ }
  const area = el('textarea', 'position:fixed;left:-999px;top:0;opacity:0;');
  area.value = text;
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* rien d'autre à tenter */ }
  area.remove();
  return ok;
}

/** « Claude a dessiné ta maison » : qui propose, et quoi. */
export function proposalTitle(p: Proposal, change: boolean): string {
  const key: StringKey = p.kind === 'lights' ? 'draftLights' : change ? 'draftChange' : 'draftHome';
  return t(key).replace('{name}', p.from || t('draftSomeone'));
}

export class Magic {
  private veil: HTMLDivElement;
  private photo: Photo | null = null;
  /** La photo est notre croquis d'exemple : sa lecture est déjà prête. */
  private sample = false;
  private words = '';
  private draft: Draft | null = null;
  private report: BriefReport | null = null;
  private plan: PlanDoc | null = null;
  /** Dessinée ici, sans IA. */
  private own: Own | null = null;
  /** Arrivée toute faite, par un lien. */
  private given: PlanDoc | null = null;
  private furnished = true;
  /** Ce que Home Assistant connaît, une fois lu ; et les lampes qu'on a su placer. */
  private known: KnownHome | null = null;
  private lit = true;
  private lamps: Lit | null = null;
  private keepPhoto = true;
  /** Télé, capteurs, portes : ce que Home Assistant range dans ces pièces, et si on le pose. */
  private devices: Settled | null = null;
  private settled: boolean;
  private readonly placed: ReadonlySet<string>;
  /** Ce qu'un assistant relié à Home Assistant propose, pendant qu'on le montre. */
  private proposal: Proposal | null = null;
  /** Les pièces et les lampes de Home Assistant sont lues. */
  private ready: Promise<void>;
  /** La maison d'avant : son apparence sert à la nouvelle, et c'est elle qu'on modifie. */
  private readonly before: PlanDoc;
  /** On en est à montrer ou raconter : une image déposée ou collée est la bienvenue. */
  private asking = false;
  /** Une réponse arrivée après qu'on est passé à autre chose ne compte plus. */
  private turn = 0;
  private timer = 0;

  constructor(private opts: MagicOptions, private mode: 'create' | 'change' | 'share' = 'create', proposal?: Proposal) {
    this.before = opts.current();
    this.placed = opts.placed?.() ?? new Set();
    this.settled = !this.placed.size;
    this.veil = el('div');
    this.veil.dataset.magic = '';
    // Rien de ce qu'on tape ici n'est un raccourci de Home Assistant.
    this.veil.addEventListener('keydown', (e) => e.stopPropagation());
    // Une image lâchée à côté du cadre compte aussi : ailleurs, le navigateur
    // l'ouvrirait à la place de la page.
    this.veil.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); });
    this.veil.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const file = imageIn(e.dataTransfer) ?? e.dataTransfer?.files[0];
      if (file && this.mode === 'create' && this.asking) void this.take(file);
    });
    const css = el('style');
    css.textContent = [
      '@keyframes owm-in{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}',
      '@keyframes owm-scan{0%{top:-6%}100%{top:104%}}',
      '@keyframes owm-dot{0%,80%,100%{opacity:.25}40%{opacity:1}}',
      '[data-magic] button:focus-visible,[data-magic] textarea:focus-visible,[data-magic] a:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}',
      '[data-magic] textarea::placeholder{color:#64748b}',
      '@media (prefers-reduced-motion:reduce){[data-magic] *{animation-duration:.01s!important}}',
    ].join('\n');
    opts.root.append(css, this.veil);
    this.cleanup = () => { css.remove(); this.veil.remove(); };
    window.addEventListener('paste', this.onPaste);
    this.ready = (opts.known?.() ?? Promise.resolve(null)).then((home) => {
      this.known = home;
      // La tuile « mes pièces » arrive sans déranger ce qui est déjà écrit.
      if (this.asking && this.mode === 'create' && !this.photo && this.areas().length) this.askAgain();
    }).catch(() => { /* sans elles, il reste la photo et la phrase */ });
    if (proposal) this.offer(proposal);
    else if (mode === 'share') this.share();
    else this.ask();
  }

  private cleanup: () => void;

  /** Ferme sans rien dire de plus (l'éditeur se ferme). */
  dispose() {
    this.turn++;
    clearInterval(this.timer);
    window.removeEventListener('paste', this.onPaste);
    this.cleanup();
  }

  /** Échap referme la feuille, mais ne jette pas une maison qui vient d'être dessinée. */
  escape() {
    if (!this.plan) this.finish(false);
  }

  private finish(kept: boolean) {
    this.dispose();
    this.opts.close(kept, this.proposal?.id);
  }

  /**
   * Montre ce que propose un assistant, tout de suite. Une correction part de
   * ce qu'on a sous les yeux, gardé ou pas : on lui parle, la maison change.
   */
  offer(p: Proposal) {
    const turn = ++this.turn;
    // Ses pièces portent les noms de Home Assistant, et ses lampes s'y posent : on les attend un peu.
    void Promise.race([this.ready, new Promise((r) => setTimeout(r, 2500))]).then(() => {
      if (turn !== this.turn) return;
      const base = this.plan ?? (hasWalls(this.before) ? this.before : undefined);
      const change = !!base && (p.kind === 'lights' || !!p.change);
      if (!this.plan || !change) this.mode = change ? 'change' : 'create';
      this.proposal = p;
      this.photo = null;
      this.sample = false;
      this.own = null;
      this.given = null;
      this.more = false;
      try {
        if (p.kind === 'lights') this.lightUp(base ?? this.before, p.lights ?? []);
        else {
          this.draft = { brief: readBrief(p.home ?? {}), aspect: 1, square: false, ...(change ? { base } : {}) };
          this.build(!change);
        }
      } catch (err) {
        console.warn('[Owlnest] this proposal cannot be drawn:', err);
        this.proposal = null;
        if (!this.plan) this.ask(t('magicErrRead'));
      }
    });
  }

  /** Les lampes changent de pièce, la maison reste telle quelle. */
  private lightUp(base: PlanDoc, lights: NonNullable<Proposal['lights']>) {
    const lit = lightsInRooms(base, lights.map((l) => ({ ...l, name: this.known?.lights.find((k) => k.entity === l.entity)?.name ?? l.name })));
    this.draft = null;
    this.lamps = lit;
    this.plan = lit.plan;
    this.report = { ...countHome(lit.plan), dropped: 0, scale: 'given', unit: 1, spread: 0, added: 0 };
    this.opts.show(lit.plan, false);
    this.result();
  }

  // ── Habillage ────────────────────────────────────────────────────────────

  /** Une feuille neuve, au milieu de l'écran. */
  private sheet(title: string, sub = '', back?: () => void): HTMLDivElement {
    clearInterval(this.timer);
    this.asking = false;
    this.veil.innerHTML = '';
    this.veil.style.cssText = `position:absolute;inset:0;z-index:40;display:flex;padding:14px;box-sizing:border-box;overflow:auto;background:rgba(3,7,18,0.62);pointer-events:auto;font-family:${FONT};color:${C.text};`;
    const box = el('div', `position:relative;margin:auto;width:min(600px,100%);box-sizing:border-box;background:${C.sheet};border:1px solid ${C.line};border-radius:22px;padding:24px;box-shadow:0 30px 80px rgba(0,0,0,0.55);animation:owm-in .28s ease both;`);
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    const close = this.round('close', t('magicCancel'), () => this.finish(false));
    close.style.cssText += ';position:absolute;top:16px;right:16px;';
    const head = el('div', 'padding-right:44px;margin-bottom:18px;');
    if (back) {
      const b = el('button', `display:inline-flex;align-items:center;gap:4px;border:none;background:none;padding:0;margin-bottom:10px;color:${C.muted};font:600 12.5px ${FONT};cursor:pointer;`);
      b.append(icon('back', 15), document.createTextNode(t('magicBack')));
      b.addEventListener('click', back);
      head.append(b);
    }
    head.append(el('div', 'font-size:22px;font-weight:800;color:#fff;letter-spacing:-0.01em;', title));
    if (sub) head.append(el('div', `font-size:14px;line-height:1.5;color:${C.muted};margin-top:5px;`, sub));
    box.append(head, close);
    this.veil.append(box);
    return box;
  }

  private round(name: string, title: string, run: () => void): HTMLButtonElement {
    const b = el('button', `display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:50%;border:1px solid ${C.line};background:${C.field};color:${C.text};cursor:pointer;`);
    b.title = title;
    b.setAttribute('aria-label', title);
    b.append(icon(name, 17));
    b.addEventListener('click', run);
    return b;
  }

  private button(label: string, run: () => void, kind: 'main' | 'soft' = 'soft', ic?: string): HTMLButtonElement {
    const b = el('button', [
      'display:inline-flex', 'align-items:center', 'justify-content:center', 'gap:8px', 'border-radius:12px', 'cursor:pointer', 'white-space:nowrap',
      `font-family:${FONT}`, 'font-weight:700', kind === 'main' ? 'padding:13px 20px' : 'padding:9px 14px', `font-size:${kind === 'main' ? 15 : 13}px`,
      kind === 'main' ? 'background:linear-gradient(180deg,#22b4f5,#0b93d8);border:1px solid #38bdf8;color:#fff;box-shadow:0 8px 22px rgba(14,165,233,0.35)'
        : `background:${C.field};border:1px solid ${C.line};color:${C.text}`,
    ].join(';'));
    if (ic) b.append(icon(ic, kind === 'main' ? 18 : 16));
    b.append(document.createTextNode(label));
    b.addEventListener('click', run);
    return b;
  }

  private link(label: string, href: string, main = false): HTMLAnchorElement {
    const a = el('a', [
      'display:inline-flex', 'align-items:center', 'gap:6px', 'border-radius:12px', 'padding:9px 14px', 'text-decoration:none', 'white-space:nowrap',
      `font:700 13px ${FONT}`, main ? 'background:#0ea5e9;border:1px solid #38bdf8;color:#fff' : `background:${C.field};border:1px solid ${C.line};color:${C.text}`,
    ].join(';'), label);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.append(icon('chevron', 13));
    return a;
  }

  private area(value: string, placeholder: string, rows: number, input: (v: string) => void): HTMLTextAreaElement {
    const a = el('textarea', `width:100%;box-sizing:border-box;resize:none;background:${C.field};border:1px solid ${C.line};border-radius:14px;color:#fff;padding:12px 14px;font:14px/1.5 ${FONT};outline:none;`);
    a.rows = rows;
    a.value = value;
    a.placeholder = placeholder;
    a.addEventListener('input', () => input(a.value));
    return a;
  }

  private label(text: string): HTMLDivElement {
    return el('div', 'font-size:13px;font-weight:700;color:#cbd5e1;margin:16px 0 8px;', text);
  }

  private note(text: string, color = C.muted): HTMLDivElement {
    return el('div', `font-size:12.5px;line-height:1.5;color:${color};`, text);
  }

  // ── La donner ────────────────────────────────────────────────────────────

  /** Toute la maison dans un lien : à envoyer, ou à coller dans une autre carte. */
  private share() {
    const link = homeLink(this.before, (window as { __OWLNEST_DEMO_PAGE?: string }).__OWLNEST_DEMO_PAGE);
    const box = this.sheet(t('shareTitle'), t('shareText'));
    const field = el('input', `width:100%;box-sizing:border-box;background:${C.field};border:1px solid ${C.line};border-radius:14px;color:#cbd5e1;padding:13px 14px;font:13px ${FONT};outline:none;text-overflow:ellipsis;`);
    field.readOnly = true;
    field.value = link;
    field.dataset.shareLink = '';
    field.setAttribute('aria-label', t('shareCopy'));
    field.addEventListener('focus', () => field.select());
    const row = el('div', 'display:flex;flex-wrap:wrap;gap:10px;margin:12px 0 18px;');
    const copy = this.button(t('shareCopy'), () => void copyText(link).then((ok) => {
      // Sans presse-papiers, le lien est déjà sélectionné : il ne reste qu'à le copier.
      if (!ok) { field.focus(); return; }
      copy.textContent = '';
      copy.append(icon('check', 18), document.createTextNode(t('magicRelayCopied')));
    }), 'main', 'copy');
    copy.style.flex = '1';
    copy.dataset.shareCopy = '';
    const open = this.link(t('shareOpen'), link);
    open.style.padding = '9px 18px';
    row.append(copy, open);
    const what = this.note(t('shareWhat')), back = this.note(t('sharePaste'));
    back.style.marginTop = '8px';
    box.append(field, row, what, back);
  }

  // ── 1. Montrer ou raconter ───────────────────────────────────────────────

  /** L'IA de Home Assistant qui convient, celle qui voit s'il y a une photo. */
  private reader(): HomeAi | null {
    const all = homeAis(this.opts.hass());
    return (this.photo ? all.find((a) => a.sees) : all[0]) ?? null;
  }

  /** La même feuille, avec ce qui vient d'arriver. Qui est en train d'écrire garde son curseur, et son clavier. */
  private askAgain() {
    const field = () => this.veil.querySelector<HTMLTextAreaElement>('[data-magic-words]');
    const old = field(), writing = !!old && (old.getRootNode() as Document | ShadowRoot).activeElement === old;
    const at = writing ? [old.selectionStart, old.selectionEnd] : [0, 0];
    this.ask();
    (this.veil.lastElementChild as HTMLElement).style.animation = 'none';
    if (!writing) return;
    field()?.focus({ preventScroll: true });
    field()?.setSelectionRange(at[0], at[1]);
  }

  private ask(problem = '', other = false) {
    const change = this.mode === 'change';
    const box = this.sheet(t(change ? 'magicEditTitle' : 'magicTitle'), t(change ? 'magicEditText' : 'magicIntro'));
    this.asking = true;
    const status = el('div', 'min-height:20px;margin-top:12px;text-align:center;');
    const ai = this.reader();
    const how = this.sample ? t('magicSampleOn') : !change && !this.photo ? t('magicWordsLocal') : ai ? t('magicBy').replace('{name}', ai.name) : t('magicNoAi');
    status.append(this.note(problem || how, problem ? C.bad : C.muted));
    if (other) {
      const more = this.button(t('magicOther'), () => this.relay(this.words));
      more.style.marginTop = '10px';
      status.append(more);
    }
    if (!change) {
      const mine = this.photo ? null : this.areasTile(), zone = this.dropZone(!!mine);
      if (mine) {
        // Côte à côte même sur un téléphone : le bouton « Construire » reste à l'écran.
        const both = el('div', 'display:grid;grid-template-columns:1fr 1fr;gap:10px;');
        both.append(mine, zone);
        box.append(both);
      } else box.append(zone);
    }
    const heard = el('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;');
    const local = !change && !this.photo;
    const words = this.area(this.words, t(change ? 'magicEditPh' : this.photo ? 'magicDetailPh' : 'magicWordsPh'), this.photo ? 2 : 3, (v) => { this.words = v; if (local) this.hear(heard); });
    words.dataset.magicWords = '';
    words.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) this.start(); });
    const go = this.button(t(change ? 'magicEditGo' : 'magicGo'), () => this.start(), 'main', 'wand');
    go.style.cssText += ';width:100%;margin-top:16px;';
    go.dataset.magicGo = '';
    // Le croquis d'exemple est déjà lu : rien à préciser.
    if (!this.sample) box.append(...(change ? [] : [this.label(t(this.photo ? 'magicDetail' : 'magicWords'))]), words);
    if (local) { this.hear(heard); box.append(heard); }
    box.append(go, status);
    if (!change && !this.photo) {
      const link = el('button', `display:block;margin:10px auto 0;padding:4px 8px;border:none;background:none;color:${C.sky};font:600 13px ${FONT};cursor:pointer;text-decoration:underline;text-underline-offset:3px;`, t('magicSample'));
      link.dataset.magicSample = '';
      link.addEventListener('click', () => void sampleSketch().then((b) => this.take(b, true)).catch(() => this.ask(t('magicBadImage'))));
      box.append(link);
    }
    if (this.opts.assistant?.()) {
      const row = el('div', `display:flex;justify-content:center;margin-top:14px;padding-top:14px;border-top:1px solid ${C.line};`);
      const b = this.button(t('magicLink'), () => this.assist(), 'soft', 'chat');
      b.dataset.magicAssist = '';
      row.append(b);
      box.append(row);
    }
    if (change) setTimeout(() => words.focus(), 0);
  }

  /** Sous la phrase : ce qu'on en comprend, au fur et à mesure ; ou des exemples, tant qu'elle est vide. */
  private hear(row: HTMLElement) {
    // Un lien collé se passe de bouton.
    const sent = homeInText(this.words);
    if (sent) { this.start(); return; }
    row.innerHTML = '';
    // Coupé en route : inutile de chercher des pièces dans son adresse.
    if (sent === undefined) { row.append(this.note(t('magicLinkBad'), C.bad)); return; }
    const slide = this.narrow && !this.words.trim();
    row.style.flexWrap = slide ? 'nowrap' : 'wrap';
    row.style.overflowX = slide ? 'auto' : '';
    if (!this.words.trim()) {
      for (const key of ['magicTry1', 'magicTry2', 'magicTry3'] as const) {
        const b = el('button', `padding:7px 12px;border-radius:999px;border:1px solid ${C.line};background:transparent;color:#cbd5e1;font:600 12.5px ${FONT};cursor:pointer;white-space:nowrap;flex-shrink:0;`, t(key));
        b.dataset.magicTry = '';
        b.addEventListener('click', () => { this.words = t(key); this.start(); });
        row.append(b);
      }
      return;
    }
    const u = readWords(this.words);
    const pill = (text: string, css: string) => row.append(el('span', `padding:5px 10px;border-radius:999px;font-size:12.5px;font-weight:600;${css}`, text));
    for (const text of told(u.wish)) pill(text, 'background:rgba(56,189,248,0.14);border:1px solid rgba(56,189,248,0.4);color:#e0f2fe;');
    for (const text of u.missed.slice(0, 4)) pill(text, `border:1px dashed ${C.line};color:${C.muted};text-decoration:line-through;`);
  }

  /** Sur un téléphone. */
  private get narrow() { return this.opts.root.getBoundingClientRect().width < 560; }

  /** Les pièces de Home Assistant qu'on sait dessiner. */
  private areas() {
    return this.known?.areas.filter((a) => areaType(a.name)) ?? [];
  }

  /** « Partir de mes pièces » : rien à montrer ni à raconter. */
  private areasTile(): HTMLElement | null {
    const rooms = this.areas();
    if (rooms.length < 3) return null;
    const b = el('button', `display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:${this.narrow ? '14px 8px' : '20px 14px'};border-radius:16px;border:1px solid rgba(56,189,248,0.55);background:linear-gradient(160deg,rgba(14,165,233,0.28),rgba(37,99,235,0.18));color:${C.text};font-family:${FONT};cursor:pointer;`);
    b.dataset.magicAreas = '';
    const round = el('div', 'display:flex;align-items:center;justify-content:center;width:54px;height:54px;border-radius:50%;background:rgba(255,255,255,0.14);color:#fff;margin-bottom:4px;');
    round.append(icon('home', 26));
    const some = rooms.slice(0, 3).map((a) => a.name).join(', ');
    b.append(round, el('div', 'font-size:15px;font-weight:700;color:#fff;', t('magicAreas')),
      this.note(rooms.length > 3 ? t(rooms.length === 4 ? 'magicAreasOne' : 'magicAreasMore').replace('{rooms}', some).replace('{n}', String(rooms.length - 3)) : some, '#bae6fd'));
    b.addEventListener('click', () => this.fromHome());
    return b;
  }

  /** Dessine la maison avec les pièces de Home Assistant ; ce qui est déjà écrit la précise (« 90 m² »). */
  private fromHome() {
    const { wish, skipped } = wishFromAreas(this.known?.areas ?? []);
    const u = this.words.trim() ? readWords(this.words, wish) : null;
    this.draw({ wish: u?.found ? u.wish : wish, found: true, missed: [...skipped, ...(u?.missed ?? [])], placed: u?.placed ?? false }, 0, true);
  }

  /** `beside` : à côté de « Partir de mes pièces », avec des mots qui se répondent. */
  private dropZone(beside = false): HTMLElement {
    const zone = el('div', `position:relative;border:2px dashed ${this.photo ? 'transparent' : 'rgba(56,189,248,0.45)'};border-radius:16px;background:${C.field};overflow:hidden;transition:border-color .15s,background .15s;`);
    const input = el('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.dataset.magicFile = '';
    input.style.display = 'none';
    input.addEventListener('change', () => { if (input.files?.[0]) void this.take(input.files[0]); });
    zone.addEventListener('dragover', () => { zone.style.borderColor = C.sky; });
    zone.addEventListener('dragleave', () => { zone.style.borderColor = this.photo ? 'transparent' : 'rgba(56,189,248,0.45)'; });
    zone.append(input);
    if (this.photo) {
      const img = el('img', 'display:block;width:100%;max-height:230px;object-fit:contain;background:#fff;');
      img.src = this.photo.src;
      img.alt = '';
      const off = this.round('close', t('magicPhotoRemove'), () => { this.photo = null; this.sample = false; this.ask(); });
      off.style.cssText += ';position:absolute;top:10px;right:10px;background:rgba(11,18,32,0.85);';
      zone.append(img, off);
      return zone;
    }
    const pick = el('button', `display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:100%;height:100%;padding:${beside && this.narrow ? '14px 8px' : beside ? '20px 14px' : '26px 16px'};border:none;background:none;color:${C.text};font-family:${FONT};cursor:pointer;`);
    const round = el('div', 'display:flex;align-items:center;justify-content:center;width:54px;height:54px;border-radius:50%;background:rgba(56,189,248,0.14);color:#7dd3fc;margin-bottom:4px;');
    round.append(icon('camera', 26));
    pick.append(round, el('div', 'font-size:15px;font-weight:700;color:#fff;', t(beside ? 'magicDropShort' : 'magicDrop')), this.note(t(beside ? 'magicDropShortSub' : 'magicDropSub')));
    pick.addEventListener('click', () => input.click());
    zone.append(pick);
    return zone;
  }

  /** Une image collée n'importe où dans la feuille : la façon la plus rapide depuis une capture d'écran. */
  private onPaste = (e: ClipboardEvent) => {
    const file = this.mode === 'create' && this.asking ? imageIn(e.clipboardData) : null;
    if (!file) return;
    e.preventDefault();
    void this.take(file);
  };

  private async take(file: Blob, sample = false) {
    if (/pdf$/i.test(file.type) || /\.pdf$/i.test((file as File).name ?? '')) { this.ask(t('magicPdf')); return; }
    try {
      this.photo = await preparePhoto(file);
      this.sample = sample;
      this.ask();
    } catch {
      this.ask(t('magicBadImage'));
    }
  }

  // ── 2. Faire lire ────────────────────────────────────────────────────────

  private request(words = this.words): string {
    if (this.mode === 'change' || this.plan) return askChange(briefFromPlan(this.plan ?? this.before), words);
    return this.photo ? askPhoto(words) : askWords(words);
  }

  private start() {
    if (this.sample) {
      // Le temps de voir passer le balayage, puis la lecture déjà prête.
      const turn = ++this.turn;
      this.work();
      setTimeout(() => { if (turn === this.turn) this.receive(sampleAnswer(), false); }, 2200);
      return;
    }
    if (!this.photo && !this.words.trim()) { this.ask(t('magicNeedInput')); return; }
    if (this.mode === 'create' && !this.photo) {
      const sent = homeInText(this.words);
      if (sent) { this.welcome(sent); return; }
      if (sent === undefined) { this.ask(t('magicLinkBad')); return; }
      const u = readWords(this.words), ai = this.reader();
      // « La cuisine à gauche de l'entrée » : une IA sait placer les pièces, notre architecte les range à sa façon.
      if (u.found && !(u.placed && ai)) { this.draw(u); return; }
      if (!ai) { this.ask(t('magicWordsMiss'), true); return; }
    }
    void this.read(this.words);
  }

  /** Une maison toute faite, arrivée par un lien. */
  private welcome(home: PlanDoc) {
    const turn = ++this.turn;
    this.words = '';
    // Les lampes de Home Assistant s'y posent : on les attend un peu.
    void Promise.race([this.ready, new Promise((r) => setTimeout(r, 2500))]).then(() => {
      if (turn !== this.turn) return;
      this.draft = null;
      this.own = null;
      this.given = home;
      this.build(true);
    });
  }

  /** Dessine ici, sans IA, ce qu'une phrase demande. */
  private draw(u: Understood, idea = 0, areas = false) {
    let made;
    try { made = arrangeAnyway(u.wish, nameOf, idea); } catch { this.ask(t('magicCantFit'), true); return; }
    const first = !this.plan;
    this.given = null;
    this.own = { wish: made.wish, idea, ideas: made.ideas, missed: [...u.missed, ...made.dropped], placed: u.placed, areas, bigger: made.bigger };
    this.draft = { brief: readBrief(made.brief), aspect: 1, square: false };
    this.build(first);
  }

  /** Corrige la maison montrée : sur place si elle a été dessinée ici et qu'on comprend, sinon par une IA. */
  private correct(words: string) {
    if (!words.trim()) return;
    const u = this.own && readWords(words, this.own.wish, Math.round(this.report?.area ?? 0));
    if (u && u.found && !(u.placed && this.reader())) this.draw(u, 0, this.own!.areas);
    else void this.read(words);
  }

  private async read(words: string) {
    const ai = this.reader(), hass = this.opts.hass();
    if (!ai || !hass) { this.relay(words); return; }
    const turn = ++this.turn;
    this.work();
    try {
      const answer = await askHomeAi(hass, ai, this.request(words), this.plan ? undefined : this.photo?.square);
      if (turn === this.turn) this.receive(answer, true);
    } catch (err) {
      if (turn !== this.turn) return;
      console.warn('[Owlnest] reading the plan failed:', err);
      if (err instanceof BriefError) this.failed(t('magicErrRead'), '', words);
      else if (err instanceof AiError && err.reason === 'upload') this.failed(t('magicErrUpload'), err.message, words);
      else this.failed(t('magicErrRefused').replace('{name}', ai.name), err instanceof Error ? err.message : String(err), words);
    }
  }

  /** On regarde : la photo est balayée pendant que l'IA travaille. */
  private work() {
    const change = this.mode === 'change' || !!this.plan;
    const box = this.sheet(t(change ? 'magicWorkChange' : 'magicWorkThink'), t('magicWorkTime'));
    if (this.photo && !change) {
      const frame = el('div', 'position:relative;border-radius:14px;overflow:hidden;background:#fff;');
      const img = el('img', 'display:block;width:100%;max-height:300px;object-fit:contain;');
      img.src = this.photo.src;
      img.alt = '';
      const beam = el('div', 'position:absolute;left:0;right:0;height:90px;margin-top:-90px;background:linear-gradient(180deg,rgba(14,165,233,0),rgba(14,165,233,0.35));border-bottom:2px solid #0ea5e9;animation:owm-scan 2.4s ease-in-out infinite alternate;');
      frame.append(img, beam);
      box.append(frame);
    }
    const line = el('div', 'display:flex;align-items:center;justify-content:center;gap:10px;padding:18px 0 4px;font-size:15px;font-weight:600;color:#fff;');
    const dots = el('span', 'display:inline-flex;gap:4px;');
    for (let i = 0; i < 3; i++) dots.append(el('span', `width:7px;height:7px;border-radius:50%;background:${C.sky};animation:owm-dot 1.2s ${i * 0.18}s infinite;`));
    const text = el('span');
    line.append(dots, text);
    box.append(line);
    const steps: StringKey[] = change ? ['magicWorkChange'] : this.photo ? ['magicWorkLook', 'magicWorkMeasure', 'magicWorkWalls', 'magicWorkRooms'] : ['magicWorkThink'];
    let k = 0;
    const next = () => { text.textContent = t(steps[Math.min(k, steps.length - 1)]); k++; };
    next();
    this.timer = window.setInterval(next, 4000);
  }

  private failed(what: string, detail: string, words: string) {
    const box = this.sheet(t('magicErrTitle'), what, () => (this.plan ? this.result() : this.ask()));
    if (detail) box.append(el('div', `font:12px/1.5 ui-monospace,monospace;color:${C.bad};background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.25);border-radius:12px;padding:10px 12px;max-height:120px;overflow:auto;word-break:break-word;`, detail.slice(0, 600)));
    const row = el('div', 'display:flex;flex-wrap:wrap;gap:10px;margin-top:18px;');
    row.append(this.button(t('magicRetry'), () => void this.read(words), 'main'), this.button(t('magicOther'), () => this.relay(words)));
    box.append(row);
  }

  /** Avec l'IA que la personne utilise déjà : copier la demande, coller la réponse. */
  private relay(words: string) {
    const box = this.sheet(t('magicRelayTitle'), t('magicRelayText'), () => (this.plan ? this.result() : this.ask()));
    const step = (n: number, text: string, ...content: HTMLElement[]) => {
      const row = el('div', 'display:flex;gap:12px;margin-bottom:16px;');
      row.append(el('div', 'flex-shrink:0;width:26px;height:26px;border-radius:50%;background:rgba(56,189,248,0.16);color:#7dd3fc;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;', String(n)));
      const body = el('div', 'flex:1;min-width:0;');
      body.append(el('div', 'font-size:14.5px;font-weight:700;color:#fff;margin:3px 0 9px;', text));
      const line = el('div', 'display:flex;flex-wrap:wrap;gap:8px;');
      line.append(...content);
      body.append(line);
      row.append(body);
      box.append(row);
    };
    const copy = this.button(t('magicRelayCopy'), () => void copyText(this.request(words)).then((ok) => {
      if (!ok) return;
      copy.textContent = '';
      copy.append(icon('check', 16), document.createTextNode(t('magicRelayCopied')));
      copy.style.borderColor = C.good;
      copy.style.color = C.good;
    }), 'soft', 'copy');
    copy.dataset.magicCopy = '';
    step(1, t('magicRelay1'), copy);
    step(2, t(this.photo && !this.plan ? 'magicRelay2Photo' : 'magicRelay2'), ...CHATS.map(([n, u]) => this.link(n, u)));
    const bad = this.note('', C.bad);
    bad.style.cssText += 'flex-basis:100%;';
    const use = (v: string) => {
      try { this.receive(v, false); } catch (err) {
        console.warn('[Owlnest] pasted answer', err);
        bad.textContent = t(err instanceof BriefError ? 'magicRelayBad' : 'magicRelayFail');
      }
    };
    // Une réponse collée se lit toute seule ; le bouton reste pour qui préfère valider.
    const paste = this.area('', t('magicRelayPh'), 3, (v) => {
      bad.textContent = '';
      if (!v.trim()) return;
      try { readBrief(v); } catch { if (v.length > 40) bad.textContent = t('magicRelayBad'); return; }
      // Le navigateur finit son collage, puis la feuille change.
      const turn = ++this.turn;
      setTimeout(() => { if (turn === this.turn) use(v); }, 60);
    });
    paste.dataset.magicPaste = '';
    const go = this.button(t(this.mode === 'change' || this.plan ? 'magicEditGo' : 'magicGo'), () => {
      bad.textContent = '';
      if (paste.value.trim()) { this.turn++; use(paste.value); } else paste.focus();
    }, 'main', 'wand');
    go.dataset.magicUse = '';
    go.style.cssText += ';width:100%;';
    step(3, t('magicRelay3'), paste, bad, go);

    const auto = el('div', `display:flex;flex-wrap:wrap;align-items:center;gap:12px;border-top:1px solid ${C.line};padding-top:16px;`);
    const text = el('div', 'flex:1;min-width:200px;');
    text.append(el('div', 'font-size:13.5px;font-weight:700;color:#fff;margin-bottom:2px;', t('magicAuto')), this.note(t('magicAutoText')));
    auto.append(text, this.button(t('magicConnect'), () => this.connect(words), 'soft', 'bolt'));
    box.append(auto);
  }

  /** Relier une IA à Home Assistant, pas à pas ; on repère tout seul qu'elle est là. */
  private connect(words: string, chosen = 0) {
    const box = this.sheet(t('magicConnectTitle'), t('magicConnectText'), () => this.relay(words));
    const p = PROVIDERS[chosen];
    box.append(this.label(`1. ${t('magicConnect1')}`));
    const grid = el('div', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;');
    PROVIDERS.forEach((q, i) => {
      const on = i === chosen;
      const b = el('button', `text-align:left;padding:11px 12px;border-radius:13px;border:1.5px solid ${on ? C.sky : C.line};background:${on ? 'rgba(56,189,248,0.12)' : C.field};color:#fff;cursor:pointer;font-family:${FONT};`);
      b.append(el('div', 'font-size:13.5px;font-weight:700;', q.name), el('div', `font-size:11.5px;color:${C.muted};margin-top:2px;`, t(q.price)));
      b.addEventListener('click', () => this.connect(words, i));
      grid.append(b);
    });
    box.append(grid, this.label(`2. ${t('magicConnect2')}`));
    if (p.key) box.append(this.link(t('magicConnect2Btn'), p.key));
    else box.append(this.note(t('magicConnect2Local')));
    box.append(this.label(`3. ${t('magicConnect3')}`), this.link(t('magicConnect3Btn'), `https://my.home-assistant.io/redirect/config_flow_start/?domain=${p.domain}`, true));

    const wait = el('div', `display:flex;align-items:center;gap:10px;margin-top:20px;padding:12px 14px;border-radius:13px;background:${C.field};border:1px solid ${C.line};`);
    const show = () => {
      const ai = this.reader();
      wait.innerHTML = '';
      if (!ai) { wait.append(el('span', `width:8px;height:8px;border-radius:50%;background:${C.sky};animation:owm-dot 1.4s infinite;flex-shrink:0;`), this.note(t('magicConnectWait'))); return; }
      clearInterval(this.timer);
      wait.style.borderColor = 'rgba(74,222,128,0.5)';
      const ok = el('span', `color:${C.good};display:flex;`);
      ok.append(icon('check', 18));
      const name = el('div', 'flex:1;font-size:13.5px;font-weight:700;color:#fff;', t('magicConnectOk').replace('{name}', ai.name));
      wait.append(ok, name, this.button(t('magicContinue'), () => void this.read(words), 'main'));
    };
    box.append(wait);
    const note = this.note(t('magicConnectNote'));
    note.style.marginTop = '14px';
    box.append(note);
    this.timer = window.setInterval(show, 1500);
    show();
  }

  /** Relier Claude ou ChatGPT, avec son abonnement : chaque étape faite se coche toute seule. */
  assist() {
    const link = this.opts.assistant?.();
    if (!link) { this.ask(); return; }
    const box = this.sheet(t('magicLinkTitle'), t('magicLinkText'), () => this.ask());
    const step = (n: number, title: string) => {
      const row = el('div', 'display:flex;gap:12px;margin-bottom:15px;');
      const mark = el('div');
      const body = el('div', 'flex:1;min-width:0;');
      row.append(mark, body);
      box.append(row);
      return (done: boolean, text: string, ...content: HTMLElement[]) => {
        mark.style.cssText = `flex-shrink:0;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;${done ? `background:rgba(74,222,128,0.16);color:${C.good};` : 'background:rgba(56,189,248,0.16);color:#7dd3fc;'}`;
        mark.replaceChildren(done ? icon('check', 15) : document.createTextNode(String(n)));
        body.replaceChildren(el('div', 'font-size:14.5px;font-weight:700;color:#fff;margin:3px 0 4px;', title), this.note(text));
        if (!content.length) return;
        const line = el('div', 'display:flex;flex-wrap:wrap;gap:8px;margin-top:9px;');
        line.append(...content);
        body.append(line);
      };
    };
    const reach = step(1, t('magicLink1')), door = step(2, t('magicLink2')), join = step(3, t('magicLink3')), talk = step(4, t('magicLink4'));
    const copy = (label: StringKey, text: () => string) => {
      const b = this.button(t(label), () => void copyText(text()).then((ok) => {
        if (!ok) return;
        b.replaceChildren(icon('check', 16), document.createTextNode(t('magicRelayCopied')));
        b.style.borderColor = b.style.color = C.good;
      }), 'soft', 'copy');
      return b;
    };
    let address: string | null = null, open: Door = 'none';
    const draw = () => {
      if (address) reach(true, t('magicLink1Ok').replace('{url}', address.replace('https://', '')));
      // Personne n'est obligé d'ouvrir sa maison : la photo se pose à l'écran d'avant, et la demande se copie.
      else reach(false, t('magicLink1No'), this.button(t('magicLink1Paste'), () => (this.photo ? this.relay(this.words) : this.ask()), 'soft', 'copy'), this.link(t('magicLink1Btn'), 'https://my.home-assistant.io/redirect/network/'), this.link('Home Assistant Cloud', 'https://my.home-assistant.io/redirect/cloud/'));
      if (open === 'open') door(true, t('magicLink2Ok'));
      else if (open === 'closed') {
        const add = this.button(t('magicLink2Share'), () => {
          add.disabled = true;
          void link.share().then(look).then(() => { add.disabled = false; });
        }, 'soft', 'plus');
        add.style.background = '#0ea5e9';
        add.style.borderColor = '#38bdf8';
        door(false, t('magicLink2Shut'), add);
      } else if (open === 'sealed') door(false, t('magicLink2Hand'), this.link(t('magicLink2See'), 'https://my.home-assistant.io/redirect/integration/?domain=mcp_server', true));
      else door(false, t('magicLink2No'), this.link(t('magicLink2Btn'), 'https://my.home-assistant.io/redirect/config_flow_start/?domain=mcp_server', true));
      const url = `${address ?? link.local}/api/mcp`;
      const field = el('div', `flex:1 1 220px;min-width:0;padding:8px 12px;border-radius:12px;background:${C.field};border:1px solid ${C.line};font:12.5px ui-monospace,monospace;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;`, url);
      join(false, t(address ? 'magicLink3Text' : 'magicLink3Local'), field, copy('magicRelayCopy', () => url),
        ...(address ? [this.link('Claude', 'https://claude.ai/new#customize/connectors'), this.link('ChatGPT', 'https://chatgpt.com/plugins')] : []));
    };
    const say = t('magicLink4Say');
    talk(false, getLang() === 'fr' ? `« ${say} »` : `“${say}”`, copy('magicRelayCopy', () => say));
    draw();
    const wait = el('div', `display:flex;align-items:center;gap:10px;margin-top:4px;padding:12px 14px;border-radius:13px;background:${C.field};border:1px solid ${C.line};`);
    wait.append(el('span', `width:8px;height:8px;border-radius:50%;background:${C.sky};animation:owm-dot 1.4s infinite;flex-shrink:0;`), this.note(t('magicLinkWait')));
    box.append(wait);
    // On regarde de temps en temps si une étape vient d'être faite, sans redessiner pour rien.
    const turn = this.turn;
    let looking = false;
    const look = async () => {
      if (looking) return;
      looking = true;
      const [at, is] = await Promise.all([link.address(), link.door()]).finally(() => { looking = false; });
      if (turn !== this.turn || !box.isConnected || (at === address && is === open)) return;
      address = at;
      open = is;
      draw();
    };
    this.timer = window.setInterval(() => void look(), 2500);
    void look();
  }

  // ── 3. Construire ────────────────────────────────────────────────────────

  /** La réponse d'une IA. Lève `BriefError` si on n'y trouve pas de plan. */
  private receive(answer: string, square: boolean) {
    const brief = readBrief(answer);
    this.own = null;
    this.given = null;
    const changing = this.mode === 'change' || !!this.plan, last = this.draft;
    this.draft = {
      brief, square, aspect: this.photo && !square && brief.units === 'image' ? this.photo.aspect : 1,
      ...(changing ? { base: this.plan ?? this.before } : {}),
    };
    try { this.build(true); } catch (err) { this.draft = last; throw err; }
  }

  /** Refait la maison d'après ce qui a été lu et les réglages de la feuille. */
  private build(animate: boolean) {
    if (this.given) { this.unwrap(this.given, animate); return; }
    const d = this.draft;
    if (!d) return;
    // Une maison toute neuve se remeuble en entier : rien n'y est encore à la personne.
    const fresh = this.mode === 'create';
    const made = planFromBrief(d.brief, { aspect: d.aspect, unit: d.unit, base: d.base && fresh ? bare(d.base) : d.base });
    let plan = made.plan;
    if (!d.base) {
      // Une maison neuve garde l'apparence déjà choisie et « Mes meubles ».
      for (const k of ['outside', 'facade', 'plinth', 'roof', 'roofColor', 'library'] as const) {
        if (this.before[k] !== undefined) (plan as unknown as Record<string, unknown>)[k] = this.before[k];
      }
    }
    const lived = fresh || floorViews(d.base!).some((v) => (v.doc.items ?? []).length > 0);
    // « Chambre 2 » porte le nom que Home Assistant lui donne, avant d'être meublée d'après lui.
    if (fresh && this.known) plan = adoptNames(plan, this.known.areas);
    if (this.furnished && lived) plan = furnishHouse(plan, made.wanted);
    // Une lampe que l'IA met elle-même dans une pièce y va ; les autres suivent Home Assistant.
    const states = this.opts.hass()?.states ?? {};
    const asked = made.lights.flatMap((l) => (l.entity && l.room && states[l.entity] ? [{ entity: l.entity, room: l.room }] : []));
    const lit = asked.length ? lightsInRooms(plan, asked) : null;
    this.lamps = lit;
    if (fresh && this.known?.lights.length) {
      const rest = placeLights(lit?.plan ?? plan, this.known);
      this.lamps = { ...rest, placed: rest.placed + (lit?.placed ?? 0) };
    }
    if (this.lamps && (this.lit || !fresh)) plan = this.lamps.plan;
    if (fresh && this.furnished && this.known) plan = withMachines(plan, this.known);
    if (this.photo && this.keepPhoto && !d.base) plan = this.underlay(plan, made.image, d.square);
    this.plan = plan;
    this.report = made.report;
    this.settle(plan, fresh, animate);
    this.result();
  }

  /** Montre la maison, avec ses appareils si elle est neuve : une correction garde ceux qui y sont. */
  private settle(plan: PlanDoc, fresh: boolean, animate: boolean) {
    this.devices = fresh && this.known?.devices?.length ? placeDevices(plan, this.known, this.placed) : null;
    this.opts.show(plan, animate, this.settled ? this.devices : null);
  }

  /** La maison d'un lien, telle quelle : seules les pièces et les lampes de Home Assistant s'y ajoutent. */
  private unwrap(home: PlanDoc, animate: boolean) {
    let plan = this.known ? adoptNames(home, this.known.areas) : home;
    if (!this.furnished) plan = bare(plan);
    this.lamps = this.known?.lights.length ? placeLights(plan, this.known) : null;
    if (this.lamps && this.lit) plan = this.lamps.plan;
    this.plan = plan;
    this.report = { ...countHome(plan), dropped: 0, scale: 'given', unit: 1, spread: 0, added: 0 };
    this.settle(plan, true, animate);
    this.result();
  }

  /** La photo, pile sous chaque niveau : on vérifie d'un coup d'œil. */
  private underlay(plan: PlanDoc, image: { x: number; y: number; width: number; height: number }[], square: boolean): PlanDoc {
    const { src, aspect, frame } = this.photo!;
    let out = plan;
    // Les images suivent les niveaux du plus bas au plus haut ; les vues commencent par le rez-de-chaussée.
    const order = floorViews(plan).slice().sort((a, b) => a.elevation - b.elevation);
    order.forEach((v, i) => {
      const at = image[i];
      if (!at) return;
      const f = square ? frame : { x: 0, y: 0, w: 1000, h: 1000 };
      const background = { src, aspect, opacity: 0.35, x: at.x + (f.x / 1000) * at.width, y: at.y + (f.y / 1000) * at.height, width: (f.w / 1000) * at.width };
      out = withFloorDoc(out, v.index, { ...floorViews(out)[v.index].doc, background });
    });
    return out;
  }

  // ── 4. Regarder, ajuster, garder ─────────────────────────────────────────

  /** Sur un téléphone, la feuille se fait petite pour laisser voir la maison ; « Ajuster » la déplie. */
  private more = false;

  private result() {
    clearInterval(this.timer);
    this.asking = false;
    const narrow = this.opts.root.getBoundingClientRect().width < NARROW, small = narrow && !this.more;
    const r = this.report, plan = this.plan;
    if (!r || !plan) return;
    this.veil.innerHTML = '';
    // La maison reste visible et se tourne : la feuille n'occupe qu'un coin.
    this.veil.style.cssText = `position:absolute;inset:0;z-index:40;display:flex;align-items:flex-end;padding:14px;box-sizing:border-box;pointer-events:none;font-family:${FONT};color:${C.text};`;
    const box = el('div', `pointer-events:auto;width:min(372px,100%);max-height:100%;overflow:auto;box-sizing:border-box;background:${C.sheet};border:1px solid ${C.line};border-radius:20px;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,0.5);animation:owm-in .4s .2s ease both;`);
    box.dataset.magicResult = '';
    const by = this.proposal && proposalTitle(this.proposal, this.mode === 'change' || !!this.draft?.base);
    box.append(el('div', 'font-size:18px;font-weight:800;color:#fff;margin-bottom:10px;', by || t(this.draft?.base ? 'magicDoneChange' : 'magicDoneTitle')));
    if (narrow && !small) {
      box.style.maxHeight = '70%';
      const less = this.round('close', t('magicLess'), () => { this.more = false; this.result(); });
      less.style.cssText += ';position:absolute;top:12px;right:12px;';
      box.style.position = 'relative';
      box.append(less);
    }

    const facts = el('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;');
    const fact = (text: string) => facts.append(el('span', `padding:5px 10px;border-radius:999px;background:${C.field};border:1px solid ${C.line};font-size:12.5px;font-weight:600;`, text));
    if (this.proposal?.kind === 'lights') fact(t('magicLights').replace('{n}', String(this.lamps?.placed ?? 0)));
    else {
      fact(`${number(r.area)} m²`);
      fact(r.rooms === 1 ? t('magicRoom1') : count('magicRooms', r.rooms));
      if (r.floors > 1) fact(count('magicFloors', r.floors));
      fact(r.doors === 1 ? t('magicDoor1') : count('magicDoors', r.doors));
      fact(r.windows === 1 ? t('magicWindow1') : count('magicWindows', r.windows));
    }
    box.append(facts);
    const levels = this.opts.floors;
    if (levels && r.floors > 1) {
      const row = el('div', `display:flex;gap:3px;padding:3px;margin-bottom:14px;border-radius:11px;background:${C.field};border:1px solid ${C.line};overflow-x:auto;`);
      levels.list().forEach(({ index: k, name }) => {
        const on = k === levels.active();
        const b = el('button', `flex:1;padding:7px 10px;border:none;border-radius:8px;cursor:pointer;white-space:nowrap;font:600 12.5px ${FONT};background:${on ? '#0ea5e9' : 'transparent'};color:${on ? '#fff' : C.muted};`, name);
        b.addEventListener('click', () => { if (!on) { levels.go(k); this.result(); } });
        row.append(b);
      });
      box.append(row);
    }
    const own = this.own;
    const lost = this.lit ? this.lamps?.left ?? [] : [];
    const notes = [
      ...(own ? [
        own.areas ? t('magicFromAreas') : '',
        own.bigger ? t('magicBigger') : '',
        own.missed.length ? t('magicMissed').replace('{what}', own.missed.slice(0, 5).join(', ')) : '',
        own.placed ? t('magicPlaced') : '',
      ] : [this.given ? t('magicFromLink') : r.notes ?? '']),
      // Au-delà de quelques-unes, c'est que les lampes ne sont pas rangées par pièce : la liste n'apprendrait rien.
      lost.length && lost.length < 6 ? t('magicLightsLeft').replace('{what}', lost.map((l) => l.name).join(', ')) : '',
    ].filter(Boolean).join(' ');
    if (notes && !small) {
      const said = this.note(notes);
      said.style.cssText += ';padding:0 0 0 10px;border-left:2px solid rgba(56,189,248,0.6);margin-bottom:14px;';
      box.append(said);
    }
    const another = () => this.draw({ wish: own!.wish, found: true, missed: own!.missed, placed: own!.placed }, (own!.idea + 1) % own!.ideas, own!.areas);
    if (own && own.ideas > 1 && !small) {
      const b = this.button(t('magicAnother'), another, 'soft', 'shuffle');
      b.dataset.magicAnother = '';
      b.style.cssText += ';width:100%;margin-bottom:14px;';
      b.append(el('span', `color:${C.muted};font-weight:600;`, `${own.idea + 1}/${own.ideas}`));
      box.append(b);
    }
    // Une échelle devinée se vérifie tout de suite, même sur un petit écran.
    if (!own && this.draft && !this.draft.base && (!small || r.scale === 'guessed')) box.append(this.scaleRow(r.scale === 'guessed'));

    // Corriger avec des mots : par l'IA reliée, ou en repassant par la sienne.
    const row = el('div', 'display:flex;flex-direction:column;gap:8px;margin-bottom:14px;');
    let words = '';
    const fix = this.button(t('magicChangeGo'), () => this.correct(words));
    const field = this.area('', t(own ? 'magicChangeOwnPh' : 'magicChangePh'), 2, (v) => { words = v; fix.style.display = v.trim() ? '' : 'none'; });
    field.dataset.magicFix = '';
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); this.correct(words); } });
    fix.style.display = 'none';
    row.append(el('div', 'font-size:13px;font-weight:700;color:#cbd5e1;', t('magicChange')), field, fix);
    if (this.proposal) {
      // La conversation est déjà ouverte ailleurs : c'est là qu'on corrige, et la maison suit ici.
      const talk = this.note(t('magicTalk').replace('{name}', this.proposal.from || t('draftSomeone')));
      talk.style.marginBottom = '14px';
      if (!small) box.append(talk);
    } else if (!small) box.append(row);

    if (this.mode === 'create' && !small) {
      const toggles = el('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px;');
      toggles.append(this.toggle(t('magicFurnished'), this.furnished, (v) => { this.furnished = v; this.build(false); }));
      if (this.lamps?.placed) toggles.append(this.toggle(t('magicLights').replace('{n}', String(this.lamps.placed)), this.lit, (v) => { this.lit = v; this.build(false); }));
      const found = new Set([...(this.devices?.pins ?? []), ...(this.devices?.doors ?? [])].map((d) => d.entity)).size;
      if (found) toggles.append(this.toggle(t('magicDevices').replace('{n}', String(found)), this.settled, (v) => { this.settled = v; this.build(false); }));
      if (this.photo && !this.draft?.base) toggles.append(this.toggle(t('magicKeepPhoto'), this.keepPhoto, (v) => { this.keepPhoto = v; this.build(false); }));
      box.append(toggles);
    }
    const end = el('div', 'display:flex;gap:8px;');
    const keep = this.button(t('magicKeep'), () => this.finish(true), 'main', 'check');
    keep.style.cssText += ';flex:1;';
    keep.dataset.magicKeep = '';
    if (small) {
      const adjust = this.button(t('magicAdjust'), () => { this.more = true; this.result(); });
      adjust.dataset.magicAdjust = '';
      end.append(keep);
      if (own && own.ideas > 1) {
        const b = this.button('', another, 'soft', 'shuffle');
        b.title = t('magicAnother');
        b.setAttribute('aria-label', t('magicAnother'));
        b.dataset.magicAnother = '';
        end.append(b);
      }
      end.append(adjust);
      box.append(end);
      this.veil.append(box);
      return;
    }
    end.append(keep, this.button(t(this.proposal ? 'draftNo' : this.mode === 'change' ? 'magicCancel' : 'magicDiscard'), () => {
      if (this.mode === 'change' || this.proposal) { this.finish(false); return; }
      this.opts.reset();
      this.more = false;
      this.plan = null;
      this.draft = null;
      this.own = null;
      this.given = null;
      this.lamps = null;
      this.ask();
    }));
    box.append(end);
    this.veil.append(box);
  }

  private toggle(label: string, on: boolean, set: (v: boolean) => void): HTMLButtonElement {
    const b = el('button', `display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;cursor:pointer;font:600 12.5px ${FONT};border:1px solid ${on ? C.sky : C.line};background:${on ? 'rgba(56,189,248,0.16)' : 'transparent'};color:${on ? '#fff' : C.muted};`);
    if (on) b.append(icon('check', 14));
    b.append(document.createTextNode(label));
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', () => set(!on));
    return b;
  }

  /** « Largeur de [Séjour] : 5,20 m » : une mesure, et tout le logement suit. */
  private scaleRow(guessed: boolean): HTMLElement {
    const plan = this.plan!, all = faces(plan);
    const rooms = plan.rooms.flatMap((r) => {
      const f = all.filter((g) => pointInPolygon(r.seed, g.poly)).sort((a, b) => a.area - b.area)[0];
      if (!f) return [];
      const xs = f.poly.map((p) => p.x);
      // La largeur qu'on mesure au mètre va d'un mur à l'autre, sans leur épaisseur.
      return [{ id: r.id, name: r.name, area: f.area, wide: Math.max(...xs) - Math.min(...xs) - plan.wallThickness }];
    }).sort((a, b) => b.area - a.area);
    const wrap = el('div', `margin-bottom:14px;${guessed ? 'padding:12px;border-radius:14px;background:rgba(250,204,21,0.08);border:1px solid rgba(250,204,21,0.35);' : ''}`);
    wrap.append(this.note(t(guessed ? 'magicScaleAsk' : 'magicScaleOk'), guessed ? '#fde68a' : C.muted));
    const row = el('div', 'display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:8px;font-size:13px;');
    const which = el('select', `flex:1;min-width:0;background:#111a2e;border:1px solid ${C.line};border-radius:10px;color:#fff;padding:8px 9px;font:600 13px ${FONT};`);
    for (const r of rooms) { const o = el('option', '', r.name); o.value = r.id; which.append(o); }
    const size = el('input', `width:64px;text-align:right;background:#111a2e;border:1px solid ${C.line};border-radius:10px;color:#fff;padding:8px 9px;font:700 13px ${FONT};outline:none;`);
    size.inputMode = 'decimal';
    size.dataset.magicSize = '';
    const room = () => rooms.find((r) => r.id === which.value) ?? rooms[0];
    const show = () => { size.value = number(room()?.wide ?? 0, 2); };
    which.addEventListener('change', show);
    const apply = () => {
      const v = parseFloat(size.value.replace(',', '.')), was = room();
      if (!was || !(v > 0.4) || Math.abs(v - was.wide) < 0.01) { show(); return; }
      const thick = plan.wallThickness;
      this.draft!.unit = this.report!.unit * ((v + thick) / (was.wide + thick));
      this.build(false);
    };
    size.addEventListener('change', apply);
    size.addEventListener('keydown', (e) => { if (e.key === 'Enter') size.blur(); });
    show();
    row.append(el('span', `color:${C.muted};`, t('magicScaleOf')), which, size, el('span', `color:${C.muted};`, 'm'));
    wrap.append(row);
    return wrap;
  }
}
