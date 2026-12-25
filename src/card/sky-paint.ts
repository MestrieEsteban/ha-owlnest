/**
 * sky-paint.ts — un ciel stylisé, à la place du dégradé physique.
 *
 * Le ciel de three.js (diffusion atmosphérique) est juste mais nu, et long à
 * calculer. Ici : un dégradé de quatre couleurs, le soleil et la lune à leur
 * vraie place, des étoiles, des nuages à facettes comme les arbres du jardin.
 *
 * Trois palettes, jour, crépuscule et nuit, qui se fondent l'une dans l'autre
 * avec la hauteur du soleil. Aucun fichier à télécharger, aucune image gardée
 * en mémoire : tout tient dans un petit shader.
 */

import * as THREE from 'three';
import { ease } from './daylight';

/** Le réglage : `auto` suit la météo, `simple` est le dégradé physique d'origine (pas peint). */
export type SkyStyle = 'auto' | 'clear' | 'clouds' | 'studio' | 'simple';
/** Ce qu'on peint. */
export type SkyLook = 'clear' | 'clouds' | 'overcast' | 'studio';

/**
 * Le ciel à peindre pour ce réglage et cette météo de Home Assistant. En
 * automatique : dégagé par beau temps, quelques nuages par temps variable (ou
 * sans météo connue), couvert dès qu'il pleut, neige ou qu'il y a du brouillard.
 */
export function skyLook(style: Exclude<SkyStyle, 'simple'>, weather: string): SkyLook {
  if (style !== 'auto') return style;
  if (weather === 'sunny' || weather === 'clear-night') return 'clear';
  if (!weather || weather === 'partlycloudy' || weather === 'windy' || weather === 'windy-variant') return 'clouds';
  return 'overcast';
}
type SkyPhase = 'day' | 'dusk' | 'night';

/** Du zénith à l'horizon, puis sous l'horizon (là où le sol ne couvre pas). */
interface Palette { top: string; mid: string; low: string; under: string }
const PALETTE: Record<SkyPhase, Palette> = {
  day: { top: '#1c58b8', mid: '#4d92e2', low: '#b4d6f3', under: '#9fb4c4' },
  dusk: { top: '#27406e', mid: '#8a78a8', low: '#f4b183', under: '#6a5a66' },
  night: { top: '#050912', mid: '#0b1630', low: '#1a2744', under: '#0a101c' },
};
/** Ciel couvert : des gris, sans étoiles. */
const OVERCAST: Record<SkyPhase, Palette> = {
  day: { top: '#76808d', mid: '#9ca6b2', low: '#c6ccd3', under: '#8e959c' },
  dusk: { top: '#383d4c', mid: '#655f6c', low: '#a48d84', under: '#57505a' },
  night: { top: '#090c13', mid: '#111620', low: '#1b212d', under: '#0a0d14' },
};
const STUDIO: Palette = { top: '#0d1320', mid: '#17203a', low: '#26324a', under: '#0b1018' };

/** Le dôme descend de 10° sous l'horizon : le sol ou la brume couvrent le raccord. */
const BELOW = 10;
const SPAN = 90 + BELOW;

/** Un hasard reproductible : le même ciel à chaque chargement. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ce que l'heure prend à chaque palette, d'après la hauteur du soleil en degrés. La somme fait 1. */
export function skyMix(elevation: number): Record<SkyPhase, number> {
  const night = 1 - ease(-10, -3, elevation), day = ease(3, 12, elevation);
  return { day, dusk: 1 - night - day, night };
}

/** Un mélange de couleurs écrites comme on les voit : il se fait sur ces valeurs-là, comme sur une palette de peintre. */
function mixed(inks: Record<SkyPhase, string | number>, mix: Record<SkyPhase, number>): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0], c = new THREE.Color();
  for (const k of ['day', 'dusk', 'night'] as const) {
    if (!mix[k]) continue;
    c.set(inks[k]).convertLinearToSRGB();
    out[0] += c.r * mix[k]; out[1] += c.g * mix[k]; out[2] += c.b * mix[k];
  }
  return out;
}
const ink = (style: SkyLook, part: keyof Palette, mix: Record<SkyPhase, number>) => {
  const of = style === 'overcast' ? OVERCAST : PALETTE;
  return style === 'studio' ? mixed({ day: STUDIO[part], dusk: STUDIO[part], night: STUDIO[part] }, mix) : mixed({ day: of.day[part], dusk: of.dusk[part], night: of.night[part] }, mix);
};
const seen = (c: [number, number, number]) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);

/** La couleur de la brume : celle de l'horizon, pour que le sol lointain s'y fonde. */
export function skyHorizon(style: SkyLook, elevation: number, exposure = 1.4): THREE.Color {
  const mix = skyMix(elevation), shown = seen(ink(style, 'low', mix));
  // Au crépuscule, l'horizon flambe mais le sol est déjà dans l'ombre : une brume bleutée, sinon l'herbe vire au brun.
  if (style !== 'studio') shown.lerp(seen(ink(style, 'mid', mix)), 0.7 * mix.dusk);
  return untoned(shown, exposure);
}

/** Le rendu ACES de three.js, tel qu'il l'applique à tout ce qui n'est pas le ciel. */
function aces(r: number, g: number, b: number, exposure: number): [number, number, number] {
  const k = exposure / 0.6;
  r *= k; g *= k; b *= k;
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const x = fit(0.59719 * r + 0.35458 * g + 0.04823 * b);
  const y = fit(0.076 * r + 0.90834 * g + 0.01566 * b);
  const z = fit(0.0284 * r + 0.13383 * g + 0.83777 * b);
  const sat = (v: number) => Math.min(1, Math.max(0, v));
  return [sat(1.60475 * x - 0.53108 * y - 0.07367 * z), sat(-0.10208 * x + 1.10813 * y - 0.00605 * z), sat(-0.00327 * x - 0.07276 * y + 1.07602 * z)];
}

/**
 * La couleur à donner à la brume pour qu'elle s'affiche exactement comme
 * `shown`. Le ciel est dessiné tel que peint, mais la brume (donc le sol au
 * loin) passe par l'exposition et le rendu ACES : sans cette correction les
 * deux ne se rejoignent pas, et on voit une coupure nette à l'horizon, surtout
 * la nuit. Le rendu n'a pas d'inverse simple : on l'approche en quelques pas.
 */
export function untoned(shown: THREE.Color, exposure: number): THREE.Color {
  const want = [shown.r, shown.g, shown.b];
  const x = [...want];
  for (let i = 0; i < 40; i++) {
    const got = aces(x[0], x[1], x[2], exposure);
    for (let c = 0; c < 3; c++) x[c] = Math.max(0, x[c] * ((want[c] + 1e-4) / (got[c] + 1e-4)));
  }
  // Une teinte claire ou vive demande des valeurs très fortes : mêlées au sol à
  // mi-distance, elles donnent une bande criarde (bleu de jour, orange au couchant). On glisse alors vers une simple atténuation.
  return new THREE.Color().setRGB(x[0], x[1], x[2]).lerp(shown.clone().multiplyScalar(0.6), ease(0.15, 0.6, Math.max(x[0], x[1], x[2])));
}

/** La couleur sous l'horizon, là où ni sol ni brume ne couvrent. */
export const skyUnder = (style: SkyLook, elevation: number): THREE.Color => seen(ink(style, 'under', skyMix(elevation)));

// ── Le dôme ─────────────────────────────────────────────────────────────────

/** Le ciel à un moment donné. */
export interface SkyMoment {
  look: SkyLook;
  /** Hauteur du soleil, en degrés. */
  elevation: number;
  /** Vers le soleil et vers la lune, dans la scène. */
  sun: THREE.Vector3;
  moon: THREE.Vector3 | null;
}

const DOME_VERTEX = /* glsl */ `
varying float vDown;
varying vec3 vDir;
void main() {
  vDir = position;
  vDown = (1.0 - uv.y) * ${(SPAN / 90).toFixed(4)};
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Les couleurs se mélangent telles qu'on les voit, puis repassent en lumière à la fin. */
const DOME_FRAGMENT = /* glsl */ `
uniform vec3 uTop, uMid, uLow, uUnder;
uniform vec3 uSun, uSunInk;
uniform float uDisc, uGlow;
uniform vec3 uMoon, uMoonRight, uMoonUp, uMoonSun;
uniform float uMoonShow;
varying float vDown;
varying vec3 vDir;

float spot(vec2 p, vec2 at, float r) { return 1.0 - smoothstep(r * 0.4, r, distance(p, at)); }

void main() {
  vec3 c = vDown < 0.6 ? mix(uTop, uMid, vDown / 0.6)
         : vDown < 1.0 ? mix(uMid, uLow, (vDown - 0.6) / 0.4)
         : mix(uLow, uUnder, min(1.0, (vDown - 1.0) / ${((BELOW / 90) * 0.6).toFixed(4)}));
  vec3 dir = normalize(vDir);
  float above = 1.0 - smoothstep(1.0, 1.004, vDown);

  float s = max(0.0, dot(dir, uSun));
  float halo = (0.30 * pow(s, 5.0) + 0.32 * pow(s, 40.0) + 0.3 * pow(s, 420.0)) * uGlow;
  c = 1.0 - (1.0 - c) * (1.0 - uSunInk * halo * mix(0.35, 1.0, above));
  c = mix(c, mix(uSunInk, vec3(1.0, 0.99, 0.94), 0.55), smoothstep(0.99955, 0.99972, s) * uDisc * above);

  // La lune : une boule éclairée par le vrai soleil, donc avec sa vraie phase.
  float m = dot(dir, uMoon);
  if (uMoonShow > 0.0 && m > 0.995) {
    c = 1.0 - (1.0 - c) * (1.0 - vec3(0.55, 0.62, 0.78) * smoothstep(0.995, 1.0, m) * 0.3 * uMoonShow * above);
    vec2 p = vec2(dot(dir, uMoonRight), dot(dir, uMoonUp)) / 0.026;
    float r2 = dot(p, p);
    if (r2 < 1.0) {
      float lit = smoothstep(-0.06, 0.16, dot(vec3(p, sqrt(1.0 - r2)), uMoonSun));
      float sea = 1.0 - 0.17 * max(spot(p, vec2(-0.32, 0.28), 0.5), max(spot(p, vec2(0.3, 0.12), 0.38), spot(p, vec2(-0.12, -0.42), 0.32)));
      c = mix(c, vec3(0.97, 0.96, 0.90) * sea, lit * uMoonShow * above * (1.0 - smoothstep(0.86, 1.0, r2)));
    }
  }

  // Un soupçon de grain : sans lui, un ciel de nuit se découpe en bandes.
  c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  c = clamp(c, 0.0, 1.0);
  gl_FragColor = vec4(mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)), 1.0);
  #include <colorspace_fragment>
}`;

/** Le ciel suit la caméra : il est « à l'infini », rien ne le rapproche. */
function followsCamera(mesh: THREE.Object3D, order: number) {
  mesh.userData.owlnestHelper = true;
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.raycast = () => {};
  mesh.onBeforeRender = (_r, _s, camera) => {
    const cam = camera as THREE.PerspectiveCamera;
    const r = (cam.near + cam.far) / 2;
    mesh.matrixWorld.makeScale(r, r, r).copyPosition(cam.matrixWorld);
  };
}

/**
 * Le dôme du ciel : une demi-sphère vue de l'intérieur, centrée sur la caméra
 * à chaque image. Dessinée en premier, sans profondeur ni brume, et sans
 * passer par l'exposition du rendu : les couleurs sont celles des palettes.
 */
export class SkyDome {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;

  constructor() {
    const geo = new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, THREE.MathUtils.degToRad(SPAN));
    const v = () => ({ value: new THREE.Vector3() }), n = () => ({ value: 0 });
    const mat = new THREE.ShaderMaterial({
      vertexShader: DOME_VERTEX, fragmentShader: DOME_FRAGMENT,
      uniforms: { uTop: v(), uMid: v(), uLow: v(), uUnder: v(), uSun: v(), uSunInk: v(), uDisc: n(), uGlow: n(), uMoon: v(), uMoonRight: v(), uMoonUp: v(), uMoonSun: v(), uMoonShow: n() },
      side: THREE.BackSide, fog: false, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'owlnest_sky';
    followsCamera(this.mesh, -1000);
  }

  set({ look, elevation, sun, moon }: SkyMoment) {
    const u = this.mesh.material.uniforms, mix = skyMix(elevation);
    for (const [name, part] of [['uTop', 'top'], ['uMid', 'mid'], ['uLow', 'low'], ['uUnder', 'under']] as const) u[name].value.set(...ink(look, part, mix));
    const open = look === 'clear' ? 1 : look === 'clouds' ? 0.9 : look === 'overcast' ? 0.25 : 0;
    u.uSun.value.copy(sun);
    // Bas, il rougit ; haut, il est presque blanc et son halo se resserre.
    u.uSunInk.value.set(1, THREE.MathUtils.lerp(0.62, 0.95, ease(0, 25, elevation)), THREE.MathUtils.lerp(0.3, 0.82, ease(0, 30, elevation)));
    u.uGlow.value = open * ease(-9, 1, elevation) * THREE.MathUtils.lerp(1, 0.6, ease(8, 35, elevation));
    u.uDisc.value = look === 'overcast' ? 0 : Math.min(1, open * 1.2) * ease(-2, -0.5, elevation);

    u.uMoonShow.value = moon && moon.y > -0.03 && look !== 'overcast' && look !== 'studio' ? mix.night + 0.85 * mix.dusk + 0.4 * mix.day : 0;
    if (moon) {
      const right = new THREE.Vector3(0, 1, 0).cross(moon).normalize().negate(), up = moon.clone().cross(right).negate();
      u.uMoon.value.copy(moon);
      u.uMoonRight.value.copy(right);
      u.uMoonUp.value.copy(up);
      // Vers nous, c'est l'opposé de sa direction.
      u.uMoonSun.value.set(sun.dot(right), sun.dot(up), -sun.dot(moon)).normalize();
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// ── Étoiles ─────────────────────────────────────────────────────────────────

const STARS = 1300;

/** Des étoiles, plus rares vers l'horizon où l'air est épais. Un appel de dessin, et seulement la nuit. */
export class SkyStars {
  readonly mesh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const rand = rng(37), at = new Float32Array(STARS * 3), look = new Float32Array(STARS * 2);
    for (let i = 0; i < STARS; i++) {
      const down = Math.pow(rand(), 1.4) * 0.98, turn = rand() * Math.PI * 2, polar = down * (Math.PI / 2);
      at.set([Math.sin(polar) * Math.cos(turn), Math.cos(polar), Math.sin(polar) * Math.sin(turn)], i * 3);
      look.set([rand() < 0.06 ? 3.4 : 1.5 + rand() * 1.1, (0.25 + rand() * 0.75) * (1 - 0.65 * down)], i * 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(at, 3));
    geo.setAttribute('aStar', new THREE.BufferAttribute(look, 2));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uShow: { value: 0 }, uPixel: { value: 1 }, uMoon: { value: new THREE.Vector3() } },
      vertexShader: /* glsl */ `
attribute vec2 aStar;
uniform float uShow, uPixel;
uniform vec3 uMoon;
varying float vInk;
void main() {
  // Rien ne brille devant la lune.
  vInk = aStar.y * uShow * (1.0 - smoothstep(0.9990, 0.9996, dot(position, uMoon)));
  gl_PointSize = aStar.x * uPixel;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
      fragmentShader: /* glsl */ `
varying float vInk;
void main() {
  gl_FragColor = vec4(vec3(0.94, 0.96, 1.0), vInk * (1.0 - smoothstep(0.25, 0.5, distance(gl_PointCoord, vec2(0.5)))));
}`,
      transparent: true, fog: false, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.mesh = new THREE.Points(geo, mat);
    this.mesh.name = 'owlnest_stars';
    this.mesh.visible = false;
    followsCamera(this.mesh, -999.5);
    const follow = this.mesh.onBeforeRender;
    this.mesh.onBeforeRender = (renderer, ...rest) => { mat.uniforms.uPixel.value = renderer.getPixelRatio(); follow.call(this.mesh, renderer, ...rest); };
  }

  set({ look, elevation, moon }: SkyMoment) {
    const show = look === 'overcast' || look === 'studio' ? 0 : Math.pow(skyMix(elevation).night, 1.5);
    this.mesh.visible = show > 0.01;
    this.mesh.material.uniforms.uShow.value = show;
    if (moon) this.mesh.material.uniforms.uMoon.value.copy(moon); else this.mesh.material.uniforms.uMoon.value.set(0, 0, 0);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// ── Nuages ──────────────────────────────────────────────────────────────────

/** Combien de nuages, leur taille, et leur teinte selon le moment. */
const CLOUDS: Record<Exclude<SkyLook, 'studio'>, { count: number; size: number; tint: Record<SkyPhase, number> }> = {
  clear: { count: 12, size: 0.8, tint: { day: 0xffffff, dusk: 0xffd9c2, night: 0x232c44 } },
  clouds: { count: 72, size: 1, tint: { day: 0xffffff, dusk: 0xffcfb4, night: 0x232c44 } },
  overcast: { count: 54, size: 1.6, tint: { day: 0xc3c9d1, dusk: 0x8f8088, night: 0x161b27 } },
};

/**
 * Des nuages en volumes à facettes, comme les arbres du jardin et la maison :
 * un ciel photographié jurait avec le reste, des taches floues faisaient faux.
 *
 * Ils suivent la caméra comme le dôme (aucune parallaxe : ils sont « à
 * l'infini ») et se dessinent juste après lui, avant tout le reste. Un seul
 * maillage instancié, donc un seul appel de dessin. Leur ombrage est figé
 * dans les couleurs des sommets (dessus clair, dessous sombre) : pas de calcul
 * de lumière. La profondeur qu'ils écrivent pour se recouvrir correctement
 * entre eux est effacée aussitôt, pour que rien de la scène ne passe derrière.
 */
export class SkyClouds {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private key = '';

  constructor() {
    // Une boule à facettes ; chaque face porte une seule teinte, selon qu'elle regarde le ciel ou le sol.
    const geo = new THREE.IcosahedronGeometry(1, 1).toNonIndexed();
    geo.computeVertexNormals();
    const n = geo.getAttribute('normal');
    const col = new Float32Array(n.count * 3);
    for (let f = 0; f < n.count; f += 3) {
      const up = (n.getY(f) + n.getY(f + 1) + n.getY(f + 2)) / 3;
      const side = (n.getX(f) + n.getX(f + 1) + n.getX(f + 2)) / 3;
      const v = THREE.MathUtils.clamp(0.8 + up * 0.2 + side * 0.06, 0.55, 1);
      for (let k = 0; k < 3; k++) col.set([v, v, Math.min(1, v + 0.03)], (f + k) * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });
    const mesh = new THREE.InstancedMesh(geo, mat, 72 * 8);
    mesh.name = 'owlnest_clouds';
    mesh.count = 0;
    followsCamera(mesh, -999);
    mesh.onAfterRender = (renderer) => renderer.clearDepth();
    this.mesh = mesh;
  }

  set({ look, elevation }: SkyMoment) {
    if (look === 'studio') { this.mesh.count = 0; this.key = ''; return; }
    const cfg = CLOUDS[look];
    this.mesh.material.color.copy(seen(mixed(cfg.tint, skyMix(elevation))));
    if (this.key === look) return;
    this.key = look;
    const rand = rng(look === 'clear' ? 5 : look === 'clouds' ? 17 : 29);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scale = new THREE.Vector3();
    const dir = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    let at = 0;
    for (let i = 0; i < cfg.count; i++) {
      // Réparti autour de l'horizon, bas dans le ciel : une carte se regarde de haut, on ne voit que cette bande.
      // Plus petit quand il est bas (donc loin).
      const az = ((i + rand() * 0.7) / cfg.count) * Math.PI * 2;
      const el = THREE.MathUtils.degToRad(look === 'overcast' ? 2 + rand() * 40 : 2 + Math.pow(rand(), 1.8) * 22);
      dir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
      right.crossVectors(up, dir).normalize();
      const base = cfg.size * (0.026 + el * 0.11 + rand() * 0.014);
      const puffs = 5 + Math.floor(rand() * 4);
      for (let k = 0; k < puffs; k++) {
        // Une rangée de boules, les plus grosses au milieu, aplatie : la silhouette d'un cumulus.
        const t = puffs > 1 ? k / (puffs - 1) - 0.5 : 0;
        const r = base * (1 - Math.abs(t) * 1.1) * (0.8 + rand() * 0.4);
        pos.copy(dir).addScaledVector(right, t * base * 3.4).addScaledVector(up, r * 0.45 + (rand() - 0.5) * base * 0.25);
        scale.set(r * 1.25, r * 0.8, r * 1.25);
        q.setFromAxisAngle(up, rand() * Math.PI);
        this.mesh.setMatrixAt(at++, m.compose(pos, q, scale));
      }
    }
    this.mesh.count = at;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
