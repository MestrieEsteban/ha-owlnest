/**
 * ai/shots.ts — les images du guide : ce qu'on verra à l'écran, à chaque étape.
 *
 * Dessinées en SVG plutôt que photographiées : elles parlent la langue de la
 * carte, restent nettes partout et ne pèsent que quelques lignes. Ce sont des
 * schémas, pas des copies : un site qui change d'allure ne les périme pas.
 */

import { t } from '../i18n';
import { ICONS } from '../ui/icons';

export type Shot = 'photo' | 'send' | 'paste' | 'reach' | 'door' | 'join' | 'talk' | 'token' | 'term' | 'key' | 'add' | 'done';

const SKY = '#38bdf8', INK = '#e2e8f0', DIM = '#94a3b8', PANE = '#16223a', EDGE = '#33435f', GOOD = '#4ade80';

const safe = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Une phrase trop longue pour sa place se termine par « … ». */
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

const text = (x: number, y: number, s: string, size = 10, fill = INK, extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${safe(s)}</text>`;
const mono = 'font-family="ui-monospace,Consolas,monospace"';
const mid = 'text-anchor="middle" font-weight="700"';
const box = (x: number, y: number, w: number, h: number, fill = PANE, edge = EDGE, r = 8) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${edge}"/>`;
const lines = (x: number, y: number, ...w: number[]) => w.map((n, i) => `<rect x="${x}" y="${y + i * 8}" width="${n}" height="3.5" rx="1.75" fill="#475a7a"/>`).join('');
const glyph = (name: string, x: number, y: number, size: number, color = INK) =>
  `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" color="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ''}</g>`;
const button = (x: number, y: number, w: number, label: string) =>
  `${box(x, y, w, 20, '#0ea5e9', SKY, 6)}${text(x + w / 2, y + 13.5, cut(label, Math.floor(w / 5.4)), 9.5, '#fff', mid)}`;
const cursor = (x: number, y: number) => `<path transform="translate(${x} ${y}) scale(.8)" d="M0 0l15 7-6.5 2L6 16z" fill="#fff" stroke="#0b1220" stroke-width="1.6" stroke-linejoin="round"/>`;
const arrow = (x: number, y: number) => `<path d="M${x} ${y}h22m-7-6l7 6-7 6" fill="none" stroke="${SKY}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
const tick = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="8" fill="rgba(74,222,128,.2)"/>${glyph('check', x - 6, y - 6, 12, GOOD)}`;

/** Une feuille avec un plan dessus. */
const sheet = (x: number, y: number, s = 1) => `<g transform="translate(${x} ${y}) scale(${s}) rotate(-4)"><rect width="62" height="74" rx="3" fill="#f8fafc"/>
  <path d="M10 14h42v46H10zM10 38h24M34 14v14M34 38v22" fill="none" stroke="#1e293b" stroke-width="2.4"/><path d="M34 28a10 10 0 0 1 10 10" fill="none" stroke="#94a3b8"/></g>`;
/** La maison en 3D. */
const house = (x: number, y: number, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})" stroke-linejoin="round">
  <path d="M45 4L88 26 45 48 2 26z" fill="#c9a678"/><path d="M2 26V6L45-16V4zM45-16L88 6v20L45 4z" fill="#e8edf5"/><path d="M45-16L88 6v20L45 4z" fill="#cdd7e6"/>
  <path d="M13 16.500V6l14-7v10.500z" fill="#7dd3fc"/><path d="M58 11V-1l13 6.700V17.500z" fill="#7dd3fc"/>
  <path d="M24 15l21 11" stroke="#f8fafc" stroke-width="5"/><path d="M50 30l14-7 10 5-14 7z" fill="${SKY}"/></g>`;
/** Une fenêtre, son titre et ce qu'elle contient. */
const pane = (x: number, y: number, w: number, h: number, title: string, inner: string) =>
  `${box(x, y, w, h)}${text(x + 10, y + 16, cut(title, Math.floor((w - 16) / 5.4)), 10, INK, 'font-weight="700"')}<path d="M${x} ${y + 24}h${w}" stroke="${EDGE}"/>${inner}`;

const DRAW: Record<Shot, () => string> = {
  photo: () => `${sheet(34, 28)}${arrow(116, 66)}<rect x="158" y="18" width="164" height="96" rx="10" fill="${PANE}" stroke="${SKY}" stroke-width="1.6" stroke-dasharray="6 5"/>
    ${glyph('camera', 226, 34, 28, SKY)}${text(240, 86, t('aiShotPhoto'), 10.5, INK, mid)}${cursor(268, 92)}`,
  send: () => `${button(16, 54, 74, t('magicRelayCopy'))}${cursor(74, 68)}${arrow(102, 64)}
    ${pane(140, 10, 184, 112, t('aiShotChat'), `${box(214, 40, 100, 44, '#1d4ed8', '#3b82f6')}${sheet(220, 47, 0.42)}${lines(252, 50, 50, 42, 52)}${box(150, 92, 78, 20)}${text(160, 105.500, '{ "rooms": …', 9, '#7dd3fc', mono)}`)}`,
  paste: () => `${box(16, 14, 170, 66)}${text(27, 32, '{ "units": "m",', 9.5, '#7dd3fc', mono)}${text(27, 46, '  "rooms": [ … ]', 9.5, '#7dd3fc', mono)}${text(27, 60, '}', 9.5, '#7dd3fc', mono)}
    ${button(16, 92, 170, t('magicGo'))}${cursor(170, 103)}${arrow(200, 66)}${house(236, 58)}`,
  reach: () => `${house(18, 62, 0.95)}<path d="M112 66h100" stroke="${SKY}" stroke-width="2" stroke-dasharray="5 5"/>${box(130, 55, 64, 22, '#0b1220', SKY, 11)}${glyph('lock', 137, 60, 11, SKY)}${text(151, 69.500, 'https', 10, INK, 'font-weight="700"')}
    <circle cx="246" cy="66" r="30" fill="${PANE}" stroke="${EDGE}"/><path d="M216 66h60M246 36c-20 18-20 42 0 60M246 36c20 18 20 42 0 60" fill="none" stroke="${SKY}" stroke-width="1.6"/>${text(306, 70, t('tabAi'), 13, INK, mid)}`,
  door: () => pane(50, 10, 240, 112, 'Model Context Protocol Server', `${glyph('plug', 64, 46, 18, DIM)}${text(92, 59, 'Assist', 11)}${tick(268, 55)}<path d="M62 74h216" stroke="${EDGE}"/>
    <rect x="58" y="80" width="224" height="32" rx="7" fill="rgba(56,189,248,.14)" stroke="${SKY}"/>${glyph('home', 64, 87, 18, SKY)}${text(92, 100, 'Owlnest', 11, '#fff', 'font-weight="700"')}${tick(268, 96)}`),
  join: () => pane(40, 10, 260, 112, t('aiShotJoin'), `${text(52, 48, t('aiShotUrl'), 9, DIM)}${box(52, 54, 236, 24, '#0b1220', SKY, 6)}${text(62, 69.500, 'https://…/api/mcp', 10.5, INK, mono)}${button(208, 90, 80, t('aiShotAdd'))}${cursor(270, 102)}`),
  talk: () => `${pane(16, 10, 184, 112, t('aiShotChat'), `${box(72, 40, 118, 50, '#1d4ed8', '#3b82f6')}${sheet(79, 48, 0.46)}${text(116, 60, t('aiShotSay1'), 9.500, '#fff')}${text(116, 73, t('aiShotSay2'), 9.500, '#fff')}${lines(28, 100, 92, 64)}`)}${arrow(208, 66)}${house(240, 60, 0.95)}`,
  token: () => pane(40, 10, 260, 112, t('aiShotToken'), `${lines(52, 44, 190, 150)}${button(52, 72, 104, t('aiShotTokenNew'))}${cursor(136, 86)}${glyph('key', 192, 66, 34, '#fbbf24')}${text(52, 111, 'eyJhbGciOi…', 9.5, DIM, mono)}`),
  term: () => `${box(26, 10, 288, 112, '#05080f')}<circle cx="40" cy="22" r="3.500" fill="#f87171"/><circle cx="52" cy="22" r="3.500" fill="#fbbf24"/><circle cx="64" cy="22" r="3.500" fill="${GOOD}"/>
    ${text(40, 52, '>', 11, SKY, mono)}${text(52, 52, 'mcp add homeassistant …', 11, INK, mono)}${tick(48, 74)}${text(62, 78, t('aiShotTermOk'), 10.5, GOOD, mono)}${text(40, 104, '> _', 11, SKY, mono)}`,
  key: () => pane(40, 10, 260, 112, t('aiShotKey'), `${glyph('key', 54, 46, 28, '#fbbf24')}${box(92, 48, 130, 24, '#0b1220', EDGE, 6)}${text(102, 63.500, 'sk-••••••••••', 10.5, INK, mono)}${button(230, 50, 60, t('magicRelayCopy'))}${cursor(270, 62)}${lines(54, 90, 200, 150)}`),
  add: () => pane(40, 10, 260, 112, 'Home Assistant', `${text(52, 48, t('aiShotKeyField'), 9, DIM)}${box(52, 54, 236, 24, '#0b1220', SKY, 6)}${text(62, 69.500, '•••••••••••••', 10.5, INK, mono)}${button(208, 90, 80, t('aiShotAdd'))}${cursor(270, 102)}`),
  done: () => `${sheet(40, 28)}${arrow(122, 66)}<circle cx="180" cy="66" r="21" fill="rgba(56,189,248,.16)" stroke="${SKY}"/>${glyph('wand', 168, 54, 24, SKY)}${arrow(212, 66)}${house(244, 60, 0.92)}`,
};

/** L'image d'une étape, prête à poser. Elle illustre le texte à côté : un lecteur d'écran la passe. */
export function shot(name: Shot): string {
  return `<svg viewBox="0 0 340 132" width="100%" aria-hidden="true" style="display:block" font-family="inherit">${DRAW[name]()}</svg>`;
}
