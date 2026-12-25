import { test } from 'node:test';
import assert from 'node:assert/strict';
import { departures, effect, holds, play, span, sunPasses, template } from './foresee.mjs';

const MIN = 60_000, H = 60 * MIN, at = (day, h) => { const d = new Date(2026, 11, day); d.setMinutes(Math.round(h * 60)); return d.getTime(); };
const PARIS = { lat: 48.86, lon: 2.35 };
const live = {
  'light.salon': { state: 'off', attributes: { friendly_name: 'Salon' } }, 'light.cuisine': { state: 'on', attributes: { brightness: 200, rgb_color: [1, 2, 3] } },
  'light.tout': { state: 'on', attributes: { entity_id: ['light.salon', 'light.cuisine'] } },
  'cover.volet': { state: 'open', attributes: { current_position: 100 } }, 'climate.salon': { state: 'heat', attributes: { temperature: 19, hvac_modes: ['off', 'heat'] } },
  'input_datetime.reveil': { state: '06:45:00', attributes: { has_time: true, has_date: false } }, 'input_datetime.rdv': { state: '2026-12-26 14:30:00', attributes: { has_time: true, has_date: true } },
  'person.lea': { state: 'home', attributes: {} }, 'sun.sun': { state: 'above_horizon', attributes: { elevation: 12 } }, 'sensor.dehors': { state: '4', attributes: {} }, 'input_boolean.absents': { state: 'off', attributes: {} },
};
const home = { place: PARIS, live, ofDevice: (d) => (d === 'dev1' ? ['cover.volet', 'sensor.dehors'] : []), ofArea: (a) => (a === 'salon' ? ['light.salon', 'cover.volet'] : []), script: (id) => (id === 'script.dodo' ? [{ action: 'light.turn_off', target: { entity_id: 'light.cuisine' } }] : undefined), scene: (id) => (id === 'scene.film' ? { 'light.salon': { state: 'on', attributes: { brightness: 40 } } } : null) };
const stage = { at: (id) => live[id], since: () => null };
const clock = (t) => new Date(t).toTimeString().slice(0, 5);
const goes = (trigger, from = at(25, 1), to = at(26, 1)) => departures('automation.x', { triggers: trigger }, from, to, home).map((r) => clock(r.t));

test('les durées, dans toutes leurs écritures', () => {
  assert.equal(span('00:45:00'), 45 * MIN);
  assert.equal(span('-01:30:00'), -90 * MIN);
  assert.equal(span({ hours: 1, minutes: -15 }), 45 * MIN);
  assert.equal(span(90), 90_000);
  assert.equal(span('30'), 30_000);
  assert.equal(span('{{ x }}'), null);
  assert.equal(span({ minutes: '{{ x }}' }), null);
  assert.equal(span(undefined), 0);
});

test('à heure fixe : chaque jour, certains jours, ou l’heure d’une aide', () => {
  assert.deepEqual(goes([{ trigger: 'time', at: '07:10:00' }]), ['07:10']);
  assert.deepEqual(goes([{ platform: 'time', at: ['07:10', '22:00:00'] }]), ['07:10', '22:00']);
  assert.deepEqual(goes([{ trigger: 'time', at: 'input_datetime.reveil' }]), ['06:45']);
  assert.deepEqual(goes([{ trigger: 'time', at: { entity_id: 'input_datetime.reveil', offset: '-00:15:00' } }]), ['06:30']);
  assert.deepEqual(goes([{ trigger: 'time', at: 'input_datetime.rdv' }]), []);
  assert.deepEqual(goes([{ trigger: 'time', at: 'input_datetime.rdv' }], at(26, 0), at(27, 0)), ['14:30']);
  // Le 25 est un vendredi.
  assert.deepEqual(goes([{ trigger: 'time', at: '08:00:00', weekday: ['fri'] }]), ['08:00']);
  assert.deepEqual(goes([{ trigger: 'time', at: '08:00:00', weekday: 'sat' }]), []);
  assert.deepEqual(goes([{ trigger: 'time', at: '08:00:00', enabled: false }]), []);
  assert.deepEqual(goes([{ trigger: 'state', entity_id: 'light.salon' }, { trigger: 'time_pattern', minutes: '/5' }, { trigger: 'mqtt', topic: 'x' }]), []);
  assert.deepEqual(goes([{ triggers: [{ trigger: 'time', at: '09:00' }, { trigger: 'time', at: '10:00' }] }]), ['09:00', '10:00']);
});

test('avec le soleil', () => {
  const near = (t, h, m, why) => assert.ok(Math.abs(t - Date.UTC(2026, 11, 25, h, m)) < 3 * MIN, `${why} : ${new Date(t).toISOString()}`);
  const day = (trigger) => departures('automation.x', { trigger }, Date.UTC(2026, 11, 25, 2), Date.UTC(2026, 11, 26, 2), home)[0].t;
  // Paris, 25 décembre : lever 8 h 44, coucher 16 h 58 à la montre, une heure de moins en temps universel.
  near(day({ trigger: 'sun', event: 'sunrise' }), 7, 44, 'lever');
  near(day({ trigger: 'sun', event: 'sunset' }), 15, 58, 'coucher');
  near(day({ platform: 'sun', event: 'sunset', offset: '-00:30:00' }), 15, 28, 'une demi-heure avant');
  near(day({ trigger: 'state', entity_id: 'sun.sun', to: 'below_horizon' }), 15, 58, 'le soleil passe sous l’horizon');
  const low = day({ trigger: 'numeric_state', entity_id: 'sun.sun', attribute: 'elevation', below: -4 });
  assert.ok(low > Date.UTC(2026, 11, 25, 16, 15) && low < Date.UTC(2026, 11, 25, 16, 40), new Date(low).toISOString());
  // Au nord, l'hiver, il ne se lève pas : rien ne part.
  assert.equal(sunPasses(at(25, 0), { lat: 69.6, lon: 18.9 }, 0, true), null);
});

test('les conditions : oui, non, ou je ne sais pas', () => {
  const ask = (c, t = at(25, 20), trigger = ['0', 'soir']) => holds(c, home, stage, { t, trigger });
  assert.equal(ask({ condition: 'state', entity_id: 'person.lea', state: 'home' }), true);
  assert.equal(ask({ condition: 'state', entity_id: ['light.salon', 'light.cuisine'], state: 'on' }), false);
  assert.equal(ask({ condition: 'state', entity_id: ['light.salon', 'light.cuisine'], state: 'on', match: 'any' }), true);
  assert.equal(ask({ condition: 'state', entity_id: 'climate.salon', attribute: 'temperature', state: '19' }), true);
  assert.equal(ask({ condition: 'state', entity_id: 'light.inconnue', state: 'on' }), null);
  // Le soleil suit l'heure imaginée, pas celle d'aujourd'hui.
  assert.equal(ask({ condition: 'state', entity_id: 'sun.sun', state: 'below_horizon' }), true);
  assert.equal(ask({ condition: 'state', entity_id: 'sun.sun', state: 'below_horizon' }, at(25, 12)), false);
  assert.equal(ask({ condition: 'numeric_state', entity_id: 'sensor.dehors', below: 5 }), true);
  assert.equal(ask({ condition: 'numeric_state', entity_id: 'sensor.dehors', above: 5 }), false);
  assert.equal(ask({ condition: 'time', after: '22:00:00', before: '06:00:00' }), false);
  assert.equal(ask({ condition: 'time', after: '22:00:00', before: '06:00:00' }, at(25, 23)), true);
  assert.equal(ask({ condition: 'time', weekday: ['mon', 'tue'] }), false);
  assert.equal(ask({ condition: 'time', weekday: 'fri' }), true);
  assert.equal(ask({ condition: 'sun', after: 'sunset' }), true);
  assert.equal(ask({ condition: 'sun', after: 'sunset', before: 'sunrise' }, at(25, 3)), true);
  assert.equal(ask({ condition: 'sun', after: 'sunrise', before: 'sunset' }), false);
  assert.equal(ask({ condition: 'trigger', id: 'soir' }), true);
  assert.equal(ask({ condition: 'trigger', id: ['matin'] }), false);
  assert.equal(ask({ condition: 'zone', entity_id: 'person.lea', zone: 'zone.home' }), true);
  assert.equal(ask({ condition: 'or', conditions: [{ condition: 'state', entity_id: 'light.salon', state: 'on' }, '{{ mystere() }}'] }), null);
  assert.equal(ask({ or: [{ condition: 'state', entity_id: 'person.lea', state: 'home' }, '{{ mystere() }}'] }), true);
  assert.equal(ask({ not: [{ condition: 'state', entity_id: 'person.lea', state: 'home' }] }), false);
  assert.equal(ask({ condition: 'device', device_id: 'x' }), null);
  assert.equal(ask({ condition: 'device', device_id: 'x', enabled: false }), true);
});

test('les modèles courts se lisent, les autres non', () => {
  const see = (s) => template(s, (id) => live[id], ['soir']);
  assert.equal(see("{{ is_state('person.lea', 'home') }}"), true);
  assert.equal(see("{{ not is_state('person.lea', 'home') and not is_state('light.salon', 'on') }}"), false);
  assert.equal(see("{{ states('sensor.dehors') | float(0) < 5 }}"), true);
  assert.equal(see("{{ states('sensor.dehors')|int > 5 or trigger.id == 'soir' }}"), true);
  assert.equal(see("{{ (is_state('light.salon','on') or is_state('light.cuisine','on')) and trigger.id != 'matin' }}"), true);
  assert.equal(see("{{ states('person.lea') != 'home' }}"), false);
  assert.equal(see("{{ states('light.absente') == 'on' }}"), null);
  assert.equal(see('{{ now().hour > 5 }}'), null);
  assert.equal(see("{% set x = 1 %}{{ x }}"), null);
  assert.equal(see('true'), true);
});

test('ce que chaque ordre change', () => {
  assert.equal(effect('light.salon', 'light.turn_on', { brightness_pct: 50 }, live['light.salon']).attributes.brightness, 128);
  assert.deepEqual(effect('light.cuisine', 'light.turn_on', { color_temp_kelvin: 2700 }, live['light.cuisine']).attributes, { brightness: 200, color_temp_kelvin: 2700 });
  assert.equal(effect('light.cuisine', 'light.toggle', {}, live['light.cuisine']).state, 'off');
  assert.deepEqual(effect('cover.volet', 'cover.close_cover', {}, live['cover.volet']), { state: 'closed', attributes: { current_position: 0 } });
  assert.equal(effect('cover.volet', 'cover.set_cover_position', { position: 30 }, live['cover.volet']).attributes.current_position, 30);
  assert.equal(effect('climate.salon', 'climate.set_temperature', { temperature: 17 }, live['climate.salon']).attributes.temperature, 17);
  assert.equal(effect('climate.salon', 'climate.set_temperature', { temperature: '{{ x }}' }, live['climate.salon']), null);
  assert.equal(effect('climate.salon', 'climate.turn_off', {}, live['climate.salon']).state, 'off');
  assert.equal(effect('light.absente', 'light.turn_on', {}, undefined), null);
});

test('une automatisation se déroule : attente, choix, scène, script, pièce', () => {
  const run = (config, trigger = ['0']) => play(config, { auto: 'automation.x', t: at(25, 20), trigger }, home, stage), seen = (o) => o.effects.map((e) => `${clock(e.t)} ${e.id} ${e.state.state}`);
  const on = (entity_id, action = 'light.turn_on') => ({ action, target: { entity_id } });
  assert.deepEqual(seen(run({ actions: [on('light.salon'), { delay: '00:10:00' }, on('light.salon', 'light.turn_off')] })), ['20:00 light.salon on', '20:10 light.salon off']);
  assert.deepEqual(seen(run({ action: { service: 'scene.turn_on', target: { entity_id: 'scene.film' } } })), ['20:00 light.salon on']);
  assert.deepEqual(seen(run({ actions: [{ action: 'script.dodo' }] })), ['20:00 light.cuisine off']);
  assert.deepEqual(seen(run({ actions: [{ action: 'cover.close_cover', target: { area_id: 'salon' } }] })), ['20:00 cover.volet closed'], 'les volets de la pièce, pas ses lampes');
  assert.deepEqual(seen(run({ actions: [{ action: 'cover.close_cover', target: { device_id: 'dev1' } }] })), ['20:00 cover.volet closed']);
  assert.deepEqual(seen(run({ actions: [{ device_id: 'dev1', domain: 'cover', type: 'close', entity_id: 'abcdef' }] })), ['20:00 cover.volet closed']);
  assert.deepEqual(seen(run({ actions: [on('light.tout', 'light.turn_off')] })), ['20:00 light.tout off', '20:00 light.salon off', '20:00 light.cuisine off'], 'un groupe entraîne ses lampes');
  const choose = { actions: [{ choose: [{ conditions: [{ condition: 'trigger', id: 'matin' }], sequence: [on('light.salon')] }, { conditions: { condition: 'trigger', id: 'soir' }, sequence: [on('light.salon', 'light.turn_off')] }], default: [on('light.cuisine')] }] };
  assert.deepEqual(seen(run(choose, ['0', 'matin'])), ['20:00 light.salon on']);
  assert.deepEqual(seen(run(choose, ['1', 'soir'])), ['20:00 light.salon off']);
  assert.deepEqual(seen(run(choose, ['2'])), ['20:00 light.cuisine on']);
  assert.deepEqual(seen(run({ actions: [{ if: [{ condition: 'state', entity_id: 'light.salon', state: 'off' }], then: [on('light.salon')], else: [on('light.cuisine')] }] })), ['20:00 light.salon on']);
  // Son propre geste compte pour la suite.
  assert.deepEqual(seen(run({ actions: [on('light.salon'), { condition: 'state', entity_id: 'light.salon', state: 'off' }, on('light.cuisine')] })), ['20:00 light.salon on']);
  assert.deepEqual(seen(run({ actions: [{ parallel: [{ sequence: [{ delay: 60 }, on('light.salon')] }, on('light.cuisine')] }, on('cover.volet', 'cover.close_cover')] })), ['20:01 light.salon on', '20:00 light.cuisine on', '20:01 cover.volet closed']);
  assert.deepEqual(seen(run({ actions: [{ repeat: { count: 2, sequence: [on('light.salon', 'light.toggle'), { delay: { minutes: 1 } }] } }] })), ['20:00 light.salon on', '20:01 light.salon off']);
});

test('dans le doute, rien ne bouge, et on le dit', () => {
  const run = (config) => play(config, { auto: 'automation.x', t: at(25, 20), trigger: ['0'] }, home, stage), on = { action: 'light.turn_on', target: { entity_id: 'light.salon' } };
  assert.deepEqual(run({ conditions: [{ condition: 'state', entity_id: 'person.lea', state: 'not_home' }], actions: [on] }), { effects: [], unsure: false, runs: false });
  assert.equal(run({ conditions: ['{{ mystere() }}'], actions: [on] }).runs, null);
  const later = run({ actions: [on, { wait_for_trigger: [{ trigger: 'state', entity_id: 'light.salon' }] }, { action: 'light.turn_off', target: { entity_id: 'light.salon' } }] });
  assert.equal(later.effects.length, 1);
  assert.equal(later.unsure, true);
  assert.equal(run({ actions: [{ action: 'switch.turn_{{ voulu }}', target: { entity_id: 'switch.x' } }] }).unsure, true);
  assert.equal(run({ actions: [{ action: 'light.turn_on', target: { entity_id: '{{ lampes }}' } }] }).unsure, true);
  assert.equal(run({ actions: [{ action: 'notify.mobile', data: { message: '{{ x }}' } }] }).unsure, false, 'un message ne change rien à la maison');
  assert.equal(run({ use_blueprint: { path: 'x.yaml' } }).effects.length, 0);
  assert.equal(run(null).runs, null);
});
