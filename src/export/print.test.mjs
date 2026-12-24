import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { SCALES, arrange, printPieces, reach, scalesFor, standing } from './print.mjs';
import { heights, relief } from './relief.mjs';
import { leaks } from './solid.mjs';
import { fileName, stl, stlFiles, threeMf } from './files.mjs';
import { addFloor, floorDoc, withFloorDoc } from '../plan/floors.mjs';
import { addRect, addWall, reconcileRooms } from '../plan/graph.mjs';
import { TEMPLATES, templatePlan } from '../plan/templates.mjs';

const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const emptyPlan = () => ({ version: 2, wallHeight: 2.5, wallThickness: 0.15, nodes: [], walls: [], rooms: [], openings: [], items: [] });
let n = 0;
/** 8 × 6 m, une cloison, une porte, une fenêtre. */
function house() {
  const plan = emptyPlan();
  addRect(plan, 0, 0, 8, 6);
  addWall(plan, { x: 5, y: 0 }, { x: 5, y: 6 });
  reconcileRooms(plan, () => `Pièce ${++n}`, () => '#caa');
  const y6 = plan.walls.filter((w) => [w.a, w.b].every((id) => plan.nodes.find((q) => q.id === id).y === 6));
  plan.openings.push({ id: 'p', wall: y6[0].id, kind: 'door', offset: 1, width: 0.9, height: 2.1, sill: 0, hinge: 'start', swing: 'front' });
  plan.openings.push({ id: 'f', wall: y6[1].id, kind: 'window', offset: 1.5, width: 1.2, height: 1.2, sill: 0.9, hinge: 'start', swing: 'front' });
  return plan;
}
/** L'étage : la moitié gauche seulement. */
function tall(extra = {}) {
  const base = house();
  base.stairs = [{ id: 's', x: 2.5, y: 2, rotation: 0, width: 0.9 }];
  const { plan, index } = addFloor(base, 'Étage'), up = { ...floorDoc(plan, index), walls: [], nodes: [], rooms: [], openings: [], stairs: [] };
  addRect(up, 0, 0, 5, 6);
  reconcileRooms(up, () => 'Chambre', () => '#caa');
  return { ...withFloorDoc(plan, index, up), ...extra };
}
const at100 = { scale: 100, low: false, furniture: false };
/** La hauteur de matière à un endroit (mm depuis le coin du morceau) : tout ce que traverse une verticale. */
function matter(p, x, y) {
  const t = p.tris, hits = [];
  for (let i = 0; i < t.length; i += 9) {
    const den = (t[i + 4] - t[i + 7]) * (t[i] - t[i + 6]) + (t[i + 6] - t[i + 3]) * (t[i + 1] - t[i + 7]);
    if (Math.abs(den) < 1e-9) continue;
    const u = ((t[i + 4] - t[i + 7]) * (x - t[i + 6]) + (t[i + 6] - t[i + 3]) * (y - t[i + 7])) / den, v = ((t[i + 7] - t[i + 1]) * (x - t[i + 6]) + (t[i] - t[i + 6]) * (y - t[i + 7])) / den;
    if (u >= 0 && v >= 0 && u + v <= 1) hits.push(u * t[i + 2] + v * t[i + 5] + (1 - u - v) * t[i + 8]);
  }
  hits.sort((a, b) => a - b);
  let s = 0;
  for (let i = 0; i + 1 < hits.length; i += 2) s += hits[i + 1] - hits[i];
  return s;
}

test('une maison au 1:100 : à la bonne taille, fermée, percée', () => {
  const [ground, roof] = printPieces(house(), at100);
  assert.equal(ground.name, 'RDC');
  near(ground.size[0], 81.5, 0.1); near(ground.size[1], 61.5, 0.1); near(ground.size[2], 27, 0.01);
  assert.equal(leaks(ground.tris, 1e-3), 0);
  // Au milieu d'une pièce, la dalle seule ; sur la façade du fond, dalle et mur.
  near(matter(ground, 20.13, 30.07), 2); near(matter(ground, 20.13, 61.1), 27);
  // y est retourné : la façade sud (y = 6) est devant, sur le plateau.
  const door = house().openings[0], xs = [];
  for (let x = 1; x < 81; x += 0.37) if (matter(ground, x, 0.63) < 26) xs.push(x);
  assert.ok(xs.length > 40, 'la porte et la fenêtre se voient en façade');
  assert.ok(door.width);
  assert.equal(roof.name, 'Toit');
  near(roof.size[2], 5.5, 0.01);
  assert.equal(leaks(roof.tris, 1e-3), 0);
  assert.ok(ground.grams > 15 && ground.grams < 60, String(ground.grams));
});

test('des murs trop fins pour l’imprimante s’épaississent, et le plan ne bouge pas', () => {
  const plan = { ...house(), wallThickness: 0.07 }, before = JSON.stringify(plan), [g] = printPieces(plan, { ...at100, scale: 200 });
  near(g.size[0], 40 + 1, 0.05);
  assert.equal(JSON.stringify(plan), before);
  near(g.size[2], 1.2 + 12.5, 0.01);
});

test('deux niveaux : la trémie est percée, le toit plat du bas est fermé, tout s’empile', () => {
  const [ground, up, roof] = printPieces(tall(), at100);
  assert.deepEqual([ground.id, roof.id], ['ground', 'roof']);
  // La dalle de l'étage couvre aussi le rez-de-chaussée qui dépasse, avec son muret.
  near(up.size[0], ground.size[0], 0.05);
  near(matter(up, 60.13, 30.07), 2); near(matter(up, 81.1, 30.07), 5.5);
  // Dans la trémie : rien. L'escalier est centré en (2,5 ; 2).
  near(matter(up, 0.75 + 25.03, 0.75 + 40.07), 0);
  assert.ok(matter(ground, 0.75 + 25.03, 0.75 + 40.07) > 8, 'les marches montent');
  for (const p of [ground, up, roof]) assert.equal(leaks(p.tris, 1e-3), 0, p.name);
  // L'escalier ne dépasse pas des murs : l'étage se pose à plat.
  near(ground.size[2], 27, 0.01);
});

test('le toit en pente : un dessous plat, fermé, un peu plus large que la maison', () => {
  const pieces = printPieces(tall({ roof: 'hip' }), at100), roof = pieces[2];
  assert.equal(leaks(roof.tris, 1e-3), 0);
  near(roof.size[0], 51.5 + 6, 0.1); near(roof.size[1], 61.5 + 6, 0.1);
  assert.ok(roof.size[2] > 18 && roof.size[2] < 24, String(roof.size[2]));
});

test('les murs bas : ni toit, ni toit plat', () => {
  const pieces = printPieces(tall({ roof: 'hip' }), { ...at100, low: true });
  assert.equal(pieces.length, 2);
  near(pieces[1].size[0], 51.5, 0.05); near(pieces[1].size[2], 14, 0.01);
});

test('chaque maison modèle donne des morceaux étanches', () => {
  for (const id of TEMPLATES) for (const low of [false, true]) {
    const pieces = printPieces({ ...templatePlan(id), roof: 'hip' }, { scale: 100, low, furniture: false });
    assert.ok(pieces.length >= (low ? 1 : 2), id);
    for (const p of pieces) {
      assert.equal(leaks(p.tris, 1e-3), 0, `${id} ${p.name}`);
      assert.ok(p.size[0] > 10 && p.size[1] > 10);
    }
  }
});

// Une boîte de 1 × 1 × 1, en douze triangles : un meuble tout simple.
const cube = (() => {
  const q = (a, b, c, d) => [...a, ...b, ...c, ...a, ...c, ...d], v = (x, y, z) => [x - 0.5, y, z - 0.5];
  return Float32Array.from([...q(v(0, 1, 0), v(0, 1, 1), v(1, 1, 1), v(1, 1, 0)), ...q(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)), ...q(v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), v(1, 0, 0)), ...q(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)), ...q(v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0)), ...q(v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1))]);
})();

test('un meuble devient un bloc plein, fermé, à sa place et dans son sens', () => {
  const h = heights(cube, 2, 1, 0.8, 0.1);
  near(Math.max(...h.z), 0.8, 1e-5);
  assert.equal(h.z[0], 0);
  const r = relief(cube, { x: 3, y: 2, rotation: 90 }, { w: 2, d: 1, h: 0.8 }, 0.05, 0.1, 0.04), xs = [], ys = [], zs = [];
  for (let i = 0; i < r.tris.length; i += 3) if (r.tris[i + 2] > 0.5) { xs.push(r.tris[i]); ys.push(r.tris[i + 1]); zs.push(r.tris[i + 2]); }
  assert.equal(leaks(r.tris), 0);
  // Tourné d'un quart de tour : long dans l'autre sens.
  near(Math.max(...xs) - Math.min(...xs), 1, 0.11); near(Math.max(...ys) - Math.min(...ys), 2, 0.11); near(Math.max(...zs), 0.9, 1e-4);
  near((Math.max(...xs) + Math.min(...xs)) / 2, 3); near((Math.max(...ys) + Math.min(...ys)) / 2, 2);
  near(r.volume, 1.6, 0.2);
});

test('les meubles debout seulement, chacun son volume', () => {
  const plan = house(), it = (id, extra) => ({ id, model: 'inconnu', x: 2, y: 3, rotation: 0, size: [1, 1, 0.8], ...extra });
  plan.items = [it('a'), it('tapis', { size: [2, 2, 0.02] }), it('haut', { elevation: 1.8, x: 6 }), { id: 'lustre', model: 'lampRoundCeiling', x: 1, y: 1, rotation: 0 }];
  assert.ok(standing(plan).some((i) => i.id === 'a') && !standing(plan).some((i) => i.id === 'tapis' || i.id === 'haut'));
  const [g] = printPieces(plan, { ...at100, furniture: true }, new Map([['inconnu', cube]]));
  assert.equal(g.shells.length, 2);
  // La dalle (2 mm), le meuble qui y plonge d'un millimètre, posé sur son tapis (0,2 mm).
  near(matter(g, 0.75 + 20.03, 0.75 + 30.07), 1 + 8.2, 0.05);
  assert.equal(leaks(g.tris, 1e-3), 0);
  // Deux meubles collés n'ont aucun sommet en commun.
  plan.items = [it('a', { x: 1.5 }), it('b', { x: 2.5 })];
  const [two] = printPieces(plan, { ...at100, furniture: true }, new Map([['inconnu', cube]])), spots = two.shells.slice(1).map((from, i) => { const s = new Set(), to = (two.shells[i + 2] ?? two.tris.length / 9) * 9; for (let t = from * 9; t < to; t += 3) s.add([0, 1, 2].map((k) => two.tris[t + k].toFixed(4)).join()); return s; });
  assert.ok(spots[0].size > 50 && ![...spots[0]].some((p) => spots[1].has(p)));
});

test('le rangement : rien ne se chevauche, rien ne dépasse', () => {
  const sizes = [[120, 90], [110, 85], [60, 40], [130, 95], [20, 200]], bed = 220, { placed, plates, big } = arrange(sizes, bed);
  assert.equal(big.length, 0);
  assert.equal(placed.length, sizes.length);
  const box = (p) => { const [w, d] = sizes[p.piece], [a, b] = p.turned ? [d, w] : [w, d]; return [p.plate, p.x, p.y, p.x + a, p.y + b]; };
  for (const p of placed) { const b = box(p); assert.ok(b[1] >= 0 && b[2] >= 0 && b[3] <= bed && b[4] <= bed, JSON.stringify(b)); }
  for (const p of placed) for (const q of placed) if (p.piece < q.piece) { const a = box(p), b = box(q); assert.ok(a[0] !== b[0] || a[3] <= b[1] || b[3] <= a[1] || a[4] <= b[2] || b[4] <= a[2]); }
  assert.ok(plates <= 2, String(plates));
  // Une vraie maison à quatre morceaux : tout sur un plateau.
  assert.equal(arrange([[104.8, 61.5], [120.6, 77.5], [120.6, 77.5], [87.2, 83.5]], 220).plates, 1);
  assert.deepEqual(arrange([[300, 100], [50, 50]], 220).big, [0]);
});

test('trois tailles, dont la plus grande qui tient', () => {
  const plan = house();
  assert.deepEqual(scalesFor(plan, 220), [50, 75, 100]);
  assert.deepEqual(scalesFor(plan, 180), [50, 75, 100]);
  assert.deepEqual(scalesFor({ ...plan, roof: 'hip' }, 172), [75, 100, 125]);
  near(reach(plan)[0], 8.15); assert.equal(SCALES.length > 5, true);
});

test('les fichiers : un STL juste, un 3MF que lit un logiciel d’impression', () => {
  const pieces = printPieces(tall(), at100), one = stl(pieces[0]), v = new DataView(one.buffer);
  assert.equal(v.getUint32(80, true), pieces[0].tris.length / 9);
  assert.equal(one.length, 84 + 50 * v.getUint32(80, true));
  near(v.getFloat32(84 + 12, true), pieces[0].tris[0], 1e-4);
  const { placed } = arrange(pieces.map((p) => [p.size[0], p.size[1]]), 220), files = unzipSync(threeMf(pieces, placed, 220, 'Chez <moi>'));
  assert.deepEqual(Object.keys(files).sort(), ['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels']);
  const model = strFromU8(files['3D/3dmodel.model']);
  assert.ok(model.includes('unit="millimeter"') && model.includes('Chez &#60;moi&#62;'));
  assert.equal(model.match(/<object /g).length, 3);
  assert.equal(model.match(/<item /g).length, 3);
  const faces = [...model.matchAll(/v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)], most = Math.max(...faces.flatMap((f) => [f[1], f[2], f[3]].map(Number)));
  assert.ok(most < model.match(/<vertex /g).length);
  const z = stlFiles(pieces, 'maison');
  assert.equal(z.name, 'maison-stl.zip');
  assert.deepEqual(Object.keys(unzipSync(z.data)), ['1-rdc.stl', '2-etage.stl', '3-toit.stl']);
  assert.equal(stlFiles(pieces.slice(0, 1), 'maison').name, 'maison.stl');
  assert.equal(fileName('  Rez-de-chaussée ! '), 'rez-de-chaussee');
});
