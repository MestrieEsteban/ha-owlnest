/**
 * card/framing.ts — placer la caméra pour que la maison remplisse la carte sans
 * jamais en sortir, sur un téléphone tenu droit comme sur une tablette couchée.
 */
import * as THREE from 'three';

/**
 * D'où regarder une boîte, dans la direction `dir` (de la maison vers la
 * caméra), pour que ses huit coins touchent juste les bords. `across` et `tall`
 * sont les demi-angles de l'image, en tangentes.
 */
export function fitBox(box: THREE.Box3, dir: THREE.Vector3, up: THREE.Vector3, across: number, tall: number): { pos: THREE.Vector3; dist: number } {
  const z = dir.clone().normalize(), x = new THREE.Vector3().crossVectors(up, z).normalize(), y = new THREE.Vector3().crossVectors(z, x);
  const centre = box.getCenter(new THREE.Vector3()), p = new THREE.Vector3();
  let left = -Infinity, right = -Infinity, low = -Infinity, high = -Infinity;
  for (let i = 0; i < 8; i++) {
    p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre);
    const a = p.dot(x), b = p.dot(y), c = p.dot(z);
    right = Math.max(right, a + across * c);
    left = Math.max(left, -a + across * c);
    high = Math.max(high, b + tall * c);
    low = Math.max(low, -b + tall * c);
  }
  const dist = Math.max((left + right) / (2 * across), (low + high) / (2 * tall));
  return { pos: centre.addScaledVector(x, (right - left) / 2).addScaledVector(y, (high - low) / 2).addScaledVector(z, dist), dist };
}

/**
 * À quelle distance tourner autour d'une boîte, en visant son centre, pour
 * qu'aucun coin ne sorte jamais de l'image. `from` donne la direction d'un angle.
 */
export function turnRadius(box: THREE.Box3, from: (angle: number) => THREE.Vector3, up: THREE.Vector3, across: number, tall: number): number {
  const centre = box.getCenter(new THREE.Vector3()), p = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3();
  let far = 0;
  for (let k = 0; k < 24; k++) {
    const z = from((k * Math.PI) / 12).normalize();
    x.crossVectors(up, z).normalize();
    y.crossVectors(z, x);
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre);
      far = Math.max(far, p.dot(z) + Math.abs(p.dot(x)) / across, p.dot(z) + Math.abs(p.dot(y)) / tall);
    }
  }
  return far;
}
