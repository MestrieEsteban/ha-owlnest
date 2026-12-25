import test from 'node:test';
import assert from 'node:assert/strict';
import { sunAt, moonAt, towards } from './sun.mjs';

const PARIS = [48.86, 2.35];
const at = (s) => Date.parse(s);
const angle = (a, b) => { const p = towards(a), q = towards(b); return (Math.acos(Math.min(1, Math.max(-1, p.x * q.x + p.y * q.y + p.z * q.z))) * 180) / Math.PI; };

test('le soleil de Paris, un midi de juin et un matin de décembre', () => {
  const noon = sunAt(at('2026-06-21T11:53:00Z'), ...PARIS);
  assert.ok(Math.abs(noon.elevation - 64.6) < 0.3, `${noon.elevation}`);
  assert.ok(Math.abs(noon.azimuth - 180) < 2, `${noon.azimuth}`);
  // Lever à 8 h 44 le 25 décembre : il touche l’horizon, au sud-est.
  const rise = sunAt(at('2026-12-25T07:44:00Z'), ...PARIS);
  assert.ok(Math.abs(rise.elevation) < 1, `${rise.elevation}`);
  assert.ok(rise.azimuth > 120 && rise.azimuth < 132, `${rise.azimuth}`);
});

test('la lune : devant le soleil à l’éclipse du 12 août 2026, en face de lui à la pleine lune du 24 décembre', () => {
  const eclipse = at('2026-08-12T17:46:00Z');
  assert.ok(angle(sunAt(eclipse, 43, -4), moonAt(eclipse, 43, -4)) < 3);
  const full = at('2026-12-24T01:28:00Z');
  assert.ok(angle(sunAt(full, ...PARIS), moonAt(full, ...PARIS)) > 172);
  // Une pleine lune d’hiver passe très haut au milieu de la nuit.
  assert.ok(moonAt(at('2026-12-24T00:00:00Z'), ...PARIS).elevation > 60);
});

test('le plan se lit comme une carte : l’est à droite, le sud en bas', () => {
  const side = (azimuth, facing) => { const v = towards({ elevation: 0, azimuth }, facing); return [Math.round(v.x), Math.round(v.z)]; };
  assert.deepEqual(side(90), [1, -0]);
  assert.deepEqual(side(180), [0, 1]);
  assert.deepEqual(side(270), [-1, 0]);
  assert.deepEqual(side(0), [0, -1]);
  // Le haut du plan regarde l’est : le soleil levant vient d’en haut, celui de midi de la droite.
  assert.deepEqual(side(90, 90), [0, -1]);
  assert.deepEqual(side(180, 90), [1, -0]);
});

test('le soleil tourne dans le sens d’une montre, vu de dessus', () => {
  const day = at('2026-12-25T00:00:00Z');
  let last = null;
  for (let h = 9; h <= 15; h++) {
    const v = towards(sunAt(day + h * 3600_000, ...PARIS)), turn = Math.atan2(v.z, v.x);
    if (last !== null) assert.ok(turn > last, `${h} h`);
    last = turn;
  }
});
