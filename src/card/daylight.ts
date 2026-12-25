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
  [-8, 1.55, 0x5a6f9e, 0x2c3b60, 0, 0xff8a3c],
  [-4, 1.5, 0x7c84b4, 0x2a3156, 0, 0xff8a3c],
  [0, 1.28, 0xb4aac6, 0x272846, 0, 0xff9a50],
  [3, 1.08, 0xcfc2ca, 0x20223a, 0.62, 0xffab64],
  [7, 0.96, 0xe4d8d2, 0x1c1d32, 0.9, 0xffc07d],
  [12, 0.92, 0xf2e6da, 0x1a1a2e, 0.92, 0xffd49c],
  [20, 0.96, 0xfaf0e0, 0x1a1a2e, 0.86, 0xffe4b8],
  [32, 1, 0xfff4e0, 0x1a1a2e, 0.82, 0xfff0cc],
  [60, 1, 0xfff4e0, 0x1a1a2e, 1, 0xfff4c2],
];
/** Réaliste : moins de ciel, des ombres franches. La nuit reste lisible : un tableau de bord se regarde aussi le soir. */
const REALISTIC: Row[] = [
  [-8, 1.15, 0x5a6f9e, 0x26345a, 0, 0xff8a3c],
  [-4, 1.08, 0x767dab, 0x232a4a, 0, 0xff8a3c],
  [0, 0.86, 0xaaa0ba, 0x20223c, 0, 0xff9a50],
  [3, 0.7, 0xc4b6bc, 0x1c1e34, 0.5, 0xffab64],
  [7, 0.62, 0xd8cbc4, 0x1a1b30, 0.78, 0xffc07d],
  [12, 0.6, 0xe4d8ca, 0x1a1a2e, 0.86, 0xffd49c],
  [20, 0.63, 0xece2d3, 0x1a1a2e, 0.84, 0xffe4bc],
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

/** Un soir de pleine lune, elle dessine les ombres : bien plus fort qu'en vrai, assez peu pour que les lampes restent les vedettes. */
export const MOONBEAM = 0xa9c1f2;
/** `lit` : la part éclairée de la lune, de 0 (nouvelle) à 1 (pleine). */
export const moonlight = (sunElevation: number, moonElevation: number, lit: number): number =>
  0.42 * lit * lit * ease(1, 22, moonElevation) * (1 - ease(-11, -6, sunElevation));

/** La clarté du dehors : 0 la nuit, 1 en plein jour. */
export const clarity = (elevation: number): number => ease(-7, 10, elevation);
