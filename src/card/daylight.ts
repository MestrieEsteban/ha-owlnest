/**
 * La lumière du jour selon la hauteur du soleil : celle du ciel, qui éclaire
 * tout, et celle du soleil lui-même.
 *
 * Un soleil bas traverse plus d'air : il est plus chaud et plus faible, mais il
 * frappe les murs de face et allonge les ombres. L'hiver, il reste bas toute la
 * journée, et cette lumière-là compte autant que celle de midi. Le soir passe de
 * l'or au bleu peu à peu, sans marche.
 */
import * as THREE from 'three';

export interface Daylight {
  /** La force du ciel, à multiplier par le réglage. */
  sky: number;
  tint: THREE.Color;
  ground: THREE.Color;
  /** La force du soleil, à multiplier par le réglage. */
  sun: number;
  beam: THREE.Color;
}

/** Hauteur, ciel, sa couleur, celle du sol, soleil, sa couleur. */
type Row = [number, number, number, number, number, number];

/** Flatteur : un ciel généreux, des ombres douces. */
const SHOWCASE: Row[] = [
  [-8, 1.1, 0x5a6f9e, 0x1c2740, 0, 0xff8a3c],
  [-4, 0.82, 0x7a80a8, 0x191f36, 0, 0xff8a3c],
  [0, 0.56, 0xd6ab9d, 0x171a2c, 0, 0xff8a3c],
  [3, 0.58, 0xe8c3a8, 0x181a2c, 0.42, 0xff9a50],
  [7, 0.66, 0xf4dac2, 0x1a1a2e, 0.68, 0xffb469],
  [12, 0.78, 0xf9e6d2, 0x1a1a2e, 0.76, 0xffcd8f],
  [20, 0.92, 0xfdf0dd, 0x1a1a2e, 0.8, 0xffe2b4],
  [32, 1, 0xfff4e0, 0x1a1a2e, 0.82, 0xfff0cc],
  [60, 1, 0xfff4e0, 0x1a1a2e, 1, 0xfff4c2],
];
/** Réaliste : moins de ciel, des ombres franches. La nuit reste lisible : un tableau de bord se regarde aussi le soir. */
const REALISTIC: Row[] = [
  [-8, 0.85, 0x5a6f9e, 0x1c2740, 0, 0xff8a3c],
  [-4, 0.6, 0x74799f, 0x191f36, 0, 0xff8a3c],
  [0, 0.36, 0xc99f90, 0x171a2c, 0, 0xff8a3c],
  [3, 0.36, 0xdcb698, 0x181a2c, 0.3, 0xff9a50],
  [7, 0.4, 0xe6caaf, 0x1a1a2e, 0.55, 0xffb469],
  [12, 0.48, 0xebd8c3, 0x1a1a2e, 0.68, 0xffcd8f],
  [20, 0.6, 0xeee2d2, 0x1a1a2e, 0.76, 0xffe2b8],
  [32, 0.65, 0xf0ebe1, 0x1a1a2e, 0.84, 0xfff0d8],
  [50, 0.65, 0xf0ece4, 0x1a1a2e, 1, 0xfff0d8],
];

/** Une rampe douce, de 0 à 1. */
export const ease = (from: number, to: number, x: number): number => { const k = Math.min(1, Math.max(0, (x - from) / (to - from))); return k * k * (3 - 2 * k); };

export function daylightAt(elevation: number, realistic = false): Daylight {
  const rows = realistic ? REALISTIC : SHOWCASE, h = Math.min(rows[rows.length - 1][0], Math.max(rows[0][0], elevation));
  let i = 0;
  while (i < rows.length - 2 && h > rows[i + 1][0]) i++;
  const a = rows[i], b = rows[i + 1], k = (h - a[0]) / (b[0] - a[0]), num = (j: 1 | 4) => a[j] + (b[j] - a[j]) * k, ink = (j: 2 | 3 | 5) => new THREE.Color(a[j]).lerp(new THREE.Color(b[j]), k);
  return { sky: num(1), tint: ink(2), ground: ink(3), sun: num(4), beam: ink(5) };
}

/** La clarté du dehors : 0 la nuit, 1 en plein jour. */
export const clarity = (elevation: number): number => ease(-7, 10, elevation);
