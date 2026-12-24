import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sunAt } from './sun.mjs';
import { Past, Pace, askHistory } from './past.mjs';

const H = 3600e3, DAY = Date.UTC(2026, 11, 23);
const at = (h) => DAY + h * H;
const row = (h, s, a) => ({ s, a, lu: at(h) / 1000 });
const near = (a, b, e, why) => assert.ok(Math.abs(a - b) <= e, `${why} : ${a} au lieu de ${b}`);

test('le soleil est où il doit être', () => {
  // Équinoxe à midi solaire, sur l'équateur : au zénith.
  near(sunAt(Date.UTC(2026, 2, 20, 12, 7), 0, 0).elevation, 90, 0.6, 'équinoxe');
  // Paris, solstices, au plus haut de la journée : 90 - 48,86 ± 23,44.
  const noon = (y, m, d, lat, lon) => Math.max(...Array.from({ length: 1440 }, (_, i) => sunAt(Date.UTC(y, m, d, 0, i), lat, lon).elevation));
  near(noon(2026, 5, 21, 48.86, 2.35), 64.58, 0.1, 'juin');
  near(noon(2026, 11, 21, 48.86, 2.35), 17.7, 0.1, 'décembre');
  // Se lève à l'est, se couche à l'ouest, est au sud à midi ; et au nord dans l'hémisphère sud.
  assert.ok(sunAt(Date.UTC(2026, 5, 21, 6), 48.86, 2.35).azimuth < 90);
  assert.ok(sunAt(Date.UTC(2026, 5, 21, 18), 48.86, 2.35).azimuth > 270);
  near(sunAt(Date.UTC(2026, 5, 21, 11, 52), 48.86, 2.35).azimuth, 180, 1.5, 'plein sud');
  const syd = sunAt(Date.UTC(2026, 5, 21, 2), -33.87, 151.2).azimuth;
  assert.ok(syd < 10 || syd > 350, `Sydney ${syd}`);
});

const live = {
  'light.salon': { state: 'on', attributes: { friendly_name: 'Salon', brightness: 9 } },
  'binary_sensor.porte': { state: 'off', attributes: { device_class: 'door', friendly_name: 'Porte' } },
  'binary_sensor.couloir': { state: 'off', attributes: { device_class: 'motion' } },
  'binary_sensor.box': { state: 'on', attributes: { device_class: 'connectivity' } },
  'sensor.temp': { state: '21', attributes: { unit_of_measurement: '°C' } },
  'switch.perdue': { state: 'on', attributes: {} },
  'light.autre': { state: 'on', attributes: {} },
};
const raw = {
  'light.salon': [row(-3, 'off', { friendly_name: 'Salon' }), row(7, 'on', { brightness: 120 }), row(8, 'on', { brightness: 255 }), row(9, 'unavailable', {}), row(9.1, 'on', { brightness: 255 }), row(22, 'off', {})],
  'binary_sensor.porte': [row(0, 'off'), row(8, 'on'), row(8.1, 'off')],
  'binary_sensor.couloir': [row(0, 'off'), row(7, 'on'), row(7.1, 'off')],
  'binary_sensor.box': [row(0, 'on'), row(3, 'off'), row(3.1, 'on')],
  'sensor.temp': [row(0, '18'), row(12, '20.5')],
};
const ids = Object.keys(live).filter((x) => x !== 'light.autre');
const past = () => new Past(raw, ids, live, at(0), at(24));

test('chaque appareil retrouve son état d’alors', () => {
  const p = past();
  const s = p.statesAt(at(7.5), live);
  assert.equal(s['light.salon'].attributes.brightness, 120);
  assert.equal(p.statesAt(at(2), live)['light.salon'].state, 'off');
  assert.equal(p.statesAt(at(23), live)['light.salon'].state, 'off');
  assert.equal(p.statesAt(at(8.05), live)['binary_sensor.porte'].state, 'on');
  // Sans attributs dans l'historique, le nom et l'unité d'aujourd'hui restent.
  assert.equal(s['sensor.temp'].state, '18');
  assert.equal(s['sensor.temp'].attributes.unit_of_measurement, '°C');
  // Rien gardé : on ne fait pas passer l'état d'aujourd'hui pour celui d'hier.
  assert.equal(s['switch.perdue'].state, 'unavailable');
  // Un appareil qu'on n'a pas demandé garde l'état du direct, et le direct n'est pas touché.
  assert.equal(s['light.autre'], live['light.autre']);
  assert.equal(live['light.salon'].attributes.brightness, 9);
});

test('la journée se raconte sans bavardage', () => {
  const p = past();
  assert.deepEqual(p.happenings.map((h) => [(h.t - DAY) / H, h.id, h.kind, h.on]), [
    [7, 'light.salon', 'light', true], [7, 'binary_sensor.couloir', 'motion', true],
    [8, 'binary_sensor.porte', 'opening', true], [8.1, 'binary_sensor.porte', 'opening', false], [22, 'light.salon', 'light', false],
  ]);
  assert.equal(p.latest(at(8.05)).id, 'binary_sensor.porte');
  assert.equal(p.latest(at(15)), null);
  assert.equal(p.between(at(7), at(8.1)).length, 2);
  const slots = p.activity(24);
  assert.deepEqual([slots[7].light, slots[7].motion, slots[8].opening, slots[12].light], [1, 1, 2, 0]);
});

test('on sait vite s’il y a quelque chose à redessiner, dans les deux sens', () => {
  const p = past();
  assert.equal(p.changed(at(1), at(2)), false);
  assert.equal(p.changed(at(6.9), at(7)), true);
  assert.equal(p.changed(at(7), at(7.05)), false, 'déjà montré');
  assert.equal(p.changed(at(13), at(11)), true);
});

test('l’historique des anciennes versions se lit aussi', () => {
  const p = new Past({ 'light.salon': [{ state: 'on', attributes: { brightness: 40 }, last_updated: new Date(at(5)).toISOString() }] }, ['light.salon'], live, at(0), at(24));
  assert.equal(p.statesAt(at(6), live)['light.salon'].attributes.brightness, 40);
  assert.equal(p.statesAt(at(4), live)['light.salon'].state, 'unavailable', 'pas encore né');
});

test('les attributs ne sont demandés que là où ils servent', async () => {
  const asked = [];
  await askHistory({ callWS: async (m) => { asked.push(m); return {}; } }, ['light.a', 'sensor.b', 'cover.c', 'binary_sensor.d'], at(0), at(24));
  assert.deepEqual(asked.map((m) => [m.entity_ids, m.no_attributes]), [[['light.a', 'cover.c'], false], [['sensor.b', 'binary_sensor.d'], true]]);
  asked.length = 0;
  await askHistory({ callWS: async (m) => { asked.push(m); return {}; } }, ['sensor.b'], at(0), at(24));
  assert.equal(asked.length, 1, 'pas de question vide');
});

test('les heures creuses filent, les moments prennent leur temps', () => {
  const moments = Array.from({ length: 30 }, (_, i) => at(7 + i / 30));
  const pace = new Pace(at(0), at(24), moments);
  assert.equal(pace.timeAt(0), at(0));
  near(pace.timeAt(1), at(24), 1, 'fin');
  // L'aller-retour est juste, et le temps n'avance que dans un sens.
  let before = -1;
  for (let i = 0; i <= 200; i++) {
    const t = pace.timeAt(i / 200);
    assert.ok(t > before || i === 0); before = t;
    near(pace.partOf(t), i / 200, 1e-6, 'aller-retour');
  }
  const share = (a, b) => pace.partOf(at(b)) - pace.partOf(at(a));
  assert.ok(share(7, 8) > 2.2 * share(2, 3), `${share(7, 8)} contre ${share(2, 3)}`);
  // Une journée vide passe à vitesse constante.
  const calm = new Pace(at(0), at(24), []);
  near(calm.timeAt(0.5), at(12), 1000, 'milieu');
});
