/**
 * plan/rooms.ts — les sortes de pièces qu'on propose d'un clic : un nom et un
 * sol qui lui va (carrelage clair pour la salle de bain, parquet pour la
 * chambre). Le nom reste libre ; ce ne sont que des raccourcis.
 */

import type { StringKey } from '../i18n';
import type { FloorMaterial } from './types';

export type RoomType =
  | 'living' | 'kitchen' | 'bedroom' | 'bathroom' | 'toilet' | 'entrance'
  | 'office' | 'corridor' | 'garage' | 'laundry' | 'dining' | 'terrace' | 'storage';

export const ROOM_TYPES: Record<RoomType, { label: StringKey; floor: string; material: FloorMaterial }> = {
  living: { label: 'planRoomLiving', floor: '#c9a27a', material: 'wood' },
  kitchen: { label: 'planRoomKitchen', floor: '#cfd3d6', material: 'tiles' },
  dining: { label: 'planRoomDining', floor: '#c9a27a', material: 'wood' },
  bedroom: { label: 'planRoomBedroom', floor: '#d8b98f', material: 'wood' },
  bathroom: { label: 'planRoomBathroom', floor: '#bcd7e0', material: 'tiles' },
  toilet: { label: 'planRoomToilet', floor: '#bcd7e0', material: 'tiles' },
  entrance: { label: 'planRoomEntrance', floor: '#d6cfc4', material: 'tiles' },
  corridor: { label: 'planRoomCorridor', floor: '#d6cfc4', material: 'wood' },
  office: { label: 'planRoomOffice', floor: '#b9a58c', material: 'wood' },
  laundry: { label: 'planRoomLaundry', floor: '#cfd3d6', material: 'tiles' },
  garage: { label: 'planRoomGarage', floor: '#a9adb1', material: 'concrete' },
  terrace: { label: 'planRoomTerrace', floor: '#b8a48a', material: 'wood' },
  storage: { label: 'planRoomStorage', floor: '#c4c0b8', material: 'concrete' },
};

/** Un nom comparable : minuscules, sans accents ni ponctuation. */
export function normalizeName(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Comment on appelle chaque sorte de pièce, dans les langues les plus
 * courantes de Home Assistant. L'ordre compte : « salle de bain » avant
 * « salle à manger », « hallway » avant « hall ».
 */
const CALLED: [RoomType, RegExp][] = [
  ['toilet', /\bwc\b|toilet|\btoil|\baseo\b|powder|lavabo\b|\bcabinet de toilette/],
  ['bathroom', /salles? de bain|salle d eau|\bsdb\b|\bsde\b|\bbath|\bbad\b|badezimmer|\bbano\b|bagno|badkamer|banheiro|shower|ensuite|en suite|douche|dusche|badrum/],
  ['dining', /salle a manger|\bsam\b|dining|esszimmer|comedor|sala da pranzo|eetkamer|sala de jantar/],
  ['kitchen', /cuisine|kitchen|kuche|kueche|cocina|cucina|keuken|cozinha|\bkok\b|kjokken|\bkoken/],
  ['garage', /garage|carport|parking|garaje/],
  ['laundry', /buanderie|laundry|utility|waschkuche|hauswirtschaft|\bhwr\b|cellier|lavanderia|wasruimte|lingerie|lavadero/],
  ['terrace', /terras|balcon|balkon|terrace|terraza|\bdeck\b|patio|loggia|veranda|jardin|garden|garten|giardino|\btuin\b/],
  ['storage', /\bcave\b|cellar|basement|sous sol|storage|rangement|placard|closet|dressing|wardrobe|pantry|abstell|keller|trastero|ripostiglio|berging|garde manger|technique|chaufferie|boiler|\bstore\b|\battic|grenier/],
  ['corridor', /couloir|corridor|hallway|degagement|palier|landing|\bflur\b|\bgang\b|pasillo|corridoio|passage|circulation/],
  ['entrance', /entree|entrance|foyer|diele|entrada|recibidor|ingresso|vestibule|\bhall?\b|mudroom|porch|\bsas\b|eingang|\bentry/],
  ['office', /bureau|office|\bstudy\b|arbeits|despacho|kantoor|escritorio|\bburo\b|\bkontor/],
  ['bedroom', /chambre|\bbed|schlaf|dormitorio|habitacion|\bcamera\b|slaapkamer|\bquarto\b|master|kinder|enfant|parent|nursery|guest|suite|sovrum|soverom|\bch ?\d*$/],
  ['living', /salon|sejour|living|lounge|wohn|\bsala\b|soggiorno|woonkamer|family room|great room|piece (?:a|de) vi(?:vr)?e|piece principale|sitting room|\bstue\b|vardagsrum|\bestar\b/],
];

/** Un salon, même quand son nom parle aussi de cuisine ou de repas (« séjour cuisine », « Wohnküche »). */
const LOUNGE = /salon|sejour|living|lounge|wohn|soggiorno|woonkamer|family room|great room|piece (?:a|de) vi(?:vr)?e|piece principale|studio\b(?! photo)/;

/** Ce nom évoque-t-il aussi cette sorte de pièce ? « Séjour cuisine » : salon et cuisine. */
export function evokes(name: string, type: RoomType): boolean {
  const s = normalizeName(name);
  return !!CALLED.find(([t]) => t === type)?.[1].test(s);
}

/** La sorte d'une pièce d'après son nom : « Chambre de Léa » → chambre. */
export function roomTypeOf(name: string | undefined): RoomType | undefined {
  if (!name) return undefined;
  const s = normalizeName(name);
  const type = CALLED.find(([, re]) => re.test(s))?.[0];
  return (type === 'kitchen' || type === 'dining' || !type) && LOUNGE.test(s) ? 'living' : type;
}

/** Le premier nom de pièce d'une phrase déjà mise à plat par `normalizeName`, en mots entiers. */
export function roomIn(s: string): { type: RoomType; word: string } | null {
  for (const [type, re] of CALLED) {
    const m = re.exec(s);
    if (!m || !m[0]) continue;
    let from = m.index, to = m.index + m[0].length;
    while (from > 0 && s[from - 1] !== ' ') from--;
    while (to < s.length && s[to] !== ' ') to++;
    // « living room », « laundry room » : le mot entier.
    if (/^ rooms?\b/.test(s.slice(to))) to = s.indexOf('m', to + 4) + 1 + Number(s[s.indexOf('m', to + 4) + 1] === 's');
    return { type, word: s.slice(from, to).trim() };
  }
  return null;
}

/** Couleurs de murs : blancs cassés, pastels, et quelques teintes franches. */
/** Teintes de façade : enduits, terre cuite, bois, pierre, gris. */
export const FACADE_COLORS = [
  '#f2ede3', '#e8dcc5', '#d9c7a6', '#c9a27a', '#b5653f', '#9c5a3c',
  '#8a6a4f', '#5e4636', '#cfc6b4', '#a9a49a', '#6f7478', '#3f4549',
];

/** Teintes de sol : pelouses, gravier, béton, sombre, clair. */
export const GROUND_COLORS = ['#4a6741', '#5d7b3f', '#3d5a36', '#b9a98a', '#8c8c86', '#2b2f36', '#e6e2d8'];

export const WALL_COLORS = [
  '#ece8e1', '#ffffff', '#f3ead8', '#e8dccb', '#d9e3e8', '#dfe8dc',
  '#f1dede', '#c9d4de', '#8fa3b5', '#a3b18a', '#d8a48f', '#4a5560',
];

/** Vantaux de porte : bois, blanc, gris, noir. */
export const DOOR_COLORS = ['#c8a77e', '#a97c55', '#5b4636', '#ffffff', '#9aa3ab', '#2f343b'];

/** Cadres de fenêtre : blanc, gris anthracite, noir, bois. */
export const FRAME_COLORS = ['#f4f4f2', '#3d434a', '#1f2226', '#a97c55'];

export const FLOOR_MATERIALS: FloorMaterial[] = ['plain', 'wood', 'tiles', 'concrete', 'carpet'];

/** Sols proposés en pastilles, du bois clair au béton. */
export const FLOOR_COLORS = [
  '#d8b98f', '#c9a27a', '#a97c55', '#7a5a3f',
  '#e6e1d8', '#d6cfc4', '#cfd3d6', '#a9adb1',
  '#bcd7e0', '#9fb8a0', '#e3c6c0', '#585d63',
];
