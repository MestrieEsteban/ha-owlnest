import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { coverage, dress, facadesOf, shadeKind } from './spots.mjs';
import { shadesGeometry } from './mesh.mjs';
import { Shades } from './shades.mjs';
import { OrderFeed } from './orders.mjs';
import { addRect, addWall, reconcileRooms } from '../plan/graph.mjs';

const emptyPlan = () => ({ version: 2, wallHeight: 2.5, wallThickness: 0.2, nodes: [], walls: [], rooms: [], openings: [], items: [] });
const nodeOf = (plan, id) => plan.nodes.find((n) => n.id === id);
const wallOn = (plan, test) => plan.walls.find((w) => test(nodeOf(plan, w.a), nodeOf(plan, w.b)));
let n = 0;
/** 8 × 6 m, une cloison à x = 4 ; deux fenêtres au sud à gauche, une à droite, une porte dans la cloison. */
function house() {
  const plan = emptyPlan();
  addRect(plan, 0, 0, 8, 6);
  addWall(plan, { x: 4, y: 0 }, { x: 4, y: 6 });
  reconcileRooms(plan, () => `Pièce ${++n}`, () => '#caa');
  const south = (left) => wallOn(plan, (a, b) => a.y === 6 && b.y === 6 && (Math.min(a.x, b.x) < 3) === left);
  const put = (id, wall, x, more = {}) => { const a = nodeOf(plan, wall.a), at = Math.abs(x - a.x); plan.openings.push({ id, wall: wall.id, kind: 'window', offset: at, width: 1.2, height: 1.2, sill: 0.9, hinge: 'start', swing: 'back', ...more }); };
  put('g1', south(true), 1);
  put('g2', south(true), 3);
  put('d1', south(false), 6);
  const inner = wallOn(plan, (a, b) => a.x === 4 && b.x === 4);
  put('porte', inner, 4, { kind: 'door', sill: 0, height: 2, offset: 3 });
  return plan;
}
const pin = (entity, x, y, kind = 'shutter') => ({ entity, kind, at: { x, y } });
const kinds = () => 'shutter';
const pairs = (spots) => Object.fromEntries(spots.map((s) => [`${s.opening}:${s.kind}`, s.entity]));

test('la classe dit ce qui descend devant la fenêtre ; sinon le nom ; sinon un volet', () => {
  assert.equal(shadeKind('cover.a', 'shutter'), 'shutter');
  assert.equal(shadeKind('cover.a', 'curtain'), 'curtain');
  assert.equal(shadeKind('cover.a', 'garage'), null);
  assert.equal(shadeKind('cover.porte_garage'), null);
  assert.equal(shadeKind('cover.x', undefined, 'Rideau du salon'), 'curtain');
  assert.equal(shadeKind('cover.store_banne'), 'awning');
  assert.equal(shadeKind('cover.cuisine'), 'shutter');
  assert.equal(shadeKind('light.cuisine'), null);
  // La classe de Home Assistant passe avant le nom.
  assert.equal(shadeKind('cover.volet_salon_rideau', 'shutter', 'Volet salon'), 'shutter');
});

test('de combien la fenêtre est couverte', () => {
  const c = (state, attributes, kind = 'shutter') => coverage({ state, attributes }, kind);
  assert.equal(c('open', { current_position: 40 }), 0.6);
  assert.equal(c('closed', {}), 1);
  assert.equal(c('open', {}), 0);
  assert.equal(c('closing', {}), 1);
  assert.equal(c('opening', { current_position: 100 }), 0);
  assert.equal(c('unknown', {}), null);
  assert.equal(c('unavailable', { current_position: 0 }), null);
  assert.equal(coverage(undefined, 'shutter'), null);
  // Un store banne ouvert est déployé.
  assert.equal(c('open', {}, 'awning'), 1);
});

test('un volet va à la fenêtre la plus proche de sa pièce, jamais à celle du voisin', () => {
  const plan = house();
  assert.deepEqual(facadesOf(plan).map((f) => f.o.id).sort(), ['d1', 'g1', 'g2']);
  // Celui de droite est plus près de la fenêtre g2, mais elle est derrière la cloison.
  const got = pairs(dress(plan, [pin('cover.gauche', 3.2, 5.5), pin('cover.droite', 4.3, 5.6)], kinds));
  assert.deepEqual(got, { 'g2:shutter': 'cover.gauche', 'd1:shutter': 'cover.droite' });
});

test('deux volets dans une pièce se partagent ses fenêtres ; un rideau rejoint un volet', () => {
  const plan = house();
  const got = pairs(dress(plan, [pin('cover.a', 1.1, 5), pin('cover.b', 1.3, 5), pin('cover.c', 1, 5.5, 'curtain')], kinds));
  assert.deepEqual(got, { 'g1:shutter': 'cover.a', 'g2:shutter': 'cover.b', 'g1:curtain': 'cover.c' });
});

test('un volet posé au milieu de la pièce habille quand même sa fenêtre ; dehors, seulement s’il en est près', () => {
  const plan = house();
  assert.deepEqual(pairs(dress(plan, [pin('cover.a', 6, 1)], kinds)), { 'd1:shutter': 'cover.a' });
  assert.deepEqual(pairs(dress(plan, [pin('cover.a', 6, 7)], kinds)), { 'd1:shutter': 'cover.a' });
  assert.deepEqual(dress(plan, [pin('cover.a', 6, 12)], kinds), []);
});

test('le plan peut le dire lui-même : un moteur pour deux fenêtres, une fenêtre sans rien', () => {
  const plan = house(), of = (id) => plan.openings.find((o) => o.id === id);
  of('g1').cover = 'cover.a';
  of('g2').cover = 'cover.a';
  of('d1').cover = '';
  // Sa pastille, posée à droite, n'habille plus rien là-bas.
  assert.deepEqual(pairs(dress(plan, [pin('cover.a', 6, 5), pin('cover.b', 6, 5.2)], kinds)), { 'g1:shutter': 'cover.a', 'g2:shutter': 'cover.a' });
});

test('le volet couvre sa fenêtre, dehors ; le store et les rideaux sont dedans', () => {
  const plan = house(), box = (kind) => {
    const g = shadesGeometry(plan, [{ entity: 'cover.a', kind, opening: 'd1' }], () => 0, true);
    g.computeBoundingBox();
    assert.ok(g.getAttribute('position').array.every(Number.isFinite) && g.getAttribute('owlFold').array.every(Number.isFinite));
    return g.boundingBox;
  };
  const v = box('shutter');
  assert.ok(v.min.z > 6.05 && v.max.z < 6.2, `${v.min.z} ${v.max.z}`);
  assert.ok(v.min.x >= 5.39 && v.max.x <= 6.61 && v.min.y >= 0.89 && v.max.y <= 2.13);
  for (const kind of ['blind', 'shade', 'curtain']) { const b = box(kind); assert.ok(b.max.z < 5.95 && b.min.z > 5.6, `${kind} ${b.min.z} ${b.max.z}`); }
  assert.ok(box('awning').max.z > 6.9);
});

test('ouvert, tout le volet tient dans son coffre', () => {
  const plan = house(), g = shadesGeometry(plan, [{ entity: 'cover.a', kind: 'shutter', opening: 'd1' }], () => 0, true);
  const p = g.getAttribute('position'), f = g.getAttribute('owlFold'), s = g.getAttribute('owlShade');
  for (let i = 0; i < p.count; i++) if (s.getW(i) > 0) assert.ok(p.getY(i) + f.getY(i) > 1.8, String(p.getY(i) + f.getY(i)));
  // Il descend avec son mur : son numéro est celui du mur de la fenêtre.
  const wall = plan.walls.findIndex((w) => w.id === plan.openings.find((o) => o.id === 'd1').wall);
  assert.equal(s.getY(0), wall + 1);
});

const low = () => ({ owlnestLowTex: { value: null }, owlnestCut: { value: 0.4 }, owlnestGhost: { value: 0 } });
const dressed = () => {
  const plan = house(), group = new THREE.Group(), shades = new Shades(low);
  const floor = { doc: plan, group, cut: true, spots: [{ entity: 'cover.a', kind: 'shutter', opening: 'd1' }] };
  shades.build([floor]);
  return { shades, group, floor };
};

test('au chargement le volet est déjà à sa place, puis il suit le vrai en douceur', () => {
  const { shades, group } = dressed();
  assert.equal(group.children.length, 1);
  assert.equal(shades.apply({ 'cover.a': { state: 'closed' } }), true);
  assert.equal(shades.step(0.016), false, 'rien ne s’anime à l’arrivée');
  assert.equal(shades.shut('d1'), 1);
  assert.equal(shades.apply({ 'cover.a': { state: 'open' } }), true);
  let t = 0;
  while (shades.step(0.05) && t < 10) t += 0.05;
  assert.ok(t > 1 && t < 2.5, String(t));
  assert.equal(shades.shut('d1'), 0);
  assert.equal(shades.apply({ 'cover.a': { state: 'open' } }), false);
});

test('un moteur muet suit le dernier ordre donné ; un moteur absent ne bouge pas', () => {
  const { shades } = dressed();
  shades.apply({ 'cover.a': { state: 'unknown' } });
  assert.equal(shades.shut('d1'), 0);
  assert.equal(shades.apply({ 'cover.a': { state: 'unknown' } }, { 'cover.a': 1 }), true);
  assert.equal(shades.shut('d1'), 1);
  assert.equal(shades.apply({ 'cover.a': { state: 'unavailable' } }), false);
  assert.equal(shades.shut('d1'), 1);
  // Dès qu'il parle, c'est lui qu'on croit.
  shades.apply({ 'cover.a': { state: 'open', attributes: { current_position: 70 } } }, { 'cover.a': 1 });
  assert.ok(Math.abs(shades.shut('d1') - 0.3) < 1e-9);
});

test('une maison redessinée garde ses volets où ils étaient, sans laisser de maille derrière', () => {
  const { shades, group, floor } = dressed();
  shades.apply({ 'cover.a': { state: 'closed' } });
  shades.build([floor]);
  assert.equal(group.children.length, 1);
  assert.equal(shades.shut('d1'), 1);
  assert.equal(shades.step(0.016), false);
  shades.build([]);
  assert.equal(group.children.length, 0);
  assert.equal(shades.any, false);
});

test('la carte écoute les ordres une seule fois par connexion, et n’insiste pas auprès d’une vieille intégration', async () => {
  let asked = 0, say = null, told = 0, left = 0;
  const hass = { connection: { subscribeMessage: async (heard, msg) => { asked++; assert.equal(msg.type, 'owlnest/orders'); say = heard; return () => { left++; }; } } };
  const feed = new OrderFeed(() => { told++; });
  feed.attach(hass);
  feed.attach(hass);
  await null;
  assert.equal(asked, 1);
  say({ orders: { 'cover.a': 1 } });
  assert.deepEqual([feed.orders, told], [{ 'cover.a': 1 }, 1]);
  // Home Assistant redémarre : une nouvelle connexion, un nouvel abonnement, et plus rien de l'ancienne.
  const old = say;
  feed.attach({ connection: { subscribeMessage: async (heard) => { asked++; say = heard; return () => {}; } } });
  assert.deepEqual([asked, left], [2, 1]);
  old({ orders: {} });
  assert.deepEqual(feed.orders, { 'cover.a': 1 });
  const none = new OrderFeed(() => {});
  let tries = 0;
  const elder = { connection: { subscribeMessage: async () => { tries++; throw new Error('unknown command'); } } };
  none.attach(elder, 1000);
  await new Promise((go) => setTimeout(go, 0));
  none.attach(elder, 2000);
  assert.equal(tries, 1);
  none.attach(elder, 1000 + 6 * 60_000);
  assert.equal(tries, 2);
});
