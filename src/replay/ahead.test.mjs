import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ahead, Days, daysBefore, hasHabits, skyAhead, usual } from './ahead.mjs';
import { Past, readRows } from './past.mjs';

const MIN = 60_000, H = 60 * MIN;
/** À l'heure de la montre : le jour, le mois et l'heure d'ici. Le 25 décembre 2026 est un vendredi. */
const at = (day, h, month = 11) => { const d = new Date(2026, month, day); d.setSeconds(Math.round(h * 3600)); return d.getTime(); };
const near = (a, b, e, why) => assert.ok(Math.abs(a - b) <= e * MIN, `${why} : ${new Date(a).toLocaleString('fr')} au lieu de ${new Date(b).toLocaleString('fr')}`);
/** L'historique d'un appareil : pour chaque jour, ses moments allumés, en heures. */
const track = (days, plan, on = 'on', off = 'off') => {
  const out = [{ t: at(days[0], 0), state: off }];
  for (const d of days) for (const [a, b] of plan(d)) out.push({ t: at(d, a), state: on }, { t: at(d, b), state: off });
  return out.sort((a, b) => a.t - b.t);
};
const WEEK = [17, 18, 19, 20, 21, 22, 23, 24], off = (d) => [19, 20].includes(d), jitter = (d, by) => (((d * 7) % 5) - 2) * by;

test('ce qui a des habitudes, et ce qui n’en a pas', () => {
  assert.ok(hasHabits('light.x', {}) && hasHabits('person.x', {}) && hasHabits('binary_sensor.x', { device_class: 'door' }));
  assert.ok(!hasHabits('binary_sensor.x', { device_class: 'motion' }) && !hasHabits('sensor.x', {}) && !hasHabits('climate.x', {}));
  assert.equal(new Date(daysBefore(at(25, 7), 3)).getDate(), 22);
  // Le changement d'heure ne décale pas l'habitude : 7 h reste 7 h.
  assert.equal(new Date(daysBefore(at(25, 7, 9), 1)).getHours(), 7);
});

test('une lampe du soir se rallume demain, à son heure', () => {
  const now = at(25, 10), days = new Days(now, now + 24 * H, now);
  const list = track([...WEEK, 25], (d) => (d === 25 ? [] : [[18 + jitter(d, 0.1), 23 + jitter(d, 0.15)]]));
  const [one, ...rest] = usual(list, days);
  assert.equal(rest.length, 0);
  near(one.from, at(25, 18), 7, 'allumée');
  near(one.to, at(25, 23), 10, 'éteinte');
});

test('le samedi ne se lève pas à l’heure du lundi', () => {
  const kitchen = track(WEEK, (d) => (off(d) ? [[8.6, 9.8]] : [[6.75 + jitter(d, 0.05), 7.9]])), now = at(25, 1);
  const sat = usual(kitchen, new Days(at(26, 0), at(27, 0), now)), mon = usual(kitchen, new Days(at(28, 0), at(29, 0), now));
  assert.equal(sat.length, 1);
  near(sat[0].from, at(26, 8.6), 4, 'samedi');
  assert.equal(mon.length, 1);
  near(mon[0].from, at(28, 6.75), 5, 'lundi');
});

test('une porte s’ouvre un instant, pas toute la matinée ; une seule fois n’est pas une habitude', () => {
  const now = at(25, 1), days = new Days(now, now + 24 * H, now), porte = track(WEEK, (d) => (off(d) ? [] : [[8.1 + jitter(d, 0.04), 8.1 + jitter(d, 0.04) + 0.006]]));
  const [one, ...rest] = usual(porte, days);
  assert.equal(rest.length, 0);
  near(one.from, at(25, 8.1), 6, 'ouverte');
  assert.ok(one.to - one.from <= 6 * MIN, `reste ouverte ${(one.to - one.from) / MIN} min`);
  assert.deepEqual(usual(track(WEEK, (d) => (d === 22 ? [[14, 16]] : [])), days), []);
  // Un couloir qui s'allume trente fois par jour n'est pas allumé toute la journée.
  const couloir = track(WEEK, () => Array.from({ length: 30 }, (_, i) => [7 + i * 0.5, 7 + i * 0.5 + 0.03])), lit = usual(couloir, days).reduce((n, s) => n + (Math.min(s.to, at(26, 1)) - Math.max(s.from, now)), 0);
  assert.ok(lit < H, `${lit / MIN} min allumé`);
});

test('trop peu de jours : rien n’est inventé', () => {
  const now = at(25, 12), days = new Days(now, now + 24 * H, now);
  assert.equal(usual([{ t: at(25, 9), state: 'on' }, { t: at(25, 10), state: 'off' }], days), null);
  assert.equal(usual(track([24], () => [[18, 23]]), days)?.length ?? 0, 0);
  // Deux jours pareils suffisent.
  assert.equal(usual(track([23, 24], () => [[18, 23]]), days).length, 1);
  // Ce qui est toujours allumé le reste, sans se rallumer.
  assert.deepEqual(usual([{ t: at(16, 0), state: 'on' }], days), [{ from: -Infinity, to: Infinity }]);
});

const live = {
  'light.salon': { state: 'on', attributes: { friendly_name: 'Salon', brightness: 200 } },
  'light.neuve': { state: 'on', attributes: {} },
  'cover.volet': { state: 'closed', attributes: { current_position: 0 } },
  'person.lea': { state: 'home', attributes: { entity_picture: '/lea.jpg' } },
  'media_player.tv': { state: 'playing', attributes: { media_title: 'Un film', entity_picture: '/film.jpg', app_name: 'TV' } },
  'sensor.temp': { state: '19.4', attributes: { unit_of_measurement: '°C' } },
  'weather.maison': { state: 'cloudy', attributes: { temperature: 1, temperature_unit: '°C' } },
};

test('la journée à venir se relit comme un historique', () => {
  const now = at(25, 0.5), from = now, to = now + 24 * H, days = new Days(from, to, now), ahead = new Ahead(from, to, live);
  ahead.habit('light.salon', track(WEEK, () => [[18, 23]]), [{ t: at(24, 18), state: 'on', attributes: { friendly_name: 'Salon', brightness: 90 } }], days);
  ahead.habit('light.neuve', [{ t: now - H, state: 'on' }], [], days);
  ahead.habit('cover.volet', track(WEEK, () => [[8, 21]], 'open', 'closed'), [], days);
  ahead.habit('person.lea', track(WEEK, (d) => (off(d) ? [[0, 24]] : [[0, 8], [17, 24]]), 'home', 'Travail'), [], days);
  const raw = ahead.history(), past = new Past(raw, Object.keys(raw), live, from, to, (id, t) => (ahead.why(id, t) ? ahead.why(id, t).auto ?? '' : undefined)), s = (id, h) => past.statesAt(at(25, h), live)[id];
  // Allumé en ce moment, d'habitude éteint à cette heure-ci : une demi-heure, puis l'habitude reprend.
  assert.equal(s('light.salon', 0.6).state, 'on');
  assert.equal(s('light.salon', 1.2).state, 'off');
  assert.equal(s('light.salon', 19).state, 'on');
  assert.equal(s('light.salon', 19).attributes.brightness, 90, 'comme la dernière fois');
  assert.equal(s('light.neuve', 12).state, 'on', 'sans habitude connue, rien ne bouge');
  assert.equal(s('cover.volet', 12).attributes.current_position, 100);
  assert.equal(s('cover.volet', 22).attributes.current_position, 0);
  assert.equal(s('person.lea', 12).state, 'Travail');
  assert.equal(s('person.lea', 12).attributes.entity_picture, '/lea.jpg');
  // Dès la première image, tout est là.
  assert.equal(past.statesAt(from, live)['light.salon'].state, 'on');
  const told = past.happenings.map((h) => `${h.id}:${h.on}:${h.by}`);
  assert.ok(told.includes('light.salon:true:') && told.includes('person.lea:false:'), told.join(' '));
  assert.ok(!told.some((x) => x.includes('neuve')));
});

test('une automatisation sait l’heure exacte : l’habitude s’efface, ou lui est rendue', () => {
  const now = at(25, 10), from = now, to = now + 24 * H, days = new Days(from, to, now), make = () => { const a = new Ahead(from, to, live); a.habit('cover.volet', track(WEEK, (d) => [[8, 17.1 + jitter(d, 0.04)]], 'open', 'closed'), [], days); return a; };
  const planned = make();
  planned.plan('cover.volet', at(25, 17), { state: 'closed', attributes: { current_position: 0 } }, 'Volets du soir');
  const raw = planned.history()['cover.volet'].filter((r) => r.s === 'closed' && r.lu * 1000 > from + 2000);
  assert.deepEqual(raw.map((r) => r.lu * 1000), [at(25, 17)]);
  assert.equal(planned.why('cover.volet', at(25, 17)).auto, 'Volets du soir');
  const credited = make();
  assert.equal(credited.credit(['cover.volet', 'light.salon'], at(25, 17), 'Volets du soir'), 1);
  assert.equal(credited.at('cover.volet', at(25, 17) - 1000).state, 'open');
  assert.equal(credited.at('cover.volet', at(25, 17)).state, 'closed');
  assert.equal(credited.since('cover.volet', at(25, 18)), at(25, 17));
});

test('une mesure se rejoue comme hier, puis comme avant-hier', () => {
  const now = at(25, 15), rich = [[23, 8, '17'], [23, 16, '20'], [24, 8, '18'], [24, 16, '21'], [25, 8, '19']].map(([d, h, state]) => ({ t: at(d, h), state, attributes: { unit_of_measurement: '°C' } }));
  const next = new Ahead(now, now + 24 * H, live);
  next.repeat('sensor.temp', rich, now);
  assert.equal(next.at('sensor.temp', now).state, '19.4');
  assert.equal(next.at('sensor.temp', at(25, 17)).state, '21');
  assert.equal(next.at('sensor.temp', at(26, 9)).state, '19');
  const tomorrow = new Ahead(at(26, 0), at(27, 0), live);
  tomorrow.repeat('sensor.temp', rich, now);
  assert.equal(tomorrow.at('sensor.temp', at(26, 1)).state, '21', 'la nuit, comme la nuit dernière');
  assert.equal(tomorrow.at('sensor.temp', at(26, 9)).state, '19');
  assert.equal(tomorrow.at('sensor.temp', at(26, 17)).state, '21', 'ce soir n’est pas encore passé : comme hier soir');
});

test('la météo : heure par heure, puis la journée annoncée', () => {
  const now = at(25, 10.5), hours = Array.from({ length: 12 }, (_, i) => ({ datetime: new Date(at(25, 10 + i)).toISOString(), condition: i >= 3 && i < 6 ? 'snowy' : 'cloudy', temperature: i / 2 }));
  const days = [{ datetime: new Date(at(25, 12)).toISOString(), condition: 'cloudy', temperature: 4, templow: -2 }, { datetime: new Date(at(26, 12)).toISOString(), condition: 'rainy', temperature: 8, templow: 2 }];
  const sky = skyAhead(hours, days, live['weather.maison'], now, now + 24 * H, now), when = (h, d = 25) => sky.filter((c) => c.t <= at(d, h)).pop();
  assert.equal(sky[0].state, 'cloudy');
  assert.equal(sky[0].attributes.temperature, 1, 'en ce moment : ce que dit Home Assistant');
  assert.equal(when(13.5).state, 'snowy');
  assert.equal(when(17).state, 'cloudy');
  assert.equal(when(6.5, 26).state, 'rainy');
  near(when(6.5, 26).attributes.temperature * MIN, 2 * MIN, 0.3, 'le plus froid à l’aube');
  assert.equal(skyAhead(null, null, live['weather.maison'], now, now + H, now).length, 1, 'sans prévision, le ciel ne change pas');
  assert.deepEqual(skyAhead(null, null, undefined, now, now + H, now), []);
  assert.deepEqual(readRows([{ s: 'on', lu: 10 }, { s: 'off', lu: 20, a: { x: 1 } }]).map((r) => r.t), [10_000, 20_000]);
});
