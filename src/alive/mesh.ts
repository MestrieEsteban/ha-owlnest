/**
 * alive/mesh.ts — ce que les appareils en marche ajoutent aux meubles.
 *
 * L'image d'une télé, sa lueur dans la pièce, le linge derrière le hublot, les
 * flammes, les notes, la vapeur : un seul maillage par étage et un seul
 * matériau, quel que soit le nombre d'appareils. Chaque sommet dit de quelle
 * partie il est et à quel appareil il appartient ; ce que fait l'appareil est
 * lu dans une petite texture, une ligne par appareil.
 *
 * Aucune vraie lampe : la télé éclaire sa pièce par une nappe posée sur le sol
 * et les murs (voir plan/room-glow.ts).
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { itemElevation, itemSize } from '../plan/furniture';
import { FOLLOW, roomGlow } from '../plan/room-glow';
import { SIZES } from '../plan/sizes';
import type { LiveSpot, Role } from './spots';

/** Combien d'appareils animés à la fois, et combien de valeurs pour chacun. */
export const MOST = 48;
export const TEXELS = 5;
/** Les images des télés, rangées dans une seule : 4 × 2 cases de 256 × 144. */
export const CELLS = { cols: 4, rows: 2, w: 256, h: 144 };

/** Les parties, dans l'ordre des numéros du shader. */
export const PART = { screen: 0, glow: 1, halo: 2, note: 3, drum: 4, ember: 5, waves: 6, flame: 7, steam: 8, tank: 9, desk: 10 } as const;

/** L'écran de chaque modèle, en fractions de sa boîte : gauche, droite, bas, haut, et la profondeur en bas et en haut. */
const PANES: Record<string, [number, number, number, number, number, number]> = {
  televisionModern: [-0.488, 0.488, 0.171, 0.982, 0.167, 0.167], televisionVintage: [-0.416, 0.152, 0.124, 0.876, 0.426, 0.426],
  computerScreen: [-0.483, 0.483, 0.189, 0.975, 0.156, -0.157], laptop: [-0.433, 0.433, 0.182, 0.9, -0.203, -0.42],
};
/** Le hublot : hauteur, profondeur (fractions), rayon en mètres pour la taille d'origine. */
const PORTS: Record<string, [y: number, z: number, r: number]> = {
  'washer:wash': [0.48, 0.474, 0.168], 'dryer:dry': [0.48, 0.5, 0.17], 'washerDryerStacked:wash': [0.24, 0.474, 0.168],
  'washerDryerStacked:dry': [0.74, 0.474, 0.17], 'q_Bathroom_WashingMachine:wash': [0.4725, 0.5, 0.125],
};
/** Jusqu'où porte leur lumière, en mètres, et à quelle hauteur elle part. */
export const REACH: Partial<Record<Role, number>> = { screen: 3.6, fire: 3, tank: 1.7, heat: 1.1, desk: 1.2 };

type Corner = [x: number, y: number, z: number];

class Sheet {
  readonly pos: number[] = [];
  readonly at: number[] = [];
  readonly off: number[] = [];
  readonly base: number[] = [];
  readonly wall: number[] = [];

  corner(p: Corner, u: number, v: number, part: number, slot: number, off: readonly [number, number, number, number], base = 0, wall = 0) {
    this.pos.push(...p); this.at.push(u, v, part, slot); this.off.push(...off); this.base.push(base); this.wall.push(wall);
  }
  /** Quatre coins, de bas en haut et de gauche à droite. */
  quad(c: readonly [Corner, Corner, Corner, Corner], part: number, slot: number, seed = 0, wall = 0, more = 0) {
    const uv = [[0, 0], [1, 0], [0, 1], [1, 1]];
    for (const i of [0, 1, 3, 0, 3, 2]) this.corner(c[i], uv[i][0], uv[i][1], part, slot, [0, 0, seed, more], 0, wall);
  }
  /** Une petite image toujours tournée vers celui qui regarde. */
  sprite(p: Corner, w: number, h: number, part: number, slot: number, seed: number, wall = 0) {
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) this.corner(p, u, v, part, slot, [(u - 0.5) * w, (v - 0.5) * h, seed, 1], 0, wall);
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry(), set = (k: string, a: number[], n: number) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    set('position', this.pos, 3); set('owlAt', this.at, 4); set('owlOff', this.off, 4); set('owlBase', this.base, 1); set('owlWall', this.wall, 1);
    return g;
  }
}

/** D'où part la lumière d'un appareil, et vers où. */
export interface Source { x: number; y: number; z: number; /** Vers où il regarde, sur le plan. */ fx: number; fz: number }

export function sourceOf(doc: PlanDoc, spot: LiveSpot): Source {
  const it = spot.item;
  if (!it) return { x: spot.at.x, y: 1.1, z: spot.at.y, fx: 0, fz: 0 };
  const { d, h } = itemSize(it), a = (it.rotation * Math.PI) / 180, fx = -Math.sin(a), fz = Math.cos(a);
  const up = { screen: 0.55, desk: 0.55, fire: 0.4, tank: 0.75, heat: 0.4 }[spot.role as string] ?? 1, out = spot.role === 'tank' ? 0 : d / 2;
  return { x: it.x + fx * out, y: itemElevation(doc, it) + h * up, z: it.y + fz * out, fx: spot.role === 'tank' ? 0 : fx, fz: spot.role === 'tank' ? 0 : fz };
}

/** Le maillage d'un étage. `slotOf` : la ligne de chaque appareil ; `wallOf` : le mur qui emporte un meuble en descendant, +1. */
export function aliveGeometry(doc: PlanDoc, spots: readonly LiveSpot[], slotOf: (s: LiveSpot) => number, wallOf: (item: string) => number, cut: boolean): THREE.BufferGeometry | null {
  const sheet = new Sheet();
  for (const s of spots) {
    const slot = slotOf(s), it = s.item, src = sourceOf(doc, s), reach = REACH[s.role];
    if (reach && (it || s.role === 'heat')) {
      const lit = it ? roomGlow(doc, { x: src.x + src.fx * 0.05, y: src.z + src.fz * 0.05 }, reach, 0.05) ?? roomGlow(doc, { x: it.x, y: it.y }, reach, 0.05) : null;
      if (lit) for (let i = 0; i < lit.base.length; i++) sheet.corner(lit.position.slice(i * 3, i * 3 + 3) as Corner, 0, 0, PART.glow, slot, [0, 0, 0, 0], lit.base[i], cut ? lit.wall[i] : 0);
    }
    if (!it) {
      if (s.role === 'music') for (let k = 0; k < 4; k++) sheet.sprite([s.at.x, 1.05, s.at.y], 0.15, 0.15, PART.note, slot, k / 4);
      if (s.role === 'heat') sheet.sprite([s.at.x, 0.75, s.at.y], 0.6, 1.1, PART.waves, slot, 0);
      continue;
    }
    const { w, d, h } = itemSize(it), y0 = itemElevation(doc, it), a = (it.rotation * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a);
    const wall = cut && wallOf(it.id) ? -wallOf(it.id) : 0;
    /** Un point du meuble, en fractions de sa boîte, `out` mètres devant. */
    const at = (x: number, y: number, z: number, out = 0): Corner => { const lx = x * w, lz = z * d + out; return [it.x + lx * c - lz * n, y0 + y * h, it.y + lx * n + lz * c]; };
    const pane = PANES[it.model];
    if (pane && (s.role === 'screen' || s.role === 'desk')) {
      const [l, r, b, t, zb, zt] = pane;
      if (s.role === 'screen') {
        // Une aura contre le mur, comme un ruban lumineux collé derrière l'écran.
        const g = 0.42;
        sheet.quad([at(l - g / w, b - g / h, 0, -d / 2), at(r + g / w, b - g / h, 0, -d / 2), at(l - g / w, t + g / h, 0, -d / 2), at(r + g / w, t + g / h, 0, -d / 2)], PART.halo, slot, (r - l) * w, wall, (t - b) * h);
      }
      sheet.quad([at(l, b, zb, 0.004), at(r, b, zb, 0.004), at(l, t, zt, 0.004), at(r, t, zt, 0.004)], s.role === 'desk' ? PART.desk : PART.screen, slot, ((r - l) * w) / ((t - b) * h), wall);
    } else if (s.role === 'music') {
      for (let k = 0; k < 5; k++) sheet.sprite(at(0, 1, 0), 0.15, 0.15, PART.note, slot, k / 5, wall);
    } else if (s.role === 'wash' || s.role === 'dry') {
      // Rond sur la machine d'origine ; étirée, son hublot s'étire avec elle.
      const [y, z, r] = PORTS[`${it.model}:${s.role}`] ?? [0.48, 0.5, 0.16], [bw, , bh] = SIZES[it.model] ?? [0.78, 0.7, 0.94], ry = r / bh, k = 1 / bw;
      sheet.quad([at(-r * k, y - ry, z, 0.006), at(r * k, y - ry, z, 0.006), at(-r * k, y + ry, z, 0.006), at(r * k, y + ry, z, 0.006)], PART.drum, slot, s.role === 'dry' ? 1 : 0, wall);
    } else if (s.role === 'heat') {
      sheet.quad([at(-0.47, 0.02, 0.5, 0.006), at(0.47, 0.02, 0.5, 0.006), at(-0.47, 0.98, 0.5, 0.006), at(0.47, 0.98, 0.5, 0.006)], PART.ember, slot, w, wall);
      sheet.quad([at(-0.46, 1.02, 0), at(0.46, 1.02, 0), at(-0.46, 1.02 + 0.85 / h, 0), at(0.46, 1.02 + 0.85 / h, 0)], PART.waves, slot, w * 0.92, wall);
    } else if (s.role === 'fire') {
      for (const [k, z] of [[0, -0.22], [1, 0.02]] as const) sheet.quad([at(-0.27, 0.285, z), at(0.27, 0.285, z), at(-0.27, 0.76, z), at(0.27, 0.76, z)], PART.flame, slot, k + 0.35, wall);
    } else if (s.role === 'steam') {
      for (let k = 0; k < 3; k++) sheet.sprite(at(0, 0.52, 0.16), 0.16, 0.2, PART.steam, slot, k / 3, wall);
    } else if (s.role === 'tank') {
      sheet.quad([at(-0.478, 0.615, 0.45, 0.012), at(0.478, 0.615, 0.45, 0.012), at(-0.478, 0.955, 0.45, 0.012), at(0.478, 0.955, 0.45, 0.012)], PART.tank, slot, 2.05, wall);
      sheet.quad([at(0.478, 0.615, -0.45, -0.012), at(-0.478, 0.615, -0.45, -0.012), at(0.478, 0.955, -0.45, -0.012), at(-0.478, 0.955, -0.45, -0.012)], PART.tank, slot, 2.05, wall);
    }
  }
  return sheet.geometry();
}

// ── Les shaders ─────────────────────────────────────────────────────────────

const VERTEX = /* glsl */ `
attribute vec4 owlAt;
attribute vec4 owlOff;
uniform sampler2D owlLive;
varying vec2 vUv;
varying vec3 vAt;
varying vec2 vMore;
flat varying int vPart;
flat varying int vSlot;
varying float vFade;
${FOLLOW}
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  vUv = owlAt.xy; vPart = int(owlAt.z + 0.5); vSlot = int(owlAt.w + 0.5); vMore = owlOff.zw; vFade = 1.0;
  float down = owlDrop(), power = texelFetch(owlLive, ivec2(0, vSlot), 0).r;
  vec3 p = position - vec3(0.0, down, 0.0);
  vAt = p;
  vec4 eye;
  vec2 size = owlOff.xy;
  if (vPart == ${PART.note}) {
    // Une note monte, se balance et s'efface ; de loin elle reste lisible.
    float life = fract(texelFetch(owlLive, ivec2(0, vSlot), 0).g * 0.22 + owlOff.z), turn = floor(texelFetch(owlLive, ivec2(0, vSlot), 0).g * 0.22 + owlOff.z);
    p += vec3(sin(life * 6.0 + owlOff.z * 20.0) * 0.09 + (hash(turn + owlOff.z * 9.0) - 0.5) * 0.3, life * 0.85, cos(life * 5.0 + owlOff.z * 31.0) * 0.08);
    vFade = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.6, 1.0, life));
    eye = modelViewMatrix * vec4(p, 1.0);
    size *= max(1.0, -eye.z * 0.085) * (0.75 + 0.25 * life);
    float tilt = sin(life * 9.0 + owlOff.z * 12.0) * 0.25;
    size = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * size;
    vMore.x = hash(turn * 1.7 + owlOff.z * 5.0);
  } else if (vPart == ${PART.steam}) {
    float life = fract(texelFetch(owlLive, ivec2(0, vSlot), 0).g * 0.3 + owlOff.z);
    p += vec3(sin(life * 5.0 + owlOff.z * 17.0) * 0.035, life * 0.42, 0.0);
    vFade = smoothstep(0.0, 0.2, life) * (1.0 - smoothstep(0.35, 1.0, life));
    eye = modelViewMatrix * vec4(p, 1.0);
    size *= 0.7 + life * 1.3;
  } else eye = modelViewMatrix * vec4(p, 1.0);
  if (owlOff.w > 0.5 && owlOff.x * owlOff.x > 0.0 && vPart != ${PART.halo}) eye.xy += size;
  // Éteint : rien à dessiner, sauf le verre noir d'un écran.
  gl_Position = (power <= 0.0 && vPart != ${PART.screen} && vPart != ${PART.desk}) || down > 1e3 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * eye;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D owlLive;
uniform sampler2D owlArt;
uniform float owlNight;
varying vec2 vUv;
varying vec3 vAt;
varying vec2 vMore;
flat varying int vPart;
flat varying int vSlot;
varying float vFade;
vec4 live(int k) { return texelFetch(owlLive, ivec2(k, vSlot), 0); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + 1.0), f.x), f.y); }
float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
/** Un trait net de près, doux de loin. */
float ink(float d) { return 1.0 - smoothstep(-fwidth(d), fwidth(d), d); }

/** Un film sans titre : un ciel, un relief, un astre ; la carte change de plan toutes les quelques secondes. */
vec3 film(vec2 p, vec4 sky, vec4 land, float t) {
  float ridge = sky.a + 0.05 * sin(p.x * 5.0 + land.a * 20.0 + t * 0.05) + 0.025 * sin(p.x * 13.0 + land.a * 50.0), near = sky.a * 0.5 + 0.07 * sin(p.x * 3.4 - land.a * 9.0 + t * 0.12);
  vec3 c = mix(sky.rgb * 1.2, sky.rgb * 0.6, p.y);
  c = mix(c, vec3(1.0, 0.95, 0.82), smoothstep(0.1, 0.07, length((p - vec2(land.a, sky.a + 0.22)) * vec2(1.78, 1.0))) * 0.9);
  c = mix(c, land.rgb, smoothstep(0.012, -0.012, p.y - ridge));
  return mix(c, land.rgb * 0.45, smoothstep(0.012, -0.012, p.y - near));
}

void main() {
  vec4 a = live(0);
  float power = a.r, t = a.g, busy = a.b;
  vec3 tone = mix(live(1).rgb, live(2).rgb, 0.45);
  if (vPart == ${PART.screen} || vPart == ${PART.desk}) {
    // Il s'allume comme un vieil écran : un trait, puis l'image.
    float open = clamp(power * 1.7, 0.0, 1.0);
    if (power <= 0.0 || abs(vUv.y - 0.5) > 0.5 * max(open, 0.02)) {
      // Éteint : un verre noir, où passe un reflet de la fenêtre.
      float shine = smoothstep(0.16, 0.0, abs(vUv.x + vUv.y * 0.45 - 0.92)) * 0.05 + smoothstep(0.05, 0.0, abs(vUv.x + vUv.y * 0.45 - 0.62)) * 0.03;
      gl_FragColor = vec4(mix(vec3(0.045, 0.052, 0.062), vec3(0.075, 0.085, 0.1), vUv.y) * mix(1.0, 0.4, owlNight) + shine * (1.0 - owlNight), 1.0);
      return;
    }
    vec2 p = vUv;
    vec3 c;
    if (vPart == ${PART.desk}) {
      c = mix(vec3(0.13, 0.2, 0.42), vec3(0.32, 0.5, 0.78), p.y + 0.15 * sin(p.x * 4.0));
      for (int i = 0; i < 2; i++) {
        vec2 m = i == 0 ? vec2(0.36, 0.56) : vec2(0.66, 0.48), b = i == 0 ? vec2(0.25, 0.3) : vec2(0.24, 0.26);
        float d = box(p - m, b, 0.015);
        vec3 page = p.y - m.y > b.y - 0.07 ? vec3(0.82, 0.85, 0.9) : i == 0 ? vec3(0.96) : vec3(0.1, 0.12, 0.17);
        vec2 q = p - m;
        float line = step(0.5, fract(q.y * 18.0)) * step(-b.x + 0.03, q.x) * step(q.x, -b.x + 0.12 + 0.3 * hash2(vec2(floor(q.y * 18.0), float(i)))) * step(q.y, b.y - 0.1);
        page = mix(page, i == 0 ? vec3(0.55, 0.6, 0.68) : vec3(0.35, 0.75, 0.62), line * 0.8);
        c = mix(c, page, ink(d));
      }
      c = mix(c, vec3(0.07, 0.09, 0.14), step(p.y, 0.06));
    } else {
      float cell = a.a;
      if (cell >= 0.0) {
        vec2 at = vec2(mod(cell, ${CELLS.cols}.0), floor(cell / ${CELLS.cols}.0));
        // Un peu à l'intérieur de sa case : les voisines ne débordent pas.
        vec2 q = clamp(p, 0.008, 0.992);
        c = texture2D(owlArt, vec2((at.x + q.x) / ${CELLS.cols}.0, 1.0 - (at.y + 1.0 - q.y) / ${CELLS.rows}.0)).rgb;
      } else if (busy > 0.5) c = film(p, live(1), live(2), t);
      else {
        // L'accueil d'une télé qui attend qu'on choisisse : quelques vignettes.
        vec2 g = vec2(p.x * 5.0, (p.y - 0.12) * 3.4), id = floor(g);
        c = mix(vec3(0.05, 0.07, 0.13), vec3(0.1, 0.13, 0.24), p.y);
        if (id.y >= 0.0 && id.y < 2.0) c = mix(c, 0.35 + 0.45 * cos(vec3(0.0, 2.1, 4.2) + hash2(id) * 6.28), 0.75 * ink(box(fract(g) - 0.5, vec2(0.42, 0.4), 0.1)));
      }
      if (cell >= 0.0 && busy < 0.5) {
        // En pause.
        c *= 0.42;
        vec2 q = (p - 0.5) * vec2(vMore.x, 1.0);
        c = mix(c, vec3(1.0), 0.9 * ink(min(box(q - vec2(0.06, 0.0), vec2(0.028, 0.11), 0.01), box(q + vec2(0.06, 0.0), vec2(0.028, 0.11), 0.01))));
      }
    }
    c = mix(vec3(0.9, 0.95, 1.0), c, smoothstep(0.35, 1.0, power));
    // La nuit, un écran éblouit moins qu'en plein jour ne le laisserait croire.
    gl_FragColor = vec4(c * mix(1.0, 0.88, owlNight), 1.0);
  } else if (vPart == ${PART.glow}) {
    vec4 src = live(3), f = live(4);
    vec3 to = vAt - vec3(src.x, src.y, src.z);
    float d = length(to), ahead = dot(to.xz, f.xy) / max(d, 1e-3), lobe = dot(f.xy, f.xy) > 0.5 ? smoothstep(-0.15, 0.75, ahead) : 1.0;
    float fall = max(0.0, 1.0 - d / f.a);
    gl_FragColor = vec4(tone * fall * fall * lobe * f.z * power * mix(0.1, 1.0, owlNight), 0.0);
  } else if (vPart == ${PART.halo}) {
    vec2 q = (vUv - 0.5) * (vMore + 0.84);
    float d = max(0.0, box(q, vMore * 0.5, 0.02)) / 0.42;
    gl_FragColor = vec4(tone * pow(max(0.0, 1.0 - d), 2.2) * 0.6 * power * mix(0.12, 1.0, owlNight), 0.0);
  } else if (vPart == ${PART.note}) {
    vec2 p = (vUv - 0.5) * 2.0;
    float two = step(0.5, vMore.x), d;
    vec2 h1 = p - vec2(mix(-0.12, -0.42, two), -0.5), h2 = p - vec2(0.34, -0.4);
    float slant = 0.35;
    d = length(vec2(h1.x + h1.y * -slant, h1.y * 1.35)) - 0.25;
    d = min(d, box(p - vec2(mix(0.1, -0.2, two), 0.05), vec2(0.045, 0.55), 0.03));
    if (two > 0.5) { d = min(d, length(vec2(h2.x - h2.y * slant, h2.y * 1.35)) - 0.25); d = min(d, box(p - vec2(0.56, 0.12), vec2(0.045, 0.52), 0.03)); d = min(d, box(vec2(p.x - 0.18, p.y - 0.58 - (p.x - 0.18) * 0.09), vec2(0.42, 0.075), 0.03)); }
    else d = min(d, box(mat2(0.8, 0.6, -0.6, 0.8) * (p - vec2(0.27, 0.42)), vec2(0.24, 0.06), 0.05));
    float w = max(fwidth(d), 0.02), k = (1.0 - smoothstep(-w, w, d)) * vFade * power, edge = (1.0 - smoothstep(0.0, 0.16, d)) * vFade * power * 0.35;
    vec3 c = 0.62 + 0.38 * cos(vec3(5.6, 1.1, 3.3) + vMore.x * 6.28);
    gl_FragColor = vec4(c * k, max(k, edge));
  } else if (vPart == ${PART.drum}) {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p), dry = vMore.x;
    if (r > 1.0) discard;
    vec3 c = mix(vec3(0.2, 0.3, 0.4), vec3(0.55, 0.42, 0.26), dry);
    // Le tambour percé, qui tourne.
    float an = atan(p.y, p.x) - t * 2.2;
    c *= 0.75 + 0.25 * step(0.55, fract(an * 3.0 / 3.14159));
    // Le linge monte d'un côté et retombe de l'autre.
    for (int i = 0; i < 6; i++) {
      float fi = float(i), s = t * (1.7 + 0.12 * fi) + fi * 1.05, lift = 0.5 + 0.5 * sin(s);
      vec2 m = vec2(cos(s) * (0.34 + 0.05 * fi), -0.32 + lift * 0.62 - 0.05 * fi), q = p - m;
      q = mat2(cos(s), sin(s), -sin(s), cos(s)) * q;
      vec3 cloth = i == 0 ? vec3(0.93, 0.94, 0.96) : i == 1 ? vec3(0.2, 0.32, 0.56) : i == 2 ? vec3(0.82, 0.3, 0.28) : i == 3 ? vec3(0.55, 0.74, 0.9) : i == 4 ? vec3(0.95, 0.8, 0.45) : vec3(0.98, 0.97, 0.94);
      c = mix(c, cloth * (0.75 + 0.35 * noise(q * 9.0 + fi)), ink(box(q, vec2(0.27, 0.17), 0.13) + 0.05 * sin(q.x * 14.0 + fi)));
    }
    if (dry < 0.5) {
      float wave = -0.28 + 0.05 * sin(p.x * 7.0 + t * 4.0) + 0.03 * sin(p.x * 13.0 - t * 5.0);
      c = mix(c, vec3(0.35, 0.62, 0.86), 0.55 * smoothstep(0.02, -0.02, p.y - wave));
      c = mix(c, vec3(0.95, 0.98, 1.0), 0.85 * smoothstep(0.09, 0.0, abs(p.y - wave)) * step(0.4, noise(vec2(p.x * 11.0 + t, p.y * 11.0))));
    }
    c *= mix(1.0, 0.45, smoothstep(0.62, 0.95, r));
    // Le jonc du hublot, et un reflet sur le verre.
    c = mix(c, vec3(0.74, 0.79, 0.82), smoothstep(0.87, 0.9, r) * mix(0.0, 1.0, dry));
    c += 0.28 * smoothstep(0.08, 0.0, abs(length(p - vec2(0.1, -0.1)) - 0.78)) * smoothstep(0.1, 0.7, p.y - p.x - 0.3);
    float k = smoothstep(0.0, 0.6, power) * (1.0 - smoothstep(0.97, 1.0, r));
    gl_FragColor = vec4(c * k * mix(0.95, 0.72, owlNight), k);
  } else if (vPart == ${PART.ember}) {
    // Dix ailettes de tôle chaude, plus vives en haut ; entre elles, juste une lueur.
    float edge = smoothstep(0.0, 0.1, vUv.y) * smoothstep(1.0, 0.9, vUv.y), fin = 0.5 + 0.5 * cos((vUv.x * 0.94 - 0.02) * 62.83), metal = mix(0.62, smoothstep(0.2, 0.5, fin), 1.0 - smoothstep(0.2, 0.6, fwidth(vUv.x) * 10.0));
    float k = edge * power * (0.35 + 0.65 * vUv.y) * live(3).a * (0.96 + 0.04 * sin(t * 1.3));
    gl_FragColor = vec4(mix(vec3(0.95, 0.24, 0.1), vec3(1.0, 0.5, 0.2), vUv.y) * k * mix(0.3, mix(0.8, 0.66, owlNight), metal), k * metal * 0.72);
  } else if (vPart == ${PART.waves}) {
    // Des filets d'air chaud, qui montent en ondulant.
    float x = (vUv.x - 0.5) * (vMore.x > 0.0 ? vMore.x : 0.6), sway = sin(vUv.y * 9.0 - t * 2.4) * 0.022 * (0.3 + vUv.y), d = abs(fract((x + sway) / 0.13 + 0.5) - 0.5) * 0.13;
    float w = max(0.012, fwidth(x) * 0.9), rise = 0.55 + 0.45 * sin(vUv.y * 7.0 - t * 2.4 + floor((x + sway) / 0.13 + 0.5) * 2.1);
    float k = (1.0 - smoothstep(0.0, w * 1.6, d)) * rise * smoothstep(0.0, 0.12, vUv.y) * pow(1.0 - vUv.y, 1.2) * power * smoothstep(0.5, 0.42, abs(vUv.x - 0.5));
    gl_FragColor = vec4(mix(vec3(1.0, 0.36, 0.1), vec3(1.0, 0.72, 0.36), vUv.y) * k * 0.95, k * 0.5);
  } else if (vPart == ${PART.flame}) {
    vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
    float n = noise(vec2(p.x * 3.2 + vMore.x * 9.0, p.y * 2.6 - t * 2.6)) * 0.62 + noise(vec2(p.x * 7.0, p.y * 6.0 - t * 4.4 + vMore.x * 5.0)) * 0.38;
    float body = (1.0 - pow(abs(p.x), 1.7)) * (0.55 + 0.75 * n) - p.y * 1.05 - 0.02, k = smoothstep(0.0, 0.22, body);
    vec3 c = mix(vec3(0.95, 0.2, 0.03), vec3(1.0, 0.62, 0.12), smoothstep(0.05, 0.4, body));
    c = mix(c, vec3(1.0, 0.93, 0.62), smoothstep(0.38, 0.75, body));
    // Deux bûches, et leurs braises.
    float log1 = box(p - vec2(-0.05, 0.05), vec2(0.72, 0.055), 0.05), log2 = box(mat2(0.985, 0.17, -0.17, 0.985) * (p - vec2(0.05, 0.13)), vec2(0.55, 0.045), 0.045), wood = ink(min(log1, log2));
    k *= power;
    vec3 bark = mix(vec3(0.14, 0.07, 0.04), vec3(1.0, 0.35, 0.05), smoothstep(0.45, 0.75, noise(p * vec2(14.0, 22.0) + t * 0.25)) * 0.9);
    gl_FragColor = vec4(mix(c * k, bark * power, wood * 0.92), max(k * 0.55, wood * power));
  } else if (vPart == ${PART.steam}) {
    vec2 p = (vUv - 0.5) * 2.0;
    float k = smoothstep(1.0, 0.0, length(p)) * noise(p * 1.8 + vec2(vMore.x * 9.0, -t * 0.7)) * vFade * power * 0.75;
    gl_FragColor = vec4(vec3(0.96, 0.97, 1.0) * k * mix(1.0, 0.6, owlNight), k);
  } else {
    // L'aquarium : la rampe, des bulles, et des poissons qui se croisent.
    vec2 p = vec2((vUv.x - 0.5) * vMore.x, vUv.y);
    vec3 c = mix(vec3(0.02, 0.16, 0.26), vec3(0.32, 0.72, 0.86), pow(vUv.y, 1.6)) * 0.75;
    c += 0.12 * pow(noise(vec2(p.x * 5.0 + t * 0.25, p.y * 2.0 - t * 0.12)), 3.0) * vUv.y;
    float k = 0.34;
    for (int i = 0; i < 5; i++) {
      float fi = float(i), v = 0.09 + 0.035 * fi, run = t * v + fi * 0.37, dir = mod(floor(run), 2.0) * 2.0 - 1.0, x = (fract(run) - 0.5) * (vMore.x + 0.3) * dir, y = 0.24 + 0.145 * fi + 0.03 * sin(t * 0.9 + fi * 2.0), s = 0.75 + 0.12 * fi;
      vec2 q = (p - vec2(x, y)) * vec2(dir, 1.0) / s;
      float tail = max(abs(q.y) - (-q.x - 0.06) * 0.62, max(q.x + 0.06, -q.x - 0.145 + 0.018 * sin(t * 9.0 + fi)));
      float fish = min(length(q * vec2(1.0, 2.0)) - 0.09, tail), on = ink(fish);
      vec3 skin = fi < 1.5 ? vec3(1.0, 0.5, 0.12) : fi < 2.5 ? vec3(1.0, 0.86, 0.25) : fi < 3.5 ? vec3(0.35, 0.65, 1.0) : vec3(0.96, 0.35, 0.45);
      skin = mix(skin, vec3(1.0), 0.55 * ink(abs(q.x - 0.01) - 0.011));
      skin = mix(skin, vec3(0.05), ink(length(q - vec2(0.052, 0.012)) - 0.011));
      c = mix(c, skin, on);
      k = max(k, on);
    }
    for (int i = 0; i < 6; i++) {
      float fi = float(i), rise = fract(t * 0.23 + fi / 6.0);
      float b = abs(length(p - vec2(0.72 + 0.03 * sin(t * 2.0 + fi * 2.0), 0.06 + rise * 0.86)) - 0.013) - 0.004;
      c = mix(c, vec3(0.85, 0.97, 1.0), ink(b) * 0.8);
      k = max(k, ink(b) * 0.8);
    }
    gl_FragColor = vec4(c * k * power, k * power * 0.92);
  }
}`;

export interface AliveUniforms { live: { value: THREE.Texture }; art: { value: THREE.Texture | null }; night: { value: number } }

export function aliveMaterial(u: AliveUniforms, low: Record<string, { value: unknown }>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...low, owlLive: u.live, owlArt: u.art, owlNight: u.night } as Record<string, THREE.IUniform>,
    vertexShader: VERTEX, fragmentShader: FRAGMENT,
    // La même couche sert l'image (opaque) et la lumière (qui s'ajoute) : couleurs déjà multipliées par leur opacité.
    transparent: true, premultipliedAlpha: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
}
