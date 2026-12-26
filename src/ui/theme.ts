/**
 * L'habillage de la carte : quatre thèmes, une couleur d'accent, et la
 * disposition des modules. Le tout est rangé dans les réglages de la scène
 * (`settings.ui`), donc suit la carte d'un appareil à l'autre.
 *
 * Les couleurs passent par des variables CSS posées sur le calque de la carte :
 * changer de thème ne reconstruit rien, la feuille de styles suit.
 */

import { clampPinOpacity } from '../pin-look';

export type Skin = 'night' | 'paper' | 'glass' | 'ha';
export const SKINS: Skin[] = ['night', 'paper', 'glass', 'ha'];

/** `auto` : la couleur du thème choisi (celle de Home Assistant pour le thème HA). */
export const ACCENTS = ['auto', '#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa'] as const;
export type Accent = typeof ACCENTS[number] | string;

/** Les six emplacements de la carte. */
export type Slot = 'tl' | 'tc' | 'tr' | 'bl' | 'bc' | 'br';
export const SLOTS: Slot[] = ['tl', 'tc', 'tr', 'bl', 'bc', 'br'];

/** Les modules qu'on peut placer. La barre d'outils ne se cache pas. */
// Les vues enregistrées vivent dans la barre des pièces : un seul endroit
// pour aller quelque part dans la maison.
export type ModuleId = 'rooms' | 'status' | 'dock';
export const MODULES: ModuleId[] = ['rooms', 'status', 'dock'];

export interface UiPrefs {
  skin: Skin;
  accent: Accent;
  slots: Record<ModuleId, Slot>;
  /** Modules affichés (la barre d'outils l'est toujours) ; `views` : les vues enregistrées dans la barre des pièces. */
  show: { rooms: boolean; views: boolean; status: boolean; names: boolean };
  /** Les outils s'effacent quand on ne touche pas la carte. */
  autohide: boolean;
  /**
   * Pastilles. `throughWalls` absent ou vrai : elles restent lisibles à travers
   * la maison (comportement d'origine). `opacity` 1 : disque opaque.
   */
  pins: { throughWalls: boolean; opacity: number };
  /** Mode veille : après combien de minutes sans y toucher (0 : jamais), et le détecteur qui réveille la carte. */
  idle: { after: number; wake: string | null };
}

export const DEFAULT_UI: UiPrefs = {
  skin: 'night',
  accent: 'auto',
  slots: { rooms: 'tl', status: 'tr', dock: 'br' },
  show: { rooms: true, views: true, status: true, names: false },
  autohide: true,
  pins: { throughWalls: true, opacity: 1 },
  idle: { after: 0, wake: null },
};

/** Les attentes proposées avant la veille, en minutes. */
export const IDLE_STEPS = [0, 1, 5, 15];

/** Les préférences enregistrées, complétées par les valeurs par défaut. */
export function uiPrefs(saved?: Partial<UiPrefs> | null): UiPrefs {
  const s = saved ?? {};
  // Seuls les modules d'aujourd'hui : une place enregistrée pour l'ancien module Vues est oubliée.
  const placed = (s.slots ?? {}) as Partial<Record<ModuleId, Slot>>;
  const slots = { ...DEFAULT_UI.slots };
  for (const k of MODULES) if (placed[k] && SLOTS.includes(placed[k]!)) slots[k] = placed[k]!;
  return {
    skin: SKINS.includes(s.skin as Skin) ? (s.skin as Skin) : DEFAULT_UI.skin,
    accent: typeof s.accent === 'string' && s.accent ? s.accent : DEFAULT_UI.accent,
    slots,
    show: { ...DEFAULT_UI.show, ...(s.show ?? {}) },
    autohide: s.autohide ?? DEFAULT_UI.autohide,
    pins: {
      throughWalls: s.pins?.throughWalls !== false,
      opacity: typeof s.pins?.opacity === 'number' ? clampPinOpacity(s.pins.opacity) : DEFAULT_UI.pins.opacity,
    },
    idle: {
      after: typeof s.idle?.after === 'number' && s.idle.after >= 0 ? Math.min(s.idle.after, 240) : 0,
      wake: typeof s.idle?.wake === 'string' && s.idle.wake ? s.idle.wake : null,
    },
  };
}

interface Palette {
  chrome: string; chrome2: string; line: string; text: string; muted: string;
  acc: string; blur: string; shadow: string;
}

const PALETTES: Record<Skin, Palette> = {
  night: {
    chrome: 'rgba(11,18,32,0.94)', chrome2: '#16213a', line: 'rgba(255,255,255,0.09)',
    text: '#e2e8f0', muted: '#94a3b8', acc: '#38bdf8', blur: 'blur(10px)', shadow: '0 8px 24px rgba(0,0,0,0.35)',
  },
  paper: {
    chrome: 'rgba(251,250,247,0.97)', chrome2: '#efece5', line: 'rgba(31,41,51,0.1)',
    text: '#1f2933', muted: '#6b7280', acc: '#0284c7', blur: 'none', shadow: '0 6px 20px rgba(31,41,51,0.18)',
  },
  glass: {
    chrome: 'rgba(10,16,30,0.42)', chrome2: 'rgba(255,255,255,0.12)', line: 'rgba(255,255,255,0.16)',
    text: '#f8fafc', muted: '#cbd5e1', acc: '#7dd3fc', blur: 'blur(14px) saturate(1.3)', shadow: '0 8px 24px rgba(0,0,0,0.25)',
  },
  ha: {
    chrome: 'var(--ha-card-background, var(--card-background-color, #ffffff))',
    chrome2: 'var(--secondary-background-color, #f2f4f7)',
    line: 'var(--divider-color, rgba(0,0,0,0.12))',
    text: 'var(--primary-text-color, #212121)',
    muted: 'var(--secondary-text-color, #727272)',
    acc: 'var(--primary-color, #03a9f4)', blur: 'none', shadow: '0 2px 8px rgba(0,0,0,0.16)',
  },
};

/** Lisible sur l'accent : sombre sur les couleurs claires, blanc sinon. */
function inkOn(accent: string): string {
  return accent === '#fbbf24' || accent === '#34d399' ? '#0b1220' : '#ffffff';
}

/** Les variables d'un thème, à poser sur un élément. */
export function applyTheme(el: HTMLElement, skin: Skin, accent: Accent) {
  const p = PALETTES[skin];
  const acc = accent === 'auto' ? p.acc : accent;
  const vars: Record<string, string> = {
    '--ow-chrome': p.chrome, '--ow-chrome2': p.chrome2, '--ow-line': p.line, '--ow-text': p.text,
    '--ow-muted': p.muted, '--ow-acc': acc, '--ow-acc-ink': accent === 'auto' ? '#ffffff' : inkOn(acc),
    '--ow-blur': p.blur, '--ow-shadow': p.shadow,
  };
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  el.dataset.owSkin = skin;
}

/** L'éditeur garde l'habillage sombre de l'éditeur de plan, quel que soit le thème. */
export const EDITOR_VARS = [
  '--ow-chrome:#0b1220', '--ow-chrome2:#111a2e', '--ow-line:rgba(255,255,255,0.08)', '--ow-text:#e2e8f0',
  '--ow-muted:#94a3b8', '--ow-acc:#0ea5e9', '--ow-acc-ink:#ffffff', '--ow-blur:none', '--ow-shadow:0 10px 30px rgba(0,0,0,0.4)',
].join(';');

export const FONT = 'var(--primary-font-family, Inter, system-ui, sans-serif)';

/**
 * La feuille de styles commune, posée une fois dans la carte. Préfixe `ow-`
 * partout : la carte vit dans la page de Home Assistant.
 */
export const STYLES = `
.ow-ui { font-family: ${FONT}; color: var(--ow-text); -webkit-tap-highlight-color: transparent; }
.ow-ui *, .ow-ui *::before, .ow-ui *::after { box-sizing: border-box; }
.ow-ui button { font-family: inherit; }
.ow-ui button:focus-visible, .ow-ui input:focus-visible, .ow-ui select:focus-visible { outline: 2px solid var(--ow-acc); outline-offset: 2px; }
.ow-surface { background: var(--ow-chrome); border: 1px solid var(--ow-line); border-radius: 14px; box-shadow: var(--ow-shadow);
  backdrop-filter: var(--ow-blur); -webkit-backdrop-filter: var(--ow-blur); color: var(--ow-text); }

/* La carte s'adapte à sa largeur : deux modules face à face se partagent la ligne. */
.ow-ui { container-type: inline-size; }
.ow-ui:has(> .ow-slot[data-slot="tr"]:not(:empty)) > .ow-slot[data-slot="tl"],
.ow-ui:has(> .ow-slot[data-slot="tl"]:not(:empty)) > .ow-slot[data-slot="tr"] { max-width: calc(62% - 18px); }
.ow-ui:has(> .ow-slot[data-slot="br"]:not(:empty)) > .ow-slot[data-slot="bl"],
.ow-ui:has(> .ow-slot[data-slot="bl"]:not(:empty)) > .ow-slot[data-slot="br"] { max-width: calc(100% - 24px); }
@container (max-width: 640px) {
  .ow-status .ow-muted { display: none; }
  .ow-ui .ow-status { gap: 6px; padding: 7px 10px; }
  .ow-ui:has(> .ow-slot[data-slot="tr"]:not(:empty)) > .ow-slot[data-slot="tl"] { max-width: calc(100% - 128px); }
  .ow-ui:has(> .ow-slot[data-slot="tl"]:not(:empty)) > .ow-slot[data-slot="tr"] { max-width: 110px; }
  .ow-ui:has(.ow-alert):has(> .ow-slot[data-slot="tr"]:not(:empty)) > .ow-slot[data-slot="tl"] { max-width: calc(100% - 154px); }
  .ow-ui:has(.ow-alert):has(> .ow-slot[data-slot="tl"]:not(:empty)) > .ow-slot[data-slot="tr"] { max-width: 136px; }
  /* Les vues du bas passent au-dessus des coins plutôt que de les chevaucher. */
  /* Préfixé : les règles de base des emplacements viennent plus bas et gagneraient sinon. */
  .ow-ui > .ow-slot[data-slot="bc"] { bottom: 62px; max-width: calc(100% - 24px); }
}

/* Emplacements des modules */
.ow-slot { position: absolute; z-index: 10; display: flex; gap: 8px; pointer-events: none; max-width: calc(100% - 24px); }
.ow-slot > * { pointer-events: auto; }
.ow-slot[data-slot="tl"] { top: 12px; left: 12px; flex-direction: column; align-items: flex-start; }
.ow-slot[data-slot="tr"] { top: 12px; right: 12px; flex-direction: column; align-items: flex-end; }
.ow-slot[data-slot="bl"] { bottom: 12px; left: 12px; flex-direction: column-reverse; align-items: flex-start; }
.ow-slot[data-slot="br"] { bottom: 12px; right: 12px; flex-direction: column-reverse; align-items: flex-end; }
.ow-slot[data-slot="tc"] { top: 12px; left: 50%; transform: translateX(-50%); flex-direction: column; align-items: center; }
.ow-slot[data-slot="bc"] { bottom: 12px; left: 50%; transform: translateX(-50%); flex-direction: column-reverse; align-items: center; }
.ow-fade { transition: opacity .25s ease; }
.ow-fade.ow-hidden { opacity: 0; pointer-events: none !important; }
.ow-fade.ow-hidden * { pointer-events: none !important; }

/* Barre d'outils */
.ow-dock { display: flex; align-items: center; gap: 2px; padding: 4px; }
.ow-ib { position: relative; width: 36px; height: 36px; border-radius: 10px; border: none; background: transparent; color: var(--ow-text);
  display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; font-size: 16px; line-height: 1; }
.ow-db { flex-direction: column; gap: 2px; width: auto; min-width: 54px; height: 46px; padding: 0 6px; }
.ow-db small { font: 600 10.5px/1.1 ${FONT}; color: var(--ow-muted); white-space: nowrap; }
.ow-db.ow-on small { color: inherit; }
.ow-ib:hover { background: var(--ow-chrome2); }
.ow-ib.ow-on { background: var(--ow-acc); color: var(--ow-acc-ink); }
.ow-ib.ow-alert { box-shadow: inset 0 0 0 2px #ef4444; }
.ow-sepv { width: 1px; align-self: stretch; margin: 6px 3px; background: var(--ow-line); }

/* Vues enregistrées */
.ow-chip { font: 600 12px ${FONT}; padding: 6px 11px; border-radius: 999px; border: none; background: transparent; color: var(--ow-muted);
  cursor: pointer; white-space: nowrap; transition: background .15s, color .15s; }
.ow-chip:hover { color: var(--ow-text); background: var(--ow-chrome2); }
.ow-chip.ow-on { background: var(--ow-acc); color: var(--ow-acc-ink); }
.ow-chip i { font-style: normal; display: inline-flex; align-items: center; gap: 2px; margin-left: 6px; padding: 1px 6px; border-radius: 999px;
  background: #fbbf24; color: #3b2a05; font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums; }
.ow-chip small { font-size: 11px; font-weight: 600; margin-left: 6px; opacity: .75; font-variant-numeric: tabular-nums; }
.ow-roompanel { width: min(290px, calc(100vw - 24px)); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.ow-rp-h { display: flex; align-items: center; gap: 8px; padding: 2px 4px 4px; }
.ow-rp-h b { font-size: 14px; }
.ow-rp-temp { display: inline-flex; align-items: center; gap: 3px; font-size: 12.5px; color: var(--ow-muted); font-variant-numeric: tabular-nums; }
.ow-rp-list { display: flex; flex-direction: column; gap: 2px; max-height: 260px; overflow-y: auto; }
.ow-rp-row { display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 6px; border: none; border-radius: 10px; background: transparent;
  color: var(--ow-text); font: inherit; text-align: left; cursor: pointer; }
.ow-rp-row:hover { background: var(--ow-chrome2); }
.ow-rp-tile { width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; flex-shrink: 0;
  background: color-mix(in srgb, var(--tint, #64748b) 17%, var(--ow-chrome2)); color: var(--tint, var(--ow-muted)); }
.ow-rp-tile.ow-on { background: var(--tint, #fbbf24); color: #17120a; }
.ow-rp-nm { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.ow-rp-nm b { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ow-rp-nm span { font-size: 11.5px; color: var(--ow-muted); }
.ow-rp-empty { font-size: 12.5px; color: var(--ow-muted); padding: 6px 4px; line-height: 1.45; }
.ow-rooms { display: flex; align-items: center; padding: 4px; max-width: min(620px, 100%); min-width: 0; }
.ow-rooms-track { display: flex; gap: 2px; min-width: 0; overflow-x: auto; scrollbar-width: none; cursor: grab;
  user-select: none; -webkit-user-select: none; }
.ow-rooms-track::-webkit-scrollbar { display: none; }
.ow-rooms-track.ow-dragging, .ow-rooms-track.ow-dragging * { cursor: grabbing; }
.ow-floors { display: flex; gap: 2px; padding-right: 4px; margin-right: 4px; border-right: 1px solid var(--ow-line); flex: none; }
.ow-rooms-track { --fl: 0px; --fr: 0px;
  -webkit-mask-image: linear-gradient(to right, transparent, #000 var(--fl), #000 calc(100% - var(--fr)), transparent);
  mask-image: linear-gradient(to right, transparent, #000 var(--fl), #000 calc(100% - var(--fr)), transparent); }
.ow-rooms-track.ow-more { --fr: 36px; }
.ow-rooms-track.ow-less { --fl: 28px; }
.ow-floor.ow-on { background: var(--ow-text); color: var(--ow-chrome); }
.ow-rooms .ow-sep { flex: none; width: 1px; margin: 4px 3px; background: var(--ow-line); }
.ow-chip.ow-view { display: inline-flex; align-items: center; gap: 5px; }
.ow-chip.ow-view svg { flex: none; opacity: .7; }
.ow-chip.ow-view.ow-on svg { opacity: 1; }

/* État */
.ow-status { display: flex; align-items: center; gap: 10px; padding: 7px 12px; font-size: 12px; white-space: nowrap; }
.ow-status b { font-size: 14px; font-variant-numeric: tabular-nums; }
.ow-status .ow-muted { color: var(--ow-muted); }
.ow-status .ow-sep { width: 1px; height: 16px; background: var(--ow-line); }

/* Menus et bulles */
.ow-menu { position: absolute; z-index: 60; padding: 6px; min-width: 230px; display: flex; flex-direction: column; gap: 2px; pointer-events: auto; }
.ow-menu-title { font-size: 10.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--ow-muted); padding: 4px 8px 6px; }
.ow-menu-item { display: flex; gap: 10px; align-items: center; text-align: left; padding: 8px 10px; border: none; border-radius: 9px;
  background: transparent; color: var(--ow-text); font: inherit; cursor: pointer; }
.ow-menu-item:hover { background: var(--ow-chrome2); }
.ow-menu-item.ow-on { background: color-mix(in srgb, var(--ow-acc) 18%, transparent); }
.ow-menu-item strong { display: block; font-size: 13px; }
.ow-menu-item small { display: block; color: var(--ow-muted); font-size: 11px; line-height: 1.3; }
.ow-toast { position: absolute; top: calc(var(--ow-bar-h, 0px) + 12px); left: calc(50% - var(--ow-dock, 0px) / 2); transform: translateX(-50%); z-index: 200; padding: 7px 16px; border-radius: 999px;
  font: 600 12px ${FONT}; color: #fff; pointer-events: none; transition: opacity .3s ease; backdrop-filter: blur(8px); white-space: nowrap; }
.ow-pill { position: absolute; left: 50%; transform: translateX(-50%); z-index: 40; display: flex; align-items: center; gap: 10px;
  padding: 6px 6px 6px 14px; border-radius: 999px; font-size: 12.5px; pointer-events: auto; max-width: calc(100% - 24px); }
.ow-pill span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Une bulle qui porte aussi .ow-ui ne doit pas être un conteneur : sa largeur
   viendrait plus de son contenu (22 px, texte écrasé). */
.ow-ui.ow-pill { container-type: normal; }
/* Allégé : sans flou, un fond plus couvrant pour rester lisible sur la 3D. */
.ow-ui.ow-lite .ow-surface, .ow-ui.ow-lite .ow-pill, .ow-ui.ow-lite .ow-toast { -webkit-backdrop-filter: none; backdrop-filter: none; }
.ow-ui.ow-lite .ow-surface { background: color-mix(in srgb, var(--ow-chrome) 88%, #0b1220); }
/* Rangée dans un emplacement, la bulle prend la largeur de l'emplacement : un
   max-width en % se calculerait sur sa propre largeur et rognerait le texte. */
.ow-slot > .ow-pill { max-width: none; }

/* Explorer : les autres façons de regarder sa maison */
.ow-explore { width: min(330px, calc(100% - 24px)); max-height: calc(100% - 80px); overflow-y: auto; }
.ow-explore-tile { flex: none; width: 36px; height: 36px; border-radius: 11px; display: grid; place-items: center; color: var(--ow-text); background: color-mix(in srgb, var(--tint, #64748b) 17%, var(--ow-chrome2)); }
/* Une couleur par famille (voir hues.ts), adoucie vers le texte pour rester lisible sur les thèmes clairs. */
.ow-hue svg { color: color-mix(in srgb, var(--tint) 82%, var(--ow-text)); }
.ow-hue.ow-on:not(.ow-menu-item) svg { color: inherit; }

/* La barre d'un mode (revoir la journée, visiter…) : tout le bas de la carte */
.ow-mode { position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 30; margin: 0 auto; max-width: 980px; pointer-events: auto;
  animation: ow-mode-in .28s cubic-bezier(.2,.8,.2,1); }
@keyframes ow-mode-in { from { opacity: 0; transform: translateY(14px); } }
@media (prefers-reduced-motion: reduce) { .ow-mode { animation: none; } }
.ow-replay { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto auto; align-items: center; gap: 8px 12px; padding: 10px 12px 8px; }
.ow-replay .ow-play { width: 42px; height: 42px; border-radius: 50%; background: var(--ow-acc); color: var(--ow-acc-ink); }
.ow-replay .ow-when { display: flex; flex-direction: column; line-height: 1.15; min-width: 128px; }
.ow-replay .ow-when b { font-size: 24px; font-weight: 800; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.ow-replay .ow-when small { font-size: 11.5px; color: var(--ow-muted); white-space: nowrap; }
.ow-told { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 26px; font-size: 13px; color: var(--ow-muted); }
.ow-told i { flex: none; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 8px; color: var(--ink);
  background: color-mix(in srgb, var(--ink) 20%, transparent); }
.ow-told span { color: var(--ow-text); font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ow-told small { font-size: 12px; white-space: nowrap; }
.ow-tools { display: flex; align-items: center; gap: 8px; }
.ow-day { display: flex; align-items: center; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
.ow-day span { min-width: 96px; text-align: center; }
.ow-day .ow-ib { width: 30px; height: 30px; }
.ow-day .ow-ib:disabled { opacity: .3; cursor: default; }
.ow-len button { padding: 6px 9px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ow-rec { color: #fff !important; background: #ef4444 !important; animation: ow-rec 1.2s ease-in-out infinite; }
@keyframes ow-rec { 50% { opacity: .55; } }
.ow-strip { grid-column: 1 / -1; display: block; width: 100%; height: 50px; cursor: pointer; touch-action: none; border-radius: 9px; }
.ow-busy .ow-strip { animation: ow-rec 1.2s ease-in-out infinite; }
/* Ce qui vient n'a pas la couleur de ce qui est passé. */
.ow-replay.ow-ahead { --ow-acc: #a5b4fc; --ow-acc-ink: #11163a; }
.ow-told small { flex: 0 8 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
@container (max-width: 760px) {
  .ow-replay { grid-template-columns: auto minmax(0, 1fr) auto; }
  .ow-replay .ow-told { grid-column: 1 / -1; grid-row: 3; }
  .ow-replay .ow-tools { grid-column: 1 / -1; grid-row: 4; justify-content: space-between; }
  .ow-replay .ow-strip { grid-row: 2; }
}

/* Visiter à pied */
.ow-visit { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px 14px; padding: 10px 12px 10px 10px; max-width: 700px; }
.ow-north { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.ow-north svg { flex: none; width: 132px; height: 132px; cursor: grab; touch-action: none; border-radius: 50%; outline-offset: 2px; }
.ow-north svg:active { cursor: grabbing; }
.ow-north svg:focus-visible { outline: 2px solid var(--ow-acc, #38bdf8); }
.ow-north > div { flex: 1 1 130px; min-width: 0; font-size: 12px; line-height: 1.45; color: var(--ow-muted, #94a3b8); }
.ow-north b { display: block; margin-bottom: 4px; font-size: 13px; color: var(--ow-text, #e2e8f0); }
.ow-north-ring { fill: rgba(148, 163, 184, 0.1); stroke: rgba(148, 163, 184, 0.35); stroke-width: 1; }
.ow-north-home { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; opacity: 0.85; }
.ow-north-tick { stroke: currentColor; stroke-width: 1; opacity: 0.45; }
.ow-north-tip { fill: #f87171; }
.ow-north-letter { font: 600 11px system-ui, sans-serif; fill: currentColor; }
.ow-north-n { font-weight: 800; font-size: 13px; fill: #f87171; }
.ow-north-sun circle { fill: #fbbf24; stroke: rgba(15, 23, 42, 0.6); stroke-width: 1; }
.ow-north-sun line { stroke: #fbbf24; stroke-width: 1.6; stroke-dasharray: 2 3; stroke-linecap: round; opacity: 0.8; }
.ow-minimap { display: block; width: 132px; height: 84px; border-radius: 10px; background: var(--ow-chrome2); cursor: pointer; }
.ow-where { display: flex; flex-direction: column; gap: 2px; min-width: 0; line-height: 1.2; }
.ow-where b { font-size: 21px; font-weight: 800; letter-spacing: -.02em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ow-where small { font-size: 12.5px; line-height: 1.35; color: var(--ow-muted); }
.ow-visit.ow-hidden { opacity: 0; pointer-events: none; transition: opacity .3s; }
.ow-shade { position: absolute; inset: 0; z-index: 20; background: #050810; opacity: 0; pointer-events: none; }
@container (max-width: 560px) {
  .ow-visit { grid-template-columns: auto minmax(0, 1fr); }
  .ow-visit .ow-tools { grid-column: 1 / -1; }
  .ow-visit .ow-tools .ow-btn { flex: 1; }
  .ow-minimap { width: 112px; height: 72px; }
}

/* Automatisations : des arcs entre les pastilles */
.ow-arcs { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 5; }
.ow-sky { position: absolute; top: 60px; left: 12px; right: 12px; z-index: 28; display: flex; justify-content: center; gap: 10px; pointer-events: none; }
.ow-sky-badge { pointer-events: auto; display: inline-flex; align-items: center; gap: 7px; height: 36px; padding: 0 13px 0 10px; border-radius: 18px; font: inherit; font-size: 12.5px;
  font-weight: 600; color: var(--ow-text); cursor: pointer; touch-action: none; }
.ow-sky-badge svg { color: #fbbf24; }
.ow-sky-badge:hover { background: var(--ow-chrome2); }
.ow-sky-badge.ow-on { outline: 2.5px solid var(--ow-acc); }
.ow-autos { display: grid; gap: 10px; padding: 11px 12px 12px 15px; max-width: 760px; }
.ow-autos-head { display: flex; align-items: center; gap: 6px; }
.ow-autos-head > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; line-height: 1.25; }
.ow-autos-head b { font-size: 16.5px; font-weight: 750; letter-spacing: -.01em; }
.ow-autos-head small { font-size: 12.5px; color: var(--ow-muted); }
.ow-autos-row { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin: 0 -12px 0 -15px; padding: 0 12px 0 15px; }
.ow-autos-row::-webkit-scrollbar { display: none; }
.ow-autos-row .ow-chip { flex: none; max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ow-autos-row .ow-dim { opacity: .55; }
.ow-chip i.ow-live { flex: none; display: inline-block; width: 8px; height: 8px; min-width: 0; padding: 0; border-radius: 50%; margin: 0 7px 0 0; background: var(--ow-muted); }
.ow-chip i.ow-live.ow-on { background: #34d399; }
.ow-autos-line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 9px; font-size: 14px; line-height: 1.35; }
.ow-autos-line svg { color: var(--ow-muted); flex: none; }
.ow-autos-tools { display: flex; flex-wrap: wrap; gap: 8px; }
.ow-autos-tools .ow-primary { margin-left: auto; }
.ow-autos-switch { display: inline-flex; align-items: center; gap: 9px; padding: 0 10px 0 0; font-size: 13.5px; font-weight: 600; cursor: pointer; }
.ow-autos-ideas { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 8px; max-height: min(250px, 38vh); overflow-y: auto; }
.ow-idea { display: flex; flex-direction: column; gap: 4px; padding: 11px 13px; border: 0; border-radius: 13px; background: var(--ow-chrome2); color: var(--ow-text); font: inherit; text-align: left; cursor: pointer; }
.ow-idea:hover, .ow-idea:focus-visible { outline: 2px solid var(--ow-acc); }
.ow-idea strong { font-size: 13.5px; font-weight: 700; }
.ow-idea small { font-size: 12px; line-height: 1.4; color: var(--ow-muted); }
.ow-phrase { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 7px; font-size: 15px; line-height: 1.3; }
.ow-phrase b { font-weight: 700; }
.ow-pick { font: inherit; font-weight: 600; color: var(--ow-text); background: var(--ow-chrome2); border: 1px solid var(--ow-line); border-radius: 10px; min-height: 36px; padding: 4px 9px; cursor: pointer; max-width: 100%; field-sizing: content; }
.ow-phrase .ow-comma { margin-left: -5px; }
.ow-pick option { color: #0f172a; background: #fff; }
input.ow-pick { width: 92px; cursor: text; }
.ow-pick:focus-visible { outline: 2px solid var(--ow-acc); }
@container (max-width: 560px) {
  .ow-sky { gap: 6px; }
  .ow-sky-badge { flex: 1; flex-direction: column; justify-content: center; gap: 2px; height: 48px; padding: 0 4px; border-radius: 14px; font-size: 10.5px; line-height: 1.05; text-align: center; }
  .ow-autos-ideas { grid-template-columns: 1fr; max-height: 34vh; }
}

/* Voir l'invisible : une brume de couleur par pièce, et la courbe des 24 h */
.ow-layers { display: grid; grid-template-columns: minmax(0, 1fr); gap: 9px; padding: 10px 12px 11px; max-width: 820px; }
.ow-layers-head { display: flex; align-items: center; gap: 6px; }
.ow-layers-row { flex: 1; min-width: 0; display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; }
.ow-layers-row::-webkit-scrollbar { display: none; }
.ow-layers-row .ow-chip { flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 34px; }
.ow-layers-curve { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 10px; }
.ow-layers .ow-play { width: 40px; height: 40px; border-radius: 50%; background: var(--ow-acc); color: var(--ow-acc-ink); }
.ow-curve { display: block; width: 100%; height: 74px; cursor: ew-resize; touch-action: none; border-radius: 8px; }
.ow-curve:focus-visible { outline: 2px solid var(--ow-acc); outline-offset: 2px; }
.ow-layers-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px 16px; }
.ow-layers-foot > div:first-child { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ow-layers-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; font-size: 13.5px; line-height: 1.3; }
.ow-layers-line b { font-size: 15.5px; font-weight: 750; font-variant-numeric: tabular-nums; }
.ow-layers-foot small { font-size: 12px; line-height: 1.35; color: var(--ow-muted); }
.ow-legend { flex: none; display: flex; align-items: center; gap: 7px; font-size: 11px; color: var(--ow-muted); font-variant-numeric: tabular-nums; }
.ow-legend span { display: inline-flex; align-items: center; gap: 5px; margin-left: 4px; }
.ow-legend span i { width: 9px; height: 9px; border-radius: 50%; }
.ow-legend-strip { width: 92px; height: 8px; border-radius: 4px; }
/* Le mode veille */
.ow-idle { position: absolute; inset: 0; z-index: 60; opacity: 0; transition: opacity .45s ease; cursor: none; touch-action: none; user-select: none; -webkit-user-select: none;
  background: linear-gradient(to top, rgba(2,6,14,.62), rgba(2,6,14,.14) 40%, transparent 60%), rgba(2,6,14,var(--shade, 0)); }
.ow-idle.ow-on { opacity: 1; transition-duration: 1.6s; }
.ow-idle-face { position: absolute; left: clamp(18px, 4cqw, 56px); bottom: clamp(18px, 4cqw, 48px); right: 18px; display: grid; justify-items: start; gap: 2px; color: #fff; transform: translate(var(--dx, 0), var(--dy, 0)); transition: transform 3s;
  opacity: calc(1 - var(--dark, 0) * .28); text-shadow: 0 1px 14px rgba(2,6,14,.7); }
.ow-idle time { font-size: clamp(64px, 15cqw, 168px); font-weight: 200; line-height: .95; letter-spacing: -.045em; font-variant-numeric: tabular-nums; margin-left: -.04em; }
.ow-idle span { font-size: clamp(16px, 2.3cqw, 26px); font-weight: 500; line-height: 1.35; }
.ow-idle span:first-letter { text-transform: uppercase; }
.ow-idle span:empty { display: none; }
.ow-idle time + span + span { color: rgba(255,255,255,.78); }
.ow-idle .ow-idle-line { display: inline-flex; align-items: center; gap: 9px; margin-top: 10px; padding: 7px 15px 7px 11px; border-radius: 999px; background: rgba(8,14,26,.72); font-size: clamp(14px, 1.7cqw, 19px); font-weight: 600; text-shadow: none; }
.ow-idle-line svg { color: var(--ink); flex: none; }
@media (prefers-reduced-motion: reduce) { .ow-idle, .ow-idle.ow-on, .ow-idle-face { transition: none; } }

/* Les ambiances */
.ow-moods { display: grid; grid-template-columns: minmax(0, 1fr); gap: 9px; padding: 10px 12px 12px; max-width: 860px; }
.ow-moods-row { position: relative; display: flex; align-items: center; gap: 7px; overflow-x: auto; scrollbar-width: none; margin: 0 -12px; padding: 2px 12px; }
.ow-moods-row::-webkit-scrollbar { display: none; }
.ow-moods-yours { display: contents; }
.ow-moods-row small { flex: none; padding-left: 8px; font-size: 11.5px; color: var(--ow-muted); }
.ow-mood { flex: none; display: inline-flex; align-items: center; gap: 9px; min-height: 42px; padding: 5px 15px 5px 6px; border: 1.5px solid var(--ow-line); border-radius: 999px; background: transparent; color: var(--ow-text); font: 600 13px ${FONT}; white-space: nowrap; cursor: pointer; }
.ow-mood svg { margin-left: 6px; color: var(--ow-muted); }
.ow-mood i { width: 29px; height: 29px; border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(255,255,255,.16); }
.ow-mood:hover { background: var(--ow-chrome2); }
.ow-mood.ow-on { border-color: var(--ow-acc); background: var(--ow-chrome2); }
.ow-moods-foot { display: flex; align-items: center; gap: 8px 16px; min-height: 40px; }
.ow-moods-foot [hidden] { display: none; }
.ow-moods-level { display: flex; align-items: center; gap: 9px; color: var(--ow-muted); }
.ow-moods-level input { width: 130px; accent-color: var(--ow-acc); }
.ow-moods-note { flex: 1; min-width: 0; font-size: 12.5px; line-height: 1.35; color: var(--ow-muted); }
.ow-moods-tools { display: flex; align-items: center; gap: 8px; }
.ow-moods-tools .ow-btn { display: inline-flex; align-items: center; gap: 7px; white-space: nowrap; }
.ow-moods-name { width: 190px !important; min-height: 38px; }
@container (max-width: 640px) {
  .ow-moods-foot { flex-wrap: wrap; }
  .ow-moods-level { order: 1; flex: 1; }
  .ow-moods-level input { flex: 1; width: auto; min-width: 60px; }
  .ow-moods-tools { order: 2; margin-left: auto; }
  .ow-moods-note { order: 0; flex-basis: 100%; }
}

/* Imprimer */
.ow-print { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 10px 12px 12px; max-width: 760px; }
.ow-print .ow-chip { flex: none; }
.ow-print .ow-chip small { opacity: .8; }
.ow-print-end { display: flex; align-items: center; gap: 6px; flex: none; }
.ow-print-end .ow-btn { display: inline-flex; align-items: center; gap: 7px; }
.ow-print-cut { flex: none; width: 1px; margin: 7px 5px; background: var(--ow-line); }
.ow-print-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px 16px; flex-wrap: wrap; }
.ow-print-foot .ow-moods-note { flex: 1 1 260px; }
.ow-print-foot .ow-print-no { color: #fca5a5; font-weight: 600; }
.ow-print-foot label { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ow-muted); }
.ow-print-foot select { width: auto; min-height: 38px; }
@container (max-width: 640px) {
  .ow-print .ow-layers-head { flex-wrap: wrap; }
  .ow-print .ow-layers-head .ow-layers-row { flex: 1 1 100%; }
  .ow-print-end { flex: 1; }
  .ow-print-end .ow-primary { flex: 1; justify-content: center; }
}

/* À voir */
.ow-alert { display: inline-flex; align-items: center; gap: 6px; margin: -7px -12px -7px 0; padding: 7px 12px; min-height: 34px; border: 0; border-radius: 0 13px 13px 0; background: transparent; color: var(--ow-text); font: 600 12px ${FONT}; cursor: pointer; }
.ow-alert svg { color: var(--ink); }
.ow-alert:hover { background: var(--ow-chrome2); }
.ow-glance { display: grid; gap: 8px; padding: 11px 12px 12px; max-width: 620px; }
.ow-glance-head { display: flex; align-items: center; justify-content: space-between; min-height: 32px; padding-left: 4px; }
.ow-glance-head b { font-size: 16.5px; font-weight: 750; letter-spacing: -.01em; }
.ow-glance-list { display: grid; gap: 4px; max-height: min(300px, 40vh); overflow-y: auto; }
.ow-notice { display: flex; align-items: center; gap: 6px; border-radius: 12px; padding-right: 6px; }
.ow-notice.ow-on { background: var(--ow-chrome2); }
.ow-notice-go { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 8px; border: 0; border-radius: 12px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.ow-notice-go:hover { background: var(--ow-chrome2); }
.ow-notice-go i { flex: none; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 11px; color: var(--ink); background: color-mix(in srgb, var(--ink) 19%, transparent); }
.ow-notice-go span { min-width: 0; display: grid; gap: 1px; line-height: 1.3; }
.ow-notice-go b { font-size: 14px; font-weight: 700; }
.ow-notice-go small { font-size: 12.5px; color: var(--ow-muted); }
.ow-notice .ow-ib { flex: none; width: 34px; height: 34px; color: var(--ow-muted); }
.ow-notice .ow-btn { flex: none; }
.ow-idle-opts { display: grid; gap: 10px; }
.ow-idle-opts label { display: grid; gap: 5px; font-size: 13px; }
.ow-idle-opts select { width: 100%; min-height: 38px; padding: 6px 10px; border: 1px solid var(--ow-line); border-radius: 10px; background: var(--ow-chrome2); color: var(--ow-text); font: 500 13.5px ${FONT}; }
.ow-idle-opts select option { color: #0f172a; background: #fff; }

/* Parler à sa maison */
.ow-talk { display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; padding: 12px; max-width: 640px; }
.ow-talk > [hidden], .ow-talk-line > [hidden] { display: none; }
.ow-talk-said { justify-self: end; max-width: 88%; padding: 6px 12px; border-radius: 14px 14px 4px 14px; background: var(--ow-chrome2); font-size: 13.5px; line-height: 1.35; overflow-wrap: anywhere; }
.ow-talk-reply { font-size: 21px; font-weight: 750; letter-spacing: -.012em; line-height: 1.25; white-space: pre-line; overflow-wrap: anywhere; }
.ow-talk-reply.ow-long { font-size: 15px; font-weight: 500; letter-spacing: 0; line-height: 1.45; max-height: min(190px, 30vh); overflow-y: auto; }
.ow-talk-detail { font-size: 13px; line-height: 1.4; color: var(--ow-muted); white-space: pre-line; max-height: 34vh; overflow-y: auto; }
.ow-talk-detail.ow-plan { font-size: 14.5px; line-height: 1.55; color: var(--ow-text); }
.ow-talk-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ow-talk-chips:empty { display: none; }
.ow-say { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 6px 13px; border: 1px solid var(--ow-line); border-radius: 999px; background: transparent; color: var(--ow-text); font: 600 13px ${FONT}; cursor: pointer; }
.ow-say:hover { background: var(--ow-chrome2); }
.ow-say:focus-visible { outline: 2px solid var(--ow-acc); }
.ow-say.ow-undo { color: var(--ow-muted); }
.ow-say.ow-yes { background: var(--ow-acc); border-color: var(--ow-acc); color: var(--ow-acc-ink); }
.ow-talk-line { display: flex; align-items: center; gap: 8px; }
.ow-talk-input { flex: 1; min-width: 0; height: 44px; padding: 0 15px; border: 1px solid var(--ow-line); border-radius: 999px; background: var(--ow-chrome2); color: var(--ow-text); font: 500 16px ${FONT}; }
.ow-talk-input::placeholder { color: var(--ow-muted); opacity: 1; }
.ow-talk-input:focus { outline: 2px solid var(--ow-acc); outline-offset: -1px; }
.ow-talk .ow-ib { flex: none; width: 44px; height: 44px; border-radius: 50%; }
.ow-talk .ow-go { background: var(--ow-acc); color: var(--ow-acc-ink); }
.ow-talk .ow-go:not(.ow-ready) { display: none; }
.ow-talk .ow-mic { position: relative; background: var(--ow-acc); color: var(--ow-acc-ink); }
.ow-talk .ow-mic::before { content: ''; position: absolute; inset: 0; border-radius: 50%; background: var(--ow-acc); opacity: .35; transform: scale(calc(1 + var(--level, 0) * .75)); transition: transform .12s; z-index: -1; }
.ow-talk.ow-busy .ow-talk-reply { animation: ow-think 1.4s ease-in-out infinite; }
@keyframes ow-think { 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .ow-talk.ow-busy .ow-talk-reply { animation: none; } .ow-talk .ow-mic::before { transition: none; } }
.ow-level.ow-still { pointer-events: none; }
@container (max-width: 560px) {
  .ow-talk { padding: 10px; gap: 6px; }
  .ow-talk-reply { font-size: 18.5px; }
  .ow-talk-chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin: 0 -10px; padding: 0 10px; }
  .ow-talk-chips::-webkit-scrollbar { display: none; }
  .ow-say { flex: none; }
}
.ow-levels { position: absolute; inset: 0; overflow: hidden; pointer-events: none; z-index: 6; }
.ow-level { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 5px 11px 6px; border: 0; border-radius: 13px; pointer-events: auto; cursor: pointer;
  background: color-mix(in srgb, var(--ow-chrome) 86%, transparent); color: var(--ow-text); font: inherit; line-height: 1.15; white-space: nowrap; box-shadow: inset 0 -2.5px 0 var(--ink); }
.ow-level b { font-size: 15px; font-weight: 750; font-variant-numeric: tabular-nums; }
.ow-level small { font-size: 10.5px; color: var(--ow-muted); }
.ow-level.ow-small { padding: 3px 7px 5px; border-radius: 9px; }
.ow-level.ow-small b { font-size: 12px; }
.ow-level.ow-small small, .ow-level.ow-none { display: none; }
.ow-level.ow-on { outline: 2px solid #fff; z-index: 1; }
@container (max-width: 560px) {
  .ow-layers-foot { flex-wrap: wrap; }
  .ow-curve { height: 62px; }
}

/* Boutons */
.ow-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; font: 600 12.5px ${FONT}; padding: 8px 14px;
  border-radius: 10px; border: 1px solid var(--ow-line); background: var(--ow-chrome2); color: var(--ow-text); cursor: pointer; white-space: nowrap; }
.ow-btn:hover { filter: brightness(1.08); }
.ow-btn.ow-primary { background: var(--ow-acc); border-color: transparent; color: var(--ow-acc-ink); }
.ow-btn.ow-ghost { background: transparent; border-color: transparent; color: var(--ow-muted); }
.ow-btn.ow-danger { background: rgba(239,68,68,0.12); border-color: rgba(239,68,68,0.45); color: #fca5a5; }
.ow-btn.ow-small { padding: 5px 10px; font-size: 12px; }

/* Interrupteur */
.ow-switch { width: 36px; height: 20px; border-radius: 999px; border: none; background: var(--ow-chrome2); position: relative; cursor: pointer;
  box-shadow: inset 0 0 0 1px var(--ow-line); flex-shrink: 0; }
.ow-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--ow-muted);
  transition: transform .2s, background .2s; }
.ow-switch.ow-on { background: var(--ow-acc); }
.ow-switch.ow-on::after { transform: translateX(16px); background: #fff; }

/* Fenêtre au centre */
.ow-scrim { position: absolute; inset: 0; z-index: 150; background: rgba(4,8,16,0.5); display: grid; place-items: center; padding: 16px; pointer-events: auto; }
.ow-dialog { width: min(360px, 100%); padding: 18px; display: flex; flex-direction: column; gap: 10px; }
.ow-dialog h4 { margin: 0; font-size: 15px; }
.ow-dialog p { margin: 0; font-size: 12.5px; color: var(--ow-muted); line-height: 1.45; }
.ow-dialog .ow-row { display: flex; gap: 8px; flex-wrap: wrap; }
.ow-ask-grow { position: absolute; left: 50%; top: 50%; border-radius: 6px; background: var(--ow-acc); transform: translate(-50%, -50%); animation: ow-grow 2.6s ease-in-out infinite; }
@keyframes ow-grow { 0%, 20% { width: 46px; height: 30px; } 55%, 85% { width: calc(100% - 16px); height: calc(100% - 16px); } 100% { width: 46px; height: 30px; } }
@media (prefers-reduced-motion: reduce) { .ow-ask-grow { animation: none; width: 60%; height: 60%; } }
.ow-dialog label { font-size: 12px; color: var(--ow-muted); display: flex; gap: 6px; align-items: center; cursor: pointer; }

/* Panneau Personnaliser */
.ow-sheet { position: absolute; top: 0; right: 0; bottom: 0; width: min(310px, 100%); z-index: 70; display: flex; flex-direction: column;
  border-radius: 0; border-width: 0 0 0 1px; pointer-events: auto; transform: translateX(105%); transition: transform .3s cubic-bezier(.2,.8,.2,1); }
.ow-sheet.ow-open { transform: none; }
.ow-sheet header { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px; border-bottom: 1px solid var(--ow-line); font-weight: 700; font-size: 14px; }
.ow-sheet .ow-body { flex: 1; overflow: auto; padding: 12px 14px 16px; display: flex; flex-direction: column; gap: 18px; }
.ow-sheet footer { padding: 10px 14px; border-top: 1px solid var(--ow-line); display: flex; gap: 8px; justify-content: flex-end; }
.ow-h5 { margin: 0 0 8px; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .07em; color: var(--ow-muted); }
.ow-skins { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ow-skin { border: 2px solid transparent; border-radius: 12px; padding: 6px; background: var(--ow-chrome2); cursor: pointer; text-align: left;
  color: var(--ow-text); font: 600 12px ${FONT}; display: flex; flex-direction: column; gap: 6px; }
.ow-skin.ow-on { border-color: var(--ow-acc); }
.ow-skin i { display: block; height: 34px; border-radius: 8px; position: relative; overflow: hidden; background: linear-gradient(135deg, #5b7f5f, #3d5e43); }
.ow-skin i::after { content: ""; position: absolute; right: 6px; bottom: 6px; width: 48%; height: 12px; border-radius: 5px; background: var(--sw); }
.ow-accents { display: flex; gap: 8px; flex-wrap: wrap; }
.ow-acc { width: 28px; height: 28px; border-radius: 50%; border: 3px solid transparent; cursor: pointer; background: var(--sw);
  display: grid; place-items: center; color: #fff; font-size: 10px; font-weight: 700; }
.ow-acc.ow-on { border-color: var(--ow-text); }
.ow-map { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: 1fr 1fr; gap: 6px; padding: 6px; border-radius: 12px;
  background: linear-gradient(135deg, #5b7f5f, #3d5e43); aspect-ratio: 16 / 10; }
.ow-cell { border: 1.5px dashed rgba(255,255,255,0.45); border-radius: 8px; padding: 4px; display: flex; flex-direction: column; gap: 4px;
  min-width: 0; cursor: pointer; transition: background .15s; }
.ow-cell[data-cell^="b"] { justify-content: flex-end; }
.ow-cell.ow-hot, .ow-map.ow-placing .ow-cell:hover { background: rgba(255,255,255,0.22); border-color: #fff; }
.ow-mchip { font: 600 10.5px ${FONT}; padding: 4px 6px; border-radius: 6px; border: none; background: #0b1220; color: #e2e8f0; cursor: grab;
  line-height: 1.25; overflow-wrap: anywhere; touch-action: none; text-align: left; }
.ow-mchip.ow-sel { background: var(--ow-acc); color: var(--ow-acc-ink); }
.ow-mchip.ow-off { opacity: .45; text-decoration: line-through; }
.ow-drag-ghost { position: fixed; z-index: 100000; pointer-events: none; transform: translate(-50%, -50%) rotate(-3deg); box-shadow: 0 6px 16px rgba(0,0,0,0.35); }
.ow-row-opt { display: flex; align-items: center; gap: 10px; padding: 7px 2px; font-size: 13px; }
.ow-row-opt span { flex: 1; }
.ow-steps { display: flex; gap: 6px; }
.ow-steps button { flex: 1; border: 1px solid var(--ow-line); background: var(--ow-chrome2); color: var(--ow-text);
  border-radius: 9px; padding: 7px 4px; cursor: pointer; font: 600 12px ${FONT}; }
.ow-steps button.ow-on { border-color: var(--ow-acc); color: var(--ow-acc); }
.ow-hint { font-size: 12px; color: var(--ow-muted); background: var(--ow-chrome2); border-radius: 10px; padding: 9px 11px; display: flex; gap: 8px; line-height: 1.4; }
`;
