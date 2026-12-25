/**
 * main.ts — point d'entrée de la démo en ligne.
 *
 * Monte la vraie carte Owlnest, celle qu'installe HACS, sur un Home Assistant
 * simulé (fake-hass.ts). Les quelques éléments du frontend HA que la carte
 * utilise (`ha-icon`, `ha-card`) sont remplacés par des équivalents minimaux.
 *
 * Le visiteur peut dessiner sa maison ici même et repartir avec son lien ;
 * une adresse qui en porte un (`#home=…`, voir plan/share.ts) la montre.
 */

import logoUrl from '../assets/logo.svg?url';
import { homeInText, homeLink } from '../src/plan/share';
import { FakeHass, type DemoLang } from './fake-hass';
import { SHUTTERS } from './helpers';
import { scenario, type Sight, TOUCH, YOURS } from './scenario';
import { sunAt } from './home';
import { inSeason } from '../src/season/christmas';
import { Tour } from './tour';

document.querySelectorAll<HTMLImageElement | HTMLLinkElement>('[data-logo]').forEach((el) => {
  if (el instanceof HTMLImageElement) el.src = logoUrl; else el.href = logoUrl;
});

// ── Éléments du frontend HA ──────────────────────────────────────────────

class DemoIcon extends HTMLElement {
  static observedAttributes = ['icon'];
  private _icon = '';
  set icon(v: string) { this._icon = v; this.render(); }
  get icon() { return this._icon; }
  attributeChangedCallback(_n: string, _o: string, v: string) { this.icon = v; }
  connectedCallback() { this.render(); }
  private render() {
    const name = (this._icon || this.getAttribute('icon') || '').replace(/^mdi:/, '');
    this.style.cssText ||= 'display:inline-flex;align-items:center;justify-content:center;line-height:1;';
    this.innerHTML = name ? `<span class="mdi mdi-${name}" style="font-size:var(--mdc-icon-size,24px)"></span>` : '';
  }
}
if (!customElements.get('ha-icon')) customElements.define('ha-icon', DemoIcon);
if (!customElements.get('ha-card')) {
  customElements.define('ha-card', class extends HTMLElement {
    connectedCallback() { this.style.display ||= 'block'; }
  });
}

// ── Langue ───────────────────────────────────────────────────────────────

const TEXT: Record<DemoLang, Record<string, string>> = {
  en: {
    tagline: 'live demo',
    install: 'Install it',
    draw: 'Draw my home',
    moreInfo: 'In Home Assistant, this opens the details of',
    copy: 'The link to your home, to copy:',
    badLink: 'This link is incomplete: here is our demo home instead.',
    phone: 'On your phone:',
  },
  fr: {
    tagline: 'démo en direct',
    install: 'L’installer',
    draw: 'Dessiner ma maison',
    moreInfo: 'Dans Home Assistant, ceci ouvre la fiche de',
    copy: 'Le lien de votre maison, à copier :',
    badLink: 'Ce lien est incomplet : voici notre maison de démo à la place.',
    phone: 'Sur votre téléphone :',
  },
};

function pickLang(): DemoLang {
  const asked = new URLSearchParams(location.search).get('lang');
  if (asked === 'fr' || asked === 'en') return asked;
  return navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

const lang = pickLang();
document.documentElement.lang = lang;
document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
  const text = TEXT[lang][el.dataset.i18n!];
  if (text) el.textContent = text;
});

// ── Carte ────────────────────────────────────────────────────────────────

// « Partager ma maison », dans la carte, donne l'adresse de cette page-ci.
(window as { __OWLNEST_DEMO_PAGE?: string }).__OWLNEST_DEMO_PAGE = location.href;

await import('../src/ha-3d-floorplan');

// Chaque visite repart de la vue d'ensemble : la carte mémorise sinon le
// dernier point de vue (et la dernière scène) dans le navigateur. Et ses
// propres bulles d'accueil laissent la place à la visite de cette page.
try {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('ha-3d-floorplan:') || key.startsWith('owlnest_floor_') || key === 'owlnest_scene_id') localStorage.removeItem(key);
  }
  localStorage.setItem('owlnest_tour_seen', '1');
  localStorage.setItem('owlnest_tour_editor_seen', '1');
} catch { /* stockage indisponible : rien à nettoyer */ }

const shared = homeInText(location.hash);
const fake = new FakeHass(lang, shared);
const stage = document.getElementById('stage')!;

/** Un point de la scène. */
interface Place { constructor: new (x: number, y: number, z: number) => Place }

/** Ce que la page touche dans la carte, au-delà de son contrat public. */
type CardInternals = HTMLElement & {
  setConfig(c: Record<string, unknown>): void;
  hass: unknown;
  modelLoaded?: boolean;
  anchors: Map<string, { entityId?: string }>;
  pinAnchorEl?: (entityId: string) => HTMLElement | null;
  openPlanEditor(): void;
  _planEditor: { asking: boolean; openMagic(): void; close(): void } | null;
  _syncPlanPartsAfterLoad: boolean;
  _requestRender(): void;
  _frameModel(animate?: boolean): void;
  _flyToRoom(id: string | null): void;
  camera: { position: Place } | null;
  _camAnimTo: { pos: Place; target: Place } | null;
  _exitEditMode(): void;
  _editMode: boolean;
  _exploreItems(): { id: string; run(): void }[];
  _openTalk(): void;
};
const card = document.createElement('ha-3d-floorplan') as CardInternals;
card.setConfig({ type: 'custom:ha-3d-floorplan', scene_id: 'main', height: 'fill' });
// La scène ne dit que quelle porte suit quel capteur : la carte retrouve les vantaux sur le plan.
card._syncPlanPartsAfterLoad = true;
card.hass = fake.hass;
stage.prepend(card);
fake.onChange((h) => { card.hass = h; });

const toast = document.getElementById('toast')!;
let toastTimer = 0;
function say(text: string, ms = 2500) {
  toast.textContent = text;
  toast.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.style.opacity = '0'; }, ms);
}

// Un appui long ouvre normalement la fiche de l'entité dans HA.
card.addEventListener('hass-more-info', (e) => {
  const id = (e as CustomEvent<{ entityId?: string }>).detail?.entityId;
  if (!id) return;
  const name = (fake.hass.states[id]?.attributes as { friendly_name?: string } | undefined)?.friendly_name ?? id;
  say(`${TEXT[lang].moreInfo} « ${name} ».`);
});

// Une automatisation qui prévient : pas de téléphone ici, la page le montre.
fake.onNote((message) => say(`${TEXT[lang].phone} « ${message} »`, 5000));

const langSelect = document.getElementById('lang') as HTMLSelectElement;
langSelect.value = lang;
langSelect.addEventListener('change', () => {
  const url = new URL(location.href);
  url.searchParams.set('lang', langSelect.value);
  location.href = url.toString();
});

// ── Dessiner sa maison ───────────────────────────────────────────────────

/** Les murs disent si la maison enregistrée est celle d'avant. */
const wallsOf = () => JSON.stringify(fake.plan?.walls ?? []);
let watching = 0;
/** Le visiteur s'est lancé sans attendre l'accueil : la visite ne doit plus l'interrompre. */
let began = false;

/** Ouvre « Crée ta maison », et suit ce que le visiteur en fait. */
function create() {
  began = true;
  clearInterval(watching);
  tour.hide();
  leaveEditors();
  const before = wallsOf();
  card.openPlanEditor();
  card._planEditor?.openMagic();
  watching = window.setInterval(() => {
    if (card._planEditor?.asking) return;
    clearInterval(watching);
    if (!card._planEditor) { tour.open(YOURS); return; }
    // Refermée sans rien garder : la visite reprend où elle en était.
    if (wallsOf() === before) { card._planEditor.close(); tour.open(YOURS); return; }
    tour.open(TOUCH);
    watching = window.setInterval(() => {
      if (card._planEditor) return;
      clearInterval(watching);
      tour.notify('closed');
    }, 200);
  }, 200);
}

function leaveEditors() {
  card._planEditor?.close();
  if (card._editMode) card._exitEditMode();
}

async function copyLink(): Promise<boolean> {
  if (!fake.plan) return false;
  const link = homeLink(fake.plan, location.href);
  try { await navigator.clipboard.writeText(link); return true; } catch { /* refusé par le navigateur : on le montre */ }
  window.prompt(TEXT[lang].copy, link);
  return false;
}

document.getElementById('draw')!.addEventListener('click', create);

/** D'où regarder la télé, le robot, le linge ou la façade : l'œil, puis ce qu'il vise. */
const SIGHTS: Record<Sight, [eye: number[], at: number[]]> = {
  tv: [[-6.2, 4.6, -2.4], [0.1, 0.4, -0.8]],
  floor: [[-3.6, 7.4, 3.4], [-3.2, -1.1, -0.6]],
  laundry: [[-1.7, 2.2, 5.6], [-1.55, -0.85, 4.2]],
  street: [[9.6, 3.6, 11], [1.6, -1.1, 3.1]],
};

function look(at: Sight) {
  const { camera } = card;
  if (!camera || !card.modelLoaded) return;
  const P = camera.position.constructor, [eye, to] = SIGHTS[at];
  // Un écran étroit recule, et vise plus bas : la bulle de la visite est en bas.
  const narrow = card.clientWidth < 640, far = narrow ? 1.5 : 1, down = narrow ? 1.3 : 0;
  card._camAnimTo = { pos: new P(to[0] + (eye[0] - to[0]) * far, to[1] + (eye[1] - to[1]) * far, to[2] + (eye[2] - to[2]) * far), target: new P(to[0], to[1] - down, to[2]) };
  card._requestRender();
}

let playing = 0;
/** Met un appareil en marche, comme si on venait de le lancer chez soi. */
function play(what: 'film' | 'robot' | 'laundry' | 'shutters' | null) {
  clearTimeout(playing);
  const { states } = fake.hass, act = (domain: string, service: string, entity_id: string | string[]) => void fake.hass.callService(domain, service, { entity_id });
  if (states['vacuum.robot']?.state === 'cleaning' && what !== 'robot') act('vacuum', 'return_to_base', 'vacuum.robot');
  if (states['sensor.washer_power']) fake.set('sensor.washer_power', what === 'laundry' ? '240' : '0');
  // La télé s'allume devant soi : l'automatisation « film » baisse la lumière.
  if (what === 'film') { act('media_player', 'turn_off', 'media_player.tv'); playing = window.setTimeout(() => act('media_player', 'turn_on', 'media_player.tv'), 1300); }
  if (what === 'robot') act('vacuum', 'start', 'vacuum.robot');
  if (what === 'shutters') playing = window.setTimeout(() => { const all = SHUTTERS.filter((id) => fake.hass.states[id]); act('cover', all.some((id) => fake.hass.states[id].state === 'open') ? 'close_cover' : 'open_cover', all); }, 1100);
}

/** Ouvre une des façons de regarder la maison : celles d'« Explorer », la conversation, ou la télé qui s'allume. */
function explore(id: string) {
  if (id === 'alive') { setHour(22.4); play('film'); look('tv'); }
  else if (id === 'christmas') { setHour(18.4); fake.set('weather.home', 'snowy', fake.hass.states['weather.home'].attributes); }
  else if (id === 'talk') card._openTalk(); else card._exploreItems().find((x) => x.id === (id === 'tomorrow' ? 'ahead' : id))?.run();
}

// ── Visite ───────────────────────────────────────────────────────────────

function setHour(hour: number) {
  const sun = sunAt(hour);
  fake.set('sun.sun', sun.elevation > 0 ? 'above_horizon' : 'below_horizon', sun);
}

const INSTALL_URL = 'https://github.com/MestrieEsteban/ha-owlnest#installation';

/**
 * L'ancre d'une entité, telle que la carte l'affiche.
 *
 * La carte ne redessine que quand quelque chose change : on lui demande une
 * image, sinon l'ancre garde la position calculée avant que la carte ait pris
 * sa taille, et la visite s'y accroche.
 */
const anchorOf = (entityId: string) => {
  card._requestRender();
  return card.pinAnchorEl?.(entityId) ?? null;
};

const tour = new Tour(stage, lang, scenario({
  overview: () => { if (card.modelLoaded) card._flyToRoom(null); },
  setHour,
  setWeather: (state) => fake.setWeather(state),
  setState: (entityId, on) => { if (fake.hass.states[entityId]) fake.setOn(entityId, on); },
  home: leaveEditors,
  look,
  play,
  create,
  explore,
  has: (id) => (id === 'christmas' ? inSeason(new Date()) : card._exploreItems().some((x) => x.id === id)),
  copyLink,
}, !!shared), {
  lamp: () => anchorOf('light.bedside'),
  door: () => anchorOf('binary_sensor.front_door'),
  rooms: () => card.querySelector('.ow-rooms-track'),
  planDone: () => card.querySelector('.owp-done'),
}, { install: INSTALL_URL, logo: logoUrl });

// Ce que fait le visiteur, tel que le voit la maison simulée.
fake.onService((domain, _service, ids) => {
  if (domain === 'light') tour.notify('light');
  if (ids.includes('binary_sensor.front_door')) tour.notify('door');
});
card.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest<HTMLElement>('[data-room]')?.dataset.room) tour.notify('room');
}, true);

// Un glissé d'au moins 40 px sur la maison compte comme « tourner autour ».
let dragFrom: { x: number; y: number } | null = null;
card.addEventListener('pointerdown', (e) => { dragFrom = { x: e.clientX, y: e.clientY }; });
window.addEventListener('pointerup', () => { dragFrom = null; });
card.addEventListener('pointermove', (e) => {
  if (dragFrom && Math.hypot(e.clientX - dragFrom.x, e.clientY - dragFrom.y) > 40) {
    dragFrom = null;
    tour.notify('orbit');
  }
});
card.addEventListener('wheel', () => tour.notify('orbit'), { passive: true });

// La visite pilote la caméra : elle attend que la maison soit chargée.
const startWhenLoaded = () => {
  if (!card.modelLoaded) { setTimeout(startWhenLoaded, 200); return; }
  setTimeout(() => {
    if (shared === undefined) say(TEXT[lang].badLink, 6000);
    if (began) return;
    // « ?show=replay » mène droit à ce qu'on veut montrer.
    const show = new URLSearchParams(location.search).get('show');
    tour.start(!!show);
    if (show) explore(show);
  }, 400);
};
startWhenLoaded();

// Un autre lien collé dans la barre d'adresse : le navigateur ne recharge pas tout seul.
window.addEventListener('hashchange', () => location.reload());

// Accès depuis la console du navigateur, pour régler la démo.
(globalThis as { __demo?: unknown }).__demo = { card, fake, tour };
