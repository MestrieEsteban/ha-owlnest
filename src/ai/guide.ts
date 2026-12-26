/**
 * ai/guide.ts — se servir d'une IA, pas à pas, en images.
 *
 * D'abord ce qu'on veut faire, qui marche sans rien relier. Ensuite seulement,
 * pour qui le veut, quatre chemins, un seul à la fois à l'écran :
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
import { asksFor } from './asks';
import { shot, type Shot } from './shots';
import { brand } from './brand';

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
  /** Ouvre la conversation ; rien là où il n'y en a pas. */
  talk?: () => ((phrase?: string) => void) | null;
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

const WAYS: { id: Way; name: StringKey; sub: StringKey }[] = [
  { id: 'key', name: 'aiKey', sub: 'aiKeySub' },
  { id: 'copy', name: 'aiCopy', sub: 'aiCopySub' },
  { id: 'live', name: 'aiLive', sub: 'aiLiveSub' },
  { id: 'code', name: 'aiCode', sub: 'aiCodeSub' },
];

const INTRO: Record<Way, StringKey> = { copy: 'aiCopyIntro', live: 'aiLiveIntro', code: 'aiCodeIntro', key: 'aiKeyIntro' };

const CSS = `
.owg { color: #e2e8f0; font-size: 13px; line-height: 1.5; }
.owg * { box-sizing: border-box; }
.owg button, .owg a, .owg input { font-family: inherit; }
.owg button:focus-visible, .owg a:focus-visible, .owg input:focus-visible { outline: 2px solid #38bdf8; outline-offset: 2px; }
.owg-sec { margin-bottom: 8px; border: 1px solid rgba(255,255,255,.08); border-radius: 12px; background: rgba(255,255,255,.02); }
.owg-way { display: flex; align-items: center; gap: 10px; width: 100%; padding: 11px 12px; border: 0; background: none; color: inherit; text-align: left; cursor: pointer; }
.owg-way span { flex: 1; min-width: 0; }
.owg-way b { display: block; font-size: 13.5px; font-weight: 600; }
.owg-way small { display: block; font-size: 12px; color: #94a3b8; }
.owg-way svg { color: #94a3b8; transition: transform .15s; }
.owg-way[aria-expanded=true] svg { transform: rotate(90deg); }
.owg-way.owg-act { margin-bottom: 8px; padding: 13px 12px; border: 1px solid rgba(255,255,255,.14); border-radius: 12px; background: rgba(255,255,255,.04); }
.owg-way.owg-act:hover { background: rgba(255,255,255,.08); }
.owg-way.owg-act > svg:first-child { color: #a78bfa; flex: none; }
.owg-ask + .owg-ask { border-top: 1px solid rgba(255,255,255,.08); }
.owg-ask:hover { background: rgba(255,255,255,.04); }
.owg h3 { margin: 22px 0 8px; font-size: 13.5px; font-weight: 700; }
.owg-in-sec { padding: 0 12px 12px; }
.owg p { margin: 0; color: #a9b6c9; }
.owg-step { margin-top: 14px; padding-top: 14px; border-top: 1px solid rgba(255,255,255,.08); }
.owg-step h4 { display: flex; gap: 8px; margin: 0 0 4px; font-size: 13.5px; font-weight: 600; }
.owg-step h4 em { margin-left: auto; font-style: normal; font-size: 12px; font-weight: 400; color: #4ade80; }
.owg-img { max-width: 340px; margin-top: 10px; border-radius: 8px; background: #0a1120; }
.owg-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.owg-b { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 7px 12px; border-radius: 9px; cursor: pointer; text-decoration: none;
  border: 1px solid rgba(255,255,255,.14); background: none; color: #e2e8f0; font-size: 13px; font-weight: 600; }
.owg-b:hover { background: rgba(255,255,255,.06); }
.owg-b:disabled { opacity: .45; cursor: default; }
.owg-main { background: #0ea5e9; border-color: #0ea5e9; color: #fff; }
.owg-main:hover { background: #0284c7; }
.owg-code, .owg-in { flex: 1 1 100%; min-width: 0; padding: 8px 10px; border-radius: 8px; background: #070c17; border: 1px solid rgba(255,255,255,.1); color: #e2e8f0;
  font: 12px/1.5 ui-monospace, Consolas, monospace; overflow-wrap: anywhere; }
.owg-in { font-size: 16px; }
.owg-two { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.owg-two button { display: flex; align-items: center; gap: 10px; flex: 1 1 40%; padding: 7px 10px; border-radius: 9px; border: 1px solid rgba(255,255,255,.1); background: none; color: #cbd5e1; font-size: 13px; text-align: left; cursor: pointer; }
.owg-two button[aria-pressed=true] { border-color: #0ea5e9; color: #fff; }
.owg-two small { display: block; font-size: 11.5px; color: #94a3b8; }
.owg .owg-note { margin-top: 12px; font-size: 12px; }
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
  /** Le contenu du chemin ouvert. */
  private open = make('div');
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

  constructor(private api: GuideApi, private way: Way | null = null) {
    const css = make('style');
    css.textContent = CSS;
    this.el.append(css, this.body);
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

  /** Ouvre un chemin, et referme les autres. */
  show(way: Way | null) {
    this.way = way;
    this.paint();
    if (way) this.body.querySelector(`[data-way="${way}"]`)?.scrollIntoView({ block: 'start' });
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
    this.body.replaceChildren();
    this.actions();
    for (const w of WAYS) {
      if (w.id === 'copy') { this.asks(); this.body.append(make('h3', '', t('aiSkip'))); }
      const on = w.id === this.way, sec = make('div', 'owg-sec'), b = make('button', 'owg-way'), name = make('span');
      b.type = 'button';
      b.dataset.way = w.id;
      b.setAttribute('aria-expanded', String(on));
      name.append(make('b', '', t(w.name)), make('small', '', t(w.sub)));
      b.append(name, icon('chevron', 15));
      b.addEventListener('click', () => this.show(on ? null : w.id));
      sec.append(b);
      this.body.append(sec);
      if (!on) continue;
      this.open = make('div', 'owg-in-sec');
      this.open.append(make('p', '', t(INTRO[w.id])));
      sec.append(this.open);
      this[w.id]();
    }
  }

  // ── Les quatre chemins ───────────────────────────────────────────────────

  private copy() {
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
      const b = this.pick(name, t(id === 'claude' ? 'aiCodeClaude' : 'aiCodeCodex'));
      b.setAttribute('aria-pressed', String(id === this.tool));
      b.addEventListener('click', () => { this.tool = id; this.paint(); });
      two.append(b);
    }
    this.open.append(two);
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
    const p = PROVIDERS[this.provider];
    const two = make('div', 'owg-two');
    PROVIDERS.forEach((q, i) => {
      const b = this.pick(q.name, t(q.price));
      b.setAttribute('aria-pressed', String(i === this.provider));
      b.addEventListener('click', () => { this.provider = i; this.paint(); });
      two.append(b);
    });
    this.open.append(two);
    this.step(1, 'key', p.key ? 'magicConnect2' : 'aiKey1Local', t(p.key ? 'aiKey1Text' : 'magicConnect2Local'), p.key ? [this.link(t('magicConnect2Btn'), p.key)] : []);
    this.step(2, 'add', p.key ? 'magicConnect3' : 'aiKey2Local', this.ready ? t('magicConnectOk').replace('{name}', this.ready) : t('aiKey2Text'),
      [this.link(t('magicConnect3Btn'), `https://my.home-assistant.io/redirect/config_flow_start/?domain=${p.domain}`)], !!this.ready);
    this.step(3, 'done', 'aiKey3', t('aiKey3Text'));
    this.open.append(make('p', 'owg-note', t('aiKeyNote')));
  }

  // ── Les morceaux communs ─────────────────────────────────────────────────

  private step(n: number, image: Shot, title: StringKey, text: string, content: HTMLElement[] = [], done = false) {
    const box = make('div', 'owg-step');
    const img = make('div', 'owg-img'), head = make('h4', '', `${n}. ${t(title)}`);
    img.innerHTML = shot(image);
    if (done) head.append(make('em', '', t('aiDone')));
    box.append(head, make('p', '', text), img);
    if (content.length) {
      const row = make('div', 'owg-row');
      row.append(...content);
      box.append(row);
    }
    this.open.append(box);
  }

  /** Le serveur MCP de Home Assistant, avec Owlnest dedans. */
  private let_in(n: number) {
    if (this.door === 'open') { this.step(n, 'door', 'aiDoor', t('magicLink2Ok'), [], true); return; }
    if (this.door === 'closed') {
      const add = this.button(t('magicLink2Share'), null, () => {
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
    if (this.door === 'open') this.open.append(make('p', 'owg-note', t('magicLinkWait')));
  }

  /** Ce qu'on vient faire ici, avant toute question de branchement. */
  private actions() {
    const home = this.api.hasHome();
    const act = (change: boolean, name: string, title: StringKey, sub: StringKey) => {
      const b = make('button', 'owg-way owg-act'), text = make('span');
      b.type = 'button';
      b.dataset.aiGo = change ? 'change' : 'create';
      text.append(make('b', '', t(title)), make('small', '', t(sub)));
      b.append(icon(name, 20), text, icon('chevron', 15));
      // Sans IA qui convienne, la même feuille passe par le copier-coller.
      b.addEventListener('click', () => {
        const all = homeAis(this.api.hass());
        this.api.draw(change, !(change ? all.length : all.some((a) => a.sees)));
      });
      this.body.append(b);
    };
    if (home) act(true, 'pencil', 'aiGoChange', 'aiGoChangeSub');
    act(false, 'camera', home ? 'aiGoAgain' : 'aiGo', 'aiGoSub');
    const talk = this.api.talk?.(), any = homeAis(this.api.hass())[0], eye = homeAis(this.api.hass()).find((a) => a.sees);
    if (home && talk) {
      const b = make('button', 'owg-way owg-act'), text = make('span');
      b.type = 'button';
      b.dataset.aiGo = 'talk';
      text.append(make('b', '', t('aiGoTalk')), make('small', '', t('aiGoTalkSub')));
      b.append(icon('chat', 20), text, icon('chevron', 15));
      b.addEventListener('click', () => talk());
      this.body.append(b);
    }
    const how = make('p', '', eye ? t('aiReady').replace('{name}', eye.name) : t('aiHow'));
    how.style.margin = '12px 0 14px';
    this.body.append(how);
    // Ce qui part de la maison se dit, sans attendre qu'on le demande.
    if (any && talk) { const sent = make('p', '', t('aiSent').replace('{name}', any.name)); sent.style.margin = '0 0 14px'; this.body.append(sent); }
  }

  /** Tout ce qu'on peut lui demander, avec les appareils de cette maison. Une phrase touchée attend dans « Parler ». */
  private asks() {
    const hass = this.api.hass(), talk = this.api.hasHome() ? this.api.talk?.() : null;
    if (!hass || !talk) return;
    const ready = homeAis(hass).length > 0, box = make('div', 'owg-sec');
    this.body.append(make('h3', '', t('askTitle')));
    for (const a of asksFor(hass.states)) {
      const b = make('button', 'owg-way owg-ask'), text = make('span');
      b.type = 'button';
      b.dataset.ask = a.title;
      text.append(make('b', '', t(a.title)), make('small', '', t(a.phrase)));
      b.append(text, icon('chevron', 15));
      b.addEventListener('click', () => { if (ready) talk(t(a.phrase)); else this.show('key'); });
      box.append(b);
    }
    this.body.append(box, make('p', 'owg-note', t(ready ? 'askTap' : 'askNeeds')));
  }

  /** Une IA à choisir : son logo, son nom, ce qu'il faut savoir. */
  private pick(name: string, sub: string) {
    const b = make('button'), text = make('span', '', name);
    b.type = 'button';
    text.append(make('small', '', sub));
    b.append(brand(name, 22) ?? '', text);
    return b;
  }

  private button(label: string, name: string | null, run: () => void, main = false) {
    const b = make('button', `owg-b${main ? ' owg-main' : ''}`);
    b.type = 'button';
    if (name) b.append(icon(name, 15));
    b.append(document.createTextNode(label));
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
    a.append(brand(label) ?? '', document.createTextNode(label), icon('chevron', 14));
    return a;
  }
}
