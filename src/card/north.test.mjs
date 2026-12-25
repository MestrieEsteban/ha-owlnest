import test from 'node:test';
import assert from 'node:assert/strict';
import { snapped, turnOf, heading } from './north.mjs';
import { setLang } from '../i18n.mjs';

test('la rose tourne par pas de cinq degrés, toujours entre 0 et 359', () => {
  assert.equal(snapped(0), 0);
  assert.equal(snapped(43), 45);
  assert.equal(snapped(358), 0);
  assert.equal(snapped(-90), 270);
  assert.equal(snapped(725), 5);
});

test('un point autour du centre : en haut 0, à droite 90, en bas 180', () => {
  assert.equal(turnOf(0, -10), 0);
  assert.equal(turnOf(10, 0), 90);
  assert.equal(Math.abs(turnOf(0, 10)), 180);
  assert.equal(turnOf(-10, 0), -90);
});

test('chaque direction a son nom, dans les deux langues', () => {
  setLang('fr');
  assert.deepEqual([0, 45, 90, 135, 180, 225, 270, 315, 350].map(heading), ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest', 'nord']);
  setLang('en');
  assert.equal(heading(270), 'west');
});
