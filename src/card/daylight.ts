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
  [12, 0.95, 0xeee6e2, 0x1c1d32, 1, 0xffd6a8],
  [20, 1, 0xf4eeea, 0x1c1d32, 1, 0xffe8cc],
  [32, 1, 0xfcf3e6, 0x1a1a2e, 0.9, 0xfff0d8],
  [60, 1, 0xfff4e0, 0x1a1a2e, 1, 0xfff4c2],
];
/** Réaliste : moins de ciel, des ombres franches. La nuit reste lisible : un tableau de bord se regarde aussi le soir. */
const REALISTIC: Row[] = [
  [-8, 1.15, 0x5a6f9e, 0x26345a, 0, 0xff8a3c],
  [-4, 1.08, 0x767dab, 0x232a4a, 0, 0xff8a3c],
  [0, 0.86, 0xaaa0ba, 0x20223c, 0, 0xff9a50],
  [3, 0.7, 0xc4b6bc, 0x1c1e34, 0.5, 0xffab64],
  [7, 0.62, 0xd8cbc4, 0x1a1b30, 0.78, 0xffc07d],
  [12, 0.61, 0xe0d8d2, 0x1a1a2e, 0.94, 0xffd6a8],
  [20, 0.64, 0xeae4de, 0x1a1a2e, 0.98, 0xffe8cc],
  [32, 0.65, 0xf0ebe3, 0x1a1a2e, 0.92, 0xfff0d8],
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

/**
 * Ce que le temps fait à la lumière : la part que garde le ciel, celle que garde
 * le soleil, et ce que le ciel rend du soleil arrêté. Les nuages ne mangent pas
 * la lumière, ils l'étalent : sans ce retour, un jour gris ressemblait à une
 * nuit, surtout en mode réaliste où le ciel compte peu.
 */
const VEILS: Record<string, [sky: number, sun: number, back: number]> = {
  wind: [0.88, 1, 0],
  cloudy: [0.76, 0.14, 0.38],
  fog: [0.72, 0.05, 0.38],
  snow: [0.8, 0.2, 0.14],
  'snow-rain': [0.68, 0.1, 0.3],
  rain: [0.66, 0.1, 0.34],
  hail: [0.58, 0.07, 0.28],
  'rain-heavy': [0.56, 0.06, 0.28],
  'rain-storm': [0.46, 0.05, 0.18],
  'lightning-only': [0.46, 0.06, 0.18],
  exceptional: [0.38, 0.25, 0.12],
};
/** Ce que les nuages attrapent du soleil, de 0 à 1 : au ras de l'horizon il les éclaire par la tranche, la nuit plus du tout. */
export const onClouds = (elevation: number): number => ease(-2, 18, elevation);
/** `caught` : voir `onClouds`. `cover` : la part du soleil arrêtée, de 0 (ciel dégagé) à 1. */
export function veiled(weather: string, sky: number, sun: number, caught = 1): { sky: number; sun: number; cover: number } {
  const v = VEILS[weather];
  return v ? { sky: sky * v[0] + sun * (1 - v[1]) * v[2] * caught, sun: sun * v[1], cover: 1 - v[1] } : { sky, sun, cover: 0 };
}

/** Ce qu'un soleil bas ajoute de vert à l'herbe : beaucoup au ras du sol, encore un peu l'hiver à midi, rien l'été ni la nuit. */
export const goldAt = (elevation: number): number => ease(-3, 3, elevation) * (0.55 * (1 - ease(18, 42, elevation)) + 0.45 * (1 - ease(4, 14, elevation)));

/** La clarté du dehors : 0 la nuit, 1 en plein jour. */
export const clarity = (elevation: number): number => ease(-7, 10, elevation);
