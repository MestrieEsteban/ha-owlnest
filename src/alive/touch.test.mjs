// Le doigt sur un appareil : son meuble suffit, un mur debout l'arrête, une vitre non.
import test from 'node:test';
import assert from 'node:assert/strict';
import { through, touched, walled } from './touch.mjs';

/** Un salon de 6 × 4 m, sa télé contre le mur de droite, tournée vers la pièce. */
const doc = (openings = [], more = []) => ({
  version: 2, wallHeight: 2.5, wallThickness: 0.15,
  nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 6, y: 0 }, { id: 'c', x: 6, y: 4 }, { id: 'd', x: 0, y: 4 }],
  walls: [{ id: 'w1', a: 'a', b: 'b' }, { id: 'w2', a: 'b', b: 'c' }, { id: 'w3', a: 'c', b: 'd' }, { id: 'w4', a: 'd', b: 'a' }],
  rooms: [{ id: 'r', name: 'Salon', at: { x: 3, y: 2 } }], openings,
  items: [{ id: 'tv', model: 'televisionModern', x: 5.7, y: 2, rotation: 90, elevation: 0.5, size: [1.2, 0.1, 0.7] }, ...more],
});
const spots = (d) => [{ key: 'tv:screen', role: 'screen', floor: 0, item: d.items[0], at: { x: 5.7, y: 2 }, entities: ['media_player.tv'] }];
const seen = (over = {}) => ({ tall: () => Infinity, open: () => false, hidden: () => false, ...over });
const ray = (from, to) => { const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, l = Math.hypot(d.x, d.y, d.z); return [from, { x: d.x / l, y: d.y / l, z: d.z / l }]; };
const screen = { x: 5.7, y: 0.85, z: 2 };

test('un meuble tourné garde sa vraie emprise', () => {
  const d = doc(), tv = d.items[0];
  // Large de 1,20 m dans le sens de la profondeur de la pièce, épais de 10 cm dans l'autre.
  assert.ok(Math.abs(through(d, tv, ...ray({ x: 1, y: 0.85, z: 2.5 }, { x: 5.7, y: 0.85, z: 2.5 })) - 4.65) < 1e-6);
  assert.equal(through(d, tv, ...ray({ x: 1, y: 0.85, z: 2.7 }, { x: 5.7, y: 0.85, z: 2.7 })), null);
  assert.equal(through(d, tv, ...ray({ x: 1, y: 1.4, z: 2 }, { x: 5.7, y: 1.4, z: 2 })), null, 'au-dessus');
  assert.equal(through(d, tv, { x: 1, y: 0.85, z: 2 }, { x: -1, y: 0, z: 0 }), null, 'dans le dos');
});

test('d’en haut, on touche la télé par-dessus les murs', () => {
  const d = doc();
  assert.equal(touched(d, spots(d), ...ray({ x: -4, y: 9, z: 2 }, screen), seen())?.spot.key, 'tv:screen');
});

test('un mur debout arrête le doigt, un mur baissé non', () => {
  const d = doc(), low = ray({ x: -4, y: 2.6, z: 2 }, screen);
  assert.equal(touched(d, spots(d), ...low, seen()), null);
  assert.ok(touched(d, spots(d), ...low, seen({ tall: (w) => (w === 3 ? 0.9 : Infinity) })));
  // Son pied reste : le doigt qui passe dessous s'y arrête.
  assert.equal(walled(d, ...ray({ x: -1, y: 0.5, z: 2 }, screen), 8, { tall: () => 0.9, open: () => false }), true);
});

test('par une fenêtre ou une porte ouverte, on la touche ; par une porte fermée, non', () => {
  const look = ray({ x: -4, y: 1.3, z: 2 }, screen);
  const at = (o) => doc([{ id: 'o', wall: 'w4', offset: 2, hinge: 'start', swing: 'front', ...o }]);
  const pane = at({ kind: 'window', width: 1.4, height: 1.3, sill: 0.9 }), door = at({ kind: 'door', width: 0.9, height: 2.05, sill: 0 });
  assert.ok(touched(pane, spots(pane), ...look, seen()));
  assert.equal(touched(door, spots(door), ...look, seen()), null);
  assert.ok(touched(door, spots(door), ...look, seen({ open: () => true })));
  assert.equal(touched(pane, spots(pane), ...ray({ x: -4, y: 1.3, z: 0.2 }, screen), seen()), null, 'à côté de la fenêtre');
});

test('une armoire devant la cache, une chaise non', () => {
  const look = ray({ x: 0.5, y: 1.2, z: 2 }, screen);
  const wide = doc([], [{ id: 'k', model: 'bookcaseClosedDoors', x: 3, y: 2, rotation: 0, size: [1, 0.5, 2] }]), chair = doc([], [{ id: 'k', model: 'chair', x: 3, y: 2, rotation: 0, size: [0.5, 0.5, 1] }]);
  assert.equal(touched(wide, spots(wide), ...look, seen()), null);
  assert.ok(touched(wide, spots(wide), ...look, seen({ hidden: (it) => it.id === 'k' })));
  assert.ok(touched(chair, spots(chair), ...look, seen()));
});

test('trop loin, disparue avec son mur ou sans appareil : rien', () => {
  const d = doc(), look = ray({ x: 0.5, y: 1.5, z: 2 }, screen);
  assert.ok(touched(d, spots(d), ...look, seen()));
  assert.equal(touched(d, spots(d), ...look, seen(), 4), null);
  assert.equal(touched(d, spots(d), ...look, seen({ hidden: (it) => it.id === 'tv' })), null);
  assert.equal(touched(d, spots(d).map((s) => ({ ...s, entities: [] })), ...look, seen()), null);
});
