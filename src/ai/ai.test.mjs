import test from 'node:test';
import assert from 'node:assert/strict';
import { homeAis, askHomeAi, AiError } from './home-ai.mjs';
import { askPhoto, askWords, askChange } from './ask.mjs';
import { sampleAnswer } from './sample.mjs';
import { readBrief } from '../plan/brief-read.mjs';
import { planFromBrief, briefFromPlan, roomsBeside } from '../plan/brief.mjs';
import { templatePlan } from '../plan/templates.mjs';
import { faces, isBoundary, openingFits } from '../plan/graph.mjs';

/** Un faux Home Assistant : retient les appels, répond ce qu'on lui dit. */
function fake(answer, { upload = { ok: true, status: 200, json: async () => ({ id: 'abc' }) } } = {}) {
  const calls = [];
  return {
    calls,
    states: {
      'ai_task.sourde': { state: 'unknown', attributes: { friendly_name: 'Sans yeux', supported_features: 1 } },
      'ai_task.vue': { state: 'unknown', attributes: { friendly_name: 'Voit', supported_features: 3 } },
      'ai_task.images': { state: 'unknown', attributes: { friendly_name: 'Dessine', supported_features: 4 } },
      'ai_task.partie': { state: 'unavailable', attributes: { friendly_name: 'Absente', supported_features: 3 } },
      'light.salon': { state: 'on', attributes: { supported_features: 3 } },
    },
    fetchWithAuth: async (url, init) => { calls.push(['upload', url, init.method, init.body.get('file').type]); return upload; },
    callWS: async (msg) => {
      calls.push([msg.type, msg]);
      if (msg.type === 'image/delete') return {};
      if (answer instanceof Error) throw answer;
      return { response: { data: answer } };
    },
  };
}
const photo = new Blob(['x'], { type: 'image/jpeg' });

test('les IA prêtes à répondre, celles qui voient d’abord', () => {
  assert.deepEqual(homeAis(fake('')).map((a) => [a.id, a.sees]), [['ai_task.vue', true], ['ai_task.sourde', false]]);
  assert.deepEqual(homeAis(null), []);
});

test('la photo est déposée, lue, puis effacée', async () => {
  const hass = fake('{"rooms":[]}'), [ai] = homeAis(hass);
  assert.equal(await askHomeAi(hass, ai, 'Lis ce plan', photo), '{"rooms":[]}');
  await new Promise((r) => setTimeout(r));
  assert.deepEqual(hass.calls.map((c) => c[0]), ['upload', 'call_service', 'image/delete']);
  assert.deepEqual(hass.calls[0].slice(1), ['/api/image/upload', 'POST', 'image/jpeg']);
  const { service_data: data, return_response: back } = hass.calls[1][1];
  assert.equal(back, true);
  assert.equal(data.entity_id, 'ai_task.vue');
  assert.deepEqual(data.attachments, [{ media_content_id: 'media-source://image_upload/abc', media_content_type: 'image/jpeg' }]);
});

test('une IA qui échoue : la photo est effacée quand même, et l’erreur est dite', async () => {
  const hass = fake(new Error('quota exceeded')), [ai] = homeAis(hass);
  await assert.rejects(askHomeAi(hass, ai, 'x', photo), (e) => e instanceof AiError && e.reason === 'refused' && /quota/.test(e.message));
  await new Promise((r) => setTimeout(r));
  assert.equal(hass.calls.at(-1)[0], 'image/delete');
  await assert.rejects(askHomeAi(fake(''), ai, 'x'), (e) => e.reason === 'empty');
  await assert.rejects(askHomeAi(fake('ok', { upload: { ok: false, status: 413 } }), ai, 'x', photo), (e) => e.reason === 'upload' && /413/.test(e.message));
});

test('sans photo, rien n’est déposé ; une réponse déjà structurée est acceptée', async () => {
  const hass = fake({ rooms: [{ name: 'Salon', box: [0, 0, 5, 4] }] }), [ai] = homeAis(hass);
  const answer = await askHomeAi(hass, ai, 'x');
  assert.equal(readBrief(answer).floors[0].rooms[0].name, 'Salon');
  assert.deepEqual(hass.calls.map((c) => c[0]), ['call_service']);
});

test('l’exemple donné à l’IA est lui-même un plan lisible', () => {
  for (const text of [askPhoto(), askWords('un studio')]) {
    const { plan, report } = planFromBrief(readBrief(text));
    assert.equal(report.rooms, 3);
    assert.ok(plan.openings.some((o) => o.kind === 'door'));
  }
  assert.match(askPhoto('Le salon fait 5 m'), /Le salon fait 5 m/);
  // Une citation ne ferme pas la nôtre.
  assert.doesNotMatch(askWords('un "petit" studio'), /"petit"/);
});

test('une correction part avec toute la maison', () => {
  const plan = templatePlan('t2'), asked = askChange(briefFromPlan(plan), 'Agrandis la cuisine');
  assert.match(asked, /Agrandis la cuisine/);
  for (const r of plan.rooms) assert.ok(asked.includes(r.name), r.name);
});

test('le croquis d’exemple donne une maison complète et à l’échelle', () => {
  const { plan, report, image } = planFromBrief(readBrief(sampleAnswer()), { aspect: 0.75 });
  assert.equal(report.scale, 'measured');
  assert.equal(report.rooms, 10);
  assert.equal(report.dropped, 0);
  assert.equal(report.added, 0, 'la lecture dit déjà tout');
  assert.ok(Math.abs(report.area - 99) < 2, `${report.area} m²`);
  assert.ok(Math.abs(image[0].width - 16) < 0.1, `feuille de ${image[0].width} m`);
  for (const o of plan.openings) assert.ok(openingFits(plan, o));
  // On peut aller partout depuis l'entrée.
  const next = new Map(plan.rooms.map((r) => [r.id, []]));
  const link = (w) => { const s = roomsBeside(plan, w); if (s.front && s.back) { next.get(s.front).push(s.back); next.get(s.back).push(s.front); } };
  for (const o of plan.openings) if (o.kind !== 'window') link(plan.walls.find((w) => w.id === o.wall));
  for (const w of plan.walls) if (isBoundary(plan, w)) link(w);
  const seen = new Set([plan.rooms[0].id]);
  for (const id of seen) next.get(id).forEach((n) => seen.add(n));
  assert.equal(seen.size, faces(plan).length);
});
