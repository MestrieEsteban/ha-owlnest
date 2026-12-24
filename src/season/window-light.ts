/**
 * season/window-light.ts — la nuit, une fenêtre éclairée pose sa lumière sur
 * le jardin. Une nappe dessinée par terre, pas une lampe de plus : elle ne
 * coûte qu'un appel de dessin pour toute la maison.
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { add, mul, norm, perp, pointInPolygon, sub, type Pt } from '../plan/geometry';
import { faces, openingFits, thicknessOf, wallEnds } from '../plan/graph';
import type { OutdoorLook } from './look';

/** Les nappes sous ces ouvertures, au rez-de-chaussée, là où elles donnent dehors. */
export function windowPools(doc: PlanDoc, lit: Set<string>, y = -0.02): THREE.BufferGeometry | null {
  const rooms = faces(doc).map((f) => f.poly), inside = (p: Pt) => rooms.some((r) => pointInPolygon(p, r));
  const pos: number[] = [], spot: number[] = [], index: number[] = [];
  for (const o of doc.openings) {
    const w = doc.walls.find((x) => x.id === o.wall);
    if (!lit.has(o.id) || !w || !openingFits(doc, o)) continue;
    const [a, b] = wallEnds(doc, w), dir = norm(sub(b, a)), n = perp(dir), half = thicknessOf(doc, w) / 2, mid = add(a, mul(dir, o.offset));
    const out = [1, -1].find((s) => !inside(add(mid, mul(n, s * (half + 0.15)))));
    if (!out) continue;
    const near = half + 0.02 + o.sill * 0.35, far = half + 1 + (o.sill + o.height) * 1.15;
    const at = (d: number, side: number) => add(add(mid, mul(n, out * d)), mul(dir, side));
    // La nappe s'arrête avant une autre aile de la maison.
    let reach = near;
    while (reach < far && !inside(at(reach + 0.2, 0))) reach += 0.2;
    if (reach - near < 0.4) continue;
    const wide = (d: number) => (o.width / 2) * (1.05 + 0.75 * ((d - near) / (far - near)));
    const at0 = pos.length / 3;
    // L'écart au milieu et la largeur voyagent à part, le shader les divise : sur un trapèze, leur rapport direct se tord.
    for (const d of [near, reach]) for (const s of [-1, 1]) { const w = wide(d), p = at(d, s * w * 1.25); pos.push(p.x, y, p.y); spot.push(s * w * 1.25, (d - near) / (far - near), w); }
    index.push(at0, at0 + 1, at0 + 3, at0, at0 + 3, at0 + 2);
  }
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('spot', new THREE.Float32BufferAttribute(spot, 3));
  g.setIndex(index);
  return g;
}

/** Discrète sur l'herbe, franche sur la neige. */
export function poolMaterial(look: OutdoorLook): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { owlSnow: look.snow },
    vertexShader: 'attribute vec3 spot; varying vec3 vSpot; void main() { vSpot = spot; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
uniform float owlSnow;
varying vec3 vSpot;
void main() {
  vec2 vAt = vec2(vSpot.x / vSpot.z, vSpot.y);
  float soft = 0.1 + vAt.y * 0.3, side = 1.0 - smoothstep(1.0 - soft, 1.0 + soft * 0.8, abs(vAt.x));
  float along = smoothstep(-0.02, 0.06, vAt.y) * pow(1.0 - clamp(vAt.y, 0.0, 1.0), 1.4);
  // L'ombre du montant, qui se perd en s'éloignant.
  float bar = 1.0 - (1.0 - smoothstep(0.03, 0.07 + vAt.y * 0.12, abs(vAt.x))) * (1.0 - vAt.y) * 0.45;
  gl_FragColor = vec4(vec3(1.0, 0.72, 0.4) * side * along * bar * mix(0.3, 0.75, owlSnow), 1.0);
}`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
}
