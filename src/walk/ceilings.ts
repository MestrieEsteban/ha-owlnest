/**
 * walk/ceilings.ts — ce qui manque à une maison ouverte pour qu'on y entre :
 * les plafonds, et la cage de l'escalier là où l'étage du dessus n'est pas
 * construit. Montés le temps d'une visite, retirés avec elle.
 *
 * Les plafonds arrêtent le soleil : la lumière n'entre plus que par les
 * fenêtres, et dessine sur le sol ce qu'elle dessine dans une vraie maison.
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { enclosed, faces, isBoundary, thicknessOf } from '../plan/graph';
import { type Pt, add, dist, mul, norm, perp, sub } from '../plan/geometry';
import { passable } from './ground';
import { prism } from '../plan/build';
import { cutStairHoles, wellCorners } from '../plan/stairs';

export const CEILINGS_NAME = 'owlnest_ceilings';
export const SHAFT_NAME = 'owlnest_shaft';
/** Juste de quoi passer les dernières marches : plus haute, la cage dépasserait du toit vue de la rue. */
const SHAFT = 0.75;

/** `rise` : la hauteur à monter jusqu'au niveau du dessus. `shaft` : il n'est pas construit, on ferme la cage. */
export function buildCeilings(doc: PlanDoc, rise?: number, shaft = true): THREE.Group {
  const g = new THREE.Group();
  g.name = CEILINGS_NAME;
  // Hors de la fusion des objets immobiles : il se montre et se cache seul.
  g.userData.owlnestLive = true;
  const white = new THREE.MeshStandardMaterial({ color: '#fbfaf7', roughness: 0.95, metalness: 0 });
  const y = doc.wallHeight ?? 2.5;
  const flat: THREE.Mesh[] = [];
  for (const f of faces(doc)) {
    // Une terrasse, un balcon restent à ciel ouvert.
    if (!enclosed(doc, f.nodes)) continue;
    // Un peu sous le haut des murs : devant la dalle, quand un étage est posé dessus.
    const m = new THREE.Mesh(prism(f.poly, y - 0.012, y + 0.04), white);
    m.name = `${CEILINGS_NAME}_${flat.length}`;
    m.castShadow = true;
    m.receiveShadow = true;
    flat.push(m);
    g.add(m);
  }
  const soft = shades(doc, y);
  if (soft) g.add(soft);
  const stairs = rise ? doc.stairs ?? [] : [];
  if (!rise || !stairs.length) return g;
  cutStairHoles(flat, stairs, rise);
  if (!shaft) return g;
  const wall = new THREE.MeshStandardMaterial({ color: '#e8e2d6', roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  for (const s of stairs) {
    const c = wellCorners(s, rise), top = y + SHAFT, pos: number[] = [];
    c.forEach((a, i) => {
      const b = c[(i + 1) % c.length];
      pos.push(a.x, y, a.y, b.x, y, b.y, b.x, top, b.y, a.x, y, a.y, b.x, top, b.y, a.x, top, a.y);
    });
    pos.push(c[0].x, top, c[0].y, c[1].x, top, c[1].y, c[2].x, top, c[2].y, c[0].x, top, c[0].y, c[2].x, top, c[2].y, c[3].x, top, c[3].y);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, wall);
    m.name = SHAFT_NAME;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/**
 * Les ombres douces des angles, là où deux surfaces se rejoignent : la lumière
 * y rebondit moins. Peintes d'avance sur de fines bandes, elles donnent son
 * volume à la pièce sans rien coûter à la carte graphique.
 */
function shades(doc: PlanDoc, y: number): THREE.Mesh | null {
  const pos: number[] = [], col: number[] = [], OFF = 0.006;
  // Un quadrilatère, sombre d'un côté (a, b), qui s'efface de l'autre (c, d).
  const band = (a: number[], b: number[], c: number[], d: number[], dark: number) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (const k of [dark, dark, 0, dark, 0, 0]) col.push(0.06, 0.05, 0.08, k);
  };
  for (const f of faces(doc)) {
    if (!enclosed(doc, f.nodes)) continue;
    const n = f.nodes.length;
    // Le nu intérieur de chaque mur : l'épaisseur peut changer d'un mur à l'autre.
    const wall = f.nodes.map((id, i) => doc.walls.find((w) => (w.a === id && w.b === f.nodes[(i + 1) % n]) || (w.b === id && w.a === f.nodes[(i + 1) % n])));
    const gap = wall.map((w) => (w && !isBoundary(doc, w) ? thicknessOf(doc, w) / 2 : 0) + OFF);
    let turn = 0;
    f.poly.forEach((p, i) => { const q = f.poly[(i + 1) % n]; turn += p.x * q.y - q.x * p.y; });
    const side = turn > 0 ? 1 : -1;
    const inner = (d: number) => f.poly.map((p, i) => {
      const a = f.poly[(i + n - 1) % n], c = f.poly[(i + 1) % n], u = norm(sub(p, a)), v = norm(sub(c, p));
      const nu = mul(perp(u), side), nv = mul(perp(v), side), g0 = gap[(i + n - 1) % n] + d, g1 = gap[i] + d;
      const den = u.x * v.y - u.y * v.x;
      if (Math.abs(den) < 1e-3) return add(p, mul(nv, g1));
      // L'intersection des deux côtés rentrés.
      const a1 = add(p, mul(nu, g0)), b1 = add(p, mul(nv, g1)), t = ((b1.x - a1.x) * v.y - (b1.y - a1.y) * v.x) / den;
      return add(a1, mul(u, t));
    });
    const reach = 0.42, near = inner(0), far = inner(reach);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, w = wall[i];
      const a = near[i], b = near[j], c = far[j], d = far[i];
      // Une pièce trop étroite retournerait la bande.
      const ok = dist(d, c) > 0.02 && (c.x - d.x) * (b.x - a.x) + (c.y - d.y) * (b.y - a.y) > 0;
      if (!w || isBoundary(doc, w)) continue;
      const at = (p: Pt, h: number) => [p.x, h, p.y];
      // Le jour vient des fenêtres : leur mur est à contre-jour, et deux murs qui se croisent ne sont pas éclairés pareil.
      const own = doc.openings.filter((o) => o.wall === w.id), L = dist(f.poly[i], f.poly[j]) || 1, u = norm(sub(f.poly[j], f.poly[i]));
      const dim = (own.some((o) => o.kind === 'window' || o.kind === 'slider') ? 0.11 : 0) + (Math.abs(u.y) > Math.abs(u.x) ? 0.05 : 0);
      if (dim) {
        const from = doc.nodes.find((x) => x.id === f.nodes[i])!, ahead = w.a === f.nodes[i];
        const s0 = Math.max(0, (a.x - from.x) * u.x + (a.y - from.y) * u.y), s1 = Math.min(L, (b.x - from.x) * u.x + (b.y - from.y) * u.y);
        const spot = (s: number): Pt => ({ x: a.x + u.x * (s - s0), y: a.y + u.y * (s - s0) });
        const plate = (p: number, q: number, lo: number, hi: number) => {
          if (q - p < 0.02 || hi - lo < 0.02) return;
          const P = spot(p), Q = spot(q);
          pos.push(...at(P, lo), ...at(Q, lo), ...at(Q, hi), ...at(P, lo), ...at(Q, hi), ...at(P, hi));
          for (let k = 0; k < 6; k++) col.push(0.06, 0.05, 0.08, dim);
        };
        let s = s0;
        for (const o of own.map((x) => ({ x, m: ahead ? x.offset : L - x.offset })).sort((p, q) => p.m - q.m)) {
          const l = Math.max(s0, o.m - o.x.width / 2), r = Math.min(s1, o.m + o.x.width / 2);
          plate(s, l, 0, y);
          plate(l, r, 0, o.x.sill);
          plate(l, r, o.x.sill + o.x.height, y);
          s = r;
        }
        plate(s, s1, 0, y);
      }
      if (ok) {
        band(at(a, y - 0.018), at(b, y - 0.018), at(c, y - 0.018), at(d, y - 0.018), 0.2);
        band(at(a, 0.004), at(b, 0.004), at(c, 0.004), at(d, 0.004), 0.26);
      }
      band(at(a, y - 0.013), at(b, y - 0.013), at(b, y - 0.013 - reach), at(a, y - 0.013 - reach), 0.2);
      // Au pied du mur, sauf devant une porte.
      if (!doc.openings.some((o) => o.wall === w.id && passable(o))) band(at(a, 0.004), at(b, 0.004), at(b, 0.3), at(a, 0.3), 0.22);
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  m.name = `${CEILINGS_NAME}_shades`;
  m.renderOrder = 1;
  m.raycast = () => {};
  return m;
}

export function disposeCeilings(g: THREE.Object3D) {
  g.removeFromParent();
  const mats = new Set<THREE.Material>();
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); mats.add(m.material as THREE.Material); } });
  mats.forEach((m) => m.dispose());
}
