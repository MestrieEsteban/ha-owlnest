import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fitBox, turnRadius } from './framing.mjs';

const box = new THREE.Box3(new THREE.Vector3(-3, -0.2, -9), new THREE.Vector3(11, 5.4, 2));
const up = new THREE.Vector3(0, 1, 0);

/** Les huit coins, projetés dans l'image : −1 à 1 d'un bord à l'autre. */
function seen(aspect, fov, dir) {
  const v = Math.tan((fov * Math.PI) / 360), { pos } = fitBox(box, dir, up, v * aspect, v);
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.1, 500);
  cam.position.copy(pos);
  cam.lookAt(pos.clone().sub(dir));
  cam.updateMatrixWorld();
  const all = [];
  for (let i = 0; i < 8; i++) all.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam));
  return { x: [Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x))], y: [Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.y))] };
}

test('toute la maison tient dans l’image, et la remplit, quelle que soit la forme de la carte', () => {
  for (const aspect of [0.45, 0.75, 1, 1.6, 3.2]) for (const az of [0, 25, 140]) {
    const a = (az * Math.PI) / 180, dir = new THREE.Vector3(Math.sin(a) * 0.64, 0.77, Math.cos(a) * 0.64);
    const { x, y } = seen(aspect, 45, dir);
    for (const v of [...x, ...y]) assert.ok(Math.abs(v) <= 1 + 1e-6, `${aspect} ${az} ${v}`);
    assert.ok(Math.abs(Math.max(x[1] - x[0], y[1] - y[0]) - 2) < 1e-6, 'un des deux sens va d’un bord à l’autre');
    // Dans l'autre sens, elle est au milieu.
    assert.ok(Math.abs(x[0] + x[1]) < 0.12 && Math.abs(y[0] + y[1]) < 0.12, `${x} ${y}`);
  }
});

test('on tourne autour de la maison sans qu’un coin sorte de l’image', () => {
  for (const aspect of [0.5, 1.6]) {
    const fov = 45, v = Math.tan((fov * Math.PI) / 360), from = (a) => new THREE.Vector3(Math.sin(a) * 0.8, 0.6, Math.cos(a) * 0.8);
    const far = turnRadius(box, from, up, v * aspect, v), centre = box.getCenter(new THREE.Vector3());
    let widest = 0;
    for (let k = 0; k < 24; k++) {
      const cam = new THREE.PerspectiveCamera(fov, aspect, 0.1, 500);
      cam.position.copy(centre).addScaledVector(from((k * Math.PI) / 12).normalize(), far);
      cam.lookAt(centre);
      cam.updateMatrixWorld();
      for (let i = 0; i < 8; i++) { const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam); widest = Math.max(widest, Math.abs(p.x), Math.abs(p.y)); }
    }
    assert.ok(widest <= 1 + 1e-6 && widest > 0.99, `${widest}`);
  }
});
