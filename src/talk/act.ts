/**
 * talk/act.ts — d'un ordre compris à ce qu'on demande à Home Assistant, et
 * comment remettre les choses comme elles étaient.
 */
import type { DoOrder } from './understand';

export interface Call { domain: string; service: string; data: Record<string, unknown> }
interface State { state: string; attributes?: Record<string, unknown> }
type States = Record<string, State | undefined>;

const domain = (id: string) => id.split('.')[0];
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const OPENS = new Set(['garage', 'gate', 'door']);

export interface Plan { calls: Call[]; /** Ce qui va changer. */ touched: string[]; /** Tout était déjà comme demandé. */ already: boolean; /** Ouvrir la maison : on demande avant. */ risky: boolean }

/** L'état que cet ordre veut obtenir ; `null` : il ne se résume pas à un état. */
const WANTS: Partial<Record<DoOrder['act'], string[]>> = { off: ['off'], open: ['open'], close: ['closed'], lock: ['locked'], unlock: ['unlocked'], pause: ['paused', 'off', 'idle', 'standby'], dock: ['docked', 'returning'], start: ['cleaning'], play: ['playing'] };

/** Les demandes à faire, une par domaine : une seule pour dix lampes. */
export function planOf(o: DoOrder, states: States): Plan {
  const wants = o.act === 'on' ? null : WANTS[o.act];
  const done = (id: string) => {
    const s = states[id];
    if (!s || s.attributes?.assumed_state) return false;
    if (o.act === 'on') return !['off', 'unavailable', 'unknown', 'standby'].includes(s.state);
    return !!wants?.includes(s.state);
  };
  const live = o.entities.filter((id) => !['unavailable'].includes(states[id]?.state ?? ''));
  const touched = live.filter((id) => !done(id));
  const calls: Call[] = [], by = new Map<string, string[]>();
  for (const id of touched) by.set(domain(id), [...(by.get(domain(id)) ?? []), id]);
  const push = (d: string, service: string, ids: string[], data: Record<string, unknown> = {}) => { if (ids.length) calls.push({ domain: d, service, data: { entity_id: ids, ...data } }); };
  by.forEach((ids, d) => {
    switch (o.act) {
      case 'on': push(d, 'turn_on', ids); break;
      case 'off': push(d, 'turn_off', ids); break;
      case 'open': case 'close': push(d, `${o.act}_${d}`, ids); break;
      case 'lock': case 'unlock': push(d, o.act, ids); break;
      case 'play': push(d, 'media_play', ids); break;
      case 'pause': push(d, 'media_pause', ids); break;
      case 'mute': push(d, 'volume_mute', ids, { is_volume_muted: true }); break;
      case 'start': push(d, 'start', ids); break;
      case 'dock': push(d, 'return_to_base', ids); break;
      case 'set': set(d, ids); break;
      case 'up': case 'down': step(d, ids, o.act === 'up' ? 1 : -1); break;
    }
  });
  function set(d: string, ids: string[]) {
    const v = o.value;
    if (d === 'light') push(d, v === 0 ? 'turn_off' : 'turn_on', ids, { ...(v ? { brightness_pct: v } : {}), ...(o.color?.rgb ? { rgb_color: o.color.rgb } : o.color?.kelvin ? { color_temp_kelvin: o.color.kelvin } : {}) });
    else if (v === undefined) return;
    else if (d === 'climate' || d === 'water_heater') push(d, 'set_temperature', ids, { temperature: v });
    else if (d === 'fan') push(d, 'set_percentage', ids, { percentage: v });
    else if (d === 'media_player') push(d, 'volume_set', ids, { volume_level: v / 100 });
    else if (d === 'cover') {
      // Un volet qui ne sait pas s'arrêter en route : ouvert ou fermé, au plus près.
      const stops = (id: string) => (Number(states[id]?.attributes?.supported_features ?? 4) & 4) !== 0;
      push(d, 'set_cover_position', ids.filter(stops), { position: v });
      push(d, v >= 50 ? 'open_cover' : 'close_cover', ids.filter((id) => !stops(id)));
    }
  }
  function step(d: string, ids: string[], way: 1 | -1) {
    const lit = ids.filter((id) => states[id]?.state === 'on');
    if (d === 'light') { if (lit.length) push(d, 'turn_on', lit, { brightness_step_pct: 25 * way }); else if (way > 0) push(d, 'turn_on', ids, { brightness_pct: 40 }); } else if (d === 'fan') push(d, way > 0 ? 'increase_speed' : 'decrease_speed', ids);
    else for (const id of ids) {
      const a = states[id]?.attributes ?? {}, t = num(a.temperature), volume = num(a.volume_level), at = num(a.current_position);
      if (d === 'climate' && t !== null) push(d, 'set_temperature', [id], { temperature: t + way });
      if (d === 'media_player') { if (volume === null) push(d, way > 0 ? 'volume_up' : 'volume_down', [id]); else push(d, 'volume_set', [id], { volume_level: Math.max(0, Math.min(1, Math.round((volume + 0.1 * way) * 100) / 100)) }); }
      if (d === 'cover') { if (at === null) push(d, way > 0 ? 'open_cover' : 'close_cover', [id]); else push(d, 'set_cover_position', [id], { position: Math.max(0, Math.min(100, at + 25 * way)) }); }
    }
  }
  const used = new Set(calls.flatMap((c) => c.data.entity_id as string[]));
  return {
    calls,
    touched: touched.filter((id) => used.has(id)),
    already: live.length > 0 && !touched.length,
    risky: o.act === 'unlock' || (['open', 'set', 'up'].includes(o.act) && o.entities.some((id) => domain(id) === 'cover' && OPENS.has(String(states[id]?.attributes?.device_class ?? '')))),
  };
}

export function runOf(entity: string): Call {
  const d = domain(entity);
  return { domain: d, service: 'turn_on', data: { entity_id: entity } };
}

/** Ces appareils se commandent, et savent revenir à leur état d'avant. */
const RETURNS = new Set(['light', 'switch', 'fan', 'input_boolean', 'cover', 'climate', 'media_player', 'lock', 'vacuum', 'humidifier', 'valve', 'siren']);

/** Ce qui a changé entre deux instants, parmi ce qui se commande. */
export function changed(before: States, after: States): string[] {
  const keys = ['brightness', 'rgb_color', 'color_temp_kelvin', 'temperature', 'current_position', 'volume_level', 'percentage'];
  return Object.keys(after).filter((id) => {
    if (!RETURNS.has(domain(id))) return false;
    const a = before[id], b = after[id];
    if (!a || !b || a === b || [a.state, b.state].some((s) => s === 'unavailable' || s === 'unknown')) return false;
    return a.state !== b.state || keys.some((k) => JSON.stringify(a.attributes?.[k]) !== JSON.stringify(b.attributes?.[k]));
  });
}

/** Remettre ces appareils comme ils étaient. Une serrure ne se rouvre pas toute seule. */
export function undoOf(ids: string[], before: States): Call[] {
  const calls: Call[] = [];
  const push = (id: string, service: string, data: Record<string, unknown> = {}) => calls.push({ domain: domain(id), service, data: { entity_id: [id], ...data } });
  const off: Record<string, string[]> = {};
  for (const id of ids) {
    const s = before[id], a = s?.attributes ?? {}, d = domain(id);
    if (!s || !RETURNS.has(d) || s.state === 'unavailable' || s.state === 'unknown') continue;
    if (['light', 'switch', 'fan', 'input_boolean', 'humidifier', 'siren'].includes(d)) {
      if (s.state !== 'on') { (off[d] ??= []).push(id); continue; }
      if (d === 'light') {
        const warm = a.color_mode === 'color_temp' ? num(a.color_temp_kelvin) : null;
        push(id, 'turn_on', { ...(num(a.brightness) ? { brightness: a.brightness } : {}), ...(warm ? { color_temp_kelvin: warm } : Array.isArray(a.rgb_color) && a.color_mode && !['onoff', 'brightness', 'color_temp', 'white'].includes(String(a.color_mode)) ? { rgb_color: a.rgb_color } : {}) });
      } else push(id, 'turn_on', d === 'fan' && num(a.percentage) ? { percentage: a.percentage } : {});
    } else if (d === 'cover') { const at = num(a.current_position); if (at !== null && Number(a.supported_features ?? 4) & 4) push(id, 'set_cover_position', { position: at }); else push(id, s.state === 'closed' ? 'close_cover' : 'open_cover'); } else if (d === 'valve') push(id, s.state === 'closed' ? 'close_valve' : 'open_valve');
    else if (d === 'climate') { push(id, 'set_hvac_mode', { hvac_mode: s.state }); if (num(a.temperature) !== null) push(id, 'set_temperature', { temperature: a.temperature }); } else if (d === 'media_player') {
      if (s.state === 'off') { (off[d] ??= []).push(id); continue; }
      if (num(a.volume_level) !== null) push(id, 'volume_set', { volume_level: a.volume_level });
      push(id, s.state === 'playing' ? 'media_play' : 'media_pause');
    } else if (d === 'lock') { if (s.state === 'locked') push(id, 'lock'); } else if (d === 'vacuum') push(id, s.state === 'cleaning' ? 'start' : 'return_to_base');
  }
  for (const [d, list] of Object.entries(off)) calls.push({ domain: d, service: 'turn_off', data: { entity_id: list } });
  return calls;
}
