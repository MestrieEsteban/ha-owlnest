import test from 'node:test';
import assert from 'node:assert/strict';
import { christmasPlugs, decorated, frontDoor, gardenSpot, garlandsOf, inSeason, treeFits, treeNear, treeShape, treeSpot } from './christmas.mjs';
import { addFloor, floorDoc, withFloorDoc } from '../plan/floors.mjs';
import { addRect, addWall, reconcileRooms } from '../plan/graph.mjs';

const emptyPlan = () => ({ version: 2, wallHeight: 2.5, wallThickness: 0.15, nodes: [], walls: [], rooms: [], openings: [], items: [] });
const at = (plan, id) => plan.nodes.find((n) => n.id === id);
const wallOn = (plan, f) => plan.walls.find((w) => f(at(plan, w.a)) && f(at(plan, w.b)));
/** 8 × 6 m : le salon à gauche, l'entrée à droite avec sa porte au sud. */
function house() {
  const plan = emptyPlan();
  addRect(plan, 0, 0, 8, 6);
  addWall(plan, { x: 5, y: 0 }, { x: 5, y: 6 });
  let n = 0;
  reconcileRooms(plan, () => `Pièce ${++n}`, () => '#caa');
  for (const r of plan.rooms) r.name = r.seed.x < 5 ? 'Salon' : 'Entrée';
  const right = plan.walls.find((w) => { const a = at(plan, w.a), b = at(plan, w.b); return a.y === 6 && b.y === 6 && Math.max(a.x, b.x) === 8; });
  const inner = wallOn(plan, (p) => p.x === 5);
  const left = plan.walls.find((w) => { const a = at(plan, w.a), b = at(plan, w.b); return a.y === 6 && b.y === 6 && Math.min(a.x, b.x) === 0; });
  plan.openings.push({ id: 'porte', wall: right.id, kind: 'door', offset: 1.5, width: 0.9, height: 2.1, sill: 0, hinge: 'start', swing: 1 });
  plan.openings.push({ id: 'dedans', wall: inner.id, kind: 'door', offset: 3, width: 0.8, height: 2.1, sill: 0, hinge: 'start', swing: 1 });
  plan.openings.push({ id: 'vitre', wall: left.id, kind: 'window', offset: 1, width: 1.2, height: 1.2, sill: 0.9, hinge: 'start', swing: 1 });
  return plan;
}

test('du 1er décembre au 6 janvier, tous les ans', () => {
  const on = (m, d, y = 2030) => inSeason(new Date(y, m, d));
  assert.ok(on(11, 1) && on(11, 31) && on(0, 1) && on(0, 6, 2027));
  assert.ok(!on(10, 30) && !on(0, 7) && !on(5, 24));
  assert.equal(decorated(undefined), false);
  assert.equal(decorated({ tree_entity: 'switch.a' }), false);
  assert.equal(decorated({ wreath: true }), true);
});

test('la prise du sapin, par son nom, jamais par un vieil identifiant', () => {
  const things = [
    { entity: 'switch.sapin_socket_1', name: 'Aquarium Prise' },
    { entity: 'switch.deco_noel', name: 'Déco de Noël' },
    { entity: 'switch.a', name: 'Guirlande escalier' },
    { entity: 'switch.dehors', name: 'Noël dehors' },
    { entity: 'switch.noel_sapin', name: 'Sapin de Noël' },
    { entity: 'sensor.sapin', name: 'Sapin puissance' },
  ];
  assert.deepEqual(christmasPlugs(things), { tree: 'switch.noel_sapin', lights: 'switch.dehors' });
  assert.deepEqual(christmasPlugs(things.slice(0, 3)), { tree: null, lights: 'switch.a' });
  assert.deepEqual(christmasPlugs(things.slice(0, 2)), { tree: null, lights: 'switch.deco_noel' });
  assert.deepEqual(christmasPlugs([{ entity: 'switch.christmas_tree', name: 'switch.christmas_tree' }, { entity: 'light.x', name: 'Fairy lights' }]), { tree: 'switch.christmas_tree', lights: 'light.x' });
  assert.deepEqual(christmasPlugs([{ entity: 'light.salon', name: 'Salon' }]), { tree: null, lights: null });
});

test('le sapin va dans un coin du salon, jamais devant une porte ni dans un meuble', () => {
  const plan = house(), spot = treeSpot(plan);
  assert.equal(spot.floor, 0);
  assert.ok(spot.x < 5 && spot.x > 0.4 && spot.y > 0.4 && spot.y < 5.6);
  assert.ok(treeFits(plan, spot));
  // Près de la fenêtre : on le voit de dehors.
  assert.ok(spot.y > 4, `près de la vitre : ${spot.x}, ${spot.y}`);
  assert.equal(treeFits(plan, { x: 4.5, y: 3 }), false, 'devant la porte');
  assert.equal(treeFits(plan, { x: 0.1, y: 0.1 }), false, 'dans le mur');
  assert.equal(treeFits(plan, { x: 20, y: 3 }), false, 'dehors');
  plan.items.push({ id: 'm', model: 'inconnu', x: spot.x, y: spot.y, rotation: 0, size: [1.4, 1.4, 0.8] });
  assert.equal(treeFits(plan, spot), false, 'dans un meuble');
  const other = treeSpot(plan);
  assert.ok(other && treeFits(plan, other));
  assert.equal(treeSpot(emptyPlan()), null);
  // On touche l'angle : il se range dedans, sans entrer dans le mur.
  const tucked = treeNear(plan, { x: 0.15, y: 0.15 });
  assert.ok(tucked && treeFits(plan, tucked) && tucked.x < 1 && tucked.y < 1, JSON.stringify(tucked));
  assert.equal(treeNear(plan, { x: 30, y: 30 }), null);
});

test('la porte d’entrée donne dehors, et le bonhomme de neige n’est pas dans la maison', () => {
  const plan = house(), door = frontDoor(plan);
  assert.equal(door.id, 'porte');
  assert.ok(door.out.y > 0.99 && door.at.y === 6);
  const p = gardenSpot(plan);
  assert.ok(p.y > 7 || p.x < -0.7 || p.x > 8.7 || p.y < -0.7, JSON.stringify(p));
  plan.openings = [];
  assert.equal(frontDoor(plan), null);
  assert.ok(gardenSpot(plan));
  assert.equal(gardenSpot(emptyPlan()), null);
});

const box = (g) => { g.computeBoundingBox(); return g.boundingBox; };
test('les guirlandes courent dehors, sous le haut des murs', () => {
  const plan = house(), { walls, rest } = garlandsOf(plan, 0, false), b = box(walls.bulbs);
  assert.ok(b.min.x < -0.05 && b.max.x > 8.05 && b.min.z < -0.05 && b.max.z > 6.05);
  assert.ok(b.max.y < plan.wallHeight && b.min.y > plan.wallHeight - 0.3);
  assert.equal(rest.bulbs, null);
  // Jamais sur la cloison.
  const inner = plan.walls.indexOf(wallOn(plan, (p) => p.x === 5));
  assert.ok(!new Set(walls.bulbs.getAttribute('owlWall').array).has(inner + 1));
  const p = walls.bulbs.getAttribute('position').array;
  for (let i = 0; i < p.length; i += 3) assert.ok(p[i] < 0.05 || p[i] > 7.95 || p[i + 2] < 0.05 || p[i + 2] > 5.95);
});

test('un étage plus petit : ses murs, et le muret du toit plat', () => {
  const { plan: tall, index } = addFloor(house(), 'Étage');
  const up = { ...floorDoc(tall, index), walls: [], nodes: [], rooms: [], openings: [] };
  addRect(up, 0, 0, 5, 6);
  reconcileRooms(up, () => 'Chambre', () => '#caa');
  const two = withFloorDoc(tall, index, up), g = garlandsOf(two, index, false);
  assert.ok(g.walls.bulbs && g.rest.bulbs);
  assert.ok(box(g.rest.bulbs).max.x > 8 && box(g.rest.bulbs).min.x > 4.9);
  // Le toit posé : elles passent sous la gouttière, et ne suivent plus les murs.
  const roof = garlandsOf(two, index, true).walls.bulbs;
  assert.ok(box(roof).min.x < box(g.walls.bulbs).min.x - 0.1);
  assert.deepEqual([...new Set(roof.getAttribute('owlWall').array)], [0]);
});

test('le sapin tient sous le plafond et reste léger', () => {
  const s = treeShape(), b = box(s.star);
  assert.ok(b.max.y < 2.35, String(b.max.y));
  assert.ok(s.body.getAttribute('position').count / 3 < 6000, String(s.body.getAttribute('position').count / 3));
});
