/**
 * walk/way-in.ts — par où l'on entre chez soi : la porte d'entrée du plan.
 */
import type { PlanDoc } from '../plan/types';
import { faces, wallEnds } from '../plan/graph';
import { type Pt, add, mul, norm, perp, sub } from '../plan/geometry';
import { roomsBeside } from '../plan/brief';
import { type RoomType, roomTypeOf } from '../plan/rooms';
import { passable } from './ground';

/** On entre par l'entrée, à défaut par le couloir ou le salon ; par le garage en dernier. */
const WELCOME: Partial<Record<RoomType, number>> = { entrance: 6, corridor: 4, living: 2, kitchen: 1, garage: -4, terrace: -6 };

export interface WayIn {
  /** Le milieu de la porte. */
  at: Pt;
  /** Vers dehors, longueur 1. */
  out: Pt;
  /** La pièce où l'on arrive. */
  room: string;
}

export function entranceOf(doc: PlanDoc): WayIn | null {
  const all = faces(doc);
  let best: WayIn | null = null, most = -Infinity;
  for (const o of doc.openings) {
    const w = doc.walls.find((x) => x.id === o.wall);
    if (!w || !passable(o) || o.kind === 'passage') continue;
    const { front, back } = roomsBeside(doc, w, all);
    // Une façade : une pièce d'un côté, la rue de l'autre.
    if (!front === !back) continue;
    const room = (front ?? back)!, [a, b] = wallEnds(doc, w), dir = norm(sub(b, a));
    const type = roomTypeOf(doc.rooms.find((r) => r.id === room)?.name);
    const score = (o.kind === 'door' ? 4 : 0) + (o.style === 'entry' ? 5 : 0) + ((type && WELCOME[type]) ?? 0);
    if (score <= most) continue;
    most = score;
    best = { at: add(a, mul(dir, o.offset)), out: mul(perp(dir), front ? -1 : 1), room };
  }
  return best;
}
