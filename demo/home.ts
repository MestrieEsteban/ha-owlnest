/**
 * home.ts — la maison de la démo en ligne.
 *
 * Personne ne l'a dessinée : c'est la carte qui l'a faite, d'après la phrase
 * ci-dessous et les pièces du Home Assistant simulé, exactement comme elle
 * dessinera celle du visiteur. Les appareils sont ensuite posés sur les
 * meubles qui leur ressemblent (la télé sur la télé), et la porte d'entrée
 * suit son capteur.
 */

import * as THREE from 'three';
import type { HassState, OwlnestScene } from '../src/types';
import { setLang, t } from '../src/i18n';
import { readWords } from '../src/plan/describe';
import { arrangeAnyway } from '../src/plan/arrange';
import { readBrief } from '../src/plan/brief-read';
import { planFromBrief, roomsBeside } from '../src/plan/brief';
import { furnishHouse, itemsIn } from '../src/plan/furnish';
import { adoptNames, placeLights, type KnownHome } from '../src/plan/known-home';
import { placeDevices, withMachines } from '../src/plan/known-devices';
import { tells } from '../src/alive/spots';
import { ROOM_TYPES, roomTypeOf, type RoomType } from '../src/plan/rooms';
import { catalogItem } from '../src/plan/catalog';
import { floorDoc, floorViews, withFloorDoc } from '../src/plan/floors';
import { faces, openingPoint, wallEnds } from '../src/plan/graph';
import { add, mul, norm, perp, pointInPolygon, sub, type Pt } from '../src/plan/geometry';
import { leafName } from '../src/plan/build';
import { buildHouse } from '../src/plan/house';
import type { PlanDoc } from '../src/plan/types';
import { inSeason } from '../src/season/christmas';
import { TREE_MODEL } from '../src/season/tree';
import { insetRoom } from '../src/plan/inset';
import { overItem } from '../src/plan/furniture';
import { nextSun, outside } from './life';

export type DemoLang = 'fr' | 'en';

/** La phrase d'où vient cette maison ; la visite la montre. */
export const SENTENCE: Record<DemoLang, string> = {
  en: '120 m² single-storey house, 3 bedrooms, office, open kitchen, terrace',
  fr: 'Maison de plain-pied de 120 m², 3 chambres, bureau, cuisine ouverte, terrasse',
};

type RoomKey = 'living' | 'kitchen' | 'entrance' | 'corridor' | 'bedroom1' | 'bedroom2' | 'bedroom3' | 'office' | 'bathroom' | 'toilet' | 'terrace';

/** Les pièces de ce Home Assistant. Des noms simples : la maison du visiteur prend ceux de ses pièces. */
const ROOMS: Record<RoomKey, [en: string, fr: string]> = {
  living: ['Living room', 'Salon'],
  kitchen: ['Kitchen', 'Cuisine'],
  entrance: ['Entrance', 'Entrée'],
  corridor: ['Hallway', 'Couloir'],
  bedroom1: ['Bedroom 1', 'Chambre 1'],
  bedroom2: ['Bedroom 2', 'Chambre 2'],
  bedroom3: ['Bedroom 3', 'Chambre 3'],
  office: ['Office', 'Bureau'],
  bathroom: ['Bathroom', 'Salle de bain'],
  toilet: ['Toilet', 'WC'],
  terrace: ['Terrace', 'Terrasse'],
};

const WARM = [255, 176, 96], WHITE = [255, 232, 205], ROSE = [255, 120, 180], SKY = [120, 170, 255];

/** Ses lampes : pièce, nom, allumée en arrivant, couleur et intensité. */
const LIGHTS: Record<string, [room: RoomKey, en: string, fr: string, on: boolean, rgb: number[], brightness: number]> = {
  'light.living_ceiling': ['living', 'Living room ceiling light', 'Plafonnier du salon', false, WHITE, 200],
  'light.living_floor_lamp': ['living', 'Floor lamp', 'Lampadaire', true, WARM, 210],
  'light.kitchen': ['kitchen', 'Kitchen ceiling light', 'Plafonnier de la cuisine', true, WHITE, 230],
  'light.entrance': ['entrance', 'Entrance ceiling light', 'Plafonnier de l’entrée', false, WHITE, 210],
  'light.bedside': ['bedroom1', 'Bedside lamp', 'Lampe de chevet', false, WARM, 190],
  'light.bedside_2': ['bedroom2', 'Pink bedside lamp', 'Lampe de chevet rose', true, ROSE, 170],
  'light.bedroom_3': ['bedroom3', 'Blue ceiling light', 'Plafonnier bleu', false, SKY, 190],
  'light.desk': ['office', 'Desk lamp', 'Lampe de bureau', true, WHITE, 190],
  'light.bathroom': ['bathroom', 'Bathroom ceiling light', 'Plafonnier de la salle de bain', false, WHITE, 220],
  'light.terrace': ['terrace', 'Terrace wall light', 'Applique de la terrasse', true, WARM, 170],
};

/** Le reste de la maison. */
const DEVICES: Record<string, [room: RoomKey, en: string, fr: string, icon: string, state: string, attributes: Record<string, unknown>]> = {
  'media_player.tv': ['living', 'Television', 'Télévision', 'mdi:television', 'playing', { media_title: 'Big Buck Bunny', volume_level: 0.3 }],
  'sensor.living_temperature': ['living', 'Living room temperature', 'Température du salon', 'mdi:thermometer', '21.4', { unit_of_measurement: '°C', device_class: 'temperature', state_class: 'measurement' }],
  'switch.coffee_machine': ['kitchen', 'Coffee machine', 'Cafetière', 'mdi:coffee-maker', 'off', {}],
  'sensor.bedroom_temperature': ['bedroom1', 'Bedroom temperature', 'Température de la chambre', 'mdi:thermometer', '19.2', { unit_of_measurement: '°C', device_class: 'temperature', state_class: 'measurement' }],
  'climate.bedroom': ['bedroom1', 'Bedroom heating', 'Chauffage de la chambre', 'mdi:radiator', 'heat', { hvac_modes: ['off', 'heat'], hvac_action: 'heating', current_temperature: 19.2, temperature: 20.5, min_temp: 7, max_temp: 30 }],
  'binary_sensor.front_door': ['entrance', 'Front door', 'Porte d’entrée', 'mdi:door', 'off', { device_class: 'door' }],
  'binary_sensor.entrance_motion': ['entrance', 'Entrance motion', 'Mouvement entrée', 'mdi:motion-sensor', 'off', { device_class: 'motion' }],
  // Entrouverte : s'il se met à pleuvoir, la carte le dira.
  'binary_sensor.office_window': ['office', 'Office window', 'Fenêtre du bureau', 'mdi:window-open-variant', 'on', { device_class: 'window' }],
  'binary_sensor.bedroom_window': ['bedroom1', 'Bedroom window', 'Fenêtre de la chambre', 'mdi:window-closed-variant', 'off', { device_class: 'window' }],
  'climate.office': ['office', 'Office heating', 'Chauffage du bureau', 'mdi:radiator', 'heat', { hvac_modes: ['off', 'heat'], hvac_action: 'idle', current_temperature: 20.4, temperature: 20, min_temp: 7, max_temp: 28, target_temp_step: 0.5, supported_features: 385 }],
  'vacuum.robot': ['living', 'Robot vacuum', 'Robot aspirateur', 'mdi:robot-vacuum', 'docked', { battery_level: 100, supported_features: 12316 }],
  'media_player.kitchen_speaker': ['kitchen', 'Kitchen speaker', 'Enceinte de la cuisine', 'mdi:speaker', 'idle', { device_class: 'speaker', volume_level: 0.35 }],
  'cover.living_shutter': ['living', 'Living room shutter', 'Volet du salon', 'mdi:window-shutter-open', 'open', { device_class: 'shutter', current_position: 100, supported_features: 15 }],
  'cover.living_curtains': ['living', 'Living room curtains', 'Rideaux du salon', 'mdi:curtains', 'open', { device_class: 'curtain', current_position: 100, supported_features: 15 }],
  'cover.bedroom_shutter': ['bedroom1', 'Bedroom shutter', 'Volet de la chambre', 'mdi:window-shutter-open', 'open', { device_class: 'shutter', current_position: 100, supported_features: 15 }],
  'cover.bedroom_2_shutter': ['bedroom2', 'Bedroom 2 shutter', 'Volet de la chambre 2', 'mdi:window-shutter-open', 'open', { device_class: 'shutter', current_position: 100, supported_features: 15 }],
  'cover.bedroom_3_shutter': ['bedroom3', 'Bedroom 3 shutter', 'Volet de la chambre 3', 'mdi:window-shutter-open', 'open', { device_class: 'shutter', current_position: 60, supported_features: 15 }],
  'cover.office_blind': ['office', 'Office blind', 'Store du bureau', 'mdi:roller-shade', 'open', { device_class: 'shade', current_position: 100, supported_features: 15 }],
};

const TEMP = ['temperature', '°C'], DAMP = ['humidity', '%'], AIR = ['carbon_dioxide', 'ppm'], WATTS = ['power', 'W'];

/** Ce que la maison mesure sans le montrer : les vues de chaleur, d'air et d'énergie s'en servent. `device` : leur appareil. */
const SENSORS: Record<string, [room: RoomKey, en: string, fr: string, kind: string[], device: string]> = {
  'sensor.living_humidity': ['living', 'Living room humidity', 'Humidité du salon', DAMP, 'air_living'],
  'sensor.living_co2': ['living', 'Living room air', 'Air du salon', AIR, 'air_living'],
  'sensor.kitchen_temperature': ['kitchen', 'Kitchen temperature', 'Température de la cuisine', TEMP, 'air_kitchen'],
  'sensor.kitchen_humidity': ['kitchen', 'Kitchen humidity', 'Humidité de la cuisine', DAMP, 'air_kitchen'],
  'sensor.bedroom_humidity': ['bedroom1', 'Bedroom humidity', 'Humidité de la chambre', DAMP, 'air_bedroom'],
  'sensor.bedroom_co2': ['bedroom1', 'Bedroom air', 'Air de la chambre', AIR, 'air_bedroom'],
  'sensor.bedroom_2_temperature': ['bedroom2', 'Bedroom 2 temperature', 'Température de la chambre 2', TEMP, 'air_bedroom2'],
  'sensor.bedroom_3_temperature': ['bedroom3', 'Bedroom 3 temperature', 'Température de la chambre 3', TEMP, 'air_bedroom3'],
  'sensor.office_temperature': ['office', 'Office temperature', 'Température du bureau', TEMP, 'air_office'],
  'sensor.office_co2': ['office', 'Office air', 'Air du bureau', AIR, 'air_office'],
  'sensor.bathroom_temperature': ['bathroom', 'Bathroom temperature', 'Température de la salle de bain', TEMP, 'air_bathroom'],
  'sensor.bathroom_humidity': ['bathroom', 'Bathroom humidity', 'Humidité de la salle de bain', DAMP, 'air_bathroom'],
  'sensor.tv_power': ['living', 'Television power', 'Consommation de la télévision', WATTS, 'plug_tv'],
  'sensor.box_power': ['living', 'Router power', 'Consommation de la box', WATTS, 'plug_box'],
  'sensor.coffee_power': ['kitchen', 'Coffee machine power', 'Consommation de la cafetière', WATTS, 'plug_coffee'],
  'sensor.fridge_power': ['kitchen', 'Fridge power', 'Consommation du frigo', WATTS, 'plug_fridge'],
  'sensor.desk_power': ['office', 'Desk power', 'Consommation du bureau', WATTS, 'plug_desk'],
  'sensor.washer_power': ['bathroom', 'Washing machine power', 'Consommation du lave-linge', WATTS, 'plug_washer'],
  'sensor.door_battery': ['entrance', 'Front door sensor battery', 'Pile du capteur de la porte', ['battery', '%'], 'door'],
  ...Object.fromEntries(([['living', 'Living room', 'salon'], ['kitchen', 'Kitchen', 'cuisine'], ['office', 'Office', 'bureau'], ['bathroom', 'Bathroom', 'salle de bain'], ['corridor', 'Hallway', 'couloir']] as [RoomKey, string, string][])
    .map(([room, en, fr]) => [`binary_sensor.${room === 'corridor' ? 'hallway' : room}_motion`, [room, `${en} motion`, `Mouvement ${fr}`, ['motion'], `motion_${room}`]])),
};

/** L'appareil des entités montrées : une seule pastille par appareil dans une maison qu'on dessine. */
const DEVICE_OF: Record<string, string> = { 'sensor.living_temperature': 'air_living', 'sensor.bedroom_temperature': 'air_bedroom', 'media_player.tv': 'plug_tv', 'switch.coffee_machine': 'plug_coffee', 'light.desk': 'plug_desk', 'binary_sensor.front_door': 'door' };

/** Sans pièce : les habitants, et les prises de Noël. */
const ELSEWHERE: Record<string, [en: string, fr: string, icon: string, state: string, attributes?: Record<string, unknown>]> = {
  'person.emma': ['Emma', 'Emma', 'mdi:account', 'home'],
  'person.leo': ['Leo', 'Léo', 'mdi:account', 'home'],
  'zone.home': ['Home', 'Maison', 'mdi:home', '2', { persons: ['person.emma', 'person.leo'] }],
  ...(inSeason(new Date()) ? {
    'switch.christmas_tree': ['Christmas tree', 'Sapin de Noël', 'mdi:pine-tree', 'on'],
    'switch.christmas_lights': ['Outdoor Christmas lights', 'Guirlandes de Noël dehors', 'mdi:string-lights', 'on'],
  } as Record<string, [string, string, string, string]> : {}),
};

const TEXT = {
  en: { weather: 'Weather', entrance: 'Entrance', rule: 'Front door opened', toast: 'The front door just opened' },
  fr: { weather: 'Météo', entrance: 'Entrée', rule: 'Porte d’entrée ouverte', toast: 'La porte d’entrée vient de s’ouvrir' },
};

const pickName = (names: readonly string[], lang: DemoLang) => names[lang === 'fr' ? 1 : 0];

/**
 * Position du soleil pour une heure de la journée.
 *
 * Un modèle volontairement simple (lever 6 h, coucher 20 h, 55° au zénith) :
 * la démo doit montrer le jour, le couchant et la nuit, pas faire de
 * l'astronomie.
 */
export function sunAt(hour: number): { elevation: number; azimuth: number } {
  const day = (hour - 6) / 14; // 0 au lever, 1 au coucher
  // La nuit, le soleil descend jusqu'à -25° en trois heures puis y reste.
  const hoursFromHorizon = hour < 6 ? 6 - hour : hour - 20;
  const elevation = day >= 0 && day <= 1
    ? 55 * Math.sin(Math.PI * day)
    : -25 * Math.min(1, hoursFromHorizon / 3);
  const azimuth = 90 + day * 180;
  return { elevation: Math.round(elevation * 10) / 10, azimuth: Math.round(azimuth) };
}

export const START_HOUR = 18.6;

/** Tout est ainsi depuis deux heures. */
const state = (s: string, attributes: Record<string, unknown>) => ({ state: s, attributes, last_changed: new Date(Date.now() - 7_200_000).toISOString() }) as unknown as HassState;

/**
 * La maison d'un lien arrive sans appareils. On lui en prête : une lampe par
 * pièce, celles du soir allumées, pour qu'elle vive elle aussi.
 */
export function lendLights(home: PlanDoc, lang: DemoLang): { plan: PlanDoc; states: Record<string, HassState> } {
  const states: Record<string, HassState> = {};
  let plan = home, n = 0;
  for (const v of floorViews(home)) {
    const lit = new Set<string>();
    for (const r of v.doc.rooms) {
      const lamp = itemsIn(v.doc, r.id).filter((it) => catalogItem(it.model)?.light && !lit.has(it.id)).sort((a, b) => Number(!!catalogItem(a.model)?.ceiling) - Number(!!catalogItem(b.model)?.ceiling))[0];
      if (lamp) lit.add(lamp.id);
      if (!lamp || n >= 14) continue;
      const entity = `light.home_${++n}`, on = !/^(bathroom|toilet|corridor|storage|garage)$/.test(roomTypeOf(r.name) ?? '');
      states[entity] = state(on ? 'on' : 'off', {
        friendly_name: lang === 'fr' ? `Lampe · ${r.name}` : `Lamp · ${r.name}`, supported_color_modes: ['rgb'], color_mode: on ? 'rgb' : null,
        ...(on ? { brightness: 200, rgb_color: WARM } : {}), _demo_rgb: WARM, _demo_brightness: 200,
      });
      const doc = floorDoc(plan, v.index);
      plan = withFloorDoc(plan, v.index, { ...doc, items: doc.items!.map((it) => (it.id === lamp.id ? { ...it, entity } : it)) });
    }
  }
  return { plan, states };
}

/** Les états de toute la maison, à l'arrivée. */
export function demoStates(lang: DemoLang): Record<string, HassState> {
  const out: Record<string, HassState> = {
    'sun.sun': state('above_horizon', { friendly_name: 'Sun', ...sunAt(START_HOUR), next_setting: nextSun(Date.now(), true), next_rising: nextSun(Date.now(), false) }),
    'weather.home': state('partlycloudy', { friendly_name: TEXT[lang].weather, temperature: outside(Date.now()), temperature_unit: '°C', supported_features: 3 }),
  };
  for (const [id, [, en, fr, on, rgb, brightness]] of Object.entries(LIGHTS)) {
    out[id] = state(on ? 'on' : 'off', {
      friendly_name: pickName([en, fr], lang), supported_color_modes: ['rgb'], color_mode: on ? 'rgb' : null,
      ...(on ? { brightness, rgb_color: rgb } : {}),
      // Couleur et intensité retrouvées au rallumage, comme une vraie lampe.
      _demo_rgb: rgb, _demo_brightness: brightness,
    });
  }
  for (const [id, [, en, fr, icon, s, attributes]] of Object.entries(DEVICES)) out[id] = state(s, { friendly_name: pickName([en, fr], lang), icon, ...attributes });
  for (const [id, [en, fr, icon, s, attributes]] of Object.entries(ELSEWHERE)) out[id] = state(s, { friendly_name: pickName([en, fr], lang), icon, ...attributes });
  for (const [id, [, en, fr, [device_class, unit]]] of Object.entries(SENSORS)) {
    out[id] = state(id.startsWith('binary') ? 'off' : id === 'sensor.door_battery' ? '9' : '0', { friendly_name: pickName([en, fr], lang), device_class, ...(unit ? { unit_of_measurement: unit, state_class: 'measurement' } : {}) });
  }
  return out;
}

/** Les registres de Home Assistant : ses pièces, et ce qui s'y trouve. */
export function demoRegistries(lang: DemoLang) {
  const areas = Object.fromEntries(Object.entries(ROOMS).map(([id, names]) => [id, { area_id: id, name: pickName(names, lang), floor_id: 'ground' }]));
  const all = [...Object.entries(LIGHTS), ...Object.entries(DEVICES), ...Object.entries(SENSORS)] as [string, [RoomKey, ...unknown[]]][];
  const deviceOf = (id: string) => DEVICE_OF[id] ?? SENSORS[id]?.[4];
  const entities = Object.fromEntries(all.map(([id, [room]]) => [id, { entity_id: id, area_id: room, ...(deviceOf(id) ? { device_id: deviceOf(id) } : {}) }]));
  const devices = Object.fromEntries(all.flatMap(([id, [room]]) => { const d = deviceOf(id); return d ? [[d, { id: d, name: d, area_id: room }]] : []; }));
  return { areas, entities, devices, floors: { ground: { floor_id: 'ground', name: lang === 'fr' ? 'Rez-de-chaussée' : 'Ground floor', level: 0 } } };
}

const nameOf = (k: RoomType | 'landing' | 'basement' | 'floor') => t(k === 'landing' ? 'planRoomLanding' : k === 'basement' ? 'floorBasement' : k === 'floor' ? 'floorUpper' : ROOM_TYPES[k].label);

const knownOf = (lang: DemoLang): KnownHome => ({
  areas: Object.entries(ROOMS).map(([id, names]) => ({ id, name: pickName(names, lang) })),
  lights: Object.entries(LIGHTS).map(([entity, [room, en, fr]]) => ({ entity, name: pickName([en, fr], lang), area: room })),
  devices: Object.entries(DEVICES).map(([entity, [room, en, fr, , , attributes]]) => ({ entity, name: pickName([en, fr], lang), area: room, kind: attributes.device_class as string | undefined })),
  machines: [
    ...Object.entries(DEVICES).map(([entity, [area, en, fr, , , attributes]]) => ({ entity, area, name: pickName([en, fr], lang), kind: attributes.device_class as string | undefined })),
    ...Object.entries(SENSORS).map(([entity, [area, en, fr, [kind]]]) => ({ entity, area, name: pickName([en, fr], lang), kind })),
  ].flatMap(({ area, ...thing }) => tells(thing).map((role) => ({ role, area }))),
});

/** Le sapin, dans un coin libre du salon, loin des portes. */
function withTree(plan: PlanDoc, lang: DemoLang): PlanDoc {
  const seed = plan.rooms.find((r) => roomTypeOf(r.name) === 'living')?.seed, room = seed && faces(plan).find((f) => pointInPolygon(seed, f.poly));
  if (!room) return plan;
  const doors = plan.openings.filter((o) => o.kind !== 'window').map((o) => openingPoint(plan, o)).filter((p): p is Pt => !!p);
  const free = insetRoom(plan, room.nodes, room.poly, 0.75).flatMap((p, i, all) => { const q = all[(i + 1) % all.length]; return [0, 0.2, 0.4, 0.6, 0.8].map((k) => add(p, mul(sub(q, p), k))); })
    .filter((p) => !(plan.items ?? []).some((it) => overItem(it, p, 0.55)) && doors.every((d) => Math.hypot(d.x - p.x, d.y - p.y) > 1.3));
  if (!free.length) return plan;
  const at = free[0];
  return { ...plan, items: [...(plan.items ?? []), { id: 'tree', model: TREE_MODEL, x: Math.round(at.x * 100) / 100, y: Math.round(at.y * 100) / 100, rotation: 0, entity: 'switch.christmas_tree', name: lang === 'fr' ? 'Sapin' : 'Tree' }] };
}

/** Le plan que la carte tire de la phrase, meublé, avec les lampes de ce Home Assistant. */
export function demoPlan(lang: DemoLang): PlanDoc {
  setLang(lang);
  const known = knownOf(lang);
  const { plan, wanted } = planFromBrief(readBrief(arrangeAnyway(readWords(SENTENCE[lang]).wish, nameOf).brief), { aspect: 1 });
  const home = withMachines(placeLights(furnishHouse(adoptNames(plan, known.areas), wanted), known).plan, known);
  return inSeason(new Date()) ? withTree(home, lang) : home;
}

/** La scène complète, telle que la carte l'enregistrerait. */
export function demoScene(lang: DemoLang, shared?: PlanDoc | null): OwlnestScene {
  const base = {
    version: 1, scene_id: 'main', model_url: '', cards: [],
    settings: {
      sun_entity: 'sun.sun', weather_entity: 'weather.home', rendering: { garden: 'some' },
      // En décembre, elle est décorée comme les nôtres.
      ...(inSeason(new Date()) ? { christmas: { lights: true, wreath: true, snowman: true, lights_entity: 'switch.christmas_lights' } } : {}),
    },
  };
  // La maison d'un lien : la voici seule, sans les appareils de la nôtre.
  if (shared) return { ...base, plan: shared, anchors: [], camera_views: [], rules: [], parts: [] } as unknown as OwlnestScene;

  const plan = demoPlan(lang), text = TEXT[lang];
  // Le centre du plan est celui de la scène 3D : on le fixe, pour y poser les appareils.
  const box = buildHouse(plan, 0).groundBox!.getCenter(new THREE.Vector3());
  const xs = plan.nodes.map((n) => n.x), ys = plan.nodes.map((n) => n.y);
  plan.origin = { x: Math.round((Math.min(...xs) + Math.max(...xs)) * 5) / 10, y: Math.round((Math.min(...ys) + Math.max(...ys)) * 5) / 10 };
  const at = (p: Pt, height: number): [number, number, number] => [p.x - plan.origin!.x, height - box.y, p.y - plan.origin!.y];

  const all = faces(plan);
  const room = (k: RoomKey) => {
    const r = plan.rooms.find((q) => q.name === pickName(ROOMS[k], lang))!;
    return { id: r.id, poly: all.filter((f) => pointInPolygon(r.seed, f.poly)).sort((a, b) => a.area - b.area)[0].poly };
  };
  const door = plan.openings.find((o) => { const w = plan.walls.find((q) => q.id === o.wall)!, s = roomsBeside(plan, w, all); return o.kind === 'door' && o.style === 'entry' && (!s.front || !s.back); })!;
  const step = openingPoint(plan, door)!, hall = plan.rooms.find((r) => r.id === room('entrance').id)!.seed;
  // Droit vers l'intérieur : la caméra attend dehors, face à la porte.
  const wall = plan.walls.find((w) => w.id === door.wall)!, [a, b] = wallEnds(plan, wall), n = norm(perp(sub(b, a)));
  const inward = mul(n, Math.sign(n.x * (hall.x - step.x) + n.y * (hall.y - step.y)) || 1);
  const settled = placeDevices(plan, knownOf(lang));
  return {
    ...base, plan,
    anchors: settled.pins.map(({ entity, name, at: spot, height }) => ({
      // Dans la démo, un appui sur le capteur fait comme si la porte s'ouvrait.
      id: `demo_${entity.split('.')[1]}`, entity, kind: 'entity', label: name, icon: DEVICES[entity][3], position: at(spot, height), ...(entity.startsWith('binary') ? { tapAction: 'toggle' } : {}),
    })),
    // La carte retrouve la géométrie du vantail d'après le plan.
    parts: settled.doors.map(({ entity, name, opening }) => ({ id: `demo_${opening}`, label: name, node: leafName(opening, 1), mesh: '', triangle: 0, motion: 'swing', entity, angle: 95, duration: 1.2, openColor: '#ff7043' })),
    camera_views: [{
      id: 'entrance', label: text.entrance, icon: '',
      position: at({ x: step.x - inward.x * 5.2 - inward.y * 2.2, y: step.y - inward.y * 5.2 + inward.x * 2.2 }, 4.4), target: at(add(step, mul(inward, 0.9)), 0.9),
    }],
    rules: [{
      id: 'demo_rule_door', label: text.rule, enabled: true,
      triggers: [{ type: 'entity_state', entity_id: 'binary_sensor.front_door', to: 'on' }],
      actions: [
        { type: 'go_to_view', view_id: 'entrance' },
        { type: 'call_service', domain: 'light', service: 'turn_on', service_data: { entity_id: 'light.entrance' } },
        { type: 'highlight_anchor', anchor: 'binary_sensor.front_door', color: '#ff5252', duration: 6 },
        { type: 'toast', message: text.toast },
      ],
    }],
  } as unknown as OwlnestScene;
}
