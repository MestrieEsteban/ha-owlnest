import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Construction } from './construct.mjs';
import { buildHouse } from './house.mjs';
import { planFromBrief } from './brief.mjs';

const { plan } = planFromBrief({ floors: [
  { name: 'Rez-de-chaussée', rooms: [{ name: 'Salon', box: [0, 0, 6, 5] }, { name: 'Entrée', box: [6, 0, 9, 5] }], stairs: [{ at: [7.5, 2.5], rotation: 90 }] },
  { name: 'Étage', rooms: [{ name: 'Chambre', box: [0, 0, 6, 5] }, { name: 'Palier', box: [6, 0, 9, 5] }] },
] });
/** Où est chaque objet, et s'il se voit. */
const pose = (root) => { const out = []; root.updateMatrixWorld(true); root.traverse((o) => out.push([o.name, o.visible, ...o.matrixWorld.elements.map((v) => Math.round(v * 1e6) / 1e6)])); return out; };
const height = (root) => new THREE.Box3().setFromObject(root).max.y;

test('la maison monte du sol, et finit exactement à sa place', () => {
  const root = buildHouse(plan, 1).root;
  root.position.set(-4, 0, -2);
  const before = pose(root), tall = height(root);
  const show = new Construction(root);
  root.updateMatrixWorld(true);
  assert.ok(height(root) < tall * 0.6, 'rien n’est encore monté');
  // L'étage attend que le rez-de-chaussée soit fait.
  show.step(2.9);
  const up = root.children.find((c) => c.name.startsWith('plan_floor_'));
  assert.ok(up.children.filter((c) => c.name.startsWith('wall_')).every((c) => c.scale.y < 0.01));
  assert.ok(root.children.filter((c) => c.name.startsWith('wall_')).every((c) => c.scale.y > 0.99));
  let t = 3;
  while (show.step(t) && t < 60) t += 1 / 30;
  assert.ok(t < 10, `${t} s`);
  assert.deepEqual(pose(root), before);
});

test('interrompue, elle finit tout de suite, meubles compris', () => {
  const root = buildHouse(plan, 1).root;
  const items = new THREE.Group();
  items.name = 'plan_items';
  root.add(items);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 2));
  bed.position.set(2, 0.25, 2);
  bed.name = 'plan_item_bed';
  items.add(bed);
  const before = pose(root);
  const show = new Construction(root);
  assert.equal(items.visible, false, 'les meubles attendent leurs modèles');
  show.step(1);
  show.furniture(items);
  assert.ok(items.visible && bed.scale.x < 0.01);
  show.step(1.5);
  show.finish();
  assert.deepEqual(pose(root), before);
  assert.equal(show.step(2), false);
});

test('les écrans et le sapin attendent leurs meubles', () => {
  const root = buildHouse(plan, 0).root, extra = (name, on = root) => { const o = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)); o.name = name; o.userData.owlnestHelper = true; on.add(o); return o; };
  const items = new THREE.Group(), sofa = new THREE.Mesh(new THREE.BoxGeometry(2, 0.8, 0.9));
  items.name = 'plan_items';
  items.add(sofa);
  root.add(items);
  const screen = extra('owlnest_alive'), tree = extra('owlnest_christmas'), off = extra('owlnest_snow');
  off.visible = false;
  const before = pose(root), show = new Construction(root);
  show.furniture(items);
  let t = 0, sofaAt = 0;
  for (; show.step(t) && t < 60; t += 1 / 30) {
    if (!sofaAt && sofa.visible && sofa.scale.x > 0.95) sofaAt = t;
    if (!sofaAt) assert.ok(!screen.visible && !tree.visible, `visibles sans leurs meubles à ${t.toFixed(1)} s`);
    assert.ok(!off.visible, 'ce qui était caché le reste');
  }
  assert.ok(sofaAt > 1);
  assert.deepEqual(pose(root), before);
  // Interrompue avant les meubles : tout est là quand même.
  const again = new Construction(root);
  again.step(0.5);
  assert.ok(!screen.visible);
  again.finish();
  assert.deepEqual(pose(root), before);
});

test('des meubles qui arrivent tard entrent quand même en scène', () => {
  const root = buildHouse(plan, 0).root;
  const items = new THREE.Group();
  items.name = 'plan_items';
  root.add(items);
  const show = new Construction(root);
  assert.equal(show.step(30), true, 'on attend les modèles');
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2));
  lamp.position.set(1, 2.3, 1);
  items.add(lamp);
  show.furniture(items);
  assert.ok(lamp.scale.x < 0.01);
  assert.equal(show.step(34), false);
  assert.deepEqual([lamp.scale.x, lamp.position.y], [1, 2.3]);
});
