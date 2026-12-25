/**
 * ai/guide.ts — se servir d'une IA, pas à pas, en images.
 *
 * Quatre chemins, un seul à la fois à l'écran, du plus simple au plus poussé :
 *   - `copy` : on copie une demande, on colle la réponse ; rien à relier ;
 *   - `live` : l'appli de Claude ou de ChatGPT, qui répond depuis internet ;
 *   - `code` : Claude Code ou Codex, sur un ordinateur de la maison ;
 *   - `key` : une IA ajoutée à Home Assistant avec une clé.
 *
 * Le même guide sert dans l'onglet « IA » et dans la feuille « Crée ta maison ».
 * Une étape déjà faite se coche toute seule.
 */

import { t, getLang, type StringKey } from '../i18n';
import { icon } from '../ui/icons';
import { copyText } from '../ui/copy-text';
import type { AssistantLink, Door } from './drafts';
import { homeAis, type AiHass } from './home-ai';
import { shot, type Shot } from './shots';

export type Way = 'copy' | 'live' | 'code' | 'key';
export type Tool = 'claude' | 'codex';

export interface GuideApi {
  hass: () => AiHass | null;
  /** Rien si l'intégration ne sait pas écouter un assistant. */
  link: () => AssistantLink | null;
  /** Y a-t-il déjà une maison à corriger ? */
  hasHome: () => boolean;
  /** Ouvre la feuille : dessiner, ou corriger ; `byHand` : par copier-coller, même si une IA est reliée. */
  draw: (change: boolean, byHand: boolean) => void;
}

/** Les IA que Home Assistant sait relier avec une clé. */
export const PROVIDERS: { name: string; domain: string; key?: string; price: StringKey }[] = [
  { name: 'Google Gemini', domain: 'google_generative_ai_conversation', key: 'https://aistudio.google.com/apikey', price: 'magicFree' },
  { name: 'Claude', domain: 'anthropic', key: 'https://platform.claude.com/settings/keys', price: 'magicPaid' },
  { name: 'ChatGPT', domain: 'openai_conversation', key: 'https://platform.openai.com/api-keys', price: 'magicPaid' },
  { name: 'Ollama', domain: 'ollama', price: 'magicLocal' },
];

/** Un jeton collé avec des espaces ou des guillemets autour ; rien d'autre ne doit entrer dans la commande. */
export const cleanToken = (raw: string) => raw.replace(/[^\w.-]/g, '');

/** La ligne à coller dans un terminal. Claude Code refuse la page de connexion sur une adresse en http : il lui faut un jeton. */
export function command(tool: Tool, url: string, token = ''): string {
  return tool === 'codex'
    ? `codex mcp add homeassistant --url ${url}`
    : `claude mcp add --transport http homeassistant ${url} --header "Authorization: Bearer ${token || t('aiTokenHole')}"`;
}

const WAYS: { id: Way; icon: string; name: StringKey; sub: StringKey }[] = [
  { id: 'copy', icon: 'copy', name: 'aiCopy', sub: 'aiCopySub' },
  { id: 'live', icon: 'chat', name: 'aiLive', sub: 'aiLiveSub' },
  { id: 'code', icon: 'terminal', name: 'aiCode', sub: 'aiCodeSub' },
  { id: 'key', icon: 'key', name: 'aiKey', sub: 'aiKeySub' },
];

const INTRO: Record<Way, StringKey> = { copy: 'aiCopyIntro', live: 'aiLiveIntro', code: 'aiCodeIntro', key: 'aiKeyIntro' };

const CSS = `
.owg { container-type: inline-size; color: #e2e8f0; font-size: 13px; line-height: 1.5; }
.owg * { box-sizing: border-box; }
.owg-ways { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.owg button, .owg a, .owg input { font-family: inherit; }
.owg button:focus-visible, .owg a:focus-visible, .owg input:focus-visible { outline: 2px solid #38bdf8; outline-offset: 2px; }
.owg-way { position: relative; display: flex; flex-direction: column; gap: 3px; padding: 11px; text-align: left; border-radius: 13px; cursor: pointer;
  border: 1.5px solid rgba(255,255,255,.12); background: rgba(255,255,255,.04); color: #e2e8f0; }
.owg-way:hover { background: rgba(255,255,255,.08); }
.owg-way[aria-selected=true] { border-color: #38bdf8; background: rgba(56,189,248,.14); }
.owg-way svg { color: #7dd3fc; }
.owg-way b { font-size: 13.5px; line-height: 1.3; color: #fff; }
.owg-way span { font-size: 11.5px; line-height: 1.35; color: #94a3b8; }
.owg-way i { position: absolute; top: 9px; right: 9px; padding: 1px 7px; border-radius: 99px; font: 700 10px/1.6 inherit; font-style: normal; font-size: 10px; font-weight: 700;
  background: rgba(74,222,128,.16); color: #4ade80; }
.owg-intro { margin: 14px 0; color: #cbd5e1; }
.owg-step { margin-bottom: 12px; border: 1px solid rgba(255,255,255,.1); border-radius: 14px; overflow: hidden; background: rgba(255,255,255,.03); }
.owg-img { background: #0a1222; border-bottom: 1px solid rgba(255,255,255,.08); padding: 6px; }
.owg-txt { padding: 12px; }
.owg-txt h4 { display: flex; align-items: center; gap: 9px; margin: 0 0 5px; font-size: 14.5px; color: #fff; }
.owg-n { flex: none; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: 12.5px; font-weight: 800; background: rgba(56,189,248,.18); color: #7dd3fc; }
.owg-ok .owg-n { background: rgba(74,222,128,.18); color: #4ade80; }
.owg-txt p { margin: 0; color: #a9b6c9; }
.owg-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.owg-b { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 38px; padding: 8px 13px; border-radius: 11px; cursor: pointer; text-decoration: none;
  border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #fff; font-size: 13px; font-weight: 700; }
.owg-b:hover { background: rgba(255,255,255,.12); }
.owg-b:disabled { opacity: .45; cursor: default; }
.owg-main { background: #0ea5e9; border-color: #38bdf8; }
.owg-main:hover { background: #0284c7; }
.owg-wide { flex: 1 1 100%; min-height: 44px; font-size: 14.5px; }
.owg-code, .owg-in { flex: 1 1 100%; min-width: 0; padding: 9px 11px; border-radius: 10px; background: #05080f; border: 1px solid rgba(255,255,255,.14); color: #e2e8f0;
  font: 12px/1.5 ui-monospace, Consolas, monospace; overflow-wrap: anywhere; }
.owg-in { font-size: 16px; }
.owg-two { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 14px; }
.owg-two button { padding: 8px; border-radius: 10px; border: 1px solid rgba(255,255,255,.14); background: none; color: #cbd5e1; font-size: 13px; font-weight: 700; cursor: pointer; }
.owg-two button[aria-pressed=true] { border-color: #38bdf8; background: rgba(56,189,248,.14); color: #fff; }
.owg-two small { display: block; font-weight: 500; font-size: 11px; color: #94a3b8; }
.owg-wait { display: flex; align-items: center; gap: 10px; padding: 12px; border-radius: 12px; background: rgba(56,189,248,.1); border: 1px solid rgba(56,189,248,.35); color: #e0f2fe; }
.owg-wait::before { content: ''; flex: none; width: 8px; height: 8px; border-radius: 50%; background: #38bdf8; animation: owg-dot 1.4s infinite; }
@keyframes owg-dot { 0%, 100% { opacity: .25; } 50% { opacity: 1; } }
.owg-note { margin: 12px 0 0; font-size: 12px; color: #94a3b8; }
@container (min-width: 480px) { .owg-ways { grid-template-columns: repeat(4, 1fr); } .owg-step { display: flex; } .owg-img { flex: 0 0 44%; border-bottom: 0; border-right: 1px solid rgba(255,255,255,.08); display: flex; align-items: center; } .owg-txt { flex: 1; min-width: 0; } }
@media (prefers-reduced-motion: reduce) { .owg-wait::before { animation: none; } }
`;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export class AiGuide {
  readonly el = make('div', 'owg');
  private body = make('div');
  private ways = make('div', 'owg-ways');
  private address: string | null = null;
  private door: Door = 'none';
  private ready = '';
  private tool: Tool = 'claude';
  private provider = 0;
  /** Seulement le temps de composer la commande : ni gardé, ni envoyé. */
  private token = '';
  private timer = 0;
  private looking = false;
  /** Gardée d'un tour à l'autre : elle retient ce qu'elle a déjà lu. */
  private bond: AssistantLink | null = null;

  constructor(private api: GuideApi, private way: Way = 'copy') {
    const css = make('style');
    css.textContent = CSS;
    this.ways.setAttribute('role', 'tablist');
    this.el.append(css, this.ways, this.body);
    // Un mot de passe ou une commande qu'on tape n'est pas un raccourci de Home Assistant.
    this.el.addEventListener('keydown', (e) => e.stopPropagation());
    this.paint();
    void this.look();
    this.timer = window.setInterval(() => void this.look(), 2500);
  }

  stop() {
    clearInterval(this.timer);
    this.token = '';
  }

  /** Montre un chemin. */
  show(way: Way) {
    this.way = way;
    this.paint();
  }

  /** Une étape vient-elle d'être faite ailleurs ? On ne redessine que si oui. */
  private async look() {
    if (this.looking || (this.el.isConnected && !this.el.offsetParent)) return;
    this.looking = true;
    try {
      const link = this.bond ??= this.api.link(), ready = homeAis(this.api.hass())[0]?.name ?? '';
      const [address, door] = link ? await Promise.all([link.address(), link.door()]) : [null, 'none' as Door];
      if (address === this.address && door === this.door && ready === this.ready) return;
      this.address = address;
      this.door = door;
      this.ready = ready;
      this.paint();
    } catch { /* on regardera au prochain tour */ } finally { this.looking = false; }
  }

  private paint() {
    const open = this.door === 'open';
    const done: Record<Way, boolean> = { copy: false, live: open && !!this.address, code: false, key: !!this.ready };
    this.ways.replaceChildren(...WAYS.map((w) => {
      const b = make('button', 'owg-way');
      b.type = 'button';
      b.dataset.way = w.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(w.id === this.way));
      b.append(icon(w.icon, 19), make('b', '', t(w.name)), make('span', '', t(w.sub)));
      if (w.id === 'copy' || done[w.id]) b.append(make('i', '', t(w.id === 'copy' ? 'aiEasiest' : 'aiReady')));
      b.addEventListener('click', () => this.show(w.id));
      return b;
    }));
    this.body.replaceChildren(make('p', 'owg-intro', t(INTRO[this.way])));
    this[this.way]();
  }

  // ── Les quatre chemins ───────────────────────────────────────────────────

  private copy() {
    this.starts(true);
    this.step(1, 'photo', 'aiCopy1', t('aiCopy1Text'));
    this.step(2, 'send', 'aiCopy2', t('aiCopy2Text'));
    this.step(3, 'paste', 'aiCopy3', t('aiCopy3Text'));
  }

  private live() {
    if (this.address) this.step(1, 'reach', 'aiLive1', t('magicLink1Ok').replace('{url}', this.address.replace('https://', '')), [], true);
    else this.step(1, 'reach', 'aiLive1', t('aiLive1Text'), [this.link(t('magicLink1Btn'), 'https://my.home-assistant.io/redirect/network/'), this.link('Home Assistant Cloud', 'https://my.home-assistant.io/redirect/cloud/')]);
    this.let_in(2);
    const url = this.address ? `${this.address}/api/mcp` : '';
    this.step(3, 'join', 'aiLive3', t(url ? 'aiLive3Text' : 'aiLive3Wait'), url
      ? [make('div', 'owg-code', url), this.copier(() => url), this.link('Claude', 'https://claude.ai/new#customize/connectors'), this.link('ChatGPT', 'https://chatgpt.com/plugins')] : []);
    this.talk(4, t('aiLive4Text'));
  }

  private code() {
    const two = make('div', 'owg-two');
    for (const [id, name] of [['claude', 'Claude Code'], ['codex', 'Codex']] as const) {
      const b = make('button', '', name);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(id === this.tool));
      b.append(make('small', '', t(id === 'claude' ? 'aiCodeClaude' : 'aiCodeCodex')));
      b.addEventListener('click', () => { this.tool = id; this.paint(); });
      two.append(b);
    }
    this.body.append(two);
    this.let_in(1);
    const url = `${this.bond?.local ?? location.origin}/api/mcp`;
    const line = make('div', 'owg-code');
    const copy = this.copier(() => command(this.tool, url, this.token));
    const claude = this.tool === 'claude';
    const fill = () => {
      // Le jeton ne s'affiche pas : il n'est que dans ce qu'on copie.
      line.textContent = command(this.tool, url, this.token ? '••••••••' : '');
      copy.disabled = claude && !this.token;
    };
    if (claude) {
      const input = make('input', 'owg-in');
      input.type = 'password';
      input.autocomplete = 'off';
      input.placeholder = t('aiTokenPh');
      input.setAttribute('aria-label', t('aiTokenPh'));
      input.value = this.token;
      input.addEventListener('input', () => { this.token = cleanToken(input.value); fill(); });
      // Sur cette maison même : son profil s'ouvre à côté, sans passer par un autre site.
      this.step(2, 'token', 'aiCode2', t('aiCode2Text'), [this.link(t('aiCode2Btn'), '/profile/security'), input]);
    }
    fill();
    this.step(claude ? 3 : 2, 'term', 'aiCode3', t(claude ? 'aiCode3Text' : 'aiCode3Codex'), [line, copy]);
    this.talk(claude ? 4 : 3, t(claude ? 'aiCode4Text' : 'aiCode4Codex'));
  }

  private key() {
    if (this.ready) this.starts(false);
    const p = PROVIDERS[this.provider];
    const two = make('div', 'owg-two');
    PROVIDERS.forEach((q, i) => {
      const b = make('button', '', q.name);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(i === this.provider));
      b.append(make('small', '', t(q.price)));
      b.addEventListener('click', () => { this.provider = i; this.paint(); });
      two.append(b);
    });
    this.body.append(two);
    this.step(1, 'key', p.key ? 'magicConnect2' : 'aiKey1Local', t(p.key ? 'aiKey1Text' : 'magicConnect2Local'), p.key ? [this.link(t('magicConnect2Btn'), p.key)] : []);
    this.step(2, 'add', p.key ? 'magicConnect3' : 'aiKey2Local', this.ready ? t('magicConnectOk').replace('{name}', this.ready) : t('aiKey2Text'),
      [this.link(t('magicConnect3Btn'), `https://my.home-assistant.io/redirect/config_flow_start/?domain=${p.domain}`)], !!this.ready);
    this.step(3, 'done', 'aiKey3', t('aiKey3Text'));
    this.body.append(make('p', 'owg-note', t('aiKeyNote')));
  }

  // ── Les morceaux communs ─────────────────────────────────────────────────

  private step(n: number, image: Shot, title: StringKey, text: string, content: HTMLElement[] = [], done = false) {
    const box = make('div', `owg-step${done ? ' owg-ok' : ''}`);
    const img = make('div', 'owg-img');
    img.innerHTML = shot(image);
    const words = make('div', 'owg-txt'), head = make('h4'), mark = make('span', 'owg-n');
    if (done) mark.append(icon('check', 14)); else mark.textContent = String(n);
    head.append(mark, document.createTextNode(t(title)));
    words.append(head, make('p', '', text));
    if (content.length) {
      const row = make('div', 'owg-row');
      row.append(...content);
      words.append(row);
    }
    box.append(img, words);
    this.body.append(box);
  }

  /** Le serveur MCP de Home Assistant, avec Owlnest dedans. */
  private let_in(n: number) {
    if (this.door === 'open') { this.step(n, 'door', 'aiDoor', t('magicLink2Ok'), [], true); return; }
    if (this.door === 'closed') {
      const add = this.button(t('magicLink2Share'), 'plus', () => {
        add.disabled = true;
        void Promise.resolve(this.bond?.share()).catch(() => false).then(() => this.look()).then(() => { add.disabled = false; });
      }, true);
      this.step(n, 'door', 'aiDoor', t('magicLink2Shut'), [add]);
      return;
    }
    const sealed = this.door === 'sealed';
    this.step(n, 'door', 'aiDoor', t(sealed ? 'magicLink2Hand' : 'magicLink2No'), [sealed
      ? this.link(t('magicLink2See'), 'https://my.home-assistant.io/redirect/integration/?domain=mcp_server')
      : this.link(t('magicLink2Btn'), 'https://my.home-assistant.io/redirect/config_flow_start/?domain=mcp_server')]);
  }

  private talk(n: number, text: string) {
    const say = t('magicLink4Say');
    this.step(n, 'talk', 'magicLink4', text, [make('div', 'owg-code', getLang() === 'fr' ? `« ${say} »` : `“${say}”`), this.copier(() => say)]);
    // Écouter n'a de sens qu'une fois la porte ouverte.
    if (this.door === 'open') this.body.append(make('div', 'owg-wait', t('magicLinkWait')));
  }

  /** Les boutons qui se servent vraiment de l'IA. */
  private starts(byHand: boolean) {
    const row = make('div', 'owg-row');
    row.style.margin = '0 0 16px';
    const home = this.api.hasHome();
    const go = (change: boolean, main: boolean) => {
      const b = this.button(t(change ? 'aiGoChange' : home ? 'aiGoAgain' : 'aiGo'), change ? 'wand' : 'camera', () => this.api.draw(change, byHand), main);
      b.classList.add('owg-wide');
      b.dataset.aiGo = change ? 'change' : 'create';
      row.append(b);
    };
    if (home) go(true, true);
    go(false, !home);
    this.body.append(row);
  }

  private button(label: string, name: string, run: () => void, main = false) {
    const b = make('button', `owg-b${main ? ' owg-main' : ''}`);
    b.type = 'button';
    b.append(icon(name, 16), document.createTextNode(label));
    b.addEventListener('click', run);
    return b;
  }

  private copier(text: () => string) {
    const b = this.button(t('magicRelayCopy'), 'copy', () => void copyText(text()).then((ok) => {
      if (!ok) return;
      b.replaceChildren(icon('check', 16), document.createTextNode(t('magicRelayCopied')));
      b.style.borderColor = b.style.color = '#4ade80';
    }), true);
    return b;
  }

  private link(label: string, href: string) {
    const a = make('a', 'owg-b');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.append(document.createTextNode(label), icon('chevron', 14));
    return a;
  }
}
