/**
 * ai/ask.ts — ce qu'on demande à une IA pour qu'elle décrive un logement.
 *
 * La même demande sert partout : envoyée par Home Assistant à l'IA qu'on y a
 * reliée, ou copiée puis collée dans ChatGPT, Claude ou Gemini. Elle est en
 * anglais, langue que toutes suivent le mieux ; les noms des pièces reviennent
 * dans celle de la personne.
 *
 * On demande des positions sur l'image et les mesures écrites, jamais un
 * calcul : l'IA lit, `plan/brief.ts` compte.
 */

import { getLang } from '../i18n';

const LANGUAGE: Record<string, string> = { fr: 'French', en: 'English' };
const language = () => LANGUAGE[getLang()] ?? 'English';

const TYPES = 'living, kitchen, dining, bedroom, bathroom, toilet, entrance, corridor, office, laundry, storage, garage, terrace';

const OPENINGS = `- "openings": every door, window and opening between two spaces. "type" is door, window, slider (sliding glass door), passage (doorway with no door) or open (no wall at all, such as an open kitchen). "between" names the two rooms, or "outside". Add "entry": true to the front door.`;

/** L'exemple parle mieux qu'un schéma : il montre la forme et le niveau de détail. */
const EXAMPLE_IMAGE = `{
  "units": "image",
  "floors": [{
    "name": "Ground floor",
    "level": 0,
    "rooms": [
      {"name": "Living room", "type": "living", "box": [102, 88, 560, 470], "size_m": [5.2, 4.1], "area_m2": 21.3, "furniture": ["sofa", "tv"]},
      {"name": "Kitchen", "type": "kitchen", "points": [[560, 88], [900, 88], [900, 300], [700, 300], [700, 470], [560, 470]]},
      {"name": "Hall", "type": "corridor", "box": [102, 470, 700, 560]}
    ],
    "openings": [
      {"type": "door", "at": [420, 470], "between": ["Living room", "Hall"], "width_m": 0.83},
      {"type": "door", "at": [102, 515], "between": ["Hall", "outside"], "entry": true},
      {"type": "window", "at": [330, 88], "between": ["Living room", "outside"], "width_m": 1.4},
      {"type": "open", "between": ["Living room", "Kitchen"]}
    ],
    "stairs": [{"at": [640, 515], "shape": "straight"}]
  }],
  "notes": "The size of the hall is not written."
}`;

const EXAMPLE_METRES = `{
  "units": "m",
  "floors": [{
    "name": "Ground floor",
    "level": 0,
    "rooms": [
      {"name": "Living room", "type": "living", "box": [0, 0, 5.4, 4.2]},
      {"name": "Kitchen", "type": "kitchen", "box": [5.4, 0, 8.6, 3.1]},
      {"name": "Hall", "type": "entrance", "box": [5.4, 3.1, 8.6, 4.2]}
    ],
    "openings": [
      {"type": "door", "at": [8.6, 3.6], "between": ["Hall", "outside"], "entry": true},
      {"type": "passage", "at": [5.4, 3.6], "between": ["Living room", "Hall"]},
      {"type": "window", "at": [2.7, 0], "between": ["Living room", "outside"], "width_m": 1.4}
    ]
  }]
}`;

const said = (words: string) => (words.trim() ? `\nThe person adds: "${words.trim().replace(/"/g, "'").slice(0, 2000)}"\n` : '');

/** Lire un plan sur une photo. */
export function askPhoto(words = ''): string {
  return `You are a careful draughtsman. The attached image is a floor plan: a photo, a scan, a screenshot or a hand drawing. Describe it so that a program can rebuild the home in 3D.

Reply with one JSON object and nothing else, shaped like this example:

${EXAMPLE_IMAGE}

Rules
- Positions run from 0 to 1000 along each side of the image: x from its left edge to its right edge, y from its top edge to its bottom edge. Whole image, margins included. Look closely: aim for less than 1% of error.
- "rooms": one entry for every closed space, including halls, corridors, toilets, cupboards, garage, balconies and terraces. Give "box" [left, top, right, bottom] for a rectangle, or "points" going around any other shape.
- Rooms never overlap and leave no gap. Two rooms on each side of a wall share the middle line of that wall.
- "type" is one of: ${TYPES}.
- "size_m" [width, depth] and "area_m2": only when they are written on the plan, copied exactly, in metres (convert feet and inches). They set the scale of the whole home, so never guess them.
${OPENINGS} "at" is the middle of the opening on the image. "width_m" only if you can tell.
- "stairs": the middle of each staircase, with "shape" straight, l, u or spiral.
- Several levels on one sheet: one entry in "floors" for each, "level" 0 at street level, 1 above, -1 for a basement.
- "name": exactly as written on the plan, otherwise in ${language()}. Two rooms never have the same name: number them.
- "furniture": only what is drawn in the room, in simple words.
- "notes": one short sentence in ${language()} about what you could not read. Leave it out if all is clear.
${said(words)}`;
}

/** Imaginer un logement à partir d'une phrase. */
export function askWords(words: string): string {
  return `You are an architect. Design a realistic home from this description: "${words.trim().replace(/"/g, "'").slice(0, 2000)}"

Reply with one JSON object and nothing else, shaped like this example:

${EXAMPLE_METRES}

Rules
- Everything is in metres. x goes to the right, y goes down.
- Respect every room, size and position the person gives. Where nothing is said, choose what an architect would: usual sizes, a compact outline, day rooms together, a hall or corridor so that no bedroom, bathroom or toilet is reached through another bedroom.
- "rooms": "box" [left, top, right, bottom], or "points" for any other shape. Rooms never overlap and leave no gap inside the home.
- "type" is one of: ${TYPES}.
${OPENINGS} "at" is a point on the wall. Every room needs a way in, and living rooms, kitchens and bedrooms need a window on an outside wall.
- Several storeys: one entry in "floors" for each, with the same outer walls, and "stairs" [{"at": [x, y], "shape": "straight"}] on every level except the top one, in a hall or a living room.
- Names in ${language()}. Two rooms never have the same name: number them.
`;
}

/** Corriger une maison déjà construite. `home` vient de `briefFromPlan`. */
export function askChange(home: unknown, words: string): string {
  return `Here is a home, described in metres (x to the right, y down):

${JSON.stringify(home)}

The person who lives there asks: "${words.trim().replace(/"/g, "'").slice(0, 2000)}"

Reply with the complete updated JSON object and nothing else, in the same format.

Rules
- Change only what is asked, and what has to move because of it. Copy everything else exactly, names included.
- "type" of an opening is door, window, slider, passage or open (no wall at all). "between" names the two rooms, or "outside".
- Rooms never overlap and leave no gap. Neighbours share the same wall line.
- "notes": one short sentence in ${language()} if you could not do something. Leave it out otherwise.
`;
}
