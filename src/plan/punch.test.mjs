import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { punch } from './punch.mjs';

const areaOf = (geo) => {
  const p = geo.getAttribute('position'), g = geo.index ? geo.toNonIndexed() : geo, q = g.getAttribute('position');
  let s = 0;
  for (let i = 0; i < q.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(q, i + k));
    s += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return p ? s : 0;
};
const plate = (w = 6, d = 4) => { const g = new THREE.PlaneGeometry(w, d, 1, 1); g.rotateX(-Math.PI / 2); g.translate(w / 2, 0, d / 2); return g; };
const rect = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const holeAt = (geo, x, z) => {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  return new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0)).intersectObject(m).length === 0;
};

test('un trou au milieu enlève exactement sa surface', () => {
  const g = punch(plate(), rect(2, 1, 5, 2));
  assert.ok(Math.abs(areaOf(g) - (24 - 3)) < 1e-5, `${areaOf(g)}`);
  assert.ok(holeAt(g, 3.5, 1.5) && !holeAt(g, 1.5, 1.5) && !holeAt(g, 3.5, 2.5));
  assert.deepEqual(Object.keys(g.attributes).sort(), ['normal', 'position', 'uv']);
});

test('un trou de travers, ou qui dépasse du bord', () => {
  const c = Math.cos(0.5), s = Math.sin(0.5);
  const turned = rect(-1, -0.5, 1, 0.5).map((p) => ({ x: 3 + p.x * c - p.y * s, y: 2 + p.x * s + p.y * c }));
  assert.ok(Math.abs(areaOf(punch(plate(), turned)) - 22) < 1e-5);
  assert.ok(Math.abs(areaOf(punch(plate(), rect(5, -1, 8, 2))) - (24 - 2)) < 1e-5);
});

test('à côté, rien ne change ; dessus en entier, il ne reste rien', () => {
  const g = plate();
  assert.equal(punch(g, rect(7, 1, 8, 2)), g);
  assert.equal(areaOf(punch(plate(), rect(-1, -1, 9, 9))), 0);
});

test('aucun point de lumière aux raccords : chaque bord se partage à l’identique', () => {
  const g = punch(plate(), rect(2, 1, 5, 2)), p = g.getAttribute('position'), edges = new Map();
  const key = (i) => [0, 1, 2].map((k) => Math.round(p.getComponent(i, k) * 1e4)).join(',');
  for (let i = 0; i < p.count; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
    const u = key(i + a), v = key(i + b);
    if (u !== v) edges.set([u, v].sort().join('|'), (edges.get([u, v].sort().join('|')) ?? 0) + 1);
  }
  // Un bord vu une seule fois est sur le contour de la dalle ou du trou.
  const outline = (k) => { const [a, b] = k.split('|').map((x) => x.split(',').map((n) => n / 1e4)); const on = (i, w) => Math.abs(a[i] - w) < 1e-3 && Math.abs(b[i] - w) < 1e-3; return on(0, 0) || on(0, 6) || on(2, 0) || on(2, 4) || on(0, 2) || on(0, 5) || on(2, 1) || on(2, 2); };
  for (const [k, n] of edges) assert.ok(n === 2 || outline(k), `bord orphelin ${k}`);
});

test('la texture continue de part et d’autre du trou', () => {
  const g = punch(plate(), rect(2, 1, 5, 2)), p = g.getAttribute('position'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    assert.ok(Math.abs(uv.getX(i) - p.getX(i) / 6) < 1e-5);
    assert.ok(Math.abs(uv.getY(i) - (1 - p.getZ(i) / 4)) < 1e-5);
  }
});
