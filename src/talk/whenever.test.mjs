import test from 'node:test';
import assert from 'node:assert/strict';
import { whenever } from './whenever.mjs';
import { sentence, toConfig } from '../auto/recipe.mjs';
import { setLang } from '../i18n.mjs';

const T = (entity, name, room = null, floor = null, cls) => ({ entity, name, room, floor, cls });
const home = {
  here: null, floors: [{ index: 0, name: 'RDC', level: 0 }, { index: 1, name: 'Étage', level: 1 }],
  rooms: [{ key: '0:s', name: 'Salon', floor: 0 }, { key: '0:c', name: 'Cuisine', floor: 0 }, { key: '0:e', name: 'Entrée', floor: 0 }, { key: '1:a', name: 'Chambre', floor: 1 }, { key: '1:b', name: 'Bureau', floor: 1 }, { key: '0:g', name: 'Garage', floor: 0 }],
  things: [
    T('light.salon', 'Lampadaire', '0:s', 0), T('light.cuisine', 'Plafonnier cuisine', '0:c', 0), T('light.entree', 'Plafonnier entrée', '0:e', 0),
    T('cover.salon', 'Volet salon', '0:s', 0), T('cover.chambre', 'Volet chambre', '1:a', 1), T('cover.garage', 'Porte du garage', '0:g', 0, 'garage'),
    T('binary_sensor.porte', 'Porte d’entrée', '0:e', 0, 'door'), T('binary_sensor.fenetre', 'Fenêtre du bureau', '1:b', 1, 'window'), T('binary_sensor.fenetre2', 'Fenêtre cuisine', '0:c', 0, 'window'),
    T('binary_sensor.mvt', 'Mouvement entrée', '0:e', 0, 'motion'), T('binary_sensor.mvt2', 'Détecteur salon', '0:s', 0, 'occupancy'), T('binary_sensor.mvt3', 'Détecteur canapé', '0:s', 0, 'motion'), T('binary_sensor.eau', 'Fuite cuisine', '0:c', 0, 'moisture'),
    T('climate.chambre', 'Radiateur chambre', '1:a', 1), T('climate.salon', 'Thermostat', '0:s', 0), T('sensor.t', 'Température chambre', '1:a', 1, 'temperature'), T('sensor.co2', 'CO2 salon', '0:s', 0, 'carbon_dioxide'),
    T('media_player.tv', 'Télévision', '0:s', 0, 'tv'), T('lock.porte', 'Serrure', '0:e', 0), T('vacuum.robot', 'Dobby', '0:c', 0), T('switch.cafe', 'Machine à café', '0:c', 0), T('event.bouton', 'Bouton chevet', '1:a', 1),
    T('person.leo', 'Léo'), T('person.emma', 'Emma'), T('scene.film', 'Soirée film'), T('script.nuit', 'Bonne nuit'),
  ],
};
const VALUE = { 'sensor.t': '19', 'sensor.co2': '700' };
const states = Object.fromEntries(home.things.map((t) => [t.entity, { state: VALUE[t.entity] ?? 'off', attributes: { device_class: t.cls } }]));
const name = (id) => home.things.find((t) => t.entity === id)?.name ?? id;
const read = (r) => (r ? `${sentence(r, name)}${r.undo === null ? '' : ` / ${r.undo} min`}` : null);
const table = (rows) => { const bad = rows.map(([said, want]) => [said, want, read(whenever(said, home, states))]).filter(([, want, got]) => want !== got).map(([said, want, got]) => `« ${said} »\n     attendu : ${want}\n     compris : ${got}`); assert.equal(bad.length, 0, `\n${bad.join('\n')}`); };

test('un appareil déclenche, un autre réagit', () => {
  setLang('fr');
  table([
    ['Quand la porte d’entrée s’ouvre, allume l’entrée', 'Quand Porte d’entrée s’ouvre, allumer Plafonnier entrée'],
    ['allume l’entrée quand la porte s’ouvre', 'Quand Porte d’entrée s’ouvre, allumer Plafonnier entrée'],
    ['quand j’ouvre la porte d’entrée allume le plafonnier de l’entrée', 'Quand Porte d’entrée s’ouvre, allumer Plafonnier entrée'],
    ['quand il y a du mouvement dans l’entrée, allume la lumière', 'Quand Mouvement entrée détecte quelqu’un, allumer Plafonnier entrée / 2 min'],
    ['quand il y a du mouvement dans l’entrée, allume la lumière pendant 3 minutes', 'Quand Mouvement entrée détecte quelqu’un, allumer Plafonnier entrée / 3 min'],
    ['quand la porte d’entrée s’ouvre, allume l’entrée puis éteins au bout de 5 min', 'Quand Porte d’entrée s’ouvre, allumer Plafonnier entrée / 5 min'],
    ['quand il n’y a plus personne dans le salon pendant 10 minutes, éteins la lumière', 'Quand Détecteur salon et Détecteur canapé ne détecte plus personne depuis 10 min, éteindre Lampadaire'],
    ['quand une fenêtre s’ouvre, coupe le chauffage', 'Quand Fenêtre du bureau ou Fenêtre cuisine s’ouvre, couper Thermostat et Radiateur chambre'],
    ['quand la télé s’allume, ferme les volets du salon', 'Quand Télévision lance la lecture, fermer Volet salon'],
    ['quand j’appuie sur le bouton chevet, éteins tout', 'Quand Bouton chevet reçoit un appui, éteindre Lampadaire, Plafonnier cuisine et Plafonnier entrée'],
    ['quand la porte se ferme, verrouille la serrure', 'Quand Porte d’entrée se ferme, verrouiller Serrure'],
    ['quand il fait moins de 18 degrés dans la chambre, mets le radiateur de la chambre à 20 degrés', 'Quand Température chambre descend sous 18, régler Radiateur chambre à 20°'],
  ]);
});

test('une heure, le soleil, les allées et venues', () => {
  table([
    ['tous les soirs à 22h30, éteins tout', 'À 22:30, éteindre Lampadaire, Plafonnier cuisine et Plafonnier entrée'],
    ['tous les soirs à 10 h éteins le salon', 'À 22:00, éteindre Lampadaire'],
    ['chaque matin à 7h30, ouvre les volets', 'À 07:30, ouvrir Volet salon et Volet chambre'],
    ['en semaine à 6h45, allume la machine à café', 'À 06:45, allumer Machine à café (en semaine)'],
    ['tous les jours à 7 h 30 allume la machine à café pendant 20 minutes', 'À 07:30, allumer Machine à café / 20 min'],
    ['tous les jours à midi lance l’aspirateur', 'À 12:00, lancer Dobby'],
    ['tous les soirs à minuit, bonne nuit', 'À 00:00, lancer Bonne nuit'],
    ['ferme les volets au coucher du soleil', 'Au coucher du soleil, fermer Volet salon et Volet chambre'],
    ['quand il fait nuit, ferme les volets', 'Au coucher du soleil, fermer Volet salon et Volet chambre'],
    ['éteins tout quand je pars', 'Quand tout le monde est parti, éteindre Lampadaire, Plafonnier cuisine et Plafonnier entrée'],
    ['quand je rentre, allume la lumière', 'Quand quelqu’un rentre, allumer Plafonnier entrée'],
    ['quand Léo ou Emma rentre allume l’entrée', 'Quand Léo ou Emma rentre à la maison, allumer Plafonnier entrée'],
    ['quand je pars, éteins la télé', 'Quand tout le monde est parti, éteindre Télévision'],
  ]);
});

test('prévenir, et les mots qui limitent', () => {
  table([
    ['préviens-moi quand la porte d’entrée s’ouvre', 'Quand Porte d’entrée s’ouvre, me prévenir'],
    ['si la porte du garage reste ouverte plus de 10 minutes préviens-moi', 'Quand Porte du garage s’ouvre pendant plus de 10 min, me prévenir'],
    ['dis-moi quand Emma part', 'Quand Emma quitte la maison, me prévenir'],
    ['préviens-moi quand le CO2 du salon dépasse 1000', 'Quand CO2 salon dépasse 1000, me prévenir'],
    ['s’il y a une fuite d’eau, préviens-moi', 'Quand Fuite cuisine donne l’alerte, me prévenir'],
    ['quand la porte d’entrée s’ouvre, allume l’entrée seulement la nuit', 'Quand Porte d’entrée s’ouvre, allumer Plafonnier entrée (la nuit)'],
    ['ferme les volets quand la nuit tombe s’il n’y a personne', 'Au coucher du soleil, fermer Volet salon et Volet chambre (si la maison est vide)'],
    ['tu peux allumer l’entrée quand la porte s’ouvre ?', 'Quand Porte d’entrée s’ouvre, allumer Plafonnier entrée'],
    ['fais en sorte que les volets se ferment au coucher du soleil', 'Au coucher du soleil, fermer Volet salon et Volet chambre'],
  ]);
});

test('en anglais', () => {
  setLang('en');
  table([
    ['every evening at 10 pm, turn everything off', 'At 22:00, turn off Lampadaire, Plafonnier cuisine and Plafonnier entrée'],
    ['close the shutters at sunset', 'At sunset, close Volet salon and Volet chambre'],
    ['notify me when the garage door stays open for 10 minutes', 'When Porte du garage opens for more than 10 min, notify me'.replace('opens for more than', 'stays open for')],
    ['when there is motion in the entrance turn on the light for 5 minutes', 'When Mouvement entrée detects someone, turn on Plafonnier entrée / 5 min'],
    ['if the office window opens, turn off the bedroom heating', 'When Fenêtre du bureau opens, switch off Radiateur chambre'],
    ['tell me when Léo gets home', 'When Léo gets home, notify me'],
    ['when everyone has left, start the vacuum', 'When everyone has left, start Dobby'],
  ]);
  setLang('fr');
});

test('un mot inconnu, une question, un ordre unique : rien n’est proposé', () => table([
  'à quelle heure se couche le soleil ?', 'quand le soleil se couche ?', 'quand la porte s’est ouverte ?', 'quand est-ce que Léo rentre ?', 'éteins le salon demain matin', 'éteins la lumière du salon à 22h', 'éteins le salon dans 10 minutes',
  'si j’oublie d’éteindre, préviens-moi', 'allume le salon', 'qu’est-ce qui s’est passé hier soir ?', 'quand part le train ?', 'quand la porte s’ouvre, fais un café et danse', 'quand la voisine sonne, allume l’entrée', 'quand le chat miaule éteins la télé', 'tous les soirs je regarde la télé',
  'quand la porte d’entrée s’ouvre, déverrouille la serrure', 'quand la porte s’ouvre allume l’entrée en rouge', 'tous les soirs à 25 h éteins tout', '', '?',
].map((x) => [x, null])));

test('ce qui part chez Home Assistant', () => {
  const quiet = toConfig(whenever('quand il n’y a plus personne dans le salon pendant 10 minutes, éteins la lumière', home, states), 'x', '2026.1');
  assert.deepEqual(quiet.triggers, [{ trigger: 'state', entity_id: ['binary_sensor.mvt2', 'binary_sensor.mvt3'], to: 'off', for: { minutes: 10 } }]);
  assert.deepEqual(quiet.conditions, [{ condition: 'state', entity_id: ['binary_sensor.mvt2', 'binary_sensor.mvt3'], state: 'off' }], 'un seul détecteur au repos ne suffit pas');
  const coffee = toConfig(whenever('tous les jours à 7 h 30 allume la machine à café pendant 20 minutes', home, states), 'x', '2026.1');
  assert.deepEqual(coffee.triggers, [{ trigger: 'time', at: '07:30:00' }]);
  assert.deepEqual(coffee.actions, [{ action: 'switch.turn_on', target: { entity_id: 'switch.cafe' } }, { delay: { minutes: 20 } }, { action: 'switch.turn_off', target: { entity_id: 'switch.cafe' } }]);
});
