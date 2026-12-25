import test from 'node:test';
import assert from 'node:assert/strict';
import { skyMix, skyHorizon, skyUnder, skyLook, SkyDome, SkyStars } from './sky-paint.mjs';
import * as THREE from 'three';

const LOOKS = ['clear', 'clouds', 'overcast', 'mist', 'studio'];

test('jour, crépuscule et nuit se partagent le ciel, sans rien laisser', () => {
  for (let el = -90; el <= 90; el += 0.5) {
    const m = skyMix(el);
    assert.ok(Math.abs(m.day + m.dusk + m.night - 1) < 1e-9, `${el}`);
    assert.ok(m.day >= 0 && m.dusk >= 0 && m.night >= 0, `${el}`);
  }
  assert.deepEqual(skyMix(40), { day: 1, dusk: 0, night: 0 });
  assert.deepEqual(skyMix(-14), { day: 0, dusk: 0, night: 1 });
  assert.equal(skyMix(1).dusk, 1);
});

test('aucun ciel ne change d’un coup : ni l’horizon, ni la brume', () => {
  for (const look of LOOKS) {
    for (const [name, at] of [['brume', (e) => skyHorizon(look, e)], ['dessous', (e) => skyUnder(look, e)]]) {
      let last = at(-20);
      for (let el = -19.75; el <= 30; el += 0.25) {
        const now = at(el), step = Math.max(Math.abs(now.r - last.r), Math.abs(now.g - last.g), Math.abs(now.b - last.b));
        assert.ok(step < 0.03, `${look}, ${name}, ${el}° : ${step.toFixed(3)}`);
        last = now;
      }
    }
  }
});

test('en plein jour, la brume a exactement la couleur peinte à l’horizon', () => {
  assert.equal(skyHorizon('clear', 40).getHexString(), 'b4d6f3');
  assert.equal(skyHorizon('overcast', 40).getHexString(), 'c6ccd3');
  assert.equal(skyHorizon('mist', 40).getHexString(), 'c6ccd2');
});

test('le ciel automatique suit la météo', () => {
  assert.equal(skyLook('auto', 'sunny'), 'clear');
  assert.equal(skyLook('auto', 'partlycloudy'), 'clouds');
  assert.equal(skyLook('auto', 'rainy'), 'overcast');
  assert.equal(skyLook('auto', 'fog'), 'mist');
  assert.equal(skyLook('clear', 'fog'), 'clear');
  assert.equal(skyLook('studio', 'rainy'), 'studio');
});

test('la lune est éclairée du côté du soleil, et pleine quand elle lui fait face', () => {
  const dome = new SkyDome(), u = dome.mesh.material.uniforms;
  const show = (sun, moon) => { dome.set({ look: 'clear', elevation: -12, sun: new THREE.Vector3(...sun).normalize(), moon: new THREE.Vector3(...moon).normalize() }); return u.uMoonSun.value; };
  // Le soleil derrière nous, la lune devant : toute la face est éclairée.
  assert.ok(show([0, -0.4, 1], [0, 0.4, -1]).z > 0.99);
  // Du même côté : nouvelle lune, on ne voit que la face sombre.
  assert.ok(show([0, 0.2, -1], [0, 0.25, -1]).z < -0.9);
  // Le soleil à droite de la lune, quand on la regarde : le bord droit brille.
  assert.ok(show([1, 0, 0], [0, 0.3, -1]).x > 0.9);
  assert.ok(u.uMoonShow.value > 0.9);
  // Couverte ou couchée, elle ne se voit pas.
  dome.set({ look: 'overcast', elevation: -12, sun: new THREE.Vector3(0, -1, 0), moon: new THREE.Vector3(0, 1, 0) });
  assert.equal(u.uMoonShow.value, 0);
  dome.set({ look: 'clear', elevation: -12, sun: new THREE.Vector3(0, -1, 0), moon: new THREE.Vector3(0.8, -0.6, 0) });
  assert.equal(u.uMoonShow.value, 0);
});

test('des étoiles la nuit seulement, et jamais sous les nuages', () => {
  const stars = new SkyStars(), at = (look, elevation) => { stars.set({ look, elevation, sun: new THREE.Vector3(0, -1, 0), moon: null }); return stars.mesh.visible; };
  assert.equal(at('clear', -12), true);
  assert.equal(at('clear', 5), false);
  assert.equal(at('overcast', -12), false);
  assert.equal(at('mist', -12), false);
  assert.equal(at('studio', -12), false);
});
