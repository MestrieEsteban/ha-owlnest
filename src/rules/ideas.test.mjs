import test from 'node:test';
import assert from 'node:assert/strict';
import { reactionIdeas } from './ideas.mjs';

const rooms = [{ key: '0:s', name: 'Salon' }, { key: '0:c', name: 'Chambre' }, { key: '0:e', name: 'Entrée' }];
const say = (kind, name) => `${kind} ${name}`;
const home = (list, more = {}) => ({
  rooms, placed: () => false,
  things: list.map(([entity, name, room]) => ({ entity, name, room: room ?? null })),
  states: Object.fromEntries(list.map(([entity, , , cls, state = 'off']) => [entity, { state, attributes: cls ? { device_class: cls } : {} }])),
  ...more,
});
const kinds = (ideas) => ideas.map((i) => i.kind);

test('sans aucun appareil, il reste l’heure', () => {
  const ideas = reactionIdeas(home([]), [], say);
  assert.deepEqual(kinds(ideas), ['evening']);
  assert.deepEqual(ideas[0].rule.actions, [{ type: 'go_to_room', room: '' }]);
  assert.deepEqual(reactionIdeas(home([], { rooms: rooms.slice(0, 1) }), [], say), [], 'une seule pièce : rien à montrer');
});

test('avec deux lampes, on ne parle que de lampes, et tout est rempli', () => {
  const ideas = reactionIdeas(home([['light.a', 'Lampadaire', '0:s'], ['light.b', 'Chevet', '0:c'], ['person.x', 'Emma', null]]), [], say);
  assert.deepEqual(kinds(ideas), ['forgotten', 'lamp', 'person', 'evening']);
  assert.ok(ideas.every((i) => i.rule.actions.length && i.rule.triggers.every((x) => x.type === 'time' || x.entity_id)));
  assert.equal(ideas[1].room, 'Salon');
  assert.deepEqual(ideas[1].rule.actions, [{ type: 'go_to_room', room: '0:s' }]);
});

test('une maison équipée : la fuite d’abord, cinq idées au plus', () => {
  const list = [['light.a', 'Lampadaire', '0:s'], ['binary_sensor.d', 'Porte', '0:e', 'door'], ['binary_sensor.m', 'Couloir', '0:e', 'motion'], ['binary_sensor.w', 'Évier', null, 'moisture'], ['person.x', 'Emma', null]];
  const ideas = reactionIdeas(home(list, { placed: (id) => id === 'binary_sensor.d' }), [], say);
  assert.deepEqual(kinds(ideas), ['alert', 'opens', 'forgotten', 'motion', 'person']);
  assert.deepEqual(ideas[1].rule.actions, [{ type: 'go_to_room', room: '0:e' }, { type: 'highlight_anchor', anchor: 'binary_sensor.d' }]);
  assert.equal(ideas[0].rule.actions[0].message, 'alert Évier');
});

test('ce qui a déjà sa réaction, ou ne répond plus, n’est pas proposé', () => {
  const list = [['binary_sensor.d', 'Porte', '0:e', 'door'], ['light.a', 'Lampe', '0:s', undefined, 'unavailable']];
  const rules = [{ id: 'r', triggers: [{ type: 'entity_state', entity_id: 'binary_sensor.d', to: 'on' }], actions: [] }, { id: 't', trigger: { type: 'time', at: '20:00' }, actions: [] }];
  assert.deepEqual(reactionIdeas(home(list), rules, say), []);
});
