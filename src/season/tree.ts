/**
 * season/tree.ts — le sapin de Noël : un meuble du catalogue, posé où on veut,
 * jardin compris. Ses ampoules sont des points lumineux ; `christmas.ts` les
 * fait scintiller quand la maison est affichée.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Son nom dans le catalogue, et celui de ses ampoules dans la scène. */
export const TREE_MODEL = 'p_christmas_tree';
export const TREE_BULBS = 'owlnest_tree_bulbs';

export const INKS = ['#ffb347', '#ff2a3a', '#ffb347', '#1fd15a', '#ffb347', '#3f8cff'].map((c) => new THREE.Color(c));

/** Des ampoules : place, couleur, taille, et le mur qu'elles suivent. */
export class Bulbs {
  readonly pos: number[] = [];
  private readonly ink: number[] = [];
  private readonly look: number[] = [];
  private readonly base: number[] = [];
  private readonly code: number[] = [];
  /** `still` : une lueur qui ne scintille pas. */
  add(x: number, y: number, z: number, ink: THREE.Color, size: number, still = false, base = 0, code = 0) {
    this.pos.push(x, y, z);
    this.ink.push(ink.r, ink.g, ink.b);
    this.look.push(size, still ? -1 : (this.pos.length * 0.618) % 1);
    this.base.push(base);
    this.code.push(code);
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry(), set = (k: string, a: number[], n: number) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    set('position', this.pos, 3); set('ink', this.ink, 3); set('color', this.ink, 3); set('look', this.look, 2); set('owlBase', this.base, 1); set('owlWall', this.code, 1);
    return g;
  }
}

/** Une forme d'une seule couleur, prête à être fondue avec les autres. */
export function tinted(geo: THREE.BufferGeometry, color: string, move?: (m: THREE.Matrix4) => void): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (move) { const m = new THREE.Matrix4(); move(m); g.applyMatrix4(m); }
  const c = new THREE.Color(color), n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}
export const put = (x: number, y: number, z: number, turn = 0, s = 1) => (m: THREE.Matrix4) => { m.makeRotationY(turn).setPosition(x, y, z).scale(new THREE.Vector3(s, s, s)); };

/** Le sapin, ses boules, son étoile et ses cadeaux, posé à l'origine. */
export function treeShape(h = 1.95): { body: THREE.BufferGeometry; star: THREE.BufferGeometry; bulbs: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [], bulbs = new Bulbs(), balls = ['#c8102e', '#e0b13a', '#c8102e', '#d8dde6'];
  parts.push(tinted(new THREE.CylinderGeometry(0.17, 0.13, 0.2, 12), '#8c2f2b', put(0, 0.1, 0)), tinted(new THREE.CylinderGeometry(0.045, 0.055, 0.3, 7), '#5b3b25', put(0, 0.3, 0)));
  const tiers = 6, low = 0.32, step = (h - low - 0.34) / (tiers - 1);
  const green = [new THREE.Color('#174a2c'), new THREE.Color('#2c7a49')];
  for (let i = 0; i < tiers; i++) {
    const y = low + i * step, r = 0.56 * (1 - i / (tiers + 0.35)), up = 0.46 - i * 0.02, teeth = 18 - i * 2, pos: number[] = [], col: number[] = [];
    const rim = Array.from({ length: teeth }, (_, k) => { const a = (k / teeth) * Math.PI * 2 + i * 0.37, out = k % 2 ? 0.8 : 1; return new THREE.Vector3(Math.cos(a) * r * out, y - (k % 2 ? 0 : 0.055), Math.sin(a) * r * out); });
    rim.forEach((p, k) => {
      const q = rim[(k + 1) % teeth];
      pos.push(0, y + up, 0, q.x, q.y, q.z, p.x, p.y, p.z, 0, y + 0.1, 0, p.x, p.y, p.z, q.x, q.y, q.z);
      for (const [c, f] of [[0, 1], [1, 1], [1, 1], [0, 0.6], [0, 0.6], [0, 0.6]]) col.push(green[c].r * f, green[c].g * f, green[c].b * f);
      if (k % 4 === (i % 2 ? 2 : 0)) parts.push(tinted(new THREE.IcosahedronGeometry(0.036, 1), balls[(k / 2 + i) % balls.length | 0], put(p.x * 0.97, p.y - 0.035, p.z * 0.97)));
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    parts.push(g);
  }
  for (const [x, z, w, tall, color, band, turn] of [[0.42, 0.3, 0.26, 0.2, '#b3202c', '#f1e3b2', 0.3], [0.1, 0.52, 0.2, 0.28, '#24597a', '#e8e8ee', -0.2], [-0.36, 0.42, 0.3, 0.14, '#d9b24c', '#8f1d26', 0.9], [0.5, -0.12, 0.18, 0.16, '#2d6b47', '#f1e3b2', 1.2]] as const) {
    parts.push(tinted(new THREE.BoxGeometry(w, tall, w * 0.8), color, put(x, tall / 2 + 0.004, z, turn)), tinted(new THREE.BoxGeometry(w * 0.16, tall + 0.008, w * 0.8 + 0.008), band, put(x, tall / 2 + 0.004, z, turn)), tinted(new THREE.BoxGeometry(w + 0.008, tall + 0.008, w * 0.13), band, put(x, tall / 2 + 0.004, z, turn)));
  }
  const n = 84, top = low + (tiers - 1) * step + 0.36;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), a = t * Math.PI * 2 * 7, r = 0.55 * (1 - t) ** 0.92 + 0.035;
    bulbs.add(Math.cos(a) * r, low + 0.02 + t * (top - low - 0.06), Math.sin(a) * r, INKS[(i * 5) % INKS.length], 0.12);
  }
  bulbs.add(0, top + 0.1, 0, new THREE.Color('#ffd36b'), 0.5, true);
  bulbs.add(0, 0.95, 0, new THREE.Color('#5a3a16'), 2.6, true);
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.055 : 0.13; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  const flat = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }), cross = flat.clone().rotateY(Math.PI / 2);
  const star = mergeGeometries([flat.translate(0, top + 0.09, -0.015), cross.translate(-0.015, top + 0.09, 0)])!;
  return { body: mergeGeometries(parts)!, star, bulbs: bulbs.geometry()! };
}

/** Le sapin tel que le catalogue le pose. */
export function treeModel(): THREE.Group {
  const s = treeShape(), g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05, emissive: '#1d4a2c', emissiveIntensity: 0.3 });
  const star = new THREE.MeshStandardMaterial({ color: '#ffd36b', emissive: '#ffb43c', emissiveIntensity: 0.55, roughness: 0.4 });
  body.name = 'tree';
  star.name = 'star';
  const bulbs = new THREE.Points(s.bulbs, new THREE.PointsMaterial({ size: 0.05, vertexColors: true, toneMapped: false }));
  bulbs.name = TREE_BULBS;
  // Les deux lueurs qui ne sont pas des ampoules ne se dessinent qu'animées.
  bulbs.geometry.setDrawRange(0, s.bulbs.getAttribute('position').count - 2);
  g.add(new THREE.Mesh(s.body, body), new THREE.Mesh(s.star, star), bulbs);
  return g;
}
