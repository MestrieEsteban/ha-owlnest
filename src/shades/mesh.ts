/**
 * shades/mesh.ts — les volets, stores et rideaux en 3D.
 *
 * Tous ceux d'un étage tiennent dans une seule maille : un appel de dessin,
 * quel que soit le nombre de fenêtres. Chaque sommet connaît sa place fermée et
 * le chemin jusqu'à sa place ouverte ; une petite texture dit, volet par volet,
 * où l'on en est. Bouger un volet ne recalcule donc aucune géométrie.
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { PLAN_COLORS } from '../plan/types';
import { heightOf } from '../plan/graph';
import { facadesOf, type Facade, type ShadeSpot } from './spots';

/** Nombre de volets suivis (taille de la texture). */
export const MOST = 256;
/** Largeur du cadre d'une fenêtre (voir plan/build.ts) : ses montants servent de coulisses. */
const FRAME = 0.05;
/** Hauteur du coffre d'un volet roulant, et de sa lame finale. */
const CASE = 0.15, BAR = 0.05;
const CANVAS = '#efe9dd', ROD = '#8d9299', STRIPES = ['#f3efe6', '#c8803f'];

type V3 = readonly [number, number, number];
const STILL: V3 = [0, 0, 0];

/** Une maille en train de se tisser. Les coordonnées se donnent devant la fenêtre : le long du mur, la hauteur, vers dehors. */
class Weave {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly fold: number[] = [];
  private readonly col: number[] = [];
  private readonly code: number[] = [];
  private readonly index: number[] = [];
  private readonly c = new THREE.Color();
  private f!: Facade;
  private slot = 0;
  private wall = 0;

  at(f: Facade, slot: number, wall: number) { this.f = f; this.slot = slot; this.wall = wall; }
  get empty() { return !this.index.length; }

  private turn(v: V3): number[] {
    const { dir, out } = this.f;
    return [dir.x * v[0] + out.x * v[2], v[1], dir.y * v[0] + out.y * v[2]];
  }

  /** `fold` : le chemin de la place fermée à la place ouverte. `slats` : le bas des lames et leur course ; du tissu : −1. */
  point(p: V3, n: V3, color: string, fold: V3 = STILL, slats: readonly [number, number] = [0, 0]): number {
    const q = this.turn(p), m = this.f.mid;
    this.pos.push(m.x + q[0], q[1], m.y + q[2]);
    this.nor.push(...this.turn(n));
    this.fold.push(...this.turn(fold));
    this.c.set(color);
    this.col.push(this.c.r, this.c.g, this.c.b);
    this.code.push(this.slot, this.wall, ...slats);
    return this.pos.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number) { this.index.push(a, b, c, a, c, d); }

  box(u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, color: string, fold: V3 = STILL) {
    const side = (n: V3, ps: V3[]) => { const [a, b, c, d] = ps.map((p) => this.point(p, n, color, fold)); this.quad(a, b, c, d); };
    side([0, 0, 1], [[u0, y0, d1], [u1, y0, d1], [u1, y1, d1], [u0, y1, d1]]);
    side([0, 0, -1], [[u0, y0, d0], [u0, y1, d0], [u1, y1, d0], [u1, y0, d0]]);
    side([0, 1, 0], [[u0, y1, d0], [u0, y1, d1], [u1, y1, d1], [u1, y1, d0]]);
    side([0, -1, 0], [[u0, y0, d0], [u1, y0, d0], [u1, y0, d1], [u0, y0, d1]]);
    side([1, 0, 0], [[u1, y0, d0], [u1, y1, d0], [u1, y1, d1], [u1, y0, d1]]);
    side([-1, 0, 0], [[u0, y0, d0], [u0, y0, d1], [u0, y1, d1], [u0, y1, d0]]);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('owlFold', new THREE.Float32BufferAttribute(this.fold, 3));
    g.setAttribute('owlShade', new THREE.Float32BufferAttribute(this.code, 4));
    g.setIndex(this.index);
    return g;
  }
}

const CLOTH: readonly [number, number] = [0, -1];

/** Une toile ou des lames qui descendent d'un coffre, avec leur barre du bas. */
function drop(w: Weave, half: number, bottom: number, top: number, d: number, color: string, bar: string, slats: boolean) {
  const run = Math.max(0.05, top - bottom - BAR), up: V3 = [0, run, 0], rows = slats ? [bottom, run] as const : CLOTH;
  const a = w.point([-half, bottom, d], [0, 0, 1], color, up, rows), b = w.point([half, bottom, d], [0, 0, 1], color, up, rows);
  const c = w.point([half, top, d], [0, 0, 1], color, STILL, rows), e = w.point([-half, top, d], [0, 0, 1], color, STILL, rows);
  w.quad(a, b, c, e);
  w.box(-half, half, bottom, bottom + BAR, d - 0.012, d + 0.012, bar, up);
}

/** Le volet roulant : son coffre sous le linteau, ses coulisses, ses lames. */
function shutter(w: Weave, f: Facade) {
  const { o, half } = f, wide = o.width / 2, top = o.sill + o.height, tone = new THREE.Color(o.kind === 'door' ? PLAN_COLORS.frame : o.color ?? PLAN_COLORS.frame);
  const color = `#${tone.multiplyScalar(0.92).getHexString()}`, line = `#${tone.multiplyScalar(0.86).getHexString()}`;
  w.box(-wide, wide, top - CASE, top + 0.015, half - 0.02, half + 0.055, color);
  for (const s of [-1, 1]) w.box(...(s < 0 ? [-wide, -wide + FRAME - 0.008] : [wide - FRAME + 0.008, wide]) as [number, number], o.sill, top - CASE, half - 0.01, half + 0.024, color);
  drop(w, wide - FRAME + 0.01, o.sill + 0.012, top - CASE + 0.01, half + 0.004, color, line, true);
}

/** Le store, dans la pièce, devant la fenêtre. */
function blind(w: Weave, f: Facade, slats: boolean) {
  const { o, half } = f, wide = o.width / 2 + 0.02, top = o.sill + o.height + 0.04, d = -(half + 0.035);
  w.box(-wide, wide, top, top + 0.06, d - 0.025, -half, slats ? '#d9dadb' : CANVAS);
  drop(w, wide - 0.01, Math.max(0.02, o.sill - 0.04), top + 0.01, d, slats ? '#eceded' : CANVAS, slats ? '#cfd1d3' : '#cfc7b8', slats);
}

/** Les rideaux : une tringle, et deux pans qui se rassemblent sur les côtés. */
function curtain(w: Weave, f: Facade, wallTop: number) {
  const { o, half } = f, d = -(half + 0.08), top = Math.min(o.sill + o.height + 0.14, wallTop - 0.05), low = o.sill < 0.6 ? 0.03 : o.sill - 0.18;
  // La tringle s'arrête avant l'angle de la pièce.
  const side = (room: number) => Math.min(o.width / 2 + 0.24, Math.max(o.width / 2 + 0.02, room - 0.16)), left = side(f.before), right = side(f.after);
  w.box(-left - 0.04, right + 0.04, top, top + 0.028, d - 0.014, d + 0.014, ROD);
  for (const [edge, s] of [[left, -1], [right, 1]] as const) {
    const waves = Math.max(4, Math.round(edge / 0.13)), steps = waves * 6, rows: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const k = i / steps, swell = Math.sin(k * waves * Math.PI * 2), u = s * edge * (1 - k), open = s * (edge - edge * 0.24 * k);
      const fold: V3 = [open - u, 0, swell * 0.014], p = (y: number, more: number): V3 => [u, y, d + swell * 0.032 * more];
      // Le creux d'un pli est plus sombre que sa crête, vue de la pièce.
      const linen = `#${new THREE.Color('#e8dfd0').multiplyScalar(0.8 - 0.2 * swell).getHexString()}`;
      rows.push([w.point(p(low, 1.35), [0, 0, 1], linen, fold, CLOTH), w.point(p(top, 0.8), [0, 0, 1], linen, fold, CLOTH)]);
    }
    for (let i = 0; i < steps; i++) w.quad(rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1]);
  }
}

/** Le store banne : une toile rayée qui s'avance au-dessus de la baie. */
function awning(w: Weave, f: Facade, wallTop: number) {
  const { o, half } = f, wide = o.width / 2 + 0.2, top = Math.min(o.sill + o.height + 0.2, wallTop - 0.02), reach = Math.min(1.7, Math.max(0.9, o.height * 0.75));
  w.box(-wide - 0.03, wide + 0.03, top - 0.13, top, half, half + 0.13, '#e2e3e4');
  const stripes = Math.max(5, Math.round((wide * 2) / 0.22) | 1), one = (wide * 2) / stripes, slope = reach * 0.34;
  const y0 = top - 0.05, y1 = y0 - slope, d0 = half + 0.1, d1 = half + reach, back: V3 = [0, y0 - 0.02 - y1, d0 + 0.05 - d1];
  for (let i = 0; i < stripes; i++) {
    const u = -wide + i * one, color = STRIPES[i % 2], n: V3 = [0, 0.94, 0.34];
    const a = w.point([u, y0, d0], n, color), b = w.point([u + one, y0, d0], n, color), c = w.point([u + one, y1, d1], n, color, back), e = w.point([u, y1, d1], n, color, back);
    w.quad(a, b, c, e);
    // Le lambrequin.
    const p = (x: number, y: number) => w.point([x, y, d1], [0, 0, 1], color, back);
    w.quad(p(u, y1 - 0.17), p(u + one, y1 - 0.17), p(u + one, y1), p(u, y1));
  }
}

/** Les habillages d'un niveau, en une maille. `slotOf` : la place de chacun dans la texture ; `cut` : cet étage suit la vue des murs. */
export function shadesGeometry(doc: PlanDoc, spots: readonly ShadeSpot[], slotOf: (s: ShadeSpot) => number, cut: boolean): THREE.BufferGeometry | null {
  const w = new Weave(), walls = new Map(facadesOf(doc).map((f) => [f.o.id, f]));
  for (const s of spots) {
    const f = walls.get(s.opening);
    if (!f) continue;
    const top = heightOf(doc, doc.walls[f.wall]);
    w.at(f, slotOf(s), cut ? f.wall + 1 : 0);
    if (s.kind === 'shutter') shutter(w, f);
    else if (s.kind === 'curtain') curtain(w, f, top);
    else if (s.kind === 'awning') awning(w, f, top);
    else blind(w, f, s.kind === 'blind');
  }
  return w.empty ? null : w.geometry();
}

export interface LowUniforms { owlnestLowTex: { value: THREE.Texture }; owlnestCut: { value: number }; owlnestGhost: { value: number } }

/** `cover` : par volet, de combien il est fermé (r), et si une lampe est allumée derrière, la nuit (g). `day` : la clarté du dehors. */
export interface ShadeUniforms { cover: { value: THREE.Texture }; day: { value: number } }

/** Pose chaque sommet à sa place du moment, et coupe avec le mur. */
function bend(shader: THREE.WebGLProgramParametersWithUniforms, at: ShadeUniforms, low: LowUniforms, seen: boolean) {
  Object.assign(shader.uniforms, low, { owlCover: at.cover, owlDay: at.day });
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 owlFold;
attribute vec4 owlShade;
uniform sampler2D owlCover;
uniform sampler2D owlnestLowTex;
varying float vOwlRow;
varying float vOwlGlow;
varying float vOwlLow;
varying float vOwlY;`).replace('#include <begin_vertex>', `#include <begin_vertex>
vec2 owlState = texelFetch(owlCover, ivec2(int(owlShade.x + 0.5), 0), 0).rg;
transformed += owlFold * (1.0 - owlState.r);
vOwlRow = owlShade.w > 0.0 ? transformed.y - owlShade.z - owlShade.w * (1.0 - owlState.r) : owlShade.w < 0.0 ? -2.0 : -1.0;
vOwlGlow = owlState.g;
vOwlLow = owlShade.y > 0.5 ? texelFetch(owlnestLowTex, ivec2(int(owlShade.y + 0.5) - 1, 0), 0).r : 0.0;
vOwlY = transformed.y;`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
uniform float owlnestCut;
uniform float owlnestGhost;
uniform float owlDay;
varying float vOwlRow;
varying float vOwlGlow;
varying float vOwlLow;
varying float vOwlY;
// Les lames, bombées, avec leur joint sombre. x : hors du joint ; y : le haut de la lame.
vec2 owlSlat(float at, float soft) {
  float y = fract(at);
  return vec2(smoothstep(0.0, 0.14 + soft, y) * (1.0 - 0.5 * smoothstep(0.95 - soft, 1.0, y)), y);
}`).replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (owlnestGhost < 0.5 && vOwlLow > 0.5 && vOwlY > owlnestCut) discard;`);
  if (!seen) return;
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
float owlAt = vOwlRow / 0.055, owlSoft = max(fwidth(owlAt), 1e-4);
vec3 owlLight = vec3(0.0);
if (vOwlRow >= 0.0) {
  // De loin, moins de lames et plus larges, plutôt qu'une teinte unie : on voit d'un coup d'oeil que c'est fermé.
  float owlFar = max(0.0, log2(owlSoft * 4.0)), owlBig = exp2(floor(owlFar));
  vec2 owlSlats = mix(owlSlat(owlAt / owlBig, owlSoft / owlBig), owlSlat(owlAt / owlBig * 0.5, owlSoft / owlBig * 0.5), fract(owlFar));
  diffuseColor.rgb *= mix(0.55, 1.0, owlSlats.x) * (0.86 + 0.16 * owlSlats.y);
  // La nuit, la lumière de la pièce filtre entre les lames.
  owlLight = vec3(1.0, 0.62, 0.3) * vOwlGlow * (1.0 - owlSlats.x) * 1.5;
} else if (vOwlRow < -1.5) {
  // Un tissu laisse passer le jour, et le soir la lampe.
  owlLight = diffuseColor.rgb * (owlDay * 0.24 + vec3(1.0, 0.7, 0.42) * vOwlGlow * 0.5);
}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += owlLight;`);
}

export interface ShadeMaterials { main: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial; distance: THREE.MeshDistanceMaterial }

export function shadeMaterials(at: ShadeUniforms, low: LowUniforms): ShadeMaterials {
  const main = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), distance = new THREE.MeshDistanceMaterial({ side: THREE.DoubleSide });
  for (const [m, name, seen] of [[main, 'main', true], [depth, 'depth', false], [distance, 'distance', false]] as const) {
    m.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => bend(shader, at, low, seen);
    m.customProgramCacheKey = () => `owlnest-shades-${name}`;
  }
  return { main, depth, distance };
}
