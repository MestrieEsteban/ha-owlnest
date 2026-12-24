import test from 'node:test';
import assert from 'node:assert/strict';
import { MOODS, abilities, asCalls, asScene, asStates, moodsOn, plan, sceneStates } from './recipes.mjs';

const attrs = {
  'light.plafond': { supported_color_modes: ['color_temp'], min_color_temp_kelvin: 2500, max_color_temp_kelvin: 6500 },
  'light.rgb': { supported_color_modes: ['color_temp', 'rgb'], min_color_temp_kelvin: 1700, max_color_temp_kelvin: 6500 },
  'light.led': { supported_color_modes: ['hs'] },
  'light.prise': { supported_color_modes: ['onoff'] },
  'light.gradable': { supported_color_modes: ['brightness'] },
};
const states = Object.fromEntries(Object.entries(attrs).map(([id, attributes]) => [id, { state: 'off', attributes }]));
const lamps = Object.keys(attrs).map((entity, i) => ({ entity, high: entity === 'light.plafond', at: i / 4, ...abilities(attrs[entity]) }));

test('ce qu’une lampe sait faire', () => {
  assert.deepEqual(abilities(attrs['light.rgb']), { dim: true, colour: true, white: [1700, 6500] });
  assert.deepEqual(abilities(attrs['light.prise']), { dim: false, colour: false, white: null });
  assert.deepEqual(abilities(undefined), { dim: false, colour: false, white: null });
});

test('chaque ambiance ne demande à une lampe que ce qu’elle sait faire', () => {
  for (const m of MOODS) for (const strength of [0.2, 1, 1.5]) for (const [id, g] of plan(m.id, lamps, strength)) {
    if (!g) continue;
    const can = abilities(attrs[id]);
    assert.ok(g.level >= 1 && g.level <= 100, `${m.id} ${id} ${g.level}`);
    if (!can.dim) assert.deepEqual(g, { level: 100 });
    if (g.rgb) assert.ok(can.colour && g.rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255), `${m.id} ${id}`);
    if (g.kelvin) assert.ok(can.white && g.kelvin >= can.white[0] - 25 && g.kelvin <= can.white[1] + 25, `${m.id} ${id} ${g.kelvin}`);
    assert.ok(!(g.rgb && g.kelvin));
  }
});

test('la veilleuse n’allume qu’une lampe, le cinéma éteint le plafond', () => {
  assert.equal([...plan('night', lamps).values()].filter(Boolean).length, 1);
  const c = plan('cinema', lamps);
  assert.equal(c.get('light.plafond'), null);
  assert.equal(c.get('light.prise'), null);
  // Une pièce qui n'a que des plafonniers : le cinéma les baisse au lieu de tout éteindre.
  assert.ok(plan('cinema', [lamps[0]]).get('light.plafond').level < 10);
});

test('les demandes sont groupées, et rien n’est demandé à une lampe déjà éteinte', () => {
  const calls = asCalls(plan('focus', lamps), states);
  const on = calls.map((c) => `${c.service} ${c.data.entity_id.join()} ${c.data.brightness_pct ?? ''} ${c.data.color_temp_kelvin ?? c.data.rgb_color ?? ''}`.trim());
  assert.deepEqual(on, ['turn_on light.plafond,light.rgb 100 4600', 'turn_on light.led 100 255,215,184', 'turn_on light.prise', 'turn_on light.gradable 100']);
  assert.ok(!asCalls(plan('cinema', lamps), states).some((c) => c.service === 'turn_off'), 'elles étaient déjà éteintes');
  assert.deepEqual(asCalls(plan('cinema', lamps), { ...states, 'light.prise': { state: 'on', attributes: attrs['light.prise'] } }).filter((c) => c.service === 'turn_off').map((c) => c.data.entity_id), [['light.prise']]);
});

test('l’aperçu ne garde rien de l’ancienne couleur', () => {
  const was = { 'light.rgb': { state: 'on', attributes: { ...attrs['light.rgb'], rgb_color: [255, 0, 0], hs_color: [0, 100], brightness: 10, friendly_name: 'Lampe' } } };
  const s = asStates(plan('cozy', [lamps[1]]), was)['light.rgb'];
  assert.equal(s.attributes.rgb_color, undefined);
  assert.equal(s.attributes.hs_color, undefined);
  assert.equal(s.attributes.color_temp_kelvin, 2200);
  assert.equal(s.attributes.friendly_name, 'Lampe');
});

test('une scène s’enregistre et se relit à l’identique', () => {
  const glows = plan('christmas', lamps), scene = asScene('Noël', glows);
  assert.equal(scene.entities['light.plafond'].color_temp, 400);
  const back = sceneStates(scene, states), seen = asStates(glows, states);
  for (const id of glows.keys()) assert.deepEqual([back[id].state, back[id].attributes.brightness ?? null, back[id].attributes.rgb_color ?? null], [seen[id].state, seen[id].attributes.brightness ?? null, seen[id].attributes.rgb_color ?? null], id);
  assert.deepEqual(sceneStates({ entities: { 'light.rgb': 'off', 'light.led': true, 'light.partie': 'on' } }, states), { 'light.rgb': { state: 'off', attributes: { supported_color_modes: ['color_temp', 'rgb'], min_color_temp_kelvin: 1700, max_color_temp_kelvin: 6500 } }, 'light.led': { state: 'on', attributes: { supported_color_modes: ['hs'] } } });
});

test('Noël en décembre, Halloween en octobre, toujours en tête', () => {
  assert.equal(moodsOn(new Date(2026, 11, 24))[0].id, 'christmas');
  assert.equal(moodsOn(new Date(2027, 0, 3))[0].id, 'christmas');
  assert.equal(moodsOn(new Date(2026, 9, 31))[0].id, 'halloween');
  assert.ok(!moodsOn(new Date(2026, 5, 1)).some((m) => m.from));
});
