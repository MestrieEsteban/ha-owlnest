/**
 * plan/arrange.ts — ranger des pièces comme un architecte.
 *
 * `describe.ts` dit ce que la personne veut (« 70 m², deux chambres, cuisine
 * ouverte ») ; ici on en fait un plan qui tient debout, sans IA.
 *
 * Tous les logements ordinaires se ressemblent : une bande de pièces le long
 * de chaque façade, et de quoi circuler entre les deux.
 *
 *     ┌───────────┬─────────┬─────────┐
 *     │   salon   │ chambre │ chambre │   la bande du haut
 *     ├──────┬────┴─┬───────┴─────────┤
 *     │cuisine│entrée│     couloir     │
 *     │      │      ├──────┬───┬──────┤   la bande du bas
 *     │      │      │ bain │wc │bureau│
 *     └──────┴──────┴──────┴───┴──────┘
 *
 * Ce qui change d'un logement à l'autre, c'est qui va où, et les profondeurs :
 * on essaie toutes les combinaisons (quelques dizaines de milliers, en
 * quelques dizaines de millisecondes) et on garde la mieux notée. Rien n'est
 * tiré au sort : la même phrase donne toujours la même maison, et « une autre
 * idée » prend la suivante.
 */

import type { RoomType } from './rooms';
import { USUAL_AREA, type HomeWish, type WishRoom } from './describe';

interface Room extends WishRoom { want: number; fixed: boolean }
interface Rect { x0: number; y0: number; x1: number; y1: number }
interface Put extends Rect { room: Room }
/** Une place dans une bande : une pièce, ou deux petites l'une derrière l'autre. */
type Cell = Room | [Room, Room];
/**
 * De chaque côté de l'entrée : 0, pas de couloir ; 1, il va jusqu'au bout ; 2,
 * il s'arrête à la porte de la dernière pièce, qui prend toute la profondeur ;
 * 3, un renfoncement devant une seule petite pièce (des toilettes à côté de
 * l'escalier).
 */
type Way = 0 | 1 | 2 | 3;
/** Qui va où : la bande du haut, puis de part et d'autre de l'entrée en bas (à gauche, du bord vers l'entrée ; à droite, de l'entrée vers le bord). */
interface Bands { head: Room[]; left: Cell[]; right: Cell[]; ways: [Way, Way] }

/** Un niveau rangé, en mètres. */
interface Level { put: Put[]; w: number; d1: number; d: number; hall: Rect; corridors: Rect[]; score: number; key: string }

/** Un vrai contact entre deux pièces : de quoi mettre une porte. */
const DOOR = 0.98;
const CORRIDOR = 1.15;
/** Profondeur d'une petite pièce au fond d'un renfoncement. */
const NOOK = 1.95;
/** L'escalier en U, et de quoi passer à côté. */
const STAIR = { w: 1.9, d: 2.65 };
const STAIR_HALL = { w: 3.25, d: 3.85 };
/** Le colimaçon des petites maisons. */
const SPIRAL_HALL = { w: 2.7, d: 2.9 };

/** Ce qu'une pièce supporte : son plus petit côté, et sa forme la plus allongée. */
const SHAPE: Record<RoomType, { min: number; slim: number }> = {
  living: { min: 3.5, slim: 1.6 }, kitchen: { min: 2.1, slim: 1.8 }, dining: { min: 2.8, slim: 1.6 }, bedroom: { min: 2.7, slim: 1.45 },
  bathroom: { min: 1.7, slim: 1.8 }, toilet: { min: 0.95, slim: 2.4 }, entrance: { min: 1.45, slim: 2.6 }, corridor: { min: 1, slim: 9 },
  office: { min: 2.3, slim: 1.6 }, laundry: { min: 1.5, slim: 2 }, garage: { min: 3, slim: 2.1 }, terrace: { min: 1.2, slim: 4 }, storage: { min: 1.2, slim: 2.4 },
};
/** Comment chaque pièce prend la place en plus : le salon beaucoup, les toilettes à peine. */
const GROWS: Record<RoomType, number> = {
  living: 1.25, dining: 1, kitchen: 0.75, bedroom: 0.7, office: 0.65, bathroom: 0.5, entrance: 0.4, laundry: 0.5, storage: 0.5, toilet: 0.12, corridor: 0, garage: 0, terrace: 0,
};
/** En dessous, on ne loge plus ce qui fait la pièce : un lit, une douche, un plan de travail. */
const LEAST: Partial<Record<RoomType, number>> = { living: 14, kitchen: 5, bedroom: 8.5, bathroom: 3.6, toilet: 1.5, office: 6, dining: 8 };
/** Plus à l'étroit que ça, la surface demandée est une erreur. */
const CRAMPED = 0.7;
/** Les petites pièces sans fenêtre obligée : contre l'entrée ou le couloir. */
const WET: RoomType[] = ['bathroom', 'toilet', 'laundry', 'storage'];

const areaOf = (r: Rect) => (r.x1 - r.x0) * (r.y1 - r.y0);
/** Longueur de mur commune à deux rectangles. */
function contact(a: Rect, b: Rect): number {
  if (Math.abs(a.x1 - b.x0) < 0.01 || Math.abs(b.x1 - a.x0) < 0.01) return Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  if (Math.abs(a.y1 - b.y0) < 0.01 || Math.abs(b.y1 - a.y0) < 0.01) return Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  return 0;
}

// ── 1. Le programme : quelles pièces, à quel niveau, de quelle taille ───────

const usualOf = (r: WishRoom) => USUAL_AREA[r.type] * (r.scale ?? 1);
const sized = (r: WishRoom): Room => ({ ...r, want: r.area ?? usualOf(r), fixed: r.area !== undefined });
/** La surface demandée, dite telle quelle ou par la largeur et la profondeur de la maison. */
const surface = (wish: HomeWish) => wish.area ?? (wish.size ? Math.round(wish.size.w * wish.size.d * Math.max(1, wish.levels ?? 1)) : undefined);

/**
 * Complète ce que la phrase ne dit pas : un logement a toujours de quoi vivre,
 * cuisiner et se laver. Le résultat se relit et se corrige comme une demande.
 */
export function complete(wish: HomeWish): HomeWish {
  const no = new Set(wish.without ?? []), rooms = wish.rooms.map((r) => ({ ...r }));
  const count = (type: RoomType) => rooms.filter((r) => r.type === type).length;
  const S = surface(wish), levels = Math.min(3, Math.max(1, wish.levels ?? 1)), beds = count('bedroom');
  // Combien de chambres quand on ne le dit pas : ce qui se fait pour cette surface.
  const usual = S === undefined ? (rooms.length ? 1 : 2) : S < 36 ? 0 : S < 56 ? 1 : S < 82 ? 2 : S < 115 ? 3 : S < 155 ? 4 : 5;
  // « T4 avec un bureau » : le bureau est l'une des quatre pièces.
  const target = wish.bedrooms !== undefined ? wish.bedrooms - count('office') : beds || no.has('bedroom') ? beds : usual;
  for (let i = beds; i < target; i++) rooms.push({ type: 'bedroom' });
  const asleep = Math.max(target, beds);
  if (!count('living') && !no.has('living')) rooms.unshift({ type: 'living' });
  // Un petit studio cuisine dans sa pièce principale.
  const tiny = asleep === 0 && levels === 1 && (S ?? 28) < 34;
  if (!count('kitchen') && !no.has('kitchen') && !tiny) rooms.push({ type: 'kitchen' });
  const wash = (levels > 1 && (S ?? 0) > 170) || asleep > 4 ? 2 : 1;
  if (!count('bathroom')) for (let i = 0; i < wash; i++) rooms.push({ type: 'bathroom' });
  if (!count('toilet') && !no.has('toilet') && (asleep >= 2 || levels > 1 || (S ?? 0) > 60)) rooms.push({ type: 'toilet' });
  if (!count('entrance')) rooms.push({ type: 'entrance' });
  const { bedrooms: _, ...rest } = wish;
  return { ...rest, ...(tiny && S === undefined ? { area: 28 } : {}), levels, open: wish.open ?? (!count('dining') || asleep < 3), rooms };
}

/** Les pièces de chaque niveau, celles du sous-sol, et celles qui s'accolent à la maison. */
function program(wish: HomeWish): { floors: Room[][]; under: Room[]; side: Room[] } {
  const levels = wish.levels ?? 1, rooms = wish.rooms.map(sized);
  const out = (r: Room) => r.type === 'terrace' || (r.type === 'garage' && (r.level ?? 0) >= 0);
  const floors = Array.from({ length: levels }, () => [] as Room[]);
  for (const r of rooms) {
    if (r.level === -1 || out(r) || r.type === 'corridor') continue;
    // À l'étage : les chambres et la salle de bain, sauf ce que la personne a placé.
    const up = r.level ?? (r.type === 'bedroom' || r.type === 'bathroom' ? 1 : 0);
    floors[r.type === 'entrance' ? 0 : Math.min(up, levels - 1)].push(r);
  }
  if (levels === 3 && !floors[2].length) {
    // Le dernier niveau reprend la moitié des chambres.
    const beds = floors[1].filter((r) => r.type === 'bedroom');
    floors[2] = beds.slice(Math.ceil(beds.length / 2));
    floors[1] = floors[1].filter((r) => !floors[2].includes(r));
    if (!floors[2].length) floors[2].push(sized({ type: 'bedroom' }));
  }
  // De quoi se laver à chaque étage où l'on dort.
  for (let k = 1; k < levels; k++) if (!floors[k].some((r) => r.type === 'bathroom')) floors[k].push(sized({ type: 'bathroom' }));
  return { floors, under: rooms.filter((r) => r.level === -1), side: rooms.filter((r) => r.level !== -1 && out(r)) };
}

/** Répartit `total` m² : les pièces dont la taille est donnée la gardent, les autres se partagent le reste. */
function share(rooms: Room[], total: number): void {
  const free = rooms.filter((r) => !r.fixed);
  const left = total - rooms.filter((r) => r.fixed).reduce((s, r) => s + r.want, 0);
  if (!free.length || left <= 0) return;
  const at = (f: number) => free.reduce((s, r) => s + usualOf(r) * f ** GROWS[r.type], 0);
  let lo = 0.05, hi = 12;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (at(mid) < left) lo = mid; else hi = mid; }
  for (const r of free) r.want = usualOf(r) * lo ** GROWS[r.type];
}

// ── 2. Un niveau : essayer, noter, garder le meilleur ──────────────────────

interface Need {
  rooms: Room[];
  open: boolean;
  /** Il y a un escalier dans l'entrée. */
  stairs: typeof STAIR_HALL | null;
  /** Surface exacte de ce niveau, quand elle est connue. */
  area?: number;
  /** Largeur et profondeur imposées. */
  frame?: { w: number; d: number };
  /** Un étage : il se pose sur le niveau d'en dessous. */
  on?: Level;
}

const steps = (from: number, to: number, by: number) => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => Math.round((from + i * by) * 100) / 100);
/** Deux pièces de même sorte et de même taille se valent, quel que soit leur nom : inutile d'essayer les deux. */
const tag = (r: Room) => `${r.type}${Math.round(r.want * 10)}`;
const byArea = (a: Room, b: Room) => a.want - b.want;

/** Toutes les façons de répartir des pièces entre `n` places, sans les doublons. */
function deals(rooms: Room[], n: number): Room[][][] {
  const out: Room[][][] = [], seen = new Set<string>();
  const total = n ** Math.min(rooms.length, 9);
  for (let code = 0; code < total; code++) {
    const places = Array.from({ length: n }, () => [] as Room[]);
    let c = code;
    for (const r of rooms) { places[c % n].push(r); c = Math.floor(c / n); }
    const key = places.map((p) => p.map(tag).sort().join()).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(places);
  }
  return out;
}

/** Les petites pièces d'abord, contre l'entrée ; et, si elles sont plusieurs, deux l'une derrière l'autre. */
function rows(rooms: Room[]): Cell[][] {
  const wet = rooms.filter((r) => WET.includes(r.type)).sort(byArea), dry = rooms.filter((r) => !WET.includes(r.type)).sort(byArea);
  const out: Cell[][] = [[...wet, ...dry]];
  if (wet.length > 1) {
    out.push([...wet.slice(1), wet[0], ...dry]);
    const [a, b, ...rest] = wet;
    out.push([[a, b], ...rest, ...dry], [[b, a], ...rest, ...dry]);
  }
  return out;
}

/** Les circulations possibles devant ces pièces. */
const waysFor = (cells: Cell[]): Way[] => {
  if (!cells.length) return [0];
  const only = cells.length === 1 && !Array.isArray(cells[0]) ? cells[0] : null;
  return only && WET.includes(only.type) ? [0, 1, 2, 3] : [0, 1, 2];
};

function arrangeLevel(need: Need): Level[] {
  const { rooms, on, stairs, frame } = need;
  const living = rooms.find((r) => r.type === 'living'), kitchen = rooms.find((r) => r.type === 'kitchen');
  const hallRoom: Room = rooms.find((r) => r.type === 'entrance') ?? { type: on ? 'corridor' : 'entrance', want: 5, fixed: false };
  const rest = rooms.filter((r) => r !== living && r !== kitchen && r !== hallRoom);
  const best = new Map<string, Level>();
  const total = rooms.reduce((s, r) => s + r.want, 0) + (rooms.includes(hallRoom) ? 0 : hallRoom.want);

  const bands: Bands[] = [];
  if (on) {
    for (const [head, left, right] of deals(rest, 3)) {
      if (!head.length || (left.length > 0) !== (on.hall.x0 > 0.01)) continue;
      const up = [...head].sort(byArea);
      for (const h of head.length > 1 ? [up, [...up].reverse()] : [up]) for (const l of rows(left)) for (const r of rows(right)) {
        for (const wl of waysFor(l)) for (const wr of waysFor(r)) {
          bands.push({ head: h, left: [...l].reverse(), right: r, ways: [wl, wr] });
        }
      }
    }
  } else {
    // En bas : le salon et la salle à manger sur le jardin, la cuisine contre l'entrée.
    const wet = rest.filter((r) => WET.includes(r.type)), dry = rest.filter((r) => !WET.includes(r.type));
    for (const [top, low] of deals(dry, 2)) {
      const eat = top.filter((r) => r.type === 'dining'), quiet = top.filter((r) => r.type !== 'dining').sort(byArea);
      const head = [...(living ? [living] : []), ...eat, ...quiet];
      if (!head.length) continue;
      const lefts: Room[][] = !kitchen ? [[]] : [[kitchen], ...wet.filter((r) => r.type === 'laundry').map((r) => [r, kitchen]), ...low.filter((r) => r.type === 'dining').map((r) => [kitchen, r])];
      for (const left of lefts) for (const right of rows([...wet, ...low].filter((r) => !left.includes(r)))) {
        for (const way of waysFor(right)) bands.push({ head, left, right, ways: [0, way] });
      }
    }
  }
  // Sans couloir, seule la pièce contre l'entrée a une porte.
  const usable = bands.filter((b) => !b.ways.some((way, side) => way === 0 && (side ? b.right : b.left).length > 1 && (on || side)));

  /** Essaie ces répartitions à toutes les profondeurs, de `by` en `by` mètres. */
  const search = (list: Bands[], by: number): Map<Bands, number> => {
    const notes = new Map<Bands, number>();
    for (const d1 of on ? [on.d1] : steps(2.7, frame ? Math.max(4.9, frame.d - 2.6) : 4.9, by)) {
      for (const dB of on ? [on.d - on.d1] : frame ? [Math.round((frame.d - d1) * 100) / 100] : steps(1.7, 4.7, by)) {
        if (!on && dB < (stairs?.d ?? 1.7)) continue;
        for (const b of list) {
          const corridor = b.ways.some((w) => w > 0);
          if (corridor && dB - CORRIDOR < (b.ways.includes(3) ? NOOK + 0.3 : 1.6)) continue;
          const w = on?.w ?? frame?.w ?? (need.area ?? total + (corridor ? 4 : 0)) / (d1 + dB);
          if (w < 3 || w > 26) continue;
          const lv = compose(b, hallRoom, d1, dB, w, stairs?.w ?? 0, on);
          if (!lv) continue;
          lv.score = judge(lv, need, living, kitchen, total);
          if (lv.score < (notes.get(b) ?? Infinity)) notes.set(b, lv.score);
          const old = best.get(lv.key);
          if (!old || lv.score < old.score) best.set(lv.key, lv);
        }
      }
    }
    return notes;
  };
  // Une grande maison a des milliers de répartitions : un premier tour à grands
  // pas, et on ne peaufine que les meilleures.
  let list = usable;
  if (!on && list.length > 250) {
    const notes = search(list, 0.6);
    list = [...notes].sort((a, b) => a[1] - b[1]).slice(0, 60).map(([b]) => b);
    best.clear();
  }
  search(list, 0.2);
  return [...best.values()].sort((a, b) => a.score - b.score);
}

const wantOf = (c: Cell) => (Array.isArray(c) ? c[0].want + c[1].want : c.want);

/** Pose les pièces d'une répartition, en mètres. */
function compose(b: Bands, hallRoom: Room, d1: number, dB: number, width: number, hallMin: number, on?: Level): Level | null {
  const d = d1 + dB, sides = [b.left, b.right];
  const full = (side: number, i: number) => b.ways[side] === 0 || (b.ways[side] === 2 && i === (side ? b.right.length - 1 : 0));
  /** Profondeur du couloir ; celle d'un renfoncement laisse juste la place de la petite pièce. */
  const lane = (side: number) => (b.ways[side] === 3 ? dB - NOOK : CORRIDOR);
  const wide = (side: number, i: number) => wantOf(sides[side][i]) / (full(side, i) ? dB : dB - lane(side));
  const need = sides.map((cells, side) => cells.reduce((s, _, i) => s + wide(side, i), 0));
  const headNeed = b.head.reduce((s, r) => s + r.want / d1, 0);

  // L'entrée d'abord ; les autres se partagent ce qui reste de chaque côté.
  let w = width, x0: number, x1: number;
  if (on) {
    ({ x0, x1 } = on.hall);
    // Un étage plus petit laisse un toit plat ; plus grand, il se serre dans les murs du dessous.
    w = Math.min(on.w, Math.max(x1 + (b.right.length ? Math.max(need[1], 1.6) : 0), headNeed));
    if (on.w - w < 0.8) w = on.w;
    if (b.right.length && w - x1 < 0.9) return null;
  } else {
    const hallW = Math.max(hallMin, SHAPE.entrance.min, Math.min(hallRoom.want / dB, 2.6)), room = w - hallW, sum = need[0] + need[1];
    if (room < 0 || (!sum && room > 0.01)) return null;
    x0 = sum ? (room * need[0]) / sum : 0;
    x1 = x0 + hallW;
  }
  const put: Put[] = [], corridors: Rect[] = [];
  const add = (cell: Cell, x: number, y: number, xx: number) => {
    if (!Array.isArray(cell)) { put.push({ room: cell, x0: x, y0: y, x1: xx, y1: d }); return; }
    // Deux petites pièces l'une derrière l'autre : chacune sa part, mais de quoi tenir debout.
    const [a, c] = cell, deep = d - y, least = 1.05;
    const cut = y + Math.min(deep - least, Math.max(least, (deep * a.want) / (a.want + c.want)));
    put.push({ room: a, x0: x, y0: y, x1: xx, y1: cut }, { room: c, x0: x, y0: cut, x1: xx, y1: d });
  };
  const hall: Rect = { x0, y0: d1, x1, y1: d };
  sides.forEach((cells, side) => {
    const from = side ? x1 : 0, room = side ? w - x1 : x0;
    if (!cells.length) return;
    let x = from, lo = from, hi = from + room;
    cells.forEach((cell, i) => {
      const xx = x + (wide(side, i) * room) / need[side], deep = full(side, i);
      add(cell, x, deep ? d1 : d1 + lane(side), xx);
      if (b.ways[side] === 2 && deep) { if (side) hi = x; else lo = xx; }
      x = xx;
    });
    if (b.ways[side] && hi - lo > 0.4) corridors.push({ x0: lo, y0: d1, x1: hi, y1: d1 + lane(side) });
  });
  if (b.ways.filter((way) => way).length !== corridors.length) return null;
  put.push({ room: hallRoom, ...hall });
  let x = 0;
  for (const r of b.head) { const xx = x + (r.want / d1) * (w / headNeed); put.push({ room: r, x0: x, y0: 0, x1: xx, y1: d1 }); x = xx; }
  const key = [b.head, b.left, b.right].map((l) => l.map((c) => (Array.isArray(c) ? c.map(tag).join('/') : tag(c))).join('+')).join('|') + b.ways.map((way) => (way === 3 ? 'n' : way ? 'c' : '')).join('');
  return { put, w, d1, d, hall, corridors, score: 0, key };
}

/** La note d'un niveau : 0 serait parfait. */
function judge(lv: Level, need: Need, living: Room | undefined, kitchen: Room | undefined, total: number): number {
  let bad = 0;
  const hub = [lv.hall, ...lv.corridors];
  const touches = (p: Rect) => Math.max(...hub.map((h) => contact(p, h)));
  const l = lv.put.find((p) => p.room === living), k = lv.put.find((p) => p.room === kitchen);
  for (const p of lv.put) {
    const r = p.room, shape = SHAPE[r.type], a = areaOf(p), w = p.x1 - p.x0, h = p.y1 - p.y0, small = Math.min(w, h), slim = Math.max(w, h) / small;
    const hall = r.type === 'entrance' || r.type === 'corridor';
    if (!hall) bad += (a / r.want - 1) ** 2 * (r.fixed ? 90 : 9) * (r.want > 9 ? 1.4 : 1);
    else if (a > 5 && !need.stairs) bad += (a - 5) * 0.5;
    if (small < shape.min) bad += (shape.min - small) ** 2 * 45 + 0.4;
    if (slim > shape.slim) bad += (slim - shape.slim) ** 2 * 6;
    const least = LEAST[r.type] ?? 0;
    if (a < least) bad += (1 - a / least) ** 2 * 60 + 0.5;
    if (r.type === 'toilet' && a > 2.8) bad += (a - 2.8) * 1.2;
    if (hall || r === living) continue;
    // On entre partout depuis l'entrée ou le couloir ; dans un petit logement, une chambre peut donner sur le salon.
    const way = touches(p), byLiving = l ? contact(p, l) >= DOOR : false;
    if (r === kitchen) { if (way < DOOR && !byLiving) bad += 40; } else if (way < DOOR) bad += r.type === 'dining' ? 3 : byLiving ? (total < 60 ? 1.6 : 9) : 60;
    // Une chambre veut une fenêtre : une façade à elle, pas seulement un coin de mur.
    if ((r.type === 'bedroom' || r.type === 'office') && p.y0 > 0.01 && p.y1 < lv.d - 0.01) bad += 20;
  }
  if (l && touches(l) < DOOR) bad += 25;
  if (l && k && contact(l, k) < (need.open ? 1.6 : DOOR)) bad += need.open ? 14 : 3;
  // Une maison n'est ni un train ni une tour.
  const long = lv.w / lv.d;
  if (!need.on && !need.frame) { if (long > 1.7) bad += (long - 1.7) ** 2 * 7; if (long < 0.95) bad += (0.95 - long) ** 2 * 14; }
  // Le couloir ne sert qu'à passer : moins il y en a, mieux c'est.
  for (const c of lv.corridors) bad += 0.4 + areaOf(c) * 0.12;
  // Un étage posé tout de travers sur le rez-de-chaussée fait un drôle de toit.
  if (need.on) { bad += (need.on.w - lv.w) * 0.2; if (lv.w - Math.max(...lv.put.filter((p) => p.y1 > lv.d - 0.01).map((p) => p.x1)) > 0.3) bad += 1.5; }
  return bad;
}

// ── 3. La maison entière, dans le format que lit `brief.ts` ─────────────────

export interface Arranged {
  /** Une description en mètres, prête pour `planFromBrief`. */
  brief: Record<string, unknown>;
  /** Combien d'idées en tout valent la peine d'être montrées. */
  ideas: number;
  /** La demande complétée : c'est elle qu'une correction modifie. */
  wish: HomeWish;
  /** La pièce la plus à l'étroit, par rapport au minimum vital : 1 et plus, tout va bien. */
  room: number;
}

/** Le nom d'une pièce, d'après sa sorte ; numéroté s'il y en a plusieurs. */
export type NameOf = (type: RoomType | 'landing' | 'basement' | 'floor') => string;

const cm = (v: number) => Math.round(v * 100) / 100;
const sum = (list: Room[]) => list.reduce((s, r) => s + r.want, 0);

/** L'entrée ou le palier d'un seul tenant avec ses couloirs, à gauche et à droite. */
function corner(h: Rect, ...lanes: Rect[]): number[][] {
  const left = lanes.find((c) => c.x0 < h.x0), right = lanes.find((c) => c.x1 > h.x1), x0 = left?.x0 ?? h.x0, x1 = right?.x1 ?? h.x1;
  return [
    [x0, h.y0], [x1, h.y0], ...(right ? [[x1, right.y1], [h.x1, right.y1]] : []), [h.x1, h.y1],
    [h.x0, h.y1], ...(left ? [[h.x0, left.y1], [x0, left.y1]] : []),
  ].map((p) => p.map(cm));
}

/** Tous les niveaux, l'un sur l'autre ; `pick` choisit l'idée du rez-de-chaussée. */
function stack(floors: Room[][], open: boolean, wish: HomeWish, pick: (all: Level[]) => Level): { levels: Level[]; ground: Level[]; stairs: typeof STAIR_HALL | null } {
  const levels = floors.length, S = surface(wish);
  const rooms = floors.flat();
  const spiral = levels > 1 && (S ? S / levels < 52 : sum(floors[0]) < 45);
  const stairs = levels > 1 ? (spiral ? SPIRAL_HALL : STAIR_HALL) : null;
  const frame = wish.size && !wish.area ? wish.size : undefined;
  let spare = levels > 1 ? levels * 13 : rooms.length > 6 ? 4 : rooms.length > 5 ? 2 : 0;
  let out: { levels: Level[]; ground: Level[]; stairs: typeof STAIR_HALL | null } | null = null;
  for (let pass = 0; pass < (S && levels > 1 && !frame ? 4 : 1); pass++) {
    const mine = rooms.filter((r) => r.type !== 'entrance' || levels === 1);
    if (S) share(mine, Math.max(S - spare, S * 0.6));
    if (stairs) for (const r of rooms) if (r.type === 'entrance') r.want = stairs.w * stairs.d;
    const ground = arrangeLevel({ rooms: floors[0], open, stairs, frame, area: levels === 1 ? S : undefined });
    if (!ground.length) break;
    const all = [pick(ground)];
    for (let k = 1; k < levels; k++) {
      const up = arrangeLevel({ rooms: floors[k], open: false, stairs, on: all[k - 1] })[0];
      if (!up) break;
      all.push(up);
    }
    out = { levels: all, ground, stairs };
    // La surface demandée compte aussi les couloirs et les paliers, qu'on ne connaît qu'une fois dessinés.
    const real = all.reduce((s, lv) => s + [...lv.put, ...lv.corridors].reduce((t, r) => t + areaOf(r), 0), 0);
    if (!S || Math.abs(real - S) < 1.5) break;
    spare += real - S;
  }
  if (!out) throw new Error('arrange');
  return out;
}

/** Dessine le logement voulu. `idea` : 0 pour la meilleure, puis les suivantes. */
export function arrange(asked: HomeWish, nameOf: NameOf, idea = 0): Arranged {
  const wish = complete(asked), { floors, under, side } = program(wish), open = wish.open ?? true;
  // Un rez-de-chaussée plus petit que l'étage : une chambre redescend, avec de quoi se laver.
  for (let guard = 0; floors.length > 1 && guard < 3; guard++) {
    const beds = floors[1].filter((r) => r.type === 'bedroom'), down = [...beds].reverse().find((r) => r.level === undefined);
    if (!down || beds.length < 3 || sum(floors[1]) + 14 < sum(floors[0]) * 1.12 + 8) break;
    floors[1].splice(floors[1].indexOf(down), 1);
    floors[0].push(down);
    if (!floors[0].some((r) => r.type === 'bathroom')) floors[0].push(sized({ type: 'bathroom' }));
  }
  // Deux idées se valent si leurs notes sont proches ; une sur deux se présente en miroir.
  const good = (all: Level[]) => all.filter((g) => g.score < all[0].score + 6 && g.score < 45).slice(0, 5);
  const { levels, ground, stairs } = stack(floors, open, wish, (all) => { const g = good(all); return g[(idea % (Math.max(1, g.length) * 2)) % Math.max(1, g.length)] ?? all[0]; });
  const count = Math.max(1, good(ground).length), mirror = idea % (count * 2) >= count;
  const first = levels[0], h = first.hall, spiral = stairs === SPIRAL_HALL;

  const used = new Map<string, number>(), all = [...floors.flat(), ...side, ...under];
  const label = (r: Pick<Room, 'type' | 'name'>, base = nameOf(r.type)) => {
    const wanted = r.name ?? base, n = (used.get(wanted) ?? 0) + 1;
    used.set(wanted, n);
    return n > 1 || (!r.name && all.filter((q) => q.type === r.type && !q.name).length > 1) ? `${wanted} ${n}` : wanted;
  };
  const box = (r: Rect) => [r.x0, r.y0, r.x1, r.y1].map(cm);

  const out = levels.map((lv, k) => {
    const rooms: Record<string, unknown>[] = [], openings: Record<string, unknown>[] = [], names = new Map<Room, string>();
    // De haut en bas et de gauche à droite : « Chambre 1 » est la première qu'on voit.
    for (const p of [...lv.put].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
      if (k > 0 && p.room.type === 'corridor') continue;
      const name = label(p.room);
      names.set(p.room, name);
      rooms.push({ name, type: p.room.type, box: box(p) });
    }
    if (k > 0) {
      // En haut, le palier et ses couloirs ne font qu'un.
      rooms.push({ name: label({ type: 'corridor' }, nameOf('landing')), type: 'corridor', points: corner(h, ...lv.corridors) });
    } else {
      const find = (type: RoomType) => lv.put.find((p) => p.room.type === type);
      const entry = names.get(find('entrance')!.room)!, l = find('living'), kit = find('kitchen'), eat = find('dining');
      for (const c of lv.corridors) {
        if (c.x1 - c.x0 < 1.9) {
          // Trop court pour un couloir : l'entrée fait un coude.
          rooms.find((r) => r.name === entry)!.points = corner(h, c);
          delete rooms.find((r) => r.name === entry)!.box;
          continue;
        }
        const name = label({ type: 'corridor' });
        rooms.push({ name, type: 'corridor', box: box(c) });
        openings.push({ type: 'open', between: [entry, name] });
      }
      // La porte d'entrée, à côté de l'escalier s'il y en a un.
      openings.push({ type: 'door', at: [cm(stairs ? h.x1 - (h.x1 - h.x0 - (spiral ? 1.75 : STAIR.w)) / 2 : (h.x0 + h.x1) / 2), cm(lv.d)], between: [entry, 'outside'], entry: true });
      if (l && contact(l, h) >= DOOR) openings.push({ type: 'passage', at: [cm((Math.max(l.x0, h.x0) + Math.min(l.x1, h.x1)) / 2), cm(lv.d1)], between: [entry, names.get(l.room)] });
      if (l && kit && open && contact(l, kit) > 0.5) openings.push({ type: 'open', between: [names.get(l.room), names.get(kit.room)] });
      if (l && eat && contact(l, eat) > 0.5) openings.push({ type: 'open', between: [names.get(l.room), names.get(eat.room)] });
      // Dehors : la terrasse devant le salon, une deuxième à côté ; le garage contre la cuisine.
      const terraces = side.filter((r) => r.type === 'terrace'), garages = side.filter((r) => r.type === 'garage');
      const bay = l && lv.w - l.x1 > 2 ? l.x1 : terraces.length > 1 ? cm(lv.w / 2) : lv.w;
      terraces.slice(0, bay < lv.w ? 2 : 1).forEach((r, i) => {
        const x0 = i ? bay : 0, x1 = i ? lv.w : bay, wide = x1 - x0;
        const balcony = /balcon|loggia/i.test(r.name ?? '') || (!!wish.flat && !r.fixed);
        rooms.push({ name: label(r), type: 'terrace', box: box({ x0, y0: -(r.fixed ? Math.max(1, Math.min(5, r.want / wide)) : balcony ? 1.4 : 2.8), x1, y1: 0 }) });
      });
      let edge = lv.d;
      garages.slice(0, 2).forEach((r, i) => {
        const wide = r.want > 26 ? 5.6 : 3.3, deep = Math.max(5, Math.min(7, r.want / wide));
        if (i && edge < 3) return;
        rooms.push({ name: label(r), type: 'garage', box: box({ x0: -wide, y0: edge - deep, x1: 0, y1: edge }) });
        edge -= deep;
      });
    }
    const st = spiral ? { at: [cm(h.x0 + 0.95), cm(h.y1 - 0.95)], shape: 'spiral', rotation: 90, width: 0.8 }
      : { at: [cm(h.x0 + 0.1 + STAIR.w / 2), cm(h.y1 - 0.1 - STAIR.d / 2)], shape: 'u', rotation: 90 };
    return { ...(k > 0 ? { name: `${nameOf('floor')}${levels.length > 2 ? ` ${k}` : ''}` } : {}), level: k, rooms, openings, ...(k < levels.length - 1 ? { stairs: [st] } : {}) };
  });

  if (under.length) {
    // Un sous-sol simple, sous une partie de la maison.
    const deep = Math.min(first.d, 6);
    let x = 0;
    const rooms = under.map((r) => {
      const wide = Math.max(2, Math.min((r.fixed ? r.want : r.type === 'garage' ? 20 : 14) / deep, first.w - x));
      const at = { name: label(r), type: r.type, box: [x, first.d - deep, x + wide, first.d].map(cm) };
      x += wide;
      return at;
    });
    out.unshift({ name: nameOf('basement'), level: -1, rooms, openings: [] });
  }
  if (mirror) for (const f of out) flip(f, first.w);
  // Une pièce dont la personne a donné la taille n'est pas trop petite : elle est comme ça.
  const room = Math.min(...levels.flatMap((lv) => lv.put.filter((p) => !p.room.fixed && LEAST[p.room.type]).map((p) => areaOf(p) / LEAST[p.room.type]!)));
  return { brief: { units: 'm', floors: out }, ideas: count * 2, wish, room };
}

/** Ce qu'on laisse de côté en premier quand tout ne tient pas. */
const SPARE: RoomType[] = ['storage', 'laundry', 'toilet', 'office', 'dining', 'garage', 'terrace', 'bathroom', 'bedroom'];

/**
 * Comme `arrange`, sans jamais abandonner : une surface trop petite pour ce qui
 * est demandé est d'abord oubliée, puis les pièces les moins importantes.
 */
export function arrangeAnyway(asked: HomeWish, nameOf: NameOf, idea = 0): Arranged & { bigger: boolean; dropped: string[] } {
  let wish = asked, bigger = false;
  const dropped: string[] = [];
  for (;;) {
    const bound = wish.area !== undefined || !!wish.size;
    try {
      const made = arrange(wish, nameOf, idea);
      if (bound && made.room < CRAMPED) throw new Error('cramped');
      return { ...made, bigger, dropped };
    } catch (err) {
      if (bound) {
        const { area: _a, size: _s, ...rest } = wish;
        wish = rest;
        bigger = true;
        continue;
      }
      const rooms = complete(wish).rooms, type = SPARE.find((k) => rooms.filter((r) => r.type === k).length > (k === 'bathroom' || k === 'bedroom' ? 1 : 0));
      if (!type || dropped.length > 12) throw err;
      const last = rooms.map((r) => r.type).lastIndexOf(type), out = rooms[last];
      dropped.push(out.name ?? nameOf(type));
      const none = rooms.filter((r) => r.type === type).length === 1;
      wish = { ...wish, bedrooms: undefined, rooms: rooms.filter((_, i) => i !== last), ...(none ? { without: [...(wish.without ?? []), type] } : {}) };
    }
  }
}

/** Le même logement vu dans un miroir, gauche et droite échangées. */
function flip(floor: { rooms: Record<string, unknown>[]; openings: Record<string, unknown>[]; stairs?: Record<string, unknown>[] }, w: number) {
  for (const r of floor.rooms) {
    if (r.box) { const [x0, y0, x1, y1] = r.box as number[]; r.box = [cm(w - x1), y0, cm(w - x0), y1]; }
    if (r.points) r.points = (r.points as number[][]).map(([x, y]) => [cm(w - x), y]);
  }
  for (const o of [...floor.openings, ...(floor.stairs ?? [])]) if (o.at) { const [x, y] = o.at as number[]; o.at = [cm(w - x), y]; }
}
