/**
 * Une couleur par famille, la même dans tous les menus : la maison, ce qui est
 * branché, ce qui se voit, le temps, l'IA. Les réglages restent gris. La couleur
 * ne porte que l'icône ; le bleu reste celui des boutons et du choix en cours.
 */
export type Family = 'house' | 'devices' | 'look' | 'time' | 'ai' | 'tech';

const HUE: Record<Family, string> = { house: '#f59e0b', devices: '#22c55e', look: '#f472b6', time: '#818cf8', ai: '#a78bfa', tech: '#94a3b8' };

const FAMILY: Record<string, Family> = {
  // Modifier
  plan: 'house', furniture: 'house', parts: 'house', 'room-furniture': 'house', 'room-edit': 'house',
  anchors: 'devices', rules: 'devices', 'room-device': 'devices',
  weather: 'look', effects: 'look', camera: 'look', cards: 'look',
  ai: 'ai', settings: 'tech', home: 'tech',
  // Explorer
  visit: 'house', print: 'house', replay: 'time', ahead: 'time', moods: 'look', autos: 'devices', layers: 'devices',
  // La barre du bas et « Plus »
  explore: 'time', talk: 'devices', walls: 'house', edit: 'look', recenter: 'house', full: 'tech', lock: 'tech', custom: 'look', help: 'tech', more: 'tech',
};

export const familyOf = (id: string): Family => FAMILY[id] ?? 'tech';
export const hueOf = (id: string): string => HUE[familyOf(id)];

/** Donne sa couleur à une ligne de menu : la feuille de styles s'en sert pour l'icône. */
export function paintHue(el: HTMLElement, id: string) {
  el.classList.add('ow-hue');
  el.style.setProperty('--tint', hueOf(id));
}
