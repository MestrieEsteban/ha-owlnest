/**
 * plan/brief-read.ts — lire une maison décrite simplement.
 *
 * Une IA (celle de Home Assistant, ChatGPT, Claude…) ou une personne décrit le
 * logement dans un petit texte JSON : des pièces avec leurs bords, des portes,
 * des fenêtres. Elle n'écrit jamais notre plan (des coins, des murs, des
 * identifiants) : ce serait long, et la moindre erreur casserait tout.
 *
 * Ici on lit ce texte avec indulgence. Une IA entoure sa réponse de phrases,
 * oublie une virgule, écrit « 5,20 m » au lieu de 5.2 ou s'arrête au milieu :
 * rien de tout cela ne doit faire échouer la lecture. La construction du plan
 * vit dans `brief.ts`.
 */

import type { Pt } from './geometry';
import type { OpeningKind } from './types';
import { normalizeName, roomTypeOf, ROOM_TYPES, type RoomType } from './rooms';

/** Un mur d'une pièce, vu sur le plan : haut, bas, droite, gauche. */
export type Side = 'n' | 's' | 'e' | 'w';

export interface BriefRoom {
  name?: string;
  type?: RoomType;
  /** La forme : un ou plusieurs contours, dans l'unité de la description. */
  polys: Pt[][];
  /** Dimensions écrites sur le plan, en mètres : elles donnent l'échelle. */
  width?: number;
  depth?: number;
  area?: number;
  /** Meubles vus dans la pièce, en mots simples (« sofa », « lit double »). */
  furniture?: string[];
}

export interface BriefOpening {
  /** `open` : pas de mur entre les deux pièces (cuisine ouverte). */
  kind: OpeningKind | 'open';
  /** Le milieu, dans l'unité de la description. */
  at?: Pt;
  /** Largeur en mètres. */
  width?: number;
  /** Largeur dans l'unité de la description, quand seule celle-là est connue. */
  span?: number;
  /** Les pièces reliées ; `''` pour l'extérieur. */
  between?: string[];
  side?: Side;
  /** Où le long du mur, de 0 (gauche ou haut) à 1. */
  along?: number;
  /** La porte d'entrée. */
  entry?: boolean;
}

export interface BriefStairs { at: Pt; rotation?: number; shape?: 'straight' | 'l' | 'u' | 'spiral'; width?: number }

export interface BriefLight { room?: string; at?: Pt; entity?: string; item?: string }

export interface BriefItem { item: string; room?: string; at?: Pt; rotation?: number; entity?: string }

export interface BriefFloor {
  name?: string;
  /** 0 : le niveau de la rue. Négatif : un sous-sol. */
  level?: number;
  wallHeight?: number;
  rooms: BriefRoom[];
  openings: BriefOpening[];
  stairs: BriefStairs[];
  lights: BriefLight[];
  items: BriefItem[];
}

export interface HomeBrief {
  /**
   * `m` : des mètres. `image` : des positions sur la photo, de 0 à 1000 sur
   * les deux axes (la photo est envoyée carrée, voir ai/image.ts).
   */
  units: 'm' | 'image';
  /** Largeur réelle de tout ce qui est décrit, en mètres, si elle est connue. */
  width?: number;
  floors: BriefFloor[];
  /** Ce que l'IA veut dire à la personne (un doute, une pièce illisible). */
  notes?: string;
}

export class BriefError extends Error {
  constructor(readonly reason: 'no-json' | 'no-rooms') {
    super(reason);
  }
}

// ── Un lecteur JSON indulgent ──────────────────────────────────────────────

const QUOTES: Record<string, string> = { '"': '"', "'": "'", '“': '”', '”': '”', '«': '»', '‘': '’' };

/**
 * Lit la valeur qui commence à `start`. Accepte ce qu'une IA laisse passer :
 * commentaires, virgules en trop ou oubliées, guillemets simples ou
 * typographiques, clés sans guillemets, `None`/`True`, et une fin coupée net
 * (tout ce qui était ouvert se referme).
 */
export function parseLoose(text: string, start = 0): unknown {
  let i = start;
  const n = text.length;
  const END = Symbol('fin');
  const skip = () => {
    for (; i < n; i++) {
      const c = text[i];
      if (/\s/.test(c) || c === ',' || c === '﻿') continue;
      if (c === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 1; continue; }
      break;
    }
  };
  const string = (): string => {
    const close = QUOTES[text[i]];
    i++;
    let out = '';
    for (; i < n; i++) {
      const c = text[i];
      if (c === '\\') {
        const e = text[++i];
        if (e === 'u') { out += String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16) || 32); i += 4; }
        else out += e === 'n' ? '\n' : e === 't' ? '\t' : e ?? '';
        continue;
      }
      if (c === close || (close === '”' && c === '"')) { i++; return out; }
      out += c;
    }
    return out;
  };
  const value = (): unknown => {
    skip();
    if (i >= n) return END;
    const c = text[i];
    if (c === '{') {
      i++;
      const out: Record<string, unknown> = {};
      for (;;) {
        skip();
        if (i >= n) return out;
        if (text[i] === '}') { i++; return out; }
        let key: string;
        if (QUOTES[text[i]]) key = string();
        else {
          const m = /^[^\s:,{}[\]]+/.exec(text.slice(i, i + 80));
          if (!m) { i++; continue; }
          key = m[0]; i += key.length;
        }
        skip();
        if (text[i] !== ':' && text[i] !== '=') continue;
        i++;
        const v = value();
        if (v === END) return out;
        out[key] = v;
      }
    }
    if (c === '[') {
      i++;
      const out: unknown[] = [];
      for (;;) {
        skip();
        if (i >= n) return out;
        if (text[i] === ']') { i++; return out; }
        // Une accolade fermante ici : le crochet a été oublié.
        if (text[i] === '}') return out;
        const before = i;
        const v = value();
        if (v === END) return out;
        out.push(v);
        if (i === before) i++;
      }
    }
    if (QUOTES[c]) return string();
    const m = /^[^\s,{}[\]:]+(?:\s*(?:m²|m2|cm|mm|m|ft)\b)?/.exec(text.slice(i, i + 80));
    if (!m) { i++; return null; }
    i += m[0].length;
    const w = m[0];
    if (/^(true|True)$/.test(w)) return true;
    if (/^(false|False)$/.test(w)) return false;
    if (/^(null|None|undefined|NaN)$/.test(w)) return null;
    const num = Number(w);
    return Number.isFinite(num) ? num : w;
  };
  const out = value();
  return out === END ? null : out;
}

const obj = (v: unknown): Record<string, unknown> | null =>
  (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Le premier de ces champs qui existe, sans regarder la casse ni les tirets. */
function pick(o: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]/g, '');
  const wanted = new Set(keys.map(norm));
  for (const [k, v] of Object.entries(o)) if (wanted.has(norm(k)) && v !== undefined && v !== null) return v;
  return undefined;
}

/** Le JSON d'une réponse d'IA, quel que soit ce qui l'entoure. */
export function extractJson(input: string): unknown {
  const looksRight = (v: unknown) => {
    const o = obj(v);
    return !!o && (Array.isArray(pick(o, 'rooms', 'pieces')) || Array.isArray(pick(o, 'floors', 'levels', 'etages')) || !!obj(pick(o, 'home', 'house', 'plan')));
  };
  for (let i = input.indexOf('{'); i >= 0; i = input.indexOf('{', i + 1)) {
    const v = parseLoose(input, i);
    if (looksRight(v)) return v;
  }
  // Une simple liste de pièces.
  const a = input.indexOf('[');
  if (a >= 0) {
    const v = parseLoose(input, a);
    if (Array.isArray(v) && v.some((x) => obj(x))) return { rooms: v };
  }
  throw new BriefError('no-json');
}

// ── Nombres et longueurs ───────────────────────────────────────────────────

const FOOT = 0.3048;

/** Une longueur en mètres : `5.2`, « 5,20 m », « 520 cm », « 17' 3" ». */
export function readLength(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  const ft = /(\d+(?:\.\d+)?)\s*(?:'|′|’|ft|feet|foot)\s*(?:-?\s*(\d+(?:\.\d+)?)\s*(?:"|″|''|in|inch|inches)?)?/.exec(s);
  if (ft) return (Number(ft[1]) + Number(ft[2] ?? 0) / 12) * FOOT;
  const m = /-?\d+(?:\.\d+)?/.exec(s);
  if (!m) return undefined;
  const x = Number(m[0]);
  if (/\d\s*mm\b/.test(s)) return x / 1000;
  if (/\d\s*cm\b/.test(s)) return x / 100;
  if (/\d\s*(?:in|inch|inches|")(?:\s|$)/.test(s)) return (x / 12) * FOOT;
  return x;
}

/** Une surface en m² : `24`, « 24,5 m² », « 240 sq ft ». */
export function readArea(v: unknown): number | undefined {
  if (typeof v === 'number') return v > 0 ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const m = /\d+(?:[.,]\d+)?/.exec(v);
  if (!m) return undefined;
  const x = Number(m[0].replace(',', '.'));
  return /sq\.?\s*f|ft2|ft²|square f/i.test(v) ? x * FOOT * FOOT : x;
}

function readPoint(v: unknown): Pt | undefined {
  if (Array.isArray(v) && v.length >= 2) {
    const x = readLength(v[0]), y = readLength(v[1]);
    return x === undefined || y === undefined ? undefined : { x, y };
  }
  const o = obj(v);
  if (!o) return undefined;
  const x = readLength(pick(o, 'x', 'left', 'cx')), y = readLength(pick(o, 'y', 'top', 'cy'));
  return x === undefined || y === undefined ? undefined : { x, y };
}

const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => {
  const [a, b] = x0 < x1 ? [x0, x1] : [x1, x0], [c, d] = y0 < y1 ? [y0, y1] : [y1, y0];
  return [{ x: a, y: c }, { x: b, y: c }, { x: b, y: d }, { x: a, y: d }];
};

/** Une boîte `[gauche, haut, droite, bas]`, ou un objet qui la décrit. */
function readBox(v: unknown): Pt[] | undefined {
  if (Array.isArray(v)) {
    if (v.length === 2 && v.every((q) => readPoint(q))) {
      const [a, b] = v.map((q) => readPoint(q)!);
      return rect(a.x, a.y, b.x, b.y);
    }
    if (v.length !== 4) return undefined;
    const q = v.map(readLength);
    if (q.some((x) => x === undefined)) return undefined;
    return rect(q[0]!, q[1]!, q[2]!, q[3]!);
  }
  const o = obj(v);
  if (!o) return undefined;
  const get = (...k: string[]) => readLength(pick(o, ...k));
  const x2 = get('x2', 'right', 'xmax', 'x_max'), y2 = get('y2', 'bottom', 'ymax', 'y_max');
  if (x2 !== undefined && y2 !== undefined) {
    const x1 = get('x1', 'left', 'xmin', 'x_min', 'x0', 'x'), y1 = get('y1', 'top', 'ymin', 'y_min', 'y0', 'y');
    return x1 === undefined || y1 === undefined ? undefined : rect(x1, y1, x2, y2);
  }
  // « x0, y0, x1, y1 » : ici x1 est le bord droit.
  const x0 = get('x0'), y0 = get('y0'), x1 = get('x1'), y1 = get('y1');
  if (x0 !== undefined && y0 !== undefined && x1 !== undefined && y1 !== undefined) return rect(x0, y0, x1, y1);
  const x = get('x', 'left'), y = get('y', 'top');
  const w = get('w', 'width', 'largeur'), h = get('h', 'height', 'd', 'depth', 'length', 'profondeur', 'longueur');
  if (x === undefined || y === undefined || !w || !h) return undefined;
  return rect(x, y, x + w, y + h);
}

function readPolygon(v: unknown): Pt[] | undefined {
  if (!Array.isArray(v)) return undefined;
  let pts = v.map(readPoint);
  // Une suite de nombres : x, y, x, y…
  if (v.length >= 6 && v.length % 2 === 0 && v.every((q) => typeof q === 'number')) {
    pts = [];
    for (let i = 0; i < v.length; i += 2) pts.push({ x: v[i] as number, y: v[i + 1] as number });
  }
  if (pts.some((p) => !p)) return undefined;
  const out = pts as Pt[];
  const a = out[0], b = out[out.length - 1];
  if (out.length > 3 && a.x === b.x && a.y === b.y) out.pop();
  return out.length >= 3 ? out : undefined;
}

// ── Pièces, ouvertures, étages ─────────────────────────────────────────────

const SIDES: Record<string, Side> = {
  n: 'n', north: 'n', top: 'n', up: 'n', nord: 'n', haut: 'n',
  s: 's', south: 's', bottom: 's', down: 's', sud: 's', bas: 's',
  e: 'e', east: 'e', right: 'e', est: 'e', droite: 'e',
  w: 'w', west: 'w', left: 'w', ouest: 'w', gauche: 'w',
};

const OUTSIDE = /^(outside|exterior|outdoors?|exterieur|dehors|street|rue|none|null|)$/;

/** Le nom d'une pièce, ou `''` pour l'extérieur. */
const roomRef = (v: unknown): string => {
  const s = typeof v === 'string' ? v.trim() : v === null ? '' : String(v ?? '');
  return OUTSIDE.test(normalizeName(s)) ? '' : s;
};

function readRoom(raw: unknown): BriefRoom | null {
  const o = obj(raw);
  if (!o) return null;
  const polys: Pt[][] = [];
  for (const b of list(pick(o, 'boxes', 'parts', 'rects'))) { const p = readBox(b); if (p) polys.push(p); }
  if (!polys.length) {
    const p = readPolygon(pick(o, 'points', 'polygon', 'vertices', 'corners', 'outline', 'contour'))
      ?? readBox(pick(o, 'box', 'bbox', 'rect', 'bounds', 'rectangle')) ?? readBox(o);
    if (p) polys.push(p);
  }
  if (!polys.length) return null;
  const name = text(pick(o, 'name', 'label', 'nom'));
  const kind = text(pick(o, 'type', 'kind', 'room_type'));
  const type = kind && kind.toLowerCase() in ROOM_TYPES ? kind.toLowerCase() as RoomType : roomTypeOf(kind) ?? roomTypeOf(name);
  const size = pick(o, 'size_m', 'dimensions_m', 'dimensions', 'size');
  const sides = Array.isArray(size) ? size.map(readLength)
    : typeof size === 'string' ? size.split(/\s*[x×*]\s*/i).map(readLength) : [];
  const furniture = list(pick(o, 'furniture', 'items', 'meubles')).map((f) => text(f) ?? text(obj(f) && pick(obj(f)!, 'item', 'name', 'type'))).filter((f): f is string => !!f);
  return {
    name, type, polys,
    width: readLength(pick(o, 'width_m', 'largeur_m')) ?? (sides.length === 2 ? sides[0] : undefined),
    depth: readLength(pick(o, 'depth_m', 'height_m', 'length_m', 'longueur_m')) ?? (sides.length === 2 ? sides[1] : undefined),
    area: readArea(pick(o, 'area_m2', 'area', 'surface', 'surface_m2', 'm2')),
    ...(furniture.length ? { furniture } : {}),
  };
}

function openingKind(word: string, fallback: OpeningKind): BriefOpening['kind'] {
  const s = normalizeName(word);
  if (/open|ouvert|no wall|none|sans mur/.test(s) && !/opening|ouverture/.test(s)) return 'open';
  if (/slid|coulis|bay|baie|patio|french|porte.?fenetre|garage|balcony door|glass door|slider/.test(s)) return 'slider';
  if (/window|fenetre|velux|hublot|fenster|ventana/.test(s)) return 'window';
  if (/passage|arch|opening|ouverture|doorway/.test(s)) return 'passage';
  if (/door|porte|entr|tur|puerta/.test(s)) return 'door';
  return fallback;
}

function readOpening(raw: unknown, fallback: OpeningKind, units: 'm' | 'image'): BriefOpening | null {
  const o = obj(raw);
  if (!o) return null;
  const word = text(pick(o, 'type', 'kind')) ?? fallback;
  const kind = openingKind(word, fallback);
  let at = readPoint(pick(o, 'at', 'center', 'position', 'pos', 'point', 'middle')) ?? readPoint(o);
  let span: number | undefined;
  const from = readPoint(pick(o, 'from', 'start')), to = readPoint(pick(o, 'to', 'end'));
  const ends = from && to ? [from, to] : undefined;
  const box = ends ? undefined : readBox(pick(o, 'box', 'bbox', 'rect'));
  if (ends) { at = { x: (ends[0].x + ends[1].x) / 2, y: (ends[0].y + ends[1].y) / 2 }; span = Math.hypot(ends[1].x - ends[0].x, ends[1].y - ends[0].y); }
  else if (box) { at = { x: (box[0].x + box[2].x) / 2, y: (box[0].y + box[2].y) / 2 }; span = Math.max(box[2].x - box[0].x, box[2].y - box[0].y); }
  let width = readLength(pick(o, 'width_m', 'largeur_m'));
  const loose = readLength(pick(o, 'width', 'w', 'largeur'));
  if (width === undefined && loose !== undefined) {
    if (units === 'm' || loose <= 5) width = loose; else span ??= loose;
  }
  const between = list(pick(o, 'between', 'rooms', 'connects', 'entre')).flatMap((v) => (typeof v === 'string' ? v.split(/\s*(?:\/|&|<->|->|\|)\s*/) : [v])).map(roomRef);
  const room = pick(o, 'room', 'in', 'piece');
  if (!between.length && room !== undefined) {
    between.push(roomRef(room));
    const other = typeof pick(o, 'to') === 'string' ? pick(o, 'to') : pick(o, 'to_room', 'towards', 'vers');
    if (other !== undefined) between.push(roomRef(other));
  }
  const along = readLength(pick(o, 'along', 'fraction', 'ratio'));
  const entry = pick(o, 'entry', 'entrance', 'main') === true || /entr|front|main/.test(normalizeName(word));
  const side = SIDES[normalizeName(String(pick(o, 'side', 'wall', 'mur') ?? ''))];
  if (!at && !between.length) return null;
  return {
    kind,
    ...(at ? { at } : {}), ...(width ? { width } : {}), ...(span ? { span } : {}),
    ...(between.length ? { between } : {}), ...(side ? { side } : {}),
    ...(along !== undefined && along >= 0 && along <= 1 ? { along } : {}),
    ...(entry && kind === 'door' ? { entry: true } : {}),
  };
}

function readFloor(raw: Record<string, unknown>, units: 'm' | 'image'): BriefFloor {
  const rooms = list(pick(raw, 'rooms', 'pieces')).map(readRoom).filter((r): r is BriefRoom => !!r);
  const openings = [
    ...list(pick(raw, 'openings', 'ouvertures')).map((o) => readOpening(o, 'door', units)),
    ...list(pick(raw, 'doors', 'portes')).map((o) => readOpening(o, 'door', units)),
    ...list(pick(raw, 'windows', 'fenetres', 'fenêtres')).map((o) => readOpening(o, 'window', units)),
  ].filter((o): o is BriefOpening => !!o);
  // « open_to » sur une pièce : une cuisine ouverte sur le salon.
  list(pick(raw, 'rooms', 'pieces')).forEach((r) => {
    const o = obj(r);
    const name = o && text(pick(o, 'name', 'label', 'nom'));
    if (!o || !name) return;
    for (const other of list(pick(o, 'open_to', 'opento', 'open', 'ouvert_sur'))) {
      const ref = typeof other === 'string' ? roomRef(other) : '';
      if (ref) openings.push({ kind: 'open', between: [name, ref] });
    }
  });
  const stairs = list(pick(raw, 'stairs', 'staircase', 'escalier', 'escaliers')).flatMap((s): BriefStairs[] => {
    const o = obj(s);
    if (!o) return [];
    const box = readBox(pick(o, 'box', 'bbox', 'rect')) ?? undefined;
    const at = readPoint(pick(o, 'at', 'center', 'position')) ?? (box ? { x: (box[0].x + box[2].x) / 2, y: (box[0].y + box[2].y) / 2 } : readPoint(o));
    if (!at) return [];
    const shape = normalizeName(String(pick(o, 'shape', 'type') ?? ''));
    const rotation = readLength(pick(o, 'rotation', 'angle'))
      ?? ({ right: 0, east: 0, down: 90, bottom: 90, south: 90, left: 180, west: 180, up: 270, top: 270, north: 270 } as Record<string, number>)[normalizeName(String(pick(o, 'direction', 'goes', 'climbs') ?? ''))]
      ?? (box ? (box[2].x - box[0].x >= box[2].y - box[0].y ? 0 : 90) : undefined);
    return [{
      at, ...(rotation !== undefined ? { rotation } : {}),
      ...(/spiral|colima|round|helic/.test(shape) ? { shape: 'spiral' as const } : /^u|double|demi/.test(shape) ? { shape: 'u' as const } : /^l|quart/.test(shape) ? { shape: 'l' as const } : {}),
    }];
  });
  const lights = list(pick(raw, 'lights', 'lamps', 'lumieres', 'lampes')).flatMap((l): BriefLight[] => {
    if (typeof l === 'string') return l.includes('.') ? [{ entity: l }] : [];
    const o = obj(l);
    if (!o) return [];
    const at = readPoint(pick(o, 'at', 'position', 'center')) ?? readPoint(o);
    const entity = text(pick(o, 'entity', 'entity_id')), room = text(pick(o, 'room', 'area', 'piece')), item = text(pick(o, 'item', 'model', 'type', 'kind'));
    return entity || room || at ? [{ ...(room ? { room } : {}), ...(at ? { at } : {}), ...(entity ? { entity } : {}), ...(item ? { item } : {}) }] : [];
  });
  const items = list(pick(raw, 'furniture', 'items', 'meubles')).flatMap((l): BriefItem[] => {
    const o = obj(l);
    const item = o && text(pick(o, 'item', 'name', 'type', 'model'));
    if (!o || !item) return [];
    const at = readPoint(pick(o, 'at', 'position', 'center')) ?? readPoint(o);
    const room = text(pick(o, 'room', 'piece')), rotation = readLength(pick(o, 'rotation', 'angle')), entity = text(pick(o, 'entity', 'entity_id'));
    return [{ item, ...(room ? { room } : {}), ...(at ? { at } : {}), ...(rotation !== undefined ? { rotation } : {}), ...(entity ? { entity } : {}) }];
  });
  const level = readLength(pick(raw, 'level', 'niveau', 'index'));
  const wallHeight = readLength(pick(raw, 'wall_height_m', 'wall_height', 'ceiling_height', 'height_m'));
  return {
    name: text(pick(raw, 'name', 'label', 'nom')),
    ...(level !== undefined ? { level: Math.round(level) } : {}),
    ...(wallHeight && wallHeight > 1.5 && wallHeight < 8 ? { wallHeight } : {}),
    rooms, openings, stairs, lights, items,
  };
}

/** La description d'une maison, depuis le texte d'une IA ou un objet déjà lu. */
export function readBrief(input: unknown): HomeBrief {
  let raw = typeof input === 'string' ? extractJson(input) : input;
  if (Array.isArray(raw)) raw = { rooms: raw };
  let o = obj(raw);
  if (!o) throw new BriefError('no-json');
  // La maison emballée dans un champ : { "house": { … } }.
  const inner = obj(pick(o, 'home', 'house', 'plan', 'brief', 'data'));
  if (inner && !pick(o, 'rooms', 'floors')) o = inner;
  const word = normalizeName(String(pick(o, 'units', 'unit', 'unite') ?? ''));
  const units: HomeBrief['units'] = /image|pixel|px|norm|1000/.test(word) ? 'image' : 'm';
  const levels = list(pick(o, 'floors', 'levels', 'etages', 'étages')).map(obj).filter((f): f is Record<string, unknown> => !!f);
  const floors = (levels.length ? levels : [o]).map((f) => readFloor(f, units)).filter((f) => f.rooms.length);
  if (!floors.length) throw new BriefError('no-rooms');
  const width = readLength(pick(o, 'width_m', 'total_width_m', 'house_width_m'));
  const notes = text(pick(o, 'notes', 'note', 'comment', 'remarks', 'message'));
  return { units, ...(width && width > 1 ? { width } : {}), floors, ...(notes ? { notes } : {}) };
}
