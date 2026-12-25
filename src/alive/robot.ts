/**
 * alive/robot.ts — le robot aspirateur ou la tondeuse, qui travaille à l'écran
 * quand le vrai travaille.
 *
 * Sa base est contre le mur le plus proche de sa pastille. Sa tournée est
 * vraisemblable (voir rounds.ts) ; la pièce est la vraie quand il la donne.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { add, dist, mul, norm, perp, pointInPolygon, sub, type Pt } from '../plan/geometry';
import type { PlanDoc } from '../plan/types';
import { planRooms } from '../plan/room-views';
import { normalizeName } from '../plan/rooms';
import { Ground } from '../walk/ground';
import { dockIn, along, MOWER, Tour, VACUUM, type Leg } from './rounds';
import type { LiveState } from './spots';

export interface RobotSpot { entity: string; floor: number; at: Pt; garden: boolean }

export type Duty = 'work' | 'home' | 'stay' | 'dock';
/** Ce qu'il fait, d'après son état. `null` : on n'en sait rien. */
export function dutyOf(state: string | undefined): Duty | null {
  if (!state || state === 'unavailable' || state === 'unknown') return null;
  if (state === 'cleaning' || state === 'mowing' || state === 'on') return 'work';
  if (state === 'returning') return 'home';
  return state === 'paused' || state === 'error' ? 'stay' : 'dock';
}

/** Les pièces du plan que nomment ces textes. */
export function roomsNamed(doc: PlanDoc, texts: readonly unknown[]): string[] {
  const words = texts.flatMap((x) => (Array.isArray(x) ? x : [x])).filter((x): x is string => typeof x === 'string' && x.length > 2).map((x) => ` ${normalizeName(x)} `);
  return planRooms(doc).filter((r) => { const n = normalizeName(r.name); return n.length > 1 && words.some((w) => w.trim() === n || w.includes(` ${n} `)); }).map((r) => r.id);
}

function tinted(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color), out = g.index ? g.toNonIndexed() : g, n = out.getAttribute('position').count, rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  out.deleteAttribute('uv');
  return out;
}

/** Tourné vers +z, posé au sol. */
function bodyShape(garden: boolean): THREE.BufferGeometry {
  if (garden) return mergeGeometries([
    tinted(new THREE.CylinderGeometry(0.3, 0.33, 0.14, 20).scale(0.82, 1, 1).translate(0, 0.15, 0), '#6b7683'),
    tinted(new THREE.SphereGeometry(0.29, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.76, 0.42, 0.94).translate(0, 0.21, 0), '#ffb14a'),
    tinted(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12).translate(0, 0.34, -0.03), '#454d57'),
    ...[-1, 1].map((s) => tinted(new THREE.CylinderGeometry(0.12, 0.12, 0.07, 14).rotateZ(Math.PI / 2).translate(s * 0.26, 0.12, -0.16), '#3c434c')),
  ])!;
  return mergeGeometries([
    tinted(new THREE.CylinderGeometry(0.172, 0.176, 0.062, 28).translate(0, 0.043, 0), '#66717e'),
    tinted(new THREE.CylinderGeometry(0.16, 0.17, 0.014, 28).translate(0, 0.081, 0), '#ffffff'),
    tinted(new THREE.CylinderGeometry(0.05, 0.053, 0.026, 18).translate(0, 0.1, -0.045), '#7d8896'),
    tinted(new THREE.BoxGeometry(0.075, 0.004, 0.02).translate(0, 0.089, 0.085), '#7d8896'),
  ])!;
}
const dockShape = (garden: boolean) => mergeGeometries(garden
  ? [tinted(new THREE.BoxGeometry(0.62, 0.03, 0.8).translate(0, 0.015, 0.1), '#6b7683'), tinted(new THREE.BoxGeometry(0.34, 0.34, 0.1).translate(0, 0.17, -0.28), '#7d8896')]
  : [tinted(new THREE.BoxGeometry(0.34, 0.012, 0.3).translate(0, 0.006, 0.02), '#66717e'), tinted(new THREE.BoxGeometry(0.3, 0.36, 0.12).translate(0, 0.18, -0.15), '#f6f8fa'), tinted(new THREE.BoxGeometry(0.24, 0.1, 0.012).translate(0, 0.11, -0.086), '#7d8896')])!;

const TRAIL = {
  vertex: 'attribute vec2 run; varying vec2 vRun; void main() { vRun = run; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  /** Derrière lui, le sol reste clair un moment : on voit ce qu'il vient de faire. */
  fragment: /* glsl */ `
uniform float uDone; uniform float uShow; uniform float uFade; uniform vec3 uInk; uniform float uLong;
varying vec2 vRun;
void main() {
  float back = uDone - vRun.x;
  if (back < 0.0) discard;
  float k = (uFade + 0.3 * exp(-back / uLong)) * smoothstep(0.0, 0.25, back) * (1.0 - smoothstep(0.72, 1.0, abs(vRun.y))) * uShow;
  gl_FragColor = vec4(uInk * k, k * 0.55);
}`,
};

/** Un ruban le long d'une étape. */
export function trailShape(leg: Leg, width: number, y: number): THREE.BufferGeometry | null {
  const { pts, at } = leg, pos: number[] = [], run: number[] = [], index: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const n = mul(perp(norm(sub(pts[i + 1], pts[i]))), width / 2), k = pos.length / 3;
    for (const [p, s] of [[pts[i], at[i]], [pts[i + 1], at[i + 1]]] as const) for (const side of [-1, 1]) { const q = add(p, mul(n, side)); pos.push(q.x, y, q.y); run.push(s, side); }
    index.push(k, k + 1, k + 3, k, k + 3, k + 2);
  }
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('run', new THREE.Float32BufferAttribute(run, 2));
  g.setIndex(index);
  return g;
}

/** Quand on revoit la journée en une minute, il file, mais on le suit encore des yeux. */
const HURRY = 14;

const LED = { work: '#38e1ff', home: '#ffb020', stay: '#ff4d4d', dock: '#5bd68a' };

export class Robot {
  readonly group = new THREE.Group();
  private readonly body: THREE.Group;
  private readonly led: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
  private readonly trailMat: THREE.ShaderMaterial;
  private trail: THREE.Mesh | null = null;
  private drawn: Leg | null = null;
  private tour: Tour | null = null;
  private duty: Duty = 'dock';
  private leg: Leg | null = null;
  private s = 0;
  private at: Pt;
  private yaw: number;
  private readonly rest: { at: Pt; front: Pt };
  private rooms = '';
  private known = false;
  private wait = 0;

  constructor(readonly spot: RobotSpot, private readonly doc: PlanDoc, y = 0) {
    const g = spot.garden, home = planRooms(doc).find((r) => pointInPolygon(spot.at, r.poly));
    this.rest = (!g && home && dockIn(new Ground(doc, { outside: false }), home.poly, spot.at)) || { at: spot.at, front: { x: 0, y: 1 } };
    this.at = this.rest.at;
    this.yaw = Math.atan2(this.rest.front.x, this.rest.front.y);
    this.body = new THREE.Group();
    const shell = new THREE.Mesh(bodyShape(g), this.solid);
    this.led = new THREE.Mesh(g ? new THREE.RingGeometry(0.07, 0.095, 20).rotateX(-Math.PI / 2).translate(0, 0.345, -0.03) : new THREE.RingGeometry(0.058, 0.074, 24).rotateX(-Math.PI / 2).translate(0, 0.0895, -0.045), new THREE.MeshBasicMaterial({ color: LED.dock, toneMapped: false }));
    this.body.add(shell, this.led);
    const base = new THREE.Mesh(dockShape(g), this.solid);
    base.position.set(this.rest.at.x, 0, this.rest.at.y);
    base.rotation.y = this.yaw;
    this.trailMat = new THREE.ShaderMaterial({
      uniforms: { uDone: { value: 0 }, uShow: { value: 0 }, uLong: { value: g ? 25 : 7 }, uFade: { value: g ? 0.16 : 0.1 }, uInk: { value: new THREE.Color(g ? '#d9f59a' : '#bfeaff') } },
      vertexShader: TRAIL.vertex, fragmentShader: TRAIL.fragment, transparent: true, premultipliedAlpha: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    });
    this.group.add(base, this.body);
    this.group.position.y = y;
    this.group.name = 'owlnest_robot';
    this.group.userData.owlnestLive = this.group.userData.owlnestHelper = true;
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.raycast = () => {}; m.receiveShadow = true; });
    this.place();
  }

  private place() {
    this.body.position.set(this.at.x, 0, this.at.y);
    this.body.rotation.y = this.yaw;
  }

  private get machine() { return this.spot.garden ? MOWER : VACUUM; }

  /** Prend l'état du vrai. `texts` : ce qui dit dans quelle pièce il est. Vrai s'il faut redessiner. */
  apply(state: LiveState | undefined, texts: readonly unknown[] = [], now = Date.now()): boolean {
    const duty = dutyOf(state?.state) ?? this.duty, rooms = this.spot.garden || duty !== 'work' ? [] : roomsNamed(this.doc, texts), key = rooms.join();
    const first = !this.known && !!state;
    if (first) this.known = true;
    if (!first && duty === this.duty && (duty !== 'work' || key === this.rooms)) return false;
    const was = this.duty;
    this.duty = duty;
    this.led.material.color.set(LED[duty]);
    if (duty === 'work') {
      // Il reprend où il s'était arrêté, sauf si on l'envoie ailleurs.
      if (was !== 'stay' || key !== this.rooms || !this.tour) {
        this.tour ??= new Tour(this.doc, this.machine, this.rest.at, this.spot.garden);
        this.tour.go(rooms.length ? rooms : undefined, this.at);
        const since = Date.parse(String((state as { last_changed?: string } | undefined)?.last_changed ?? ''));
        if (first && Number.isFinite(since)) { this.tour.seek(Math.max(0, (now - since) / 1000)); this.at = this.tour.here().p; }
      }
      this.rooms = key;
      this.leg = null;
    } else if (duty !== 'stay') {
      if (first || dist(this.at, this.rest.at) < 0.02) { this.at = this.rest.at; this.yaw = Math.atan2(this.rest.front.x, this.rest.front.y); this.leg = null; }
      else if (!this.leg) { this.tour ??= new Tour(this.doc, this.machine, this.rest.at, this.spot.garden); this.leg = this.tour.home(this.at); this.s = 0; }
    }
    this.place();
    return true;
  }

  /** Il connaît cette maison, telle qu'elle est dessinée. */
  of(doc: PlanDoc): boolean { return doc === this.doc; }

  /** À quelle distance ce rayon le touche, où qu'il soit. */
  under(from: THREE.Vector3, dir: THREE.Vector3): number | null {
    const r = this.spot.garden ? 0.42 : 0.26, c = new THREE.Vector3(this.at.x, this.spot.garden ? 0.18 : 0.06, this.at.y).sub(from), t = c.dot(dir);
    return t > 0 && c.lengthSq() - t * t < r * r ? t : null;
  }

  get moving(): boolean { return this.duty === 'work' || !!this.leg || this.trailMat.uniforms.uShow.value > 0; }

  /** Avance. `real` : le temps du robot par seconde d'écran (on revoit la journée en accéléré). `every` : le rythme des autres appareils ; 0, une petite tablette le montre sans l'animer. */
  step(dt: number, real: number, every: number): boolean {
    if (!this.moving) return false;
    this.wait += dt;
    // Vingt images par seconde suffisent à un robot qui avance de vingt-quatre centimètres par seconde.
    if (this.wait < (every ? every / 2 : 2)) return false;
    const dts = this.wait, rate = Math.min(real, HURRY);
    this.wait = 0;
    let dir: Pt | null = null;
    if (this.duty === 'work' && this.tour) {
      this.tour.step(dts * rate);
      const h = this.tour.here();
      this.at = h.p;
      dir = h.dir;
      if (this.tour.leg !== this.drawn) this.draw(this.tour.leg);
      this.trailMat.uniforms.uDone.value = this.tour.s;
    } else if (this.leg) {
      // Le vrai est déjà rentré : le nôtre se dépêche.
      this.s += dts * Math.max(this.duty === 'dock' ? 2.4 : this.machine.speed * 1.4, this.machine.speed * rate);
      const h = along(this.leg, this.s);
      this.at = h.p;
      dir = h.dir;
      if (this.s >= this.leg.length) { this.leg = null; this.at = this.rest.at; this.yaw = Math.atan2(this.rest.front.x, this.rest.front.y); dir = null; }
    }
    const show = this.trailMat.uniforms.uShow, goal = this.duty === 'work' || this.duty === 'stay' ? 1 : 0;
    show.value = goal ? Math.min(1, show.value + dts) : Math.max(0, show.value - dts / 4);
    if (!show.value) this.draw(null);
    if (dir) {
      const want = Math.atan2(dir.x, dir.y), gap = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)), turn = dts * 5 * Math.max(1, rate);
      this.yaw += Math.abs(gap) < turn ? gap : Math.sign(gap) * turn;
    }
    this.place();
    return true;
  }

  private draw(leg: Leg | null) {
    if (leg === this.drawn) return;
    this.trail?.removeFromParent();
    this.trail?.geometry.dispose();
    this.trail = null;
    this.drawn = leg;
    const geo = leg && trailShape(leg, this.machine.lane * 0.92, this.spot.garden ? 0.03 : 0.05);
    if (!geo) return;
    this.trail = new THREE.Mesh(geo, this.trailMat);
    this.trail.raycast = () => {};
    this.trail.layers.mask = this.group.layers.mask;
    this.group.add(this.trail);
  }

  dispose() {
    this.draw(null);
    this.group.removeFromParent();
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.solid.dispose();
    this.led.material.dispose();
    this.trailMat.dispose();
  }
}
