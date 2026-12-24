import test from 'node:test';
import assert from 'node:assert/strict';
import { changed, planOf, undoOf } from './act.mjs';

const states = {
  'light.a': { state: 'on', attributes: { brightness: 128, color_mode: 'color_temp', color_temp_kelvin: 2700, rgb_color: [255, 180, 100] } },
  'light.b': { state: 'off', attributes: {} },
  'light.c': { state: 'on', attributes: { brightness: 200, color_mode: 'hs', rgb_color: [10, 20, 255] } },
  'light.d': { state: 'unavailable', attributes: {} },
  'cover.v': { state: 'open', attributes: { current_position: 60, supported_features: 15 } },
  'cover.simple': { state: 'closed', attributes: { supported_features: 3 } },
  'cover.garage': { state: 'closed', attributes: { device_class: 'garage' } },
  'climate.x': { state: 'heat', attributes: { temperature: 19 } },
  'media_player.m': { state: 'playing', attributes: { volume_level: 0.35 } },
  'lock.l': { state: 'locked', attributes: {} },
};
const order = (act, entities, more = {}) => ({ type: 'do', act, kind: null, entities, place: { rooms: [], floors: [], all: false }, ...more });
const calls = (o) => planOf(o, states).calls.map((c) => `${c.domain}.${c.service} ${JSON.stringify(c.data)}`);

test('un seul appel pour toutes les lampes, et seulement celles qui changent', () => {
  assert.deepEqual(calls(order('off', ['light.a', 'light.b', 'light.c', 'light.d'])), ['light.turn_off {"entity_id":["light.a","light.c"]}']);
  const p = planOf(order('off', ['light.b']), states);
  assert.ok(p.already && !p.calls.length, 'déjà éteinte');
  assert.deepEqual(calls(order('on', ['light.a', 'light.b'])), ['light.turn_on {"entity_id":["light.b"]}']);
});

test('intensité, couleur, volet qui ne s’arrête pas en route', () => {
  assert.deepEqual(calls(order('set', ['light.a', 'light.b'], { value: 30 })), ['light.turn_on {"entity_id":["light.a","light.b"],"brightness_pct":30}']);
  assert.deepEqual(calls(order('set', ['light.a'], { color: { rgb: [1, 2, 3] } })), ['light.turn_on {"entity_id":["light.a"],"rgb_color":[1,2,3]}']);
  assert.deepEqual(calls(order('set', ['cover.v', 'cover.simple'], { value: 40 })), ['cover.set_cover_position {"entity_id":["cover.v"],"position":40}', 'cover.close_cover {"entity_id":["cover.simple"]}']);
  assert.deepEqual(calls(order('set', ['climate.x'], { value: 20.5 })), ['climate.set_temperature {"entity_id":["climate.x"],"temperature":20.5}']);
});

test('un peu plus, un peu moins', () => {
  assert.deepEqual(calls(order('up', ['light.a', 'light.b'])), ['light.turn_on {"entity_id":["light.a"],"brightness_step_pct":25}'], 'une lampe éteinte le reste');
  assert.deepEqual(calls(order('up', ['light.b'])), ['light.turn_on {"entity_id":["light.b"],"brightness_pct":40}']);
  assert.deepEqual(calls(order('down', ['climate.x'])), ['climate.set_temperature {"entity_id":["climate.x"],"temperature":18}']);
  assert.deepEqual(calls(order('up', ['media_player.m'])), ['media_player.volume_set {"entity_id":["media_player.m"],"volume_level":0.45}']);
});

test('ouvrir la maison se confirme', () => {
  assert.ok(planOf(order('open', ['cover.garage']), states).risky && planOf(order('unlock', ['lock.l']), states).risky);
  assert.ok(!planOf(order('close', ['cover.garage']), states).risky && !planOf(order('open', ['cover.v']), states).risky && !planOf(order('lock', ['lock.l']), states).risky);
});

test('annuler remet tout comme avant', () => {
  const back = undoOf(['light.a', 'light.b', 'light.c', 'cover.v', 'cover.simple', 'climate.x', 'media_player.m', 'lock.l', 'sensor.x'], states).map((c) => `${c.domain}.${c.service} ${JSON.stringify(c.data)}`);
  assert.deepEqual(back, [
    'light.turn_on {"entity_id":["light.a"],"brightness":128,"color_temp_kelvin":2700}',
    'light.turn_on {"entity_id":["light.c"],"brightness":200,"rgb_color":[10,20,255]}',
    'cover.set_cover_position {"entity_id":["cover.v"],"position":60}',
    'cover.close_cover {"entity_id":["cover.simple"]}',
    'climate.set_hvac_mode {"entity_id":["climate.x"],"hvac_mode":"heat"}', 'climate.set_temperature {"entity_id":["climate.x"],"temperature":19}',
    'media_player.volume_set {"entity_id":["media_player.m"],"volume_level":0.35}', 'media_player.media_play {"entity_id":["media_player.m"]}',
    'lock.lock {"entity_id":["lock.l"]}',
    'light.turn_off {"entity_id":["light.b"]}',
  ]);
  // Une serrure qu'on vient de fermer ne se rouvre pas d'un « annule ».
  assert.deepEqual(undoOf(['lock.l'], { 'lock.l': { state: 'unlocked' } }), []);
});

test('ce qui a changé, sans le bruit des capteurs', () => {
  const after = { ...states, 'light.b': { state: 'on', attributes: {} }, 'cover.v': { state: 'open', attributes: { ...states['cover.v'].attributes, current_position: 10 } }, 'sensor.t': { state: '21' }, 'light.d': { state: 'on' } };
  assert.deepEqual(changed(states, after), ['light.b', 'cover.v']);
});
