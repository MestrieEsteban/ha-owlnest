/**
 * plan/room-glow.ts — une lueur posée sur le sol et les murs d'une pièce, et
 * nulle part ailleurs.
 *
 * Le sapin, la télé, la cheminée éclairent leur pièce sans ajouter une vraie
 * lampe à la scène : une lampe de plus coûte à chaque pixel, et change tous les
 * shaders. Ici, une nappe suit le sol et les murs de la pièce ; le shader dit
 * ce que chaque point en reçoit.
 */
import * as THREE from 'three';
import type { PlanDoc } from './types';
import { faces, heightOf, isBoundary } from './graph';
import { insetRoom, wallsAround } from './inset';
import { pointInPolygon, toSegment, type Pt } from './geometry';

/** Ce qui suit un mur qui descend : à mettre en tête d'un shader de sommets. */
export const FOLLOW = /* glsl */ `
attribute float owlBase;
attribute float owlWall;
uniform sampler2D owlnestLowTex;
uniform float owlnestCut;
uniform float owlnestGhost;
/** Le mur descend : ce qui y est accroché aussi. */
float owlDrop() {
  if (abs(owlWall) < 0.5) return 0.0;
  float low = texelFetch(owlnestLowTex, ivec2(int(abs(owlWall) - 0.5), 0), 0).r;
  // Un code négatif : sur une porte, qui disparaît avec son mur.
  if (owlWall < 0.0) return low > 0.5 ? 1e4 : 0.0;
  return owlnestGhost > 0.5 ? (low > 0.5 ? 1e4 : 0.0) : low * max(owlBase - owlnestCut, 0.0);
}`;

/** Les murs d'un niveau du dessous ne descendent jamais. */
export const STILL = { owlnestLowTex: { value: new THREE.DataTexture(new Uint8Array(1024 * 4), 1024, 1) as THREE.Texture }, owlnestCut: { value: 0 }, owlnestGhost: { value: 0 } };

export interface RoomGlow { position: number[]; /** Hauteur d'origine. */ base: number[]; /** Son mur, +1 ; 0 pour le sol. */ wall: number[] }

/** Le sol et les murs autour d'un point, jusqu'à `reach` mètres. `lift` : la hauteur de la nappe au sol. */
export function roomGlow(doc: PlanDoc, at: Pt, reach: number, lift = 0.014): RoomGlow | null {
  const room = faces(doc).find((f) => pointInPolygon(at, f.poly));
  if (!room) return null;
  const walls = wallsAround(doc, room.nodes), poly = insetRoom(doc, room.nodes, room.poly, 0.006, walls), out: RoomGlow = { position: [], base: [], wall: [] };
  const v = (p: Pt, y: number, b = 0, c = 0) => { out.position.push(p.x, y, p.y); out.base.push(b); out.wall.push(c); };
  for (const t of THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p.x, p.y)), [])) t.forEach((i) => v(poly[i], lift));
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], w = walls[i];
    if (!w || isBoundary(doc, w) || toSegment(at, p, q) > reach) return;
    const H = heightOf(doc, w), code = doc.walls.indexOf(w) + 1;
    v(p, lift); v(q, lift); v(q, H, H, code); v(p, lift); v(q, H, H, code); v(p, H, H, code);
  });
  return out;
}
