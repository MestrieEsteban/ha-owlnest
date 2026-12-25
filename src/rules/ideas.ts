/**
 * rules/ideas.ts — des réactions toutes prêtes, avec ce que la maison a vraiment.
 *
 * Un exemple vide (« une porte s'ouvre ») demande à chacun de trouver quel
 * capteur et quelle vue mettre dedans. Ici tout est déjà rempli, et on ne parle
 * que d'appareils présents : sans aucun appareil, il reste l'heure.
 */
import { isAlert, isMotion, isOpening } from '../auto/recipe';
import type { Action, OwlnestRule } from './types';
import { referencedEntities, normalizeRule } from './types';

export interface ReactionHome {
  /** Les pièces dessinées : « étage:pièce », et leur nom. */
  rooms: { key: string; name: string }[];
  /** Ce que Home Assistant connaît ; `room` : la clé de sa pièce dessinée. */
  things: { entity: string; name: string; room: string | null }[];
  states: Record<string, { state: string; attributes?: Record<string, unknown> } | undefined>;
  /** L'appareil a sa pastille dans la maison : on peut la faire clignoter. */
  placed: (entity: string) => boolean;
}

export type ReactionKind = 'alert' | 'opens' | 'forgotten' | 'motion' | 'lamp' | 'person' | 'evening';
export interface ReactionIdea { kind: ReactionKind; /** L'appareil, la personne. */ name: string; /** La pièce montrée. */ room: string; rule: Omit<OwlnestRule, 'id'> }

/** Le soir, la carte revient à toute la maison. */
export const EVENING = '22:00';
const FORGOTTEN = 2 * 3600;

/** `say` : le message affiché, dans la langue de la carte. */
export function reactionIdeas(home: ReactionHome, rules: OwlnestRule[], say: (kind: ReactionKind, name: string) => string): ReactionIdea[] {
  const used = referencedEntities(rules), out: ReactionIdea[] = [];
  const things = home.things.filter((x) => !used.has(x.entity) && !['unavailable', 'unknown', undefined].includes(home.states[x.entity]?.state));
  const nameOf = (key: string | null) => home.rooms.find((r) => r.key === key)?.name ?? '';
  // Montrer une pièce n'a de sens que s'il y en a plusieurs.
  const shows = home.rooms.length > 1;
  const show = (x: { entity: string; room: string | null }): Action[] => [
    ...(shows && nameOf(x.room) ? [{ type: 'go_to_room', room: x.room! } as Action] : []),
    ...(home.placed(x.entity) ? [{ type: 'highlight_anchor', anchor: x.entity } as Action] : []),
  ];
  const domain = (id: string) => id.split('.')[0];
  /** Le premier qui convient, de préférence dans une pièce dessinée. */
  const first = (ok: (id: string) => boolean, inRoom = false) => {
    const all = things.filter((x) => ok(x.entity));
    return all.find((x) => nameOf(x.room)) ?? (inRoom ? undefined : all[0]);
  };
  const st = (id: string) => home.states[id] as Parameters<typeof isAlert>[1];
  const add = (kind: ReactionKind, x: { entity: string; name: string; room: string | null }, rule: Omit<OwlnestRule, 'id'>) =>
    out.push({ kind, name: x.name, room: nameOf(x.room), rule });

  const alert = first((id) => isAlert(id, st(id)));
  if (alert) add('alert', alert, { triggers: [{ type: 'entity_state', entity_id: alert.entity, to: 'on' }], actions: [{ type: 'toast', message: say('alert', alert.name), level: 'warn' }, ...show(alert)] });

  const door = shows ? first((id) => isOpening(id, st(id)), true) : undefined;
  if (door) add('opens', door, { triggers: [{ type: 'entity_state', entity_id: door.entity, to: 'on' }], actions: show(door) });

  const lamps = things.filter((x) => domain(x.entity) === 'light'), lamp = lamps.find((x) => nameOf(x.room)) ?? lamps[0];
  if (lamp) add('forgotten', lamp, { triggers: [{ type: 'entity_state', entity_id: lamp.entity, to: 'on', for: FORGOTTEN }], actions: [{ type: 'toast', message: say('forgotten', lamp.name), level: 'info' }, ...show(lamp)] });

  const motion = shows ? first((id) => isMotion(id, st(id)), true) : undefined;
  // Un détecteur part sans arrêt : une fois par minute suffit.
  if (motion) add('motion', motion, { triggers: [{ type: 'entity_state', entity_id: motion.entity, to: 'on' }], cooldown: 60, actions: show(motion) });

  const lit = shows && !door && !motion ? lamps.find((x) => nameOf(x.room)) : undefined;
  if (lit) add('lamp', lit, { triggers: [{ type: 'entity_state', entity_id: lit.entity, to: 'on' }], actions: show(lit) });

  const person = first((id) => domain(id) === 'person');
  if (person) add('person', person, { triggers: [{ type: 'entity_state', entity_id: person.entity, to: 'home' }], actions: [{ type: 'toast', message: say('person', person.name), level: 'info' }] });

  const timed = rules.some((r) => (normalizeRule(r).triggers ?? []).some((x) => x.type === 'time'));
  if (shows && !timed) out.push({ kind: 'evening', name: '', room: '', rule: { triggers: [{ type: 'time', at: EVENING }], actions: [{ type: 'go_to_room', room: '' }] } });
  return out.slice(0, 5);
}
