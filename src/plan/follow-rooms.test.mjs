import test from 'node:test';
import assert from 'node:assert/strict';
import { mover, followRooms, followViews, followDoors } from './follow-rooms.mjs';
import { readWords } from './describe.mjs';
import { arrangeAnyway } from './arrange.mjs';
import { readBrief } from './brief-read.mjs';
import { planFromBrief } from './brief.mjs';
import { floorViews } from './floors.mjs';
import { planRooms } from './room-views.mjs';
import { openingPoint, wallEnds } from './graph.mjs';
import { pointInPolygon } from './geometry.mjs';
import { leafName } from './build.mjs';

const NAMES = { living: 'Salon', kitchen: 'Cuisine', bedroom: 'Chambre', bathroom: 'Salle de bain', toilet: 'WC', entrance: 'Entrée', corridor: 'Couloir', office: 'Bureau', laundry: 'Buanderie', garage: 'Garage', terrace: 'Terrasse', landing: 'Palier', basement: 'Sous-sol', floor: 'Étage' };
const homeOf = (words) => planFromBrief(readBrief(arrangeAnyway(readWords(words).wish, (k) => NAMES[k] ?? k, 0).brief), { aspect: 1 }).plan;
const centreOf = (plan) => {
  const xs = plan.nodes.map((n) => n.x), ys = plan.nodes.map((n) => n.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};
const GROUND = -1.25;
const between = (before, after, placeOf) => mover({ before, after, from: centreOf(before), to: centreOf(after), ground: GROUND, placeOf });
const room = (plan, name, floor = 0) => planRooms(floorViews(plan)[floor].doc).find((r) => r.name === name);
/** Un point de la scène, au milieu d'une pièce (ou décalé). */
const inRoom = (plan, name, { floor = 0, y = 1.4, dx = 0 } = {}) => {
  const r = room(plan, name, floor), o = centreOf(plan);
  assert.ok(r, name);
  const x = r.poly.reduce((s, p) => s + p.x, 0) / r.poly.length, z = r.poly.reduce((s, p) => s + p.y, 0) / r.poly.length;
  return [x + dx - o.x, GROUND + floorViews(plan)[floor].elevation + y, z - o.y];
};
const isIn = (plan, name, at, floor = 0) => { const o = centreOf(plan); return pointInPolygon({ x: at[0] + o.x, y: at[2] + o.y }, room(plan, name, floor).poly); };

const SMALL = homeOf('Appartement de 60 m² avec 2 chambres et un bureau');
const LARGE = homeOf('Maison de plain-pied de 130 m², 2 chambres, bureau, garage');

test('la même maison ne déplace rien', () => {
  const move = between(SMALL, SMALL);
  for (const r of planRooms(SMALL)) assert.equal(move(inRoom(SMALL, r.name)), null, r.name);
});

test('un appareil suit sa pièce, à la même hauteur', () => {
  const move = between(SMALL, LARGE);
  for (const name of ['Salon', 'Chambre 1', 'Chambre 2', 'Bureau', 'Salle de bain']) {
    const at = inRoom(SMALL, name), to = move(at) ?? at;
    assert.ok(isIn(LARGE, name, to), name);
    assert.equal(Math.round(to[1] * 100), Math.round(at[1] * 100), name);
  }
});

test('sa pièce a changé de nom : celle de Home Assistant, puis une pièce de la même sorte', () => {
  const before = { ...SMALL, rooms: SMALL.rooms.map((r) => (r.name === 'Bureau' ? { ...r, name: 'Antre de Tom' } : r)) };
  const at = inRoom(before, 'Antre de Tom'), office = room(LARGE, 'Bureau');
  const told = between(before, LARGE, (entity) => (entity === 'light.tom' ? { floor: 0, room: office.id } : undefined));
  assert.ok(isIn(LARGE, 'Bureau', told(at, 'light.tom')));
  const bath = { ...SMALL, rooms: SMALL.rooms.map((r) => (r.name === 'Salle de bain' ? { ...r, name: 'Salle d’eau' } : r)) };
  assert.ok(isIn(LARGE, 'Salle de bain', between(bath, LARGE)(inRoom(bath, 'Salle d’eau'))));
});

test('sa pièce n’existe plus : jamais au milieu du jardin', () => {
  const garage = inRoom(LARGE, 'Garage'), move = between(LARGE, SMALL), to = move(garage) ?? garage;
  assert.ok(planRooms(SMALL).some((r) => isIn(SMALL, r.name, to)));
});

test('dehors, on n’y touche pas', () => {
  assert.equal(between(SMALL, LARGE)([40, GROUND + 1, 40], 'cover.gate'), null);
});

test('une chambre qui passe à l’étage emmène ses appareils avec elle', () => {
  const house = homeOf('Maison à étage, 3 chambres');
  const up = floorViews(house).find((v) => v.doc.rooms.some((r) => r.name === 'Chambre 1'));
  assert.ok(up.index > 0);
  const to = between(SMALL, house)(inRoom(SMALL, 'Chambre 1'));
  assert.ok(isIn(house, 'Chambre 1', to, up.index));
  assert.equal(Math.round((to[1] - GROUND - up.elevation) * 100), 140);
});

test('une lampe posée à la main garde ses réglages sur celle du nouveau plan', () => {
  const move = between(SMALL, LARGE), at = inRoom(SMALL, 'Salon');
  const pins = [
    { id: 'a1', entity: 'light.salon', position: at, label: 'Mon lustre', color: '#ff0000', lightMesh: 'abat-jour', lightMeshIndex: 4 },
    { id: 'plan_lamp_vieux', entity: 'light.bureau', position: inRoom(SMALL, 'Bureau'), icon: 'mdi:desk' },
    { id: 'plan_lamp_perdu', entity: 'light.chambre', position: inRoom(SMALL, 'Chambre 1') },
    { id: 'a2', entity: 'sensor.salon', position: at },
  ];
  const out = followRooms(pins, move, [{ id: 'i1', entity: 'light.salon' }, { id: 'i2', entity: 'light.bureau' }]);
  assert.deepEqual(out.map((p) => p.id), ['plan_lamp_i1', 'plan_lamp_i2', 'anchor_perdu', 'a2']);
  assert.deepEqual([out[0].label, out[0].color, out[0].lightMesh, out[1].icon], ['Mon lustre', '#ff0000', undefined, 'mdi:desk']);
  assert.ok(isIn(LARGE, 'Chambre 1', out[2].position) && isIn(LARGE, 'Salon', out[3].position));
  assert.equal(pins[0].id, 'a1', 'la scène d’avant n’est pas touchée');
  // Deux pastilles pour la même lampe : une seule reste.
  assert.equal(followRooms([pins[0], { ...pins[0], id: 'a9' }], move, [{ id: 'i1', entity: 'light.salon' }]).length, 1);
});

test('une vue enregistrée regarde la même pièce, du même côté', () => {
  const target = inRoom(SMALL, 'Salon', { y: 0 }), position = [target[0] + 3, target[1] + 4, target[2] + 3];
  const [v] = followViews([{ id: 'v', position, target }], between(SMALL, LARGE));
  assert.ok(isIn(LARGE, 'Salon', v.target));
  for (const i of [0, 1, 2]) assert.ok(Math.abs(v.position[i] - v.target[i] - (position[i] - target[i])) < 0.002);
});

/** Les pièces de part et d'autre d'une ouverture ; rien : dehors. */
const sidesOf = (plan, id) => {
  const o = plan.openings.find((q) => q.id === id), at = openingPoint(plan, o), [a, b] = wallEnds(plan, plan.walls.find((w) => w.id === o.wall));
  const l = Math.hypot(b.x - a.x, b.y - a.y), n = { x: (-(b.y - a.y) / l) * 0.35, y: ((b.x - a.x) / l) * 0.35 };
  const name = (p) => planRooms(plan).find((r) => pointInPolygon(p, r.poly))?.name ?? '';
  return [name({ x: at.x + n.x, y: at.y + n.y }), name({ x: at.x - n.x, y: at.y - n.y })].sort();
};

test('la porte d’entrée garde son capteur, et les autres le leur', () => {
  const outer = (plan) => plan.openings.find((o) => o.kind === 'door' && sidesOf(plan, o.id).join() === ',Entrée');
  const inner = SMALL.openings.find((o) => o.kind === 'door' && sidesOf(SMALL, o.id).includes('Bureau'));
  const front = outer(SMALL), there = outer(LARGE);
  assert.ok(front && there && inner);
  const parts = [
    { id: 'p1', entity: 'binary_sensor.entree', node: leafName(front.id, 1), label: 'Entrée', openColor: '#f00' },
    { id: 'p2', entity: 'binary_sensor.bureau', node: leafName(inner.id, 1) },
    { id: 'p3', entity: '', node: leafName(front.id, 2) },
    { id: 'p4', entity: 'cover.portail', node: 'Portail' },
  ];
  const out = followDoors(parts, SMALL, LARGE);
  assert.deepEqual([out[0].node, out[0].label, out[0].openColor], [leafName(there.id, 1), 'Entrée', '#f00']);
  const now = LARGE.openings.find((o) => leafName(o.id, 1) === out[1].node);
  assert.ok(now && sidesOf(LARGE, now.id).includes('Bureau'), 'la porte du bureau');
  assert.equal(out[2].node, leafName(there.id, 2), 'le second vantail suit le premier');
  assert.equal(out[3].node, 'Portail', 'un objet importé n’est pas une porte du plan');
  assert.deepEqual(followDoors(parts, SMALL, SMALL), parts, 'la même maison');
});

test('un capteur posé sur le seuil suit sa porte, du même côté', () => {
  const outer = (plan) => plan.openings.find((o) => o.kind === 'door' && sidesOf(plan, o.id).join() === ',Entrée');
  const step = (plan, out) => {
    const o = outer(plan), at = openingPoint(plan, o), [a, b] = wallEnds(plan, plan.walls.find((w) => w.id === o.wall)), c = centreOf(plan);
    const l = Math.hypot(b.x - a.x, b.y - a.y), n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
    const inside = planRooms(plan).some((r) => pointInPolygon({ x: at.x + n.x * 0.35, y: at.y + n.y * 0.35 }, r.poly)), s = (inside ? -1 : 1) * out;
    return [at.x + n.x * s - c.x, GROUND + 2.1, at.y + n.y * s - c.y];
  };
  const move = between(SMALL, LARGE), near = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);
  assert.ok(near(move(step(SMALL, 0.4), 'binary_sensor.entree'), step(LARGE, 0.4)) < 0.01, 'dehors');
  assert.ok(near(move(step(SMALL, -0.3), 'binary_sensor.entree'), step(LARGE, -0.3)) < 0.01, 'dedans');
});
