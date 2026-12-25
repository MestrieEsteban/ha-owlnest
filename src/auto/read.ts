/**
 * auto/read.ts — demander à Home Assistant ce que font ses automatisations.
 *
 * Il faut une question par automatisation, puis une par script appelé : huit à
 * la fois, et ce qui ne répond pas est laissé de côté.
 */
import type { Hass } from '../types';
import { normalizeName } from '../plan/rooms';
import { scriptsIn, type LinkHome } from './links';

export interface Configs { configs: Map<string, unknown>; scripts: Map<string, unknown> }

const each = async <T>(all: T[], run: (x: T) => Promise<void>) => {
  const queue = [...all];
  await Promise.all(Array.from({ length: 8 }, async () => { for (let x = queue.shift(); x !== undefined; x = queue.shift()) await run(x).catch(() => {}); }));
};

export async function readConfigs(hass: Hass, ids: string[]): Promise<Configs> {
  const configs = new Map<string, unknown>(), scripts = new Map<string, unknown>();
  const ask = async (type: string, entity_id: string) => (await hass.callWS<{ config?: unknown }>({ type, entity_id }))?.config ?? null;
  await each(ids, async (id) => { configs.set(id, await ask('automation/config', id)); });
  // Un script appelé par une automatisation agit pour elle : deux niveaux suffisent.
  for (let wave = new Set([...configs.values()].flatMap(scriptsIn)), n = 0; wave.size && n < 2; n++) {
    const todo = [...wave].filter((id) => !scripts.has(id));
    await each(todo, async (id) => { scripts.set(id, await ask('script/config', id)); });
    wave = new Set(todo.flatMap((id) => scriptsIn(scripts.get(id))));
  }
  return { configs, scripts };
}

/** Les étapes d'un script, telles que lues. */
export const stepsOf = (scripts: Map<string, unknown>) => (id: string): unknown => (scripts.get(id) as { sequence?: unknown } | null | undefined)?.sequence;

/** La maison, vue par une automatisation : qui porte ce nom, qui est dans cette pièce. */
export function linkHome(hass: Hass, devices: { id: string; name?: string | null }[], ofDevice: LinkHome['ofDevice'], ofArea: LinkHome['ofArea'], scripts: Map<string, unknown>): LinkHome {
  const names = new Map<string, string>();
  for (const d of devices) if (d.name) names.set(normalizeName(d.name), d.id);
  return {
    known: (id) => !!hass.states[id],
    ofDevice,
    ofArea,
    named: (n) => { const d = names.get(normalizeName(n)); return d ? ofDevice(d) : []; },
    scene: (id) => { const l = hass.states[id]?.attributes?.entity_id; return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []; },
    script: stepsOf(scripts),
  };
}

/** Les scènes citées par ces automatisations, lues une par une : seules celles faites dans l'interface se lisent. */
export async function readScenes(hass: Hass, from: unknown[]): Promise<Map<string, unknown>> {
  const ids = new Set<string>(), out = new Map<string, unknown>();
  const dig = (x: unknown, depth: number) => {
    if (depth > 14) return;
    if (typeof x === 'string') { if (/^scene\.[a-z0-9_]+$/.test(x) && hass.states[x]) ids.add(x); } else if (Array.isArray(x)) x.forEach((v) => dig(v, depth + 1)); else if (x && typeof x === 'object') Object.values(x).forEach((v) => dig(v, depth + 1));
  };
  from.forEach((x) => dig(x, 0));
  await each([...ids], async (id) => { const uid = hass.states[id].attributes?.id; if (typeof uid === 'string' && hass.callApi) out.set(id, await hass.callApi('GET', `config/scene/config/${uid}`)); });
  return out;
}
