/**
 * plan/looks.ts — les couleurs des meubles posés tout seuls.
 *
 * Le catalogue vient de trois kits, chacun avec ses couleurs : mis ensemble,
 * un tapis rose côtoie un lit marron et une cuisine pêche. On habille donc ce
 * qu'on pose : un seul bois pour toute la maison, et un accent par pièce pour
 * les tissus. Des teintes partagées sont aussi moins d'appels de dessin, les
 * objets d'une même apparence étant fusionnés (voir batching.ts).
 *
 * Chaque couleur reste réglable ensuite, meuble par meuble.
 */

import type { RoomType } from './rooms';

const WOOD = '#d9b48c', WOOD_DARK = '#b48a60', WOOD_LIGHT = '#e7cba8';
const LINEN = '#f3f0ea', LINEN_DARK = '#ddd8ce', LEAF = '#6f9f63';

/** Un accent : le tissu du canapé et du lit, le tapis, les rideaux, les façades de cuisine. */
export interface Accent {
  fabric: string; fabricDark: string;
  rug: string; rugEdge: string;
  curtain: string;
  kitchen: string; kitchenDark: string;
}

export const ACCENTS: readonly Accent[] = [
  // Bleu gris, comme un matin en Scandinavie.
  { fabric: '#8fa3b1', fabricDark: '#76899a', rug: '#ece4d6', rugEdge: '#c9b99f', curtain: '#b9c6cf', kitchen: '#f1f1ed', kitchenDark: '#cfcfc8' },
  // Terre cuite.
  { fabric: '#cf8863', fabricDark: '#b06e4b', rug: '#f0e5d3', rugEdge: '#d9a380', curtain: '#ecdcc6', kitchen: '#efe6d6', kitchenDark: '#cdbfa6' },
  // Vert sauge.
  { fabric: '#9db293', fabricDark: '#809676', rug: '#ebe6d6', rugEdge: '#b3c2a6', curtain: '#dfe5d4', kitchen: '#b4c2a9', kitchenDark: '#93a387' },
  // Moutarde.
  { fabric: '#d9b45f', fabricDark: '#b8954a', rug: '#eee7d9', rugEdge: '#c7b48a', curtain: '#efe3c5', kitchen: '#f3efe4', kitchenDark: '#d3ccb9' },
  // Bleu nuit.
  { fabric: '#5f7b98', fabricDark: '#4b647e', rug: '#e4e7ea', rugEdge: '#9db1c4', curtain: '#cdd8e2', kitchen: '#5d748c', kitchenDark: '#485d73' },
];

/** L'accent d'une pièce : le salon ouvre la palette, chaque chambre a le sien. */
export function accentOf(type: RoomType | undefined, rank = 0, variant = 0): Accent {
  const first = type === 'bedroom' ? 1 + Math.max(0, rank) : type === 'office' ? 2 : 0;
  return ACCENTS[(first + variant) % ACCENTS.length];
}

/** Les couleurs d'un meuble du catalogue, par matière ; rien s'il est déjà neutre. */
export function dress(model: string, a: Accent): Record<string, string> | undefined {
  if (/^kitchen(Cabinet|Sink|Stove|Bar)/.test(model)) return { wood: a.kitchen, woodDark: a.kitchenDark };
  if (/^rugDoormat/.test(model)) return { wood: '#9c8567' };
  if (/^rug/.test(model)) return { carpet: a.rug, carpetDarker: a.rugEdge };
  if (/^(pottedPlant|plantSmall)/.test(model)) return { plant: LEAF, wood: '#e9e4da', woodDark: '#8a6a4c' };
  if (/^q_Curtains/.test(model)) return { Couch_Blue: a.curtain };
  if (/^q_Couch/.test(model)) return { Couch_Beige: a.fabric, Couch_BeigeDark: a.fabricDark, Couch_Blue: a.fabric, Couch_Mustard: a.fabric, Wood: WOOD_DARK };
  if (/^q_Bed/.test(model)) return { Wood: WOOD, Red: a.fabric, DarkRed: a.fabricDark, White: LINEN, Grey: LINEN_DARK };
  if (/^q_Bathroom_Towel/.test(model)) return { Red: a.fabric };
  if (/^q_(Drawer|NightStand|Table|Chair)/.test(model)) return { Wood: WOOD, Wood_Dark: WOOD_DARK, Wood_Light: WOOD_LIGHT };
  if (/^(chair|lounge|stool|bench)/.test(model)) return { carpet: a.fabric, wood: WOOD };
  // Blanches sur un mur blanc, les étagères ouvertes passent pour un escalier.
  if (/^q_(Bookshelf|Shelf)/.test(model)) return { White: WOOD_LIGHT };
  if (/^(table|desk|bookcase|cabinet|sideTable|coatRack|bathroomMirror|bathroomCabinet)/.test(model)) return { wood: WOOD };
  return undefined;
}
