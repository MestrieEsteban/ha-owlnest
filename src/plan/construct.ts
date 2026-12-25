/**
 * plan/construct.ts — la maison se construit sous les yeux.
 *
 * Les sols se posent, les murs montent l'un après l'autre, portes et fenêtres
 * prennent leur place, puis les meubles arrivent pièce par pièce, niveau après
 * niveau. Rien n'est créé pour l'occasion : on déplace et on étire les objets
 * de la maison, qui retrouvent exactement leur place à la fin (ou tout de
 * suite, si on touche au plan entre-temps).
 *
 * Coût : des matrices, rien d'autre. Les ombres, elles, coûtent cher : la carte
 * décide quand les recalculer (voir `shadows`).
 */

import * as THREE from 'three';
import { FLOOR_PREFIX } from './house';

/** Durées, en secondes. */
const FLOOR = 0.5, WALL = 0.75, OPENING = 0.45, ITEM = 0.5;
/** Le temps que met chaque vague à traverser la maison. */
const SWEEP_FLOORS = 0.45, SWEEP_WALLS = 1.5, SWEEP_ITEMS = 1.9;
/** Ce qui sépare le début de deux niveaux, meubles compris. */
const LEVEL = 3.1;

interface Actor {
  t0: number;
  dur: number;
  /** `k` va de 0 à 1 (un peu plus au passage, pour le rebond). */
  set: (k: number) => void;
  bounce: number;
  done?: boolean;
}

/** Arrive vite, dépasse à peine, se pose. */
const settle = (x: number, bounce: number) => {
  const u = x - 1;
  return 1 + (bounce + 1) * u * u * u + bounce * u * u;
};

/** Le milieu d'un objet, dans le repère de la maison. */
function centre(o: THREE.Object3D, root: THREE.Object3D): THREE.Vector3 {
  const box = new THREE.Box3().setFromObject(o);
  const c = box.isEmpty() ? o.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
  return root.worldToLocal(c);
}

export class Construction {
  private actors: Actor[] = [];
  private start = -1;
  private last = 0;
  /** Ce qui attend l'arrivée des modèles, avec le moment où son niveau en est là. */
  private waiting = new Map<THREE.Object3D, number>();
  /** Ce qu'on pose sur la maison finie (volets, écrans allumés, décorations), selon les meubles qu'il attend. */
  private extras = new Map<THREE.Object3D, THREE.Object3D[]>();
  private from = new THREE.Vector2(Infinity, -Infinity);
  /** Un repère a été franchi (murs montés, meubles posés) : l'ombre a changé. */
  shadows = false;
  private marks: number[] = [];

  constructor(private root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    // Un sous-sol se construit seul : la maison elle-même est alors vide.
    const levels: THREE.Object3D[] = [root, ...root.children.filter((c) => c.name.startsWith(FLOOR_PREFIX))]
      .filter((l) => l.children.some((c) => !c.name.startsWith(FLOOR_PREFIX)));
    // La vague part d'un coin et traverse la maison en diagonale.
    const box = new THREE.Box3().setFromObject(root).applyMatrix4(root.matrixWorld.clone().invert());
    this.from.set(box.min.x + box.min.z, box.max.x + box.max.z);
    levels.forEach((level, k) => this.level(level, k * LEVEL));
    this.step(0);
  }

  /** Où en est un point dans la vague, de 0 à 1. */
  private rank(p: THREE.Vector3): number {
    const [a, b] = [this.from.x, this.from.y];
    return b - a < 1e-3 ? 0 : Math.min(1, Math.max(0, (p.x + p.z - a) / (b - a)));
  }

  private level(level: THREE.Object3D, at: number) {
    const walls = new Map<string, number>();
    const pieces: { o: THREE.Object3D; wall: string }[] = [];
    const wallsAt = at + 0.35;
    const extras = level.children.filter((o) => o.userData.owlnestHelper), items = level.children.find((o) => o.name === 'plan_items');
    if (items) { this.extras.set(items, extras.filter((o) => o.visible)); for (const o of extras) o.visible = false; }
    else this.dress(extras.filter((o) => o.visible), wallsAt + SWEEP_WALLS + WALL);
    for (const o of level.children) {
      const n = o.name;
      if (n.startsWith(FLOOR_PREFIX) || o.userData.owlnestHelper) continue;
      if (n.startsWith('wall_')) {
        // Tous les morceaux d'un mur montent ensemble, linteaux compris.
        const wall = n.split('_')[1];
        const r = this.rank(centre(o, this.root));
        walls.set(wall, Math.min(walls.get(wall) ?? 1, r));
        pieces.push({ o, wall });
      } else if (n === 'plan_items') {
        o.visible = false;
        this.waiting.set(o, at + 0.35 + SWEEP_WALLS + WALL * 0.8);
      } else if (n.startsWith('plan_opening_')) {
        const r = this.rank(centre(o, this.root));
        this.grow(o, wallsAt + r * SWEEP_WALLS + WALL * 0.75, OPENING, 1.1, true);
      } else if (n.startsWith('room_') || n.startsWith('plan_under_')) {
        this.spread(o, at + this.rank(centre(o, this.root)) * SWEEP_FLOORS);
      } else if (n.startsWith('plan_slab_') || n.startsWith('plan_parapet_')) {
        // Le plafond d'un niveau se ferme quand celui du dessus commence.
        this.appear(o, at + LEVEL - 0.25);
      } else if (n.startsWith('plan_roof')) continue;
      else this.grow(o, wallsAt + SWEEP_WALLS, WALL, 0.6, false);
    }
    for (const { o, wall } of pieces) this.grow(o, wallsAt + walls.get(wall)! * SWEEP_WALLS, WALL, 0.7, false);
    this.marks.push(wallsAt + SWEEP_WALLS + WALL + 0.05);
  }

  /** Un sol s'étend depuis son milieu. */
  private spread(o: THREE.Object3D, t0: number) {
    const parent = o.parent!;
    const box = new THREE.Box3().setFromObject(o);
    const c = parent.worldToLocal(box.getCenter(new THREE.Vector3()));
    const at = o.position.clone();
    this.actors.push({ t0, dur: FLOOR, bounce: 0, set: (k) => {
      const s = Math.max(k, 1e-3);
      o.scale.set(s, 1, s);
      o.position.set(at.x + (c.x - at.x) * (1 - s), at.y, at.z + (c.z - at.z) * (1 - s));
      o.visible = k > 0;
    } });
  }

  /** Un mur monte du sol ; une porte ou une fenêtre s'ouvre aussi en largeur. */
  private grow(o: THREE.Object3D, t0: number, dur: number, bounce: number, wide: boolean) {
    const s = o.scale.clone();
    this.actors.push({ t0, dur, bounce, set: (k) => {
      const v = Math.max(k, 1e-3);
      o.scale.set(wide ? s.x * v : s.x, s.y * v, s.z);
      o.visible = k > 0;
    } });
  }

  /** La touche finale : le sapin pousse, le reste s'allume. */
  private dress(extras: THREE.Object3D[], t0: number) {
    for (const o of extras) if (o.name === 'owlnest_christmas') this.grow(o, t0, WALL, 0.7, false); else this.appear(o, t0);
  }

  private appear(o: THREE.Object3D, t0: number) {
    this.actors.push({ t0, dur: 0.01, bounce: 0, set: (k) => { o.visible = k > 0; } });
  }

  /** Les meubles d'un niveau sont là : ils entrent en scène, une pièce après l'autre. */
  furniture(group: THREE.Object3D) {
    const planned = this.waiting.get(group);
    if (planned === undefined) return;
    this.waiting.delete(group);
    group.visible = true;
    group.updateMatrixWorld(true);
    const t = Math.max(planned, this.last + 0.05);
    const big = (o: THREE.Object3D) => { const b = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()); return b.x * b.z; };
    // Dans la même vague, le lit arrive avant la lampe de chevet.
    for (const o of group.children) {
      const r = this.rank(centre(o, this.root)), small = big(o) < 0.35 ? 0.35 : 0;
      const s = o.scale.clone(), y = o.position.y;
      const drop = 0.5;
      this.actors.push({ t0: t + r * SWEEP_ITEMS + small, dur: ITEM, bounce: 1.5, set: (k) => {
        const v = Math.max(k, 1e-3);
        o.scale.set(s.x * v, s.y * v, s.z * v);
        o.position.y = y + (1 - Math.min(1, v)) * drop;
        o.visible = k > 0;
      } });
    }
    this.dress(this.extras.get(group) ?? [], t + SWEEP_ITEMS + ITEM);
    this.extras.delete(group);
    this.step(this.last);
    this.marks.push(t + SWEEP_ITEMS + ITEM + 0.4);
  }

  /** Avance jusqu'à `t` secondes. Rend faux quand tout est en place. */
  step(t: number): boolean {
    this.last = t;
    let busy = false;
    for (const a of this.actors) {
      if (a.done) continue;
      const x = (t - a.t0) / a.dur;
      if (x >= 1) { a.set(1); a.done = true; continue; }
      busy = true;
      a.set(x <= 0 ? 0 : settle(x, a.bounce));
    }
    if (this.marks.some((m) => m <= t)) { this.marks = this.marks.filter((m) => m > t); this.shadows = true; }
    return busy || this.waiting.size > 0;
  }

  /** La même chose, d'après l'horloge. */
  tick(now: number): boolean {
    if (this.start < 0) this.start = now;
    return this.step((now - this.start) / 1000);
  }

  /** Durée prévue, meubles compris : pour accorder le mouvement de la caméra. */
  get length(): number {
    const ends = this.actors.map((a) => a.t0 + a.dur);
    return Math.max(1, ...ends, ...[...this.waiting.values()].map((t) => t + SWEEP_ITEMS + ITEM));
  }

  /** Tout à sa place, tout de suite. */
  finish() {
    for (const [g] of this.waiting) g.visible = true;
    this.waiting.clear();
    for (const o of [...this.extras.values()].flat()) o.visible = true;
    this.extras.clear();
    for (const a of this.actors) if (!a.done) { a.set(1); a.done = true; }
  }
}
