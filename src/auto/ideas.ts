/**
 * auto/ideas.ts — ce que cette maison pourrait faire toute seule.
 *
 * On regarde les appareils posés dans chaque pièce, et ce que les
 * automatisations existantes relient déjà. Ce qui manque et que presque tout le
 * monde aimerait avoir devient une idée, prête à créer d'une touche.
 */
import type { StringKey } from '../i18n';
import { type RoomType, roomTypeOf } from '../plan/rooms';
import type { AutoLink } from './links';
import { type Recipe, isAlert, isMotion, isOpening } from './recipe';

interface State { state: string; attributes?: Record<string, unknown> }
export interface IdeaHome {
  states: Record<string, State | undefined>;
  /** Les entités posées dans la maison. */
  entities: string[];
  /** Le nom de la pièce d'une entité. */
  room: (entity: string) => string | null;
  links: AutoLink[];
  /** Deux entités du même appareil : une litière qui allume sa propre lampe n'a pas besoin d'aide. */
  sameDevice?: (a: string, b: string) => boolean;
  /** Le service qui prévient un téléphone. */
  phone?: string;
}

export interface Idea { id: string; title: StringKey; room: string | null; recipe: Recipe; worth: number }

/** Les pièces où l'on ne fait que passer : la lumière peut y suivre les pas. */
const PASSING: Partial<Record<RoomType, number>> = { corridor: 9, entrance: 9, toilet: 8, garage: 8, storage: 7, laundry: 7, bathroom: 5, kitchen: 3 };

export function ideasFor(home: IdeaHome): Idea[] {
  const { states, links } = home, out: Idea[] = [];
  const usable = home.entities.filter((id) => { const s = states[id]?.state; return s !== undefined && s !== 'unavailable'; });
  const of = (d: string) => usable.filter((id) => id.startsWith(`${d}.`));
  const active = links.filter((l) => l.on);
  const drives = (from: (e: { entity?: string; outside?: string }) => boolean, to: string[]) =>
    active.some((l) => l.causes.some(from) && l.effects.some((e) => e.entity && to.includes(e.entity)));
  const warned = (id: string) => active.some((l) => l.causes.some((c) => c.entity === id) && l.effects.some((e) => e.outside === 'notify'));
  const rooms = new Map<string, string[]>();
  for (const id of usable) {
    const r = home.room(id);
    if (r) rooms.set(r, [...(rooms.get(r) ?? []), id]);
  }

  for (const [room, ids] of rooms) {
    const type = roomTypeOf(room), lights = ids.filter((x) => x.startsWith('light.')), motions = ids.filter((x) => isMotion(x, states[x]) && !lights.some((l) => home.sameDevice?.(x, l)));
    // 1. La lumière suit les pas.
    const pass = type && PASSING[type];
    if (pass && lights.length && motions.length && !drives((c) => !!c.entity && motions.includes(c.entity), lights)) {
      out.push({ id: `steps:${room}`, title: 'autoIdeaSteps', room, worth: 90 + pass, recipe: { when: { kind: 'seen', entities: motions.slice(0, 3) }, then: { kind: 'on', entities: lights.slice(0, 4) }, only: 'night', undo: 2 } });
    }
    // 2. Une fenêtre ouverte coupe le chauffage.
    const heat = ids.filter((x) => x.startsWith('climate.')), openings = ids.filter((x) => isOpening(x, states[x]) && states[x]?.attributes?.device_class !== 'garage_door');
    if (heat.length && openings.length && !drives((c) => !!c.entity && openings.includes(c.entity), heat)) {
      out.push({ id: `heat:${room}`, title: 'autoIdeaHeat', room, worth: 88, recipe: { when: { kind: 'left', entities: openings.slice(0, 3), at: 2 }, then: { kind: 'cut', entities: heat.slice(0, 2) }, only: 'always', undo: 0 } });
    }
    // 3. Un film commence, la lumière baisse.
    const tv = ids.filter((x) => x.startsWith('media_player.') && /tv|tele|cinema|shield|chromecast|projec/i.test(`${x} ${String(states[x]?.attributes?.friendly_name ?? '')} ${String(states[x]?.attributes?.device_class ?? '')}`));
    if (tv.length && lights.length && !drives((c) => !!c.entity && tv.includes(c.entity), lights)) {
      out.push({ id: `film:${room}`, title: 'autoIdeaFilm', room, worth: 70, recipe: { when: { kind: 'plays', entities: tv.slice(0, 1) }, then: { kind: 'on', entities: lights.slice(0, 4), level: 15 }, only: 'night', undo: null } });
    }
    // 4. Trop humide : on ventile.
    const damp = ids.filter((x) => states[x]?.attributes?.device_class === 'humidity'), fan = ids.filter((x) => x.startsWith('fan.'));
    if (damp.length && fan.length && !drives((c) => !!c.entity && damp.includes(c.entity), fan)) {
      out.push({ id: `damp:${room}`, title: 'autoIdeaDamp', room, worth: 72, recipe: { when: { kind: 'above', entities: damp.slice(0, 1), at: 70 }, then: { kind: 'on', entities: fan.slice(0, 1) }, only: 'always', undo: 0 } });
    }
  }

  // 5. Un danger se dit tout de suite.
  const danger = usable.filter((x) => isAlert(x, states[x]) && !warned(x));
  if (danger.length) out.push({ id: 'danger', title: 'autoIdeaDanger', room: null, worth: 100, recipe: { when: { kind: 'alert', entities: danger.slice(0, 12) }, then: { kind: 'notify', entities: [], service: home.phone }, only: 'always', undo: null } });

  const lights = of('light'), covers = of('cover').filter((x) => !/garage|gate/.test(String(states[x]?.attributes?.device_class ?? '')));
  const gone = (c: { entity?: string; outside?: string }) => c.outside === 'home' || /^(person|device_tracker|zone|alarm_control_panel)\./.test(c.entity ?? '');
  // 6. Tout s'éteint derrière soi.
  if (lights.length > 1 && states['zone.home'] && !drives(gone, lights)) {
    out.push({ id: 'empty', title: 'autoIdeaEmpty', room: null, worth: 86, recipe: { when: { kind: 'empty', entities: [] }, then: { kind: 'off', entities: lights }, only: 'always', undo: null } });
  }
  // 7. Les volets se ferment avec le jour.
  if (covers.length && !drives((c) => c.outside === 'sun' || c.outside === 'time', covers)) {
    out.push({ id: 'dusk', title: 'autoIdeaDusk', room: null, worth: 84, recipe: { when: { kind: 'sunset', entities: [] }, then: { kind: 'close', entities: covers }, only: 'always', undo: null } });
  }
  // 8. Une porte oubliée ouverte.
  const doors = usable.filter((x) => isOpening(x, states[x]) && /door/.test(String(states[x]?.attributes?.device_class)) && /entr|front|garage|port|main|cave|back/i.test(`${x} ${String(states[x]?.attributes?.friendly_name ?? '')}`) && !warned(x));
  if (doors.length) out.push({ id: 'door', title: 'autoIdeaDoor', room: home.room(doors[0]), worth: 80, recipe: { when: { kind: 'left', entities: doors.slice(0, 4), at: 10 }, then: { kind: 'notify', entities: [], service: home.phone }, only: 'always', undo: null } });
  // 9. On rentre dans une maison éclairée.
  const hall = lights.filter((x) => { const k = roomTypeOf(home.room(x) ?? undefined); return k === 'entrance' || k === 'corridor'; });
  if (hall.length && states['zone.home'] && !drives(gone, hall)) {
    out.push({ id: 'welcome', title: 'autoIdeaWelcome', room: home.room(hall[0]), worth: 78, recipe: { when: { kind: 'back', entities: [] }, then: { kind: 'on', entities: hall.slice(0, 3) }, only: 'night', undo: null } });
  }
  return out.sort((a, b) => b.worth - a.worth).slice(0, 6);
}
