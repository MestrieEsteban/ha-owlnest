import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, catalogScale } from './catalog.mjs';
import { buildProcedural } from './procedural.mjs';
import { SIZES } from './sizes.mjs';
import { baseSize } from './furniture.mjs';
import { measureCatalog } from '../../scripts/furniture-sizes.mjs';

test('la table des dimensions correspond aux modèles livrés', () => {
  // Un meuble ajouté au catalogue ? Relancer `node scripts/furniture-sizes.mjs`.
  assert.deepEqual(SIZES, measureCatalog({ CATALOG, catalogScale, buildProcedural }));
});

test('la taille d’un meuble est connue avant de l’avoir chargé', () => {
  const s = baseSize('q_NightStand_1');
  assert.ok(Math.abs(s.h - 0.412) < 0.001);
  assert.equal(baseSize('/owlnest_models/inconnu.glb'), null);
});
