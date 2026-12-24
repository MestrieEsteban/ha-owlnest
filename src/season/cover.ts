/**
 * season/cover.ts — la neige au sol et le sol mouillé, d'après la météo des
 * dernières heures.
 *
 * Home Assistant dit s'il neige, pas s'il reste de la neige. On refait donc le
 * chemin : elle s'accumule pendant qu'il neige, tient tant qu'il gèle, fond
 * avec le redoux ; la pluie mouille, le soleil sèche.
 */
export interface Sky { /** En millisecondes. */ t: number; state: string; /** Dehors, en °C. */ temp: number | null }
/** De 0 (rien) à 1 (tout est blanc ; le sol ruisselle). */
export interface Cover { snow: number; wet: number }

const HOUR = 3600e3;
/** Combien de temps on remonte : une neige tombée il y a trois jours peut encore tenir. */
export const COVER_DAYS = 4;
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/** Une durée (en heures) sous ce temps-là. */
export function weather(c: Cover, state: string, temp: number | null, hours: number): Cover {
  let { snow, wet } = c;
  const falls = state === 'snowy', t = temp ?? (falls ? 0 : 8), sun = state === 'sunny' || state === 'partlycloudy';
  if (falls) {
    snow += hours / (t > 1.5 ? 2.5 : 0.7);
    wet += t > 0 ? hours / 3 : -hours / 8;
  } else if (state === 'snowy-rainy') {
    snow += t <= 1 ? hours / 4 : -hours / 6;
    wet += hours / 0.15;
  } else if (state === 'rainy' || state === 'pouring' || state === 'lightning-rainy') {
    snow -= hours / (t > 3 ? 2 : 5);
    wet += hours / (state === 'rainy' ? 0.15 : 0.05);
  } else if (state === 'hail') {
    // Une couche de grêlons, jamais un manteau.
    snow = Math.max(snow, Math.min(0.35, snow + hours / 0.5));
    wet += hours / 0.2;
  } else {
    const was = snow;
    // Par grand froid rien ne fond : elle se tasse à peine, soleil ou pas.
    snow -= hours * (t <= -1 ? 1 / 400 : t <= 0 ? (sun ? 1 / 60 : 1 / 120) : t / 36 + (sun ? 1 / 24 : 0));
    const dry = (t <= 0 ? 10 : clamp(4 - t * 0.12, 0.8, 4)) / (sun ? 1.6 : 1);
    wet -= hours / dry;
    // Sous une neige qui fond, le sol reste trempé.
    if (t > 0 && was > 0.02) wet = Math.max(wet, Math.min(0.6, was * 1.5));
  }
  return { snow: clamp(snow), wet: clamp(wet) };
}

/** Ce qu'il reste à l'instant `now`, en déroulant la météo depuis le premier relevé. */
export function coverOf(past: Sky[], now: number): Cover {
  let c: Cover = { snow: 0, wet: 0 };
  const list = past.filter((s) => s.t < now).sort((a, b) => a.t - b.t);
  list.forEach((s, i) => {
    let left = ((list[i + 1]?.t ?? now) - s.t) / HOUR;
    for (; left > 0; left -= 0.25) c = weather(c, s.state, s.temp, Math.min(0.25, left));
  });
  return c;
}

/**
 * Le temps du moment s'ajoute aux relevés. `since` : depuis quand il fait ce
 * temps-là, quand on le sait ; une tablette qui se réveille apprend ainsi qu'il
 * neige depuis trois heures.
 */
export function noted(past: Sky[], state: string, temp: number | null, since: number, now: number): Sky[] {
  const last = past[past.length - 1];
  if (!last || (last.state === state && last.temp === temp)) return past;
  // Le même temps qui se réchauffe, c'est maintenant ; un autre temps, depuis qu'il a changé.
  const t = last.state !== state && since < now ? since : now;
  return [...past.filter((s) => s.t < t && s.t > now - COVER_DAYS * 86400e3), { t, state, temp }];
}

/** Sans rien savoir d'avant : ce que donne ce temps-là une fois installé. */
export function settled(state: string): Cover {
  switch (state) {
    case 'snowy': return { snow: 1, wet: 0 };
    case 'snowy-rainy': return { snow: 0.45, wet: 1 };
    case 'hail': return { snow: 0.3, wet: 0.8 };
    case 'rainy': return { snow: 0, wet: 0.85 };
    case 'pouring': case 'lightning-rainy': return { snow: 0, wet: 1 };
    default: return { snow: 0, wet: 0 };
  }
}

const WEATHER = /^[a-z][a-z-]*$/;
/** Les relevés d'une entité météo, tels que Home Assistant les rend (formes longue et courte). */
export function readSky(rows: unknown, unit: unknown): Sky[] {
  if (!Array.isArray(rows)) return [];
  const f = typeof unit === 'string' && /f/i.test(unit);
  let temp: number | null = null;
  return rows.flatMap((r) => {
    if (!r || typeof r !== 'object') return [];
    const o = r as Record<string, unknown>, state = String(o.s ?? o.state ?? ''), at = o.lu ?? o.lc ?? o.last_updated ?? o.last_changed;
    const t = typeof at === 'number' ? at * 1000 : Date.parse(String(at)), a = (o.a ?? o.attributes) as Record<string, unknown> | undefined;
    if (typeof a?.temperature === 'number') temp = f ? ((a.temperature - 32) * 5) / 9 : a.temperature;
    return WEATHER.test(state) && state !== 'unknown' && state !== 'unavailable' && Number.isFinite(t) ? [{ t, state, temp }] : [];
  });
}
