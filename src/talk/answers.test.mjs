import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, examples, told } from './answers.mjs';
import { clean } from './assist.mjs';
import { setLang } from '../i18n.mjs';

const home = {
  rooms: [{ key: '0:a', name: 'Salon', floor: 0 }, { key: '0:b', name: 'Cuisine', floor: 0 }, { key: '1:c', name: 'Chambre', floor: 1 }],
  floors: [{ index: 0, name: 'RDC', level: 0 }, { index: 1, name: 'Étage', level: 1 }], here: null,
  things: [
    { entity: 'light.a', name: 'Lampadaire', room: '0:a', floor: 0, on: true }, { entity: 'light.b', name: 'Plafonnier', room: '0:b', floor: 0, on: false }, { entity: 'light.c', name: 'Chevet', room: '1:c', floor: 1, on: true },
    { entity: 'cover.v', name: 'Volet salon', room: '0:a', floor: 0, cls: 'shutter' }, { entity: 'binary_sensor.f', name: 'Fenêtre cuisine', room: '0:b', floor: 0, cls: 'window' }, { entity: 'binary_sensor.p', name: 'porte_entree', room: null, floor: null, cls: 'door' },
    { entity: 'person.x', name: 'Léa', room: null, floor: null }, { entity: 'person.y', name: 'Tom', room: null, floor: null },
    { entity: 'sensor.b1', name: 'Fenêtre batterie', room: '0:b', floor: 0, cls: 'battery' }, { entity: 'sensor.b2', name: 'Porte batterie', room: null, floor: null, cls: 'battery' },
  ],
};
const states = {
  'light.a': { state: 'on' }, 'light.b': { state: 'off' }, 'light.c': { state: 'on' }, 'cover.v': { state: 'open', last_changed: new Date(Date.now() - 3 * 3600e3).toISOString() },
  'binary_sensor.f': { state: 'on', attributes: { device_class: 'window' } }, 'binary_sensor.p': { state: 'on', attributes: { device_class: 'door' } },
  'person.x': { state: 'home' }, 'person.y': { state: 'not_home' }, 'sensor.b1': { state: '12' }, 'sensor.b2': { state: '80' },
};
const src = (values, outside = null) => ({
  home, states,
  measure: () => ({ values: new Map(values), outside, show: (v) => `${v}°`, ink: () => '#fff' }),
  text: (id) => ({ open: 'Ouvert', on: 'Allumé' }[states[id].state] ?? states[id].state), weather: () => ({ text: '4° · Pluie', entity: 'weather.x' }), news: () => news,
});
let news = [];
const NOWHERE = { rooms: [], floors: [], all: false };
const ask = (about, more = {}) => ({ type: 'ask', about, kind: null, entities: [], place: NOWHERE, ...more });
const say = (a) => [a.text, a.detail].filter(Boolean).join(' | ');
setLang('fr');

test('la température : une pièce, ou de la plus froide à la plus chaude', () => {
  const s = src([['0:a', 20], ['1:c', 17]], 4);
  assert.equal(say(answer(ask('heat'), s)), '17° à 20° | Salon 20° · Chambre 17° · Dehors 4°');
  assert.equal(say(answer(ask('heat', { place: { rooms: ['1:c'], floors: [], all: false } }), s)), '17° | Chambre');
  assert.equal(say(answer(ask('heat', { place: { rooms: ['0:b'], floors: [], all: false } }), s)), 'Cuisine : aucun capteur');
  assert.deepEqual(answer(ask('heat'), s).tags.map((x) => x.room), ['0:a', '1:c']);
});

test('ce qui est allumé, avec de quoi l’éteindre d’un geste', () => {
  const a = answer(ask('lights'), src([]));
  assert.equal(say(a), '2 lampes allumées | Lampadaire et Chevet');
  assert.deepEqual(a.offer[0].order.entities, ['light.a', 'light.c']);
  assert.deepEqual(a.rooms, ['0:a', '1:c']);
  const b = answer(ask('lights', { place: { rooms: ['0:b'], floors: [], all: false } }), src([]));
  assert.equal(say(b), 'Aucune lampe allumée | Cuisine');
});

test('ce qui est ouvert : portes et fenêtres d’un côté, volets de l’autre', () => {
  assert.equal(say(answer(ask('open'), src([]))), '2 portes ou fenêtres ouvertes | Fenêtre cuisine et porte entree');
  assert.equal(say(answer(ask('open', { kind: 'window' }), src([]))), '1 porte ou fenêtre ouverte | Fenêtre cuisine');
  const v = answer(ask('open', { kind: 'cover' }), src([]));
  assert.equal(say(v), '1 volet ouvert | Volet salon');
  assert.equal(v.offer[0].order.act, 'close');
});

test('qui est là, la météo, les piles, un appareil', () => {
  assert.equal(say(answer(ask('who'), src([]))), 'Léa | Dehors : Tom');
  assert.equal(say(answer(ask('who', { entities: ['person.y'] }), src([]))), 'Tom n’est pas là');
  assert.equal(say(answer(ask('weather'), src([]))), '4° · Pluie');
  assert.equal(say(answer(ask('battery'), src([]))), '1 pile à changer bientôt | Fenêtre 12 %');
  assert.equal(say(answer(ask('state', { entities: ['cover.v'] }), src([]))), 'Volet salon : ouvert | changé il y a 3 h');
});

test('« tout va bien ? »', () => {
  assert.equal(say(answer(ask('news'), src([]))), 'Tout va bien');
  news = [{ text: 'Il pleut, fenêtre ouverte', detail: 'Cuisine', entities: ['binary_sensor.f'], rooms: ['0:b'], fix: { label: 'Fermer', order: { type: 'do' } } }, { text: 'Pile à changer', detail: 'Porte 8 %', entities: [], rooms: [] }];
  const a = answer(ask('news'), src([]));
  assert.equal(say(a), 'Il pleut, fenêtre ouverte | Cuisine · Pile à changer');
  assert.deepEqual([a.rooms, a.offer.map((x) => x.label)], [['0:b'], ['Fermer']]);
  news = [];
});

test('ce qui vient d’être fait se dit simplement', () => {
  const o = (act, entities, more = {}) => ({ type: 'do', act, kind: 'light', entities, place: { rooms: ['0:a'], floors: [], all: false }, ...more });
  assert.equal(say(told(o('off', ['light.a']), home, false)), 'C’est éteint | Lampadaire');
  assert.equal(say(told(o('off', ['light.a', 'light.b', 'light.c'], { place: { rooms: [], floors: [], all: true } }), home, false)), 'C’est éteint | 3 lampes · Toute la maison');
  assert.equal(say(told(o('set', ['light.a'], { value: 30 }), home, false)), 'Réglé à 30 % | Lampadaire');
  assert.equal(say(told(o('off', ['light.b']), home, true)), 'C’était déjà fait | Plafonnier');
});

test('des exemples avec les mots de la maison, qui tournent', () => {
  const a = examples(home, ['heat', 'open'], 0), b = examples(home, ['heat', 'open'], 1);
  assert.deepEqual(a, ['Éteins tout', 'Il fait combien ?', 'Ferme les volets', 'Tout est fermé ?']);
  assert.deepEqual(b, ['Éteins tout', 'Il fait combien ?', 'Montre la cuisine', 'Qu’est-ce qui s’est passé cette nuit ?']);
});

test('la réponse d’un assistant se lit sans ses signes', () => {
  assert.equal(clean('**C’est fait** ! 🎉\n- lampe *salon*\n- [volet](http://x)'), 'C’est fait !\nlampe salon\nvolet');
});
