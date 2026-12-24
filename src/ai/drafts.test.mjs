import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DraftFeed, weigh, publicAddress, assistantAddress, assistantDoor } from './drafts.mjs';
import { briefFromPlan } from '../plan/brief.mjs';
import { lightsInRooms } from '../plan/known-home.mjs';
import { itemsIn } from '../plan/furnish.mjs';
import { floorViews } from '../plan/floors.mjs';

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Une connexion à Home Assistant qui retient ce qu'on lui demande. */
function fake({ admin = true, refuse = false } = {}) {
  const calls = [];
  const link = {
    heard: [], stopped: 0,
    subscribeMessage: async (heard, msg) => {
      calls.push(msg);
      if (refuse) throw { code: 'unknown_command' };
      link.heard.push(heard);
      return () => { link.stopped++; };
    },
  };
  return { calls, connection: link, user: { is_admin: admin }, callWS: async (msg) => { calls.push(msg); return {}; } };
}

const HOME = { units: 'm', floors: [{ rooms: [{ name: 'Salon', box: [0, 0, 5, 4] }, { name: 'Chambre', box: [5, 0, 8, 4] }], openings: [{ type: 'door', between: ['Salon', 'Chambre'] }] }] };

test('la carte s’abonne une fois, et entend chaque proposition', async () => {
  const heard = [], feed = new DraftFeed((p) => heard.push(p)), hass = fake();
  feed.attach(hass);
  feed.attach({ ...hass });
  await settle();
  assert.equal(hass.calls.length, 1, 'un état de plus n’abonne pas de nouveau');
  assert.ok(feed.ready);
  hass.connection.heard[0]({ draft: { id: 'a', kind: 'home', home: HOME } });
  hass.connection.heard[0]({ draft: null });
  assert.deepEqual(heard.map((p) => p?.id), ['a', undefined]);
  feed.report('a', { floors: 1 });
  feed.done('a', true);
  assert.deepEqual(hass.calls.slice(1), [
    { type: 'owlnest/draft_report', draft_id: 'a', report: { floors: 1 } },
    { type: 'owlnest/draft_done', draft_id: 'a', kept: true },
  ]);
  feed.close();
  assert.equal(hass.connection.stopped, 1);
  assert.ok(!feed.ready);
  // La carte revient dans la page : elle se remet à écouter.
  feed.attach(hass);
  await settle();
  assert.ok(feed.ready);
});

test('un invité, une vieille intégration ou la démo : rien ne casse', async () => {
  for (const hass of [fake({ admin: false }), { callWS: async () => ({}) }, { user: { is_admin: true }, callWS: async () => ({}), connection: {} }]) {
    const feed = new DraftFeed(() => assert.fail('rien à entendre'));
    feed.attach(hass);
    await settle();
    assert.ok(!feed.ready);
    assert.equal(hass.calls?.length ?? 0, 0);
  }
  const old = fake({ refuse: true }), feed = new DraftFeed(() => {});
  feed.attach(old, 1000);
  await settle();
  feed.attach(old, 2000);
  await settle();
  assert.equal(old.calls.length, 1, 'on n’insiste pas à chaque état reçu');
  feed.attach(old, 1000 + 5 * 60_000);
  await settle();
  assert.equal(old.calls.length, 2, 'mais l’intégration a pu être mise à jour');
  assert.ok(!feed.ready);
});

test('une fermeture pendant l’abonnement ne laisse rien ouvert', async () => {
  const hass = fake(), feed = new DraftFeed(() => assert.fail('fermée'));
  feed.attach(hass);
  feed.close();
  await settle();
  assert.equal(hass.connection.stopped, 1);
  assert.ok(!feed.ready);
  hass.connection.heard[0]({ draft: { id: 'a' } });
});

test('ce que l’assistant apprend de sa proposition', () => {
  const said = weigh({ id: 'a', kind: 'home', home: HOME }, null);
  assert.deepEqual([said.floors, said.living_area_m2, said.scale, said.rooms_m2], [1, 32, 'given', ['Salon 20', 'Chambre 12']]);
  assert.ok(said.openings_added > 0, 'des fenêtres et une porte d’entrée ont été ajoutées');
  assert.equal(said.dropped, undefined);
  // Mesurée sur une image sans aucune cote : il faut le dire.
  assert.equal(weigh({ id: 'a', kind: 'home', home: { ...HOME, units: 'image' } }, null).scale, 'guessed');
  // Une porte entre deux pièces qui ne se touchent pas.
  const lost = { ...HOME, floors: [{ ...HOME.floors[0], rooms: [...HOME.floors[0].rooms, { name: 'Garage', box: [20, 0, 24, 4] }], openings: [{ type: 'door', between: ['Salon', 'Garage'] }] }] };
  assert.equal(weigh({ id: 'a', kind: 'home', home: lost }, null).dropped, 1);
  // Une pièce tombée à côté de la maison ; un garage au fond du jardin, lui, est chez lui.
  const far = (name) => weigh({ id: 'a', kind: 'home', home: { ...HOME, floors: [{ ...HOME.floors[0], rooms: [...HOME.floors[0].rooms, { name, box: [20, 0, 24, 4] }] }] } }, null).apart;
  assert.deepEqual(far('Cellier'), ['Cellier']);
  assert.equal(far('Garage'), undefined);
  for (const home of [undefined, {}, { floors: [] }, { floors: [{ rooms: [{ name: 'Salon' }] }] }]) {
    assert.match(weigh({ id: 'a', kind: 'home', home }, null).error, /box/);
  }
});

// Une maison à trois niveaux, avec cinq lampes déjà posées (checks/fixtures).
const house = () => JSON.parse(readFileSync('checks/fixtures/home.json', 'utf8')).plan;
const roomOf = (plan, entity) => floorViews(plan).flatMap((v) => v.doc.rooms.filter((r) => itemsIn(v.doc, r.id).some((it) => it.entity === entity)).map((r) => r.name)).join();

test('une maison modifiée garde ce que l’assistant ne touche pas', () => {
  const plan = house(), home = briefFromPlan(plan);
  const said = weigh({ id: 'a', kind: 'home', home, change: true }, plan);
  assert.equal(said.floors, 3);
  assert.equal(said.dropped, undefined, 'toutes les ouvertures retrouvent leur mur');
});

test('les lampes vont dans les pièces demandées, et celles déjà en place n’en bougent pas', () => {
  const plan = house();
  assert.equal(roomOf(plan, 'light.salon'), 'Salon');
  const lit = lightsInRooms(plan, [
    { entity: 'light.salon', room: 'salon' }, { entity: 'light.cuisine', room: 'Garage' }, { entity: 'light.neuve', room: 'Chambre 2', name: 'Lampe de chevet' }, { entity: 'light.perdue', room: 'Piscine' },
  ]);
  assert.equal(roomOf(lit.plan, 'light.salon'), 'Salon');
  assert.equal(roomOf(lit.plan, 'light.cuisine'), 'Garage');
  assert.equal(roomOf(lit.plan, 'light.neuve'), 'Chambre 2');
  assert.equal(roomOf(lit.plan, 'light.garage'), 'Garage', 'les autres restent');
  assert.deepEqual([lit.placed, lit.left.map((l) => l.entity)], [3, ['light.perdue']]);
  const spot = (p) => floorViews(p).flatMap((v) => v.doc.items ?? []).filter((it) => it.entity === 'light.salon').map((it) => [it.id, it.x, it.y]);
  assert.deepEqual(spot(lit.plan), spot(plan), 'celle qui était bien placée n’a pas bougé');
  // Le luminaire de la cuisine reste au plafond, sans son entité.
  const kitchen = plan.items.find((it) => it.entity === 'light.cuisine').id;
  assert.equal(floorViews(lit.plan)[0].doc.items.find((it) => it.id === kitchen).entity, undefined);
  assert.equal(floorViews(lit.plan).flatMap((v) => v.doc.items ?? []).filter((it) => it.entity === 'light.cuisine').length, 1, 'jamais deux fois la même');
  assert.deepEqual(weigh({ id: 'a', kind: 'lights', lights: [{ entity: 'light.x', room: 'Piscine' }] }, plan), { placed: 0, not_placed: ['light.x'] });
  assert.match(weigh({ id: 'a', kind: 'lights', lights: [] }, null).error, /no home/);
});

test('l’adresse qu’un assistant peut joindre', async () => {
  assert.equal(publicAddress(['http://192.168.1.10:8123', null, 'https://homeassistant.local:8123', 'https://10.0.0.2', 'https://hass', 'https://maison.exemple.fr/lovelace']), 'https://maison.exemple.fr');
  assert.equal(publicAddress(['http://maison.exemple.fr', 'pas une adresse', undefined]), null, 'il faut du https');
  assert.equal(publicAddress(['https://172.20.0.1', 'https://127.0.0.1:8123', 'https://[fe80::1]:8123', 'https://ha.lan']), null);
  const cloud = (status) => ({ callWS: async (m) => { assert.equal(m.type, 'cloud/status'); if (status instanceof Error) throw status; return status; }, config: { components: ['cloud', 'mcp_server'] } });
  assert.equal(await assistantAddress(cloud({ remote_domain: 'abc.ui.nabu.casa', prefs: { remote_enabled: true } }), 'http://192.168.1.10:8123'), 'https://abc.ui.nabu.casa');
  assert.equal(await assistantAddress(cloud({ remote_domain: 'abc.ui.nabu.casa', prefs: { remote_enabled: false } }), 'http://192.168.1.10:8123'), null, 'l’accès à distance est coupé');
  assert.equal(await assistantAddress(cloud(new Error('non')), 'http://localhost'), null);
  assert.equal(await assistantAddress({ config: { components: [] }, callWS: () => assert.fail('pas de Cloud') }, 'https://ma.maison.fr'), 'https://ma.maison.fr');
  assert.equal(assistantDoor(cloud({})), true);
  assert.equal(assistantDoor({ config: { components: ['cloud'] } }), false);
});
