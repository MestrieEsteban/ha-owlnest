import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LampStage, pending } from './lamp-stage.mjs';

/** Une carte factice : les shaders d'un nombre de lumières donné se compilent en `delay` tours. */
function fake({ delay = 3, parallel = true } = {}) {
  const h = {
    extra: [], known: new Set(['']), jobs: [], queue: [], changes: 0, compiled: 0,
    lamps: [],
    add: (l) => h.extra.push(l),
    remove: (l) => h.extra.splice(h.extra.indexOf(l), 1),
    changed: () => h.changes++,
    later: (f) => { h.queue.push(f); return () => { h.queue = h.queue.filter((g) => g !== f); }; },
    /** Les lumières qu'une image verrait, par sorte. */
    seen: () => [...h.lamps, ...h.extra].filter((l) => l.visible).map((l) => l.type[0] + (l.castShadow ? '+' : '')).sort().join(''),
    compile: () => {
      h.compiled++;
      const key = h.seen();
      if (h.known.has(key)) return [];
      const job = { left: parallel ? delay : 0, isReady: () => { if (job.left > 0) return false; h.known.add(key); return true; } };
      h.known.add(key);
      return job.left ? [job] : [];
    },
    tick: () => { for (const j of h.jobs) j.left--; const q = h.queue; h.queue = []; q.forEach((f) => f()); },
  };
  const compile = h.compile;
  h.compile = () => { const j = compile(); h.jobs.push(...j); return j; };
  return h;
}
const point = (real = true) => { const l = new THREE.PointLight(0xffffff, 1, 8); l.castShadow = true; l.visible = false; l.userData.owlnestReal = real; return l; };
const spot = () => { const l = new THREE.SpotLight(0xffffff, 1, 8); l.castShadow = true; l.visible = false; l.userData.owlnestReal = true; return l; };
const show = (h, s, lamps) => { h.lamps = lamps; s.update(lamps); };

test('les lampes attendent leurs shaders, puis s’allument ensemble', () => {
  const h = fake(), s = new LampStage(h);
  show(h, s, [point(), point(), point(false)]);
  assert.equal(h.seen(), '', 'rien ne change à l’écran pendant la préparation');
  assert.equal(s.settled, false);
  h.tick(); h.tick(); h.tick();
  assert.equal(h.seen(), '');
  h.tick(); h.tick();
  assert.equal(h.seen(), 'P+P+');
  assert.equal(h.changes, 1);
  assert.equal(s.settled, true);
  // Une fois à l'écran, plus rien ne se recompile.
  const n = h.compiled;
  show(h, s, [point(), point()]);
  assert.equal(h.seen(), 'P+P+', 'des lampes reconstruites reprennent la place des anciennes');
  assert.equal(h.compiled, n);
});

test('une lampe de plus attend, une lampe de moins laisse une place noire', () => {
  const h = fake(), s = new LampStage(h);
  const a = point(), b = point();
  show(h, s, [a, b]);
  for (let i = 0; i < 6; i++) h.tick();
  const c = spot();
  show(h, s, [a, b, c]);
  assert.equal(h.seen(), 'P+P+');
  assert.equal(c.visible, false);
  for (let i = 0; i < 6; i++) h.tick();
  assert.equal(h.seen(), 'P+P+S+');
  assert.equal(h.extra.length, 0);
  // On retire une lampe : le nombre reste, le temps de préparer.
  show(h, s, [a, c]);
  assert.equal(h.seen(), 'P+P+S+');
  assert.equal(h.extra.length, 1);
  assert.equal(h.extra[0].intensity, 0);
  assert.equal(h.extra[0].shadow.needsUpdate, false);
  for (let i = 0; i < 6; i++) h.tick();
  assert.equal(h.seen(), 'P+S+');
  assert.equal(h.extra.length, 0, 'la lumière factice est repartie');
});

test('pendant la construction : on prépare, on ne bascule pas', () => {
  const h = fake(), s = new LampStage(h);
  s.hold = true;
  show(h, s, [point()]);
  for (let i = 0; i < 8; i++) h.tick();
  assert.equal(h.seen(), '');
  assert.equal(h.changes, 0);
  s.hold = false;
  assert.equal(h.seen(), 'P+', 'tout était prêt : la bascule est immédiate');
  assert.equal(h.changes, 1);
});

test('sans compilation en arrière-plan, la bascule est immédiate', () => {
  const h = fake({ parallel: false }), s = new LampStage(h);
  show(h, s, [point(), point()]);
  h.tick();
  assert.equal(h.seen(), 'P+P+');
  assert.equal(h.queue.length, 0);
});

test('une carte graphique muette ne laisse pas la maison dans le noir', () => {
  const h = fake({ delay: 1e9 }), s = new LampStage(h);
  show(h, s, [point()]);
  for (let i = 0; i < 240; i++) h.tick();
  assert.equal(h.seen(), '');
  for (let i = 0; i < 20; i++) h.tick();
  assert.equal(h.seen(), 'P+');
  assert.equal(s.settled, true);
  assert.equal(h.queue.length, 0);
});

test('un changement en pleine préparation repart de la dernière demande', () => {
  const h = fake(), s = new LampStage(h);
  show(h, s, [point()]);
  h.tick();
  show(h, s, [point(), point(), point()]);
  for (let i = 0; i < 8; i++) h.tick();
  assert.equal(h.seen(), 'P+P+P+');
  assert.equal(h.changes, 1);
  show(h, s, [point()]);
  s.dispose();
  assert.equal(h.extra.length, 0);
  assert.equal(h.queue.length, 0);
});

test('un shader jeté en route ne fait attendre personne', () => {
  const shader = () => { const s = { program: {}, ready: false, asked: 0, isReady: () => { s.asked++; return s.ready; } }; return s; };
  const a = shader(), b = shader(), old = { ...shader(), program: undefined };
  const waiting = pending([a, b, old]);
  assert.equal(waiting.length, 2);
  // La maison change : three.js jette `a`, qui ne sera plus jamais prêt.
  a.program = undefined; b.ready = true; a.asked = 0;
  assert.ok(waiting.every((w) => w.isReady()));
  assert.equal(a.asked, 0, 'on ne l’interroge même plus');
});
