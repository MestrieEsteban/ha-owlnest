/**
 * moods/recipes.ts — des ambiances toutes faites, adaptées aux lampes qu'on a.
 *
 * Une recette ne connaît que trois choses : la hauteur d'une lampe (un
 * plafonnier n'a pas le même rôle qu'une lampe posée), sa place dans la pièce
 * (pour les dégradés) et ce qu'elle sait faire. Le résultat sert deux fois : à
 * montrer la maison éclairée ainsi, puis à l'allumer pour de vrai.
 */
import type { StringKey } from '../i18n';
import type { Call } from '../talk/act';

export type MoodId = 'cozy' | 'cinema' | 'read' | 'focus' | 'sunset' | 'aurora' | 'party' | 'night' | 'christmas' | 'halloween';
export type Rgb = [number, number, number];

export interface Lamp {
  entity: string;
  /** Au plafond, ou posée. */
  high: boolean;
  /** Sa place, d'un bout à l'autre de la pièce (0 à 1). */
  at: number;
  dim: boolean;
  colour: boolean;
  /** Du blanc chaud au blanc froid, en kelvins ; `null` : un seul blanc. */
  white: [number, number] | null;
}
/** Ce qu'une lampe doit faire. `level` en %. */
export interface Glow { level: number; kelvin?: number; rgb?: Rgb }
interface Attrs { [k: string]: unknown }
interface State { state: string; attributes?: Attrs }

interface Mood {
  id: MoodId;
  name: StringKey;
  /** Les couleurs de sa pastille. */
  ink: string[];
  /** Une lampe qui ne sait qu'être allumée ou éteinte. */
  plain: boolean;
  glow: (l: Lamp, i: number, all: Lamp[]) => Glow | null;
  /** De quel mois/jour à quel mois/jour on la propose (toujours, sans dates). */
  from?: [number, number]; to?: [number, number];
}

const mix = (a: Rgb, b: Rgb, k: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k)) as Rgb;
/** Une couleur le long d'un dégradé. */
export function along(stops: Rgb[], k: number): Rgb {
  const x = Math.max(0, Math.min(1, k)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i], stops[i + 1], x - i);
}
const some = (all: Lamp[]) => all.some((l) => !l.high && l.dim);

export const MOODS: Mood[] = [
  { id: 'cozy', name: 'moodCozy', ink: ['#ffb066', '#ff8a3d'], plain: true, glow: (l, _i, all) => (l.high ? (some(all) ? { level: 14, kelvin: 2200 } : { level: 32, kelvin: 2200 }) : { level: 55, kelvin: 2200 }) },
  { id: 'cinema', name: 'moodCinema', ink: ['#312e81', '#7c3aed'], plain: false, glow: (l, _i, all) => (l.high && some(all) ? null : { level: l.high ? 6 : 14, kelvin: 2200, rgb: along([[64, 40, 190], [140, 40, 200]], l.at) }) },
  { id: 'read', name: 'moodRead', ink: ['#ffe2b8', '#ffd08a'], plain: true, glow: (l, _i, all) => (l.high && some(all) ? { level: 20, kelvin: 2900 } : { level: 85, kelvin: 3400 }) },
  { id: 'focus', name: 'moodFocus', ink: ['#ffffff', '#cfe4ff'], plain: true, glow: () => ({ level: 100, kelvin: 4600 }) },
  { id: 'sunset', name: 'moodSunset', ink: ['#ff9a3c', '#ff4f81', '#7a3cff'], plain: false, glow: (l) => ({ level: l.high ? 32 : 60, kelvin: 2000, rgb: along([[255, 140, 40], [255, 70, 90], [130, 60, 255]], l.at) }) },
  { id: 'aurora', name: 'moodAurora', ink: ['#22d3a7', '#22b8ff', '#8b5cf6'], plain: false, glow: (l) => ({ level: l.high ? 30 : 55, kelvin: 5200, rgb: along([[30, 230, 150], [20, 170, 255], [130, 80, 250]], l.at) }) },
  { id: 'party', name: 'moodParty', ink: ['#ff2d95', '#2dd4ff', '#ffe14d'], plain: true, glow: (_l, i) => ({ level: 90, kelvin: 2700, rgb: ([[255, 30, 140], [30, 200, 255], [255, 210, 40], [120, 60, 255], [40, 255, 130]] as Rgb[])[i % 5] }) },
  { id: 'night', name: 'moodNight', ink: ['#7a2e12', '#c2571f'], plain: false, glow: (l, i, all) => (i === Math.max(0, all.findIndex((x) => !x.high && x.dim)) && l.dim ? { level: 4, kelvin: 1800, rgb: [255, 90, 20] } : null) },
  { id: 'christmas', name: 'moodChristmas', ink: ['#e11d2e', '#ffd27a', '#15803d'], plain: true, from: [12, 1], to: [1, 6], glow: (l, i) => ({ level: l.high ? 35 : 70, kelvin: 2100, rgb: ([[255, 30, 30], [30, 200, 60], [255, 170, 70]] as Rgb[])[i % 3] }) },
  { id: 'halloween', name: 'moodHalloween', ink: ['#ff6a00', '#6d28d9'], plain: true, from: [10, 15], to: [11, 2], glow: (l, i) => ({ level: l.high ? 25 : 60, kelvin: 1900, rgb: i % 2 ? [110, 30, 220] : [255, 95, 0] }) },
];

/** Celles de saison d'abord. */
export function moodsOn(day: Date): Mood[] {
  const d = (day.getMonth() + 1) * 100 + day.getDate(), n = ([m, x]: [number, number]) => m * 100 + x;
  const now = MOODS.filter((m) => m.from && m.to && (n(m.from) <= n(m.to) ? d >= n(m.from) && d <= n(m.to) : d >= n(m.from) || d <= n(m.to)));
  return [...now, ...MOODS.filter((m) => !m.from)];
}

/** Ce qu'une lampe sait faire, d'après Home Assistant. */
export function abilities(a: Attrs | undefined): Pick<Lamp, 'dim' | 'colour' | 'white'> {
  const modes = Array.isArray(a?.supported_color_modes) ? (a!.supported_color_modes as string[]) : [];
  const n = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
  return {
    dim: modes.some((m) => m !== 'onoff'),
    colour: modes.some((m) => ['hs', 'rgb', 'rgbw', 'rgbww', 'xy'].includes(m)),
    white: modes.includes('color_temp') ? [n(a?.min_color_temp_kelvin, 2200), n(a?.max_color_temp_kelvin, 6500)] : null,
  };
}

/** L'ambiance, lampe par lampe ; `null` : éteinte. `strength` : 0,2 à 1,5. */
export function plan(mood: MoodId, lamps: Lamp[], strength = 1): Map<string, Glow | null> {
  const m = MOODS.find((x) => x.id === mood)!, out = new Map<string, Glow | null>();
  const sorted = [...lamps].sort((a, b) => a.at - b.at || a.entity.localeCompare(b.entity));
  sorted.forEach((l, i) => {
    const g = m.glow(l, i, sorted);
    if (!l.dim) { out.set(l.entity, m.plain && g ? { level: 100 } : null); return; }
    if (!g) { out.set(l.entity, null); return; }
    const level = Math.max(1, Math.min(100, Math.round(g.level * strength)));
    if (g.rgb && l.colour) { out.set(l.entity, { level, rgb: g.rgb }); return; }
    const k = g.kelvin ?? 2700;
    if (l.white) { out.set(l.entity, { level, kelvin: Math.round(Math.max(l.white[0], Math.min(l.white[1], k)) / 50) * 50 }); return; }
    out.set(l.entity, l.colour ? { level, rgb: warm(k) } : { level });
  });
  return out;
}

/** Une ampoule de couleur sans réglage de blanc : le blanc chaud en rouge, vert, bleu. */
const warm = (k: number): Rgb => along([[255, 137, 18], [255, 180, 107], [255, 206, 166], [255, 236, 224], [235, 238, 255]], (k - 2000) / 4500);

/** Comme si elles étaient déjà ainsi. `seen` : pour les yeux, qui s'habituent au noir ; sans quoi 10 % paraîtrait éteint à l'écran. */
export function asStates(glows: Map<string, Glow | null>, states: Record<string, State | undefined>, seen = false): Record<string, State> {
  const out: Record<string, State> = {};
  glows.forEach((g, id) => {
    const { rgb_color: _r, hs_color: _h, xy_color: _x, color_temp: _t, color_temp_kelvin: _k, color_mode: _m, brightness: _b, ...rest } = (states[id]?.attributes ?? {}) as Attrs;
    out[id] = g ? { state: 'on', attributes: { ...rest, brightness: Math.max(1, Math.round(seen ? 255 * (g.level / 100) ** 0.55 : g.level * 2.55)), ...(g.rgb ? { color_mode: 'rgb', rgb_color: g.rgb } : g.kelvin ? { color_mode: 'color_temp', color_temp_kelvin: g.kelvin } : { color_mode: 'brightness' }) } } : { state: 'off', attributes: rest };
  });
  return out;
}

/** Les demandes à Home Assistant, groupées quand les lampes font la même chose. */
export function asCalls(glows: Map<string, Glow | null>, states: Record<string, State | undefined>): Call[] {
  const by = new Map<string, { data: Record<string, unknown>; ids: string[] }>();
  const off: string[] = [];
  glows.forEach((g, id) => {
    if (!g) { if (states[id]?.state !== 'off') off.push(id); return; }
    const can = abilities(states[id]?.attributes);
    const data = can.dim ? { brightness_pct: g.level, ...(g.rgb ? { rgb_color: g.rgb } : g.kelvin ? { color_temp_kelvin: g.kelvin } : {}), transition: 1.5 } : {};
    const key = JSON.stringify(data), was = by.get(key);
    if (was) was.ids.push(id); else by.set(key, { data, ids: [id] });
  });
  const calls: Call[] = [...by.values()].map(({ data, ids }) => ({ domain: 'light', service: 'turn_on', data: { entity_id: ids, ...data } }));
  if (off.length) calls.push({ domain: 'light', service: 'turn_off', data: { entity_id: off, transition: 1.5 } });
  return calls;
}

/** Le contenu d'une scène de Home Assistant. */
export function asScene(name: string, glows: Map<string, Glow | null>): { name: string; icon: string; entities: Record<string, Attrs> } {
  const entities: Record<string, Attrs> = {};
  glows.forEach((g, id) => {
    // Sans « color_mode » : les anciennes versions lisent les mireds, les récentes les kelvins.
    entities[id] = g ? { state: 'on', brightness: Math.max(1, Math.round(g.level * 2.55)), ...(g.rgb ? { rgb_color: g.rgb } : g.kelvin ? { color_temp_kelvin: g.kelvin, color_temp: Math.round(1e6 / g.kelvin) } : {}) } : { state: 'off' };
  });
  return { name, icon: 'mdi:palette', entities };
}

/** Une scène enregistrée dans Home Assistant, telle qu'elle éclairerait la maison. */
export function sceneStates(config: unknown, states: Record<string, State | undefined>): Record<string, State> {
  const entities = (config as { entities?: Record<string, unknown> } | null)?.entities ?? {}, out: Record<string, State> = {};
  for (const [id, raw] of Object.entries(entities)) {
    const live = states[id];
    if (!live) continue;
    const { rgb_color: _r, hs_color: _h, xy_color: _x, color_temp: _t, color_temp_kelvin: _k, ...rest } = (live.attributes ?? {}) as Attrs;
    if (raw && typeof raw === 'object') { const { state, ...a } = raw as Attrs; out[id] = { state: String(state ?? live.state), attributes: { ...rest, ...a } }; } else out[id] = { state: typeof raw === 'boolean' ? (raw ? 'on' : 'off') : String(raw), attributes: rest };
  }
  return out;
}
