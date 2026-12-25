import test from 'node:test';
import assert from 'node:assert/strict';
import { activity, enliven, fits, follows, living, rolesOf, tells } from './spots.mjs';
import { aliveGeometry, PART, sourceOf } from './mesh.mjs';
import { dutyOf, Robot, roomsNamed } from './robot.mjs';
import { planRooms } from '../plan/room-views.mjs';
import { pointInPolygon } from '../plan/geometry.mjs';
import { along, dockIn, legOf, lanes, MOWER, Tour, VACUUM } from './rounds.mjs';
import { Ground } from '../walk/ground.mjs';
import { addRect, addWall, reconcileRooms } from '../plan/graph.mjs';

const emptyPlan = () => ({ version: 2, wallHeight: 2.5, wallThickness: 0.2, nodes: [], walls: [], rooms: [], openings: [], items: [] });
const nodeOf = (plan, id) => plan.nodes.find((n) => n.id === id);
/** 8 × 6 m, une cloison à x = 5 percée d'une porte : salon à gauche, cuisine à droite. */
function house(items = []) {
  const plan = emptyPlan();
  addRect(plan, 0, 0, 8, 6);
  addWall(plan, { x: 5, y: 0 }, { x: 5, y: 6 });
  reconcileRooms(plan, () => 'x', () => '#caa');
  const inner = plan.walls.find((w) => nodeOf(plan, w.a).x === 5 && nodeOf(plan, w.b).x === 5);
  plan.openings.push({ id: 'porte', wall: inner.id, kind: 'door', offset: 3, width: 0.9, height: 2, sill: 0 });
  plan.items = items.map((it, i) => ({ id: `m${i}`, rotation: 0, ...it }));
  return plan;
}
const named = (plan) => { for (const r of planRooms(plan)) { const room = plan.rooms.find((q) => q.id === r.id); room.name = pointInPolygon({ x: 1, y: 1 }, r.poly) ? 'Salon' : 'Cuisine'; } return plan; };
const idOf = (plan, name) => plan.rooms.find((r) => r.name === name).id;
const views = (plan) => [{ index: 0, doc: plan }];
const thing = (entity, name = entity.split('.')[1].replace(/_/g, ' '), more = {}) => ({ entity, name, ...more });
const pin = (entity, x, y, more = {}) => ({ ...thing(entity), floor: 0, at: { x, y }, ...more });
const linked = (spots) => Object.fromEntries(spots.map((s) => [`${s.item?.model ?? '-'}:${s.role}`, s.entities]));

test('ce que chaque meuble sait faire', () => {
  assert.deepEqual(rolesOf('televisionModern'), ['screen']);
  assert.deepEqual(rolesOf('washerDryerStacked'), ['wash', 'dry']);
  assert.deepEqual(rolesOf('q_Bathroom_WashingMachine'), ['wash']);
  assert.deepEqual(rolesOf('p_radiator'), ['heat']);
  assert.deepEqual(rolesOf('q_Bed_King'), []);
  // Un meuble importé garde son mystère, même s'il s'appelle « aquarium ».
  assert.deepEqual(rolesOf('/local/aquarium.glb'), []);
});

test('un appareil ne parle que de ce qu’il est', () => {
  assert.ok(fits('screen', thing('media_player.x', 'BRAVIA XR-55X90J', { kind: 'tv' })) > fits('screen', thing('media_player.salon', 'Télé')));
  assert.equal(fits('screen', thing('media_player.nesthub', 'Cuisine')), 0);
  assert.equal(fits('music', thing('media_player.tv', 'Télévision')), 0);
  assert.ok(fits('music', thing('media_player.nesthub', 'Cuisine')) > 0);
  assert.ok(fits('wash', thing('binary_sensor.lave_linge_en_marche', 'Lave-linge en marche', { kind: 'running' })) > 0);
  // Ni la prise, ni l'heure de fin, ni un interrupteur virtuel ne disent que le tambour tourne.
  for (const t of [thing('switch.prise_lave_linge'), thing('sensor.lave_linge_fin', 'Lave-linge fin', { kind: 'timestamp' }), thing('input_boolean.lave_linge_a_sortir'), thing('sensor.lave_linge_energie', 'Lave-linge énergie', { kind: 'energy', unit: 'kWh' })]) assert.equal(fits('wash', t), 0, t.entity);
  assert.equal(fits('wash', thing('binary_sensor.lave_vaisselle_en_marche', 'Lave-vaisselle en marche', { kind: 'running' })), 0);
  assert.equal(fits('wash', thing('binary_sensor.dishwasher', 'Dishwasher running', { kind: 'running' })), 0);
  assert.equal(fits('heat', thing('climate.clim_salon', 'Clim salon')), 0);
  assert.equal(fits('blades', thing('fan.purificateur', 'Purificateur d’air')), 0);
  assert.ok(fits('blades', thing('fan.chambre', 'Chambre')) > 0);
});

test('ce qu’il fait en ce moment', () => {
  const tv = (state, attributes) => activity('screen', 'media_player.tv', { state, attributes });
  assert.deepEqual([tv('off').on, tv('standby').on, tv('idle').on, tv('idle').busy, tv('playing').busy, tv('paused').on, tv('paused').busy, tv('on').busy], [false, false, true, false, true, true, false, true]);
  assert.equal(tv('playing', { entity_picture: '/a.jpg' }).picture, '/a.jpg');
  assert.equal(tv('unavailable'), null);
  assert.equal(activity('music', 'media_player.x', { state: 'paused' }).on, false);
  const heats = (state, attributes) => activity('heat', 'climate.x', { state, attributes }).on;
  assert.equal(heats('heat', { hvac_action: 'idle', current_temperature: 18, temperature: 21 }), false);
  assert.equal(heats('heat', { hvac_action: 'heating' }), true);
  assert.equal(heats('heat', { current_temperature: 18, temperature: 21 }), true);
  assert.equal(heats('heat', { current_temperature: 21, temperature: 20 }), false);
  assert.equal(heats('off', { current_temperature: 18, temperature: 21 }), false);
  const w = (state, unit = 'W') => activity('wash', 'sensor.w', { state, attributes: { unit_of_measurement: unit } }).on;
  assert.deepEqual([w('2.1'), w('340'), w('0.34', 'kW'), w('0')], [false, true, true, false]);
  const says = (state) => activity('wash', 'sensor.programme', { state }).on;
  assert.deepEqual(['Run', 'running', 'Essorage', 'rinse', 'spin', 'finished', 'ready', 'idle', 'Coton 40', ''].map(says), [true, true, true, true, true, false, false, false, false, false]);
  assert.equal(activity('blades', 'fan.x', { state: 'on', attributes: { percentage: 25 } }).pace, 0.25);
});

test('une même télé a plusieurs lecteurs : on suit celui qui joue', () => {
  const states = { 'media_player.a': { state: 'unavailable' }, 'media_player.b': { state: 'off' }, 'media_player.c': { state: 'playing', attributes: { entity_picture: '/c.jpg' } } };
  assert.equal(living('screen', Object.keys(states), states).picture, '/c.jpg');
  assert.equal(living('screen', ['media_player.a'], states), null);
  // Une machine : le premier capteur qui répond, pas le plus optimiste.
  assert.equal(living('wash', ['binary_sensor.on', 'sensor.w'], { 'binary_sensor.on': { state: 'off' }, 'sensor.w': { state: '300' } }).on, false);
  assert.equal(living('wash', ['binary_sensor.on', 'sensor.w'], { 'binary_sensor.on': { state: 'unavailable' }, 'sensor.w': { state: '300' } }).on, true);
});

test('chaque meuble trouve son appareil sans réglage', () => {
  const plan = named(house([{ model: 'televisionModern', x: 1, y: 0.5 }, { model: 'televisionModern', x: 7, y: 0.5 }, { model: 'washer', x: 7.4, y: 5.4 }, { model: 'kitchenCoffeeMachine', x: 6, y: 5.5 }, { model: 'speaker', x: 4, y: 5 }]));
  const salon = idOf(plan, 'Salon'), cuisine = idOf(plan, 'Cuisine');
  const spots = enliven(views(plan), [pin('media_player.bravia', 1.1, 0.6, { kind: 'tv' }), pin('switch.cafetiere', 6, 5.5)], [
    thing('media_player.cast_salon', 'Chromecast', { floor: 0, room: salon }), thing('media_player.tv_cuisine', 'TV', { floor: 0, room: cuisine }),
    thing('media_player.tele_salon_2', 'Téléviseur Salon'), thing('media_player.garage', 'TV du garage', { elsewhere: true }),
    thing('binary_sensor.lave_linge_en_marche', 'Lave-linge en marche', { kind: 'running' }), thing('media_player.sonos', 'Sonos', { floor: 0, room: salon }),
  ]);
  const by = (x) => spots.find((s) => Math.abs(s.at.x - x) < 0.1)?.entities;
  assert.deepEqual(by(1), ['media_player.bravia', 'media_player.cast_salon', 'media_player.tele_salon_2']);
  assert.deepEqual(by(7), ['media_player.tv_cuisine']);
  // Un seul lave-linge dans la maison : c'est lui, même si son capteur n'est rangé nulle part.
  assert.deepEqual(by(7.4), ['binary_sensor.lave_linge_en_marche']);
  assert.deepEqual(by(6), ['switch.cafetiere']);
  assert.deepEqual(by(4), ['media_player.sonos']);
});

test('dans le doute, rien ne s’anime', () => {
  const plan = named(house([{ model: 'washer', x: 1, y: 5 }, { model: 'washer', x: 7, y: 5 }, { model: 'televisionModern', x: 1, y: 0.5 }, { model: 'televisionModern', x: 7, y: 0.5, follows: '' }]));
  // Deux lave-linge et un capteur sans pièce ; une télé rangée dans une pièce absente du plan ; une télé à qui l'on a dit « aucun ».
  const spots = enliven(views(plan), [pin('media_player.tv_cuisine', 7, 0.5, { kind: 'tv' })], [thing('binary_sensor.lave_linge', 'Lave-linge', { kind: 'running' }), thing('media_player.tv_chambre', 'TV', { kind: 'tv', elsewhere: true })]);
  // Les télés restent, éteintes : un verre noir plutôt que le gris du modèle.
  assert.deepEqual(linked(spots), { 'televisionModern:screen': [] });
});

test('le choix fait à la main passe avant tout', () => {
  const plan = named(house([{ model: 'televisionModern', x: 1, y: 0.5, follows: 'switch.prise_tv' }, { model: 'televisionModern', x: 3, y: 5 }]));
  const spots = enliven(views(plan), [pin('media_player.tv', 1, 0.5, { kind: 'tv' })]);
  assert.deepEqual(spots.map((s) => [s.at.x, s.entities]), [[1, ['switch.prise_tv']], [3, ['media_player.tv']]]);
});

test('sans meuble, la musique et la chaleur montent de leur pastille', () => {
  const plan = named(house());
  const spots = enliven(views(plan), [pin('media_player.nesthub', 6, 5), pin('climate.salon', 1, 1), pin('media_player.tv', 2, 2, { kind: 'tv' }), pin('light.x', 2, 3)]);
  assert.deepEqual(spots.map((s) => [s.role, s.item, s.entities[0]]), [['music', null, 'media_player.nesthub'], ['heat', null, 'climate.salon']]);
});

// ── La tournée ──────────────────────────────────────────────────────────────

test('le robot couvre la pièce sans traverser un meuble', () => {
  const plan = named(house([{ model: 'q_Couch_Large2', x: 2.5, y: 3 }]));
  const ground = new Ground(plan, { outside: false }), room = planRooms(plan).find((r) => r.name === 'Salon');
  const all = lanes(room.poly, VACUUM.lane, (p) => ground.clear(p, VACUUM.radius)), total = all.reduce((a, [p, q]) => a + Math.hypot(p.x - q.x, p.y - q.y), 0);
  // 30 m² moins les bords et le canapé : au moins la moitié est couverte.
  assert.ok(total * VACUUM.lane > 14, `${total} m`);
  for (const [a, b] of all) for (let k = 0; k <= 10; k++) { const p = { x: a.x + (b.x - a.x) * k / 10, y: a.y + (b.y - a.y) * k / 10 }; assert.ok(ground.clear(p, 0.12), `${p.x} ${p.y}`); }
});

test('il fait la pièce de sa base, puis passe à l’autre par la porte, et rentre', () => {
  const plan = named(house()), tour = new Tour(plan, VACUUM, { x: 0.4, y: 3 });
  assert.equal(tour.room, idOf(plan, 'Salon'));
  const t0 = performance.now();
  let was = tour.here().p, worst = 0, crossed = null;
  for (let i = 0; i < 60_000 && tour.k === 0; i++) tour.step(0.5);
  assert.equal(tour.room, idOf(plan, 'Cuisine'));
  was = tour.here().p;
  for (let i = 0; i < 400; i++) { tour.step(0.2); const p = tour.here().p; worst = Math.max(worst, Math.hypot(p.x - was.x, p.y - was.y)); if (was.x < 5 && p.x >= 5) crossed = p; was = p; }
  assert.ok(worst < 0.06, `un saut de ${worst} m`);
  assert.ok(crossed && Math.abs(crossed.y - 3) < 0.45, `par la porte : ${crossed?.y}`);
  const back = tour.home(was);
  assert.deepEqual(back.pts[back.pts.length - 1], { x: 0.4, y: 3 });
  assert.ok(performance.now() - t0 < 1500);
});

test('une seule pièce quand le robot dit laquelle, et la bonne place si la page s’ouvre en cours de route', () => {
  const plan = named(house()), tour = new Tour(plan, VACUUM, { x: 0.4, y: 3 });
  tour.go([idOf(plan, 'Cuisine')]);
  assert.equal(tour.room, idOf(plan, 'Cuisine'));
  tour.go();
  const first = tour.leg.length / VACUUM.speed;
  tour.go();
  tour.seek(60);
  assert.equal(tour.room, idOf(plan, 'Salon'));
  assert.ok(Math.abs(tour.s - 60 * VACUUM.speed) < 0.01);
  tour.seek(first * 1.3);
  assert.equal(tour.room, idOf(plan, 'Cuisine'));
});

test('la tondeuse reste dehors', () => {
  const plan = named(house()), tour = new Tour(plan, MOWER, { x: -2, y: 3 }, true), leg = tour.leg;
  assert.ok(leg.length > 200, `${leg.length} m`);
  for (let s = 0; s < leg.length; s += 1.7) { const { p } = along(leg, s); assert.ok(p.x < 0 || p.x > 8 || p.y < 0 || p.y > 6, `${p.x} ${p.y}`); }
});

test('la base se met contre un mur, tournée vers la pièce', () => {
  const plan = named(house([{ model: 'q_Couch_Large2', x: 0.6, y: 3, rotation: 90 }]));
  const ground = new Ground(plan, { outside: false }), room = planRooms(plan).find((r) => r.name === 'Salon');
  const d = dockIn(ground, room.poly, { x: 2, y: 0.8 });
  assert.ok(Math.abs(d.at.y - 0.3) < 0.12 && Math.abs(d.at.x - 2) < 0.2, JSON.stringify(d));
  assert.ok(d.front.y > 0.99);
});

test('un trajet se lit en mètres', () => {
  const leg = legOf([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 4 }]);
  assert.equal(leg.length, 7);
  assert.deepEqual(along(leg, 5), { p: { x: 3, y: 2 }, dir: { x: 0, y: 1 } });
  assert.deepEqual(along(leg, 99).p, { x: 3, y: 4 });
});

test('à la main, on peut choisir plus large', () => {
  assert.ok(follows('wash', thing('switch.prise_3')) && follows('wash', thing('sensor.p3', 'P3', { unit: 'W' })) && follows('screen', thing('media_player.kodi')));
  assert.ok(!follows('wash', thing('media_player.kodi')) && !follows('wash', thing('sensor.t', 'T', { unit: '°C', kind: 'temperature' })) && !follows('heat', thing('fan.x')) && !follows('tank', thing('cover.x')));
});

// ── Le dessin ───────────────────────────────────────────────────────────────

/** Les coins d'une partie : positions, et ce qui les suit. */
function corners(geo, part) {
  const p = geo.getAttribute('position'), at = geo.getAttribute('owlAt'), wall = geo.getAttribute('owlWall'), out = [];
  for (let i = 0; i < p.count; i++) if (Math.round(at.getZ(i)) === part) out.push({ x: p.getX(i), y: p.getY(i), z: p.getZ(i), slot: at.getW(i), wall: wall.getX(i) });
  return out;
}

test('l’image se pose sur l’écran, et sa lueur reste dans la pièce', () => {
  // Contre le mur de gauche du salon, tournée vers la droite.
  const plan = named(house([{ model: 'televisionModern', x: 0.35, y: 3, rotation: 270, elevation: 0.5 }]));
  const spots = enliven(views(plan), [pin('media_player.tv', 0.35, 3, { kind: 'tv' })]), src = sourceOf(plan, spots[0]);
  assert.ok(src.fx > 0.99 && Math.abs(src.fz) < 1e-6, 'elle regarde la pièce');
  const geo = aliveGeometry(plan, spots, () => 7, () => 0, true), screen = corners(geo, PART.screen), glow = corners(geo, PART.glow);
  assert.equal(screen.length, 6);
  assert.ok(screen.every((c) => c.slot === 7 && c.x > 0.35 && c.x < 0.48 && Math.abs(c.z - 3) < 0.69 && c.y > 0.6 && c.y < 1.42), JSON.stringify(screen[0]));
  assert.ok(glow.length > 12 && glow.every((c) => c.x > 0.09 && c.x < 4.91 && c.z > 0.09 && c.z < 5.91), 'rien ne passe à travers les murs');
  // Le haut des murs descend avec eux ; le sol ne bouge pas.
  assert.ok(glow.some((c) => c.y > 2.4 && c.wall > 0) && glow.filter((c) => c.y < 0.1).every((c) => c.y > 0.04));
  // Un radiateur accroché à un mur qui descend s'en va avec lui.
  const warm = named(house([{ model: 'p_radiator', x: 2, y: 0.14, follows: 'climate.x' }])), hot = aliveGeometry(warm, enliven(views(warm), []), () => 0, () => 3, true);
  assert.ok(corners(hot, PART.ember).every((c) => c.wall === -3) && corners(hot, PART.waves).length === 6);
  assert.equal(aliveGeometry(plan, [], () => 0, () => 0, true), null);
});

// ── Le robot ────────────────────────────────────────────────────────────────

test('l’état du robot dit ce qu’il fait, et où', () => {
  assert.deepEqual(['cleaning', 'mowing', 'returning', 'paused', 'error', 'docked', 'idle', 'unavailable', undefined].map(dutyOf), ['work', 'work', 'home', 'stay', 'stay', 'dock', 'dock', null, null]);
  const plan = named(house()), rooms = (...said) => roomsNamed(plan, said).map((id) => plan.rooms.find((r) => r.id === id).name);
  assert.deepEqual(rooms('Cuisine'), ['Cuisine']);
  assert.deepEqual(rooms(['salon', 'cuisine'], 3, null).sort(), ['Cuisine', 'Salon']);
  assert.deepEqual(rooms('Garage', 'salons', undefined), []);
});

test('le robot part, fait sa pièce, s’arrête et rentre se charger', () => {
  const plan = named(house()), robot = new Robot({ entity: 'vacuum.x', floor: 0, at: { x: 0.5, y: 3 }, garden: false }, plan);
  const at = () => robot.group.children[1].position, dock = at().clone();
  // La base est contre un mur, pas au milieu de la pièce.
  assert.ok(dock.x < 0.45, `${dock.x}`);
  robot.apply({ state: 'docked' });
  assert.equal(robot.moving, false);
  assert.equal(robot.apply({ state: 'cleaning', attributes: { current_room: 'Cuisine' } }, ['Cuisine']), true);
  for (let i = 0; i < 700; i++) robot.step(0.05, 1, 0.1);
  const kitchen = planRooms(plan).find((r) => r.name === 'Cuisine').poly;
  for (let i = 0; i < 700; i++) robot.step(0.05, 1, 0.1);
  assert.ok(pointInPolygon({ x: at().x, y: at().z }, kitchen), 'il est dans la pièce que dit Home Assistant');
  robot.apply({ state: 'paused' }, []);
  const held = at().clone();
  robot.step(1, 1, 0.1);
  assert.ok(at().distanceTo(held) < 1e-6);
  robot.apply({ state: 'docked' }, []);
  for (let i = 0; i < 400; i++) robot.step(0.05, 1, 0.1);
  assert.ok(at().distanceTo(dock) < 0.02, 'il est rentré');
  assert.equal(robot.moving, false, 'et ne demande plus d’image');
  // On ouvre la page pendant qu'il travaille : il est déjà loin de sa base.
  const late = new Robot({ entity: 'vacuum.x', floor: 0, at: { x: 0.5, y: 3 }, garden: false }, plan), now = Date.now();
  late.apply({ state: 'cleaning', last_changed: new Date(now - 60_000).toISOString() }, [], now);
  assert.ok(late.group.children[1].position.distanceTo(dock) > 0.5);
});

test('un capteur, même sans rien commander, dit quelles machines la maison possède', () => {
  const has = (entity, name, kind, unit) => tells({ entity, name, kind, unit });
  assert.deepEqual(has('binary_sensor.lave_linge_en_marche', 'Lave-linge en marche', 'running'), ['wash']);
  assert.deepEqual(has('switch.prise_seche_linge', 'Prise sèche-linge'), ['dry']);
  assert.deepEqual(has('sensor.washer_power', 'Washer power', 'power', 'W'), ['wash']);
  assert.deepEqual(has('media_player.chambre', 'TV chambre'), ['screen']);
  assert.deepEqual(has('climate.salon', 'Radiateur salon'), ['heat']);
  assert.deepEqual(has('climate.poele', 'Poêle à granulés'), ['fire']);
  assert.deepEqual(has('switch.aquarium', 'Aquarium'), ['tank']);
  for (const [entity, name] of [['binary_sensor.lave_vaisselle', 'Lave-vaisselle'], ['switch.dish_washer', 'Dish washer'], ['switch.hair_dryer', 'Hair dryer'], ['switch.seche_cheveux', 'Sèche-cheveux'], ['climate.sol', 'Plancher chauffant'], ['climate.pac', 'Pompe à chaleur'], ['climate.clim', 'Clim chambre'], ['media_player.enceinte', 'Enceinte'], ['light.aquarium', 'Lumière'], ['automation.lave_linge', 'Lave-linge fini']]) assert.deepEqual(has(entity, name), [], name);
});
