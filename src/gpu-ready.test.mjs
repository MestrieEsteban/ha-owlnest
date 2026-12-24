import test from 'node:test';
import assert from 'node:assert/strict';
import { compileReady } from './gpu-ready.mjs';

/** Un moteur de rendu qui compte combien de fois on lui demande si une matière est prête. */
function fake(programs) {
  let asked = 0;
  const materials = programs.map((p, i) => ({ i }));
  return {
    renderer: { compile: () => new Set(materials), properties: { get: (m) => ({ currentProgram: programs[m.i] && { ...programs[m.i], isReady: () => { asked++; return programs[m.i].isReady(); } } }) } },
    asked: () => asked,
  };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('on attend que tout soit prêt, pas plus', async () => {
  const t0 = Date.now(), f = fake([{ program: 1, isReady: () => true }, { program: 2, isReady: () => Date.now() - t0 > 40 }]);
  await compileReady(f.renderer, null, null, 1000);
  assert.ok(Date.now() - t0 >= 40 && Date.now() - t0 < 500);
});

test('une matière jetée entre-temps ne se fait pas attendre', async () => {
  const t0 = Date.now(), f = fake([{ program: undefined, isReady: () => false }, undefined]);
  await compileReady(f.renderer, null, null, 1000);
  assert.ok(Date.now() - t0 < 200);
});

test('une carte graphique muette : l’attente a une fin, et plus aucune question ensuite', async () => {
  const f = fake([{ program: 1, isReady: () => null }]);
  await compileReady(f.renderer, null, null, 60);
  const n = f.asked();
  await wait(60);
  assert.equal(f.asked(), n);
});
