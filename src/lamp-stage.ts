/**
 * lamp-stage.ts — allumer les lampes sans figer l'image.
 *
 * Le nombre de lumières visibles est gravé dans tous les shaders : qu'il change
 * et la carte graphique les recompile tous. Sous Windows, avec huit lampes à
 * ombre, chaque matière demande près d'une seconde, image figée : dix secondes
 * mesurées sur une maison meublée.
 *
 * Ici, l'image en cours garde donc le nombre de lumières qu'elle connaît. S'il
 * en faut plus, les nouvelles attendent ; s'il en faut moins, des lumières
 * factices, noires, gardent les places. Pendant ce temps, la scène telle qu'elle
 * sera se prépare en arrière-plan, et on bascule quand tout est prêt.
 */

import * as THREE from 'three';

export type Lamp = THREE.PointLight | THREE.SpotLight | THREE.RectAreaLight;

/** Un shader de three.js ; `program` disparaît quand il est jeté. */
export interface Shader { isReady(): boolean; program?: unknown }

/**
 * Les shaders qui manquent encore. Un shader jeté en route (la maison vient de
 * changer) ne sera jamais prêt : l'attendre retardait les lampes, et la carte
 * graphique protestait à chaque question.
 */
export function pending(shaders: readonly Shader[]): { isReady(): boolean }[] {
  return shaders.filter((s) => s.program && !s.isReady()).map((s) => ({ isReady: () => !s.program || s.isReady() }));
}

export interface LampHost {
  /** Compile la scène telle qu'elle est à cet instant, et rend ce qui n'est pas encore prêt. */
  compile(): { isReady(): boolean }[];
  /** Ajoute ou retire une lumière factice. */
  add(light: THREE.Light): void;
  remove(light: THREE.Light): void;
  /** Les lampes à l'écran ont changé. */
  changed(): void;
  /** Rappelle un peu plus tard ; rend de quoi annuler. */
  later(f: () => void): () => void;
}

/** Cette matière est-elle éclairée ? Les autres se moquent du nombre de lampes. */
export function needsLights(m: THREE.Material): boolean {
  const k = m as THREE.Material & Record<string, boolean | undefined>;
  return !!(k.isMeshStandardMaterial || k.isMeshPhongMaterial || k.isMeshLambertMaterial || k.isMeshToonMaterial || k.isShadowMaterial
    || (k.isShaderMaterial && k.lights));
}

type Counts = Map<string, number>;

/** Ce qui distingue deux lumières pour un shader. */
const kind = (l: Lamp) => `${l.type}${l.castShadow ? '+' : ''}`;

const count = (list: Lamp[]): Counts => {
  const out: Counts = new Map();
  for (const l of list) out.set(kind(l), (out.get(kind(l)) ?? 0) + 1);
  return out;
};

const same = (a: Counts, b: Counts) => a.size === b.size && [...a].every(([k, n]) => b.get(k) === n);

/** Au-delà, la carte graphique ne dit plus rien d'utile : on bascule quand même. */
const PATIENCE = 250;

/** Une lumière noire : elle tient une place, elle n'éclaire rien. */
function blank(k: string): Lamp {
  const l = k.startsWith('Spot') ? new THREE.SpotLight(0, 0, 1) : k.startsWith('Rect') ? new THREE.RectAreaLight(0, 0, 0.1, 0.1) : new THREE.PointLight(0, 0, 1);
  if (k.endsWith('+') && !(l instanceof THREE.RectAreaLight)) {
    l.castShadow = true;
    l.shadow.autoUpdate = false;
    l.shadow.needsUpdate = false;
  }
  l.name = 'owlnest_lamp_blank';
  return l;
}

export class LampStage {
  private lamps: Lamp[] = [];
  /** Ce que les shaders à l'écran attendent. */
  private shown: Counts = new Map();
  private fill: Lamp[] = [];
  private cancel: (() => void) | null = null;
  private _hold = false;

  constructor(private host: LampHost) {}

  /**
   * Les lumières des lampes, de la plus à la moins importante. Celles qu'on
   * veut voir portent `userData.owlnestReal`.
   */
  update(lamps: Iterable<Lamp>) {
    this.lamps = [...lamps];
    this.place(this.shown);
    // Un chargement en demande plusieurs d'affilée : on prépare une fois, après.
    this.cancel?.();
    this.cancel = this.settled ? null : this.host.later(() => this.prepare());
  }

  /** Tant que la maison se construit, on prépare mais on ne bascule pas. */
  get hold() { return this._hold; }
  set hold(on: boolean) {
    if (on === this._hold) return;
    this._hold = on;
    if (!on) this.prepare();
  }

  /** Toutes les lampes voulues sont-elles à l'écran ? */
  get settled() { return same(this.shown, count(this.wanted())); }

  dispose() {
    this.cancel?.();
    this.cancel = null;
    for (const l of this.fill) this.host.remove(l);
    this.fill = [];
    this.lamps = [];
    this.shown = new Map();
  }

  private wanted() { return this.lamps.filter((l) => l.userData.owlnestReal); }

  /** Montre exactement ce nombre de lumières de chaque sorte, celles déjà visibles d'abord. */
  private place(counts: Counts) {
    for (const l of this.fill) this.host.remove(l);
    this.fill = [];
    const left = new Map(counts), want = this.wanted();
    const order = [...want.filter((l) => l.visible), ...want.filter((l) => !l.visible)];
    for (const l of this.lamps) l.visible = false;
    for (const l of order) {
      const k = kind(l), n = left.get(k) ?? 0;
      if (!n) continue;
      l.visible = true;
      left.set(k, n - 1);
    }
    for (const [k, n] of left) for (let i = 0; i < n; i++) {
      const l = blank(k);
      this.host.add(l);
      this.fill.push(l);
    }
  }

  private prepare() {
    this.cancel?.();
    this.cancel = null;
    const want = count(this.wanted());
    if (same(want, this.shown)) return;
    // La scène telle qu'elle sera, le temps de lancer la compilation.
    this.place(want);
    const waiting = this.host.compile();
    if (!waiting.length && !this._hold) {
      this.shown = want;
      this.host.changed();
      return;
    }
    this.place(this.shown);
    if (!waiting.length) return;
    let turns = 0;
    const poll = () => {
      this.cancel = null;
      if (waiting.some((p) => !p.isReady())) {
        if (++turns < PATIENCE) { this.cancel = this.host.later(poll); return; }
        waiting.length = 0;
        if (!this._hold) { this.place(want); this.shown = want; this.host.changed(); }
        return;
      }
      // Des meubles ont pu arriver entre-temps : on repasse, et on bascule s'il ne manque rien.
      if (!this._hold) this.prepare();
    };
    this.cancel = this.host.later(poll);
  }
}
