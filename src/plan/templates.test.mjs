import test from 'node:test';
import assert from 'node:assert/strict';
import { templatePlan, TEMPLATES } from './templates.mjs';
import { faces } from './graph.mjs';

// Le mobilier des modèles vient de furnish.ts, vérifié dans furnish.test.mjs.
for (const id of TEMPLATES) {
  test(`modèle ${id} : chaque pièce est fermée, chaque ouverture sur un mur`, () => {
    const plan = templatePlan(id);
    assert.equal(faces(plan).length, plan.rooms.length);
    assert.ok(plan.openings.length >= plan.rooms.length);
    for (const o of plan.openings) assert.ok(plan.walls.some((w) => w.id === o.wall), `${o.kind} sur un mur`);
    assert.equal(plan.items.length, 0, 'sans meubles');
  });
}

test("un modèle garde les réglages de la maison qu'il remplace", () => {
  const plan = templatePlan('t2', { ...templatePlan('studio'), wallHeight: 2.8, facade: { material: 'brick' } });
  assert.equal(plan.wallHeight, 2.8);
  assert.equal(plan.facade.material, 'brick');
});
