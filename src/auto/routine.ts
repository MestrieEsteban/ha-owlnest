/**
 * auto/routine.ts — une automatisation à plusieurs temps.
 *
 * Une recette (voir recipe.ts) tient en « quand ceci, faire cela ». Ici il peut
 * y avoir plusieurs déclencheurs, plusieurs actions à la suite et une condition
 * sur un autre appareil. Chaque morceau reste celui des recettes : la phrase
 * qu'on relit et ce qui part chez Home Assistant viennent du même endroit.
 */
import type { Hass } from '../types';
import { t } from '../i18n';
import { onlyLabel, speaksPlural, thenText, toConfig, whenText, type Only, type Recipe } from './recipe';

type Bag = Record<string, unknown>;
export type When = Recipe['when'];
/** `after` : des minutes d'attente avant de le faire. `message` : ce que dit la notification. */
export type Then = Recipe['then'] & { after?: number; message?: string };
export type If = { entity: string; state: string } | { entity: string; above?: number; below?: number };

export interface Routine {
  name: string;
  whens: When[];
  thens: Then[];
  only: Only;
  between?: [string, string];
  ifs: If[];
  /** Faire l'inverse après : seulement avec un déclencheur et une action. */
  undo: number | null;
}

/** Les mots de la maison : le nom d'un appareil, un état en toutes lettres, une unité. */
export interface Words { name: (id: string) => string; state: (id: string, state: string) => string; unit: (id: string) => string }

/** Elle tient dans une recette : on peut la relire et la régler dans la maison. */
export function asRecipe(r: Routine): Recipe | null {
  const [when] = r.whens, [then] = r.thens;
  if (r.whens.length !== 1 || r.thens.length !== 1 || r.ifs.length || r.between || then.after || then.message) return null;
  return { when, then: { kind: then.kind, entities: then.entities, ...(then.level === undefined ? {} : { level: then.level }), ...(then.service ? { service: then.service } : {}) }, only: r.only, undo: r.undo };
}

const single = (r: Routine, when: When, then: Then): Recipe => ({ when, then, only: r.only, undo: null });

/** Tous les noms : on ne valide pas « +4 » sans savoir lesquels. */
const every = (ids: string[], w: Words, link: string) => { const all = ids.map(w.name); return all.length < 2 ? all[0] ?? '' : `${all.slice(0, -1).join(', ')} ${link} ${all[all.length - 1]}`; };

/** Ce qu'elle fera, une idée par ligne, écrit par la carte et non par l'IA. */
export function routineLines(r: Routine, w: Words): { when: string; rest: string[] } {
  const cap = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`, one = ['*'];
  const whens = r.whens.map((when) => whenText(single(r, { ...when, entities: when.entities.length ? one : [] }, r.thens[0]), () => every(when.entities, w, t(when.kind === 'quiet' ? 'autoAnd' : 'autoOr')), when.entities[0] ? w.unit(when.entities[0]) : ''));
  const rest: string[] = [];
  if (r.only !== 'always') rest.push(cap(onlyLabel(r.only)));
  if (r.between) rest.push(t('routineBetween').replace('{a}', r.between[0]).replace('{b}', r.between[1]));
  for (const c of r.ifs) {
    const n = 'state' in c ? w.state(c.entity, c.state).toLowerCase() : [c.above === undefined ? '' : `> ${c.above}${w.unit(c.entity)}`, c.below === undefined ? '' : `< ${c.below}${w.unit(c.entity)}`].filter(Boolean).join(', ');
    rest.push(t('routineIf').replace('{x}', w.name(c.entity)).replace('{state}', n));
  }
  for (const then of r.thens) {
    const what = then.kind === 'notify' && then.message ? `${t('autoThenNotify')} : « ${then.message} »` : thenText(single(r, r.whens[0], { ...then, entities: one }), () => every(then.entities, w, t('autoAnd')));
    rest.push(cap(then.after ? t('routineAfter').replace('{n}', String(then.after)).replace('{what}', what) : what));
  }
  if (r.undo !== null) rest.push(r.undo ? t('routineUndo').replace('{n}', String(r.undo)) : t('routineUndoNow'));
  return { when: cap(whens.join(` ${t('autoOr')} `)), rest };
}

/** Pour Home Assistant : les morceaux des recettes, mis bout à bout. */
export function routineConfig(r: Routine, version?: string): Bag {
  const modern = speaksPlural(version), alone = r.whens.length === 1 && r.thens.length === 1 && !r.thens[0].after;
  const part = (x: Recipe) => toConfig(x, r.name, '2026.1') as { triggers: Bag[]; conditions: Bag[]; actions: Bag[]; mode: string };
  const own = (x: Recipe) => toConfig(x, r.name, version) as Record<string, Bag[]>;
  const triggers = r.whens.flatMap((w) => own(single(r, w, r.thens[0]))[modern ? 'triggers' : 'trigger']);
  // « Plus personne » ajoute sa propre condition ; elle n'a de sens que pour lui seul.
  const conditions = [...part(r.whens.length === 1 ? single(r, r.whens[0], r.thens[0]) : { ...single(r, { kind: 'sunset', entities: [] }, r.thens[0]) }).conditions];
  if (r.between) conditions.push({ condition: 'time', after: `${r.between[0]}:00`, before: `${r.between[1]}:00` });
  for (const c of r.ifs) conditions.push('state' in c
    ? { condition: 'state', entity_id: c.entity, state: c.state }
    : { condition: 'numeric_state', entity_id: c.entity, ...(c.above === undefined ? {} : { above: c.above }), ...(c.below === undefined ? {} : { below: c.below }) });
  const actions = r.thens.flatMap((then) => {
    const steps = own({ ...single(r, r.whens[0], then), undo: alone ? r.undo : null })[modern ? 'actions' : 'action'];
    if (then.kind === 'notify' && then.message) for (const s of steps) if (s.data) s.data = { ...(s.data as Bag), message: then.message };
    return [...(then.after ? [{ delay: { minutes: then.after } }] : []), ...steps];
  });
  return {
    alias: r.name, description: t('autoMadeWith'),
    [modern ? 'triggers' : 'trigger']: triggers, [modern ? 'conditions' : 'condition']: conditions, [modern ? 'actions' : 'action']: actions,
    mode: alone && r.undo !== null ? 'restart' : 'single',
  };
}

/** Le premier téléphone à prévenir ; vide : une notification dans Home Assistant. */
export function phoneOf(hass: Hass): string {
  const id = Object.keys(hass.services?.notify ?? {}).find((x) => x.startsWith('mobile_app_'));
  return id ? `notify.${id}` : '';
}

/** Rend son identifiant, pour pouvoir la retirer. */
export async function createAutomation(hass: Hass, config: Bag): Promise<string> {
  const uid = String(Date.now());
  await hass.callApi!('POST', `config/automation/config/${uid}`, config);
  return uid;
}
export const removeAutomation = (hass: Hass, uid: string): Promise<unknown> => hass.callApi!('DELETE', `config/automation/config/${uid}`);
