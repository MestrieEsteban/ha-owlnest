import test from 'node:test';
import assert from 'node:assert/strict';
import { Sharpness } from './sharpness.mjs';

/** Un appareil : combien de temps lui prend une image, selon sa netteté. */
function turn(s, cost, { frames = 200, want = 33, now = 0, moving = true } = {}) {
  let scale = 1, t = now;
  const seen = [];
  for (let i = 0; i < frames; i++) {
    const gap = Math.max(want, cost(scale));
    t += gap;
    scale = s.step(moving, gap, want, t);
    seen.push(scale);
  }
  return { now: t, scale, seen };
}
/** La part qui dépend du nombre de points, et celle qui n'en dépend pas. */
const device = (pixels, rest = 5) => (k) => rest + pixels * k * k;

test('un appareil qui suit garde toute sa netteté', () => {
  assert.deepEqual([...new Set(turn(new Sharpness(), device(20)).seen)], [1]);
});

test('une tablette qui peine s’allège juste ce qu’il faut, puis redevient nette à l’arrêt', () => {
  const s = new Sharpness(), slow = turn(s, device(70));
  assert.ok(slow.scale < 1 && slow.scale >= 0.5, `échelle ${slow.scale}`);
  assert.ok(5 + 70 * slow.scale ** 2 < 33 * 1.45, 'le rythme est redevenu bon');
  // Très vite : moins d'une demi-seconde de saccades.
  assert.ok(slow.seen.indexOf(slow.scale) < 30);
  // Une pause entre deux gestes ne fait pas clignoter ; un arrêt rend l'image nette.
  assert.equal(s.step(false, 33, 33, slow.now + 100), slow.scale);
  assert.equal(s.step(false, 33, 33, slow.now + 400), 1);
  // Le geste suivant repart avec ce qu'on a appris.
  assert.equal(s.step(true, 33, 33, slow.now + 5000), slow.scale);
});

test('si la netteté n’y est pour rien, on la rend et on n’y revient pas', () => {
  const s = new Sharpness(), cpu = turn(s, () => 80, { frames: 300 });
  assert.equal(cpu.scale, 1);
  const cut = cpu.seen.filter((v) => v < 1).length;
  assert.ok(cut > 0 && cut <= 10, `${cut} images moins nettes, le temps d’essayer`);
  assert.deepEqual([...new Set(turn(s, () => 80, { now: cpu.now }).seen)], [1]);
  s.reset();
  assert.ok(turn(s, device(70), { now: 1e6 }).scale < 1, 'd’autres réglages : on remesure');
});

test('un accroc isolé ne compte pas', () => {
  const s = new Sharpness();
  let i = 0;
  assert.deepEqual([...new Set(turn(s, () => (i++ % 9 === 0 ? 900 : 10)).seen)], [1]);
  i = 0;
  assert.deepEqual([...new Set(turn(s, () => (i++ % 9 === 0 ? 120 : 10)).seen)], [1], 'une image lente de temps en temps non plus');
  assert.deepEqual([...new Set(turn(s, () => Infinity).seen)], [1], 'une image à ne pas compter non plus');
});

test('de temps en temps, un cran plus net est retenté', () => {
  const s = new Sharpness(), slow = turn(s, device(70));
  // La scène s'est allégée (une lampe éteinte) : une minute après, on remonte.
  const later = turn(s, device(10), { now: slow.now + 61_000, frames: 40 });
  assert.ok(later.scale > slow.scale, `${slow.scale} puis ${later.scale}`);
});
