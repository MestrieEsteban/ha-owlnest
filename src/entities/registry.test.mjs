import test from 'node:test';
import assert from 'node:assert/strict';
import { pinName } from './registry.mjs';

const reg = { entities: new Map([['sensor.sans_nom', { name: 'Sonde du grenier' }]]), devices: new Map(), areas: new Map(), floors: new Map() };
const hass = { states: { 'light.bedside': { state: 'on', attributes: { friendly_name: 'Lampe de chevet' } } } };

test('une pastille porte le nom de Home Assistant, sauf si on lui en a donné un', () => {
  // Sans nom choisi, la carte range l'identifiant comme étiquette : ce n'en est pas un.
  assert.equal(pinName(reg, hass, 'light.bedside', 'bedside'), 'Lampe de chevet');
  assert.equal(pinName(reg, hass, 'light.bedside', 'light.bedside'), 'Lampe de chevet');
  assert.equal(pinName(reg, hass, 'light.bedside'), 'Lampe de chevet');
  assert.equal(pinName(reg, hass, 'light.bedside', 'Chevet de Léa'), 'Chevet de Léa');
  assert.equal(pinName(reg, hass, 'sensor.sans_nom', 'sans_nom'), 'Sonde du grenier');
  assert.equal(pinName(reg, hass, 'switch.prise_du_salon', 'prise_du_salon'), 'prise du salon');
  // Home Assistant n'a pas encore répondu : mieux vaut l'identifiant que rien.
  assert.equal(pinName(reg, null, 'light.bedside', 'bedside'), 'bedside');
});
