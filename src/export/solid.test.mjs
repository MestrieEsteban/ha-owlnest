import test from 'node:test';
import assert from 'node:assert/strict';
import { leaks, weld } from './solid.mjs';

const box = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
/** Le volume lu sur la peau seule : juste s'il n'y a ni trou, ni face à l'envers, ni face en trop. */
const skin = (t) => { let v = 0; for (let i = 0; i < t.length; i += 9) v += (t[i] * (t[i + 4] * t[i + 8] - t[i + 5] * t[i + 7]) - t[i + 1] * (t[i + 3] * t[i + 8] - t[i + 5] * t[i + 6]) + t[i + 2] * (t[i + 3] * t[i + 7] - t[i + 4] * t[i + 6])) / 6; return v; };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const sound = (s, volume, e) => { assert.equal(leaks(s.tris), 0); near(skin(s.tris), s.volume, 1e-6); near(s.volume, volume, e); };

test('un pavé : douze triangles, fermé', () => {
  const s = weld([{ poly: box(0, 0, 2, 1), z0: 0, z1: 3 }]);
  assert.equal(s.tris.length / 9, 12);
  sound(s, 6);
});

test('deux pavés qui se croisent, se touchent ou se recouvrent ne font qu’un', () => {
  sound(weld([{ poly: box(0, 0, 4, 1), z0: 0, z1: 1 }, { poly: box(1, -2, 2, 3), z0: 0, z1: 1 }]), 4 + 5 - 1);
  sound(weld([{ poly: box(0, 0, 1, 1), z0: 0, z1: 1 }, { poly: box(1, 0, 2, 1), z0: 0, z1: 2 }]), 3);
  sound(weld([{ poly: box(0, 0, 1, 1), z0: 0, z1: 1 }, { poly: box(0, 0, 1, 1), z0: 0, z1: 1 }]), 1);
  // Un jeu plus fin que la grille ne laisse pas de fente.
  sound(weld([{ poly: box(0, 0, 1, 1), z0: 0, z1: 1 }, { poly: box(1.00003, 0, 2, 1), z0: 0, z1: 1 }]), 2, 1e-4);
});

test('une porte dans un mur, une marche posée au milieu d’une dalle, un trou dans la dalle', () => {
  const wall = [{ poly: box(0, 0, 1, 0.2), z0: 0, z1: 2.5 }, { poly: box(1, 0, 1.9, 0.2), z0: 2.1, z1: 2.5 }, { poly: box(1.9, 0, 4, 0.2), z0: 0, z1: 2.5 }];
  sound(weld(wall), (4 * 2.5 - 0.9 * 2.1) * 0.2);
  const slab = { poly: box(-2, -2, 6, 6), z0: -0.2, z1: 0 };
  sound(weld([slab, ...wall, { poly: box(3, 3, 4, 4), z0: 0, z1: 0.4 }]), 64 * 0.2 + (10 - 1.89) * 0.2 + 0.4);
  sound(weld([slab, { poly: box(0, 0, 1, 1), z0: 0, z1: 1 }], [{ poly: box(3, 3, 4, 5), z0: -1, z1: 1 }]), 62 * 0.2 + 1);
});

test('des formes tournées, au hasard : toujours fermé', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let round = 0; round < 25; round++) {
    const slabs = Array.from({ length: 3 + Math.floor(rnd() * 14) }, () => {
      const cx = rnd() * 6, cy = rnd() * 6, w = 0.1 + rnd() * 3, d = 0.05 + rnd(), a = rnd() * 7, z0 = Math.floor(rnd() * 3) * 0.5;
      return { poly: [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, y]) => ({ x: cx + x * Math.cos(a) - y * Math.sin(a), y: cy + x * Math.sin(a) + y * Math.cos(a) })), z0, z1: z0 + 0.5 + Math.floor(rnd() * 3) * 0.5 };
    });
    const s = weld(slabs, round % 3 ? [] : [{ poly: box(2, 2, 3, 4), z0: 0.5, z1: 1 }]);
    assert.equal(leaks(s.tris), 0, `tour ${round}`);
    near(skin(s.tris), s.volume, 1e-3);
  }
});

test('rien à fondre', () => { assert.equal(weld([]).tris.length, 0); assert.equal(weld([{ poly: box(0, 0, 1, 1), z0: 1, z1: 1 }]).tris.length, 0); });
