import test from 'node:test';
import assert from 'node:assert/strict';
import { placeDevices, withMachines } from './known-devices.mjs';
import { knownHome } from './known-home.mjs';
import { readWords } from './describe.mjs';
import { arrangeAnyway } from './arrange.mjs';
import { readBrief } from './brief-read.mjs';
import { planFromBrief } from './brief.mjs';
import { furnishHouse, itemsIn } from './furnish.mjs';
import { itemElevation, itemSize } from './furniture.mjs';
import { floorViews } from './floors.mjs';
import { planRooms } from './room-views.mjs';
import { doorsOf } from './follow-rooms.mjs';
import { pointInPolygon } from './geometry.mjs';

const NAMES = { living: 'Salon', kitchen: 'Cuisine', bedroom: 'Chambre', bathroom: 'Salle de bain', toilet: 'WC', entrance: 'Entrée', corridor: 'Couloir', office: 'Bureau', laundry: 'Buanderie', garage: 'Garage', terrace: 'Terrasse', landing: 'Palier', floor: 'Étage' };
const homeOf = (words) => { const m = planFromBrief(readBrief(arrangeAnyway(readWords(words).wish, (k) => NAMES[k] ?? k, 0).brief), { aspect: 1 }); return furnishHouse(m.plan, m.wanted); };
const HOUSE = homeOf('Maison de plain-pied de 110 m², 2 chambres, cuisine séparée, garage, buanderie');
const areas = HOUSE.rooms.map((r) => ({ id: r.name, name: r.name }));
const put = (devices, taken) => placeDevices(HOUSE, { areas, lights: [], devices: devices.map(([entity, name, area, kind]) => ({ entity, name, area, kind })) }, taken);
const roomOf = (p, plan = HOUSE) => planRooms(floorViews(plan)[p.floor].doc).find((r) => pointInPolygon(p.at, r.poly))?.name;
const onItem = (p, model) => itemsIn(HOUSE, HOUSE.rooms.find((r) => r.name === roomOf(p)).id).some((it) => model.test(it.model) && Math.hypot(it.x - p.at.x, it.y - p.at.y) < 0.01);

test('chaque appareil va sur le meuble qui le montre, sinon dans sa pièce', () => {
  const { pins } = put([
    ['media_player.tv', 'Télé', 'Salon'], ['sensor.t', 'Température', 'Salon', 'temperature'],
    ['switch.frigo', 'Prise du frigo', 'Cuisine'], ['climate.c1', 'Thermostat', 'Chambre 1'],
  ]);
  const by = Object.fromEntries(pins.map((p) => [p.entity, p]));
  assert.deepEqual(pins.map((p) => [p.entity, roomOf(p)]).sort(), [['climate.c1', 'Chambre 1'], ['media_player.tv', 'Salon'], ['sensor.t', 'Salon'], ['switch.frigo', 'Cuisine']]);
  assert.ok(onItem(by['media_player.tv'], /television/), 'la télé');
  assert.ok(onItem(by['switch.frigo'], /fridge/i), 'le frigo');
  assert.ok(pins.every((p) => p.height > 0.2 && p.height < 2.4));
  // Au-dessus de la télé, qui est elle-même sur son meuble : l'image reste entière.
  const tv = HOUSE.items.find((it) => /television/.test(it.model));
  assert.ok(by['media_player.tv'].height > itemElevation(HOUSE, tv) + itemSize(tv).h);
});

const machines = (list, plan = HOUSE) => withMachines(plan, { areas: plan.rooms.map((r) => ({ id: r.name, name: r.name })), lights: [], machines: list.map(([role, area]) => ({ role, area })) });
const added = (plan, was = HOUSE) => plan.items.filter((it) => !was.items.some((q) => q.id === it.id));

test('une pièce chauffée a son radiateur, sous une fenêtre si elle peut', () => {
  const more = added(machines([['heat', 'Chambre 1'], ['heat', 'Chambre 1'], ['heat', 'Chambre 2']]));
  assert.deepEqual(more.map((it) => [it.model, roomOf({ floor: 0, at: it })]).sort(), [['p_radiator', 'Chambre 1'], ['p_radiator', 'Chambre 2']]);
  // Une fenêtre au-dessus de lui dans au moins une des deux chambres.
  const windows = doorsOf(HOUSE).filter((d) => d.opening.kind === 'window');
  assert.ok(more.some((it) => windows.some((w) => Math.hypot(w.at.x - it.x, w.at.y - it.y) < 0.5)), JSON.stringify(more));
  assert.equal(machines([['heat', 'Grenier']]), HOUSE);
});

test('le lave-linge est là où Home Assistant le dit, pas ailleurs', () => {
  const old = HOUSE.items.filter((it) => /^washer|WashingMachine|^dryer$/.test(it.model));
  assert.ok(old.length && old.every((it) => roomOf({ floor: 0, at: it }) === 'Buanderie'), 'l’ameublement le met dans la buanderie');
  assert.equal(machines([['wash', 'Buanderie']]), HOUSE, 'déjà à sa place');
  const plan = machines([['wash', 'Garage']]), now = plan.items.filter((it) => /^washer|WashingMachine/.test(it.model));
  assert.deepEqual(now.map((it) => roomOf({ floor: 0, at: it })), ['Garage'], 'une seule machine, dans le garage');
  assert.equal(plan.items.filter((it) => /^dryer$/.test(it.model)).length, HOUSE.items.filter((it) => /^dryer$/.test(it.model)).length, 'le sèche-linge n’a pas bougé');
});

test('une télé de chambre est sur un meuble, tournée vers le lit', () => {
  for (const room of ['Chambre 1', 'Chambre 2']) {
    const plan = machines([['screen', room]]), more = added(plan), tv = more.find((it) => /^television/.test(it.model)), bed = itemsIn(HOUSE, HOUSE.rooms.find((r) => r.name === room).id).find((it) => /Bed/.test(it.model));
    assert.ok(tv, room);
    assert.equal(roomOf({ floor: 0, at: tv }), room);
    assert.ok(itemElevation(plan, tv) > 0.3, 'posée sur un meuble, pas par terre');
    const a = (tv.rotation * Math.PI) / 180, front = { x: -Math.sin(a), y: Math.cos(a) };
    assert.ok(front.x * (bed.x - tv.x) + front.y * (bed.y - tv.y) > 0, 'le lit est devant l’écran');
  }
  assert.equal(machines([['screen', 'Salon']]), HOUSE, 'le salon a déjà la sienne');
});

test('le robot a sa pastille contre un mur, là où il y a de la place', () => {
  const { pins } = put([['vacuum.robot', 'Robot', 'Salon'], ['media_player.tv', 'Télé', 'Salon', 'tv']]), robot = pins.find((p) => p.entity === 'vacuum.robot');
  assert.equal(roomOf(robot), 'Salon');
  assert.ok(robot.height < 1);
  const poly = planRooms(HOUSE).find((r) => r.name === 'Salon').poly;
  const wall = Math.min(...poly.map((p, i) => { const q = poly[(i + 1) % poly.length], l = Math.hypot(q.x - p.x, q.y - p.y), t = Math.max(0, Math.min(1, ((robot.at.x - p.x) * (q.x - p.x) + (robot.at.y - p.y) * (q.y - p.y)) / (l * l))); return Math.hypot(robot.at.x - p.x - (q.x - p.x) * t, robot.at.y - p.y - (q.y - p.y) * t); }));
  assert.ok(wall < 0.55, `à ${wall.toFixed(2)} m du mur`);
});

test('la porte d’entrée suit son capteur, et porte sa pastille', () => {
  const { pins, doors } = put([['binary_sensor.entree', 'Porte d’entrée', 'Entrée', 'door'], ['lock.entree', 'Serrure', 'Entrée']]);
  const door = doorsOf(HOUSE).find((d) => d.opening.id === doors[0].opening);
  assert.equal(doors.length, 1, 'une serrure n’ouvre pas la porte');
  assert.ok(door.opening.kind === 'door' && door.rooms.length === 1);
  assert.deepEqual(pins.map((p) => p.entity).sort(), ['binary_sensor.entree', 'lock.entree']);
});

test('deux capteurs de fenêtres, deux fenêtres, sans pastille', () => {
  const wide = doorsOf(HOUSE).filter((d) => d.opening.kind === 'window').reduce((m, d) => m.set(d.rooms[0], (m.get(d.rooms[0]) ?? 0) + 1), new Map());
  const room = HOUSE.rooms.find((r) => (wide.get(r.id) ?? 0) >= 2) ?? HOUSE.rooms.find((r) => wide.get(r.id));
  const { pins, doors } = put([['binary_sensor.f1', 'Fenêtre gauche', room.name, 'window'], ['binary_sensor.f2', 'Fenêtre droite', room.name, 'window']]);
  assert.equal(new Set(doors.map((d) => d.opening)).size, doors.length);
  assert.ok(doors.length >= 1 && doors.length + pins.length === 2);
});

test('dans un couloir plein de portes, on ne devine pas laquelle', () => {
  const hall = HOUSE.rooms.find((r) => r.name === 'Couloir');
  assert.ok(doorsOf(HOUSE).filter((d) => d.rooms.includes(hall.id) && d.opening.kind === 'door').length > 2);
  const { pins, doors } = put([['binary_sensor.x', 'Contact', 'Couloir', 'door']]);
  assert.deepEqual([doors.length, pins.map((p) => roomOf(p))], [0, ['Couloir']]);
});

test('une chambre : la porte qui donne sur le couloir', () => {
  const { doors } = put([['binary_sensor.c', 'Porte', 'Chambre 2', 'door']]);
  assert.ok(doorsOf(HOUSE).find((d) => d.opening.id === doors[0]?.opening)?.rooms.includes(HOUSE.rooms.find((r) => r.name === 'Chambre 2').id));
});

test('une pièce ne disparaît pas sous ses pastilles, les plus utiles d’abord', () => {
  const many = Array.from({ length: 9 }, (_, i) => [`switch.p${i}`, `Prise ${i}`, 'Salon']);
  const { pins } = put([...many, ['climate.s', 'Chauffage', 'Salon'], ['media_player.tv', 'Télé', 'Salon']]);
  assert.equal(pins.length, 5);
  assert.deepEqual(pins.slice(0, 2).map((p) => p.entity), ['climate.s', 'media_player.tv']);
  for (const a of pins) for (const b of pins) assert.ok(a === b || Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) > 0.25, `${a.entity} sur ${b.entity}`);
});

test('ni ce qui est déjà posé, ni ce qui n’a pas de pièce sur le plan', () => {
  assert.deepEqual(put([['media_player.tv', 'Télé', 'Salon']], new Set(['media_player.tv'])), { pins: [], doors: [] });
  assert.deepEqual(put([['media_player.tv', 'Télé', 'Réseau']]), { pins: [], doors: [] });
  assert.deepEqual(placeDevices(HOUSE, { areas, lights: [] }), { pins: [], doors: [] });
});

test('un appareil de l’étage va à l’étage', () => {
  const up = homeOf('Maison à étage, 3 chambres'), v = floorViews(up).find((q) => q.index > 0), room = v.doc.rooms.find((r) => /Chambre/.test(r.name));
  const { pins } = placeDevices(up, { areas: [{ id: 'a', name: room.name }], lights: [], devices: [{ entity: 'sensor.t', name: 'Température', area: 'a', kind: 'temperature' }] });
  assert.deepEqual([pins[0].floor, roomOf(pins[0], up)], [v.index, room.name]);
});

test('Home Assistant : ce qui a sa place sur la carte, une fois par appareil', () => {
  const E = (id, over = {}) => [id, { entity_id: id, area_id: 'salon', device_id: null, ...over }];
  const reg = {
    areas: new Map([['salon', { area_id: 'salon', name: 'Salon' }]]), floors: new Map(), devices: new Map([['tv', { id: 'tv', name: 'Télé', area_id: 'salon' }]]),
    entities: new Map([E('light.a'), E('sensor.temp'), E('sensor.wifi', { entity_category: 'diagnostic' }), E('media_player.tv', { area_id: null, device_id: 'tv' }), E('media_player.tv_dlna', { area_id: null, device_id: 'tv' }), E('switch.ailleurs', { area_id: null }), E('switch.cache', { hidden: true })]),
  };
  const st = (attributes = {}) => ({ state: 'on', attributes });
  const hass = { states: { 'light.a': st(), 'sensor.temp': st({ device_class: 'temperature', friendly_name: 'Température' }), 'sensor.wifi': st({ device_class: 'temperature' }), 'media_player.tv': st(), 'media_player.tv_dlna': st(), 'switch.ailleurs': st(), 'switch.cache': st(), 'sensor.batterie': st({ device_class: 'battery' }) } };
  assert.deepEqual(knownHome(reg, hass).devices, [{ entity: 'sensor.temp', name: 'Température', area: 'salon', kind: 'temperature' }, { entity: 'media_player.tv', name: 'tv', area: 'salon' }]);
});
