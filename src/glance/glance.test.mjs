import test from 'node:test';
import assert from 'node:assert/strict';
import { noticesOf } from './glance.mjs';
import { setLang } from '../i18n.mjs';

setLang('fr');
const NOW = Date.parse('2026-12-24T14:00:00Z'), ago = (m) => new Date(NOW - m * 60_000).toISOString();
const rooms = [{ key: '0:a', name: 'Salon', floor: 0 }, { key: '0:b', name: 'Cuisine', floor: 0 }, { key: '0:g', name: 'Garage', floor: 0 }, { key: '0:s', name: 'Salle de bain', floor: 0 }];
/** [entité, nom, pièce, classe, état, depuis (min), attributs] */
const world = (rows, more = {}) => {
  const things = rows.map(([entity, name, room, cls]) => ({ entity, name, room, floor: room ? 0 : null, cls: cls ?? undefined }));
  const states = Object.fromEntries(rows.map(([entity, , , cls, state, m = 60, attributes = {}]) => [entity, { state, last_changed: ago(m), attributes: { device_class: cls, ...attributes } }]));
  return { home: { rooms, floors: [], here: null, things }, states, now: NOW, hour: 14, placed: (id) => !!things.find((x) => x.entity === id)?.room, ...more };
};
const say = (w) => noticesOf(w).map((x) => `${x.level} ${x.text} | ${x.detail}${x.fix ? ` [${x.fix.label}: ${x.fix.order.act} ${x.fix.order.entities.join()}]` : ''}`.replace(/\s/g, ' '));
const HOME = ['person.x', 'Léa', null, null, 'home'], OUT = ['person.x', 'Léa', null, null, 'not_home', 40];

test('tout va bien : rien à dire', () => {
  assert.deepEqual(say(world([HOME, ['weather.x', 'Météo', null, null, 'rainy'], ['light.a', 'Lampe', '0:a', null, 'on'], ['binary_sensor.w', 'Fenêtre', '0:a', 'window', 'off'], ['binary_sensor.p', 'Porte', '0:b', 'door', 'on']])), []);
});

test('il pleut et une fenêtre est ouverte', () => {
  const rows = [HOME, ['weather.x', 'Météo', null, null, 'pouring'], ['binary_sensor.w', 'x', '0:a', 'window', 'on'], ['cover.velux', 'Velux', '0:s', 'window', 'open']];
  assert.deepEqual(say(world(rows)), ['3 Il pleut, fenêtre ouverte | Salon et Salle de bain [Fermer: close cover.velux]']);
});

test('la pluie qui arrive : on ferme avant ; la neige : on la regarde venir', () => {
  const rows = [HOME, ['weather.x', 'Météo', null, null, 'cloudy'], ['binary_sensor.w', 'x', '0:a', 'window', 'on'], ['cover.velux', 'Velux', '0:s', 'window', 'open']], shut = rows.slice(0, 2);
  const local = (h) => { const d = new Date(NOW); d.setHours(d.getHours() + h, 0, 0, 0); return d.getTime(); }, coming = (kind, h) => ({ coming: { kind, from: local(h), entity: 'weather.x' } }), hour = (h) => new Date(local(h)).getHours();
  assert.deepEqual(say(world(rows, coming('rain', 2))), [`2 Pluie vers ${hour(2)} h, fenêtre ouverte | Salon et Salle de bain [Fermer: close cover.velux]`]);
  assert.deepEqual(say(world(rows, coming('rain', 6))), [], 'dans six heures, elle sera peut-être refermée');
  assert.deepEqual(say(world(shut, coming('rain', 2))), [], 'tout est fermé');
  const [snow] = noticesOf(world(shut, coming('snow', 5)));
  assert.equal(`${snow.level} ${snow.text} | ${snow.detail}`, `1 Il va neiger | Vers ${hour(5)} h`);
  assert.equal(snow.see.hour, hour(5) + 1);
  assert.deepEqual(say(world(shut, coming('snow', -1))), [], 'c’est déjà passé');
  assert.deepEqual(say(world([HOME, ['weather.x', 'Météo', null, null, 'snowy']], coming('snow', 2))), [], 'elle tombe déjà');
});

test('tout le monde est parti', () => {
  const rows = [OUT, ['light.a', 'Lampe', '0:a', null, 'on'], ['light.b', 'Lampe', '0:b', null, 'off'], ['binary_sensor.p', 'Porte', '0:b', 'door', 'on'], ['light.new', 'Lampe', '0:g', null, 'on', 1]];
  assert.deepEqual(say(world(rows)), ['3 Personne à la maison, porte ou fenêtre ouverte | Cuisine', '3 Personne à la maison, lumière allumée | Salon [Éteindre: off light.a]']);
  // Une personne qu'on ne sait pas situer ne fait pas croire que la maison est vide… ni l'inverse.
  assert.equal(noticesOf(world([['person.x', 'Léa', null, null, 'unknown'], rows[1]])).length, 0);
});

test('danger d’abord, puis le reste', () => {
  const rows = [HOME, ['sensor.b', 'Fenêtre batterie', '0:a', 'battery', '9'], ['binary_sensor.l', 'Fuite', '0:s', 'moisture', 'on'], ['sensor.c', 'CO2 salon', '0:a', 'carbon_dioxide', '1650', 5, { unit_of_measurement: 'ppm' }]];
  assert.deepEqual(say(world(rows)), ['4 Fuite d’eau | Salle de bain', '2 Air à renouveler | Salon 1 650 ppm', '1 Pile à changer | Fenêtre 9 %']);
});

test('ce qui traîne : garage, frigo, serrure la nuit, chauffage fenêtre ouverte', () => {
  assert.deepEqual(say(world([HOME, ['cover.g', 'Garage', '0:g', 'garage', 'open', 45]])), ['2 Garage resté ouvert | Garage [Fermer: close cover.g]']);
  assert.deepEqual(say(world([HOME, ['cover.g', 'Garage', '0:g', 'garage', 'open', 5]])), []);
  assert.deepEqual(say(world([HOME, ['binary_sensor.f', 'Porte frigo', '0:b', 'door', 'on', 8]])), ['3 Frigo resté ouvert | depuis 8 min']);
  assert.deepEqual(say(world([HOME, ['lock.l', 'Entrée', '0:a', null, 'unlocked']], { hour: 23 })), ['2 Porte déverrouillée cette nuit | Salon [Verrouiller: lock lock.l]']);
  assert.deepEqual(say(world([HOME, ['climate.a', 'Radiateur', '0:a', null, 'heat', 60, { hvac_action: 'heating' }], ['binary_sensor.w', 'x', '0:a', 'window', 'on', 12]])), ['2 Chauffage allumé, fenêtre ouverte | Salon']);
});

test('l’humidité d’une salle de bain n’est pas une alerte, le gel d’un garage si', () => {
  const damp = (room, v) => ['sensor.h', 'Humidité', room, 'humidity', String(v), 5, { unit_of_measurement: '%' }];
  assert.deepEqual(say(world([HOME, damp('0:s', 80)])), []);
  assert.deepEqual(say(world([HOME, damp('0:a', 80)])), ['1 Humidité élevée | Salon 80 %']);
  assert.deepEqual(say(world([HOME, ['sensor.t', 'Température', '0:g', 'temperature', '1.6', 5, { unit_of_measurement: '°C' }]])), ['3 Risque de gel | Garage 2°']);
});

test('au démarrage de Home Assistant, on se tait', () => {
  const rows = [1, 2, 3, 4, 5, 6].map((i) => [`light.l${i}`, `Lampe ${i}`, '0:a', null, 'unavailable', 30]);
  assert.deepEqual(say(world(rows)), []);
  const on = [2, 3, 4, 5, 6].map((i) => [`light.l${i}`, `Lampe ${i}`, '0:a', null, 'off']);
  assert.deepEqual(say(world([HOME, ['cover.v', 'Volet', '0:a', 'shutter', 'unavailable', 30], ...on])), ['1 Appareil qui ne répond plus | Volet']);
  assert.deepEqual(say(world([HOME, rows[0], ...on])), [], 'une ampoule coupée à l’interrupteur');
});

test('ce qui n’est pas dans la maison ne la regarde pas', () => {
  assert.deepEqual(say(world([OUT, ['binary_sensor.car', 'Portière', null, 'door', 'on'], ['sensor.phone', 'Téléphone batterie', null, 'battery', '4'], ['sensor.cave', 'Humidité', '0:g', 'humidity', '80', 5, { unit_of_measurement: '%' }]])), []);
});
