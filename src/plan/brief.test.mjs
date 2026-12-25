import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readBrief, readLength, readArea, extractJson, BriefError } from './brief-read.mjs';
import { planFromBrief, briefFromPlan, livingArea, roomsBeside } from './brief.mjs';
import { roomTypeOf } from './rooms.mjs';
import { templatePlan, TEMPLATES } from './templates.mjs';
import { faces, roomPolygon, polygonArea, wallEnds, wallLength, isBoundary, openingFits } from './graph.mjs';

const areaOf = (plan, name) => polygonArea(roomPolygon(plan, plan.rooms.find((r) => r.name === name).id));
const near = (a, b, tol = 0.02) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
/** Les noms des deux pièces que relie une ouverture. */
const linked = (plan, o) => {
  const s = roomsBeside(plan, plan.walls.find((w) => w.id === o.wall));
  const name = (id) => plan.rooms.find((r) => r.id === id)?.name ?? 'dehors';
  return [name(s.front), name(s.back)].sort();
};
/** Un plan sain : chaque ouverture tient dans son mur, chaque pièce dans son espace. */
function healthy(plan) {
  for (const o of plan.openings) assert.ok(openingFits(plan, o), `ouverture qui déborde : ${JSON.stringify(o)}`);
  const all = faces(plan);
  assert.equal(plan.rooms.length, all.length, 'une pièce par espace fermé');
  for (const w of plan.walls) assert.ok(wallLength(plan, w) > 0.05, 'mur trop court');
  for (const w of plan.walls) {
    const mine = plan.openings.filter((o) => o.wall === w.id).sort((a, b) => a.offset - b.offset);
    for (let i = 1; i < mine.length; i++) assert.ok(mine[i].offset - mine[i].width / 2 >= mine[i - 1].offset + mine[i - 1].width / 2 - 1e-6, 'ouvertures superposées');
  }
}

test('une longueur se lit comme on l’écrit', () => {
  near(readLength('5,20 m'), 5.2); near(readLength('520 cm'), 5.2); near(readLength(4), 4);
  near(readLength(`17' 3"`), 5.258, 0.001); near(readLength('12 ft'), 3.658, 0.001);
  assert.equal(readLength('beaucoup'), undefined);
  near(readArea('24,5 m²'), 24.5); near(readArea('240 sq ft'), 22.3, 0.01);
});

test('le nom d’une pièce dit ce qu’elle est, en plusieurs langues', () => {
  const cases = {
    'Chambre de Léa': 'bedroom', 'Salle de bain': 'bathroom', 'Salle à manger': 'dining', 'Séjour': 'living', WC: 'toilet',
    'Master bedroom': 'bedroom', Wohnzimmer: 'living', Küche: 'kitchen', Flur: 'corridor', Hallway: 'corridor', Hall: 'entrance',
    Garage: 'garage', 'Cave à vin': 'storage', Baño: 'bathroom', Cocina: 'kitchen', Balcon: 'terrace', Bureau: 'office', Dégagement: 'corridor',
    'Bed 2': 'bedroom', Slaapkamer: 'bedroom', Buanderie: 'laundry',
    'Séjour cuisine': 'living', 'Salle à manger / salon': 'living', Wohnküche: 'living', 'Sala da pranzo': 'dining', Studio: 'living',
  };
  for (const [name, type] of Object.entries(cases)) assert.equal(roomTypeOf(name), type, name);
  assert.equal(roomTypeOf('Pièce 3'), undefined);
});

test('une réponse d’IA se lit malgré ce qui l’entoure', () => {
  const chatty = 'Voici votre plan {approximatif} :\n```json\n{"units":"m", // en mètres\n "rooms":[{"name":"Salon","box":[0,0,5,4],},]}\n```\nBonne journée !';
  const b = readBrief(chatty);
  assert.equal(b.floors[0].rooms[0].name, 'Salon');
  // Coupée au milieu d'une pièce : on garde les complètes.
  const cut = '{"units":"m","rooms":[{"name":"Salon","box":[0,0,5,4]},{"name":"Cuisine","box":[5,0,8';
  assert.equal(readBrief(cut).floors[0].rooms.length, 1);
  // Guillemets simples, clés nues, majuscules de Python.
  assert.equal(readBrief("{rooms: [{'name': 'Salon', 'box': [0, 0, '5 m', '4 m'], 'x': None}]}").floors[0].rooms.length, 1);
  assert.throws(() => extractJson('Désolé, je ne vois pas de plan.'), (e) => e instanceof BriefError && e.reason === 'no-json');
  assert.throws(() => readBrief('{"rooms":[]}'), (e) => e.reason === 'no-rooms');
});

test('les façons d’écrire une pièce se valent', () => {
  const same = [
    { box: [0, 0, 5, 4] }, { x: 0, y: 0, w: 5, h: 4 }, { x: 0, y: 0, width: 5, depth: 4 }, { points: [[0, 0], [5, 0], [5, 4], [0, 4]] },
    { polygon: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }] }, { x1: 0, y1: 0, x2: 5, y2: 4 }, { bbox: [5, 4, 0, 0] },
  ];
  for (const r of same) near(areaOf(planFromBrief({ rooms: [{ name: 'A', ...r }] }).plan, 'A'), 20);
});

test('deux pièces côte à côte partagent leur mur', () => {
  const { plan, report } = planFromBrief({ rooms: [{ name: 'Salon', box: [0, 0, 5, 4] }, { name: 'Cuisine', box: [5.15, 0, 8.15, 4] }] });
  healthy(plan);
  assert.equal(plan.walls.length, 7);
  near(areaOf(plan, 'Salon') + areaOf(plan, 'Cuisine'), 8.15 * 4, 0.05);
  // Rien n'était dit des portes ni des fenêtres : la maison en a quand même.
  assert.ok(plan.openings.some((o) => linked(plan, o).join() === 'Cuisine,Salon'), 'une porte entre les deux');
  assert.ok(plan.openings.some((o) => o.kind === 'door' && linked(plan, o).includes('dehors')), 'une entrée');
  assert.ok(report.windows >= 2);
});

test('des mesures exactes restent exactes', () => {
  const { plan, report } = planFromBrief({ units: 'm', rooms: [{ name: 'Salon', box: [0, 0, 5.37, 4.12] }, { name: 'Chambre', box: [5.37, 0, 8.9, 3.05] }] });
  assert.equal(report.scale, 'given');
  near(areaOf(plan, 'Salon'), 5.37 * 4.12, 1e-6);
  near(areaOf(plan, 'Chambre'), 3.53 * 3.05, 1e-6);
});

test('sur une photo, l’échelle vient des mesures écrites', () => {
  // Une maison de 10 m sur 8, vue sur 800 unités de large, avec les écarts d'une IA.
  const { plan, report } = planFromBrief({
    units: 'image',
    rooms: [
      { name: 'Séjour', box: [100, 100, 496, 420], area_m2: 20 },
      { name: 'Cuisine', box: [508, 104, 900, 416], area_m2: '19,6 m²' },
      { name: 'Chambre', box: [102, 431, 501, 738], size: '5,00 x 3,85' },
      { name: 'Salle de bain', box: [512, 428, 898, 741] },
    ],
  });
  healthy(plan);
  assert.equal(report.scale, 'measured');
  assert.equal(plan.rooms.length, 4);
  // Quatre pièces en croix : un seul point central, pas quatre.
  assert.equal(plan.nodes.length, 9);
  near(livingArea(plan), 80, 2.5);
});

test('sans aucune mesure, l’échelle se devine à la taille des pièces', () => {
  const { report, plan } = planFromBrief({ units: 'image', rooms: [{ name: 'Chambre 1', box: [0, 0, 350, 330] }, { name: 'Chambre 2', box: [360, 0, 700, 330] }, { name: 'Salon', box: [0, 340, 700, 800] }] });
  assert.equal(report.scale, 'guessed');
  near(areaOf(plan, 'Chambre 1'), 11.5, 1.5);
});

test('un salon en L donné par son rectangle laisse sa place à la cuisine', () => {
  const { plan } = planFromBrief({ rooms: [{ name: 'Salon', box: [0, 0, 8, 6] }, { name: 'Cuisine', box: [5, 0, 8, 3] }] });
  healthy(plan);
  near(areaOf(plan, 'Cuisine'), 9);
  near(areaOf(plan, 'Salon'), 39);
});

test('l’espace oublié entre les pièces devient un couloir', () => {
  const { plan } = planFromBrief({
    rooms: [
      { name: 'Salon', box: [0, 0, 8, 4] }, { name: 'Chambre', box: [0, 5.2, 4, 9] }, { name: 'Bureau', box: [4, 5.2, 8, 9] },
      { name: 'Entrée', box: [-1.5, 0, 0, 9] }, { name: 'Garage', box: [8, 0, 11, 9] },
    ],
  });
  healthy(plan);
  const extra = plan.rooms.find((r) => !['Salon', 'Chambre', 'Bureau', 'Entrée', 'Garage'].includes(r.name));
  assert.ok(extra, 'une pièce de plus');
  assert.equal(roomTypeOf(extra.name), 'corridor');
  near(areaOf(plan, extra.name), 9.6, 0.05);
});

test('une cuisine ouverte n’a pas de mur avec le salon', () => {
  for (const how of [
    { openings: [{ type: 'open', between: ['Salon', 'Cuisine'] }] },
    { rooms: [{ name: 'Salon', box: [0, 0, 5, 4], open_to: ['Cuisine'] }, { name: 'Cuisine', box: [5, 0, 8, 4] }] },
  ]) {
    const { plan } = planFromBrief({ rooms: [{ name: 'Salon', box: [0, 0, 5, 4] }, { name: 'Cuisine', box: [5, 0, 8, 4] }], ...how });
    const between = plan.walls.filter((w) => { const s = roomsBeside(plan, w); return s.front && s.back; });
    assert.equal(between.length, 1);
    assert.ok(isBoundary(plan, between[0]));
    assert.equal(plan.rooms.length, 2);
  }
});

test('portes et fenêtres vont sur le bon mur', () => {
  const { plan, report } = planFromBrief({
    rooms: [{ name: 'Salon', box: [0, 0, 5, 4] }, { name: 'Cuisine', box: [5, 0, 8, 4] }, { name: 'Chambre', box: [0, 4, 5, 7.5] }],
    openings: [
      { type: 'door', at: [5.2, 1.1], between: ['Salon', 'Cuisine'], width_m: 0.8 },
      { type: 'door', between: ['Salon', 'Chambre'] },
      { type: 'window', at: [2.4, 0.3], width_m: 1.6 },
      { type: 'window', room: 'Chambre', side: 'left' },
      { type: 'front door', room: 'Cuisine', side: 'right' },
      { type: 'window', at: [40, 40] },
    ],
  });
  healthy(plan);
  assert.equal(report.dropped, 1);
  const kinds = plan.openings.map((o) => `${o.kind}:${linked(plan, o).join('+')}`).sort();
  assert.deepEqual(kinds, ['door:Chambre+Salon', 'door:Cuisine+Salon', 'door:Cuisine+dehors', 'window:Chambre+dehors', 'window:Salon+dehors']);
  const entry = plan.openings.find((o) => o.style === 'entry');
  assert.deepEqual(linked(plan, entry), ['Cuisine', 'dehors']);
  // La fenêtre de gauche est bien à gauche.
  const left = plan.openings.find((o) => o.kind === 'window' && linked(plan, o).includes('Chambre'));
  const [a, b] = wallEnds(plan, plan.walls.find((w) => w.id === left.wall));
  assert.ok(a.x === 0 && b.x === 0);
});

test('une porte s’ouvre dans la chambre, pas dans le couloir', () => {
  const { plan } = planFromBrief({ rooms: [{ name: 'Couloir', box: [0, 0, 6, 1.2] }, { name: 'Chambre', box: [0, 1.2, 6, 5] }], openings: [{ type: 'door', at: [1, 1.2] }] });
  const o = plan.openings[0], w = plan.walls.find((q) => q.id === o.wall), s = roomsBeside(plan, w);
  assert.equal(plan.rooms.find((r) => r.id === (o.swing === 'front' ? s.front : s.back)).name, 'Chambre');
  // Près d'un coin, les gonds sont contre ce coin : la porte s'ouvre le long du mur.
  const [a, b] = wallEnds(plan, w);
  const hinge = o.hinge === 'start' ? a : b;
  assert.equal(hinge.x, 0);
});

test('trop d’ouvertures sur un mur se serrent sans se chevaucher', () => {
  const { plan } = planFromBrief({
    rooms: [{ name: 'Salon', box: [0, 0, 4, 4] }],
    openings: [{ type: 'window', at: [1, 0], width_m: 1.5 }, { type: 'window', at: [1.8, 0], width_m: 1.5 }, { type: 'door', at: [3.6, 0] }, { type: 'window', at: [2.5, 0], width_m: 1.5 }],
  });
  healthy(plan);
  assert.ok(plan.openings.some((o) => o.kind === 'door'));
});

test('décrire un plan puis le relire redonne le même plan', () => {
  for (const id of TEMPLATES) {
    const plan = templatePlan(id);
    const text = JSON.stringify(briefFromPlan(plan));
    const again = planFromBrief(text, { base: plan }).plan;
    healthy(again);
    assert.equal(again.rooms.length, plan.rooms.length, `${id} : pièces`);
    assert.equal(again.walls.length, plan.walls.length, `${id} : murs`);
    assert.deepEqual(again.rooms.map((r) => r.name).sort(), plan.rooms.map((r) => r.name).sort());
    near(livingArea(again), livingArea(plan), 0.05);
    const kinds = (p) => p.openings.map((o) => `${o.kind} ${linked(p, o).join('+')} ${o.width}`).sort();
    assert.deepEqual(kinds(again), kinds(plan), `${id} : ouvertures`);
    // Chaque porte garde son sens, même si son mur a été retracé à l'envers.
    const side = (p, o) => { const s = roomsBeside(p, p.walls.find((w) => w.id === o.wall)); return p.rooms.find((r) => r.id === s[o.swing])?.name ?? 'dehors'; };
    const doors = (p) => p.openings.filter((o) => o.kind === 'door').map((o) => side(p, o)).sort();
    assert.deepEqual(doors(again), doors(plan), `${id} : sens des portes`);
  }
});

test('modifier une maison garde ses couleurs et ses meubles', () => {
  const plan = templatePlan('t2');
  plan.rooms.find((r) => r.name === 'Living room' || r.name === 'Salon').wall = '#8fa3b5';
  const kitchen = plan.rooms.find((r) => ['Kitchen', 'Cuisine'].includes(r.name)).name;
  plan.items = [{ id: 'fridge', model: 'kitchenFridge', x: 8.1, y: 0.5, rotation: 0 }];
  const asked = briefFromPlan(plan);
  // « La cuisine fait 4 m de large » : son bord droit recule d'un mètre.
  const room = asked.floors[0].rooms.find((r) => r.name === kitchen);
  room.box[2] += 1;
  const { plan: next } = planFromBrief(asked, { base: plan });
  healthy(next);
  near(areaOf(next, kitchen), areaOf(plan, kitchen) + 3, 0.05);
  assert.ok(next.rooms.some((r) => r.wall === '#8fa3b5'));
  // Le frigo reste contre son mur.
  near(next.items[0].x, 9.1);
});

test('deux niveaux dessinés côte à côte se superposent', () => {
  const { plan, report } = planFromBrief({
    units: 'image', width_m: 18,
    floors: [
      { name: 'Étage', rooms: [{ name: 'Chambre', box: [600, 100, 1000, 400] }] },
      { name: 'Rez-de-chaussée', rooms: [{ name: 'Salon', box: [0, 100, 400, 400] }, { name: 'Garage', box: [400, 100, 500, 400] }], stairs: [{ at: [60, 200], direction: 'down' }] },
      { name: 'Sous-sol', rooms: [{ name: 'Cave', box: [0, 600, 400, 900] }] },
    ],
  });
  assert.equal(report.floors, 3);
  assert.equal(plan.groundName, 'Rez-de-chaussée');
  assert.deepEqual(plan.floors.map((f) => [f.name, f.elevation]), [['Sous-sol', -2.7], ['Étage', 2.7]]);
  const xs = (doc) => [Math.min(...doc.nodes.map((n) => n.x)), Math.max(...doc.nodes.map((n) => n.x))];
  assert.equal(xs(plan)[0], 0);
  near(xs(plan.floors[1].doc)[0], 0);
  near(xs(plan.floors[0].doc)[0], 0);
  assert.equal(plan.stairs.length, 1);
  assert.equal(plan.stairs[0].rotation, 90);
});

test('la porte d’entrée ne donne pas sur le flanc de l’escalier', () => {
  const { plan } = planFromBrief({ floors: [
    { name: 'Rez-de-chaussée', rooms: [{ name: 'Salon', box: [0, 0, 7, 5] }], stairs: [{ at: [2.5, 0.7], rotation: 0 }] },
    { name: 'Étage', rooms: [{ name: 'Chambre', box: [0, 0, 7, 5] }] },
  ] });
  const door = plan.openings.find((o) => o.kind === 'door');
  const [a, b] = wallEnds(plan, plan.walls.find((w) => w.id === door.wall));
  const l = Math.hypot(b.x - a.x, b.y - a.y), at = { x: a.x + ((b.x - a.x) * door.offset) / l, y: a.y + ((b.y - a.y) * door.offset) / l };
  assert.ok(at.y > 1.5 || at.x > 5, JSON.stringify(at));
});

test('un mur en biais est gardé tel quel', () => {
  const { plan } = planFromBrief({ rooms: [{ name: 'Salon', points: [[0, 0], [6, 0], [4, 4], [0, 4]] }, { name: 'Bureau', points: [[6, 0], [9, 0], [9, 4], [4.1, 4]] }] });
  assert.equal(plan.rooms.length, 2);
  near(areaOf(plan, 'Salon'), 20, 0.3);
  near(areaOf(plan, 'Bureau'), 16, 0.5);
});

test('les murs vus sur l’image corrigent l’IA', () => {
  const rooms = [{ name: 'Salon', box: [105, 95, 470, 410] }, { name: 'Chambre', box: [485, 110, 905, 402] }];
  const guides = {
    x: [{ v: 100, lo: 100, hi: 400 }, { v: 500, lo: 100, hi: 400 }, { v: 900, lo: 100, hi: 400 }],
    y: [{ v: 100, lo: 100, hi: 900 }, { v: 400, lo: 100, hi: 900 }],
  };
  const { plan, report } = planFromBrief({ units: 'image', width_m: 8, rooms }, { guides });
  assert.equal(plan.rooms.length, 2);
  near(areaOf(plan, 'Salon') / areaOf(plan, 'Chambre'), 1, 0.01);
  near(report.unit, 0.01);
});

/** Les pièces qu'on peut atteindre à pied, depuis la première. */
function reachable(plan) {
  const next = new Map(plan.rooms.map((r) => [r.id, []]));
  const link = (w) => { const s = roomsBeside(plan, w); if (s.front && s.back) { next.get(s.front).push(s.back); next.get(s.back).push(s.front); } };
  for (const o of plan.openings) if (o.kind !== 'window') link(plan.walls.find((w) => w.id === o.wall));
  for (const w of plan.walls) if (isBoundary(plan, w)) link(w);
  const seen = new Set([plan.rooms[0].id]);
  for (const id of seen) next.get(id).forEach((n) => seen.add(n));
  return seen;
}

test('une description qui oublie des portes : chaque pièce reste accessible', () => {
  const rooms = [
    { name: 'Séjour', box: [0, 0, 6, 5] }, { name: 'Entrée', box: [6, 0, 9, 5] }, { name: 'WC', box: [0, 5, 1.4, 8] },
    { name: 'Bureau', box: [1.4, 5, 6, 8] }, { name: 'Garage', box: [6, 5, 9, 11] },
  ];
  const openings = [{ type: 'door', at: [9, 2.5], between: ['Entrée', 'outside'], entry: true }, { type: 'passage', at: [6, 2.5], between: ['Séjour', 'Entrée'] }];
  const { plan, report } = planFromBrief({ rooms, openings });
  healthy(plan);
  assert.equal(reachable(plan).size, 5);
  assert.equal(plan.openings.filter((o) => o.kind === 'door' || o.kind === 'passage').length, openings.length + 3);
  assert.ok(report.added > 3, 'des fenêtres aussi : la description n’en donnait aucune');
  assert.equal(plan.openings.filter((o) => o.kind === 'door' && linked(plan, o).includes('dehors')).length, 1, 'une seule entrée');
  // Un garage qui a déjà sa porte dehors n'en reçoit pas une dans la maison.
  const { plan: own } = planFromBrief({ rooms, openings: [...openings, { type: 'door', at: [7.5, 11], between: ['Garage', 'outside'], width_m: 2.4 }] });
  assert.ok(!own.openings.some((o) => { const l = linked(own, o); return l.includes('Garage') && !l.includes('dehors'); }));
});

test('une pièce ajoutée d’une phrase reçoit porte et fenêtre, le reste ne bouge pas', () => {
  const plan = templatePlan('t2'), asked = briefFromPlan(plan);
  const before = plan.openings.length;
  asked.floors[0].rooms.push({ name: 'Bureau', type: 'office', box: [0, -3.5, 5.5, 0] });
  const { plan: next } = planFromBrief(asked, { base: plan });
  healthy(next);
  assert.equal(next.rooms.length, plan.rooms.length + 1);
  assert.equal(reachable(next).size, next.rooms.length);
  const own = next.openings.filter((o) => linked(next, o).includes('Bureau'));
  assert.ok(own.some((o) => o.kind === 'window' || o.kind === 'slider'));
  assert.ok(next.openings.length - before <= 3, `${next.openings.length - before} ouvertures de plus`);
});

test('un espace oublié entre des pièces ouvertes ne bloque pas la construction', () => {
  // Un mur en biais, et quatre pièces autour d'un vide : il devient un espace que la réponse ne nomme pas.
  const ring = { units: 'm', floors: [{ rooms: [
    { name: 'Salon', box: [0, 0, 6, 2] }, { name: 'Pièce 6', box: [4, 2, 6, 6] }, { name: 'Pièce 7', points: [[0, 4], [4, 4], [4, 6], [1, 6], [0, 5]] }, { name: 'Bureau', box: [0, 2, 2, 4] },
  ], openings: [{ type: 'open', between: ['Salon', 'Pièce 6'] }, { type: 'open', between: ['Pièce 7', 'Pièce 6'] }] }] };
  const { plan } = planFromBrief(readBrief(ring), {});
  for (const name of ['Salon', 'Pièce 6', 'Pièce 7', 'Bureau']) assert.ok(plan.rooms.some((r) => r.name === name), name);
  assert.ok(plan.walls.some((w) => isBoundary(plan, w)), 'les pièces ouvertes le restent');
});

test('une pièce retirée emporte ses meubles, pas une lampe reliée', () => {
  const plan = templatePlan('t2'), room = plan.rooms.find((r) => roomTypeOf(r.name) === 'toilet');
  const at = { x: room.seed.x, y: room.seed.y, rotation: 0 };
  plan.items = [{ id: 'wc', model: 'q_Bathroom_Toilet', ...at }, { id: 'lampe', model: 'q_Light_Ceiling3', ...at, entity: 'light.wc' }, { id: 'lit', model: 'bedDouble', x: 1.3, y: 6.8, rotation: 0 }];
  const asked = briefFromPlan(plan);
  asked.floors[0].rooms = asked.floors[0].rooms.filter((r) => r.name !== room.name);
  assert.deepEqual(planFromBrief(asked, { base: plan }).plan.items.map((i) => i.id), ['lampe', 'lit']);
});

test('une mesure donnée par la personne fixe l’échelle', () => {
  const rooms = [{ name: 'Salon', box: [100, 100, 600, 500] }, { name: 'Chambre', box: [600, 100, 900, 500] }];
  const { report } = planFromBrief({ units: 'image', rooms });
  assert.equal(report.scale, 'guessed');
  const { plan, report: known } = planFromBrief({ units: 'image', rooms }, { unit: 0.012 });
  assert.equal(known.scale, 'measured');
  near(areaOf(plan, 'Salon'), 6 * 4.8, 0.05);
});

test('décrire une maison : le lecteur de l’intégration (Python) donne la même chose', () => {
  // checks/test_assistant.py vérifie le même exemple : trois niveaux, une pièce en L, cinq lampes.
  const { plan, brief } = JSON.parse(readFileSync('checks/fixtures/home.json', 'utf8'));
  const said = JSON.parse(JSON.stringify(briefFromPlan(plan)));
  for (const f of said.floors) for (const r of f.rooms) delete r.type;
  assert.deepEqual(said, brief);
  assert.deepEqual(said.floors.map((f) => [f.name, f.level]), [['Sous-sol', -1], ['RDC', 0], ['Étage', 1]]);
  // Et la relire remet chaque niveau à sa place.
  const again = planFromBrief(said, { base: plan });
  assert.equal(again.report.dropped, 0);
  assert.deepEqual(again.plan.floors.map((f) => [f.name, Math.sign(f.elevation), f.doc.rooms.length]), [['Sous-sol', -1, 1], ['Étage', 1, 5]]);
  assert.equal(again.plan.groundName, 'RDC');
});
