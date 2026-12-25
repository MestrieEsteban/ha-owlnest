/**
 * alive/alive.ts — les appareils de la maison, vivants dans la 3D.
 *
 * La télé montre l'affiche du film et éclaire le salon, le linge tourne, le
 * radiateur rougeoie, le robot fait sa tournée. Ce module ne pilote rien : il
 * montre ce que Home Assistant rapporte.
 *
 * Tout tient dans un maillage par étage. Ce qui s'anime ne demande que quelques
 * images par seconde, et reste immobile sur une petite tablette.
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { STILL } from '../plan/room-glow';
import { Gallery } from './gallery';
import { MOST, REACH, TEXELS, aliveGeometry, aliveMaterial, sourceOf } from './mesh';
import { Robot, type RobotSpot } from './robot';
import { leading, living, type LiveSpot, type LiveState, type Role } from './spots';
import { touched, walled, type Seen } from './touch';

type States = Record<string, LiveState | undefined>;
type Rgb = [number, number, number];

/** Un étage montré : son dessin, son groupe dans la scène, ses appareils ; `cut` : ses murs peuvent descendre. */
export interface AliveFloor { index: number; doc: PlanDoc; group: THREE.Object3D; spots: LiveSpot[]; robots: RobotSpot[]; cut: boolean }

interface Slot {
  key: string; spot: LiveSpot; known: boolean;
  power: number; goal: number; busy: number; pace: number;
  /** Son horloge : elle s'arrête avec lui. */
  t: number; seed: number;
  /** L'image demandée, sa case et sa couleur. */
  picture: string; cell: number; tone: Rgb;
  /** Le plan du film en cours, et quand il change. */
  scene: number; cut: number;
}

/** Ciel et sol des plans du film. */
const SCENES: [string, string][] = [
  ['#ff9a5a', '#5a2d4a'], ['#7fc4ff', '#3c7a4a'], ['#27407e', '#0d1a33'], ['#ffd08a', '#a9593a'], ['#cfe6ff', '#7f9fbf'], ['#58c7e0', '#1e5f7a'],
  ['#9fc3b0', '#2c4a3a'], ['#ff5fa8', '#2a1a5a'], ['#ffe2a8', '#6c7a3a'], ['#8a7dff', '#241c4a'],
];
const TONES: Partial<Record<Role, Rgb>> = { fire: [1, 0.5, 0.17], tank: [0.3, 0.68, 0.86], heat: [1, 0.36, 0.1], desk: [0.45, 0.62, 0.95] };
/** Une affiche n'a que sa lueur qui tremble : en dessous de ce rythme, on s'en passe. */
const LIVELY = 0.12;
/** La force de leur lumière dans la pièce. */
const GLOW: Partial<Record<Role, number>> = { screen: 0.9, fire: 0.75, tank: 0.5, heat: 0.3, desk: 0.22 };
const rgb = (hex: string): Rgb => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const chance = (n: number) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
const seedOf = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973; return h; };

export class Alive {
  private readonly data = new Float32Array(MOST * TEXELS * 4);
  private readonly live = { value: new THREE.DataTexture(this.data, TEXELS, MOST, THREE.RGBAFormat, THREE.FloatType) as THREE.Texture };
  /** De 0 en plein jour à 1 la nuit : une lueur se voit dans le noir. */
  readonly night = { value: 0 };
  private readonly gallery = new Gallery();
  private slots: Slot[] = [];
  private meshes: THREE.Mesh[] = [];
  private mats: THREE.ShaderMaterial[] = [];
  private robots: { robot: Robot; key: string; texts: string[] }[] = [];
  private blades: { node: THREE.Object3D; slot: Slot }[] = [];
  private floors: readonly AliveFloor[] = [];
  private wait = 0;

  constructor(private readonly low: () => Record<string, { value: unknown }>, private readonly changed: () => void) {}

  get any() { return this.slots.length > 0 || this.robots.length > 0; }
  /** L'appareil avec lequel ce meuble vit. */
  of(item: string): string | undefined { return this.slots.find((s) => s.spot.item?.id === item)?.spot.entities[0]; }

  /** Les meubles qui tournent vraiment : à garder hors du regroupement. */
  static movers(floors: readonly AliveFloor[]): THREE.Object3D[] {
    return floors.flatMap((f) => f.spots.flatMap((s) => (s.role === 'blades' && s.item ? [f.group.getObjectByName(`plan_item_${s.item.id}`)] : []))).filter((o): o is THREE.Object3D => !!o);
  }

  build(floors: readonly AliveFloor[]) {
    const before = new Map(this.slots.map((s) => [s.key, s])), robots = new Map(this.robots.map((r) => [r.key, r]));
    for (const m of this.meshes) { m.removeFromParent(); m.geometry.dispose(); }
    this.meshes = [];
    this.slots = [];
    this.blades = [];
    this.robots = [];
    this.floors = floors;
    for (const f of floors) {
      const slotOf = (spot: LiveSpot) => {
        const old = before.get(spot.key), i = this.slots.length;
        before.delete(spot.key);
        this.slots.push(old ? { ...old, spot } : { key: spot.key, spot, known: false, power: 0, goal: 0, busy: 0, pace: 0.6, t: seedOf(spot.key) % 50, seed: seedOf(spot.key), picture: '', cell: -1, tone: [0.5, 0.6, 0.8], scene: 0, cut: 0 });
        this.aim(i, f.doc, spot);
        return i;
      };
      const geo = aliveGeometry(f.doc, f.spots.slice(0, Math.max(0, MOST - this.slots.length)), slotOf, (id) => { const w = f.group.getObjectByName(`plan_item_${id}`)?.userData.owlnestWallItem; return typeof w === 'number' ? w + 1 : 0; }, f.cut);
      for (const s of this.slots) if (s.spot.role === 'blades' && s.spot.floor === f.index && s.spot.item) {
        // Le modèle tourne autour de son axe d'origine, pas du milieu de son emprise.
        const node = f.group.getObjectByName(`plan_item_${s.spot.item.id}`)?.children[0]?.children[0]?.children[0];
        if (node) this.blades.push({ node, slot: s });
      }
      if (geo) {
        const mat = (this.mats[f.cut ? 1 : 0] ??= aliveMaterial({ live: this.live, art: this.gallery.texture, night: this.night }, f.cut ? this.low() : STILL));
        const m = new THREE.Mesh(geo, mat);
        m.name = 'owlnest_alive';
        m.renderOrder = 4;
        // Les notes montent hors de la boîte calculée.
        m.frustumCulled = false;
        m.userData.owlnestLive = m.userData.owlnestHelper = true;
        m.raycast = () => {};
        m.layers.mask = f.group.layers.mask;
        f.group.add(m);
        m.updateMatrixWorld(true);
        this.meshes.push(m);
      }
      for (const spot of f.robots) {
        const key = `${spot.entity}|${f.index}|${spot.at.x.toFixed(2)},${spot.at.y.toFixed(2)}`, was = robots.get(key);
        // Le plan a changé : ses murs aussi, la tournée repart de zéro.
        const robot = was && was.robot.of(f.doc) ? was.robot : new Robot(spot, f.doc);
        if (was?.robot === robot) robots.delete(key);
        robot.group.traverse((o) => { o.layers.mask = f.group.layers.mask; });
        f.group.add(robot.group);
        robot.group.updateMatrixWorld(true);
        this.robots.push({ robot, key, texts: was?.texts ?? [] });
      }
    }
    robots.forEach((r) => r.robot.dispose());
    before.forEach((s) => this.gallery.leave(s.key));
    this.write();
  }

  /** Les capteurs qui disent dans quelle pièce est le robot : on les cherche une fois, pas à chaque état. */
  tellRooms(find: (entity: string) => string[]) { for (const r of this.robots) r.texts = find(r.robot.spot.entity); }

  /** L'appareil que touche ce rayon, sur cet étage : la télé, le lave-linge, ou le robot en pleine tournée. */
  touch(ray: THREE.Ray, floor: number, seen: Seen, states: States, limit = Infinity): string | null {
    const f = this.floors.find((x) => x.index === floor);
    if (!f) return null;
    const { origin: from, direction: dir } = ray.clone().applyMatrix4(f.group.matrixWorld.clone().invert());
    const hit = touched(f.doc, f.spots, from, dir, seen, limit);
    let entity = hit && (leading(hit.spot.role, hit.spot.entities, states)?.entity ?? hit.spot.entities[0]), near = hit?.at ?? limit;
    for (const { robot } of this.robots) {
      if (robot.spot.floor !== floor) continue;
      const at = robot.under(from, dir);
      if (at !== null && at < near && !walled(f.doc, from, dir, at, seen)) { near = at; entity = robot.spot.entity; }
    }
    return entity;
  }

  set visible(on: boolean) { for (const m of this.meshes) m.visible = on; for (const r of this.robots) r.robot.group.visible = on; }

  private aim(i: number, doc: PlanDoc, spot: LiveSpot) {
    const src = sourceOf(doc, spot), o = i * TEXELS * 4;
    this.data.set([src.x, src.y, src.z, 1, src.fx, src.fz, 0, REACH[spot.role] ?? 1], o + 12);
  }

  /** Prend l'état de la maison. Vrai s'il faut redessiner. */
  apply(states: States): boolean {
    let moved = false;
    for (const s of this.slots) {
      const a = living(s.spot.role, s.spot.entities, states);
      if (!a) {
        // Plus de nouvelles : on ne laisse pas une machine tourner à l'écran.
        if (s.goal) { s.goal = 0; moved = true; }
        continue;
      }
      const goal = a.on ? 1 : 0, busy = a.busy ? 1 : 0;
      if (s.goal !== goal || s.busy !== busy) moved = true;
      s.goal = goal;
      s.busy = busy;
      s.pace = a.pace;
      if (!s.known) { s.known = true; s.power = goal; moved = true; }
      if (s.spot.role === 'screen' && (a.picture ?? '') !== s.picture) this.hang(s, a.picture ?? '');
    }
    for (const { robot, texts } of this.robots) {
      const st = states[robot.spot.entity], said = [...Object.entries(st?.attributes ?? {}).filter(([k]) => /room|segment|zone|area|piece/i.test(k)).map(([, v]) => v), ...texts.map((id) => states[id]?.state)];
      if (robot.apply(st, said)) moved = true;
    }
    if (moved) this.write();
    return moved;
  }

  private hang(s: Slot, url: string) {
    s.picture = url;
    if (!url) { s.cell = -1; this.gallery.leave(s.key); return; }
    void this.gallery.show(s.key, url).then((shown) => {
      const now = this.slots.find((x) => x.key === s.key);
      if (!now || now.picture !== url) return;
      now.cell = shown?.cell ?? -1;
      if (shown) now.tone = shown.tone;
      this.write();
      this.changed();
    });
  }

  /**
   * Avance d'une image. Vrai s'il faut redessiner. `rate` : combien de temps
   * passe dans la maison pendant une seconde à l'écran (on revoit la journée).
   * `every` : le temps entre deux images, en secondes ; 0, rien ne s'anime.
   */
  step(dt: number, rate: number, every: number): boolean {
    let dirty = false, alive = false;
    for (const s of this.slots) {
      if (s.power !== s.goal) {
        const pace = dt / (rate > 1 ? 0.25 : s.goal ? 1.1 : 0.55);
        s.power = Math.abs(s.goal - s.power) <= pace ? s.goal : s.power + Math.sign(s.goal - s.power) * pace;
        dirty = true;
      }
      if (s.power > 0 && every && this.stirs(s, every)) alive = true;
    }
    for (const { robot } of this.robots) if (robot.step(dt, rate, every)) dirty = true;
    if (alive) {
      this.wait += dt;
      if (this.wait >= every) {
        for (const s of this.slots) if (s.power > 0) this.advance(s, Math.min(this.wait, every * 2));
        this.wait = 0;
        dirty = true;
      }
    }
    if (dirty) this.write();
    return dirty;
  }

  /** Un bureau d'ordinateur ou une télé en pause ne demandent aucune image. */
  private stirs(s: Slot, every: number): boolean {
    if (s.spot.role === 'desk') return false;
    return s.spot.role !== 'screen' || (s.busy > 0 && (s.cell < 0 || every < LIVELY));
  }

  private advance(s: Slot, dt: number) {
    s.t += dt * (s.spot.role === 'wash' || s.spot.role === 'dry' ? 0.9 : 1);
    if (s.spot.role === 'screen' && s.t > s.cut) { s.scene++; s.cut = s.t + 4 + chance(s.seed + s.scene) * 6; }
    for (const b of this.blades) if (b.slot === s) { b.node.rotation.y -= dt * (0.8 + s.pace * 3.4) * s.power; b.node.updateMatrixWorld(true); }
  }

  private write() {
    this.slots.forEach((s, i) => {
      const o = i * TEXELS * 4, role = s.spot.role, d = this.data, tone = TONES[role];
      d[o] = s.power; d[o + 1] = s.t; d[o + 2] = s.busy; d[o + 3] = s.cell;
      const n = s.seed + s.scene, [sky, land] = SCENES[Math.floor(chance(n) * SCENES.length)];
      const film = role === 'screen' && s.cell < 0 && s.busy > 0, flat = tone ?? (s.cell >= 0 ? s.tone : [0.32, 0.42, 0.72] as Rgb);
      d.set(film ? rgb(sky) : flat, o + 4); d[o + 7] = 0.3 + 0.28 * chance(n + 31);
      d.set(film ? rgb(land) : flat, o + 8); d[o + 11] = 0.25 + 0.5 * chance(n + 57);
      d[o + 15] = 0.45 + s.pace * 0.55;
      // Une flamme danse, un film change de lumière, un radiateur est calme.
      const shake = role === 'fire' ? 0.82 + 0.12 * Math.sin(s.t * 9.1) + 0.08 * Math.sin(s.t * 23.7) : role === 'screen' && s.busy ? 0.92 + 0.1 * Math.sin(s.t * 2.3) * Math.sin(s.t * 5.9) : 1;
      d[o + 18] = (GLOW[role] ?? 0) * shake * (role === 'screen' && !s.busy ? 0.55 : 1);
    });
    this.live.value.needsUpdate = true;
  }

  dispose() {
    this.build([]);
    for (const m of this.mats) m?.dispose();
    this.mats = [];
    this.gallery.dispose();
    this.live.value.dispose();
  }
}
