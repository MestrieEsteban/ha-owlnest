/**
 * export/relief.ts — un meuble vu du dessus, en relief.
 *
 * Une chaise au 1:100 a des pieds de trois dixièmes de millimètre : aucune
 * imprimante ne les pose. On garde ce qu'on voit d'en haut (l'assise, les
 * accoudoirs, l'oreiller, l'évier) et on remplit dessous : un bloc qui tient
 * debout tout seul, sans support, et qu'on reconnaît du premier coup d'œil.
 */
import * as THREE from 'three';
import { loadFurniture } from '../plan/furniture';

/** Les triangles d'un modèle, ramenés à une boîte de 1 × 1 × 1 posée au sol et centrée. */
export type Shape = Float32Array;

const shapes = new Map<string, Promise<Shape | null>>();
export function shapeOf(model: string): Promise<Shape | null> {
  let p = shapes.get(model);
  if (!p) {
    p = loadFurniture(model).then(({ scene, size }) => {
      const out: number[] = [], v = new THREE.Vector3();
      scene.updateMatrixWorld(true);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        const at = m.isMesh ? m.geometry.getAttribute('position') : null;
        if (!at) return;
        const n = m.geometry.index?.count ?? at.count;
        for (let i = 0; i < n; i++) {
          v.fromBufferAttribute(at as THREE.BufferAttribute, m.geometry.index ? m.geometry.index.getX(i) : i).applyMatrix4(m.matrixWorld);
          out.push(v.x / (size.x || 1), v.y / (size.y || 1), v.z / (size.z || 1));
        }
      });
      return Float32Array.from(out);
    }).catch(() => { shapes.delete(model); return null; });
    shapes.set(model, p);
  }
  return p;
}

const FINE = 3;
/** Les hauteurs vues du dessus, sur une grille au pas `cell` : une rangée vide tout autour. */
export function heights(shape: Shape, w: number, d: number, h: number, cell: number): { nx: number; ny: number; sx: number; sy: number; z: Float32Array } {
  const cx = Math.max(1, Math.ceil(w / cell)), cy = Math.max(1, Math.ceil(d / cell)), sx = w / cx, sy = d / cy, nx = cx + 3, ny = cy + 3;
  const fx = nx * FINE, fy = ny * FINE, fine = new Float32Array(fx * fy);
  // Un nœud de la grille est au centre d'un paquet de FINE × FINE mesures.
  const px = (x: number) => ((x * w + w / 2) / sx + 1.5) * FINE - 0.5, py = (y: number) => ((y * d + d / 2) / sy + 1.5) * FINE - 0.5;
  const mark = (x: number, y: number, z: number) => { const i = Math.round(x), j = Math.round(y); if (i >= 0 && j >= 0 && i < fx && j < fy && z > fine[j * fx + i]) fine[j * fx + i] = z; };
  for (let t = 0; t + 8 < shape.length; t += 9) {
    const p = [0, 3, 6].map((k) => [px(shape[t + k]), py(shape[t + k + 2]), shape[t + k + 1] * h]);
    // Les bords d'abord : un dossier mince comme une feuille ne se voit que par eux.
    for (let e = 0; e < 3; e++) {
      const a = p[e], b = p[(e + 1) % 3], n = Math.min(4000, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) + 1);
      for (let i = 0; i <= n; i++) { const u = i / n; mark(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u); }
    }
    const [a, b, c] = p, den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(den) < 1e-9) continue;
    for (let j = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))); j <= Math.min(fy - 1, Math.floor(Math.max(a[1], b[1], c[1]))); j++) {
      for (let i = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))); i <= Math.min(fx - 1, Math.floor(Math.max(a[0], b[0], c[0]))); i++) {
        const u = ((b[1] - c[1]) * (i - c[0]) + (c[0] - b[0]) * (j - c[1])) / den, v = ((c[1] - a[1]) * (i - c[0]) + (a[0] - c[0]) * (j - c[1])) / den;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = u * a[2] + v * b[2] + (1 - u - v) * c[2];
        if (z > fine[j * fx + i]) fine[j * fx + i] = z;
      }
    }
  }
  const z = new Float32Array(nx * ny);
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    let top = 0;
    // Une mesure de plus de chaque côté : ce qui est mince s'épaissit assez pour s'imprimer.
    for (let q = -1; q <= FINE; q++) for (let r = -1; r <= FINE; r++) top = Math.max(top, fine[(j * FINE + q) * fx + i * FINE + r]);
    z[j * nx + i] = top;
  }
  return { nx, ny, sx, sy, z };
}

/**
 * Le meuble en relief, posé à `base`, tourné et placé sur le plan : trois
 * sommets par triangle (x, y du plan, hauteur). Il descend jusqu'à `low`, dans
 * ce qui le porte, pour ne faire qu'un avec lui.
 */
export function relief(shape: Shape, at: { x: number; y: number; rotation: number }, size: { w: number; d: number; h: number }, cell: number, base: number, low: number): { tris: Float64Array; volume: number } {
  const { nx, ny, sx, sy, z } = heights(shape, size.w, size.d, size.h, cell), a = (at.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const out: number[] = [], hidden = (base + low) / 2;
  const put = (i: number, j: number, top: boolean) => {
    const lx = (i - 1) * sx - size.w / 2, ly = (j - 1) * sy - size.d / 2, h = z[j * nx + i];
    out.push(at.x + lx * cos - ly * sin, at.y + lx * sin + ly * cos, top ? (h > 0.02 ? base + h : hidden) : low);
  };
  let volume = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    put(i, j, true); put(i + 1, j, true); put(i + 1, j + 1, true); put(i, j, true); put(i + 1, j + 1, true); put(i, j + 1, true);
    put(i, j, false); put(i + 1, j + 1, false); put(i + 1, j, false); put(i, j, false); put(i, j + 1, false); put(i + 1, j + 1, false);
    volume += ((z[j * nx + i] + z[j * nx + i + 1] + z[(j + 1) * nx + i] + z[(j + 1) * nx + i + 1]) / 4) * sx * sy;
  }
  const wall = (i: number, j: number, k: number, l: number) => { put(i, j, false); put(k, l, false); put(k, l, true); put(i, j, false); put(k, l, true); put(i, j, true); };
  for (let i = 0; i < nx - 1; i++) { wall(i, 0, i + 1, 0); wall(i + 1, ny - 1, i, ny - 1); }
  for (let j = 0; j < ny - 1; j++) { wall(nx - 1, j, nx - 1, j + 1); wall(0, j + 1, 0, j); }
  return { tris: Float64Array.from(out), volume };
}
