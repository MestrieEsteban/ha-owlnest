import test from 'node:test';
import assert from 'node:assert/strict';
import { dayOf, readForecast, tellForecast, wetSoon } from './forecast.mjs';
import { setLang } from '../i18n.mjs';

const NOW = new Date(2026, 11, 24, 14, 20).getTime(), at = (h, day = 24) => new Date(2026, 11, day, h).toISOString();
const hours = (sky) => sky.map((condition, i) => ({ datetime: at(14 + i), condition, temperature: 5 - i * 0.5 }));
const label = (c) => ({ rainy: 'Pluie', snowy: 'Neige', cloudy: 'Nuageux' }[c] ?? c);
setLang('fr');

test('la prochaine pluie : quand elle commence, quand elle s’arrête', () => {
  const w = wetSoon(hours(['cloudy', 'cloudy', 'rainy', 'pouring', 'cloudy']), NOW);
  assert.deepEqual([w.kind, new Date(w.from).getHours(), new Date(w.to).getHours()], ['rain', 16, 18]);
  assert.equal(wetSoon(hours(['cloudy', 'sunny']), NOW), null);
  assert.equal(wetSoon(hours(['rainy']), NOW).to, null);
  // Une averse déjà passée ne compte plus.
  assert.equal(wetSoon([{ datetime: at(11), condition: 'rainy' }, { datetime: at(15), condition: 'sunny' }], NOW), null);
});

test('« il va pleuvoir ? »', () => {
  const say = (h, d = null, ahead = 'soon') => { const a = tellForecast(ahead, h, d, NOW, label); return a && [a.text, a.detail].filter(Boolean).join(' | '); };
  assert.equal(say(hours(['cloudy', 'cloudy', 'rainy', 'cloudy'])), 'Pluie vers 16 h 00 | jusque vers 17 h 00');
  assert.equal(say(hours(['snowy', 'snowy', 'cloudy'])), 'Il neige | jusque vers 16 h 00');
  assert.equal(say(hours(['cloudy', 'sunny'])), 'Pas de pluie dans les prochaines 24 h');
  assert.equal(say(null, [{ datetime: at(12), condition: 'rainy', temperature: 6, templow: 1 }]), '1° à 6° · Pluie');
  assert.equal(say(null, null), null);
});

test('« et demain ? » : la journée entière', () => {
  const days = [{ datetime: at(12), condition: 'rainy', temperature: 6, templow: 1 }, { datetime: at(12, 25), condition: 'snowy', temperature: 2, templow: -3 }];
  assert.equal(tellForecast('tomorrow', null, days, NOW, label).text, 'Demain : -3° à 2° · Neige');
  const h = [7, 12, 18].map((x, i) => ({ datetime: at(x, 25), condition: ['cloudy', 'rainy', 'cloudy'][i], temperature: [1, 5, 3][i] }));
  assert.deepEqual(dayOf(h, new Date(2026, 11, 25)), { low: 1, high: 5, condition: 'rainy' });
  assert.equal(tellForecast('tomorrow', h, null, NOW, label).text, 'Demain : 1° à 5° · Pluie');
});

test('une réponse, puis on raccroche ; et un service météo muet ne bloque rien', async () => {
  let stopped = 0;
  const hass = (features, heard) => ({ states: { 'weather.x': { state: 'sunny', attributes: { supported_features: features } } }, connection: { subscribeMessage: async (cb, msg) => { heard(cb, msg); return () => { stopped++; }; } } });
  const list = await readForecast(hass(3, (cb, m) => cb({ type: m.forecast_type, forecast: [{ datetime: at(15), condition: 'rainy' }] })), 'weather.x', 'hourly');
  assert.equal(list.length, 1);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(stopped, 1);
  assert.equal(await readForecast(hass(1, () => assert.fail('pas demandé')), 'weather.x', 'hourly'), null);
  assert.equal(await readForecast(hass(3, () => {}), 'weather.x', 'daily', 20), null);
});
