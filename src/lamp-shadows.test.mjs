import test from 'node:test';
import assert from 'node:assert/strict';
import { ShadowPlanner } from './lamp-shadows.mjs';

const lamp = (intensity = 1, o = {}) => ({ visible: true, castShadow: true, intensity, shadow: { autoUpdate: true, needsUpdate: false, map: null }, ...o });
const sun = () => ({ visible: true, castShadow: true, intensity: 1, shadow: { autoUpdate: true, needsUpdate: false, map: null } });
/** Une image : three.js refait les ombres marquées, et seulement elles. */
function frame(p, s, lamps, busy = false) {
  const any = p.prepare(s, lamps, busy), done = [];
  if (any) for (const l of [s, ...lamps]) if (l.shadow.needsUpdate) { l.shadow.needsUpdate = false; l.shadow.map = {}; done.push(l === s ? 'soleil' : lamps.indexOf(l)); }
  return done;
}

test('la première image fait toutes les ombres visibles, les suivantes aucune', () => {
  const p = new ShadowPlanner(), s = sun(), lamps = [lamp(), lamp(0), lamp(1, { visible: false }), lamp(1, { castShadow: false })];
  assert.deepEqual(frame(p, s, lamps), ['soleil', 0]);
  assert.deepEqual(frame(p, s, lamps), []);
  assert.ok([s, ...lamps.slice(0, 3)].every((l) => l.shadow.autoUpdate === false), 'three.js ne refait plus rien de lui-même');
});

test('une lampe qui s’allume fait son ombre, pas celles des autres', () => {
  const p = new ShadowPlanner(), s = sun(), lamps = [lamp(), lamp(0), lamp(0)];
  frame(p, s, lamps);
  lamps[1].intensity = 0.3;
  assert.deepEqual(frame(p, s, lamps), [1]);
  // Son intensité monte encore : l'ombre reste la même.
  lamps[1].intensity = 0.9;
  assert.deepEqual(frame(p, s, lamps), []);
});

test('un objet qui bouge : le soleil suit, les lampes attendent la fin', () => {
  const p = new ShadowPlanner(), s = sun(), lamps = [lamp(), lamp()];
  frame(p, s, lamps);
  for (let i = 0; i < 5; i++) { p.moved(); assert.deepEqual(frame(p, s, lamps, true), ['soleil']); assert.equal(p.waiting, true); }
  assert.deepEqual(frame(p, s, lamps), [0, 1]);
  assert.equal(p.waiting, false);
  // Une lampe toute neuve n'attend pas : mieux vaut une ombre que rien.
  const fresh = lamp();
  p.moved();
  assert.deepEqual(frame(p, s, [...lamps, fresh], true), ['soleil', 2]);
});

test('éteinte pendant que la maison change, une lampe refait son ombre en se rallumant', () => {
  const p = new ShadowPlanner(), s = sun(), lamps = [lamp()];
  frame(p, s, lamps);
  lamps[0].intensity = 0;
  p.moved();
  assert.deepEqual(frame(p, s, lamps), ['soleil']);
  lamps[0].intensity = 1;
  assert.deepEqual(frame(p, s, lamps), [0]);
});

test('le soleil qui tourne ne coûte rien aux lampes, une ombre jetée se refait', () => {
  const p = new ShadowPlanner(), s = sun(), lamps = [lamp(), lamp()];
  frame(p, s, lamps);
  p.sunMoved();
  assert.deepEqual(frame(p, s, lamps), ['soleil']);
  lamps[1].shadow.map = null;
  assert.deepEqual(frame(p, s, lamps), [1]);
});
