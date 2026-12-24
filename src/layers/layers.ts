/**
 * layers/layers.ts — voir ce qu'on ne voit pas : la chaleur, l'humidité, l'air,
 * l'énergie, les présences, les ouvertures.
 *
 * Chaque pièce se remplit d'une brume de couleur, et la courbe du bas raconte
 * les 24 dernières heures. On la parcourt du doigt : la maison suit. Les
 * calculs sont dans measures.ts.
 */
import * as THREE from 'three';
import type { Hass } from '../types';
import type { FloorView } from '../plan/floors';
import { faces } from '../plan/graph';
import { insetRoom } from '../plan/inset';
import { planRooms, type RoomView } from '../plan/room-views';
import { type Pt, centroid, pointInPolygon } from '../plan/geometry';
import { t, getLang, type StringKey } from '../i18n';
import { icon } from '../ui/icons';
import { askHistory } from '../replay/past';
import { sunAt } from '../replay/sun';
import {
  DAY, LAYERS, STEP, type DayTable, type Insight, type LayerId, type LayerSpec, type Source, at, colorAt, cssAt, dayOf, extremes, feeds, insightOf, reading, sliced, valuesNow,
} from './measures';

export interface LayersHost {
  root: HTMLElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  hass: () => Hass;
  origin: () => Pt;
  groundY: () => number;
  levels: () => FloorView[];
  level: () => number;
  goLevel: (k: number) => void;
  /** Les entités retenues, chacune dans sa pièce (« étage:pièce ») ; « outside » : dehors. */
  sources: (keep: (id: string, technical: boolean) => boolean, outside: boolean) => Source[];
  /** Où est posé cet appareil, dans la scène. */
  spot: (entity: string) => { x: number; y: number; z: number; level: number } | null;
  redraw: () => void;
  raise: (px: number) => void;
  close: () => void;
}

const FACE: Record<LayerId, { icon: string; title: StringKey }> = {
  heat: { icon: 'temp', title: 'layerHeat' }, damp: { icon: 'drop', title: 'layerDamp' }, air: { icon: 'wind', title: 'layerAir' },
  power: { icon: 'bolt', title: 'layerPower' }, people: { icon: 'motion', title: 'layerPeople' }, open: { icon: 'door', title: 'layerOpen' },
};
const LAST_KEY = 'owlnest_layer';
const SLICES = Math.round(DAY / STEP) + 1;
/** Hauteur de la brume, en mètres. */
const MIST = 1.15;

interface RoomArt { key: string; name: string; view: RoomView; mesh: THREE.Mesh; tint: THREE.Color; goal: THREE.Color; force: number; label: HTMLButtonElement; at: THREE.Vector3; big: HTMLElement }
interface Column { source: Source; mesh: THREE.Mesh; v: number; shown: number }

/** Les vues dont la maison a les capteurs. */
export function availableLayers(host: Pick<LayersHost, 'hass' | 'sources'>): LayerId[] {
  const { states } = host.hass();
  return LAYERS.filter((l) => host.sources((id, tech) => feeds(l.id, id, states[id], tech), false).some((s) => s.room !== 'outside')).map((l) => l.id);
}

export class Layers {
  private spec: LayerSpec = LAYERS[0];
  private sources: Source[] = [];
  private outside: Source | null = null;
  private readonly group = new THREE.Group();
  private rooms: RoomArt[] = [];
  private columns: Column[] = [];
  private built = '';
  private readonly bar = document.createElement('div');
  private readonly labels = document.createElement('div');
  private readonly chips = new Map<LayerId, HTMLButtonElement>();
  private readonly chart = document.createElement('canvas');
  private readonly play = document.createElement('button');
  private readonly clock = document.createElement('b');
  private readonly text = document.createElement('span');
  private readonly tip = document.createElement('small');
  private readonly legend = document.createElement('div');
  /** `each` : la journée de chaque appareil mesuré, pour les colonnes d'énergie. */
  private readonly days = new Map<LayerId, { day: DayTable; from: number; insight: Insight | null; each: Map<string, Float32Array> }>();
  private readonly asked = new Set<LayerId>();
  /** L'instant montré, en tranches ; `null` : maintenant. */
  private k: number | null = null;
  private playing = false;
  private picked: string | null = null;
  private now = new Map<string, number>();
  private fahrenheit = false;
  private paintKey = '';
  private closed = false;
  private readonly off: (() => void)[] = [];

  constructor(private readonly host: LayersHost, private readonly all: LayerId[]) {
    this.group.name = 'owlnest_layers';
    this.group.userData.owlnestLive = true;
    host.scene.add(this.group);
    this.labels.className = 'ow-levels';
    host.root.append(this.labels, this.build());
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); if (this.picked) { this.picked = null; this.refresh(); } else host.close(); };
    window.addEventListener('keydown', key, true);
    this.off.push(() => window.removeEventListener('keydown', key, true));
    let last: string | null = null;
    try { last = localStorage.getItem(LAST_KEY); } catch { /* stockage bloqué */ }
    this.choose(this.all.find((x) => x === last) ?? this.all[0]);
    host.raise(this.bar.offsetHeight + 12);
  }

  // ── Choisir une vue ──────────────────────────────────────────────────────

  private choose(id: LayerId) {
    this.spec = LAYERS.find((l) => l.id === id)!;
    try { localStorage.setItem(LAST_KEY, id); } catch { /* stockage bloqué */ }
    const { states } = this.host.hass();
    this.sources = this.host.sources((e, tech) => feeds(id, e, states[e], tech), false);
    this.outside = id === 'heat' ? this.host.sources((e, tech) => e.startsWith('weather.') || feeds('heat', e, states[e], tech), true)[0] ?? null : null;
    this.fahrenheit = id === 'heat' && this.sources.some((s) => /F/.test(String(states[s.entity]?.attributes?.unit_of_measurement ?? states[s.entity]?.attributes?.temperature_unit ?? '')));
    for (const [x, b] of this.chips) {
      b.classList.toggle('ow-on', x === id);
      b.setAttribute('aria-pressed', String(x === id));
      // Sur un téléphone, la rangée défile : le bouton choisi vient au milieu.
      if (x === id && b.parentElement) b.parentElement.scrollLeft = b.offsetLeft - (b.parentElement.clientWidth - b.offsetWidth) / 2;
    }
    this.setPlaying(false);
    this.k = null;
    this.built = '';
    this.paintLegend();
    this.goWhereItIs();
    this.refresh();
    void this.load(id);
  }

  /** Rien à voir à cet étage, mais des capteurs ailleurs : on y va. */
  private goWhereItIs() {
    const count = new Map<number, number>();
    for (const s of this.sources) { const k = Number(s.room.split(':')[0]); count.set(k, (count.get(k) ?? 0) + 1); }
    if (!count.size || count.has(this.host.level())) return;
    this.host.goLevel([...count].sort((a, b) => b[1] - a[1])[0][0]);
  }

  private async load(id: LayerId) {
    if (this.asked.has(id)) return;
    this.asked.add(id);
    const spec = this.spec, to = Date.now(), from = to - DAY, sources = [...this.sources, ...(this.outside ? [this.outside] : [])], hass = this.host.hass();
    try {
      const raw = await askHistory(hass, [...new Set(sources.map((s) => s.entity))], from, to);
      const day = dayOf(spec, sources, raw, from, SLICES, hass.states);
      if (this.closed) return;
      const each = new Map<string, Float32Array>();
      if (id === 'power') for (const s of sources) if (raw[s.entity]?.length) each.set(s.entity, sliced(spec, s.entity, raw[s.entity], from, SLICES, hass.states[s.entity]));
      this.days.set(id, { day, from, insight: insightOf(spec, day), each });
    } catch (e) {
      // Sans historique, la vue montre l'instant présent : c'est déjà beaucoup.
      console.warn('[Owlnest] history', e);
    }
    if (!this.closed && this.spec.id === id) this.refresh();
  }

  update() { if (this.k === null) this.refresh(); }

  // ── Les valeurs ──────────────────────────────────────────────────────────

  private get table() { return this.days.get(this.spec.id); }

  /** La valeur de chaque pièce à l'instant montré. */
  private values(): Map<string, number> {
    const day = this.table?.day;
    if (this.k !== null && day) {
      const out = new Map<string, number>();
      day.forEach((line, room) => { const v = at(line, this.k!, this.spec.id !== 'people' && this.spec.kind === 'yes'); if (v !== null) out.set(room, v); });
      return out;
    }
    const out = valuesNow(this.spec, this.outside ? [...this.sources, this.outside] : this.sources, this.host.hass().states);
    // La trace d'un passage récent, comme sur la courbe.
    if (this.spec.id === 'people' && day) day.forEach((line, room) => out.set(room, Math.max(out.get(room) ?? 0, at(line, SLICES - 1) ?? 0)));
    return out;
  }

  private number(v: number, unit = true): string {
    const { spec } = this, x = this.fahrenheit ? (v * 9) / 5 + 32 : v;
    return `${new Intl.NumberFormat(getLang(), { maximumFractionDigits: spec.digits, minimumFractionDigits: spec.digits }).format(x)}${unit ? spec.unit : ''}`;
  }

  /** Depuis combien de temps plus personne n'est passé, en minutes. `null` : pas de la journée. */
  private since(room: string): number | null {
    const line = this.table?.day.get(room);
    if (!line) return null;
    const from = Math.floor(this.k ?? SLICES - 1);
    for (let i = from; i >= 0; i--) if (line[i] > 0.99) return Math.max(0, Math.round((((this.k ?? SLICES - 1) - i) * STEP) / 60_000));
    return null;
  }

  private span(minutes: number): string { return minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`; }

  private levelText(room: string, v: number | undefined): string {
    if (v === undefined) return '';
    if (this.spec.id === 'people') { if (v > 0.99) return t('layerHere'); const m = this.since(room); return m === null ? t('layerNobody') : t('layerAgo').replace('{x}', this.span(m)); }
    if (this.spec.id === 'open') return t(v > 0.5 ? 'layerIsOpen' : 'layerIsShut');
    return this.number(v);
  }

  // ── La maison ────────────────────────────────────────────────────────────

  private clear() {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { (o.geometry as THREE.BufferGeometry).dispose(); (o.material as THREE.Material).dispose(); } });
    this.group.clear();
    this.rooms = [];
    this.columns = [];
    this.labels.replaceChildren();
  }

  private static mist(alpha = 1): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: alpha, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  }

  /** Une pièce remplie de brume : un sol plein, des bords qui montent et s'effacent. */
  private rebuild() {
    this.clear();
    const { host } = this, k = host.level(), v = host.levels()[k];
    if (!v) return;
    const o = host.origin(), all = faces(v.doc);
    this.group.position.set(-o.x, host.groundY() + v.elevation, -o.y);
    for (const view of planRooms(v.doc)) {
      const face = all.find((f) => f.poly.length === view.poly.length && f.poly.every((p) => view.poly.some((q) => q.x === p.x && q.y === p.y)));
      if (!face) continue;
      const poly = insetRoom(v.doc, face.nodes, face.poly, 0.015), pos: number[] = [], col: number[] = [];
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p.x, p.y)), [])) {
        for (const i of [a, b, c]) { pos.push(poly[i].x, 0.03, poly[i].y); col.push(1, 1, 1, 0.66); }
      }
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length], quad: [Pt, number, number][] = [[a, 0.03, 0.62], [b, 0.03, 0.62], [b, MIST, 0], [a, 0.03, 0.62], [b, MIST, 0], [a, MIST, 0]];
        for (const [p, y, alpha] of quad) { pos.push(p.x, y, p.y); col.push(1, 1, 1, alpha); }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
      const mesh = new THREE.Mesh(geo, Layers.mist());
      mesh.raycast = () => {};
      mesh.renderOrder = 3;
      mesh.visible = false;
      this.group.add(mesh);
      const label = document.createElement('button'), big = document.createElement('b'), small = document.createElement('small'), key = `${k}:${view.id}`, c = middle(poly);
      label.type = 'button';
      label.className = 'ow-level';
      small.textContent = view.name;
      label.append(big, small);
      label.addEventListener('click', (e) => { e.stopPropagation(); this.pick(key); });
      this.labels.append(label);
      this.rooms.push({ key, name: view.name, view, mesh, tint: new THREE.Color('#64748b'), goal: new THREE.Color('#64748b'), force: 0, label, big, at: new THREE.Vector3(c.x - o.x, host.groundY() + v.elevation + 0.5, c.y - o.y) });
    }
    if (this.spec.id === 'power') this.raiseColumns(k, o);
  }

  /** Une colonne de lumière par appareil qui se mesure, aussi haute qu'il consomme. */
  private raiseColumns(k: number, o: Pt) {
    const done = new Set<string>();
    for (const s of this.sources) {
      const p = this.host.spot(s.entity), one = s.device ?? s.entity;
      if (!p || p.level !== k || done.has(one)) continue;
      done.add(one);
      const geo = new THREE.CylinderGeometry(0.085, 0.085, 1, 18, 1, true), n = geo.attributes.position.count, col = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) col.set([1, 1, 1, geo.attributes.position.getY(i) > 0 ? 0.25 : 1], i * 4);
      geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
      geo.translate(0, 0.5, 0);
      const mesh = new THREE.Mesh(geo, Layers.mist());
      mesh.raycast = () => {};
      mesh.renderOrder = 4;
      mesh.position.set(p.x + o.x, 0.03, p.z + o.y);
      mesh.scale.y = 0.001;
      this.group.add(mesh);
      this.columns.push({ source: s, mesh, v: 0, shown: 0 });
    }
  }

  private columnValue(s: Source): number {
    const line = this.table?.each.get(s.entity);
    return this.k !== null && line ? at(line, this.k) ?? 0 : reading('power', s.entity, this.host.hass().states[s.entity]) ?? 0;
  }

  /** Tout remettre d'accord : couleurs visées, étiquettes, courbe, phrase. */
  private refresh() {
    if (this.closed) return;
    const { host } = this, v = host.levels()[host.level()], key = `${this.spec.id}|${host.level()}|${v?.elevation}|${v?.doc.nodes.length}|${v?.doc.walls.length}|${host.groundY().toFixed(3)}`;
    if (key !== this.built) { this.built = key; this.rebuild(); }
    this.now = this.values();
    for (const r of this.rooms) {
      const x = this.now.get(r.key), known = x !== undefined;
      if (known) r.goal.setRGB(...(colorAt(this.spec, x).map((c) => c / 255) as [number, number, number]), THREE.SRGBColorSpace);
      r.force = known ? (this.spec.id === 'people' ? 0.25 + 0.75 * x : 1) * (this.picked && this.picked !== r.key ? 0.4 : 1) : 0;
      const text = this.levelText(r.key, x);
      if (r.big.textContent !== text) r.big.textContent = text;
      r.label.classList.toggle('ow-none', !known);
      r.label.classList.toggle('ow-on', this.picked === r.key);
      r.label.style.setProperty('--ink', known ? cssAt(this.spec, x) : 'transparent');
    }
    for (const c of this.columns) c.v = this.columnValue(c.source);
    this.say();
    this.paintKey = '';
    host.redraw();
  }

  // ── À chaque image ───────────────────────────────────────────────────────

  step(dt: number) {
    if (this.closed) return;
    const { host } = this;
    if (this.playing) {
      this.k = Math.min(SLICES - 1, (this.k ?? 0) + (dt * SLICES) / 14);
      if (this.k >= SLICES - 1) { this.setPlaying(false); this.k = null; }
      this.refresh();
    } else if (!this.built.startsWith(`${this.spec.id}|${host.level()}|`)) { this.picked = null; this.refresh(); }
    const ease = 1 - Math.exp(-dt / 0.16);
    let moving = false;
    for (const r of this.rooms) {
      const m = r.mesh.material as THREE.MeshBasicMaterial;
      if (!r.mesh.visible && r.force) { r.mesh.visible = true; m.opacity = 0; r.tint.copy(r.goal); }
      if (!r.mesh.visible) continue;
      const far = Math.abs(m.opacity - r.force) + Math.abs(r.tint.r - r.goal.r) + Math.abs(r.tint.g - r.goal.g) + Math.abs(r.tint.b - r.goal.b);
      if (far < 0.004) continue;
      moving = true;
      m.opacity += (r.force - m.opacity) * ease;
      m.color.copy(r.tint.lerp(r.goal, ease));
      if (!r.force && m.opacity < 0.01) r.mesh.visible = false;
    }
    for (const c of this.columns) {
      const tall = c.v > 0.5 ? 0.08 + Math.sqrt(c.v / 2500) * 2.1 : 0.001;
      if (Math.abs(tall - c.shown) < 0.002) continue;
      moving = true;
      c.shown += (tall - c.shown) * ease;
      c.mesh.scale.y = Math.max(0.001, c.shown);
      (c.mesh.material as THREE.MeshBasicMaterial).color.setRGB(...(colorAt(this.spec, c.v).map((x) => x / 255) as [number, number, number]), THREE.SRGBColorSpace);
    }
    if (moving) host.redraw();
    this.place();
    this.paintChart();
  }

  private readonly spare = new THREE.Vector3();

  /** Les étiquettes suivent leurs pièces ; une pièce trop petite à l'écran ne garde que sa valeur. */
  private place() {
    const { camera, canvas } = this.host, w = canvas.clientWidth, h = canvas.clientHeight;
    for (const r of this.rooms) {
      if (!r.force) continue;
      const p = this.spare.copy(r.at).project(camera), x = ((p.x + 1) / 2) * w, y = ((1 - p.y) / 2) * h;
      const size = (Math.sqrt(r.view.area) * h) / (2 * Math.tan((camera.fov * Math.PI) / 360) * camera.position.distanceTo(r.at));
      const next = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
      if (r.label.style.transform !== next) r.label.style.transform = next;
      const small = size < 74, out = p.z > 1 || x < 0 || x > w || y < 0 || y > h;
      if (r.label.classList.contains('ow-small') !== small) r.label.classList.toggle('ow-small', small);
      if (r.label.hidden !== out) r.label.hidden = out;
    }
  }

  // ── Les gestes ───────────────────────────────────────────────────────────

  private pick(key: string) { this.picked = this.picked === key ? null : key; this.refresh(); }

  /** Un toucher dans la maison : la pièce qui est dessous. */
  tap(clientX: number, clientY: number) {
    const { canvas, camera } = this.host, r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const d = new THREE.Vector3(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    const y = this.group.position.y, k = (y - camera.position.y) / d.y;
    if (!(k > 0)) return;
    const p = { x: camera.position.x + d.x * k - this.group.position.x, y: camera.position.z + d.z * k - this.group.position.z };
    const hit = [...this.rooms].reverse().find((x) => pointInPolygon(p, x.view.poly));
    if (hit && this.now.has(hit.key)) this.pick(hit.key); else if (this.picked) { this.picked = null; this.refresh(); }
  }

  private setPlaying(on: boolean) {
    this.playing = on;
    this.play.replaceChildren(icon(on ? 'pause' : 'play', 18));
    this.play.setAttribute('aria-label', t(on ? 'replayPause' : 'layerPlay'));
    this.play.title = t(on ? 'replayPause' : 'layerPlay');
  }

  private scrub(e: PointerEvent) {
    const r = this.chart.getBoundingClientRect(), x = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    this.setPlaying(false);
    this.k = x > 0.992 ? null : x * (SLICES - 1);
    this.refresh();
  }

  private build(): HTMLElement {
    const { bar } = this;
    bar.className = 'ow-surface ow-mode ow-layers';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', t('exploreLayers'));
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    const row = document.createElement('div');
    row.className = 'ow-layers-row';
    for (const id of this.all) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ow-chip';
      b.dataset.layer = id;
      b.append(icon(FACE[id].icon, 15), document.createTextNode(t(FACE[id].title)));
      b.addEventListener('click', (e) => { e.stopPropagation(); this.picked = null; this.choose(id); });
      this.chips.set(id, b);
      row.append(b);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ow-ib ow-x';
    close.title = t('layerClose');
    close.setAttribute('aria-label', t('layerClose'));
    close.append(icon('close', 18));
    close.addEventListener('click', (e) => { e.stopPropagation(); this.host.close(); });
    const head = document.createElement('div');
    head.className = 'ow-layers-head';
    head.append(row, close);
    this.play.type = 'button';
    this.play.className = 'ow-ib ow-play';
    this.play.addEventListener('click', (e) => { e.stopPropagation(); if (!this.table) return; if (!this.playing && this.k === null) this.k = 0; this.setPlaying(!this.playing); this.refresh(); });
    this.chart.className = 'ow-curve';
    this.chart.tabIndex = 0;
    this.chart.setAttribute('role', 'slider');
    this.chart.setAttribute('aria-label', t('layerCurve'));
    let held = false;
    this.chart.addEventListener('pointerdown', (e) => { if (!this.table) return; held = true; try { this.chart.setPointerCapture(e.pointerId); } catch { /* pointeur parti */ } this.scrub(e); });
    this.chart.addEventListener('pointermove', (e) => { if (held) this.scrub(e); });
    for (const n of ['pointerup', 'pointercancel']) this.chart.addEventListener(n, () => { held = false; });
    this.chart.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: -3, ArrowRight: 3, PageUp: -36, PageDown: 36 }[e.key];
      if (!by || !this.table) return;
      e.preventDefault();
      e.stopPropagation();
      const k = (this.k ?? SLICES - 1) + by;
      this.setPlaying(false);
      this.k = k >= SLICES - 1 ? null : Math.max(0, k);
      this.refresh();
    });
    const middleRow = document.createElement('div');
    middleRow.className = 'ow-layers-curve';
    middleRow.append(this.play, this.chart);
    const foot = document.createElement('div'), words = document.createElement('div'), line = document.createElement('div');
    foot.className = 'ow-layers-foot';
    line.className = 'ow-layers-line';
    line.append(this.clock, this.text);
    words.append(line, this.tip);
    this.legend.className = 'ow-legend';
    foot.append(words, this.legend);
    bar.append(head, middleRow, foot);
    return bar;
  }

  private paintLegend() {
    const { spec } = this;
    if (spec.kind === 'yes') {
      this.legend.replaceChildren(...(spec.id === 'open' ? [[0, 'layerIsShut'], [1, 'layerIsOpen']] : [[0, 'layerNobody'], [1, 'layerHere']] as [number, StringKey][]).map(([v, k]) => {
        const s = document.createElement('span'), dot = document.createElement('i');
        dot.style.background = cssAt(spec, v as number);
        s.append(dot, document.createTextNode(t(k as StringKey)));
        return s;
      }));
      return;
    }
    const strip = document.createElement('i'), lo = document.createElement('span'), hi = document.createElement('span'), s = spec.scale, from = s[0][0], to = s[s.length - 1][0];
    strip.className = 'ow-legend-strip';
    strip.style.background = `linear-gradient(90deg, ${s.map(([v, c]) => `${c} ${Math.round(((v - from) / (to - from)) * 100)}%`).join(', ')})`;
    const plain = (v: number) => `${Math.round(this.fahrenheit ? (v * 9) / 5 + 32 : v)}${spec.unit}`;
    lo.textContent = plain(from);
    hi.textContent = plain(to);
    this.legend.replaceChildren(lo, strip, hi);
  }

  // ── Les mots ─────────────────────────────────────────────────────────────

  private roomName(key: string): string {
    const [k, id] = [Number(key.slice(0, key.indexOf(':'))), key.slice(key.indexOf(':') + 1)];
    return this.rooms.find((r) => r.key === key)?.name ?? planRooms(this.host.levels()[k]?.doc ?? { nodes: [], walls: [], rooms: [], openings: [] } as never).find((r) => r.id === id)?.name ?? '';
  }

  private hour(k: number): string {
    const from = this.table?.from ?? Date.now() - DAY, d = new Date(from + k * STEP);
    return new Intl.DateTimeFormat(getLang(), { hour: '2-digit', minute: '2-digit' }).format(d);
  }

  private say() {
    const { spec, now } = this, set = (el: HTMLElement, s: string) => { if (el.textContent !== s) el.textContent = s; };
    set(this.clock, this.k === null ? t('layerNow') : this.hour(this.k));
    this.chart.setAttribute('aria-valuetext', this.clock.textContent ?? '');
    const inside = [...now].filter(([r]) => r !== 'outside').sort((a, b) => b[1] - a[1]), out = now.get('outside');
    let text = '', tip = '';
    if (this.picked && now.has(this.picked)) {
      const name = this.roomName(this.picked), v = now.get(this.picked)!, x = extremes(this.table?.day.get(this.picked));
      text = `${name} : ${this.levelText(this.picked, v).toLocaleLowerCase(getLang())}`;
      if (x && spec.kind === 'value') tip = t('layerMinMax').replace('{a}', this.number(x.min)).replace('{b}', this.hour(x.minAt)).replace('{c}', this.number(x.max)).replace('{d}', this.hour(x.maxAt));
    } else if (spec.id === 'people') {
      const n = inside.filter(([, v]) => v > 0.99).length;
      text = n ? t(n > 1 ? 'layerRoomsBusy' : 'layerRoomBusy').replace('{n}', String(n)).replace('{x}', inside.filter(([, v]) => v > 0.99).slice(0, 3).map(([r]) => this.roomName(r)).join(', ')) : t('layerQuiet');
    } else if (spec.id === 'open') {
      const open = inside.filter(([, v]) => v > 0.5);
      text = open.length ? t('layerOpenIn').replace('{x}', open.slice(0, 4).map(([r]) => this.roomName(r)).join(', ')) : t('layerAllShut');
    } else if (spec.id === 'power') {
      const total = inside.reduce((s, [, v]) => s + v, 0);
      text = `${this.number(total)}${inside.length && inside[0][1] > 1 ? ` · ${t('layerMostly').replace('{x}', this.roomName(inside[0][0]))}` : ''}`;
    } else if (inside.length) {
      const [hi, lo] = [inside[0], inside[inside.length - 1]];
      text = inside.length > 1 ? `${this.roomName(hi[0])} ${this.number(hi[1])} · ${this.roomName(lo[0])} ${this.number(lo[1])}` : `${this.roomName(hi[0])} ${this.number(hi[1])}`;
      if (out !== undefined) text += ` · ${t('layerOutside')} ${this.number(out)}`;
    }
    const i = this.table?.insight;
    if (!tip && i) tip = t(({ leaks: 'layerLeaks', mold: 'layerMold', stuffy: 'layerStuffy', standby: 'layerStandby', favourite: 'layerFavourite', often: 'layerOften' } as Record<string, StringKey>)[i.kind])
      .replace('{x}', i.room ? this.roomName(i.room) : '').replace('{n}', new Intl.NumberFormat(getLang(), { maximumFractionDigits: 1 }).format(this.fahrenheit && i.kind === 'leaks' ? i.n * 1.8 : i.n));
    set(this.text, text);
    set(this.tip, tip || (this.table ? t('layerScrub') : t('layerLoading')));
  }

  // ── La courbe ────────────────────────────────────────────────────────────

  private paintChart() {
    const c = this.chart, w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, globalThis.devicePixelRatio || 1), k = this.k ?? SLICES - 1;
    const key = `${this.spec.id}|${w}x${h}|${k.toFixed(1)}|${this.picked}|${!!this.table}`;
    if (key === this.paintKey || !w || !h) return;
    this.paintKey = key;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { spec, table } = this, from = table?.from ?? Date.now() - DAY, x = (i: number) => (i / (SLICES - 1)) * w, foot = 13, tall = h - foot;
    this.paintNight(ctx, from, w, tall);
    // Les heures, toutes les six.
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i < SLICES; i++) {
      const d = new Date(from + i * STEP), before = new Date(from + (i - 1) * STEP);
      if (d.getHours() % 6 || d.getHours() === before.getHours()) continue;
      ctx.fillStyle = 'rgba(148,163,184,0.22)';
      ctx.fillRect(x(i), 0, 1, tall);
      ctx.fillStyle = 'rgba(148,163,184,0.85)';
      if (x(i) > 14 && x(i) < w - 14) ctx.fillText(`${d.getHours()} h`, x(i), h - 2);
    }
    if (table) { if (spec.kind === 'value') this.paintLines(ctx, table.day, x, tall); else this.paintRows(ctx, table.day, x, tall); }
    ctx.fillStyle = '#fff';
    ctx.fillRect(Math.min(w - 2, x(k) - 1), 0, 2, tall);
    ctx.beginPath(); ctx.arc(Math.max(4, Math.min(w - 5, x(k))), 4, 4, 0, 7); ctx.fill();
  }

  /** La nuit, en fond : une maison se lit avec son soleil. */
  private paintNight(ctx: CanvasRenderingContext2D, from: number, w: number, h: number) {
    const c = this.host.hass().config as { latitude?: number; longitude?: number } | undefined, lat = c?.latitude ?? 48.86, lon = c?.longitude ?? 2.35;
    ctx.fillStyle = 'rgba(148,163,184,0.10)';
    ctx.beginPath(); ctx.roundRect?.(0, 0, w, h, 8); ctx.fill();
    ctx.fillStyle = 'rgba(30,41,90,0.5)';
    for (let i = 0; i < 96; i++) if (sunAt(from + (i + 0.5) * (DAY / 96), lat, lon).elevation < 0) ctx.fillRect((i / 96) * w, 0, w / 96 + 0.6, h);
  }

  private paintLines(ctx: CanvasRenderingContext2D, day: DayTable, x: (i: number) => number, h: number) {
    const { spec } = this;
    let lines = [...day];
    if (spec.combine === 'sum' && !this.picked) {
      // La puissance se lit d'un bloc : toute la maison.
      const all = lines.filter(([k]) => k !== 'outside').map(([, l]) => l), sum = new Float32Array(SLICES).fill(NaN);
      for (const l of all) l.forEach((v, i) => { if (!Number.isNaN(v)) sum[i] = (Number.isNaN(sum[i]) ? 0 : sum[i]) + v; });
      lines = [['all', sum]];
    }
    let lo = Infinity, hi = -Infinity;
    for (const [k, l] of lines) { if (k === 'outside' && spec.id === 'heat' && lines.length > 1) continue; const e = extremes(l); if (e) { lo = Math.min(lo, e.min); hi = Math.max(hi, e.max); } }
    if (!Number.isFinite(lo)) return;
    if (spec.combine === 'sum') lo = 0;
    const pad = Math.max((hi - lo) * 0.12, spec.id === 'heat' ? 0.4 : 1), a = lo - (spec.combine === 'sum' ? 0 : pad), b = hi + pad, y = (v: number) => h - 2 - ((v - a) / (b - a)) * (h - 6);
    // La couleur d'une courbe est celle de la pièce au même moment.
    const paint = (alpha: number) => { const g = ctx.createLinearGradient(0, y(a), 0, y(b)); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, cssAt(spec, a + ((b - a) * i) / 8, alpha)); return g; };
    const trace = (l: Float32Array) => {
      let pen = false;
      ctx.beginPath();
      l.forEach((v, i) => { if (Number.isNaN(v)) { pen = false; return; } if (pen) ctx.lineTo(x(i), y(v)); else { ctx.moveTo(x(i), y(v)); pen = true; } });
    };
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, x(SLICES - 1), h); ctx.clip();
    ctx.lineJoin = 'round';
    for (const [k, l] of lines) {
      if (k === 'outside') continue;
      const chosen = k === this.picked || k === 'all';
      if (chosen && spec.combine === 'sum') { trace(l); ctx.lineTo(x(SLICES - 1), h); ctx.lineTo(0, h); ctx.closePath(); ctx.fillStyle = paint(0.28); ctx.fill(); }
      trace(l);
      ctx.strokeStyle = paint(chosen ? 1 : this.picked ? 0.2 : 0.8);
      ctx.lineWidth = chosen ? 2.6 : 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Oui ou non : une ligne par pièce, pleine quand il s'y passe quelque chose. */
  private paintRows(ctx: CanvasRenderingContext2D, day: DayTable, x: (i: number) => number, h: number) {
    const rows = [...day].filter(([k]) => k !== 'outside'), { spec } = this;
    const high = Math.min(9, (h - 8) / Math.max(1, rows.length)), top = (h - high * rows.length) / 2;
    rows.forEach(([key, l], n) => {
      const y = top + n * high, dim = this.picked && this.picked !== key ? 0.25 : 1;
      ctx.fillStyle = `rgba(148,163,184,${0.14 * dim})`;
      ctx.fillRect(0, y + 1, x(SLICES - 1), Math.max(1, high - 2));
      l.forEach((v, i) => { if (v > (spec.id === 'open' ? 0.5 : 0.06)) { ctx.fillStyle = cssAt(spec, v, dim * (spec.id === 'open' ? 1 : 0.25 + 0.75 * v)); ctx.fillRect(x(i), y + 1, x(1) + 0.6, Math.max(1.5, high - 2)); } });
    });
  }

  dispose() {
    this.closed = true;
    this.off.splice(0).forEach((f) => f());
    this.clear();
    this.group.removeFromParent();
    this.labels.remove();
    this.bar.remove();
    this.host.raise(0);
  }
}

/** Où poser l'étiquette d'une pièce : son centre, ou, dans une pièce en L, le point le plus au large. */
function middle(poly: readonly Pt[]): Pt {
  const c = centroid(poly as Pt[]);
  const room = (p: Pt) => {
    let d = Infinity;
    poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, k = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L))); d = Math.min(d, Math.hypot(p.x - a.x - (b.x - a.x) * k, p.y - a.y - (b.y - a.y) * k)); });
    return pointInPolygon(p, poly as Pt[]) ? d : -d;
  };
  if (room(c) > 0.6) return c;
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let best = c, far = room(c);
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) { const p = { x: x0 + ((x1 - x0) * i) / 12, y: y0 + ((y1 - y0) * j) / 12 }, d = room(p); if (d > far) { far = d; best = p; } }
  return best;
}
