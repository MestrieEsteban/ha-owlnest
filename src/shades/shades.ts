/**
 * shades/shades.ts — les volets, stores et rideaux de la maison, qui bougent
 * avec les vrais.
 *
 * Ce module ne pilote rien : il montre ce que Home Assistant rapporte. Un moteur
 * qui ne dit jamais où il en est (les Somfy RTS, par exemple) est montré d'après
 * le dernier ordre qu'il a reçu, sinon ouvert.
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { MOST, shadeMaterials, shadesGeometry, type LowUniforms, type ShadeMaterials } from './mesh';
import { coverage, type ShadeSpot } from './spots';

type States = Record<string, { state: string; attributes?: Record<string, unknown> } | undefined>;

/** Un volet en route sans dire où il en est met à peu près ce temps, en secondes. */
const TRAVEL = 18;
/** Le temps de rejoindre une position connue. */
const SETTLE = 1.6;

interface Slot { key: string; spot: ShadeSpot; now: number; goal: number; slow: boolean; known: boolean; glow: number }

/** L'étage d'un habillage : son dessin, son groupe dans la scène, et s'il suit la vue des murs. */
export interface ShadeFloor { doc: PlanDoc; group: THREE.Object3D; spots: ShadeSpot[]; cut: boolean }

export class Shades {
  private readonly data = new Float32Array(MOST * 2);
  private readonly texture = new THREE.DataTexture(this.data, MOST, 1, THREE.RGFormat, THREE.FloatType);
  /** La clarté du dehors, de 0 à 1 : elle traverse un rideau. */
  readonly day = { value: 1 };
  private slots: Slot[] = [];
  private meshes: THREE.Mesh[] = [];
  private mats: ShadeMaterials | null = null;

  constructor(private readonly low: () => LowUniforms) {}

  get any() { return this.slots.length > 0; }
  /** Les entités montrées. */
  get entities(): string[] { return [...new Set(this.slots.map((s) => s.spot.entity))]; }

  /** De combien cette ouverture est bouchée, vue de dehors : 0, on voit la vitre ; 1, plus rien ne passe. */
  shut(opening: string): number {
    return Math.max(0, ...this.slots.filter((s) => s.spot.opening === opening && s.spot.kind !== 'awning').map((s) => s.goal));
  }

  /** Ce qui habille cette ouverture. */
  on(opening: string): string | undefined { return this.slots.find((s) => s.spot.opening === opening)?.spot.entity; }

  /** Les ouvertures bouchées. */
  get closed(): string[] { return this.slots.filter((s) => s.spot.kind !== 'awning' && s.goal >= 0.75).map((s) => s.spot.opening); }

  /** (Re)pose les habillages. Ceux qui y étaient gardent leur position ; les nouveaux prennent la leur d'un coup. */
  build(floors: readonly ShadeFloor[]) {
    const before = new Map(this.slots.map((s) => [s.key, s]));
    for (const m of this.meshes) { m.removeFromParent(); m.geometry.dispose(); }
    this.meshes = [];
    this.slots = [];
    const slotOf = (s: ShadeSpot) => {
      const key = `${s.opening}:${s.entity}:${s.kind}`, old = before.get(key), i = this.slots.length;
      this.slots.push(old ? { ...old, spot: s } : { key, spot: s, now: 0, goal: 0, slow: false, known: false, glow: 0 });
      return i;
    };
    for (const { doc, group, spots, cut } of floors) {
      const geo = shadesGeometry(doc, spots.slice(0, Math.max(0, MOST - this.slots.length)), slotOf, cut);
      if (!geo) continue;
      this.mats ??= shadeMaterials({ cover: { value: this.texture }, day: this.day }, this.low());
      const m = new THREE.Mesh(geo, this.mats.main);
      m.name = 'owlnest_shades';
      m.customDepthMaterial = this.mats.depth;
      m.customDistanceMaterial = this.mats.distance;
      m.castShadow = m.receiveShadow = true;
      m.userData.owlnestLive = m.userData.owlnestHelper = true;
      // On touche la fenêtre ou la pastille, jamais le volet.
      m.raycast = () => {};
      m.layers.mask = group.layers.mask;
      group.add(m);
      m.updateMatrixWorld(true);
      this.meshes.push(m);
    }
    this.write();
  }

  /** La nuit, une lampe est allumée derrière ces ouvertures : elle filtre entre les lames. */
  glow(lit: ReadonlySet<string>) {
    for (const s of this.slots) s.glow = lit.has(s.spot.opening) ? 1 : 0;
    this.write();
  }

  /** Pendant qu'on construit la maison à l'écran, les volets attendent la fin. */
  set visible(on: boolean) { for (const m of this.meshes) m.visible = on; }

  /** Prend l'état de la maison. `orders` : le dernier ordre donné aux moteurs muets, 0 ouvert, 1 fermé. Vrai s'il faut redessiner. */
  apply(states: States, orders: Readonly<Record<string, number>> = {}): boolean {
    let moved = false, jumped = false;
    for (const s of this.slots) {
      const { entity, kind } = s.spot, state = states[entity], told = coverage(state, kind), order = orders[entity];
      const goal = told ?? (order === undefined ? s.goal : kind === 'awning' ? 1 - order : order);
      s.slow = (state?.state === 'opening' || state?.state === 'closing') && typeof state.attributes?.current_position !== 'number';
      if (s.goal !== goal) { s.goal = goal; moved = true; }
      // Au premier état connu, le volet est déjà à sa place : rien ne s'anime au chargement.
      if (!s.known && state) { s.known = true; if (s.now !== goal) { s.now = goal; jumped = true; } }
    }
    if (jumped) this.write();
    return moved || jumped;
  }

  /** Avance d'une image. Vrai tant que quelque chose bouge. `quick` : on revoit la journée en accéléré. */
  step(dt: number, quick = false): boolean {
    let moving = false;
    for (const s of this.slots) {
      const gap = s.goal - s.now;
      if (!gap) continue;
      const pace = dt / (quick ? 0.5 : s.slow ? TRAVEL : SETTLE);
      s.now = Math.abs(gap) <= pace ? s.goal : s.now + Math.sign(gap) * pace;
      moving = true;
    }
    if (moving) this.write();
    return moving;
  }

  private write() {
    this.slots.forEach((s, i) => { this.data[i * 2] = s.now; this.data[i * 2 + 1] = s.glow; });
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.build([]);
    for (const m of Object.values(this.mats ?? {})) m.dispose();
    this.mats = null;
    this.texture.dispose();
  }
}
