import test from 'node:test';
import assert from 'node:assert/strict';
import { driftsOf } from './drifts.mjs';
import { windowPools } from './window-light.mjs';
import { addFloor, floorDoc, floorViews, withFloorDoc } from '../plan/floors.mjs';
import { addRect, addWall, reconcileRooms } from '../plan/graph.mjs';

const emptyPlan = () => ({ version: 2, wallHeight: 2.5, wallThickness: 0.15, nodes: [], walls: [], rooms: [], openings: [], items: [] });
let n = 0;
/** 8 × 6 m, une cloison au milieu, une fenêtre au sud. */
function house() {
  const plan = emptyPlan();
  addRect(plan, 0, 0, 8, 6);
  addWall(plan, { x: 4, y: 0 }, { x: 4, y: 6 });
  reconcileRooms(plan, () => `Pièce ${++n}`, () => '#caa');
  const south = plan.walls.find((w) => { const [a, b] = [w.a, w.b].map((id) => plan.nodes.find((q) => q.id === id)); return a.y === 6 && b.y === 6; });
  plan.openings.push({ id: 'f1', wall: south.id, kind: 'window', offset: 2, width: 1.2, height: 1.2, sill: 0.9, hinge: 'start', swing: 1 });
  return plan;
}
const box = (g) => { g.computeBoundingBox(); return g.boundingBox; };
const codes = (g) => new Set(g.getAttribute('owlWall').array);

test('la neige se pose sur les murs dehors, jamais sur la cloison', () => {
  const plan = house(), { walls, rest, roof } = driftsOf(plan, 0, false);
  assert.ok(walls && !rest && !roof);
  const H = plan.wallHeight, b = box(walls);
  assert.ok(b.max.y > H + 0.03 && b.max.y < H + 0.2, String(b.max.y));
  assert.ok(b.min.x < 0 && b.max.x > 8 && b.min.z < 0 && b.max.z > 6);
  const inner = plan.walls.findIndex((w) => { const [p, q] = [w.a, w.b].map((id) => plan.nodes.find((x) => x.id === id)); return p.x === 4 && q.x === 4; });
  assert.ok(inner >= 0 && !codes(walls).has(inner + 1));
  // L'appui de la fenêtre porte un code négatif : il disparaît quand son mur descend.
  assert.ok([...codes(walls)].some((c) => c < 0));
});

test('avec un étage plus petit : le toit plat autour, le muret, et le toit en pente', () => {
  const { plan: tall, index } = addFloor(house(), 'Étage');
  const up = { ...floorDoc(tall, index), walls: [], nodes: [], rooms: [], openings: [] };
  addRect(up, 0, 0, 4, 6);
  reconcileRooms(up, () => `Haut ${++n}`, () => '#caa');
  const two = withFloorDoc(tall, index, up);
  const { walls, rest, roof } = driftsOf(two, index, true);
  assert.ok(walls && rest && roof);
  const deck = box(rest), z = floorViews(two)[index].elevation;
  assert.ok(deck.min.x > 3.9, `rien sous l’étage : ${deck.min.x}`);
  assert.ok(deck.max.y > z + 0.3 && deck.max.y < z + 0.6, String(deck.max.y));
  assert.ok(box(roof).max.y > two.wallHeight + 1);
  // La maison vue du rez-de-chaussée n'a que ses murs.
  assert.equal(driftsOf(two, 0, false).rest, null);
});

test('une fenêtre éclairée pose sa lumière dehors, pas dedans', () => {
  const plan = house(), g = windowPools(plan, new Set(['f1']));
  assert.ok(g && box(g).min.z > 6, 'devant la façade sud');
  assert.equal(windowPools(plan, new Set()), null);
});
