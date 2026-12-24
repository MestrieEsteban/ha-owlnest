import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, cellName, examples, told } from './answers.mjs';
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

test('la plus froide, et de quoi se réchauffer', () => {
  const s = src([['0:a', 20], ['0:b', 19], ['1:c', 17]], 4);
  const low = answer(ask('heat', { most: 'low' }), s), high = answer(ask('heat', { most: 'high' }), s);
  assert.equal(say(low), 'Chambre : 17° | puis Cuisine 19° · Salon 20°');
  assert.deepEqual([low.rooms, low.tags.length], [['1:c'], 3]);
  assert.equal(say(high), 'Salon : 20° | puis Cuisine 19° · Chambre 17°');
  // Le chauffage de la pièce ; sinon, celui de la maison.
  const warm = { ...home, things: [...home.things, { entity: 'climate.c', name: 'Radiateur', room: '1:c', floor: 1 }, { entity: 'climate.a', name: 'Poêle', room: '0:a', floor: 0 }] };
  const cold = (place) => answer(ask('heat', { feel: 'cold', place }), { ...s, home: warm, states: { ...states, 'climate.c': { state: 'heat' }, 'climate.a': { state: 'heat' } } }).offer[0];
  assert.deepEqual([cold({ rooms: ['1:c'], floors: [], all: false }).label, cold({ rooms: ['1:c'], floors: [], all: false }).order.entities], ['Monter le chauffage', ['climate.c']]);
  assert.deepEqual(cold({ rooms: ['0:b'], floors: [], all: false }).order.entities, ['climate.c', 'climate.a']);
  assert.equal(answer(ask('heat', { feel: 'cold' }), s).offer.length, 1, 'sans chauffage, rien à monter');
});

test('avant de partir : ce qui reste allumé ou ouvert, d’un geste', () => {
  const a = answer(ask('leaving'), src([]));
  assert.equal(say(a), '2 lampes allumées, 2 portes ou fenêtres ouvertes | Fenêtre cuisine, porte entree, Lampadaire et Chevet');
  assert.deepEqual([a.offer[0].label, a.offer[0].order.entities], ['Tout éteindre', ['light.a', 'light.c']]);
  const calm = Object.fromEntries(Object.entries(states).map(([k, v]) => [k, /^(light|binary_sensor|cover)/.test(k) ? { ...v, state: k.startsWith('cover') ? 'closed' : 'off' } : v]));
  assert.equal(say(answer(ask('leaving'), { ...src([]), states: calm })), 'Tout est éteint et fermé. À plus tard.');
});

test('le soleil, la pluie annoncée, les politesses', () => {
  const day = (h, m) => new Date(2026, 11, 24, h, m).toISOString();
  const s = { ...src([]), states: { ...states, 'sun.sun': { state: 'above_horizon', attributes: { next_setting: day(16, 57), next_rising: new Date(2026, 11, 25, 8, 43).toISOString() } } } };
  assert.equal(say(answer(ask('sun'), s)), 'Coucher du soleil à 16 h 57 | Lever du soleil à 8 h 43');
  assert.equal(say(answer(ask('weather', { ahead: 'soon' }), { ...s, forecast: { text: 'Pluie vers 18 h 00', entity: 'weather.x' } })), 'Pluie vers 18 h 00');
  assert.equal(say(answer(ask('weather', { ahead: 'soon' }), { ...s, forecast: null })), '4° · Pluie', 'sans prévisions, le temps du moment');
  assert.match(say(answer(ask('hello'), s)), /^Bon(jour|soir) \| Tout va bien$/);
  assert.equal(say(answer(ask('thanks'), s)), 'Avec plaisir');
});

test('le nom d’une pile est celui de son capteur', () => {
  assert.deepEqual(['Pile du capteur de la porte', 'Fenêtre batterie', 'Batterie de l’interrupteur', 'Front door battery', 'Battery of the sensor', 'capteur_porte_batterie', 'Batterie'].map(cellName),
    ['Capteur de la porte', 'Fenêtre', 'Interrupteur', 'Front door', 'Sensor', 'Capteur_porte', 'Batterie']);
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
  assert.deepEqual(a, ['Éteins tout', 'Il fait combien ?', 'Ferme les volets', 'Tous les soirs à 22 h, éteins tout']);
  assert.deepEqual(b, ['Éteins tout', 'Il fait combien ?', 'Tout est fermé ?', 'Montre la cuisine']);
  // Un détecteur de mouvement dans une pièce éclairée : l'exemple parle de lui.
  const eye = { ...home, things: [...home.things, { entity: 'binary_sensor.m', name: 'Mouvement', room: '0:b', floor: 0, cls: 'motion' }] };
  assert.equal(examples(eye, ['heat', 'open'], 0)[3], 'Quand il y a du mouvement dans la cuisine, allume la lumière');
});

test('la réponse d’un assistant se lit sans ses signes', () => {
  assert.equal(clean('**C’est fait** ! 🎉\n- lampe *salon*\n- [volet](http://x)'), 'C’est fait !\nlampe salon\nvolet');
});
