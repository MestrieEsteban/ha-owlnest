/**
 * layers/mist.ts — une pièce remplie de lumière : un sol plein, des bords qui
 * montent et s'effacent. Les vues de l'invisible s'en servent pour leurs
 * couleurs, et la maison pour répondre quand on lui parle.
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { faces } from '../plan/graph';
import { insetRoom } from '../plan/inset';
import { planRooms, type RoomView } from '../plan/room-views';
import { type Pt, centroid, pointInPolygon } from '../plan/geometry';

/** Hauteur de la brume, en mètres. */
const HIGH = 1.15;

export interface MistRoom { view: RoomView; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; /** Où poser son étiquette, dans le repère du plan. */ at: Pt }

/** Une couleur par sommet, transparente, qu'aucune lampe n'éclaire : elle ne coûte rien aux shaders. */
export const mistMaterial = () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });

export function mistRooms(doc: PlanDoc): MistRoom[] {
  const all = faces(doc), out: MistRoom[] = [];
  for (const view of planRooms(doc)) {
    const face = all.find((f) => f.poly.length === view.poly.length && f.poly.every((p) => view.poly.some((q) => q.x === p.x && q.y === p.y)));
    if (!face) continue;
    const poly = insetRoom(doc, face.nodes, face.poly, 0.015), pos: number[] = [], col: number[] = [];
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p.x, p.y)), [])) {
      for (const i of [a, b, c]) { pos.push(poly[i].x, 0.03, poly[i].y); col.push(1, 1, 1, 0.66); }
    }
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], quad: [Pt, number, number][] = [[a, 0.03, 0.62], [b, 0.03, 0.62], [b, HIGH, 0], [a, 0.03, 0.62], [b, HIGH, 0], [a, HIGH, 0]];
      for (const [p, y, alpha] of quad) { pos.push(p.x, y, p.y); col.push(1, 1, 1, alpha); }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    const mesh = new THREE.Mesh(geo, mistMaterial());
    mesh.raycast = () => {};
    mesh.renderOrder = 3;
    mesh.visible = false;
    out.push({ view, mesh, at: middle(poly) });
  }
  return out;
}

const spare = new THREE.Vector3();

/** Une étiquette suit sa pièce ; trop petite à l'écran, elle ne garde que sa valeur. */
export function followRoom(label: HTMLElement, at: THREE.Vector3, area: number, camera: THREE.PerspectiveCamera, canvas: HTMLCanvasElement) {
  const w = canvas.clientWidth, h = canvas.clientHeight, p = spare.copy(at).project(camera), x = ((p.x + 1) / 2) * w, y = ((1 - p.y) / 2) * h;
  const next = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
  if (label.style.transform !== next) label.style.transform = next;
  const small = (Math.sqrt(area) * h) / (2 * Math.tan((camera.fov * Math.PI) / 360) * camera.position.distanceTo(at)) < 74, out = p.z > 1 || x < 0 || x > w || y < 0 || y > h;
  if (label.classList.contains('ow-small') !== small) label.classList.toggle('ow-small', small);
  if (label.hidden !== out) label.hidden = out;
}

/** Où poser l'étiquette d'une pièce : son centre, ou, dans une pièce en L, le point le plus au large. */
export function middle(poly: readonly Pt[]): Pt {
  const c = centroid(poly);
  const room = (p: Pt) => {
    let d = Infinity;
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], long = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1, k = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / long));
      d = Math.min(d, Math.hypot(p.x - a.x - (b.x - a.x) * k, p.y - a.y - (b.y - a.y) * k));
    });
    return pointInPolygon(p, poly as Pt[]) ? d : -d;
  };
  if (room(c) > 0.6) return c;
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let best = c, far = room(c);
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) { const p = { x: x0 + ((x1 - x0) * i) / 12, y: y0 + ((y1 - y0) * j) / 12 }, d = room(p); if (d > far) { far = d; best = p; } }
  return best;
}
