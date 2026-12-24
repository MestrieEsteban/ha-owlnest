import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, strToU8 } from 'fflate';
import { packHome, unpackHome, homeLink, homeInText, SHARE_URL } from './share.mjs';
import { readWords } from './describe.mjs';
import { arrangeAnyway } from './arrange.mjs';
import { readBrief } from './brief-read.mjs';
import { planFromBrief, countHome } from './brief.mjs';
import { furnishHouse } from './furnish.mjs';
import { addBasement, floorViews } from './floors.mjs';
import { faces } from './graph.mjs';

const NAMES = { living: 'Salon', kitchen: 'Cuisine', bedroom: 'Chambre', bathroom: 'Salle de bain', toilet: 'WC', entrance: 'Entrée', corridor: 'Couloir', office: 'Bureau', laundry: 'Buanderie', garage: 'Garage', terrace: 'Terrasse', landing: 'Palier', basement: 'Sous-sol', floor: 'Étage' };
const homeOf = (words, idea = 0) => {
  const made = arrangeAnyway(readWords(words).wish, (k) => NAMES[k] ?? k, idea);
  const built = planFromBrief(readBrief(made.brief), { aspect: 1 });
  return furnishHouse(built.plan, built.wanted);
};
const cm = (v) => Math.round(v * 100) / 100;
/** Ce qui se voit d'une maison, sans les identifiants, au centimètre. */
const seen = (plan) => floorViews(plan, '').map(({ name, elevation, doc }) => {
  const at = new Map(doc.nodes.map((n) => [n.id, `${cm(n.x)},${cm(n.y)}`])), wall = new Map(doc.walls.map((w) => [w.id, `${at.get(w.a)}>${at.get(w.b)}`]));
  return {
    name, elevation, high: doc.wallHeight, thick: doc.wallThickness,
    walls: doc.walls.map((w) => [wall.get(w.id), w.thickness, w.height]),
    rooms: doc.rooms.map((r) => [r.name, cm(r.seed.x), cm(r.seed.y), r.floor, r.floorMaterial, r.wall]),
    openings: doc.openings.map((o) => [o.kind, wall.get(o.wall), cm(o.offset), cm(o.width), cm(o.height), cm(o.sill), o.hinge, o.swing, !!o.double, o.style, o.color]),
    items: (doc.items ?? []).map((i) => [i.model, cm(i.x), cm(i.y), Math.round(i.rotation * 10) / 10, i.colors, i.size?.map(cm), i.elevation === undefined ? undefined : cm(i.elevation), i.scale]),
    stairs: (doc.stairs ?? []).map((s) => [cm(s.x), cm(s.y), s.rotation, s.width, s.shape, s.turn, s.slope]),
  };
});

const HOMES = ['Maison de plain-pied de 120 m², 3 chambres, bureau, cuisine ouverte, terrasse', 'Maison à étage, 4 chambres, garage', 'T3 de 70 m² avec balcon', 'Studio de 25 m²'];

test('une maison meublée ressort du lien telle qu’elle y est entrée', () => {
  for (const words of HOMES) {
    const plan = homeOf(words), back = unpackHome(packHome(plan));
    assert.ok(back, words);
    assert.deepEqual(seen(back), seen(plan), words);
    assert.deepEqual({ ...countHome(back), area: 0 }, { ...countHome(plan), area: 0 }, words);
    assert.ok(Math.abs(countHome(back).area - countHome(plan).area) < 0.5, words);
  }
});

test('le lien tient dans un message, même sur Discord', () => {
  for (const words of HOMES) for (const idea of [0, 1]) {
    const link = homeLink(homeOf(words, idea));
    assert.ok(link.length < 2000, `${words} : ${link.length} caractères`);
    assert.match(link, /^https:\/\/[\w./-]+#home=1\.[\w-]+$/);
  }
});

test('les étages, le sous-sol, l’escalier et les façades suivent', () => {
  const plan = addBasement(homeOf('Maison à étage, 4 chambres, garage'), 'Sous-sol').plan;
  Object.assign(plan, { facade: 'brick', plinth: true, roof: 'hip', roofColor: 'slate', outside: '#ddccbb', groundName: 'Rez-de-jardin' });
  const back = unpackHome(packHome(plan));
  assert.deepEqual(floorViews(back).map((v) => [v.name, v.elevation]), floorViews(plan).map((v) => [v.name, v.elevation]));
  assert.deepEqual(seen(back), seen(plan));
  for (const k of ['facade', 'plinth', 'roof', 'roofColor', 'outside', 'groundName']) assert.equal(back[k], plan[k], k);
  // Les vantaux et les lampes se retrouvent par leur identifiant : il est unique dans toute la maison.
  const ids = floorViews(back).flatMap(({ doc }) => [...doc.nodes, ...doc.walls, ...doc.rooms, ...doc.openings, ...(doc.items ?? []), ...(doc.stairs ?? [])].map((q) => q.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('ce qui est à la personne ne part pas avec sa maison', () => {
  const plan = homeOf('Studio de 25 m²'), mine = 'https://ha.maison.local/local/canape.glb';
  plan.items[0] = { ...plan.items[0], entity: 'light.chambre_secrete', name: 'Lampe de Paul' };
  plan.items.push({ id: 'x', model: mine, x: 1, y: 1, rotation: 0 });
  plan.library = [{ url: mine, name: 'Mon canapé' }];
  plan.background = { src: 'data:image/jpeg;base64,PHOTO', x: 0, y: 0, width: 5, aspect: 1, opacity: 0.3 };
  const back = unpackHome(packHome(plan));
  assert.doesNotMatch(JSON.stringify(back), /secrete|Paul|canap|PHOTO|entity|library|background/);
  assert.equal(back.items.length, plan.items.length - 1);
});

test('on retrouve le lien où qu’il soit collé', () => {
  const plan = homeOf('Studio de 25 m²'), link = homeLink(plan);
  for (const text of [link, `Regarde ma maison : ${link} !`, `\n${link}\n`, `http://localhost:5173/demo/?lang=fr#home=${packHome(plan)}`]) assert.equal(homeInText(text)?.rooms.length, plan.rooms.length, text.slice(0, 40));
  assert.equal(homeInText('T3 de 70 m² avec balcon'), null);
  assert.equal(homeInText(SHARE_URL), null);
  // Coupé par une messagerie, ou d'une version à venir : on le dit, on ne devine pas.
  assert.equal(homeInText(link.slice(0, link.length - 60)), undefined);
  assert.equal(homeInText(link.replace('#home=1.', '#home=2.')), undefined);
  assert.equal(homeInText(`${SHARE_URL}#home=1.abc`), undefined);
});

// ── Un lien vient de n'importe qui ───────────────────────────────────────────

const b64 = (bytes) => Buffer.from(bytes).toString('base64url');
/** Un lien écrit à la main, sans passer par `packHome`. */
const forged = (value) => `1.${b64(deflateSync(strToU8(typeof value === 'string' ? value : JSON.stringify(value)), { level: 9 }))}`;
const SQUARE = [[0, 500, 500, 0], [0, 0, 400, 400]], WALLS = [[0, 1, 2, 3], [1, 2, 3, 0], 0, 0];

test('un nom ne peut pas écrire une balise', () => {
  const back = unpackHome(forged([['', '<img src=x onerror="alert(1)">'], [[1, 0, 250, 150, SQUARE, WALLS, [[1], [100], [100], 0, 0, 0], [], [], []]], [1, 0, 0, 0, 0]]));
  assert.ok(back);
  assert.doesNotMatch(back.rooms[0].name + back.groundName, /[<>"`]/);
  assert.equal(back.outside, undefined);
});

test('des nombres absurdes et des rangs faux ne cassent rien', () => {
  const odd = [
    [['', 'q_Bed_King', 'http://x.y/z.glb'], [[0, 0, 1e9, -4, [[0, 1e300, 'a', null, 0], [0, {}, [], 1e9, 9]], [['length', 0, 0, 99, 0, 1.5], ['map', 1, 0, 0, 4, 2], [1e9], ['x']],
      [[1, 'z'], [NaN], 0, 'q', 99, -3], [[0, 9, -1], [0, 'length', 77], [1e9, 1, 1], [90, 1e9, 0], [1], [1], [255], [99], [2]],
      [[1, 2, 0, 99], [1e12, 1], [0], ['r'], [2], [2], [1e9], [-5]], [[1e9, 0, 'x', 0, 99, 1, 7], null, 4]]], 'look'],
    [[], [], []], [[''], [null, 3, 'x', [], [0]], null], {}, null, 7, 'texte', [[['']]], [Array(5000).fill('a'), Array(500).fill([0, 0, 250, 150, SQUARE, WALLS, [], [], [], []]), []],
  ];
  for (const value of odd) {
    const back = unpackHome(forged(value));
    if (!back) continue;
    for (const { doc } of floorViews(back)) {
      const all = JSON.stringify(doc);
      assert.doesNotMatch(all, /null|http/);
      assert.ok(doc.nodes.every((n) => Math.abs(n.x) <= 500 && Math.abs(n.y) <= 500));
      assert.ok(doc.walls.every((w) => doc.nodes.some((n) => n.id === w.a) && doc.nodes.some((n) => n.id === w.b)));
      assert.ok(doc.openings.every((o) => doc.walls.some((w) => w.id === o.wall)));
      faces(doc);
    }
    assert.ok(floorViews(back).length <= 9);
  }
});

test('un lien piégé ne remplit pas la mémoire', () => {
  const bomb = forged(`[["${'a'.repeat(40_000_000)}"],[],[]]`);
  assert.equal(unpackHome(bomb.slice(0, 60_000)), null);
  const t0 = performance.now();
  assert.equal(unpackHome(forged(`[["${'a'.repeat(9_000_000)}"],[],[]]`)), null);
  assert.ok(performance.now() - t0 < 500);
});

/**
 * Un lien envoyé reste dans une conversation pour des années. Celui-ci date de
 * la première version : s'il ne s'ouvre plus, c'est que le format ou son
 * dictionnaire a changé. Il faut alors une version 2 à côté de la première, et
 * non corriger ce test.
 */
const FROZEN = [
  '1.tZbJcdwwEEVz0RmqIlaCZwXhg2oOklLwYVJwXE7M73dznaFkySoX2SQINIBefn_w-flhx0gbb21s9ePpFGproNdMfJIU_krzR9a4I_Qjpo-p-kR-d-W5VuBpub6D4qWKT2BzUsh7pL9X1CdAOD2K',
  '_xd_feZYvamyL5TEWUl_jOgjyaVxuMZyTVlxidPuo_VrK9fYhcY2XFu6Tpo-N-XZ04ul6nV6bS9q_P710_9C92f3-uN6d4jvDvsdm-zo6mvlfvLLc_rbdMKyNwfaOU_8w9_Dt0-EL7PP2d_E4Qz59u',
  '_ARz-1Ly-vr29vD5fw_DyEIaQ6hIj4F98xm5TuUseDMG0IGf1Wtndp1d7eM39dfIcYmBfG0MPEuH-lUEJjOHrLxuKAUramuuJwQX22abvi1rb1tQJ20kx9ZBJLtCnU1LX6WEOZkF5DrbIcu2SJtJnF',
  'xR5uZZbnrB41L2FDRpHtpJpyiLmG3oPtwaqxVAYIzjQEnimhifuI9CMO4k0aCm-Uk4kFzi9mTdJkpn03C0bZueZmWVAiRmEZNhTyFCKhkREh9hAnNmEPDFA_dia2ZHfaKPCUyfIb4yQyK2d8LwwTma',
  'p4JXeLabyUVJy3O3Z2RCOVHkotLrmxUtlHmejeSpYdTGQNOhQwpE491MwSI4IzbWBZjMia0Nm3RfoASAcUa8osVuHRX3Pr_rmXyForXJa28iL8ZW7iZU3iAATwxSNPiufbwEBsTav5t1a4BWMmel1v',
  'IAvso-5bnbN551ckYcf8ZyJUSzWUsb6DXkhJ4ZEj4aZ09wXqxbgVoXBm0AbXuK3Ssh1K8soRGJN6yjaG3N03Q3snzTCl_Z5SNlIRxAxmR3JZSWUhkiOhLDRjrZVWFuoA0yqhaByjulapOS-Id8AguH',
  'J6QZkk0T1tEYAfGpjEHE2TBxMVB-xLloKRCIgFjUKxnJxspcIa0Ii2IYgzjThFOY2wMWVpPdkKvI3Bb6sIdvD1CIPfopC2sojYYxYxiAZ2JCKcExWjESU34SIBWd1irEYqdHnKeCMI6oq4KBNAC69C',
  'NZqo46ZZ-Zy0oQoSD5UeFVJC-yAjYRUZYiWQVGhH1BU-lmgMsituVoBdVCOI2mKi3LrLiGjmGmyW0Cr0SxbykIgkykwalhLIrw14PmCzXCqUM7Roov1Q1ZlAiuz2cK9MckMpK8l4cNnL-9Xay9q5AL',
  '-RXdWmPXhVZ4-tsIkEDzLvCs4s-H5GD8Ynn7iWRBsfwMXz2Xi5_AE',
].join('');

test('un lien de la première version s’ouvre toujours', () => {
  const plan = unpackHome(FROZEN);
  assert.ok(plan);
  assert.deepEqual(floorViews(plan).map((v) => [v.name, v.elevation, v.doc.walls.length, v.doc.openings.length, v.doc.rooms.map((r) => r.name).join(', '), (v.doc.items ?? []).length, (v.doc.stairs ?? []).length]), [
    ['RDC', 0, 14, 6, 'Salon, Cuisine, Entrée, WC', 24, 1],
    ['Cave', -2.7, 4, 0, 'Cave', 0, 0],
    ['Étage', 2.7, 15, 6, 'Chambre 1, Palier, Salle de bain, Chambre 2', 26, 0],
  ]);
  assert.deepEqual([plan.outside, plan.roof], ['#aabbcc', 'hip']);
});
