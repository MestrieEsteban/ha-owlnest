/**
 * layers/measures.ts — ce que chaque pièce mesure, maintenant et depuis 24 h.
 *
 * Une vue (chaleur, humidité, air, énergie, présence, ouvertures) choisit ses
 * capteurs, les range par pièce, et en tire une valeur par pièce et par moment.
 * Les 24 dernières heures sont découpées en tranches de cinq minutes : la
 * courbe, les couleurs et les remarques lisent toutes ce même tableau.
 */
export type LayerId = 'heat' | 'damp' | 'air' | 'power' | 'people' | 'open';

interface State { state: string; attributes?: Record<string, unknown> }
interface Row { s?: string; a?: Record<string, unknown>; lu?: number; lc?: number; state?: string; attributes?: Record<string, unknown>; last_updated?: string; last_changed?: string }

/** Un capteur, dans sa pièce. `device` : deux mesures d'un même appareil ne s'additionnent pas. */
export interface Source { entity: string; room: string; device?: string | null }

export interface LayerSpec {
  id: LayerId;
  /** Des pièces qu'on compare par une valeur, ou par oui et non. */
  kind: 'value' | 'yes';
  /** Du plus bas au plus haut : la valeur, et sa couleur. */
  scale: [number, string][];
  combine: 'middle' | 'sum' | 'worst';
  unit: string;
  digits: number;
}

export const LAYERS: LayerSpec[] = [
  { id: 'heat', kind: 'value', combine: 'middle', unit: '°', digits: 1, scale: [[14, '#3b5bdb'], [17, '#38a3f1'], [19.5, '#2dd4bf'], [21.5, '#a3e635'], [23.5, '#fbbf24'], [26, '#fb7185'], [29, '#e11d48']] },
  { id: 'damp', kind: 'value', combine: 'middle', unit: ' %', digits: 0, scale: [[25, '#f59e0b'], [40, '#a3e635'], [50, '#2dd4bf'], [60, '#38a3f1'], [70, '#4f6df5'], [85, '#7c3aed']] },
  { id: 'air', kind: 'value', combine: 'worst', unit: ' ppm', digits: 0, scale: [[420, '#2dd4bf'], [800, '#a3e635'], [1000, '#fbbf24'], [1400, '#fb7185'], [2200, '#e11d48']] },
  { id: 'power', kind: 'value', combine: 'sum', unit: ' W', digits: 0, scale: [[0, '#475569'], [30, '#38a3f1'], [150, '#2dd4bf'], [600, '#fbbf24'], [2000, '#fb7185'], [4000, '#e11d48']] },
  { id: 'people', kind: 'yes', combine: 'worst', unit: '', digits: 0, scale: [[0, '#475569'], [0.35, '#6d5bd0'], [1, '#c084fc']] },
  { id: 'open', kind: 'yes', combine: 'worst', unit: '', digits: 0, scale: [[0, '#2dd4bf'], [1, '#fb7185']] },
];
export const layerOf = (id: LayerId) => LAYERS.find((l) => l.id === id)!;

// ── Choisir ses capteurs ────────────────────────────────────────────────────

const domain = (id: string) => id.split('.')[0];
/** Des températures qui ne sont pas celles d'une pièce. */
const NOT_ROOM = /\b(cpu|gpu|processeur|processor|disk|disque|nas|chip|device|appareil|frigo|fridge|refrigerateur|freezer|congel\w*|four|oven|eau|water|aquarium|batterie|battery|onduleur|inverter|moteur|motor|ecs|chaudiere|boiler|flow|depart|retour|consigne|setpoint|target|prediction|prevision|forecast|imprimante|printer|bed|nozzle|bambu)\b/;
const OUTSIDE = /\b(exterieure?s?|dehors|outdoors?|outside|jardin|garden|balcon|terrasse|patio)\b/;
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_./-]+/g, ' ');

export const isOutside = (id: string, s: State | undefined) => OUTSIDE.test(plain(`${id.split('.')[1]} ${String(s?.attributes?.friendly_name ?? '')}`));

/** Cette entité sert-elle à cette vue ? `technical` : un réglage ou un diagnostic, pas une mesure de la pièce. */
export function feeds(layer: LayerId, id: string, s: State | undefined, technical: boolean): boolean {
  if (!s || technical) return false;
  const d = domain(id), a = s.attributes ?? {}, c = String(a.device_class ?? ''), u = String(a.unit_of_measurement ?? '');
  switch (layer) {
    case 'heat':
      if (d === 'climate') return typeof a.current_temperature === 'number';
      return d === 'sensor' && (c === 'temperature' || (!c && /°/.test(u))) && !NOT_ROOM.test(plain(`${id.split('.')[1]} ${String(a.friendly_name ?? '')}`));
    case 'damp': return d === 'sensor' && c === 'humidity' && !NOT_ROOM.test(plain(`${id.split('.')[1]} ${String(a.friendly_name ?? '')}`));
    case 'air': return d === 'sensor' && (c === 'carbon_dioxide' || /co2|carbon.?dioxide/.test(id)) && /ppm/i.test(u);
    case 'power': return d === 'sensor' && c === 'power' && /^k?w$/i.test(u);
    case 'people': return d === 'binary_sensor' && ['motion', 'occupancy', 'presence', 'moving'].includes(c);
    case 'open': return d === 'cover' ? ['garage', 'gate', 'door', 'window'].includes(c) : d === 'lock' || (d === 'binary_sensor' && ['door', 'window', 'garage_door', 'opening'].includes(c));
  }
}

/** Sa mesure : degrés Celsius, %, ppm, watts, ou 1 pour oui. `null` : elle ne dit rien. */
export function reading(layer: LayerId, id: string, s: { state: string; attributes?: Record<string, unknown> } | undefined, unitFrom?: State): number | null {
  if (!s || ['unavailable', 'unknown', ''].includes(s.state)) return null;
  const a = s.attributes ?? {}, unit = String((unitFrom?.attributes ?? a).unit_of_measurement ?? '');
  if (layer === 'people') return s.state === 'on' ? 1 : 0;
  if (layer === 'open') return ['on', 'open', 'opening', 'unlocked'].includes(s.state) ? 1 : 0;
  const v = domain(id) === 'climate' ? Number(a.current_temperature) : domain(id) === 'weather' ? Number(a.temperature) : Number(s.state);
  if (!Number.isFinite(v)) return null;
  if (layer === 'heat') { const c = /F/.test(unit) ? ((v - 32) * 5) / 9 : v; return c > -40 && c < 60 ? c : null; }
  if (layer === 'power') return Math.max(0, /^kw$/i.test(unit) ? v * 1000 : v);
  return v;
}

// ── Réunir les capteurs d'une pièce ─────────────────────────────────────────

function gather(spec: LayerSpec, all: { v: number; device?: string | null }[]): number | null {
  if (!all.length) return null;
  if (spec.combine === 'worst') return Math.max(...all.map((x) => x.v));
  if (spec.combine === 'sum') {
    // Une prise à trois mesures (total, phase, sortie) ne compte qu'une fois.
    const by = new Map<string, number>();
    let sum = 0;
    for (const x of all) { if (x.device) by.set(x.device, Math.max(by.get(x.device) ?? 0, x.v)); else sum += x.v; }
    by.forEach((v) => { sum += v; });
    return sum;
  }
  const v = all.map((x) => x.v).sort((a, b) => a - b), m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** La valeur de chaque pièce, à partir des états du moment. */
export function valuesNow(spec: LayerSpec, sources: Source[], states: Record<string, State | undefined>): Map<string, number> {
  const by = new Map<string, { v: number; device?: string | null }[]>();
  for (const s of sources) {
    const v = reading(spec.id, s.entity, states[s.entity]);
    if (v !== null) by.set(s.room, [...(by.get(s.room) ?? []), { v, device: s.device }]);
  }
  const out = new Map<string, number>();
  by.forEach((all, room) => { const v = gather(spec, all); if (v !== null) out.set(room, v); });
  return out;
}

// ── Les 24 dernières heures ─────────────────────────────────────────────────

export const STEP = 5 * 60_000;
export const DAY = 24 * 3_600_000;

const when = (r: Row): number => { const s = r.lu ?? r.lc; return typeof s === 'number' ? s * 1000 : Date.parse(r.last_updated ?? r.last_changed ?? ''); };

/** Un capteur découpé en tranches ; `NaN` : rien à dire à ce moment. */
export function sliced(spec: LayerSpec, id: string, rows: Row[], from: number, n: number, live?: State): Float32Array {
  const out = new Float32Array(n).fill(NaN);
  const pts: { t: number; v: number | null }[] = [];
  let last: Record<string, unknown> | undefined;
  for (const r of rows) {
    const t = when(r), state = r.s ?? r.state;
    if (!Number.isFinite(t) || state === undefined) continue;
    last = r.a ?? r.attributes ?? last;
    pts.push({ t, v: reading(spec.id, id, { state, attributes: last ?? live?.attributes }, live) });
  }
  pts.sort((a, b) => a.t - b.t);
  if (!pts.length) return out;
  let i = 0;
  for (let k = 0; k < n; k++) {
    const a = from + k * STEP, b = a + STEP;
    while (i + 1 < pts.length && pts[i + 1].t <= a) i++;
    if (pts[i].t > b) continue;
    if (spec.kind === 'yes') {
      // Un passage de dix secondes compte pour sa tranche.
      let v = pts[i].t <= a ? pts[i].v : null;
      for (let j = i; j < pts.length && pts[j].t < b; j++) if (pts[j].t >= a && pts[j].v !== null) v = Math.max(v ?? 0, pts[j].v!);
      if (v !== null) out[k] = v;
      continue;
    }
    const p = pts[i], q = pts[i + 1];
    if (p.v === null) continue;
    // Entre deux mesures proches, la pièce a changé doucement ; une puissance, elle, saute.
    out[k] = q && q.v !== null && spec.id !== 'power' && q.t - p.t < 3 * 3_600_000 && a > p.t ? p.v + ((q.v - p.v) * (a - p.t)) / (q.t - p.t) : p.v;
  }
  return out;
}

export type DayTable = Map<string, Float32Array>;

export function dayOf(spec: LayerSpec, sources: Source[], raw: Record<string, Row[]>, from: number, n: number, states: Record<string, State | undefined>): DayTable {
  const by = new Map<string, { cut: Float32Array; device?: string | null }[]>();
  for (const s of sources) if (raw[s.entity]?.length) by.set(s.room, [...(by.get(s.room) ?? []), { cut: sliced(spec, s.entity, raw[s.entity], from, n, states[s.entity]), device: s.device }]);
  const out: DayTable = new Map();
  by.forEach((all, room) => {
    const line = new Float32Array(n).fill(NaN);
    for (let k = 0; k < n; k++) {
      const v = gather(spec, all.filter((x) => !Number.isNaN(x.cut[k])).map((x) => ({ v: x.cut[k], device: x.device })));
      if (v !== null) line[k] = v;
    }
    // Quelqu'un vient de passer : la pièce garde sa trace un quart d'heure.
    if (spec.id === 'people') for (let k = 1; k < n; k++) line[k] = Math.max(Number.isNaN(line[k]) ? 0 : line[k], (Number.isNaN(line[k - 1]) ? 0 : line[k - 1]) * Math.exp(-STEP / 900_000));
    out.set(room, line);
  });
  return out;
}

/** La valeur d'une ligne à un moment entre deux tranches. */
export function at(line: Float32Array | undefined, k: number, steps = false): number | null {
  if (!line || !line.length) return null;
  const i = Math.max(0, Math.min(line.length - 1, Math.floor(k))), j = Math.min(line.length - 1, i + 1), a = line[i], b = line[j];
  if (Number.isNaN(a)) return Number.isNaN(b) || k - i < 0.5 ? null : b;
  return steps || Number.isNaN(b) ? a : a + (b - a) * Math.max(0, Math.min(1, k - i));
}

export interface Extremes { min: number; max: number; minAt: number; maxAt: number }
export function extremes(line: Float32Array | undefined): Extremes | null {
  let out: Extremes | null = null;
  line?.forEach((v, i) => {
    if (Number.isNaN(v)) return;
    if (!out) out = { min: v, max: v, minAt: i, maxAt: i };
    if (v < out.min) { out.min = v; out.minAt = i; }
    if (v > out.max) { out.max = v; out.maxAt = i; }
  });
  return out;
}

// ── Les couleurs ────────────────────────────────────────────────────────────

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export function colorAt(spec: LayerSpec, v: number): [number, number, number] {
  const s = spec.scale;
  if (v <= s[0][0]) return hex(s[0][1]) as [number, number, number];
  for (let i = 1; i < s.length; i++) {
    if (v > s[i][0]) continue;
    const k = (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0]), a = hex(s[i - 1][1]), b = hex(s[i][1]);
    return a.map((x, j) => Math.round(x + (b[j] - x) * k)) as [number, number, number];
  }
  return hex(s[s.length - 1][1]) as [number, number, number];
}
export const cssAt = (spec: LayerSpec, v: number, alpha = 1) => `rgba(${colorAt(spec, v).join(',')},${alpha})`;

// ── Ce que la journée apprend ───────────────────────────────────────────────

export interface Insight { kind: 'leaks' | 'mold' | 'stuffy' | 'standby' | 'favourite' | 'often'; room?: string; n: number }
const HOUR = 3_600_000 / STEP;

/** Une remarque utile, s'il y en a une : la pièce qui se refroidit le plus vite, celle qui manque d'air… */
export function insightOf(spec: LayerSpec, day: DayTable): Insight | null {
  const longest = (line: Float32Array, ok: (v: number) => boolean) => { let run = 0, best = 0; line.forEach((v) => { run = !Number.isNaN(v) && ok(v) ? run + 1 : 0; best = Math.max(best, run); }); return best / HOUR; };
  const top = (score: (line: Float32Array) => number) => {
    let best: { room: string; n: number } | null = null;
    day.forEach((line, room) => { if (room === 'outside') return; const n = score(line); if (n > 0 && (!best || n > best.n)) best = { room, n }; });
    return best as { room: string; n: number } | null;
  };
  switch (spec.id) {
    case 'heat': {
      // La plus forte baisse tenue pendant trois heures : la pièce qui garde le moins sa chaleur.
      const span = 3 * HOUR;
      const b = top((line) => { let drop = 0; for (let i = 0; i + span < line.length; i++) if (!Number.isNaN(line[i]) && !Number.isNaN(line[i + span])) drop = Math.max(drop, line[i] - line[i + span]); return drop / 3; });
      return b && b.n >= 0.25 ? { kind: 'leaks', room: b.room, n: Math.round(b.n * 10) / 10 } : null;
    }
    case 'damp': { const b = top((line) => longest(line, (v) => v >= 65)); return b && b.n >= 3 ? { kind: 'mold', room: b.room, n: Math.round(b.n) } : null; }
    case 'air': { const b = top((line) => longest(line, (v) => v >= 1000)); return b && b.n >= 1 ? { kind: 'stuffy', room: b.room, n: Math.round(b.n) } : null; }
    case 'power': {
      // Ce que la maison consomme quand rien ne tourne : le creux de la journée, sans les trous de mesure.
      const lines = [...day].filter(([r]) => r !== 'outside').map(([, l]) => l);
      if (!lines.length) return null;
      const total = Array.from(lines[0], (_, k) => lines.reduce((s, l) => s + (Number.isNaN(l[k]) ? 0 : l[k]), 0)).filter((v) => v > 0).sort((a, b) => a - b);
      const low = total[Math.floor(total.length * 0.05)] ?? 0;
      return total.length > 60 && low >= 15 ? { kind: 'standby', n: Math.round(low) } : null;
    }
    case 'people': { const b = top((line) => { let n = 0; line.forEach((v) => { if (v > 0.99) n++; }); return n / HOUR; }); return b && b.n >= 0.5 ? { kind: 'favourite', room: b.room, n: Math.round(b.n * 2) / 2 } : null; }
    case 'open': { const b = top((line) => { let n = 0; for (let i = 1; i < line.length; i++) if (line[i] > 0.5 && !(line[i - 1] > 0.5)) n++; return n; }); return b && b.n >= 3 ? { kind: 'often', room: b.room, n: b.n } : null; }
  }
}
