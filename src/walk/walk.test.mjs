import test from 'node:test';
import assert from 'node:assert/strict';
import { Ground, yawTo, aheadOf, flightOf } from './ground.mjs';
import { Walker, EYE } from './walker.mjs';
import { arrange } from '../plan/arrange.mjs';
import { readWords } from '../plan/describe.mjs';
import { planFromBrief } from '../plan/brief.mjs';
import { floorViews, nextFloor } from '../plan/floors.mjs';
import { furnishHouse } from '../plan/furnish.mjs';
import { planRooms } from '../plan/room-views.mjs';
import { pointInPolygon } from '../plan/geometry.mjs';
import { layout, toPlan } from '../plan/stairs.mjs';
import { entranceOf } from './way-in.mjs';

const NAMES = { living: 'Salon', kitchen: 'Cuisine', bedroom: 'Chambre', bathroom: 'Salle de bain', toilet: 'WC', entrance: 'Entrée', office: 'Bureau', corridor: 'Couloir', garage: 'Garage', laundry: 'Buanderie', dining: 'Salle à manger', terrace: 'Terrasse', storage: 'Rangement', landing: 'Palier', basement: 'Sous-sol', floor: 'Étage' };
const home = (text, idea = 0) => furnishHouse(planFromBrief(arrange(readWords(text).wish, (k) => NAMES[k], idea).brief).plan);
const groundOf = (plan, v) => {
  const up = nextFloor(plan, v.index, 1), low = nextFloor(plan, v.index, -1);
  return new Ground(v.doc, { outside: v.index === 0, rise: up ? up.elevation - v.elevation : undefined, from: low ? { stairs: low.doc.stairs ?? [], rise: v.elevation - low.elevation } : undefined });
};
const near = (a, b, d) => Math.hypot(a.x - b.x, a.y - b.y) <= d;

/** Deux pièces de 4 × 4 m, une porte au milieu du mur commun. */
const pair = (more = {}) => ({
  version: 2, wallHeight: 2.5, wallThickness: 0.15,
  nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 4, y: 0 }, { id: 'c', x: 8, y: 0 }, { id: 'd', x: 8, y: 4 }, { id: 'e', x: 4, y: 4 }, { id: 'f', x: 0, y: 4 }],
  walls: [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e'], ['e', 'f'], ['f', 'a'], ['b', 'e']].map(([a, b], i) => ({ id: `w${i}`, a, b })),
  rooms: [{ id: 'g', name: 'Gauche', seed: { x: 2, y: 2 } }, { id: 'd', name: 'Droite', seed: { x: 6, y: 2 } }],
  openings: [
    { id: 'p', kind: 'door', wall: 'w6', offset: 2, width: 0.83, height: 2.04, sill: 0, hinge: 'start', swing: 'front' },
    { id: 'f', kind: 'window', wall: 'w0', offset: 2, width: 1.2, height: 1.25, sill: 0.9, hinge: 'start', swing: 'back' },
    { id: 's', kind: 'door', wall: 'w5', offset: 2, width: 0.9, height: 2.04, sill: 0, hinge: 'start', swing: 'front' },
  ],
  ...more,
});
const shut = () => true, open = () => false;

test('on ne traverse pas un mur, on passe par la porte', () => {
  const g = new Ground(pair(), { outside: true });
  const line = g.path({ x: 1, y: 0.8 }, { x: 7, y: 0.8 });
  assert.ok(line);
  const cross = line.findIndex((p) => p.x > 4), a = line[cross - 1], b = line[cross];
  const y = a.y + ((b.y - a.y) * (4 - a.x)) / (b.x - a.x);
  assert.ok(Math.abs(y - 2) < 0.25, `par la porte (${y})`);
  assert.equal(g.gateAt({ x: 4, y: 2 })?.id, 'p');
  assert.equal(g.passes({ x: 4, y: 0.8 }), false);
  // Sans porte, pas de chemin ; dehors, on fait le tour par la porte d’entrée.
  const closed = pair({ openings: [] });
  assert.equal(new Ground(closed, { outside: true }).path({ x: 1, y: 1 }, { x: 7, y: 1 }), null);
  assert.ok(g.path({ x: -2, y: 2 }, { x: 7, y: 1 }));
});

test('les diagonales ne passent pas entre deux cases d’une cloison fine', () => {
  const d = pair({ wallThickness: 0.05, openings: [], nodes: pair().nodes.map((n) => { const a = 0.6; return { ...n, x: n.x * Math.cos(a) - n.y * Math.sin(a), y: n.x * Math.sin(a) + n.y * Math.cos(a) }; }) });
  const turn = (x, y) => ({ x: x * Math.cos(0.6) - y * Math.sin(0.6), y: x * Math.sin(0.6) + y * Math.cos(0.6) });
  const g = new Ground(d, { outside: true });
  assert.equal(g.path(turn(1, 2), turn(7, 2)), null);
  assert.equal(g.path(turn(1, 2), turn(-2, 2)), null);
  assert.ok(g.path(turn(1, 1), turn(3, 3)));
});

test('un meuble se contourne, mais ne barre jamais la route', () => {
  const table = { id: 't', model: 'x', x: 2, y: 2, rotation: 0, size: [1.2, 1.2, 0.75] };
  const g = new Ground(pair({ items: [table] }), { outside: false });
  const line = g.path({ x: 0.6, y: 2 }, { x: 3.4, y: 2 });
  for (let i = 1; i < line.length; i++) for (let k = 0; k <= 20; k++) {
    const p = { x: line[i - 1].x + ((line[i].x - line[i - 1].x) * k) / 20, y: line[i - 1].y + ((line[i].y - line[i - 1].y) * k) / 20 };
    assert.ok(Math.abs(p.x - 2) > 0.6 || Math.abs(p.y - 2) > 0.6, 'à côté de la table');
  }
  const wall = { id: 'm', model: 'x', x: 2, y: 2, rotation: 0, size: [0.6, 3.9, 2] };
  assert.ok(new Ground(pair({ items: [wall] }), { outside: false }).path({ x: 0.6, y: 2 }, { x: 3.4, y: 2 }), 'une pièce trop meublée reste ouverte');
  // Un lustre et un tapis ne gênent personne.
  const soft = new Ground(pair({ items: [{ ...table, elevation: 1.9 }, { ...table, id: 'r', size: [2, 2, 0.02] }] }), { outside: false });
  assert.ok(soft.stands({ x: 2, y: 2 }));
});

test('ce qu’on montre du doigt : sol, mur, porte, au-dessus d’une porte', () => {
  const g = new Ground(pair(), { outside: true });
  const from = { x: 6.5, y: 2 }, aim = (x, y, h, s = shut) => { const L = Math.hypot(x - from.x, y - from.y, h - EYE); return g.aim(from, EYE, { x: (x - from.x) / L, y: (y - from.y) / L, h: (h - EYE) / L }, s); };
  const floor = aim(5, 2.5, 0);
  assert.equal(floor.kind, 'floor');
  assert.ok(near(floor.at, { x: 5, y: 2.5 }, 0.1));
  const door = aim(4, 2, 1);
  assert.equal(door.kind, 'gate');
  assert.ok(door.at.x < 3.2, 'de l’autre côté');
  // Ouverte, on voit le sol d’en face, et c’est lui qu’on montre.
  assert.equal(aim(2, 2, 0, open).kind, 'floor');
  assert.equal(aim(4, 2, 2.3).kind, 'wall');
  assert.equal(aim(4, 0.7, 1.2).kind, 'wall');
  assert.ok(aim(4, 0.7, 1.2).at.x > 4, 'du bon côté du mur');
  assert.ok(g.sees(from, { x: 7, y: 3 }, shut));
  assert.ok(!g.sees(from, { x: 1, y: 2 }, shut));
  assert.ok(g.sees(from, { x: 1, y: 2 }, open));
  assert.ok(g.sees(from, { x: 4.05, y: 0.7 }, shut), 'un interrupteur sur le mur se voit');
});

test('regard et direction parlent la même langue que la caméra', () => {
  for (const yaw of [0, 0.7, -2, 3]) { const d = aheadOf(yaw), y = yawTo({ x: 1, y: 1 }, { x: 1 + d.x, y: 1 + d.y }); assert.ok(Math.abs(Math.sin(y - yaw)) < 1e-9 && Math.cos(y - yaw) > 0); }
  assert.deepEqual([aheadOf(0).x + 0, aheadOf(0).y], [0, -1]);
});

test('le visiteur arrive, attend la porte, puis elle se referme derrière lui', () => {
  const g = new Ground(pair(), { outside: true }), w = new Walker();
  w.put({ x: 1, y: 1 }, 0, 0);
  let done = 0, angle = 0, closest = 9;
  assert.ok(w.go(g, { x: 7, y: 3 }, { look: true, done: () => { done++; } }));
  let t = 0;
  for (; t < 30 && w.walking; t += 1 / 30) {
    const wants = w.wants(g).includes('p');
    angle = Math.min(1, Math.max(0, angle + (wants ? 1 : -1) / 30 / 1.2));
    w.step(1 / 30, g, () => angle);
    assert.ok(g.passes(w.at), `dans un mur à ${t.toFixed(2)} s`);
    if (angle < 0.7 && w.x < 4) closest = Math.min(closest, Math.hypot(w.x - 4, w.y - 2));
  }
  assert.equal(done, 1);
  assert.ok(near(w.at, { x: 7, y: 3 }, 0.05));
  assert.ok(closest > 0.9, `trop près d’une porte fermée (${closest})`);
  assert.ok(t > 3 && t < 9, `${t} s`);
  assert.deepEqual(w.wants(g), []);
});

test('en entrant, on regarde devant soi, vers la maison', () => {
  for (const text of ['T4 85 m² avec cellier', 'T2 45 m²', 'maison 5 chambres 140 m² avec étage']) {
    const plan = home(text), g = groundOf(plan, floorViews(plan)[0]), way = entranceOf(floorViews(plan)[0].doc), ahead = { x: -way.out.x, y: -way.out.y };
    const p = { x: way.at.x + ahead.x * 1.4, y: way.at.y + ahead.y * 1.4 }, yaw = g.lookAhead(p, ahead), d = aheadOf(yaw);
    assert.ok(d.x * ahead.x + d.y * ahead.y > 0.65, `${text} : tourné vers la porte`);
  }
});

test('au clavier, on glisse le long des murs sans jamais les traverser', () => {
  const plan = home('T4 85 m² avec cellier'), g = groundOf(plan, floorViews(plan)[0]), w = new Walker(), rooms = planRooms(plan);
  const spot = g.bestSpot(rooms[0].poly);
  w.put(spot, 0, spot.yaw);
  let far = 0, seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) {
    if (i % 40 === 0) { w.keys.ahead = rand() < 0.85 ? 1 : -1; w.keys.side = rand() < 0.3 ? (rand() < 0.5 ? -1 : 1) : 0; w.keys.turn = rand() < 0.5 ? (rand() < 0.5 ? -1 : 1) : 0; }
    const before = w.at;
    w.step(1 / 30, g, () => 1);
    assert.ok(g.passes(w.at), 'dans un mur');
    far += Math.hypot(w.x - before.x, w.y - before.y);
  }
  assert.ok(far > 25, `on avance vraiment (${far.toFixed(0)} m)`);
});

test('chaque pièce de chaque maison se visite, meubles compris, et on y tient debout', () => {
  const texts = ['studio de 25 m²', 'T3 de 70 m² avec balcon', 'T5 110 m²', 'Maison de plain-pied 4 chambres, bureau, garage, terrasse, 130 m²',
    'Maison de 120 m² à étage : salon de 35 m², cuisine de 12 m², wc et garage, à l’étage trois chambres et une salle de bain', 'maison de 140 m² à étage avec sous-sol, 4 chambres', 'maison sur 3 niveaux, 160 m², 5 chambres'];
  let rooms = 0;
  for (const text of texts) for (const idea of [0, 1]) {
    const plan = home(text, idea);
    for (const v of floorViews(plan)) {
      const g = groundOf(plan, v), list = planRooms(v.doc), hall = g.bestSpot(list[0].poly);
      assert.ok(hall, `${text} : rien où se tenir`);
      for (const r of list) {
        const s = g.bestSpot(r.poly, hall);
        assert.ok(s, `${text} (${idea}) ${v.name} : ${r.name} sans place où se tenir`);
        assert.ok(pointInPolygon(s, r.poly));
        assert.ok(g.path(hall, s), `${text} (${idea}) ${v.name} : ${r.name} inaccessible`);
        rooms++;
      }
    }
  }
  assert.ok(rooms > 100, String(rooms));
});

test('on monte et on redescend l’escalier, de n’importe quelle forme', () => {
  for (const text of ['duplex 90 m2, 3 chambres', 'maison de 140 m² à étage avec sous-sol, 4 chambres']) {
    const plan = home(text), [low] = floorViews(plan), high = nextFloor(plan, 0, 1), rise = high.elevation;
    for (const shape of ['straight', 'l', 'u', 'spiral', undefined]) for (const turn of [undefined, 'left']) {
      const doc = { ...low.doc, stairs: low.doc.stairs.map((s) => (shape ? { ...s, shape, turn, width: shape === 'spiral' ? 0.8 : s.width } : s)) };
      const f = flightOf(doc.stairs[0], rise);
      assert.equal(f.line[0].h, 0);
      assert.ok(Math.abs(f.line[f.line.length - 1].h - rise) < 1e-9);
      for (let i = 1; i < f.line.length; i++) {
        assert.ok(f.line[i].h >= f.line[i - 1].h);
        assert.ok(Math.hypot(f.line[i].x - f.line[i - 1].x, f.line[i].y - f.line[i - 1].y) < 1.3, `${shape} : un saut`);
      }
      // La ligne reste sur les marches.
      const steps = layout(doc.stairs[0], rise).steps.map((st) => st.poly.map((p) => toPlan(doc.stairs[0], p)));
      for (const p of f.line.slice(2, -2)) assert.ok(steps.some((s) => pointInPolygon(p, s)), `${shape} : à côté des marches`);
    }
    // Avec l’escalier de la maison : du salon au palier, puis retour.
    const down = groundOf(plan, low), up = groundOf(plan, high), w = new Walker(), spot = down.bestSpot(planRooms(low.doc)[0].poly);
    w.put(spot, 0, spot.yaw);
    let onto = 0, top = 0;
    assert.ok(w.climb(down, down.up[0], true, 0, { onto: () => { onto++; }, done: () => { top++; } }), text);
    for (let t = 0; t < 60 && w.walking; t += 1 / 30) w.step(1 / 30, down, () => 1);
    assert.deepEqual([onto, top], [1, 1]);
    assert.ok(Math.abs(w.alt - rise) < 1e-6);
    assert.ok(up.nearest(w.at, undefined, 0.8), 'on arrive sur le palier');
    const beds = planRooms(high.doc);
    for (const r of beds) assert.ok(w.go(up, up.bestSpot(r.poly, w.at)), `${text} : ${r.name} depuis l’escalier`);
    w.halt();
    assert.ok(w.climb(up, up.down[0], false, 0, {}));
    for (let t = 0; t < 60 && w.walking; t += 1 / 30) w.step(1 / 30, up, () => 1);
    assert.ok(Math.abs(w.alt) < 1e-6);
    assert.ok(down.nearest(w.at, undefined, 0.8), 'on arrive au pied');
  }
});

test('un niveau se prépare en un instant', () => {
  const plan = home('Grande maison à étage, salon, salle à manger, cuisine, 5 chambres, 2 salles de bain, bureau, buanderie, garage double');
  const t0 = performance.now(), g = groundOf(plan, floorViews(plan)[0]), t1 = performance.now(), rooms = planRooms(plan).map((r) => g.bestSpot(r.poly)), t2 = performance.now();
  const far = g.path(rooms[0], rooms[rooms.length - 1]), t3 = performance.now();
  assert.ok(far);
  // Large : une tablette est dix fois plus lente que cet ordinateur.
  assert.ok(t1 - t0 < 250 && t2 - t1 < 400 && t3 - t2 < 120, `${(t1 - t0).toFixed(0)} / ${(t2 - t1).toFixed(0)} / ${(t3 - t2).toFixed(0)} ms`);
  console.log(`# grille ${g.w} × ${g.h} en ${(t1 - t0).toFixed(0)} ms, ${rooms.length} points de vue en ${(t2 - t1).toFixed(0)} ms, un chemin en ${(t3 - t2).toFixed(1)} ms`);
});
