import test from 'node:test';
import assert from 'node:assert/strict';
import { asksFor } from './asks.mjs';

const on = (device_class) => ({ state: 'on', attributes: { device_class } });
const titles = (s) => asksFor(s).map((a) => a.title);
const phrase = (s, title) => asksFor(s).find((a) => a.title === title)?.phrase;

test('la liste ne parle que de ce que la maison a', () => {
  assert.deepEqual(titles({ 'switch.prise': on() }), ['askIdeas', 'askHome', 'askWhere']);
  assert.deepEqual(titles({ 'light.a': on(), 'cover.b': on(), 'binary_sensor.c': on('door'), 'sensor.d': on('temperature') }), ['askAuto', 'askIdeas', 'askMoment', 'askScreen', 'askHome', 'askQuestion', 'askWhere']);
});

test('l’exemple change avec les appareils', () => {
  assert.equal(phrase({ 'light.a': on() }, 'askAuto'), 'askAutoLight');
  assert.equal(phrase({ 'cover.a': on() }, 'askAuto'), 'askAutoCover');
  assert.equal(phrase({ 'light.a': on(), 'cover.b': on() }, 'askAuto'), 'askAutoBoth');
  assert.equal(phrase({ 'light.a': on(), 'binary_sensor.m': on('motion') }, 'askScreen'), 'askScreenLight');
});
