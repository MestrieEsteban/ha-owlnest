import test from 'node:test';
import assert from 'node:assert/strict';
import { LAYERS, STEP, at, colorAt, dayOf, extremes, feeds, insightOf, isOutside, layerOf, reading, sliced, valuesNow } from './measures.mjs';

const st = (state, device_class, unit, name = 'x') => ({ state: String(state), attributes: { friendly_name: name, ...(device_class ? { device_class } : {}), ...(unit ? { unit_of_measurement: unit } : {}) } });
const N = 289, FROM = 1_800_000_000_000;
/** Un historique : une mesure tous les `every` pas. */
const rows = (f, every = 1) => Array.from({ length: Math.ceil(N / every) }, (_, i) => ({ s: String(f(i * every)), lu: (FROM + i * every * STEP) / 1000 }));

test('chaque vue ne retient que les capteurs d’une pièce', () => {
  const ok = (l, id, s, tech = false) => feeds(l, id, s, tech);
  assert.ok(ok('heat', 'sensor.salon', st(20, 'temperature', '°C', 'Salon Température')));
  for (const n of ['Frigo Température', 'NAS CPU', 'Ballon eau chaude', 'Imprimante bed', 'Onduleur température', 'Consigne salon']) assert.ok(!ok('heat', 'sensor.a', st(20, 'temperature', '°C', n)), n);
  assert.ok(!ok('heat', 'sensor.salon', st(20, 'temperature', '°C'), true), 'un diagnostic n’est pas une pièce');
  assert.ok(ok('heat', 'climate.salon', { state: 'heat', attributes: { current_temperature: 19.5 } }));
  assert.ok(ok('power', 'sensor.p', st(12, 'power', 'W')) && !ok('power', 'sensor.p', st(12, 'power', 'BTU/h')));
  assert.ok(ok('people', 'binary_sensor.m', st('off', 'motion')) && !ok('people', 'binary_sensor.m', st('off', 'door')));
  assert.ok(ok('open', 'cover.g', st('open', 'garage')) && !ok('open', 'cover.v', st('open', 'shutter')), 'un volet ouvert n’est pas une porte ouverte');
  assert.ok(isOutside('sensor.jardin_temp', st(4)) && isOutside('sensor.t', st(4, null, null, 'Température extérieure')) && !isOutside('sensor.salon', st(4)));
});

test('une mesure se lit dans une seule unité', () => {
  assert.ok(Math.abs(reading('heat', 'sensor.a', st(68, 'temperature', '°F')) - 20) < 1e-9);
  assert.equal(reading('power', 'sensor.a', st(1.2, 'power', 'kW')), 1200);
  assert.equal(reading('open', 'lock.a', st('unlocked')), 1);
  for (const s of ['unavailable', 'unknown', 'abc']) assert.equal(reading('heat', 'sensor.a', st(s)), null);
  assert.equal(reading('heat', 'sensor.a', st(999, 'temperature', '°C')), null, 'un capteur fou se tait');
});

test('les capteurs d’une pièce se réunissent comme il faut', () => {
  const states = { 'sensor.a': st(19, null, '°C'), 'sensor.b': st(20, null, '°C'), 'sensor.c': st(35, null, '°C'), 'sensor.p': st(100, 'power', 'W'), 'sensor.q': st(60, 'power', 'W'), 'sensor.r': st(5, 'power', 'W') };
  const heat = valuesNow(layerOf('heat'), ['a', 'b', 'c'].map((x) => ({ entity: `sensor.${x}`, room: '0:s' })), states);
  assert.equal(heat.get('0:s'), 20, 'le capteur au soleil ne fausse pas la pièce');
  const power = valuesNow(layerOf('power'), [{ entity: 'sensor.p', room: '0:s', device: 'prise' }, { entity: 'sensor.q', room: '0:s', device: 'prise' }, { entity: 'sensor.r', room: '0:s', device: null }], states);
  assert.equal(power.get('0:s'), 105, 'deux mesures de la même prise ne comptent qu’une fois');
});

test('la journée se découpe en tranches, sans perdre un passage de dix secondes', () => {
  const quick = [{ s: 'off', lu: FROM / 1000 }, { s: 'on', lu: (FROM + 10.4 * STEP) / 1000 }, { s: 'off', lu: (FROM + 10.45 * STEP) / 1000 }];
  const m = sliced(layerOf('people'), 'binary_sensor.m', quick, FROM, N);
  assert.deepEqual([m[9], m[10], m[11]], [0, 1, 0]);
  const h = sliced(layerOf('heat'), 'sensor.t', [{ s: '18', lu: FROM / 1000 }, { s: '20', lu: (FROM + 10 * STEP) / 1000 }], FROM, N);
  assert.ok(Math.abs(h[5] - 19) < 1e-5 && h[200] === 20, 'entre deux mesures, la pièce change doucement');
  const late = sliced(layerOf('heat'), 'sensor.t', [{ s: '18', lu: (FROM + 50 * STEP) / 1000 }], FROM, N);
  assert.ok(Number.isNaN(late[10]) && late[60] === 18);
  const gone = sliced(layerOf('heat'), 'sensor.t', [{ s: '18', lu: FROM / 1000 }, { s: 'unavailable', lu: (FROM + 20 * STEP) / 1000 }], FROM, N);
  assert.ok(gone[10] === 18 && Number.isNaN(gone[30]));
});

test('la présence laisse une trace qui s’efface', () => {
  const day = dayOf(layerOf('people'), [{ entity: 'binary_sensor.m', room: '0:s' }], { 'binary_sensor.m': [{ s: 'on', lu: FROM / 1000 }, { s: 'off', lu: (FROM + 5 * STEP) / 1000 }] }, FROM, N, {});
  const l = day.get('0:s');
  assert.ok(l[4] === 1 && l[6] < 0.8 && l[6] > 0.4 && l[60] < 0.01);
});

test('se placer entre deux tranches', () => {
  const l = Float32Array.from([10, 20, NaN, 40]);
  assert.equal(at(l, 0.5), 15);
  assert.equal(at(l, 0.5, true), 10);
  assert.equal(at(l, 1.4), 20);
  assert.equal(at(l, 2.2), null);
  assert.equal(at(l, 99), 40);
  assert.equal(at(undefined, 1), null);
  assert.deepEqual(extremes(l), { min: 10, max: 40, minAt: 0, maxAt: 3 });
  assert.equal(extremes(Float32Array.from([NaN])), null);
});

test('la couleur suit la valeur, sans jamais sortir de l’échelle', () => {
  for (const l of LAYERS) for (const v of [-1e6, l.scale[0][0], (l.scale[0][0] + l.scale[1][0]) / 2, 1e9]) for (const c of colorAt(l, v)) assert.ok(c >= 0 && c <= 255 && Number.isInteger(c));
  const [r1, , b1] = colorAt(layerOf('heat'), 15), [r2, , b2] = colorAt(layerOf('heat'), 27);
  assert.ok(b1 > r1 && r2 > b2, 'froid : bleu ; chaud : rouge');
});

test('la journée apprend quelque chose d’utile', () => {
  const day = (layer, map) => dayOf(layerOf(layer), Object.keys(map).map((r) => ({ entity: `sensor.${r}`, room: r })), Object.fromEntries(Object.entries(map).map(([r, f]) => [`sensor.${r}`, rows(f, 3)])), FROM, N, {});
  const heat = insightOf(layerOf('heat'), day('heat', { a: () => 20, b: (i) => (i < 100 ? 21 : Math.max(17, 21 - (i - 100) * 0.05)) }));
  assert.deepEqual([heat.kind, heat.room], ['leaks', 'b']);
  assert.ok(heat.n >= 0.5 && heat.n <= 0.7, String(heat.n));
  assert.equal(insightOf(layerOf('heat'), day('heat', { a: () => 20 })), null, 'rien à dire : on se tait');
  assert.deepEqual(insightOf(layerOf('damp'), day('damp', { a: (i) => (i < 60 ? 75 : 50), b: () => 45 })), { kind: 'mold', room: 'a', n: 5 });
  assert.equal(insightOf(layerOf('power'), day('power', { a: (i) => (i % 50 < 10 ? 900 : 80), b: () => 40 })).n, 120);
  assert.equal(insightOf(layerOf('open'), day('open', { a: () => 'off' })), null);
});
