import test from 'node:test';
import assert from 'node:assert/strict';
import { ownSky } from './own-sky.mjs';

const s = (state, attributes = {}) => ({ state, attributes });

test('le soleil de Home Assistant et la météo posée à son installation', () => {
  assert.deepEqual(ownSky({
    'sun.sun': s('above_horizon'), 'light.a': s('on'),
    'weather.paris': s('cloudy', { supported_features: 3 }), 'weather.forecast_maison': s('sunny', { supported_features: 3 }),
  }), { sun: 'sun.sun', weather: 'weather.forecast_maison' });
});

test('une météo qui ne répond pas passe après une autre', () => {
  assert.equal(ownSky({ 'weather.home': s('unavailable'), 'weather.paris': s('rainy') }).weather, 'weather.paris');
  assert.equal(ownSky({ 'weather.home': s('unavailable') }).weather, 'weather.home');
});

test('entre deux inconnues, celle qui sait prévoir', () => {
  assert.equal(ownSky({ 'weather.aa': s('sunny'), 'weather.zz': s('sunny', { supported_features: 1 }) }).weather, 'weather.zz');
});

test('ni soleil ni météo : rien, et la maison garde sa lumière de midi', () => {
  assert.deepEqual(ownSky({ 'light.a': s('on') }), {});
});
