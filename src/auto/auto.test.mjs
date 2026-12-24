import test from 'node:test';
import assert from 'node:assert/strict';
import { readAutomation, entitiesIn, scriptsIn } from './links.mjs';
import { linkOf, fromOutside, toPhone, toConfig, sentence, whensFor, thensFor, canUndo, trial, sensible, onlysFor } from './recipe.mjs';
import { ideasFor } from './ideas.mjs';
import { setLang } from '../i18n.mjs';

setLang('fr');
const st = (state, device_class, more = {}) => ({ state, attributes: { ...(device_class ? { device_class } : {}), ...more } });
const STATES = {
  'light.couloir': st('off'), 'light.salon': st('on'), 'light.salon_2': st('off'), 'switch.prise': st('off'),
  'binary_sensor.couloir': st('off', 'motion'), 'binary_sensor.entree': st('off', 'door'), 'binary_sensor.fenetre': st('off', 'window'), 'binary_sensor.fuite': st('off', 'moisture'),
  'cover.salon': st('open', 'shutter'), 'climate.salon': st('heat'), 'media_player.tv': st('idle'), 'sensor.temp': st('20.4', 'temperature', { unit_of_measurement: '°C' }),
  'person.lea': st('home'), 'lock.entree': st('locked'), 'zone.home': st('1'), 'sun.sun': st('above_horizon'), 'scene.film': st('x', null, { entity_id: ['light.salon', 'cover.salon'] }), 'script.bonsoir': st('off'),
  'sensor.muet': st('unknown'),
};
const NAMES = { 'light.couloir': 'Plafonnier', 'binary_sensor.couloir': 'Mouvement couloir', 'cover.salon': 'Volet', 'light.salon': 'Lampe', 'light.salon_2': 'Applique', 'binary_sensor.entree': 'Porte d’entrée' };
const name = (id) => NAMES[id] ?? id;
const HOME = {
  known: (id) => !!STATES[id],
  ofDevice: (d) => ({ inter: ['sensor.temp', 'switch.prise'], tele: ['media_player.tv'] })[d] ?? [],
  ofArea: (a) => (a === 'salon' ? ['light.salon', 'light.salon_2', 'cover.salon'] : []),
  named: (n) => (n === 'Prise bureau' ? ['switch.prise'] : []),
  scene: (id) => STATES[id]?.attributes.entity_id ?? [],
  script: (id) => (id === 'script.bonsoir' ? [{ action: 'light.turn_off', target: { area_id: 'salon' } }] : null),
};
const ends = (l) => l.map((e) => e.entity ?? `@${e.outside}${e.text ? `:${e.text}` : ''}`);

test('les deux écritures de Home Assistant se lisent pareil', () => {
  const modern = readAutomation({ triggers: [{ trigger: 'state', entity_id: 'binary_sensor.couloir', to: 'on' }], actions: [{ action: 'light.turn_on', target: { entity_id: 'light.couloir' } }] }, HOME);
  const old = readAutomation({ trigger: { platform: 'state', entity_id: ['binary_sensor.couloir'] }, action: { service: 'light.turn_on', entity_id: 'light.couloir' } }, HOME);
  assert.deepEqual(modern, old);
  assert.deepEqual(ends(modern.causes), ['binary_sensor.couloir']);
  assert.deepEqual(ends(modern.effects), ['light.couloir']);
});

test('une action cachée au fond d’un choix, d’un script ou d’une scène se retrouve', () => {
  const l = readAutomation({
    triggers: [{ trigger: 'sun', event: 'sunset' }, { trigger: 'time', at: '22:15:00' }, { trigger: 'template', value_template: "{{ states('sensor.temp')|float > 21 and is_state('person.lea', 'home') }}" }],
    actions: [
      { choose: [{ conditions: [], sequence: [{ if: [], then: [{ parallel: [{ action: 'cover.close_cover', target: { entity_id: 'cover.salon' } }] }] }] }], default: [{ action: 'script.bonsoir' }] },
      { repeat: { count: 2, sequence: [{ action: 'scene.turn_on', target: { entity_id: 'scene.film' } }] } },
      { action: 'notify.mobile_app_tel', data: { message: 'x' } },
      { action: 'input_boolean.turn_on', target: { entity_id: 'light.couloir' } },
      { enabled: false, action: 'light.turn_on', target: { entity_id: 'light.couloir' } },
    ],
  }, HOME);
  assert.deepEqual(ends(l.causes), ['@sun:sunset', '@time:22:15', 'sensor.temp', 'person.lea']);
  assert.deepEqual(ends(l.effects).sort(), ['@notify', 'cover.salon', 'light.salon', 'light.salon_2']);
  assert.deepEqual(scriptsIn({ actions: [{ action: 'script.bonsoir' }, { action: 'script.turn_on', target: { entity_id: 'script.autre' } }] }), ['script.bonsoir', 'script.autre']);
});

test('un message MQTT ou un bouton désigne son appareil', () => {
  const l = readAutomation({ triggers: [{ trigger: 'mqtt', topic: 'zigbee2mqtt/Prise bureau/action' }, { trigger: 'device', device_id: 'inconnu', domain: 'mqtt' }], actions: [{ action: 'mqtt.publish', data: { topic: 'zigbee2mqtt/Prise bureau/set' } }, { device_id: 'tele', domain: 'media_player', type: 'turn_on' }] }, HOME);
  assert.deepEqual(ends(l.causes), ['switch.prise', '@button']);
  assert.deepEqual(ends(l.effects), ['switch.prise', 'media_player.tv']);
});

test('un modèle tout fait (blueprint) se range par nature d’appareil', () => {
  const l = readAutomation({ use_blueprint: { path: 'x.yaml', input: { motion_entity: 'binary_sensor.couloir', light_target: { entity_id: 'light.couloir' }, delai: 120 } } }, HOME);
  assert.deepEqual([ends(l.causes), ends(l.effects)], [['binary_sensor.couloir'], ['light.couloir']]);
  assert.deepEqual(readAutomation(null, HOME), { causes: [], effects: [] });
  assert.deepEqual(entitiesIn('{{ states.sensor.temp.state }} rien.du_tout', HOME.known), ['sensor.temp']);
});

test('l’ordre des deux gestes ne compte pas : le détecteur prévient, la lampe réagit', () => {
  const a = linkOf('binary_sensor.couloir', 'light.couloir', STATES), b = linkOf('light.couloir', 'binary_sensor.couloir', STATES);
  assert.deepEqual(a, b);
  assert.deepEqual(a, { when: { kind: 'seen', entities: ['binary_sensor.couloir'] }, then: { kind: 'on', entities: ['light.couloir'] }, only: 'night', undo: 2 });
  assert.equal(sentence(a, name), 'Quand Mouvement couloir détecte quelqu’un, allumer Plafonnier (la nuit)');
  assert.equal(linkOf('sensor.temp', 'binary_sensor.couloir', STATES), null, 'deux capteurs ne se commandent pas');
  assert.equal(linkOf('light.couloir', 'light.couloir', STATES), null);
});

test('la phrase devient une automatisation que Home Assistant comprend', () => {
  const r = linkOf('binary_sensor.couloir', 'light.couloir', STATES);
  const c = toConfig({ ...r, then: { ...r.then, level: 80 } }, 'Nom', '2026.12.3');
  assert.deepEqual(c.triggers, [{ trigger: 'state', entity_id: 'binary_sensor.couloir', to: 'on' }]);
  assert.deepEqual(c.conditions, [{ condition: 'state', entity_id: 'sun.sun', state: 'below_horizon' }]);
  assert.deepEqual(c.actions, [
    { action: 'light.turn_on', target: { entity_id: 'light.couloir' }, data: { brightness_pct: 80 } },
    { wait_for_trigger: [{ trigger: 'state', entity_id: 'binary_sensor.couloir', to: 'off', for: { minutes: 2 } }] },
    { action: 'light.turn_off', target: { entity_id: 'light.couloir' } },
  ]);
  assert.equal(c.mode, 'restart');
  // Une version d'avant octobre 2024 ne connaît que l'ancienne écriture.
  const old = toConfig(r, 'Nom', '2024.6.1');
  assert.ok(old.trigger[0].platform === 'state' && old.action[0].service === 'light.turn_on' && old.action[1].wait_for_trigger[0].platform === 'state' && !('triggers' in old));
});

test('un volet s’ouvre et se ferme avec ses propres mots', () => {
  const dusk = fromOutside('sunset', 'cover.salon', STATES), c = toConfig(dusk, 'x', '2026.1');
  assert.deepEqual([c.triggers[0], c.actions], [{ trigger: 'sun', event: 'sunset' }, [{ action: 'cover.close_cover', target: { entity_id: 'cover.salon' } }]]);
  assert.equal(sentence(dusk, name), 'Au coucher du soleil, fermer Volet');
  const open = toConfig({ when: { kind: 'opens', entities: ['cover.salon'] }, then: { kind: 'on', entities: ['light.salon'] }, only: 'always', undo: null }, 'x', '2026.1');
  assert.equal(open.triggers[0].to, 'open', 'un volet dit « open », un capteur dit « on »');
  assert.equal(toConfig({ when: { kind: 'opens', entities: ['binary_sensor.entree'] }, then: { kind: 'on', entities: ['light.salon'] }, only: 'always', undo: null }, 'x', '2026.1').triggers[0].to, 'on');
});

test('une fenêtre ouverte coupe le chauffage, puis le rallume', () => {
  const r = linkOf('binary_sensor.fenetre', 'climate.salon', STATES), c = toConfig(r, 'x', '2026.1');
  assert.deepEqual(c.triggers[0], { trigger: 'state', entity_id: 'binary_sensor.fenetre', to: 'on', for: { minutes: 2 } });
  assert.deepEqual(c.actions.map((a) => a.action ?? Object.keys(a)[0]), ['climate.turn_off', 'wait_for_trigger', 'climate.turn_on']);
  assert.equal(c.actions[1].wait_for_trigger[0].to, 'off');
});

test('plusieurs détecteurs : on n’éteint que quand le dernier s’est tu', () => {
  const c = toConfig({ when: { kind: 'seen', entities: ['binary_sensor.couloir', 'binary_sensor.b'] }, then: { kind: 'on', entities: ['light.couloir'] }, only: 'always', undo: 3 }, 'x', '2026.1');
  assert.equal(c.actions[1].wait_template, "{{ is_state('binary_sensor.couloir', 'off') and is_state('binary_sensor.b', 'off') }}");
  assert.deepEqual(c.actions[2], { delay: { minutes: 3 } });
});

test('prévenir le téléphone, avec ou sans téléphone', () => {
  const r = toPhone('binary_sensor.entree', 'notify.mobile_app_tel', STATES);
  assert.equal(sentence(r, name), 'Quand Porte d’entrée s’ouvre pendant plus de 10 min, me prévenir');
  const c = toConfig(r, sentence(r, name), '2026.1');
  assert.deepEqual(c.actions, [{ action: 'notify.mobile_app_tel', data: { title: 'Owlnest', message: 'Quand Porte d’entrée s’ouvre pendant plus de 10 min' } }]);
  assert.equal(toConfig({ ...r, then: { ...r.then, service: '' } }, 'x', '2026.1').actions[0].action, 'persistent_notification.create');
  assert.equal(toPhone('sensor.muet', '', STATES), null, 'un capteur qui ne dit rien ne prévient pas');
});

test('un capteur propose un seuil proche de sa valeur', () => {
  const r = linkOf('sensor.temp', 'switch.prise', STATES);
  assert.deepEqual([r.when.kind, r.when.at, r.undo], ['above', 22, 0]);
  const c = toConfig(r, 'x', '2026.1');
  assert.deepEqual(c.triggers[0], { trigger: 'numeric_state', entity_id: 'sensor.temp', above: 22 });
  assert.deepEqual(c.actions[1].wait_for_trigger[0], { trigger: 'numeric_state', entity_id: 'sensor.temp', below: 22 });
});

test('une serrure ne s’ouvre jamais toute seule', () => {
  assert.deepEqual(thensFor('lock.entree'), ['lock']);
  for (const id of Object.keys(STATES)) for (const k of thensFor(id)) assert.ok(!/unlock/.test(JSON.stringify(toConfig({ when: { kind: 'time', entities: [], at: '07:00' }, then: { kind: k, entities: [id] }, only: 'always', undo: null }, 'x', '2026.1'))));
});

test('toutes les combinaisons proposées donnent une automatisation complète', () => {
  let n = 0;
  for (const a of Object.keys(STATES)) for (const w of whensFor(a, STATES[a])) for (const b of Object.keys(STATES)) for (const h of thensFor(b)) {
    const r = sensible({ when: { kind: w, entities: [a] }, then: { kind: h, entities: [b] }, only: 'always', undo: null }, STATES);
    for (const only of onlysFor(r)) for (const undo of canUndo(r) ? [null, 0, 5] : [null]) {
      const c = toConfig({ ...r, only, undo }, sentence(r, name), '2026.1'), text = JSON.stringify(c);
      n++;
      assert.ok(c.triggers.length === 1 && c.actions.length >= 1 && c.alias.length > 5, text);
      assert.ok(!/undefined|NaN|\*|null/.test(text), text);
      assert.ok(!/\{|undefined/.test(c.alias), c.alias);
    }
  }
  assert.ok(n > 1500, String(n));
});

test('essayer lance l’action, sans rien créer', () => {
  const r = linkOf('binary_sensor.couloir', 'light.couloir', STATES);
  assert.deepEqual(trial({ ...r, then: { ...r.then, level: 30 } }), [{ domain: 'light', service: 'turn_on', data: { entity_id: 'light.couloir', brightness_pct: 30 } }]);
});

test('les idées viennent des pièces, et se taisent si c’est déjà fait', () => {
  const rooms = { 'light.couloir': 'Couloir', 'binary_sensor.couloir': 'Couloir', 'light.salon': 'Salon', 'climate.salon': 'Salon', 'binary_sensor.fenetre': 'Salon', 'cover.salon': 'Salon', 'media_player.tv': 'Salon', 'binary_sensor.entree': 'Entrée', 'binary_sensor.fuite': 'Cuisine' };
  const home = { states: STATES, entities: Object.keys(rooms), room: (id) => rooms[id] ?? null, links: [], phone: 'notify.mobile_app_tel' };
  const all = ideasFor(home), ids = all.map((i) => i.id);
  assert.ok(ids.length <= 6 && ids[0] === 'danger', ids.join());
  for (const want of ['steps:Couloir', 'heat:Salon', 'empty', 'dusk']) assert.ok(ids.includes(want), `${want} dans ${ids.join()}`);
  for (const i of all) assert.ok(!/undefined|NaN/.test(JSON.stringify(toConfig(i.recipe, sentence(i.recipe, name), '2026.1'))));
  const link = (causes, effects) => ({ id: 'automation.x', uid: '1', name: 'x', on: true, last: null, causes, effects });
  const done = ideasFor({ ...home, links: [link([{ entity: 'binary_sensor.couloir' }], [{ entity: 'light.couloir' }]), link([{ outside: 'sun' }], [{ entity: 'cover.salon' }])] }).map((i) => i.id);
  assert.ok(!done.includes('steps:Couloir') && !done.includes('dusk') && done.includes('heat:Salon'), done.join());
  assert.deepEqual(ideasFor({ ...home, entities: [] }), []);
  // Une litière qui allume sa propre lampe n'a pas besoin d'aide.
  assert.ok(!ideasFor({ ...home, sameDevice: () => true }).some((i) => i.id.startsWith('steps:')));
});
