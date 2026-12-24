import test from 'node:test';
import assert from 'node:assert/strict';
import {
  floorViews, floorDoc, withFloorDoc, addFloor, addBasement, removeFloor, renameFloor, floorOfHeight, allOpenings, hasWalls,
  byHeight, shownFloors, nextFloor, topFloor, setStreetLevel, SLAB,
} from './floors.mjs';
import * as THREE from 'three';
import { buildHouse, floorGroup } from './house.mjs';
import { addRect, addWall } from './graph.mjs';

const emptyPlan = () => ({ version: 2, wallHeight: 2.5, wallThickness: 0.15, nodes: [], walls: [], rooms: [], openings: [], items: [] });

function house() {
  const plan = emptyPlan();
  addRect(plan, 0, 0, 6, 4);
  plan.rooms.push({ id: 'r0', name: 'Salon', seed: { x: 3, y: 2 } });
  plan.openings.push({ id: 'o0', wall: plan.walls[0].id, kind: 'door', offset: 1, width: 0.9, height: 2.1, sill: 0 });
  return plan;
}

test('un plan d’avant les étages : un seul niveau, le rez-de-chaussée', () => {
  const v = floorViews(house(), 'RDC');
  assert.equal(v.length, 1);
  assert.equal(v[0].name, 'RDC');
  assert.equal(v[0].elevation, 0);
});

test('ajouter un étage : au-dessus du dernier, murs et pièces repris, sans portes ni meubles', () => {
  const plan = house();
  const { plan: two, index } = addFloor(plan, 'Étage');
  assert.equal(index, 1);
  const up = floorDoc(two, 1);
  assert.equal(floorViews(two)[1].elevation, 2.5 + SLAB);
  assert.equal(up.walls.length, plan.walls.length);
  assert.equal(up.rooms[0].name, 'Salon');
  assert.equal(up.openings.length, 0);
  // De nouveaux identifiants, mais les murs relient bien les nouveaux coins.
  assert.ok(up.walls.every((w) => !plan.walls.some((q) => q.id === w.id)));
  const ids = new Set(up.nodes.map((n) => n.id));
  assert.ok(up.walls.every((w) => ids.has(w.a) && ids.has(w.b)));
  // Un deuxième étage se pose sur le premier.
  const three = addFloor(two, 'Combles').plan;
  assert.equal(floorViews(three)[2].elevation, Math.round((2 * (2.5 + SLAB)) * 100) / 100);
});

test('modifier un niveau ne touche pas aux autres', () => {
  const { plan: two } = addFloor(house(), 'Étage');
  const up = { ...floorDoc(two, 1), wallHeight: 3 };
  const after = withFloorDoc(two, 1, up);
  assert.equal(floorDoc(after, 1).wallHeight, 3);
  assert.equal(after.wallHeight, 2.5);
  // Le rez-de-chaussée remplacé garde ses étages, même si l'éditeur en avait une copie périmée.
  const ground = { ...floorDoc(after, 0), floors: [], wallHeight: 2.6 };
  const back = withFloorDoc(after, 0, ground);
  assert.equal(back.floors.length, 1);
  assert.equal(back.wallHeight, 2.6);
  assert.equal(floorDoc(back, 1).floors, undefined);
});

test('renommer, retirer', () => {
  let p = addFloor(house(), 'Étage').plan;
  p = renameFloor(p, 1, 'Premier');
  p = renameFloor(p, 0, 'Bas');
  assert.deepEqual(floorViews(p).map((v) => v.name), ['Bas', 'Premier']);
  p = removeFloor(p, 1);
  assert.equal(floorViews(p).length, 1);
  assert.equal(p.floors, undefined);
  assert.equal(removeFloor(p, 0), p, 'le rez-de-chaussée ne se retire pas');
});

test('le niveau d’une hauteur', () => {
  const p = addFloor(addFloor(house(), 'Étage').plan, 'Combles').plan;
  assert.equal(floorOfHeight(p, 0), 0);
  assert.equal(floorOfHeight(p, 1.4), 0);
  assert.equal(floorOfHeight(p, 2.65), 1);
  assert.equal(floorOfHeight(p, 4), 1);
  assert.equal(floorOfHeight(p, 5.5), 2);
});

test('toutes les ouvertures, d’un étage à l’autre', () => {
  let p = addFloor(house(), 'Étage').plan;
  const up = floorDoc(p, 1);
  p = withFloorDoc(p, 1, { ...up, openings: [{ id: 'o1', wall: up.walls[0].id, kind: 'window', offset: 1, width: 1, height: 1.2, sill: 0.9 }] });
  assert.deepEqual(allOpenings(p).openings.map((o) => o.id), ['o0', 'o1']);
});

test('un rez-de-chaussée effacé ne fait pas disparaître le logement', () => {
  const p = addFloor(house(), 'Étage').plan;
  const cleared = withFloorDoc(p, 0, { ...floorDoc(p, 0), nodes: [], walls: [], rooms: [], openings: [] });
  assert.equal(hasWalls(cleared), true);
  assert.equal(hasWalls(emptyPlan()), false);
});

test('des murs plus hauts au rez-de-chaussée : les étages montent avec', () => {
  let p = addFloor(addFloor(house(), 'Étage').plan, 'Combles').plan;
  const [e1, e2] = floorViews(p).slice(1).map((v) => v.elevation);
  p = withFloorDoc(p, 0, { ...floorDoc(p, 0), wallHeight: 3 });
  assert.deepEqual(floorViews(p).slice(1).map((v) => v.elevation), [e1 + 0.5, e2 + 0.5]);
  // Le premier étage plus bas : seul celui du dessus descend.
  p = withFloorDoc(p, 1, { ...floorDoc(p, 1), wallHeight: 2.2 });
  assert.deepEqual(floorViews(p).slice(1).map((v) => v.elevation), [e1 + 0.5, Math.round((e2 + 0.2) * 1000) / 1000]);
});

const names = (views) => views.map((v) => v.name).join(' ');

test('un sous-sol : sous la rue, sans déplacer le rez-de-chaussée', () => {
  const up = addFloor(house(), 'Étage').plan;
  const { plan: p, index } = addBasement(up, 'Cave');
  assert.equal(floorViews(p)[0].name, 'RDC', 'le rez-de-chaussée garde le numéro 0');
  assert.equal(floorViews(p)[index].name, 'Cave');
  assert.equal(floorViews(p)[index].elevation, -(2.5 + SLAB));
  assert.equal(names(byHeight(floorViews(p))), 'Cave RDC Étage');
  // Les murs extérieurs sont repris, pas les cloisons : une cave a sa propre vie.
  const cut = house();
  addWall(cut, { x: 3, y: 0 }, { x: 3, y: 4 });
  cut.rooms = [{ id: 'a', name: 'Salon', seed: { x: 1, y: 2 } }, { id: 'b', name: 'Cuisine', seed: { x: 5, y: 2 } }];
  const cave = floorDoc(addBasement(cut, 'Cave').plan, 1);
  assert.equal(cave.walls.length, 4);
  assert.deepEqual(cave.rooms.map((r) => r.name), ['Cave']);
  // Un étage de plus se pose tout en haut, pas sur la cave.
  const three = addFloor(p, 'Combles').plan;
  assert.equal(names(byHeight(floorViews(three))), 'Cave RDC Étage Combles');
  assert.equal(floorViews(three)[topFloor(three)].name, 'Combles');
  // Une deuxième cave va sous la première.
  assert.equal(byHeight(floorViews(addBasement(p, 'Deux').plan))[0].elevation, Math.round(-2 * (2.5 + SLAB) * 100) / 100);
  assert.equal(nextFloor(p, 0, -1).name, 'Cave');
  assert.equal(nextFloor(p, 0, 1).name, 'Étage');
  assert.equal(nextFloor(p, index, -1), null);
});

test('ce qu’on construit : la cave seule, ou la maison sans sa cave', () => {
  const p = addBasement(addFloor(house(), 'Étage').plan, 'Cave').plan;
  const at = (name) => floorViews(p).find((v) => v.name === name).index;
  assert.equal(names(shownFloors(p, at('Cave'))), 'Cave');
  assert.equal(names(shownFloors(p, 0)), 'RDC');
  assert.equal(names(shownFloors(p, at('Étage'))), 'RDC Étage');
  assert.equal(names(shownFloors(p, 99)), names(shownFloors(p, floorViews(p).length - 1)));
  const cave = buildHouse(p, at('Cave')), street = buildHouse(p, 0);
  assert.ok(cave.groundBox.equals(street.groundBox), 'la maison garde sa place');
  const box = new THREE.Box3().setFromObject(cave.root);
  assert.ok(Math.abs(box.min.y - (-(2.5 + SLAB) - 0.02)) < 1e-6 && box.max.y < 0.05, `cave seule : ${box.min.y} à ${box.max.y}`);
  assert.ok(new THREE.Box3().setFromObject(street.root).min.y > -0.05, 'rien sous l’herbe');
  assert.ok(floorGroup(cave.root, p, at('Cave')), 'l’étage montré se retrouve par son numéro');
  assert.equal(floorOfHeight(p, -1.5), at('Cave'));
  assert.equal(floorOfHeight(p, 1), 0);
  assert.equal(floorOfHeight(p, 3), at('Étage'));
  assert.equal(floorOfHeight(p, -9), at('Cave'), 'tout en bas, c’est encore la cave');
});

test('une cave plus haute se creuse, le reste ne bouge pas', () => {
  const p = addBasement(addFloor(house(), 'Étage').plan, 'Cave').plan, k = floorViews(p).find((v) => v.name === 'Cave').index;
  const after = withFloorDoc(p, k, { ...floorDoc(p, k), wallHeight: 3 });
  assert.equal(floorViews(after)[k].elevation, -3.2);
  assert.equal(floorViews(after).find((v) => v.name === 'Étage').elevation, 2.7);
  const raised = withFloorDoc(after, 0, { ...floorDoc(after, 0), wallHeight: 2.8 });
  assert.equal(floorViews(raised).find((v) => v.name === 'Cave').elevation, -3.2, 'la cave ne suit pas le plafond du dessus');
  assert.equal(floorViews(raised).find((v) => v.name === 'Étage').elevation, 3);
});

test('choisir le niveau de la rue : une maison dessinée depuis sa cave', () => {
  let p = { ...house(), groundName: 'Cave', roof: 'hip', facade: 'brick', origin: { x: 3, y: 2 }, background: { src: 'x' } };
  p = addFloor(addFloor(p, 'Rue').plan, 'Haut').plan;
  const next = setStreetLevel(p, 1);
  assert.deepEqual(byHeight(floorViews(next)).map((v) => [v.name, v.elevation]), [['Cave', -2.7], ['Rue', 0], ['Haut', 2.7]]);
  assert.equal(floorViews(next)[0].name, 'Rue');
  assert.deepEqual([next.roof, next.facade, next.origin.x], ['hip', 'brick', 3], 'ce qui vaut pour toute la maison la suit');
  const cave = floorViews(next).find((v) => v.name === 'Cave').doc;
  assert.equal(cave.roof, undefined);
  assert.equal(cave.openings.length, 1, 'la cave garde sa porte');
  assert.deepEqual(cave.background, { src: 'x' }, 'et sa photo');
  assert.equal(next.background, undefined);
  assert.equal(setStreetLevel(p, 0), p);
  // Et retour.
  const back = setStreetLevel(next, floorViews(next).find((v) => v.name === 'Cave').index);
  assert.deepEqual(byHeight(floorViews(back)).map((v) => [v.name, v.elevation]), [['Cave', 0], ['Rue', 2.7], ['Haut', 5.4]]);
});

test('l’escalier de la cave : il monte jusqu’à la rue, et s’y voit comme un trou gardé', () => {
  let p = addBasement(house(), 'Cave').plan;
  p = withFloorDoc(p, 1, { ...floorDoc(p, 1), stairs: [{ id: 'st', x: 3, y: 2, rotation: 0, width: 0.8 }] });
  const cave = buildHouse(p, 1).root, street = buildHouse(p, 0).root;
  const steps = new THREE.Box3().setFromObject(cave.getObjectByName('plan_stair_st_steps'));
  assert.ok(Math.abs(steps.max.y) < 0.03, `les marches arrivent à la rue : ${steps.max.y}`);
  assert.ok(!street.getObjectByName('plan_stair_st'), 'la cave n’est pas construite');
  assert.ok(street.getObjectByName('plan_stairwell_st_guard'), 'garde-corps');
  assert.ok(!cave.getObjectByName('plan_stairwell_st'));
});
