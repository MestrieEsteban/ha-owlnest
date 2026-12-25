/**
 * L'accueil de « Modifier » : ce qu'on peut faire de sa maison, en quatre
 * lignes. Toucher une pièce, dans la maison ou dans la liste, montre ce qu'on
 * peut en faire. « Afficher toutes les options » ajoute le reste, et les onglets.
 *
 * Une ligne qui a besoin d'un appareil n'apparaît que s'il y en a un.
 */
import { t, type StringKey } from '../i18n';
import { icon } from '../ui/icons';
import { familyOf, paintHue } from '../ui/hues';
import { placeable } from '../plan/auto-place';
import type { SceneSettings } from '../types';

/** Où mène une ligne : un onglet de l'éditeur, ou l'éditeur de plan. */
export type HomeGo = 'plan' | 'furniture' | 'anchors' | 'weather' | 'ai' | 'parts' | 'effects' | 'rules' | 'camera' | 'settings';
export interface HomeRow { go: HomeGo; icon: string; label: StringKey; hint: StringKey }

export interface HomeFacts {
  all: boolean;
  /** L'éditeur de plan peut s'ouvrir. */
  draws: boolean;
  /** La maison est un plan dessiné, pas un modèle importé ni la démo. */
  plan: boolean;
  devices: boolean;
}

export function homeRows(f: HomeFacts): HomeRow[] {
  const rows: HomeRow[] = [], all = f.all, linked = f.all && f.devices;
  // Par famille, dans l'ordre des onglets : la maison, ce qui est connecté, ce qui se voit, l'IA, les réglages.
  if (f.draws) rows.push(f.plan
    ? { go: 'plan', icon: 'plan', label: 'homeWalls', hint: 'homeWallsHint' }
    : { go: 'plan', icon: 'plan', label: 'homeDraw', hint: 'homeDrawHint' });
  if (f.draws && f.plan) rows.push({ go: 'furniture', icon: 'sofa', label: 'homeFurniture', hint: 'homeFurnitureHint' });
  if (linked) rows.push({ go: 'parts', icon: 'door', label: 'tabParts', hint: 'homePartsHint' });
  if (f.devices || all) rows.push({ go: 'anchors', icon: 'bulb', label: 'tabDevices', hint: 'homeDevicesHint' });
  if (all) rows.push({ go: 'rules', icon: 'bolt', label: 'tabRules', hint: 'homeRulesHint' });
  rows.push({ go: 'weather', icon: 'brush', label: 'tabLook', hint: 'homeLookHint' });
  if (linked) rows.push({ go: 'effects', icon: 'eye', label: 'tabEffects', hint: 'homeEffectsHint' });
  if (all) rows.push({ go: 'camera', icon: 'camera', label: 'tabCamera', hint: 'homeCameraHint' });
  if (f.draws) rows.push({ go: 'ai', icon: 'ai', label: 'tabAi', hint: 'homeAiHint' });
  if (all) rows.push({ go: 'settings', icon: 'gear', label: 'tabSettings', hint: 'homeSettingsHint' });
  return rows;
}

/** Ce qui, dans une scène, ne se règle qu'avec toutes les options. */
export interface HomeScene {
  settings?: SceneSettings;
  rules?: readonly unknown[];
  effects?: readonly unknown[];
  camera_views?: readonly unknown[];
  parts?: readonly { entity?: string }[];
}

/** Le choix de la personne ; sans choix, qui se sert déjà d'une option avancée la garde sous les yeux. */
export function showsAll(scene: HomeScene | null | undefined): boolean {
  const chosen = scene?.settings?.show_all;
  if (chosen !== undefined) return chosen;
  return !!(scene?.rules?.length || scene?.effects?.length || scene?.camera_views?.length || scene?.parts?.some((p) => !!p.entity));
}

/** Au moins un appareil qui a sa place dans une maison en 3D. */
export function hasDevices(states: Record<string, { attributes?: Record<string, unknown> }> | null | undefined): boolean {
  for (const id in states ?? {}) if (placeable(id, states![id]?.attributes ?? {})) return true;
  return false;
}

export type RoomGo = 'furniture' | 'device' | 'edit';
export interface HomeRoom { id: string; name: string }

export interface EditHomeOptions {
  facts: () => HomeFacts;
  rooms: () => HomeRoom[];
  go: (to: HomeGo) => void;
  goRoom: (to: RoomGo, room: HomeRoom) => void;
  /** Une pièce choisie s'éclaire dans la maison. */
  light: (room: HomeRoom | null) => void;
  setAll: (on: boolean) => void;
  /** L'accueil a changé de contenu, donc de hauteur. */
  resized: () => void;
}

export class EditHome {
  readonly el = document.createElement('div');
  private room: HomeRoom | null = null;

  constructor(private readonly opts: EditHomeOptions) {
    this.el.className = 'ow-home';
    this.render();
  }

  /** `null` revient à toute la maison. */
  pick(room: HomeRoom | null) {
    this.room = room;
    this.opts.light(room);
    this.render();
    this.el.scrollTop = 0;
    this.opts.resized();
  }

  render() {
    const f = this.opts.facts(), rooms = f.plan && f.draws ? this.opts.rooms() : [];
    if (this.room) this.room = rooms.find((r) => r.id === this.room!.id) ?? null;
    this.el.replaceChildren(...(this.room ? this.roomView(this.room, f) : this.houseView(f, rooms)));
  }

  private houseView(f: HomeFacts, rooms: HomeRoom[]): HTMLElement[] {
    const list = div('ow-home-list');
    let last: string | null = null;
    for (const r of homeRows(f)) {
      const row = this.line(r.icon, t(r.label), t(r.hint), () => this.opts.go(r.go), r.go), family = familyOf(r.go);
      // La liste courte n'a presque qu'une ligne par famille : l'espace n'y dirait rien.
      if (f.all && last && family !== last) row.classList.add('ow-next');
      last = family;
      list.append(row);
    }
    const out = [heading(t('editTitle')), list];
    if (rooms.length) {
      const box = div('ow-home-rooms');
      box.append(Object.assign(document.createElement('b'), { textContent: t('homeOneRoom') }), div('ow-hint-line', t('homeOneRoomHint')));
      const chips = div('ow-home-chips');
      for (const r of rooms) {
        const b = button('ow-btn ow-small', () => this.pick(r));
        b.textContent = r.name;
        b.dataset.room = r.id;
        chips.append(b);
      }
      box.append(chips);
      out.push(box);
    }
    const label = document.createElement('label');
    label.className = 'ow-home-all';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = f.all;
    box.dataset.act = 'all';
    box.addEventListener('change', () => this.opts.setAll(box.checked));
    const txt = document.createElement('span');
    txt.append(Object.assign(document.createElement('b'), { textContent: t('homeAll') }), div('ow-hint-line', t('homeAllHint')));
    label.append(box, txt);
    out.push(label);
    return out;
  }

  private roomView(room: HomeRoom, f: HomeFacts): HTMLElement[] {
    const back = button('ow-back', () => this.pick(null));
    back.append(icon('back', 16), document.createTextNode(t('homeWhole')));
    const list = div('ow-home-list');
    list.append(this.line('sofa', t('homeRoomFurniture'), '', () => this.opts.goRoom('furniture', room), 'room-furniture'));
    if (f.devices) list.append(this.line('bulb', t('homeRoomDevice'), '', () => this.opts.goRoom('device', room), 'room-device'));
    list.append(this.line('brush', t('homeRoomEdit'), '', () => this.opts.goRoom('edit', room), 'room-edit'));
    return [back, heading(room.name), list];
  }

  private line(ic: string, label: string, hint: string, onClick: () => void, id: string): HTMLButtonElement {
    const b = button('ow-dev ow-home-row', onClick);
    b.dataset.go = id;
    paintHue(b, id);
    const tile = document.createElement('span');
    tile.className = 'ow-tile';
    tile.append(icon(ic, 18));
    const nm = document.createElement('span');
    nm.className = 'ow-nm';
    nm.append(Object.assign(document.createElement('b'), { textContent: label }));
    if (hint) nm.append(Object.assign(document.createElement('span'), { textContent: hint }));
    b.append(tile, nm, icon('chevron', 15));
    return b;
  }
}

function div(cls: string, text = ''): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  if (text) d.textContent = text;
  return d;
}

function heading(text: string): HTMLElement {
  return Object.assign(document.createElement('h3'), { className: 'ow-home-t', textContent: text });
}

function button(cls: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.addEventListener('click', onClick);
  return b;
}
