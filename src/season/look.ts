/**
 * season/look.ts — de la neige et de l'eau sur ce qui est dehors.
 *
 * Les matières du dehors (pelouse, jardin, toit) reçoivent ces réglages dans
 * leur shader : la neige vient par plaques puis recouvre tout, l'eau fonce le
 * sol et laisse des flaques où le ciel se reflète. Rien n'est ajouté à la
 * scène, et par temps sec le shader ne calcule rien de plus.
 */
import * as THREE from 'three';

/** Un bruit doux, le même partout : une plaque de neige continue d'un objet à l'autre. */
export const NOISE = /* glsl */ `
float owlHash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float owlNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(owlHash(i), owlHash(i + vec2(1.0, 0.0)), f.x), mix(owlHash(i + vec2(0.0, 1.0)), owlHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float owlField(vec2 p) { return owlNoise(p * 0.55) * 0.55 + owlNoise(p * 1.9 + 7.0) * 0.3 + owlNoise(p * 7.3) * 0.15; }`;

const VERTEX_HEAD = /* glsl */ `
varying vec3 vOwlPlace;
varying float vOwlUp;`;
const VERTEX_BODY = /* glsl */ `
{
  vec4 owlP = vec4(transformed, 1.0);
  vec3 owlN = vec3(normal);
  #ifdef USE_INSTANCING
    owlP = instanceMatrix * owlP;
    owlN = mat3(instanceMatrix) * owlN;
  #endif
  vOwlPlace = (modelMatrix * owlP).xyz / owlUnit;
  vOwlUp = normalize(mat3(modelMatrix) * owlN).y;
}`;
const FRAGMENT_HEAD = /* glsl */ `
uniform float owlSnow;
uniform float owlWet;
uniform vec3 owlSky;
uniform float owlShine;
uniform float owlDark;
varying vec3 vOwlPlace;
varying float vOwlUp;
${NOISE}
float owlPool = 0.0;`;
const FRAGMENT_COLOR = /* glsl */ `
if (owlSnow > 0.002 || owlWet > 0.002) {
  float owlPatch = owlField(vOwlPlace.xz);
  float owlLies = smoothstep(owlPatch - 0.12, owlPatch + 0.12, owlSnow * 1.3 - 0.15) * smoothstep(0.3, 0.7, vOwlUp);
  float owlDamp = owlWet * smoothstep(0.6, 0.95, vOwlUp) * (1.0 - owlLies);
  float owlPuddle = smoothstep(0.66, 0.72, owlNoise(vOwlPlace.xz * 0.7 + 3.0) * 0.8 + owlNoise(vOwlPlace.xz * 2.6) * 0.2);
  diffuseColor.rgb *= 1.0 - owlDamp * (0.14 + 0.45 * owlPuddle);
  owlPool = owlDamp * owlPuddle;
  // Plus claire que nature : sous un ciel gris, une neige fidèle paraît sale à l'écran.
  // Entre les plaques, l'herbe est poudrée : sans ce voile, une neige qui fond faisait des taches sombres.
  float owlVeil = smoothstep(owlPatch - 0.5, owlPatch + 0.12, owlSnow * 1.3 - 0.15) * smoothstep(0.0, 0.2, owlSnow) * smoothstep(0.3, 0.7, vOwlUp) * 0.45;
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.8, 0.88, 1.0), vec3(1.0, 1.03, 1.08), owlPatch) * owlShine, max(owlLies, owlVeil));
}`;
const FRAGMENT_GLOW = /* glsl */ `
// La nuit, l'œil ne voit plus les couleurs mais devine encore les formes : sans cela, une pelouse verte sous un ciel bleu est un trou noir.
totalEmissiveRadiance += min(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)), 0.18) * vec3(0.038, 0.07, 0.15) * owlDark;
if (owlPool > 0.0) {
  float owlFlat = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
  totalEmissiveRadiance += owlSky * owlPool * (0.07 + 0.8 * pow(1.0 - owlFlat, 3.0));
}`;

/** Des brins d'herbe se tiennent debout, la neige a du grain : un soleil rasant les éclaire quand même. */
const FRAGMENT_LEAN = /* glsl */ `
normal = normalize(normal + (viewMatrix * vec4(owlLean * (1.0 - 0.45 * owlSnow), 0.0)).xyz);`;
/** Un soleil bas traverse les brins : l'herbe vire à l'or vert. Sa seule couleur, sous une lumière orange, donnait du marron. */
const FRAGMENT_GOLD = /* glsl */ `
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.8, 1.35, 1.25), owlGold);`;

/** Les réglages partagés par tout ce qui est dehors. */
export class OutdoorLook {
  readonly snow = { value: 0 };
  readonly wet = { value: 0 };
  /** Ce qui se reflète dans les flaques : la couleur de l'horizon. */
  readonly sky = { value: new THREE.Color(0x9fb2c4) };
  /** L'éclat de la neige : fort sous un ciel de jour, discret la nuit. */
  readonly shine = { value: 1.8 };
  /** L'heure dorée : 1 quand le soleil rase le sol, 0 en pleine journée et la nuit. */
  readonly gold = { value: 0 };
  /** La nuit : 0 de jour, 1 quand le soleil est loin sous l'horizon. */
  readonly dark = { value: 0 };
  /** 100 pour un modèle en centimètres. */
  readonly unit = { value: 1 };
  /** Vers le soleil, d'autant plus long que le sol se tourne vers lui. */
  readonly lean = { value: new THREE.Vector3() };

  /** Cette matière est dehors : la neige et la pluie la touchent. `lawn` : c'est le sol, qui attrape la lumière rasante. */
  dress<M extends THREE.Material>(material: M, lawn = false): M {
    if (material.userData.owlnestOutdoor) return material;
    material.userData.owlnestOutdoor = true;
    const key = material.customProgramCacheKey.bind(material), before = material.onBeforeCompile;
    material.customProgramCacheKey = () => `${key()}|owlnest-outdoor${lawn ? '-lawn' : ''}`;
    material.onBeforeCompile = (shader, renderer) => {
      before?.call(material, shader, renderer);
      Object.assign(shader.uniforms, { owlSnow: this.snow, owlWet: this.wet, owlSky: this.sky, owlShine: this.shine, owlDark: this.dark, owlUnit: this.unit });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float owlUnit;${VERTEX_HEAD}`)
        .replace('#include <project_vertex>', `#include <project_vertex>${VERTEX_BODY}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${FRAGMENT_HEAD}`)
        .replace('#include <color_fragment>', `#include <color_fragment>${FRAGMENT_COLOR}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${FRAGMENT_GLOW}`);
      if (!lawn) return;
      shader.uniforms.owlLean = this.lean;
      shader.uniforms.owlGold = this.gold;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 owlLean;\nuniform float owlGold;')
        .replace('#include <color_fragment>', `#include <color_fragment>${FRAGMENT_GOLD}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${FRAGMENT_LEAN}`);
    };
    return material;
  }
}
