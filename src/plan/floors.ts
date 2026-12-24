/**
 * Les étages d'un logement.
 *
 * Le plan d'origine reste le rez-de-chaussée : tout le code qui travaille sur
 * un plan continue de le faire, et un plan enregistré avant les étages n'a rien
 * à convertir. Les étages s'ajoutent dans `floors`, chacun avec son propre
 * plan et sa hauteur au-dessus du rez-de-chaussée.
 *
 * Tous les étages partagent l'origine du rez-de-chaussée : un mur de l'étage
 * dessiné au-dessus d'un mur du bas tombe pile dessus dans la 3D.
 */
import type { PlanDoc, PlanFloor } from './types';
import { cleanup, enclosed, faces, newId, reconcileRooms } from './graph';

/** Épaisseur de dalle entre deux étages, en mètres. */
export const SLAB = 0.2;

export interface FloorView {
  /** 0 : rez-de-chaussée. */
  index: number;
  id: string;
  name: string;
  /** Hauteur du sol au-dessus de celui du rez-de-chaussée, en mètres. */
  elevation: number;
  doc: PlanDoc;
}

/** Le plan d'un étage, sans la liste des étages (seul le rez-de-chaussée la porte). */
function bare(doc: PlanDoc): PlanDoc {
  const { floors: _f, groundName: _g, ...rest } = doc;
  return rest as PlanDoc;
}

/**
 * Tous les niveaux : le rez-de-chaussée d'abord (son numéro reste 0), puis les
 * autres du plus bas au plus haut, sous-sols compris. Pour les montrer dans
 * l'ordre d'un ascenseur, voir `byHeight`.
 */
export function floorViews(plan: PlanDoc, groundLabel = 'RDC'): FloorView[] {
  const out: FloorView[] = [{ index: 0, id: 'ground', name: plan.groundName || groundLabel, elevation: 0, doc: plan }];
  const ups = [...(plan.floors ?? [])].sort((a, b) => a.elevation - b.elevation);
  ups.forEach((f, i) => out.push({ index: i + 1, id: f.id, name: f.name, elevation: f.elevation, doc: f.doc }));
  return out;
}

/** Les niveaux du plus bas au plus haut, comme les boutons d'un ascenseur. */
export const byHeight = (views: readonly FloorView[]): FloorView[] => [...views].sort((a, b) => a.elevation - b.elevation || a.index - b.index);

/** Sous le niveau de la rue. */
export const isBasement = (v: { elevation: number }): boolean => v.elevation < -0.01;

/**
 * Les niveaux construits quand on en regarde un, du plus bas au plus haut : lui
 * et ceux qui le portent, depuis la rue. Un sous-sol est sous terre : on ne le
 * construit que pour lui-même.
 */
export function shownFloors(plan: PlanDoc, active: number): FloorView[] {
  const views = floorViews(plan), at = views[Math.min(Math.max(active, 0), views.length - 1)];
  return isBasement(at) ? [at] : byHeight(views).filter((v) => !isBasement(v) && v.elevation <= at.elevation);
}

/** Le niveau juste au-dessus (`1`) ou juste en dessous (`-1`). */
export function nextFloor(plan: PlanDoc, index: number, way: 1 | -1): FloorView | null {
  const views = byHeight(floorViews(plan)), k = views.findIndex((v) => v.index === index);
  return k < 0 ? null : views[k + way] ?? null;
}

/** Le numéro du niveau le plus haut : celui qui porte le toit. */
export function topFloor(plan: PlanDoc): number {
  const views = byHeight(floorViews(plan));
  return views[views.length - 1].index;
}

/** Le plan du niveau `index` (le rez-de-chaussée garde ses étages). */
export function floorDoc(plan: PlanDoc, index: number): PlanDoc {
  return floorViews(plan)[index]?.doc ?? plan;
}

/**
 * Le logement, avec le plan du niveau `index` remplacé par `doc`. Si la
 * hauteur des murs de ce niveau change, les étages du dessus montent ou
 * descendent d'autant : ils restent posés sur lui. Un sous-sol, lui, se creuse :
 * le rez-de-chaussée ne bouge pas.
 */
export function withFloorDoc(plan: PlanDoc, index: number, doc: PlanDoc): PlanDoc {
  const views = floorViews(plan);
  const target = views[index];
  if (!target) return plan;
  const delta = Math.round(((doc.wallHeight ?? 2.5) - (target.doc.wallHeight ?? 2.5)) * 1000) / 1000;
  const dig = isBasement(target);
  const shift = (f: PlanFloor): PlanFloor => (delta && (dig ? f.elevation <= target.elevation : f.elevation > target.elevation)
    ? { ...f, elevation: Math.round((f.elevation + (dig ? -delta : delta)) * 1000) / 1000 } : f);
  if (index === 0) return { ...bare(doc), floors: plan.floors?.map(shift), groundName: plan.groundName };
  return { ...plan, floors: (plan.floors ?? []).map((f) => shift(f.id === target.id ? { ...f, doc: bare(doc) } : f)) };
}

/** Les murs et les pièces d'un niveau, avec de nouveaux identifiants. */
function traced(from: PlanDoc): PlanDoc {
  const nodeId = new Map(from.nodes.map((n) => [n.id, newId('n')]));
  return {
    version: 2,
    wallHeight: from.wallHeight,
    wallThickness: from.wallThickness,
    nodes: from.nodes.map((n) => ({ ...n, id: nodeId.get(n.id)! })),
    walls: from.walls.map((w) => ({ ...w, id: newId('w'), a: nodeId.get(w.a) ?? w.a, b: nodeId.get(w.b) ?? w.b })),
    rooms: from.rooms.map((r) => ({ ...r, id: newId('r') })),
    openings: [],
    items: [],
    ...(from.outside ? { outside: from.outside } : {}),
  };
}

/** Le contour d'un niveau, en une seule pièce : de quoi commencer une cave. */
function shell(from: PlanDoc, name: string): PlanDoc {
  const doc = traced(from), sides = new Map<string, number>();
  const edge = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  // Un mur extérieur ne borde qu'une pièce couverte.
  for (const f of faces(doc)) {
    if (!enclosed(doc, f.nodes)) continue;
    f.nodes.forEach((a, i) => { const k = edge(a, f.nodes[(i + 1) % f.nodes.length]); sides.set(k, (sides.get(k) ?? 0) + 1); });
  }
  const outer = doc.walls.filter((w) => sides.get(edge(w.a, w.b)) === 1);
  if (outer.length < 3) return doc;
  doc.walls = outer.map(({ height: _h, ...w }) => w);
  cleanup(doc);
  doc.rooms = [];
  let n = 0;
  reconcileRooms(doc, () => (n++ ? `${name} ${n}` : name), () => '#b9b6ae');
  return doc;
}

const withNew = (plan: PlanDoc, floor: PlanFloor) => {
  const next = { ...plan, floors: [...(plan.floors ?? []), floor] };
  return { plan: next, index: floorViews(next).find((v) => v.id === floor.id)!.index };
};

/**
 * Un étage de plus, au-dessus du dernier. Il reprend les murs et les pièces du
 * niveau du dessous (avec de nouveaux identifiants) : on n'a plus qu'à retirer
 * ou déplacer ce qui change. Portes, fenêtres et meubles ne sont pas repris.
 */
export function addFloor(plan: PlanDoc, name: string): { plan: PlanDoc; index: number } {
  const top = floorViews(plan)[topFloor(plan)];
  const elevation = Math.round((top.elevation + (top.doc.wallHeight ?? 2.5) + SLAB) * 100) / 100;
  return withNew(plan, { id: newId('f'), name, elevation, doc: traced(top.doc) });
}

/** Un sous-sol de plus, sous le niveau le plus bas : ses murs extérieurs, sans les cloisons. */
export function addBasement(plan: PlanDoc, name: string): { plan: PlanDoc; index: number } {
  const low = byHeight(floorViews(plan))[0], doc = shell(low.doc, name);
  const elevation = Math.round((low.elevation - (doc.wallHeight ?? 2.5) - SLAB) * 100) / 100;
  return withNew(plan, { id: newId('f'), name, elevation, doc });
}

/** Ce qui ne vaut que pour le logement entier, et vit donc sur le rez-de-chaussée. */
const WHOLE = ['origin', 'library', 'outside', 'facade', 'plinth', 'roof', 'roofColor'] as const;

/**
 * Ce niveau est celui de la rue : ceux d'en dessous passent en sous-sol. Une
 * maison importée ou dessinée depuis sa cave se retrouve ainsi à sa place.
 */
export function setStreetLevel(plan: PlanDoc, index: number, groundLabel = 'RDC'): PlanDoc {
  const views = floorViews(plan, groundLabel), street = views[index];
  if (!street || !index) return plan;
  const whole: Record<string, unknown> = {}, old = { ...bare(plan) } as unknown as Record<string, unknown>;
  for (const k of WHOLE) { if (old[k] !== undefined) whole[k] = old[k]; delete old[k]; }
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    ...bare(street.doc),
    ...whole,
    groundName: street.name,
    floors: views.filter((v) => v.index !== index).map((v) => ({
      id: v.index ? v.id : newId('f'),
      name: v.name,
      elevation: round(v.elevation - street.elevation),
      doc: v.index ? v.doc : old as unknown as PlanDoc,
    })),
  };
}

/** Retire un étage (jamais le rez-de-chaussée). */
export function removeFloor(plan: PlanDoc, index: number): PlanDoc {
  if (index <= 0) return plan;
  const target = floorViews(plan)[index];
  if (!target) return plan;
  const floors = (plan.floors ?? []).filter((f) => f.id !== target.id);
  return { ...plan, floors: floors.length ? floors : undefined };
}

/** Renomme un niveau. */
export function renameFloor(plan: PlanDoc, index: number, name: string): PlanDoc {
  if (index === 0) return { ...plan, groundName: name || undefined };
  const target = floorViews(plan)[index];
  if (!target) return plan;
  return { ...plan, floors: (plan.floors ?? []).map((f) => (f.id === target.id ? { ...f, name } : f)) };
}

/**
 * Le niveau d'une hauteur au-dessus du sol du rez-de-chaussée : le plus haut
 * dont le sol est en dessous (à 10 cm près, pour une pastille posée au sol).
 */
export function floorOfHeight(plan: PlanDoc, height: number): number {
  return levelAt(floorViews(plan).map((v) => v.elevation), height);
}

/** Le même calcul sur une liste de hauteurs (celles de `floorViews`, dans leur ordre). */
export function levelAt(elevations: readonly number[], height: number): number {
  let k = -1, low = 0;
  elevations.forEach((e, i) => {
    if (height >= e - 0.1 && (k < 0 || e > elevations[k])) k = i;
    if (e < elevations[low]) low = i;
  });
  return k < 0 ? low : k;
}

/**
 * Toutes les portes et fenêtres du logement, pour accorder les ouvrants : la
 * numérotation (« Porte 4 ») continue d'un étage à l'autre.
 */
export function allOpenings(plan: PlanDoc): PlanDoc {
  return { ...plan, openings: floorViews(plan).flatMap((v) => v.doc.openings) };
}

/** Le logement a-t-il des murs, à un niveau ou à un autre ? */
export function hasWalls(plan: PlanDoc): boolean {
  // Appelé très souvent par la carte : sans rien construire.
  return plan.walls.length > 0 || (plan.floors ?? []).some((f) => f.doc.walls.length > 0);
}
