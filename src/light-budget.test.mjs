import test from 'node:test';
import assert from 'node:assert/strict';
import { rankLightBudgetEntries, reassignLightSlots } from './light-budget.mjs';

test('rankLightBudgetEntries : étage actif puis allumées puis ordre', () => {
  const lamps = [
    { id: 'off-floor0', floor: 0, on: false },
    { id: 'on-floor1', floor: 1, on: true },
    { id: 'on-floor0-b', floor: 0, on: true },
    { id: 'on-floor0-a', floor: 0, on: true },
    { id: 'off-floor1', floor: 1, on: false },
  ];
  const ranked = rankLightBudgetEntries(lamps, {
    floorOf: (l) => l.floor,
    activeFloor: 0,
    isOn: (l) => l.on,
  });
  assert.deepEqual(
    ranked.map((l) => l.id),
    ['on-floor0-b', 'on-floor0-a', 'off-floor0', 'on-floor1', 'off-floor1'],
  );
});

test('rankLightBudgetEntries : budget 2 garde les allumées de l’étage', () => {
  const lamps = [
    { id: 'old-off', floor: 0, on: false },
    { id: 'old-on', floor: 0, on: true },
    { id: 'new-on', floor: 0, on: true },
  ];
  const ranked = rankLightBudgetEntries(lamps, {
    floorOf: (l) => l.floor,
    activeFloor: 0,
    isOn: (l) => l.on,
  });
  assert.deepEqual(ranked.slice(0, 2).map((l) => l.id), ['old-on', 'new-on']);
});

// Régression : si on classe avant syncLights, tout est « off » et les anciennes
// (en tête) gardent le budget — une neuve allumée ne projette jamais.
test('rankLightBudgetEntries : sans isOn exact, les neuves perdent le budget', () => {
  const lamps = [
    { id: 'old-1', floor: 0 },
    { id: 'old-2', floor: 0 },
    { id: 'new-on', floor: 0 },
  ];
  const beforeSync = rankLightBudgetEntries(lamps, {
    floorOf: (l) => l.floor,
    activeFloor: 0,
    isOn: () => false,
  });
  assert.deepEqual(beforeSync.slice(0, 2).map((l) => l.id), ['old-1', 'old-2']);

  const afterSync = rankLightBudgetEntries(lamps, {
    floorOf: (l) => l.floor,
    activeFloor: 0,
    isOn: (l) => l.id === 'new-on' || l.id === 'old-1',
  });
  assert.deepEqual(afterSync.slice(0, 2).map((l) => l.id), ['old-1', 'new-on']);
});

const slotOpts = { floorOf: (l) => l.floor ?? 0, activeFloor: 0, isOn: (l) => l.on, shapeOf: (l) => l.shape };

test('reassignLightSlots : une lampe allumée prend la place d’une éteinte de même forme', () => {
  const spot = { id: 'spot', on: false, shape: 'spot' };
  const point = { id: 'point', on: false, shape: 'point' };
  const added = { id: 'new', on: true, shape: 'point' };
  const next = reassignLightSlots([spot, point, added], new Set([spot, point]), slotOpts);
  assert.deepEqual([...next].map((l) => l.id).sort(), ['new', 'spot']);
});

test('reassignLightSlots : éteindre une lampe ne déplace aucune place', () => {
  const a = { id: 'a', on: false, shape: 'point' };
  const b = { id: 'b', on: true, shape: 'point' };
  const c = { id: 'c', on: false, shape: 'point' };
  assert.deepEqual([...reassignLightSlots([a, b, c], new Set([a, b]), slotOpts)], [a, b]);
});

test('reassignLightSlots : budget nul, ou toutes les places utiles : rien ne bouge', () => {
  const a = { id: 'a', on: true, shape: 'point' };
  const b = { id: 'b', on: true, shape: 'point' };
  assert.equal(reassignLightSlots([a, b], new Set(), slotOpts).size, 0);
  assert.deepEqual([...reassignLightSlots([a, b], new Set([a]), slotOpts)], [a]);
});
