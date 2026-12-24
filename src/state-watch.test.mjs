import test from 'node:test';
import assert from 'node:assert/strict';
import { mentionedEntities, StateWatch } from './state-watch.mjs';

test('mentionedEntities : trouve les entités où qu’elles soient rangées', () => {
  const ids = mentionedEntities(
    { anchors: [{ entity: 'light.salon' }], rules: [{ conditions: [{ entity: 'binary_sensor.porte_1' }] }] },
    { weather_entity: 'weather.home', title: 'sensor.a, sensor.b' },
    undefined,
  );
  for (const id of ['light.salon', 'binary_sensor.porte_1', 'weather.home', 'sensor.a', 'sensor.b']) {
    assert.ok(ids.includes(id), id);
  }
});

test('StateWatch : un capteur étranger à la scène ne compte pas', () => {
  const w = new StateWatch();
  const lamp = { state: 'on' };
  assert.equal(w.changed({ 'light.a': lamp, 'sensor.power': { state: '1' } }, ['light.a']), true);
  assert.equal(w.changed({ 'light.a': lamp, 'sensor.power': { state: '2' } }, ['light.a']), false);
  assert.equal(w.changed({ 'light.a': { state: 'off' } }, ['light.a']), true);
});

test('StateWatch : une entité qui apparaît ou disparaît compte', () => {
  const w = new StateWatch();
  assert.equal(w.changed({}, ['light.a']), true);
  assert.equal(w.changed({}, ['light.a']), false);
  assert.equal(w.changed({ 'light.a': { state: 'on' } }, ['light.a']), true);
  assert.equal(w.changed({}, ['light.a']), true);
});

test('StateWatch : plusieurs changements sont tous retenus d’un coup', () => {
  const w = new StateWatch();
  const states = { 'light.a': {}, 'light.b': {} };
  assert.equal(w.changed(states, ['light.a', 'light.b']), true);
  assert.equal(w.changed(states, ['light.a', 'light.b']), false);
});
