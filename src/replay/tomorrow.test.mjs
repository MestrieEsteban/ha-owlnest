import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foretell, running } from './tomorrow.mjs';
import { dayWindow, momentIn, TOMORROW } from './replay.mjs';

const MIN = 60_000, H = 60 * MIN, DAY = 24 * H;
/** À l'heure de la montre. Le 25 décembre 2026 est un vendredi. */
const at = (day, h) => { const d = new Date(2026, 11, day); d.setSeconds(Math.round(h * 3600)); return d.getTime(); };
const WEEK = [17, 18, 19, 20, 21, 22, 23, 24];
const rows = (plan, on = 'on', off = 'off') => [{ s: off, lu: at(17, 0) / 1000 }, ...WEEK.flatMap((d) => plan(d).flatMap(([a, b]) => [{ s: on, lu: at(d, a) / 1000 }, { s: off, lu: at(d, b) / 1000 }]))].sort((a, b) => a.lu - b.lu);
const auto = (friendly_name, last_triggered) => ({ state: 'on', attributes: { friendly_name, last_triggered } });

const states = {
  'light.salon': { state: 'on', attributes: { friendly_name: 'Salon', brightness: 180 } },
  'cover.volet': { state: 'open', attributes: { friendly_name: 'Volet', current_position: 100 } },
  'switch.cafe': { state: 'off', attributes: { friendly_name: 'Café' } },
  'switch.aquarium': { state: 'off', attributes: { friendly_name: 'Aquarium' } },
  'binary_sensor.couloir': { state: 'on', attributes: { device_class: 'motion' } },
  'sensor.dehors': { state: '4', attributes: { unit_of_measurement: '°C', state_class: 'measurement' } },
  'sensor.compteur': { state: '1200', attributes: { unit_of_measurement: 'kWh', state_class: 'total_increasing' } },
  'weather.maison': { state: 'cloudy', attributes: { temperature: 34, temperature_unit: '°F' } },
  'automation.volets': auto('Volets du soir'), 'automation.cafe': auto('Café du matin'), 'automation.aquarium': auto('Aquarium, horaire'),
  'automation.secrete': auto('Selon l’humeur', new Date(at(24, 9)).toISOString()), 'automation.oubliee': auto('Jamais partie'), 'automation.coupee': { state: 'off', attributes: {} },
};
const configs = new Map([
  ['automation.volets', { triggers: [{ trigger: 'time', at: '17:00:00' }], actions: [{ action: 'cover.close_cover', target: { entity_id: 'cover.volet' } }] }],
  ['automation.cafe', { triggers: [{ trigger: 'time', at: '07:10:00' }], conditions: [{ condition: 'time', weekday: ['mon', 'tue', 'wed', 'thu', 'fri'] }], actions: [{ action: 'switch.turn_on', target: { entity_id: 'switch.cafe' } }] }],
  // « switch.turn_{{ voulu }} » ne se lit pas : l'aquarium s'allume pourtant tous les jours à cette heure-là.
  ['automation.aquarium', { triggers: [{ trigger: 'time', at: '13:00:00' }], actions: [{ action: 'switch.turn_{{ voulu }}', target: { entity_id: 'switch.aquarium' } }] }],
  ['automation.secrete', { triggers: [{ trigger: 'time', at: '09:00:00' }], conditions: ['{{ expand(states.light) | selectattr("state", "eq", "on") | list | count > 2 }}'], actions: [{ action: 'notify.tous', data: { message: 'Bonjour' } }] }],
  ['automation.oubliee', { triggers: [{ trigger: 'time', at: '10:00:00' }], conditions: ['{{ expand(states.light) | list | count > 2 }}'], actions: [{ action: 'notify.tous', data: { message: 'Bonjour' } }] }],
]);
const history = {
  'light.salon': rows(() => [[18, 23]]), 'cover.volet': rows(() => [[8, 17.05]], 'open', 'closed'), 'switch.cafe': rows((d) => ([19, 20].includes(d) ? [] : [[7.2, 7.6]])), 'switch.aquarium': rows((d) => [[13 + 0.01 * (d % 4), 19]]),
};
const measures = { 'sensor.dehors': [{ s: '3', lu: at(24, 6) / 1000 }, { s: '7', lu: at(24, 15) / 1000 }, { s: '4', lu: at(25, 9) / 1000 }], 'sensor.compteur': [{ s: '1100', lu: at(24, 6) / 1000 }, { s: '1200', lu: at(25, 9) / 1000 }] };
const ids = Object.keys(states).filter((id) => !id.startsWith('automation.'));
const look = (back, now, more = {}) => foretell({ hass: { states }, ids, ...dayWindow(back, now), now, place: { lat: 48.86, lon: 2.35 }, weather: 'weather.maison', devices: [], ofDevice: () => [], ofArea: () => [] },
  { states: history, rich: measures, hours: null, days: null, configs, scripts: new Map(), scenes: new Map(), ...more });
const told = (past) => past.happenings.map((h) => `${new Date(h.t).toTimeString().slice(0, 5)} ${h.id.split('.')[1]} ${h.state}${h.by === undefined ? ' (se lance)' : h.by ? ` <${h.by}>` : ''}`);

test('demain : les habitudes, et les automatisations à leur heure exacte', () => {
  const all = told(look(TOMORROW, at(25, 14)).past);
  assert.deepEqual(all, [
    '08:00 volet open', '09:00 secrete on (se lance)', '13:00 aquarium on <Aquarium, horaire>', '17:00 volet closed <Volets du soir>', '18:00 salon on', '19:00 aquarium off', '23:00 salon off',
  ], 'samedi : pas de café ; « Jamais partie » ne s’est jamais lancée à cette heure-là : on n’en dit rien');
});

test('les prochaines 24 heures partent de maintenant', () => {
  const now = at(23, 20), all = told(look(-1, now).past);
  assert.ok(all.includes('07:10 cafe on <Café du matin>'), all.join('\n'));
  // Encore ouvert à 20 h, d'habitude fermé : l'habitude reprend une demi-heure plus tard ; le lendemain, c'est l'automatisation.
  assert.deepEqual(all.filter((x) => x.includes('volet closed')), ['20:30 volet closed', '17:00 volet closed <Volets du soir>']);
  assert.ok(!all.some((x) => x.includes('coupee') || x.includes('oubliee')));
  assert.deepEqual(running(states).filter((id) => id === 'automation.coupee'), [], 'une automatisation coupée ne partira pas');
});

test('ce qui ne se devine pas : un mouvement se tait, un compteur attend, une mesure fait comme hier', () => {
  const now = at(25, 14), { past } = look(-1, now), s = (id, t) => past.statesAt(t, states)[id].state;
  assert.equal(s('binary_sensor.couloir', now + 5 * H), 'off');
  assert.equal(s('sensor.compteur', now + 20 * H), '1200');
  assert.equal(s('sensor.dehors', now + MIN), '4');
  assert.equal(s('sensor.dehors', at(25, 16)), '7');
});

test('le ciel annoncé, en degrés Celsius pour la neige au sol', () => {
  const now = at(25, 14), hours = [0, 1, 2, 3].map((i) => ({ datetime: new Date(at(25, 14 + i)).toISOString(), condition: i > 1 ? 'snowy' : 'cloudy', temperature: 30 }));
  const { sky, past } = look(-1, now, { hours });
  assert.deepEqual(sky.map((x) => x.state).filter((x, i, a) => x !== a[i - 1]), ['cloudy', 'snowy']);
  assert.ok(Math.abs(sky[sky.length - 1].temp + 1.11) < 0.01, `${sky[sky.length - 1].temp}`);
  assert.equal(past.statesAt(at(25, 16.5), states)['weather.maison'].state, 'snowy');
  assert.equal(foretell({ hass: { states }, ids, ...dayWindow(-1, now), now, place: { lat: 0, lon: 0 }, weather: null, devices: [], ofDevice: () => [], ofArea: () => [] }, { states: {}, rich: {}, hours, days: null, configs: new Map(), scripts: new Map(), scenes: new Map() }).sky.length, 0, 'sans météo dans la carte, pas de ciel');
});

test('rien à relire : la maison reste comme elle est, sans rien inventer', () => {
  const { past } = look(TOMORROW, at(25, 14), { states: {}, rich: {}, configs: new Map() });
  assert.deepEqual(past.happenings, []);
  assert.equal(past.statesAt(at(26, 12), states)['light.salon'].state, 'on');
});

test('la fenêtre : hier, les dernières 24 h, les prochaines, demain', () => {
  const now = at(25, 14.5), day = (w) => [w.from, w.to];
  assert.deepEqual(day(dayWindow(0, now)), [now - DAY, now]);
  assert.deepEqual(day(dayWindow(1, now)), [at(24, 0), at(25, 0)]);
  assert.deepEqual(day(dayWindow(-1, now)), [now, now + DAY]);
  assert.deepEqual(day(dayWindow(TOMORROW, now)), [at(26, 0), at(27, 0)]);
  // Le jour où l'heure change, la journée va quand même de minuit à minuit.
  const w = dayWindow(TOMORROW, new Date(2026, 9, 24, 12).getTime());
  assert.deepEqual([new Date(w.from).getHours(), new Date(w.to).getHours(), new Date(w.to).getDate()], [0, 0, 26]);
});

test('« ce soir », « cette nuit », « demain à 8 h » : le bon instant', () => {
  const when = (back, now, hour) => { const t = momentIn(dayWindow(back, now), hour, back < 0), d = new Date(t); return `${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  assert.equal(when(-1, at(25, 14.5), 19), '25 19:00', 'ce soir');
  assert.equal(when(-1, at(25, 20.5), 19), '25 20:30', 'la soirée a commencé');
  assert.equal(when(-1, at(25, 0.5), 19), '25 19:00', 'ce soir, dit après minuit');
  assert.equal(when(-1, at(25, 14.5), 23), '25 23:00', 'cette nuit');
  assert.equal(when(-1, at(25, 1.5), 23), '25 1:30', 'cette nuit, dit en pleine nuit');
  assert.equal(when(-1, at(25, 14.5), 7), '26 7:00', 'à 7 h : demain matin');
  assert.equal(when(TOMORROW, at(25, 14.5), 8), '26 8:00');
  assert.equal(when(TOMORROW, at(25, 14.5), 23), '26 23:00', 'demain à 23 h');
  assert.equal(when(0, at(25, 14.5), 23), '24 23:00', 'la nuit dernière');
  assert.equal(when(1, at(25, 14.5), 18), '24 18:00', 'hier soir');
});
