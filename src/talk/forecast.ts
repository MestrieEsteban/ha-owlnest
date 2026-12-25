/**
 * talk/forecast.ts — « il va pleuvoir ? », « et demain ? ».
 *
 * Home Assistant connaît la suite : heure par heure, ou jour par jour, selon le
 * service météo. On lit la première réponse, puis on raccroche.
 */
import type { Hass } from '../types';
import { t, getLang, type StringKey } from '../i18n';
import { clock } from './answers';

export interface Step { datetime: string; condition?: string | null; temperature?: number | null; templow?: number | null }
export interface Forecast { text: string; detail?: string; entity: string }

const HOUR = 3_600_000;
export const WET: Record<string, 'rain' | 'snow'> = { rainy: 'rain', pouring: 'rain', 'lightning-rainy': 'rain', hail: 'rain', snowy: 'snow', 'snowy-rainy': 'snow' };
/** Du plus remarquable au plus banal : ce qu'on retient d'une journée. */
const TELLING = ['snowy', 'snowy-rainy', 'hail', 'lightning-rainy', 'pouring', 'lightning', 'rainy', 'fog', 'windy', 'windy-variant', 'cloudy', 'partlycloudy', 'sunny', 'clear-night'];

const sorted = (list: Step[]) => list.map((s) => ({ ...s, at: Date.parse(s.datetime) })).filter((s) => Number.isFinite(s.at)).sort((a, b) => a.at - b.at);

/** La prochaine pluie, ou la prochaine neige, dans les 24 heures : quand elle commence, quand elle finit. */
export function wetSoon(hours: Step[], now: number, span = 24 * HOUR): { kind: 'rain' | 'snow'; from: number; to: number | null } | null {
  const list = sorted(hours).filter((s) => s.at + HOUR > now && s.at < now + span), i = list.findIndex((s) => WET[s.condition ?? '']);
  if (i < 0) return null;
  const end = list.slice(i + 1).find((s) => !WET[s.condition ?? '']);
  return { kind: WET[list[i].condition!], from: list[i].at, to: end ? end.at : null };
}

/** Une journée entière : la plus basse, la plus haute, et le temps qu'on en retiendra. */
export function dayOf(steps: Step[], day: Date): { low: number | null; high: number | null; condition: string | null } | null {
  const mine = sorted(steps).filter((s) => new Date(s.at).toDateString() === day.toDateString());
  if (!mine.length) return null;
  const t0 = mine.flatMap((s) => [s.temperature, s.templow]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return { low: t0.length > 1 ? Math.min(...t0) : null, high: t0.length ? Math.max(...t0) : null, condition: TELLING.find((c) => mine.some((s) => s.condition === c)) ?? mine[0].condition ?? null };
}

/** Ce qu'on en dit. `label` : le nom d'un temps dans la langue de la carte. */
export function tellForecast(ahead: 'soon' | 'tomorrow', hours: Step[] | null, days: Step[] | null, now: number, label: (condition: string) => string): { text: string; detail?: string } | null {
  const n = (v: number) => `${new Intl.NumberFormat(getLang(), { maximumFractionDigits: 0 }).format(v)}°`;
  const say = (d: ReturnType<typeof dayOf>) => (d ? [d.high === null ? '' : d.low === null ? n(d.high) : `${n(d.low)} ${t('talkTo')} ${n(d.high)}`, d.condition ? label(d.condition) : ''].filter(Boolean).join(' · ') : '');
  const today = new Date(now), tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 12);
  if (ahead === 'tomorrow') {
    const text = say((days && dayOf(days, tomorrow)) ?? (hours && dayOf(hours, tomorrow)));
    return text ? { text: `${t('talkTomorrow')} ${text}` } : null;
  }
  if (!hours?.length) { const text = say(days && dayOf(days, today)); return text ? { text } : null; }
  const wet = wetSoon(hours, now);
  if (!wet) return { text: t('talkStaysDry') };
  const key = (rain: StringKey, snow: StringKey) => t(wet.kind === 'rain' ? rain : snow), until = wet.to ? t('talkWetUntil').replace('{x}', clock(wet.to)) : undefined;
  return wet.from <= now ? { text: key('talkRainNow', 'talkSnowNow'), detail: until } : { text: key('talkRainAt', 'talkSnowAt').replace('{x}', clock(wet.from)), detail: until };
}

/** Les prévisions d'un service météo ; `null` s'il n'en donne pas, ou s'il ne répond pas. */
export function readForecast(hass: Hass, entity: string, type: 'hourly' | 'daily', patience = 4000): Promise<Step[] | null> {
  const subscribe = hass.connection?.subscribeMessage;
  if (!subscribe || !(Number(hass.states[entity]?.attributes?.supported_features ?? 0) & (type === 'daily' ? 1 : 2))) return Promise.resolve(null);
  return new Promise((done) => {
    let off: (() => void) | null = null, over = false;
    const end = (list: Step[] | null) => { if (over) return; over = true; clearTimeout(timer); off?.(); done(list); };
    const timer = setTimeout(() => end(null), patience);
    hass.connection!.subscribeMessage!<{ forecast?: Step[] | null }>((m) => end(m?.forecast ?? null), { type: 'weather/subscribe_forecast', forecast_type: type, entity_id: entity })
      .then((stop) => { off = stop as () => void; if (over) off(); }, () => end(null));
  });
}
