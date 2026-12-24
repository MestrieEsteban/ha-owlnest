import test from 'node:test';
import assert from 'node:assert/strict';
import { noted, coverOf, readSky, settled, weather } from './cover.mjs';

const H = 3600e3, T0 = Date.UTC(2026, 11, 20);
/** [heures depuis le début, état, température] */
const past = (...rows) => rows.map(([h, state, temp]) => ({ t: T0 + h * H, state, temp }));
const at = (list, h) => { const c = coverOf(list, T0 + h * H); return { snow: +c.snow.toFixed(2), wet: +c.wet.toFixed(2) }; };

test('la neige s’accumule, tient au gel, fond au redoux', () => {
  const days = past([0, 'cloudy', 2], [2, 'snowy', -1], [5, 'cloudy', -3], [29, 'sunny', 6]);
  assert.deepEqual(at(days, 2), { snow: 0, wet: 0 });
  assert.ok(at(days, 2.3).snow > 0.3 && at(days, 2.3).snow < 0.6);
  assert.equal(at(days, 5).snow, 1);
  assert.ok(at(days, 29).snow > 0.7, 'un jour de gel ne la fait presque pas partir');
  assert.ok(at(days, 31).snow < at(days, 29).snow);
  assert.ok(at(days, 31).wet > 0.4, 'le sol est trempé pendant qu’elle fond');
  assert.equal(at(days, 40).snow, 0);
  // Deux jours de grand froid, même au soleil : le jardin reste blanc d'un bout à l'autre.
  assert.ok(at(past([0, 'snowy', -4], [3, 'sunny', -5]), 51).snow > 0.85);
});

test('la pluie mouille vite, le sol sèche selon la température', () => {
  const rain = (temp, after) => past([0, 'rainy', temp], [1, after, temp]);
  assert.equal(at(rain(12, 'cloudy'), 1).wet, 1);
  assert.equal(at(rain(20, 'sunny'), 3).wet, 0);
  assert.ok(at(rain(4, 'cloudy'), 3).wet > 0.3);
  assert.ok(at(past([0, 'snowy', -2], [4, 'rainy', 6]), 6).snow < 0.05, 'la pluie emporte la neige');
});

test('la grêle ne fait qu’une couche fine, et ne retire rien', () => {
  assert.equal(at(past([0, 'hail', 5]), 2).snow, 0.35);
  assert.equal(weather({ snow: 0.9, wet: 0 }, 'hail', 0, 1).snow, 0.9);
});

test('sans passé connu : ce que donne ce temps une fois installé', () => {
  assert.equal(settled('snowy').snow, 1);
  assert.ok(settled('rainy').wet > 0.5);
  assert.deepEqual(settled('sunny'), { snow: 0, wet: 0 });
});

test('les relevés de Home Assistant, formes courte et longue, en °F aussi', () => {
  const short = readSky([{ s: 'snowy', lu: T0 / 1000, a: { temperature: 32 } }, { s: 'cloudy', lu: T0 / 1000 + 3600 }, { s: 'unavailable', lu: T0 / 1000 + 7200 }], '°F');
  assert.deepEqual(short.map((s) => [s.state, s.temp]), [['snowy', 0], ['cloudy', 0]]);
  const long = readSky([{ state: 'rainy', last_changed: '2026-12-20T10:00:00Z', attributes: { temperature: 4 } }], '°C');
  assert.deepEqual(long, [{ t: Date.UTC(2026, 11, 20, 10), state: 'rainy', temp: 4 }]);
  assert.deepEqual(readSky(null, '°C'), []);
});

test('une tablette qui se réveille apprend depuis quand il neige', () => {
  const H = 3600e3, past = [{ t: 0, state: 'cloudy', temp: 0 }, { t: 9 * H, state: 'cloudy', temp: -1 }], now = 10 * H;
  // Il neige depuis trois heures : le relevé de l'heure d'avant ne tient plus.
  const known = noted(past, 'snowy', -1, 7 * H, now);
  assert.deepEqual(known.map((s) => [s.t / H, s.state]), [[0, 'cloudy'], [7, 'snowy']]);
  assert.equal(coverOf(known, now).snow, 1);
  // Sans date, ou avec une horloge en avance : à partir de maintenant.
  for (const since of [NaN, 12 * H]) assert.equal(noted(past, 'snowy', -1, since, now)[2].t, now);
  // Le même temps qui se réchauffe, c'est maintenant ; rien de neuf, rien à noter.
  assert.equal(noted(past, 'cloudy', 2, 0, now)[2].t, now);
  assert.equal(noted(past, 'cloudy', -1, 0, now), past);
  assert.deepEqual(noted([], 'snowy', 0, 0, now), []);
});
