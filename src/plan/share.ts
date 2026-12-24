/**
 * plan/share.ts — une maison dans un lien.
 *
 * Tout le logement (murs, pièces, meubles, escaliers, couleurs) tient dans ce
 * qui suit le `#` de l'adresse : un navigateur ne l'envoie à aucun serveur, et
 * coller le lien dans la carte suffit pour retrouver la maison. Ce qui est à
 * la personne n'y est pas : ni ses appareils, ni la photo de son plan, ni les
 * modèles de meubles qu'elle a importés.
 *
 * Le format : des colonnes de nombres en centimètres et une table de mots,
 * compressées. Une maison meublée tient en moins de 2 000 caractères, la
 * longueur d'un message Discord.
 *
 * À la lecture, rien n'est cru sur parole, car un lien vient de n'importe qui :
 * les nombres sont bornés, les listes limitées, les textes nettoyés, et seuls
 * les meubles du catalogue passent.
 */

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { catalogItem } from './catalog';
import { floorViews } from './floors';
import { newId, wallLength } from './graph';
import {
  emptyPlan, type DoorStyle, type FacadeMaterial, type FloorMaterial, type OpeningKind, type PlanDoc, type PlanItem,
  type PlanOpening, type PlanStair, type PlanWall, type StairShape, type WindowStyle,
} from './types';

/** La démo en ligne : elle ouvre la maison d'un lien, sans rien installer. */
export const SHARE_URL = 'https://mestrieesteban.github.io/ha-owlnest/';

/**
 * Les mots qui reviennent d'une maison à l'autre, les plus courants à la fin.
 * Ils amorcent la compression, et FONT PARTIE DU FORMAT : en changer un seul
 * rend illisibles tous les liens déjà partagés. Un nouveau meuble n'a pas
 * besoin d'y être, il prend juste un peu plus de place.
 */
const WORDS = 'washer|dryer|q_Couch_Small1|q_Shelf_2|Terrasse|Balcon|Palier|Buanderie|Bureau|Garage|Terrace|Balcony|Landing|Basement|Laundry room|Office|Bathroom|Toilet|Hallway|Kitchen|Living room|Bedroom 3|Bedroom 2|Bedroom 1|Couch_Blue:efe3c5|Wood:d9b48c;Red:8fa3b1;DarkRed:76899a;White:f3f0ea;Grey:ddd8ce|c4c0b8|q_Bathroom_Toilet2|q_Drawer_1|b9a58c|q_Trashcan_Green|q_Bathroom_WashingMachine|a9adb1|carpet:d9b45f;wood:d9b48c|q_Table_RoundSmall|carpet:9db293;wood:d9b48c|Couch_Blue:dfe5d4|q_Couch_Medium2|table|bathroomSinkSquare|bathroomMirror|b8a48a|q_Bathroom_Shower1|q_Couch_Medium1|rugRectangle|carpet:ece4d6;carpetDarker:c9b99f|lampRoundFloor|Wood:d9b48c;Red:d9b45f;DarkRed:b8954a;White:f3f0ea;Grey:ddd8ce|Chambre 3|Chambre 2|Chambre 1|Salle de bain|Cuisine|Couloir|Entrée|Salon|q_Houseplant_5|desk|chairDesk|computerScreen|q_Light_Desk|q_Houseplant_8|q_Bathroom_Toilet|sideTableDrawers|q_Bathroom_Mirror1|q_Bathroom_Bathtub|Couch_Blue:ecdcc6|cabinetTelevision|televisionModern|tableCoffee|kitchenCoffeeMachine|Wood:d9b48c;Red:9db293;DarkRed:809676;White:f3f0ea;Grey:ddd8ce|q_Bathroom_Sink|q_Bed_Single|Couch_Beige:8fa3b1;Couch_BeigeDark:76899a;Couch_Blue:8fa3b1;Couch_Mustard:8fa3b1;Wood:b48a60|q_Light_Ceiling4|kitchenSink|kitchenStove|kitchenFridge|coatRackStanding|p_mirror|rugDoormat|wood:9c8567|c9a27a|cfd3d6|q_Shelf_Large|q_Bookshelf|Wood:d9b48c;Red:cf8863;DarkRed:b06e4b;White:f3f0ea;Grey:ddd8ce|q_Bathroom_Towel|Red:8fa3b1|kitchenCabinetDrawer|kitchenCabinet|sideTable|q_Bed_King|Couch_Blue:b9c6cf|kitchenCabinetUpper|bcd7e0|White:e7cba8|d6cfc4|d8b98f|q_Chair_1|q_Curtains_Double|q_Light_Ceiling3|pottedPlant|plant:6f9f63;wood:e9e4da;woodDark:8a6a4c|q_NightStand_1|lampRoundTable|p_frame|q_Light_Ceiling5|bookcaseClosedDoors|wood:f1f1ed;woodDark:cfcfc8|Wood:d9b48c;Wood_Dark:b48a60;Wood_Light:e7cba8|wood:d9b48c';
const DICT = strToU8(`"${WORDS.split('|').join('","')}","`);

const KINDS: OpeningKind[] = ['door', 'window', 'slider', 'passage'];
const STYLES: (DoorStyle | WindowStyle | undefined)[] = [undefined, 'plain', 'panels', 'glazed', 'entry', 'grid'];
const FLOORS: (FloorMaterial | undefined)[] = [undefined, 'plain', 'wood', 'tiles', 'concrete', 'carpet'];
const FACADES: (FacadeMaterial | undefined)[] = [undefined, 'smooth', 'render', 'brick', 'wood', 'stone'];
const SHAPES: (StairShape | undefined)[] = [undefined, 'straight', 'l', 'u', 'spiral'];
const COVERS: PlanDoc['roofColor'][] = [undefined, 'tile', 'slate', 'zinc'];
const SLOPES: PlanStair['slope'][] = [undefined, 'gentle', 'steep'];

/** Au-delà, ce n'est plus un logement. */
const MOST = { floors: 9, nodes: 900, walls: 1200, rooms: 120, openings: 500, items: 900, stairs: 12, words: 900 };
/** La place réservée au texte décompressé : un lien piégé ne peut pas remplir la mémoire. */
const ROOM = 1 << 20;

const cm = (v: number) => Math.round(v * 100);
/** Une hauteur qu'on peut ne pas donner : 0 veut dire « comme d'habitude », 1 le ras du sol (le bord ouvert d'une terrasse). */
const given = (v?: number) => (v === undefined ? 0 : cm(v) + 1);

// ── Écrire ─────────────────────────────────────────────────────────────────

/** `#d9b48c` → `d9b48c` ; rien pour tout ce qui n'est pas une couleur simple. */
const bareColor = (c?: string) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1).toLowerCase() : '');

/** Une colonne vide ne coûte qu'un chiffre. */
const column = (list: number[]): number[] | 0 => (list.some((v) => v !== 0) ? list : 0);

/** Le logement, en un court texte à mettre dans une adresse. */
export function packHome(plan: PlanDoc): string {
  // La place 0 veut dire « rien ».
  const words = [''], at = new Map([['', 0]]);
  const word = (s: string): number => {
    let i = at.get(s);
    if (i === undefined) { i = words.push(s) - 1; at.set(s, i); }
    return i;
  };
  const floors = floorViews(plan, '').map(({ doc, name, elevation }) => {
    const node = new Map(doc.nodes.map((n, i) => [n.id, i])), wall = new Map(doc.walls.map((w, i) => [w.id, i]));
    const holes = doc.openings.filter((o) => wall.has(o.wall)), items = (doc.items ?? []).filter((i) => catalogItem(i.model));
    return [
      word(name), cm(elevation), cm(doc.wallHeight), Math.round(doc.wallThickness * 1000),
      [doc.nodes.map((n) => cm(n.x)), doc.nodes.map((n) => cm(n.y))],
      [doc.walls.map((w) => node.get(w.a) ?? -1), doc.walls.map((w) => node.get(w.b) ?? -1),
        column(doc.walls.map((w) => Math.round((w.thickness ?? 0) * 1000))), column(doc.walls.map((w) => given(w.height)))],
      [doc.rooms.map((r) => word(r.name)), doc.rooms.map((r) => cm(r.seed.x)), doc.rooms.map((r) => cm(r.seed.y)),
        column(doc.rooms.map((r) => word(bareColor(r.floor)))), column(doc.rooms.map((r) => FLOORS.indexOf(r.floorMaterial))), column(doc.rooms.map((r) => word(bareColor(r.wall))))],
      [holes.map((o) => KINDS.indexOf(o.kind)), holes.map((o) => wall.get(o.wall)!), holes.map((o) => cm(o.offset)), holes.map((o) => cm(o.width)),
        holes.map((o) => cm(o.height)), holes.map((o) => cm(o.sill)), holes.map((o) => (o.hinge === 'end' ? 1 : 0) + (o.swing === 'back' ? 2 : 0) + (o.double ? 4 : 0)),
        column(holes.map((o) => STYLES.indexOf(o.style))), column(holes.map((o) => word(bareColor(o.color))))],
      [items.map((i) => word(i.model)), items.map((i) => cm(i.x)), items.map((i) => cm(i.y)), column(items.map((i) => Math.round(i.rotation * 10) / 10)),
        column(items.map((i) => word(Object.entries(i.colors ?? {}).filter(([k, c]) => /^[\w .-]{1,40}$/.test(k) && bareColor(c)).map(([k, c]) => `${k}:${bareColor(c)}`).join(';')))),
        column(items.map((i) => word(i.size ? i.size.map(cm).join('x') : ''))),
        column(items.map((i) => given(i.elevation))), column(items.map((i) => cm(i.scale ?? 0)))],
      (doc.stairs ?? []).map((s) => [cm(s.x), cm(s.y), Math.round(s.rotation * 10) / 10, cm(s.width), SHAPES.indexOf(s.shape), s.turn === 'left' ? 1 : 0, SLOPES.indexOf(s.slope)]),
    ];
  });
  const look = [word(bareColor(plan.outside)), FACADES.indexOf(plan.facade), plan.plinth ? 1 : 0, plan.roof === 'hip' ? 1 : 0, COVERS.indexOf(plan.roofColor)];
  return `1.${toText(deflateSync(strToU8(JSON.stringify([words, floors, look])), { level: 9, mem: 12, dictionary: DICT }))}`;
}

/** Le lien qui montre ce logement dans la démo en ligne, et que la carte sait relire. */
export function homeLink(plan: PlanDoc, page = SHARE_URL): string {
  return `${page.split('#')[0]}#home=${packHome(plan)}`;
}

// ── Lire ───────────────────────────────────────────────────────────────────

const list = (v: unknown, most: number): unknown[] => (Array.isArray(v) ? v.slice(0, most) : []);
const num = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);
/** Un point du plan : à 500 m du centre, on n'est plus chez soi. */
const metres = (v: unknown) => num(v, -50_000, 50_000) / 100;
const pick = <T>(from: readonly T[], v: unknown): T | undefined => from[num(v, 0, from.length - 1) | 0];
/** Un rang dans une liste ; `"length"` n'en est pas un. */
const nth = <T>(from: readonly T[], v: unknown): T | undefined => (typeof v === 'number' ? from[v] : undefined);

/** Relit un logement ; rien s'il est abîmé ou d'une version qu'on ne connaît pas. */
export function unpackHome(code: string): PlanDoc | null {
  const packed = /^1\.([\w-]{8,60000})$/.exec(code.trim())?.[1];
  if (!packed) return null;
  try {
    const raw: unknown = JSON.parse(strFromU8(inflateSync(fromText(packed), { dictionary: DICT, out: new Uint8Array(ROOM) })));
    if (!Array.isArray(raw)) return null;
    const words = list(raw[0], MOST.words).map((w) => (typeof w === 'string' ? w : ''));
    const word = (i: unknown) => words[num(i, 0, MOST.words) | 0] ?? '';
    // Un nom s'affiche : pas de quoi écrire une balise, ni un roman.
    const name = (i: unknown) => word(i).replace(/[<>"`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const color = (i: unknown) => (/^[0-9a-f]{6}$/.test(word(i)) ? `#${word(i)}` : undefined);

    const floors = list(raw[1], MOST.floors).map((f) => readFloor(f, word, name, color)).filter((f) => f.doc.walls.length || f.elevation === 0);
    const ground = floors.find((f) => f.elevation === 0) ?? floors[0];
    if (!ground?.doc.walls.length) return null;
    const look = list(raw[2], 5), outside = color(look[0]), facade = pick(FACADES, look[1]), roofColor = pick(COVERS, look[4]);
    return {
      ...ground.doc,
      ...(outside ? { outside } : {}), ...(facade ? { facade } : {}), ...(look[2] === 1 ? { plinth: true } : {}),
      ...(look[3] === 1 ? { roof: 'hip' as const } : {}), ...(roofColor ? { roofColor } : {}),
      ...(ground.name ? { groundName: ground.name } : {}),
      ...(floors.length > 1 ? { floors: floors.filter((f) => f !== ground).map((f) => ({ id: newId('f'), name: f.name, elevation: f.elevation, doc: f.doc })) } : {}),
    };
  } catch {
    return null;
  }
}

function readFloor(v: unknown, word: (i: unknown) => string, name: (i: unknown) => string, color: (i: unknown) => string | undefined): { name: string; elevation: number; doc: PlanDoc } {
  const f = list(v, 10), doc = emptyPlan();
  doc.wallHeight = num(f[2], 100, 1000) / 100 || 2.5;
  doc.wallThickness = num(f[3], 20, 1000) / 1000 || 0.15;
  /** Des colonnes rangées par ligne : la première dit combien il y en a. */
  const rows = (table: unknown, most: number): ((k: number) => unknown)[] => {
    const cols = list(table, 12);
    return list(cols[0], most).map((_, i) => (k: number) => (Array.isArray(cols[k]) ? (cols[k] as unknown[])[i] : 0));
  };

  doc.nodes = rows(f[4], MOST.nodes).map((c) => ({ id: newId('n'), x: metres(c(0)), y: metres(c(1)) }));
  const walls = rows(f[5], MOST.walls).map((c): PlanWall | null => {
    const a = nth(doc.nodes, c(0)), b = nth(doc.nodes, c(1)), thick = num(c(2), 0, 1000) / 1000, high = num(c(3), 0, 1001);
    if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) < 0.02) return null;
    return { id: newId('w'), a: a.id, b: b.id, ...(thick ? { thickness: Math.max(0.02, thick) } : {}), ...(high ? { height: (high - 1) / 100 } : {}) };
  });
  doc.walls = walls.filter((w): w is PlanWall => !!w);
  doc.rooms = rows(f[6], MOST.rooms).map((c) => {
    const floor = color(c(3)), floorMaterial = pick(FLOORS, c(4)), wall = color(c(5));
    return { id: newId('r'), name: name(c(0)), seed: { x: metres(c(1)), y: metres(c(2)) }, ...(floor ? { floor } : {}), ...(floorMaterial ? { floorMaterial } : {}), ...(wall ? { wall } : {}) };
  });
  doc.openings = rows(f[7], MOST.openings).flatMap((c): PlanOpening[] => {
    const wall = nth(walls, c(1)), width = num(c(3), 20, 2000) / 100, bits = num(c(6), 0, 7) | 0, style = pick(STYLES, c(7)), tint = color(c(8));
    if (!wall) return [];
    const room = wallLength(doc, wall) - width;
    if (!width || room < -0.02) return [];
    return [{
      id: newId('o'), kind: pick(KINDS, c(0))!, wall: wall.id, offset: Math.min(width / 2 + Math.max(0, room), Math.max(width / 2, num(c(2), 0, 50_000) / 100)), width,
      height: num(c(4), 20, 1000) / 100 || 2, sill: num(c(5), 0, 900) / 100, hinge: bits & 1 ? 'end' : 'start', swing: bits & 2 ? 'back' : 'front',
      ...(bits & 4 ? { double: true } : {}), ...(style ? { style } : {}), ...(tint ? { color: tint } : {}),
    }];
  });
  const items = rows(f[8], MOST.items).flatMap((c): PlanItem[] => {
    const model = word(c(0)), size = word(c(5)).split('x').map(Number), high = num(c(6), -1000, 2000), scale = num(c(7), 0, 1000) / 100;
    if (!catalogItem(model)) return [];
    const colors = Object.fromEntries(word(c(4)).split(';').slice(0, 12).flatMap((q) => { const m = /^([\w .-]{1,40}):([0-9a-f]{6})$/.exec(q); return m ? [[m[1], `#${m[2]}`]] : []; }));
    const sized = size.length === 3 && size.every((s) => s >= 1 && s <= 2000) ? size.map((s) => s / 100) as [number, number, number] : undefined;
    return [{
      id: newId('i'), model, x: metres(c(1)), y: metres(c(2)), rotation: num(c(3), -3600, 3600),
      ...(Object.keys(colors).length ? { colors } : {}), ...(sized ? { size: sized } : {}),
      ...(high ? { elevation: (high - 1) / 100 } : {}), ...(scale ? { scale: Math.max(0.05, scale) } : {}),
    }];
  });
  if (items.length) doc.items = items;
  const stairs = list(f[9], MOST.stairs).map((v2): PlanStair => {
    const s = list(v2, 7), shape = pick(SHAPES, s[4]), slope = pick(SLOPES, s[6]);
    return {
      id: newId('s'), x: metres(s[0]), y: metres(s[1]), rotation: num(s[2], -3600, 3600), width: num(s[3], 30, 500) / 100 || 0.8,
      ...(shape ? { shape } : {}), ...(s[5] === 1 ? { turn: 'left' as const } : {}), ...(slope ? { slope } : {}),
    };
  });
  if (stairs.length) doc.stairs = stairs;
  return { name: name(f[0]), elevation: metres(f[1]), doc };
}

/**
 * La maison d'un lien, où qu'il soit dans un texte : `null` s'il n'y en a pas,
 * `undefined` s'il est coupé ou illisible.
 */
export function homeInText(text: string): PlanDoc | null | undefined {
  const code = /[#?&]home=([\w.-]+)/.exec(text)?.[1];
  // Un point collé au lien, en fin de phrase, n'en fait pas partie.
  return code === undefined ? null : unpackHome(code.replace(/[.-]+$/, '')) ?? unpackHome(code) ?? undefined;
}

// ── Des octets dans une adresse ────────────────────────────────────────────

/** Base64 sans les trois signes qu'une adresse abîme. */
function toText(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromText(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
