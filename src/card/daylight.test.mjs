import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clarity, daylightAt, ease, goldAt, moonlight, onClouds, veiled } from './daylight.mjs';

const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/** Ce que reçoit un sol à plat, et un mur face au soleil. */
const floor = (h, real) => { const d = daylightAt(h, real); return d.sky * lum(d.tint) + Math.max(0, d.sun * lum(d.beam) * Math.sin((h * Math.PI) / 180)); };
const wall = (h, real) => { const d = daylightAt(h, real); return (d.sky * lum(d.tint)) / 2 + d.sun * lum(d.beam) * Math.cos((h * Math.PI) / 180); };

for (const [name, real] of [['flatteur', false], ['réaliste', true]]) {
  test(`${name} : la lumière monte avec le soleil, sans marche`, () => {
    let before = floor(-20, real);
    for (let h = -20; h <= 80; h += 0.25) {
      const now = floor(h, real);
      assert.ok(Math.abs(now - before) < 0.03, `${h}° : ${before.toFixed(3)} puis ${now.toFixed(3)}`);
      // Aucun creux non plus au crépuscule : il était plus sombre que la nuit.
      assert.ok(now >= before - 1e-6, `${h}° : plus sombre qu’avant`);
      before = now;
    }
    assert.ok(floor(60, real) > floor(20, real) && floor(20, real) > floor(5, real));
  });

  test(`${name} : la nuit reste lisible, et bleue`, () => {
    const night = daylightAt(-30, real);
    assert.equal(night.sun, 0);
    assert.ok(night.sky >= 0.8 && night.tint.b > night.tint.r);
    assert.deepEqual(daylightAt(-8, real).sky, night.sky);
  });

  test(`${name} : à l’heure dorée, un mur au soleil brille plus que le sol, et sa lumière est chaude`, () => {
    for (const h of [5, 8, 12]) assert.ok(wall(h, real) > floor(h, real), `${h}°`);
    const low = daylightAt(6, real).beam, high = daylightAt(60, real).beam;
    assert.ok(low.b / low.r < 0.5 && high.b / high.r > 0.5 && low.b / low.r < high.b / high.r);
    assert.equal(daylightAt(0, real).sun, 0, 'à l’horizon, il n’éclaire plus');
  });
}

/** Ce que reçoit un sol à plat par ce temps-là, avec les réglages d'origine. */
const under = (weather, h, real) => { const d = daylightAt(h, real), v = veiled(weather, d.sky * 0.7, d.sun * 0.8, onClouds(h)); return v.sky + v.sun * Math.max(0, Math.sin((h * Math.PI) / 180)); };

test('un jour gris reste un jour, dans les deux modes', () => {
  for (const real of [false, true]) for (const h of [1, 4, 8, 12, 19, 35, 60]) {
    const clear = under('none', h, real), says = (w) => `${w}, ${h}°, ${real ? 'réaliste' : 'flatteur'}`;
    for (const w of ['cloudy', 'fog']) assert.ok(under(w, h, real) > 0.55 * clear, says(w));
    for (const w of ['snow', 'rain', 'snow-rain']) assert.ok(under(w, h, real) > 0.48 * clear, says(w));
    for (const w of ['cloudy', 'fog', 'snow', 'rain', 'rain-heavy', 'hail', 'rain-storm']) assert.ok(under(w, h, real) < clear, says(w));
    // Plus il pleut, plus il fait sombre.
    const [cloud, rain, heavy, storm] = ['cloudy', 'rain', 'rain-heavy', 'rain-storm'].map((w) => under(w, h, real));
    assert.ok(cloud > rain && rain > heavy && heavy > storm, `${h}°`);
  }
});

test('par ciel dégagé la lumière ne change pas, et les nuages n’éclairent pas la nuit', () => {
  assert.deepEqual(veiled('none', 0.7, 0.8), { sky: 0.7, sun: 0.8, cover: 0 });
  assert.equal(onClouds(-5), 0);
  for (const w of ['cloudy', 'fog', 'rain', 'snow', 'wind']) assert.ok(veiled(w, 1, 0.42, onClouds(-20)).sky < 1, w);
});

test('la lune prend le relais une fois la nuit tombée, selon sa phase et sa hauteur', () => {
  assert.equal(moonlight(30, 40, 1), 0, 'de jour, elle n’éclaire pas');
  assert.equal(moonlight(-20, -5, 1), 0, 'couchée non plus');
  assert.ok(moonlight(-20, 40, 1) > 2 * moonlight(-20, 40, 0.5) && moonlight(-20, 40, 0.5) > 0);
});

test('le vert de l’herbe suit le soleil sans à-coup, et s’efface la nuit et l’été', () => {
  assert.equal(goldAt(-5), 0);
  assert.equal(goldAt(50), 0);
  assert.equal(goldAt(3.5), 1);
  for (let h = 4; h <= 45; h += 0.5) assert.ok(goldAt(h) <= goldAt(h - 0.5) + 1e-9 && goldAt(h - 0.5) - goldAt(h) < 0.06, `${h}°`);
});

test('la clarté du dehors, de la nuit au plein jour', () => {
  assert.equal(clarity(-10), 0);
  assert.equal(clarity(20), 1);
  assert.ok(clarity(0) > 0.2 && clarity(0) < 0.6);
  assert.equal(ease(0, 4, 2), 0.5);
});
