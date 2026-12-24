import test from 'node:test';
import assert from 'node:assert/strict';
import { placeDevices } from './known-devices.mjs';
import { knownHome } from './known-home.mjs';
import { readWords } from './describe.mjs';
import { arrangeAnyway } from './arrange.mjs';
import { readBrief } from './brief-read.mjs';
import { planFromBrief } from './brief.mjs';
import { furnishHouse, itemsIn } from './furnish.mjs';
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
