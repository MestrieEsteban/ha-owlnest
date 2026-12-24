import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, complete } from './arrange.mjs';
import { readWords } from './describe.mjs';
import { planFromBrief, roomsBeside } from './brief.mjs';
import { floorViews } from './floors.mjs';
import { faces, isBoundary, openingFits, wallEnds } from './graph.mjs';
import { pointInPolygon } from './geometry.mjs';
import { roomTypeOf } from './rooms.mjs';
import { wellCorners } from './stairs.mjs';

const NAMES = { living: 'Salon', kitchen: 'Cuisine', bedroom: 'Chambre', bathroom: 'Salle de bain', toilet: 'WC', entrance: 'Entrée', office: 'Bureau', corridor: 'Couloir', garage: 'Garage', laundry: 'Buanderie', dining: 'Salle à manger', terrace: 'Terrasse', storage: 'Rangement', landing: 'Palier', basement: 'Sous-sol', floor: 'Étage' };
const draw = (text, idea = 0) => {
  const made = arrange(readWords(text).wish, (k) => NAMES[k], idea);
  return { ...made, ...planFromBrief(made.brief) };
};
const HOMES = [
  'studio de 25 m²', 'T2', 'T2 45 m²', 'T3 de 70 m² avec balcon', 'T4 85 m² avec cellier', 'T5 110 m²', '3 chambres, 2 salles de bain, 110 m²',
  'Maison de plain-pied 4 chambres, bureau, garage, terrasse, 130 m²', 'Salon 5 x 6 m, cuisine 3x4, chambre 3,5 par 4, chambre 3 x 3, sdb 2x2,5',
  'maison de 10 x 8 m avec 2 chambres', 'une maison avec 6 chambres et 3 salles de bain', '50 m² sans chambre', '2 bedroom flat, 60 sqm, closed kitchen',
];
const TALL = [
  'Maison de 120 m² à étage : salon de 35 m², cuisine de 12 m², wc et garage, à l’étage trois chambres et une salle de bain', 'duplex 90 m2, 3 chambres', 'duplex 70 m²',
  'Grande maison à étage, salon, salle à manger, cuisine, 5 chambres, 2 salles de bain, bureau, buanderie, garage double', 'maison à étage 100 m², 3 chambres dont une en bas',
  'maison sur 3 niveaux, 160 m², 5 chambres', 'maison de 140 m² à étage avec sous-sol, 4 chambres', 'two storey house, 3 bedrooms, 2 baths, office, 130 sqm',
];

/** Les pièces qu'on atteint sans traverser une chambre, une salle de bain ou des toilettes. */
function reached(doc, from) {
  const next = new Map(doc.rooms.map((r) => [r.id, []]));
  const link = (w) => { const s = roomsBeside(doc, w); if (s.front && s.back) { next.get(s.front).push(s.back); next.get(s.back).push(s.front); } };
  for (const o of doc.openings) if (o.kind !== 'window') link(doc.walls.find((w) => w.id === o.wall));
  for (const w of doc.walls) if (isBoundary(doc, w)) link(w);
  const open = new Set(['entrance', 'corridor', 'living', 'dining', 'kitchen']);
  const seen = new Set([from.id]);
  for (const id of seen) if (open.has(roomTypeOf(doc.rooms.find((r) => r.id === id).name))) next.get(id).forEach((n) => seen.add(n));
  return seen;
}

function sound(text, idea) {
  const { plan, report, ideas } = draw(text, idea), why = `${text} (${idea})`;
  assert.equal(report.dropped, 0, why);
  let below = null;
  for (const v of floorViews(plan)) {
    const doc = v.doc, start = doc.rooms.find((r) => roomTypeOf(r.name) === (v.index ? 'corridor' : 'entrance'));
    assert.equal(faces(doc).length, doc.rooms.length, `${why} : une pièce par nom`);
    assert.equal(new Set(doc.rooms.map((r) => r.name)).size, doc.rooms.length, `${why} : des noms différents`);
    for (const o of doc.openings) assert.ok(openingFits(doc, o), why);
    if (v.elevation < 0) continue;
    const seen = reached(doc, start), lost = doc.rooms.filter((r) => !seen.has(r.id)).map((r) => r.name);
    assert.deepEqual(lost, [], `${why} : inaccessibles`);
    for (const r of doc.rooms) {
      if (!['living', 'bedroom'].includes(roomTypeOf(r.name))) continue;
      assert.ok(doc.openings.some((o) => { const s = roomsBeside(doc, doc.walls.find((w) => w.id === o.wall)); return (s.front === r.id || s.back === r.id) && (o.kind === 'window' || o.kind === 'slider'); }), `${why} : ${r.name} sans fenêtre`);
    }
    // L'escalier tient dans l'entrée, et le palier l'accueille à l'étage.
    for (const st of doc.stairs ?? []) {
      const hall = faces(doc).find((f) => pointInPolygon(start.seed, f.poly)).poly;
      for (const c of wellCorners(st, 2.7)) assert.ok(pointInPolygon({ x: st.x + (c.x - st.x) * 0.98, y: st.y + (c.y - st.y) * 0.98 }, hall), `${why} : escalier hors de l’entrée`);
    }
    for (const st of below?.stairs ?? []) {
      const hall = faces(doc).find((f) => pointInPolygon(start.seed, f.poly)).poly;
      assert.ok(pointInPolygon({ x: st.x, y: st.y }, hall), `${why} : l’escalier n’arrive pas sur le palier`);
    }
    below = doc;
  }
  return ideas;
}

test('chaque logement tient debout : tout est accessible, éclairé et nommé', () => {
  for (const text of HOMES) for (let i = 0, n = 1; i < Math.min(n, 4); i++) n = sound(text, i);
});

test('les maisons à étage aussi, l’escalier dans l’entrée et sur le palier', () => {
  for (const text of TALL) for (let i = 0, n = 1; i < Math.min(n, 3); i++) n = sound(text, i);
});

test('la surface demandée est respectée', () => {
  for (const [text, want, off] of [['T2 45 m²', 45, 1], ['T3 de 70 m² avec balcon', 70, 1], ['T5 110 m²', 110, 1], ['maison de 10 x 8 m avec 2 chambres', 80, 1], ['duplex 90 m2, 3 chambres', 90, 6], ['Maison de 120 m² à étage, 3 chambres', 120, 6]]) {
    const { area } = draw(text).report;
    assert.ok(Math.abs(area - want) <= off, `${text} : ${area} m²`);
  }
});

test('une pièce dont on donne la taille la garde, à peu de chose près', () => {
  const { plan } = draw('salon 30 m², cuisine 12 m², chambre 14 m², chambre 10 m², salle de bain 6 m²');
  const all = faces(plan);
  for (const [name, want] of [['Salon', 30], ['Cuisine', 12], ['Salle de bain', 6]]) {
    const r = plan.rooms.find((q) => q.name === name), a = all.find((f) => pointInPolygon(r.seed, f.poly)).area;
    assert.ok(Math.abs(a / want - 1) < 0.2, `${name} : ${a.toFixed(1)} m²`);
  }
});

test('la même phrase donne la même maison ; une autre idée en donne une autre', () => {
  const box = (i) => JSON.stringify(arrange(readWords('T3 70 m²').wish, (k) => NAMES[k], i).brief);
  assert.equal(box(0), box(0));
  const { ideas } = draw('T3 70 m²');
  assert.ok(ideas >= 4);
  assert.equal(new Set(Array.from({ length: ideas }, (_, i) => box(i))).size, ideas);
  assert.equal(box(ideas), box(0), 'on fait le tour');
});

test('ce que la phrase ne dit pas est complété, et ne l’est qu’une fois', () => {
  const types = (w) => w.rooms.map((r) => r.type).sort().join();
  const once = complete(readWords('T3 70 m²').wish);
  assert.equal(types(once), 'bathroom,bedroom,bedroom,entrance,kitchen,living,toilet');
  assert.equal(types(complete(once)), types(once));
  // Le bureau d'un T4 est l'une de ses pièces ; ajouté après coup, il s'ajoute.
  assert.equal(complete(readWords('T4 avec un bureau').wish).rooms.filter((r) => r.type === 'bedroom').length, 2);
  assert.equal(complete(readWords('ajoute un bureau', once).wish).rooms.filter((r) => r.type === 'bedroom').length, 2);
  assert.ok(!types(complete(readWords('sans wc', once).wish)).includes('toilet'));
  // Un petit studio cuisine dans sa pièce.
  assert.ok(!types(complete(readWords('studio 25 m²').wish)).includes('kitchen'));
});

test('la porte d’entrée donne dehors, le garage touche la maison', () => {
  const { plan } = draw('Maison de plain-pied 3 chambres, garage, terrasse, 100 m²');
  const type = (id) => roomTypeOf(plan.rooms.find((r) => r.id === id)?.name);
  const entry = plan.openings.filter((o) => { const s = roomsBeside(plan, plan.walls.find((w) => w.id === o.wall)); return o.kind === 'door' && (!s.front || !s.back) && type(s.front ?? s.back) === 'entrance'; });
  assert.equal(entry.length, 1);
  assert.ok(plan.walls.some((w) => { const s = roomsBeside(plan, w); return [type(s.front), type(s.back)].includes('garage') && s.front && s.back; }));
  const [a] = wallEnds(plan, plan.walls[0]);
  assert.ok(Number.isFinite(a.x));
});
