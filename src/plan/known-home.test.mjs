import test from 'node:test';
import assert from 'node:assert/strict';
import { adoptNames, areaType, isPlain, knownHome, lampShape, matchAreas, placeLights, wishFromAreas } from './known-home.mjs';
import { arrange, arrangeAnyway } from './arrange.mjs';
import { readWords } from './describe.mjs';
import { planFromBrief } from './brief.mjs';
import { furnishHouse, itemsIn } from './furnish.mjs';
import { floorViews } from './floors.mjs';
import { catalogItem } from './catalog.mjs';

const NAMES = { living: 'Salon', kitchen: 'Cuisine', bedroom: 'Chambre', bathroom: 'Salle de bain', toilet: 'WC', entrance: 'Entrée', office: 'Bureau', corridor: 'Couloir', garage: 'Garage', laundry: 'Buanderie', dining: 'Salle à manger', terrace: 'Terrasse', storage: 'Rangement', landing: 'Palier', basement: 'Sous-sol', floor: 'Étage' };
const areas = (...list) => list.map((a, i) => ({ id: `a${i}`, ...(typeof a === 'string' ? { name: a } : { name: a[0], level: a[1] }) }));
const build = (list, words = '') => {
  const { wish } = wishFromAreas(list), u = words ? readWords(words, wish) : null;
  return furnishHouse(adoptNames(planFromBrief(arrange(u?.wish ?? wish, (k) => NAMES[k]).brief).plan, list));
};
const names = (plan) => floorViews(plan).flatMap((v) => v.doc.rooms.map((r) => r.name));
/** Dans quelle pièce est chaque lampe reliée, et quel modèle. */
const lit = (plan) => new Map(floorViews(plan).flatMap((v) => v.doc.rooms.flatMap((r) => itemsIn(v.doc, r.id).filter((it) => it.entity).map((it) => [it.entity, [r.name, it.model]]))));

/** Un registre comme celui que lit `loadRegistry`. */
function registry({ floors = [], areas: rooms = [], lights = [] }) {
  const map = (list, key) => new Map(list.map((x) => [x[key], x]));
  return {
    reg: {
      floors: map(floors, 'floor_id'), areas: map(rooms, 'area_id'), devices: map(lights.filter((l) => l.device).map((l) => ({ id: l.device, name: l.device, area_id: l.deviceArea, service: l.service })), 'id'),
      entities: map(lights.map((l) => ({ entity_id: l.id, area_id: l.area ?? null, device_id: l.device ?? null, hidden: !!l.hidden, disabled: false, entity_category: l.category ?? null })), 'entity_id'), loaded: true, source: 'hass',
    },
    hass: { states: Object.fromEntries(lights.map((l) => [l.id, { state: 'off', attributes: { friendly_name: l.name ?? l.id, ...(l.members ? { entity_id: l.members } : {}) } }])) },
  };
}

test('les pièces de Home Assistant deviennent une demande', () => {
  const { wish, skipped } = wishFromAreas(areas('Salon', 'Cuisine', 'Chambre parents', 'Chambre de Léa', 'Salle de bain', 'WC', 'Réseau', 'Voiture'));
  assert.deepEqual(skipped, ['Réseau', 'Voiture']);
  assert.deepEqual(wish.rooms.map((r) => [r.type, r.name]), [['living', 'Salon'], ['kitchen', 'Cuisine'], ['bedroom', 'Chambre parents'], ['bedroom', 'Chambre de Léa'], ['bathroom', 'Salle de bain'], ['toilet', 'WC']]);
  assert.ok(wish.rooms[2].scale > (wish.rooms[3].scale ?? 1), 'les parents ont la plus grande chambre');
  assert.equal(wish.levels, undefined);
  assert.equal(wishFromAreas(areas(['Salon', 0], ['Chambre', 1], ['Bureau', 2])).wish.levels, 3);
  assert.equal(wishFromAreas(areas('Salon', 'Cave')).wish.rooms[1].level, -1);
  // « Séjour cuisine » : pas de deuxième cuisine.
  const one = arrange(wishFromAreas(areas('Séjour cuisine', 'Chambre', 'Salle de bain')).wish, (k) => NAMES[k]);
  assert.ok(!JSON.stringify(one.brief).includes('"kitchen"'));
});

test('les noms de pièces les plus courants sont reconnus', () => {
  for (const [name, type] of [['Living Room', 'living'], ['Kitchen', 'kitchen'], ['Bedroom', 'bedroom'], ['Master Bedroom', 'bedroom'], ['Hallway', 'corridor'], ['Powder Room', 'toilet'], ['Laundry Room', 'laundry'], ['Backyard', undefined], ['Jardin', 'terrace'], ['Salle de jeux', 'office'], ['Wohnzimmer', 'living'], ['Küche', 'kitchen'], ['Schlafzimmer', 'bedroom'], ['Router', undefined]]) {
    assert.equal(areaType(name), type, name);
  }
  assert.ok(isPlain('Chambre 2') && isPlain('Salle de bain') && isPlain('Living room'));
  assert.ok(!isPlain('Chambre de Léa') && !isPlain('Bureau de Paul'));
});

test('la maison dessinée porte les noms de Home Assistant', () => {
  const list = areas(['Entrée', 0], ['Salon', 0], ['Cuisine', 0], ['WC', 0], ['Chambre parents', 1], ['Chambre Tom', 1], ['Salle de bain', 1], ['Couloir étage', 1]);
  const got = names(build(list));
  for (const a of list) assert.ok(got.includes(a.name), `${a.name} manque dans ${got.join(', ')}`);
  assert.equal(new Set(got).size, got.length);
});

test('une maison décrite par une phrase prend les noms de Home Assistant, sauf ceux qu’on a choisis', () => {
  const list = areas('Living room', 'Chambre de Léa', 'Chambre parents', 'Bureau de Paul');
  const plan = adoptNames(planFromBrief(arrange(readWords('T4 85 m² avec un bureau et la chambre de Zoé').wish, (k) => NAMES[k]).brief).plan, list);
  const got = names(plan);
  assert.ok(got.includes('Living room') && got.includes('Bureau de Paul') && got.includes('Chambre de Zoé'), got.join(', '));
  assert.ok(got.includes('Chambre parents') || got.includes('Chambre de Léa'), got.join(', '));
  assert.equal(new Set(got).size, got.length);
});

test('deux noms qui en disent long et ne se ressemblent pas ne se confondent pas', () => {
  const plan = planFromBrief(arrange(readWords('salon, cuisine, chambre de Zoé, chambre 2, salle de bain').wish, (k) => NAMES[k]).brief).plan;
  const places = matchAreas(plan, areas('Chambre de Paul', 'Chambre Zoé'));
  const name = (id) => plan.rooms.find((r) => r.id === places.get(id)?.room)?.name;
  assert.equal(name('a1'), 'Chambre de Zoé');
  assert.notEqual(name('a0'), 'Chambre de Zoé');
});

test('chaque lampe va dans sa pièce, et prend la forme que dit son nom', () => {
  const list = areas('Salon', 'Cuisine', 'Chambre', 'Salle de bain', 'WC', 'Entrée', 'Balcon');
  const lights = [
    { entity: 'light.a', name: 'Plafonnier', area: 'a0' }, { entity: 'light.b', name: 'Lampadaire', area: 'a0' }, { entity: 'light.c', name: 'LED TV', area: 'a0' },
    { entity: 'light.d', name: 'Cuisine', area: 'a1' }, { entity: 'light.e', name: 'Chevet gauche', area: 'a2' }, { entity: 'light.f', name: 'Miroir', area: 'a3' },
    { entity: 'light.g', name: 'Balcon', area: 'a6' }, { entity: 'light.h', name: 'Plafonnier WC' }, { entity: 'light.grenier', name: 'Grenier' },
  ];
  const plan = build(list), r = placeLights(plan, { areas: list, lights }), at = lit(r.plan);
  assert.equal(r.placed, 8);
  assert.deepEqual(r.left.map((l) => l.entity), ['light.grenier']);
  assert.deepEqual([...at].map(([e, [room]]) => [e, room]).sort(), [['light.a', 'Salon'], ['light.b', 'Salon'], ['light.c', 'Salon'], ['light.d', 'Cuisine'], ['light.e', 'Chambre'], ['light.f', 'Salle de bain'], ['light.g', 'Balcon'], ['light.h', 'WC']]);
  const c = (e) => catalogItem(at.get(e)[1]);
  assert.ok(c('light.a').ceiling && c('light.d').ceiling && c('light.h').ceiling);
  assert.ok(!c('light.b').ceiling && !c('light.b').top && c('light.b').wall === undefined, 'un lampadaire est posé au sol');
  assert.ok(c('light.e').top, 'une lampe de chevet est posée sur un meuble');
  assert.notEqual(c('light.f').wall, undefined, 'la lampe du miroir est au mur');
  assert.ok(!c('light.g').ceiling, 'dehors, pas de plafonnier');
  assert.ok(floorViews(r.plan).every((v) => (v.doc.items ?? []).every((it) => catalogItem(it.model)?.light || !it.entity)));
  // Deuxième passage : tout est déjà posé.
  assert.equal(placeLights(r.plan, { areas: list, lights }).placed, 0);
});

test('une maison sans meubles reçoit ses lampes quand même', () => {
  const list = areas('Salon', 'Cuisine', 'Chambre', 'Salle de bain');
  const bare = planFromBrief(arrange(wishFromAreas(list).wish, (k) => NAMES[k]).brief).plan;
  const lights = list.flatMap((a, i) => [0, 1, 2].map((k) => ({ entity: `light.l${i}_${k}`, name: `Lampe ${k}`, area: a.id })));
  const r = placeLights(bare, { areas: list, lights });
  assert.equal(r.placed, 12);
  const at = lit(r.plan);
  for (const l of lights) assert.equal(at.get(l.entity)?.[0], list.find((a) => a.id === l.area).name);
  // Pas deux lampes au même endroit.
  const spots = r.plan.items.map((it) => `${it.x.toFixed(1)},${it.y.toFixed(1)}`);
  assert.equal(new Set(spots).size, spots.length);
});

test('les lampes d’une pièce qui n’est pas dessinée vont dans sa voisine', () => {
  const list = areas('Salon', 'Salle à manger', 'Chambre');
  const plan = planFromBrief(arrange(readWords('studio 25 m²').wish, (k) => NAMES[k]).brief).plan;
  const r = placeLights(plan, { areas: list, lights: [{ entity: 'light.x', name: 'Suspension', area: 'a1' }, { entity: 'light.y', name: 'Chambre', area: 'a2' }] });
  assert.equal(lit(r.plan).get('light.x')?.[0], 'Salon');
  assert.deepEqual(r.left.map((l) => l.entity), ['light.y']);
});

test('les registres : étages rangés, réglages et doublons écartés', () => {
  const { reg, hass } = registry({
    floors: [{ floor_id: 'rdc', name: 'Rez-de-chaussée', level: 1 }, { floor_id: 'e1', name: 'Étage', level: 2 }, { floor_id: 'ss', name: 'Sous-sol', level: -1 }],
    areas: [{ area_id: 'salon', name: 'Salon', floor_id: 'rdc' }, { area_id: 'ch', name: 'Chambre', floor_id: 'e1' }, { area_id: 'cave', name: 'Cave', floor_id: 'ss' }, { area_id: 'jardin', name: 'Jardin' }],
    lights: [
      { id: 'light.salon', name: 'Salon', area: 'salon', members: ['light.s1', 'light.s2'] }, { id: 'light.s1', area: 'salon' }, { id: 'light.s2', device: 'd1', deviceArea: 'salon' },
      { id: 'light.cachee', area: 'salon', hidden: true }, { id: 'light.led_etat', area: 'salon', category: 'config' }, { id: 'light.hue_zone', device: 'zone', deviceArea: 'salon', service: true },
      ...Array.from({ length: 8 }, (_, i) => ({ id: `light.spot${i}`, area: 'ch' })), { id: 'light.spots', area: 'ch', members: Array.from({ length: 8 }, (_, i) => `light.spot${i}`) },
      { id: 'switch.prise', area: 'salon' },
    ],
  });
  const home = knownHome(reg, hass);
  assert.deepEqual(home.areas.map((a) => [a.name, a.level]), [['Salon', 0], ['Chambre', 1], ['Cave', -1], ['Jardin', undefined]]);
  // Deux ampoules plutôt que leur groupe ; un groupe plutôt que huit spots.
  assert.deepEqual(home.lights.map((l) => [l.entity, l.area]), [['light.s1', 'salon'], ['light.s2', 'salon'], ['light.spots', 'ch']]);
});

test('la forme d’une lampe d’après son nom', () => {
  for (const [name, shape] of [['Lampadaire du salon', 'floor'], ['Chevet gauche', 'table'], ['Bedside lamp', 'table'], ['Applique escalier', 'wall'], ['Spots cuisine', 'spot'], ['Suspension', 'ceiling'], ['Ceiling light', 'ceiling'], ['Lampe de bureau', 'table'], ['Bureau', undefined], ['Hue color 3', undefined]]) assert.equal(lampShape(name), shape, name);
});

test('une demande impossible donne quand même une maison, et le dit', () => {
  const small = arrangeAnyway(readWords('T5 de 40 m²').wish, (k) => NAMES[k]);
  assert.equal(small.bigger, true);
  assert.ok(planFromBrief(small.brief).report.area > 60);
  assert.equal(arrangeAnyway(readWords('T3 de 70 m²').wish, (k) => NAMES[k]).bigger, false);
  const crowd = arrangeAnyway(readWords('maison avec 14 chambres, 5 salles de bain, 3 bureaux').wish, (k) => NAMES[k]);
  assert.ok(planFromBrief(crowd.brief).report.rooms >= 8);
});

test('un capteur de lave-linge dit qu’il y en a un, dans sa pièce', () => {
  const { reg, hass } = registry({ areas: [{ area_id: 'b', name: 'Buanderie' }], lights: [
    { id: 'binary_sensor.lave_linge_en_marche', name: 'Lave-linge en marche', area: 'b' }, { id: 'sensor.lave_linge_puissance', name: 'Lave-linge puissance', area: 'b' },
    { id: 'switch.seche_linge', name: 'Sèche-linge', area: 'b' }, { id: 'switch.aquarium', name: 'Aquarium' }, { id: 'sensor.cache', name: 'Poêle', area: 'b', hidden: true },
  ] });
  assert.deepEqual(knownHome(reg, hass).machines, [{ role: 'wash', area: 'b' }, { role: 'dry', area: 'b' }]);
  assert.equal(knownHome(...Object.values(registry({ lights: [{ id: 'light.a', name: 'A' }] }))).machines, undefined);
});
