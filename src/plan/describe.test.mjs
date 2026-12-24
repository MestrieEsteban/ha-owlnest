import test from 'node:test';
import assert from 'node:assert/strict';
import { readWords } from './describe.mjs';
import { roomTypeOf } from './rooms.mjs';

/** Une demande en une ligne : « 70 m² | bedroom*2, living 25 » ; les pièces dans l'ordre des mots. */
function short(u) {
  const w = u.wish, rooms = [];
  for (const r of w.rooms) {
    const s = `${r.name ? `"${r.name}" ` : ''}${r.type}${r.area ? ` ${r.area}` : ''}${r.scale ? ` x${r.scale}` : ''}${r.level !== undefined ? ` @${r.level}` : ''}`;
    const last = rooms[rooms.length - 1];
    if (last?.s === s) last.n++; else rooms.push({ s, n: 1 });
  }
  const head = [w.flat && 'appart', w.area && `${w.area} m²`, w.size && `${w.size.w}x${w.size.d}`, w.levels && `${w.levels} niv`, w.bedrooms !== undefined && `ch ${w.bedrooms}`, w.open !== undefined && (w.open ? 'ouverte' : 'fermée'), w.without && `sans ${w.without}`].filter(Boolean);
  return [head.join(', '), rooms.map((r) => (r.n > 1 ? `${r.n} ${r.s}` : r.s)).join(', ')].join(' | ');
}
const reads = (cases) => { for (const [text, want] of cases) assert.equal(short(readWords(text)), want, text); };

test('une phrase simple, en français', () => reads([
  ['Un T3 de 70 m² avec balcon', 'appart, 70 m², ch 2 | "Balcon" terrace'],
  ['studio de 25 m²', 'appart, 25 m², ch 0 | '],
  ['un appartement de 65m2, 2 chambres, cuisine ouverte sur le salon, salle de bain, wc séparés', 'appart, 65 m², ouverte | 2 bedroom, kitchen, living, bathroom, toilet'],
  ['Maison 5 pièces, 110 m², R+1, garage 18 m²', '110 m², 2 niv, ch 4 | garage 18'],
  ['Une maison de plain-pied avec 3 chambres, 2 salles de bain, un garage et une terrasse', '1 niv | 3 bedroom, 2 bathroom, garage, terrace'],
  ['F2 48m² cuisine séparée balcon 6m²', 'appart, 48 m², ch 1, fermée | kitchen, "Balcon" terrace 6'],
  ['un loft de 60 m² sans chambre', 'appart, 60 m², sans bedroom | '],
]));

test('une phrase simple, en anglais', () => reads([
  ['I have a two bedroom flat, about 65 sqm, open kitchen, one bathroom and a balcony', 'appart, 65 m², ouverte | 2 bedroom, kitchen, bathroom, "Balcony" terrace'],
  ['A 3-bed house, 1200 sq ft, two floors, living room, kitchen, dining room, garage', '111.5 m², 2 niv | 3 bedroom, living, kitchen, dining, garage'],
  ['two storey house with 4 bedrooms, 2.5 baths, garage and laundry', '2 niv | 4 bedroom, 2 bathroom, toilet, garage, laundry'],
  ['Two-story home. First floor: living room, kitchen, half bath. Second floor: 3 bedrooms and 2 bathrooms', '2 niv | living @0, kitchen @0, toilet @0, 3 bedroom @1, 2 bathroom @1'],
]));

test('les surfaces, dites de toutes les façons', () => reads([
  ['salon 25 m², cuisine 10 m², salle de bain 6 m², wc', ' | living 25, kitchen 10, bathroom 6, toilet'],
  ['chambre 1 12m2 chambre 2 10m2 salon 20m2 cuisine 8m2', ' | bedroom 12, bedroom 10, living 20, kitchen 8'],
  ['un salon de 6m par 4m50, chambre 4 x 3,2 m', ' | living 27, bedroom 12.8'],
  ['25 m² de salon et 2 chambres de 11 et 12 m²', ' | living 25, bedroom 11, bedroom 12'],
  ['living 25m2, 2 bedrooms (12 m2 and 10 m2), kitchen, bath', ' | living 25, bedroom 12, bedroom 10, kitchen, bathroom'],
  // Seule et trop grande pour la pièce d'avant, elle parle du logement.
  ['maison avec garage, 120 m²', '120 m² | garage'],
  ['3ch 2sdb 110m2 garage', '110 m² | 3 bedroom, 2 bathroom, garage'],
  ['Une maison de 10 x 8 m avec 3 chambres', '10x8 | 3 bedroom'],
]));

test('les étages', () => reads([
  ['au rez-de-chaussée salon, cuisine et garage. À l’étage trois chambres et une salle de bain', '2 niv | living @0, kitchen @0, garage @0, 3 bedroom @1, bathroom @1'],
  ['salon, cuisine, 3 chambres et une salle de bain à l’étage', '2 niv | living, kitchen, 3 bedroom @1, bathroom @1'],
  ['une chambre en bas et trois à l’étage', '2 niv | bedroom @0, 3 bedroom @1'],
  ['2 salles de bains dont une à l’étage', '2 niv | bathroom @1, bathroom @0'],
  ['Maison sur sous-sol avec garage et buanderie, 3 chambres, salon 30m²', ' | garage @-1, laundry @-1, 3 bedroom, living 30'],
  ['RDC :\nsalon\ncuisine\nÉtage :\n3 chambres', '2 niv | living @0, kitchen @0, 3 bedroom @1'],
]));

test('les pièces gardent le nom qu’on leur donne', () => reads([
  ['chambre parentale 14 m², chambre de Léa, chambre d’amis, bureau de Paul', ' | "Chambre parentale" bedroom 14, "Chambre de Léa" bedroom, "Chambre d’amis" bedroom, "Bureau de Paul" office'],
  ['Emma’s bedroom, kids’ room, master bedroom, office for Paul', ' | "Emma’s bedroom" bedroom, "Kids’ room" bedroom, "Master bedroom" bedroom, "Office for Paul" office'],
  ['quatre chambres dont une suite parentale', ' | "Suite parentale" bedroom, 3 bedroom'],
  ['salon-salle à manger de 38 m2, salle de jeux', ' | "Salon-salle à manger" living 38, "Salle de jeux" office'],
  ['grande cuisine, petit salon, garage double', ' | kitchen x1.35, living x0.75, garage 34'],
]));

test('les fautes de frappe ne gênent pas', () => {
  assert.equal(short(readWords('une maison avec 3 chambe, une cusine ouvert, un sallon et une salle de bian')), 'ouverte | 3 bedroom, kitchen, living, bathroom');
  assert.equal(short(readWords('un apartement 2 pieces de 45 metre carré')), 'appart, 45 m², ch 1 | ');
  assert.equal(short(readWords('3 bedrom house with kichen')), ' | 3 bedroom, kitchen');
});

test('ce qui n’est pas compris est dit', () => {
  const u = readWords('une maison avec 2 chambres, une piscine et une mezzanine');
  assert.deepEqual(u.missed, ['piscine', 'mezzanine']);
  assert.equal(readWords('bonjour').found, false);
  assert.equal(readWords('').found, false);
  assert.equal(readWords('une yourte au bord du lac').found, false);
  // Placer les pièces les unes par rapport aux autres : ce n'est pas notre affaire.
  assert.equal(readWords('Le salon est à droite de l’entrée et la cuisine au fond').placed, true);
  assert.equal(readWords('salon, cuisine, 2 chambres').placed, false);
});

test('une correction s’ajoute à ce qui avait été demandé', () => {
  const chain = (...texts) => { let w; const out = []; for (const x of texts) { const u = readWords(x, w, 75); w = u.wish; out.push(short(u)); } return out; };
  assert.deepEqual(chain('maison 3 chambres, salon, cuisine, salle de bain, garage', 'une chambre de plus', 'enlève le garage', 'le salon plus grand', '2 salles de bain', 'enlève une chambre', 'salon 40 m²', 'cuisine fermée'), [
    ' | 3 bedroom, living, kitchen, bathroom, garage',
    ' | 3 bedroom, living, kitchen, bathroom, garage, bedroom',
    'sans garage | 3 bedroom, living, kitchen, bathroom, bedroom',
    'sans garage | 3 bedroom, living x1.3, kitchen, bathroom, bedroom',
    'sans garage | 3 bedroom, living x1.3, kitchen, bathroom, bedroom, bathroom',
    'sans garage | 3 bedroom, living x1.3, kitchen, 2 bathroom',
    'sans garage | 3 bedroom, living 40, kitchen, 2 bathroom',
    'fermée, sans garage | 3 bedroom, living 40, kitchen, 2 bathroom',
  ]);
  assert.deepEqual(chain('house with 2 bedrooms, kitchen, living room', 'add another bedroom', 'the kitchen should be 15 sqm', 'make it bigger', '4 bedrooms', 'two floors').slice(1), [
    ' | 2 bedroom, kitchen, living, bedroom', ' | 2 bedroom, kitchen 15, living, bedroom', '86 m² | 2 bedroom, kitchen 15, living, bedroom',
    '86 m² | 2 bedroom, kitchen 15, living, 2 bedroom', '86 m², 2 niv | 2 bedroom, kitchen 15, living, 2 bedroom',
  ]);
});

test('les noms qu’on propose sont reconnus par le reste d’Owlnest', () => {
  for (const [text, type] of [['cellier', 'laundry'], ['dressing', 'storage'], ['véranda', 'terrace'], ['loggia', 'terrace'], ['suite parentale', 'bedroom'], ['pièce de vie', 'living'], ['séjour', 'living'], ['hall', 'entrance'], ['study', 'office'], ['lounge', 'living'], ['salle d’eau', 'bathroom'], ['cave', 'storage']]) {
    const [r] = readWords(`une maison avec ${text}`).wish.rooms;
    assert.equal(r?.type, type, text);
    assert.equal(roomTypeOf(r.name), type, `${text} → ${r.name}`);
  }
});

test('aucune expression régulière que les vieux iPad refusent', async () => {
  const { readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const src = await readFile(fileURLToPath(new URL('./describe.mjs', import.meta.url)), 'utf8');
  assert.doesNotMatch(src, /\(\?<[=!]/);
});
