import test from 'node:test';
import assert from 'node:assert/strict';
import { furnishRoom, furnishFloor, furnishHouse, kindOf, itemsIn } from './furnish.mjs';
import { planFromBrief } from './brief.mjs';
import { templatePlan, TEMPLATES } from './templates.mjs';
import { wallEnds, isBoundary, faces } from './graph.mjs';
import { pointInPolygon } from './geometry.mjs';
import { catalogItem } from './catalog.mjs';
import { SIZES } from './sizes.mjs';
import { roomTypeOf } from './rooms.mjs';

/** Le contour au sol d'un meuble, et ses hauteurs. */
function box(it) {
  const [w, d, h] = it.size ?? SIZES[it.model], a = (it.rotation * Math.PI) / 180, c = catalogItem(it.model);
  const lo = it.elevation ?? (c.ceiling ? 2 : c.wall ?? (c.top ? 0.4 : 0));
  const poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
    const x = (i * w) / 2, y = (j * d) / 2;
    return { x: it.x + x * Math.cos(a) - y * Math.sin(a), y: it.y + x * Math.sin(a) + y * Math.cos(a) };
  });
  return { poly, lo, hi: lo + h, flat: h < 0.05, top: !!c.top };
}
/** De combien deux contours convexes se recouvrent (0 : ils ne se touchent pas). */
function overlap(p, q) {
  let least = Infinity;
  for (const s of [p, q]) for (let i = 0; i < s.length; i++) {
    const a = s[i], b = s[(i + 1) % s.length], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
    const pr = (r) => r.map((v) => v.x * n.x + v.y * n.y), u = pr(p), v = pr(q);
    least = Math.min(least, Math.min(Math.max(...u), Math.max(...v)) - Math.max(Math.min(...u), Math.min(...v)));
  }
  return Math.max(0, least);
}
const wallBox = (doc, w) => {
  const [a, b] = wallEnds(doc, w), l = Math.hypot(b.x - a.x, b.y - a.y), t = (w.thickness ?? doc.wallThickness) / 2;
  const n = { x: (-(b.y - a.y) / l) * t, y: ((b.x - a.x) / l) * t };
  return [{ x: a.x + n.x, y: a.y + n.y }, { x: b.x + n.x, y: b.y + n.y }, { x: b.x - n.x, y: b.y - n.y }, { x: a.x - n.x, y: a.y - n.y }];
};

/** Une pièce où l'on pourrait vivre : rien dans les murs, rien l'un dans l'autre, les portes libres. */
function livable(doc, items, label) {
  const boxes = items.map((it) => ({ it, ...box(it) }));
  for (const b of boxes) {
    for (const w of doc.walls) if (!isBoundary(doc, w)) assert.ok(overlap(b.poly, wallBox(doc, w)) < 0.02, `${label} : ${b.it.model} dans un mur`);
    if (b.flat || b.top) continue;
    for (const c of boxes) {
      if (c === b || c.flat || c.top || b.hi <= c.lo + 0.02 || c.hi <= b.lo + 0.02) continue;
      // Une chaise se glisse sous sa table.
      if ([b, c].some((x) => /chair/i.test(x.it.model)) && [b, c].some((x) => /table|desk$/i.test(x.it.model))) continue;
      assert.ok(overlap(b.poly, c.poly) < 0.03, `${label} : ${b.it.model} dans ${c.it.model}`);
    }
    // Un demi-mètre devant chaque porte.
    if (b.lo > 1) continue;
    for (const o of doc.openings) {
      if (o.kind === 'window') continue;
      const [p, q] = wallEnds(doc, doc.walls.find((w) => w.id === o.wall)), l = Math.hypot(q.x - p.x, q.y - p.y), u = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
      const at = (s, d) => ({ x: p.x + u.x * s - u.y * d, y: p.y + u.y * s + u.x * d }), h = o.width / 2 - 0.06;
      const zone = [at(o.offset - h, -0.45), at(o.offset + h, -0.45), at(o.offset + h, 0.45), at(o.offset - h, 0.45)];
      if (kindOf(b.it.model) !== 'curtain') assert.ok(overlap(b.poly, zone) < 0.03, `${label} : ${b.it.model} devant une porte`);
    }
  }
}

const NEEDS = {
  bedroom: ['bed', 'wardrobe'], living: ['sofa'], kitchen: ['kitchen'], bathroom: ['bath', 'sink'], toilet: ['toilet'], office: ['desk', 'shelf'], dining: ['dining'], laundry: ['washer'],
};
function complete(doc, label) {
  for (const r of doc.rooms) {
    const kinds = new Set(itemsIn(doc, r.id).map((it) => kindOf(it.model)));
    for (const k of NEEDS[roomTypeOf(r.name)] ?? []) assert.ok(kinds.has(k), `${label} : « ${r.name} » sans ${k} (${[...kinds]})`);
  }
}

test('chaque logement type se meuble en entier, sans rien de travers', () => {
  for (const id of TEMPLATES) for (const variant of [0, 1, 2]) {
    const doc = templatePlan(id);
    doc.items = furnishFloor(doc, { variant });
    livable(doc, doc.items, `${id} ${variant}`);
    complete(doc, `${id} ${variant}`);
  }
});

test('une maison décrite par une IA aussi, pièces ouvertes et en L comprises', () => {
  const homes = [
    { rooms: [
      { name: 'Séjour', box: [0, 0, 7, 5] }, { name: 'Cuisine', box: [7, 0, 10, 3.2], open_to: ['Séjour'] }, { name: 'Entrée', box: [7, 3.2, 10, 5] },
      { name: 'Couloir', box: [0, 5, 10, 6.2] }, { name: 'Chambre parentale', box: [0, 6.2, 4, 10] }, { name: 'Chambre de Léa', box: [4, 6.2, 7, 10] },
      { name: 'Salle de bain', box: [7, 6.2, 10, 8.4] }, { name: 'WC', box: [7, 8.4, 8.2, 10] }, { name: 'Buanderie', box: [8.2, 8.4, 10, 10] },
    ] },
    { rooms: [{ name: 'Living room', points: [[0, 0], [8, 0], [8, 4], [5, 4], [5, 7], [0, 7]] }, { name: 'Dining room', box: [8, 0, 11.5, 4] }, { name: 'Kitchen', box: [5, 4, 9, 7] }, { name: 'Office', box: [9, 4, 11.5, 7] }] },
    { units: 'image', rooms: [{ name: 'Chambre 1', box: [100, 80, 420, 400] }, { name: 'Chambre 2', box: [425, 85, 700, 395] }, { name: 'Salon', box: [98, 408, 705, 900] }, { name: 'SDB', box: [710, 82, 900, 330] }, { name: 'WC', box: [712, 335, 820, 480] }] },
  ];
  homes.forEach((h, i) => {
    const { plan } = planFromBrief(h);
    plan.items = furnishFloor(plan);
    livable(plan, plan.items, `maison ${i}`);
    complete(plan, `maison ${i}`);
  });
});

test('la même demande redonne la même pièce, la suivante en propose une autre', () => {
  const doc = templatePlan('t2'), room = doc.rooms.find((r) => roomTypeOf(r.name) === 'living').id;
  const look = (variant) => furnishRoom(doc, room, { variant }).map((it) => `${it.model}@${it.x},${it.y}`).join();
  assert.equal(look(0), look(0));
  assert.equal(new Set([0, 1, 2, 3].map(look)).size, 4);
});

test('ce qui est déjà là reste, et n’est pas ajouté deux fois', () => {
  const doc = templatePlan('t2'), room = doc.rooms.find((r) => roomTypeOf(r.name) === 'bedroom').id;
  doc.items = [{ id: 'mine', model: 'bedDouble', x: 1.3, y: 6.8, rotation: -90 }, { id: 'lamp', model: 'q_Light_Ceiling3', x: 2, y: 6.5, rotation: 0, entity: 'light.chambre' }];
  const more = furnishRoom(doc, room);
  assert.ok(more.length > 2);
  assert.ok(!more.some((it) => kindOf(it.model) === 'bed'), 'pas de second lit');
  assert.ok(!more.some((it) => catalogItem(it.model).ceiling), 'pas de second plafonnier');
  livable(doc, [...doc.items, ...more], 'chambre déjà meublée');
});

test('ce qui a été vu sur la photo guide le choix', () => {
  const doc = templatePlan('house');
  const of = (type) => doc.rooms.find((r) => roomTypeOf(r.name) === type).id;
  const has = (room, hints, model) => furnishRoom(doc, room, { hints }).some((it) => it.model === model);
  assert.ok(has(of('bathroom'), ['douche'], 'q_Bathroom_Shower1'));
  assert.ok(has(of('bathroom'), ['baignoire'], 'q_Bathroom_Bathtub'));
  assert.ok(has(of('bedroom'), ['lits superposés'], 'q_Bed_Bunk'));
  assert.ok(has(of('living'), ['canapé d’angle'], 'q_Couch_L'));
});

test('on ne meuble pas dans un escalier ni au-dessus de lui', () => {
  const { plan } = planFromBrief({ floors: [
    { name: 'Rez-de-chaussée', rooms: [{ name: 'Salon', box: [0, 0, 7, 5] }], stairs: [{ at: [2.5, 0.7], rotation: 0 }] },
    { name: 'Étage', rooms: [{ name: 'Chambre', box: [0, 0, 7, 5] }] },
  ] });
  const zone = [{ x: 0.75, y: 0.25 }, { x: 4.25, y: 0.25 }, { x: 4.25, y: 1.15 }, { x: 0.75, y: 1.15 }];
  const up = plan.floors[0].doc;
  for (const items of [furnishFloor(plan), furnishFloor(up, { below: plan })]) {
    assert.ok(items.length > 4);
    for (const it of items) { const b = box(it); if (!b.flat && b.lo < 1.9 && !b.top) assert.ok(overlap(b.poly, zone) < 0.03, it.model); }
  }
});

test('une pièce minuscule ou sans porte ne fait rien planter', () => {
  const { plan } = planFromBrief({ rooms: [{ name: 'Placard', box: [0, 0, 0.8, 0.7] }, { name: 'WC', box: [0.8, 0, 1.7, 1.2] }, { name: 'Salon', box: [0, 1.2, 1.7, 2.9] }] }, { complete: false });
  assert.ok(Array.isArray(furnishFloor(plan)));
  assert.deepEqual(furnishRoom(plan, 'inconnue'), []);
  assert.ok(faces(plan).every((f) => pointInPolygon({ x: f.poly[0].x, y: f.poly[0].y }, f.poly) !== null));
});

test('toute la maison se meuble, étage compris, sans toucher aux pièces déjà meublées', () => {
  const { plan } = planFromBrief({ floors: [
    { name: 'Rez-de-chaussée', rooms: [{ name: 'Salon', box: [0, 0, 6, 5] }, { name: 'Cuisine', box: [6, 0, 9.5, 5] }], stairs: [{ at: [4.6, 4.3], rotation: 0 }] },
    { name: 'Étage', rooms: [{ name: 'Chambre 1', box: [0, 0, 5, 5] }, { name: 'Palier', box: [5, 0, 9.5, 5] }] },
  ] });
  const mine = { id: 'mine', model: 'loungeSofa', x: 2, y: 2, rotation: 0 };
  plan.items = [mine];
  const full = furnishHouse(plan);
  assert.deepEqual(full.items.filter((it) => it.x < 6), [mine], 'le salon reste tel quel');
  assert.ok(full.items.some((it) => /kitchen/.test(it.model)), 'la cuisine est meublée');
  assert.ok(full.floors[0].doc.items.some((it) => kindOf(it.model) === 'bed'), 'un lit à l’étage');
  assert.equal(plan.items.length, 1, 'le plan donné n’est pas modifié');
  const ids = [...full.items, ...full.floors[0].doc.items].map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
});
