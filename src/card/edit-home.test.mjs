import test from 'node:test';
import assert from 'node:assert/strict';
import { hasDevices, homeRows, showsAll } from './edit-home.mjs';

const go = (f) => homeRows({ all: false, draws: true, plan: true, devices: true, ...f }).map((r) => r.go);

test('une maison avec des appareils : quatre choix, puis l\'IA', () => {
  assert.deepEqual(go({}), ['plan', 'furniture', 'anchors', 'weather', 'ai']);
});

test('sans aucun appareil, on n\'en parle pas', () => {
  assert.deepEqual(go({ devices: false }), ['plan', 'furniture', 'weather', 'ai']);
});

test('sans plan dessiné, pas de meubles à poser', () => {
  assert.deepEqual(go({ plan: false }), ['plan', 'anchors', 'weather', 'ai']);
});

test('toutes les options : rien ne manque', () => {
  assert.deepEqual(go({ all: true }), ['plan', 'furniture', 'anchors', 'weather', 'parts', 'effects', 'rules', 'camera', 'settings', 'ai']);
});

test('toutes les options sans appareil : ouvrants et effets n\'ont rien à suivre', () => {
  assert.deepEqual(go({ all: true, devices: false }), ['plan', 'furniture', 'anchors', 'weather', 'rules', 'camera', 'settings', 'ai']);
});

test('une nouvelle maison commence simplement', () => {
  assert.equal(showsAll(null), false);
  assert.equal(showsAll({ rules: [], effects: [], camera_views: [], parts: [{}, {}] }), false, 'des portes sans capteur ne comptent pas');
});

test('qui se sert déjà d\'une option avancée la garde, sauf choix contraire', () => {
  assert.equal(showsAll({ rules: [{}] }), true);
  assert.equal(showsAll({ camera_views: [{}] }), true);
  assert.equal(showsAll({ parts: [{}, { entity: 'binary_sensor.porte' }] }), true);
  assert.equal(showsAll({ rules: [{}], settings: { show_all: false } }), false);
  assert.equal(showsAll({ settings: { show_all: true } }), true);
});

test('ce que Home Assistant a toujours n\'est pas un appareil', () => {
  assert.equal(hasDevices({ 'sun.sun': {}, 'person.a': {}, 'weather.maison': {}, 'sensor.batterie': { attributes: { device_class: 'battery' } } }), false);
  assert.equal(hasDevices({ 'sun.sun': {}, 'light.salon': {} }), true);
  assert.equal(hasDevices(null), false);
});
