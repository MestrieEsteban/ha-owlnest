import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { CardConfig, Hass, HassState, SunMode, GroundStyle } from '../types';
import { qualityFromConfig } from '../quality';
import { modelScale } from '../scale';
import { buildGarden } from './garden';
import { coverOf, noted, readSky, settled, type Cover, type Sky as SkyNote } from '../season/cover';
import { OutdoorLook } from '../season/look';
import { SkyDome, SkyClouds, SkyStars, skyHorizon, skyUnder, skyLook, type SkyMoment } from './sky-paint';
import { moonAt, towards, type SunPlace } from '../replay/sun';
import { MOONBEAM, clarity, daylightAt, ease, goldAt, moonlight, onClouds, veiled } from './daylight';

/** Sans choix : une pelouse qui se fond dans l'horizon, plutôt qu'un carré dont on finit par voir le bord. */
export function groundStyleOf(r: { ground_style?: GroundStyle; ground_scale?: number } | undefined): GroundStyle {
  return r?.ground_style ?? (r?.ground_scale !== undefined && r.ground_scale !== 1 ? 'square' : 'infinite');
}

/** Sol infini, en multiples de la plus grande dimension de la maison : plein jusqu'ici, puis il s'efface jusque-là. */
const INFINITE_SOLID = 8;
const INFINITE_EDGE = 15;

let grassCache: THREE.Texture | null | undefined;

/** Le grain de la pelouse : clair, la couleur du sol le teinte. Partagé, jamais libéré. */
function grassTexture(): THREE.Texture | null {
  if (grassCache !== undefined) return grassCache;
  if (typeof document === 'undefined') return (grassCache = null);
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  let seed = 4242;
  const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 2600; i++) {
    const v = Math.round(225 + r() * 30);
    ctx.fillStyle = `rgb(${v},${Math.min(255, v + 8)},${v})`;
    ctx.fillRect(r() * size, r() * size, 2 + r() * 3, 2 + r() * 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return (grassCache = tex);
}

export type WeatherEffect =
  | 'none'
  | 'rain'
  | 'rain-heavy'
  | 'rain-storm'
  | 'lightning-only'
  | 'snow'
  | 'snow-rain'
  | 'hail'
  | 'wind'
  | 'fog'
  | 'cloudy'
  | 'exceptional';

/** Ce que le sol renvoie vers les murs en plein jour : sous un ciel couvert, puis quand il est blanc de neige. */
const GREY_GROUND = new THREE.Color(0x464c55), SNOW_GROUND = new THREE.Color(0x8b96a6);

// Map every HA weather state to an internal effect
/** Les flashs gênent certaines personnes : on suit le réglage de l'appareil. */
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const HA_WEATHER_MAP: Record<string, WeatherEffect> = {
  'sunny':           'none',
  'clear-night':     'none',
  'partlycloudy':    'none',
  'windy':           'wind',
  'windy-variant':   'wind',
  'cloudy':          'cloudy',
  'exceptional':     'exceptional',
  'fog':             'fog',
  'rainy':           'rain',
  'pouring':         'rain-heavy',
  'lightning':       'lightning-only',
  'lightning-rainy': 'rain-storm',
  'snowy':           'snow',
  'snowy-rainy':     'snow-rain',
  'hail':            'hail',
};

export class EnvironmentController {
  private _weatherParticles: THREE.Object3D | null = null;
  private _weatherType: WeatherEffect = 'none';
  /** L'état météo de Home Assistant tel quel ; vide sans entité météo. */
  private _weatherState = '';
  private _weatherTime = 0;

  /**
   * Distance du soleil à l'origine. Ajustée à la taille du modèle : si la
   * lumière se retrouve à l'intérieur de la sphère englobante, une partie de la
   * scène passe derrière la caméra d'ombre et cesse d'être ombrée.
   */
  private _sunDistance = 10;
  setSunDistance(d: number) { this._sunDistance = d; if (!this._cycle) this._restSun(); }
  private _restSun() { this.sunLight.position.copy(this._rest.from).setLength(Math.max(this._rest.from.length(), this._sunDistance)); }

  /** Le soleil a bougé : les shadow maps ne sont plus valides. */
  onSunMoved?: () => void;

  // Lightning flash state
  private _lightningTimer = 0;
  private _lightningFlash = 0;  // 0..1, decays each frame
  /** Ce que l'éclair en cours ajoute à la lumière du ciel. */
  private _flashAdded = 0;

  constructor(
    readonly scene: THREE.Scene,
    readonly hemiLight: THREE.HemisphereLight,
    readonly sunLight: THREE.DirectionalLight,
    readonly sky: Sky | null,
    private getModelBox: () => THREE.Box3,
    private getConfig: () => CardConfig,
    private requestRender: () => void,
  ) {
    this._rest = { tint: hemiLight.color.clone(), ground: hemiLight.groundColor.clone(), beam: sunLight.color.clone(), from: sunLight.position.clone() };
  }

  /** La lumière de départ, un beau jour toujours pareil : celle d'une carte qui ne suit pas le soleil. */
  private readonly _rest: { tint: THREE.Color; ground: THREE.Color; beam: THREE.Color; from: THREE.Vector3 };

  /**
   * Teinte d'origine de la lumière d'ambiance.
   *
   * Certaines météos la refroidissent. Sans mémoire de la valeur de départ, on
   * ne saurait pas y revenir — et la scène garderait la teinte du dernier orage.
   */
  private _baseHemiColor: THREE.Color | null = null;
  private _baseGround: THREE.Color | null = null;
  /** Le vert que le soleil bas donne à l'herbe, avant les nuages. */
  private _gold = 0;
  /** La part du soleil que les nuages arrêtent. */
  private _grey = 0;

  /** Teinte d'origine du brouillard, pour pouvoir y revenir. */
  private _baseFogColor: THREE.Color | null = null;

  /**
   * Remet l'éclairage à ce que demande la configuration.
   *
   * `_applyAtmosphere` appliquait ses facteurs en **multipliant** l'intensité
   * courante : passer de la pluie au beau temps puis à la pluie assombrissait la
   * scène un peu plus à chaque fois, sans jamais revenir. On repart donc toujours
   * des valeurs de base, relues dans la configuration.
   */
  /**
   * Facteurs du cycle du soleil (entité soleil) : la base de l'éclairage, que
   * la météo assombrit ensuite. `null` sans entité soleil : réglages seuls.
   */
  private _cycle: { hemi: number; sun: number; clouds: number } | null = null;
  private _night = false;
  /** Fait-il nuit (soleil réel ou simulé sous l'horizon) ? Faux sans soleil. */
  get isNight() { return this._night; }
  private _clarity = 1;
  /** La clarté du ciel : 0 la nuit, 1 en plein jour. */
  get daylight() { return this._clarity; }

  private _resetLights(): { hemi: number; sun: number } {
    const rl = this.getConfig()?.rendering ?? {};
    const hemi = (rl.ambient_intensity ?? 0.7) * (this._cycle?.hemi ?? 1);
    const sun = (rl.sun_intensity ?? 0.8) * (this._cycle?.sun ?? 1);
    if (!this._baseHemiColor) this._baseHemiColor = this.hemiLight.color.clone();
    else this.hemiLight.color.copy(this._baseHemiColor);
    if (!this._baseGround) this._baseGround = this.hemiLight.groundColor.clone();
    else this.hemiLight.groundColor.copy(this._baseGround);
    this.hemiLight.intensity = hemi;
    this._flashAdded = 0;
    this.sunLight.intensity = sun;
    return { hemi, sun };
  }

  /**
   * Densité de brouillard, mise à l'échelle du modèle.
   *
   * Les météos écrivaient `fog.density` directement, en contournant la
   * transposition. Sur un export en centimètres, `0,018 × 1,5` sature le
   * brouillard à trois unités : combiné à une teinte presque noire, le modèle
   * disparaissait complètement.
   */
  /**
   * Remet l'atmosphère à sa ligne de base.
   *
   * Cette remise à zéro vivait dans `removeWeatherParticles()`, qui sort
   * immédiatement quand il n'y a rien à retirer. Or `fog`, `cloudy`,
   * `exceptional` et `lightning-only` ne créent aucune particule : on ne pouvait
   * jamais en sortir, et le brouillard gardait leur densité — et leur teinte,
   * qui n'était de toute façon jamais restaurée.
   *
   * Elle appartient donc à l'atmosphère, pas aux particules.
   */
  private _resetAtmosphere(): { hemi: number; sun: number } {
    const base = this._resetLights();
    const fog = this.scene.fog;
    if (fog instanceof THREE.FogExp2) {
      if (!this._baseFogColor) this._baseFogColor = fog.color.clone();
      else fog.color.copy(this._baseFogColor);
    }
    this._setFogDensity(this.getConfig()?.rendering?.fog_density ?? 0.018);
    return base;
  }

  /** La lumière qui remonte du sol, selon les nuages et la neige. */
  private _bounce() {
    if (!this._baseGround) return;
    this.hemiLight.groundColor.copy(this._baseGround).lerp(GREY_GROUND, this._grey * this._clarity).lerp(SNOW_GROUND, 0.8 * this.outdoor.snow.value * this._clarity);
  }

  private _setFogDensity(asked: number) {
    const fog = this.scene.fog;
    if (!(fog instanceof THREE.FogExp2)) return;
    const size = this.getModelBox().getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z);
    fog.density = asked / modelScale(span);
  }

  get weatherParticles() { return this._weatherParticles; }
  get weatherType() { return this._weatherType; }
  set weatherType(v: WeatherEffect) { this._weatherType = v; }
  /** True when stepParticles must be called even without visible particles (e.g. lightning-only) */
  get needsStep() {
    return !!this._weatherParticles || this._lightningTimer > 0 || this._lightningFlash > 0 || this._coverMoves;
  }

  /** `place` : un soleil calculé, à la place de l'entité (quand on revoit une journée). */
  updateFromHass(hass: Hass, place?: SunPlace) {
    const cfg = this.getConfig(), moon = this.moonOf(hass, place?.at);

    const sunState = cfg?.sun_entity ? hass.states[cfg.sun_entity] : undefined;
    if (place) {
      this.applySunLight(place.elevation, place.azimuth, moon);
    } else if (sunState) {
      const elevation = (sunState.attributes.elevation as number) ?? 0;
      const azimuth = (sunState.attributes.azimuth as number) ?? 180;
      this.applySunLight(elevation, azimuth, moon);
    } else {
      // Sans soleil réel, l'éclairage suit les réglages (intensités) : ils
      // doivent agir tout de suite, et la météo en cours reste appliquée.
      if (this._cycle) this._toRest();
      this.restSky();
      this._applyAtmosphere(this._weatherType);
      this.requestRender();
    }

    if (cfg?.weather_entity) {
      const weatherState = hass.states[cfg.weather_entity];
      if (weatherState) {
        if (!place) this._note(weatherState as HassState & { last_changed?: string });
        const at = place?.at ?? Date.now(), notes = this._skyUntil(at);
        this.applyWeather(weatherState.state, notes.length ? coverOf(notes, at) : settled(weatherState.state), !!place);
      }
    }
  }

  /** On ne suit plus le soleil : retour au beau jour de départ, même en pleine nuit. */
  private _toRest() {
    const { tint, ground, beam } = this._rest;
    this._cycle = null;
    this._night = false;
    this._clarity = 1;
    this.outdoor.dark.value = this.outdoor.gold.value = this._gold = 0;
    this.outdoor.shine.value = 1.8;
    this.outdoor.lean.value.set(0, 0, 0);
    this.hemiLight.color.copy(tint);
    this.hemiLight.groundColor.copy(ground);
    this._baseHemiColor = tint.clone();
    this._baseGround = ground.clone();
    this.sunLight.color.copy(beam);
    this._restSun();
    this.onSunMoved?.();
  }

  /** Où est la lune, à cet instant et à cet endroit ; rien si Home Assistant ne dit pas où est la maison. */
  moonOf(hass: Hass, at = Date.now()): SunPlace | null {
    const home = hass.config as { latitude?: number; longitude?: number } | undefined;
    return home?.latitude !== undefined && home.longitude !== undefined ? moonAt(at, home.latitude, home.longitude) : null;
  }

  /**
   * La lumière du dehors, soleil à cette place. `house_orientation` dit vers où
   * regarde le haut du plan : le soleil entre alors par la bonne fenêtre.
   * `moon` : sans elle, une nuit sans lune.
   */
  applySunLight(elevation: number, azimuth: number, moon: SunPlace | null = null) {
    const cfg = this.getConfig();
    const rl = cfg?.rendering ?? {};
    const sunMode: SunMode = rl.sun_mode ?? 'showcase';
    const isRealistic = sunMode === 'realistic';

    // User-configured base intensities (sliders in editor)
    const userSunIntensity = rl.sun_intensity ?? 0.8;
    const userAmbientIntensity = rl.ambient_intensity ?? 0.7;

    const facing = rl.house_orientation ?? 0, sunAt = new THREE.Vector3().copy(towards({ elevation, azimuth }, facing) as THREE.Vector3);
    const moonTo = moon ? new THREE.Vector3().copy(towards(moon, facing) as THREE.Vector3) : null;
    const day = daylightAt(elevation, isRealistic);
    // La nuit, la lumière du soleil devient celle de la lune : le nombre de lampes est inscrit dans chaque shader, pas leur place.
    const glow = moon && moonTo ? moonlight(elevation, moon.elevation, (1 - sunAt.dot(moonTo)) / 2) : 0;
    if (glow > 0) { day.sun = glow; day.beam.setHex(MOONBEAM); }
    this._night = elevation < -2;
    this._clarity = clarity(elevation);
    this.outdoor.shine.value = THREE.MathUtils.lerp(0.6, 2.3, this._clarity);
    this.outdoor.dark.value = 1 - ease(-7, 5, elevation);
    this.outdoor.gold.value = this._gold = goldAt(elevation);
    // La force vient de l'heure, les réglages la multiplient.
    this.hemiLight.intensity = day.sky * userAmbientIntensity;
    this.hemiLight.color.copy(day.tint);
    this.hemiLight.groundColor.copy(day.ground);
    this._flashAdded = 0;
    this.sunLight.intensity = day.sun * userSunIntensity;
    this.sunLight.color.copy(day.beam);
    // Gardés comme base : la météo assombrit à partir d'eux, sans écraser la
    // nuit ou l'heure dorée.
    this._cycle = { hemi: day.sky, sun: day.sun, clouds: onClouds(elevation) };
    this._baseHemiColor = this.hemiLight.color.clone();
    this._baseGround = this.hemiLight.groundColor.clone();
    if (this._weatherType !== 'none') {
      const color = this.sunLight.color.clone();
      this._applyAtmosphere(this._weatherType);
      this.sunLight.color.copy(color);
    }

    const from = glow > 0 && moonTo ? moonTo : sunAt, up = glow > 0 && moon ? moon.elevation : elevation;
    this.sunLight.position.copy(from).multiplyScalar(this._sunDistance);
    this.outdoor.lean.value.copy(from).setLength(THREE.MathUtils.lerp(0.95, 0.45, ease(6, 24, up)) * ease(0, 4, up));

    this.setSky(elevation, sunAt, moonTo);
    this.onSunMoved?.();
    this.requestRender();
  }

  /**
   * Retient l'éclairage du moment ; la fonction rendue le rétablit tel quel.
   * Sert au grand beau de circonstance quand on montre une maison neuve : sans
   * entité soleil, rien d'autre ne saurait y revenir.
   */
  remember(): () => void {
    const sun = this.sunLight, hemi = this.hemiLight;
    const pos = sun.position.clone(), sunColor = sun.color.clone(), sky = hemi.color.clone(), ground = hemi.groundColor.clone();
    const base = this._baseHemiColor?.clone() ?? null, baseGround = this._baseGround?.clone() ?? null, cycle = this._cycle, night = this._night, bright = this._clarity, gold = this._gold;
    const last = this._lastSky, weather = this._weatherState, cover = this._coverAsked;
    return () => {
      this.removeWeatherParticles();
      sun.position.copy(pos);
      sun.color.copy(sunColor);
      hemi.color.copy(sky);
      hemi.groundColor.copy(ground);
      this._baseHemiColor = base;
      this._baseGround = baseGround;
      this._gold = gold;
      this._cycle = cycle;
      this._night = night;
      this._clarity = bright;
      this._weatherType = 'none';
      this._weatherState = '';
      this.setSky(...last);
      this._applyAtmosphere('none');
      if (weather) this.applyWeather(weather, cover, true); else this._aimCover(cover, true);
      this.onSunMoved?.();
      this.requestRender();
    };
  }

  /** `cover` : la neige et l'eau au sol ; à défaut, ce que ce temps-là donne une fois installé. */
  applyWeather(weatherState: string, cover: Cover = settled(weatherState), now = false) {
    this._aimCover(cover, now);
    const wanted: WeatherEffect = HA_WEATHER_MAP[weatherState] ?? 'none';
    // Le ciel peint suit l'état exact (« sunny » et « partlycloudy » ont le même effet, pas le même ciel).
    const skyChanged = weatherState !== this._weatherState;
    this._weatherState = weatherState;
    if (wanted === this._weatherType) {
      if (skyChanged) { this.refreshSky(); this._applyAtmosphere(wanted); this.requestRender(); }
      return;
    }
    this._weatherType = wanted;
    this.removeWeatherParticles();
    this.refreshSky();
    this._applyAtmosphere(wanted);
    this._createWeatherForEffect(wanted);
    this.requestRender();
  }

  // ── Atmospheric effects (lights, fog) ─────────────────────────────────────

  private _applyAtmosphere(effect: WeatherEffect) {
    const fog = this.scene.fog as THREE.FogExp2 | null;
    const baseDensity = this.getConfig()?.rendering?.fog_density ?? 0.018;
    // Toujours repartir d'une base propre : les facteurs ci-dessous sont des
    // assignations, jamais des multiplications cumulées.
    // La base : réglages × cycle du soleil. La météo l'assombrit.
    const { hemi, sun } = this._resetAtmosphere();
    const veil = veiled(effect, hemi, sun, this._cycle?.clouds);
    this.hemiLight.intensity = veil.sky;
    this.sunLight.intensity = veil.sun;
    this._flashAdded = 0;
    // Un ciel couvert éclaire de partout : le sol renvoie la lumière, les murs à l'ombre ne tombent plus dans le noir, et rien n'est doré.
    this._grey = veil.cover;
    this._bounce();
    this.outdoor.gold.value = this._gold * (1 - veil.cover);
    // La neige et le brouillard éclaircissent la nuit, ils n'en font pas un jour.
    const tint = (hex: number, atNight = 0.06) => this.hemiLight.color.lerp(new THREE.Color(hex), atNight + (1 - atNight) * this._clarity);

    switch (effect) {
      case 'none':
        break;

      case 'cloudy':
        tint(0xe9edf2);
        if (fog) fog.color.setHex(0x8899aa);
        this._setFogDensity(baseDensity * 1.4);
        break;

      case 'exceptional':
        if (fog) fog.color.setHex(0x1a0a00);
        this._setFogDensity(baseDensity * 3);
        break;

      case 'fog':
        tint(0xe3eaf0, 0.2);
        if (fog) fog.color.setHex(0xa8b8c4);
        // Un brouillard se voit, même chez qui a réglé la brume au plus bas.
        this._setFogDensity(Math.max(baseDensity * 1.9, 0.034));
        break;

      case 'wind':
        this._setFogDensity(baseDensity * 1.1);
        break;

      case 'rain':
        tint(0xdbe3ea);
        if (fog) fog.color.setHex(0x0a1020);
        this._setFogDensity(baseDensity * 1.5);
        break;

      case 'rain-heavy':
        tint(0xd2dbe4);
        if (fog) fog.color.setHex(0x060e18);
        this._setFogDensity(baseDensity * 2.0);
        break;

      case 'rain-storm':
        tint(0xc8d3df);
        if (fog) fog.color.setHex(0x070b12);
        this._setFogDensity(baseDensity * 2.5);
        this._lightningTimer = 2 + Math.random() * 4;
        break;

      case 'lightning-only':
        tint(0xc8d3df);
        if (fog) fog.color.setHex(0x09101a);
        this._setFogDensity(baseDensity * 2.2);
        this._lightningTimer = 2 + Math.random() * 5;
        break;

      case 'snow':
        tint(0xd0dff0, 0.2);
        if (fog) fog.color.setHex(0x1a2030);
        this._setFogDensity(baseDensity * 1.2);
        break;

      case 'snow-rain':
        tint(0xc4d5e2, 0.2);
        if (fog) fog.color.setHex(0x0d1520);
        this._setFogDensity(baseDensity * 1.7);
        break;

      case 'hail':
        tint(0xd2dbe4);
        if (fog) fog.color.setHex(0x0a1020);
        this._setFogDensity(baseDensity * 1.9);
        break;
    }
    // Le ciel peint porte déjà la météo (gris quand il pleut) : la brume garde sa couleur d'horizon.
    if (fog && this._skyFog) fog.color.copy(this._skyFog);
  }

  // ── Neige au sol, sol mouillé (voir season/) ──────────────────────────────

  readonly outdoor = new OutdoorLook();
  /** Le dessus du sol, dans la scène. */
  groundY = 0;
  /** Il y a de la neige à poser sur la maison, ou il n'y en a plus. */
  onSnow?: () => void;
  /** Le temps des derniers jours ; vide : on s'en tient à celui du moment. */
  private _past: SkyNote[] = [];
  private _cover: Cover = { snow: 0, wet: 0 };
  private _coverGoal: Cover = this._cover;
  /** La première fois, elle est déjà en place : on ne la regarde pas tomber. */
  private _coverSet = false;

  /** Ce que Home Assistant a gardé de la météo : la neige tombée hier tient peut-être encore. */
  knowPast(past: SkyNote[]) {
    this._past = past;
    if (past.length) this._coverSet = false;
  }

  /** Le temps annoncé, quand on regarde demain : la neige à venir se posera aussi. */
  foresee(sky: SkyNote[]) { this._ahead = sky; }
  private _ahead: SkyNote[] = [];
  private _skyUntil(at: number): SkyNote[] {
    const next = this._ahead;
    return next.length && at >= next[0].t ? [...this._past.filter((s) => s.t < next[0].t), ...next] : this._past;
  }

  private _note(s: HassState & { last_changed?: string }) {
    const now = Date.now(), [sky] = readSky([{ state: s.state, last_changed: now / 1000, attributes: s.attributes }], s.attributes?.temperature_unit);
    if (sky) this._past = noted(this._past, sky.state, sky.temp, Date.parse(s.last_changed ?? ''), now);
  }

  private get _coverMoves() { return this._cover.snow !== this._coverGoal.snow || this._cover.wet !== this._coverGoal.wet; }

  /** La neige choisie en décoration : elle reste, quel que soit le temps. */
  set alwaysSnow(on: boolean) {
    if (on === this._alwaysSnow) return;
    this._alwaysSnow = on;
    this._aimCover(this._coverAsked, true);
  }
  private _alwaysSnow = false;
  /** Ce que dit le temps, sans la décoration. */
  private _coverAsked: Cover = this._cover;

  private _aimCover(asked: Cover, now: boolean) {
    this._coverAsked = asked;
    const goal = this._alwaysSnow ? { snow: 1, wet: 0 } : asked;
    this._coverGoal = goal;
    if (now || !this._coverSet) this._layCover(goal);
    this._coverSet = true;
    if (this._coverMoves) this.requestRender();
  }

  private _stepCover(dt: number) {
    const go = (v: number, to: number, step: number) => (Math.abs(to - v) <= step ? to : v + Math.sign(to - v) * step);
    this._layCover({ snow: go(this._cover.snow, this._coverGoal.snow, dt * 0.16), wet: go(this._cover.wet, this._coverGoal.wet, dt * 0.35) });
  }

  private _layCover(c: Cover) {
    const had = this.outdoor.snow.value > 0;
    this._cover = c;
    this.outdoor.snow.value = c.snow;
    this.outdoor.wet.value = c.wet;
    this._bounce();
    if (had !== c.snow > 0) this.onSnow?.();
    this.requestRender();
  }

  // ── Particle creation dispatch ─────────────────────────────────────────────

  /** Nombre de particules ajusté au profil qualité (jamais moins d'une). */
  private _n(count: number): number {
    return Math.max(1, Math.round(count * qualityFromConfig(this.getConfig()).particleScale));
  }

  /** Reconstruit les particules courantes — utilisé quand la qualité change. */
  rebuildWeather() {
    if (this._weatherType === 'none') return;
    this.removeWeatherParticles();
    this._createWeatherForEffect(this._weatherType);
    this.requestRender();
  }

  private _createWeatherForEffect(effect: WeatherEffect) {
    switch (effect) {
      case 'rain':          this._createRain(this._n(900), 4.5, 2.5, 0xaac8e8, 0.5);   break;
      case 'rain-heavy':    this._createRain(this._n(1400), 7.0, 3.0, 0x8ab0d0, 0.65);  break;
      case 'rain-storm':    this._createRain(this._n(1400), 7.0, 3.0, 0x7098b8, 0.7);   break;
      case 'snow': {
        const m = this._createSnow(this._n(900), 0xf4f8ff, 0.17, 0.95);
        this._weatherParticles = m;
        this.scene.add(m);
        break;
      }
      case 'snow-rain':     this._createSnowRain();                              break;
      case 'hail':          this._createHail();                                  break;
      case 'wind':          this._createWind();                                  break;
      // fog, cloudy, exceptional, lightning-only, none — no particles
    }
  }

  /**
   * Facteur d'échelle des particules.
   *
   * Toutes les longueurs, vitesses et tailles de la météo étaient écrites pour
   * un modèle en mètres : des gouttes de quatre millimètres tombant à trois
   * centimètres par seconde sur un export en centimètres. Rien n'était visible.
   *
   * Les vents ne sont pas concernés : dans la boucle de mise à jour ce sont des
   * multiplicateurs adimensionnés appliqués à une vitesse déjà mise à l'échelle.
   * Les seules exceptions sont les amplitudes de la neige, multipliées par le
   * temps seul, donc bien des vitesses.
   */
  private get _wScale(): number {
    const size = this.getModelBox().getSize(new THREE.Vector3());
    return modelScale(Math.max(size.x, size.y, size.z));
  }

  // ── Rain ──────────────────────────────────────────────────────────────────

  private _createRain(
    count: number,
    baseSpeed: number,
    speedVar: number,
    color: number,
    opacity: number,
  ) {
    const box = this.getModelBox();
    const meta = this._makeBoxMeta(box);
    const { cx, cz, yTop, yBot, spreadX, spreadZ } = meta;
    const spawnXZ = this._makeSpawnXZ(meta);

    const k = this._wScale;
    const pos = new Float32Array(count * 6);
    const speeds  = new Float32Array(count);
    const lengths = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const [x, z] = spawnXZ();
      const y   = yBot + Math.random() * (yTop - yBot);
      const len = (0.12 + Math.random() * 0.32) * k;
      lengths[i] = len;
      speeds[i]  = (baseSpeed + Math.random() * speedVar) * k;
      const wx = -0.06 * k;
      pos[i*6+0] = x;       pos[i*6+1] = y;        pos[i*6+2] = z;
      pos[i*6+3] = x + wx;  pos[i*6+4] = y - len;  pos[i*6+5] = z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
    const mesh = new THREE.LineSegments(geo, mat);
    mesh.userData = { particleType: 'rain', spreadX, spreadZ, cx, cz, yTop, yBot,
                      modelMinX: meta.modelMinX, modelMaxX: meta.modelMaxX,
                      modelMinZ: meta.modelMinZ, modelMaxZ: meta.modelMaxZ,
                      speeds, lengths };
    this._weatherParticles = mesh;
    this.scene.add(mesh);
  }

  // ── Snow ──────────────────────────────────────────────────────────────────

  private _createSnow(count: number, colorHex = 0xddeeff, size = 0.14, opacity = 0.85) {
    const box = this.getModelBox();
    const meta = this._makeBoxMeta(box);
    const { cx, cz, yTop, yBot, spreadX, spreadZ } = meta;
    const spawnXZ = this._makeSpawnXZ(meta);

    const k = this._wScale;
    const pos    = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const [x, z] = spawnXZ();
      pos[i*3+0] = x;
      pos[i*3+1] = yBot + Math.random() * (yTop - yBot);
      pos[i*3+2] = z;
      phases[i] = Math.random() * Math.PI * 2;
      speeds[i] = (0.3 + Math.random() * 0.35) * k;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: colorHex, size: size * k, transparent: true, opacity,
      depthWrite: false, sizeAttenuation: true,
    });
    // Des flocons ronds et doux, tous de tailles différentes : un point carré se voyait comme un défaut d'image.
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('gl_PointSize = size;', 'gl_PointSize = size * (0.55 + 0.9 * fract(sin(float(gl_VertexID) * 12.9898) * 43758.5453));');
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= smoothstep(0.5, 0.12, length(gl_PointCoord - 0.5));');
    };
    mat.customProgramCacheKey = () => 'owlnest-flakes';
    const mesh = new THREE.Points(geo, mat);
    mesh.userData = { particleType: 'snow', spreadX, spreadZ, cx, cz, yTop, yBot,
                      modelMinX: meta.modelMinX, modelMaxX: meta.modelMaxX,
                      modelMinZ: meta.modelMinZ, modelMaxZ: meta.modelMaxZ,
                      phases, speeds };
    return mesh;
  }

  // ── Snow + Rain mixed ─────────────────────────────────────────────────────

  private _createSnowRain() {
    const group = new THREE.Group();
    group.userData.particleType = 'snow-rain';

    const snowMesh = this._createSnow(this._n(300), 0xc8d8e8, 0.11, 0.75);
    group.add(snowMesh);

    // Light rain overlay
    const box = this.getModelBox();
    const meta = this._makeBoxMeta(box);
    const { cx, cz, yTop, yBot, spreadX, spreadZ } = meta;
    const spawnXZ = this._makeSpawnXZ(meta);
    const COUNT = this._n(500);
    const pos     = new Float32Array(COUNT * 6);
    const speeds  = new Float32Array(COUNT);
    const lengths = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      const [x, z] = spawnXZ();
      const y   = yBot + Math.random() * (yTop - yBot);
      const len = 0.08 + Math.random() * 0.18;
      lengths[i] = len;
      speeds[i]  = 3.5 + Math.random() * 2.0;
      pos[i*6+0] = x;       pos[i*6+1] = y;        pos[i*6+2] = z;
      pos[i*6+3] = x - 0.04; pos[i*6+4] = y - len; pos[i*6+5] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0x90aac0, transparent: true, opacity: 0.4, depthWrite: false });
    const rainMesh = new THREE.LineSegments(geo, mat);
    rainMesh.userData = { particleType: 'rain', spreadX, spreadZ, cx, cz, yTop, yBot,
                          modelMinX: meta.modelMinX, modelMaxX: meta.modelMaxX,
                          modelMinZ: meta.modelMinZ, modelMaxZ: meta.modelMaxZ,
                          speeds, lengths };
    group.add(rainMesh);

    this._weatherParticles = group;
    this.scene.add(group);
  }

  // ── Hail ──────────────────────────────────────────────────────────────────

  private _createHail() {
    const box = this.getModelBox();
    const meta = this._makeBoxMeta(box);
    const { cx, cz, yTop, yBot, spreadX, spreadZ } = meta;
    const spawnXZ = this._makeSpawnXZ(meta);

    const k = this._wScale;
    const COUNT = this._n(600);
    const pos     = new Float32Array(COUNT * 6);
    const speeds  = new Float32Array(COUNT);
    const lengths = new Float32Array(COUNT);

    for (let i = 0; i < COUNT; i++) {
      const [x, z] = spawnXZ();
      const y   = yBot + Math.random() * (yTop - yBot);
      const len = (0.05 + Math.random() * 0.1) * k;   // short, chunky
      lengths[i] = len;
      speeds[i]  = (9 + Math.random() * 5) * k;      // fast drop
      pos[i*6+0] = x;              pos[i*6+1] = y;        pos[i*6+2] = z;
      pos[i*6+3] = x - 0.02 * k;   pos[i*6+4] = y - len;  pos[i*6+5] = z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0xe0e8f0, transparent: true, opacity: 0.75, depthWrite: false });
    const mesh = new THREE.LineSegments(geo, mat);
    mesh.userData = { particleType: 'hail', spreadX, spreadZ, cx, cz, yTop, yBot,
                      modelMinX: meta.modelMinX, modelMaxX: meta.modelMaxX,
                      modelMinZ: meta.modelMinZ, modelMaxZ: meta.modelMaxZ,
                      speeds, lengths };
    this._weatherParticles = mesh;
    this.scene.add(mesh);
  }

  // ── Wind trails (LineSegments) ────────────────────────────────────────────

  private _createWind() {
    const box = this.getModelBox();
    const meta = this._makeBoxMeta(box);
    const { cx, cz, yTop, yBot, spreadX, spreadZ } = meta;

    const k = this._wScale;
    const COUNT   = this._n(140);
    const pos     = new Float32Array(COUNT * 6);  // head + tail per trail
    const speeds  = new Float32Array(COUNT);
    const lengths = new Float32Array(COUNT);

    // Initial wind direction — trails point backward from +X
    for (let i = 0; i < COUNT; i++) {
      const x = cx + (Math.random() - 0.5) * spreadX;
      const z = cz + (Math.random() - 0.5) * spreadZ;
      const y = yBot + Math.random() * (yTop - yBot) * 0.55;
      const len = (0.2 + Math.random() * 0.5) * k;
      lengths[i] = len;
      speeds[i]  = (2.0 + Math.random() * 2.5) * k;
      // head
      pos[i*6+0] = x;         pos[i*6+1] = y; pos[i*6+2] = z;
      // tail (behind the default wind direction +X)
      pos[i*6+3] = x - len;   pos[i*6+4] = y; pos[i*6+5] = z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xc8b890, transparent: true, opacity: 0.22, depthWrite: false,
    });
    const mesh = new THREE.LineSegments(geo, mat);
    mesh.userData = { particleType: 'wind', spreadX, spreadZ, cx, cz, yTop, yBot,
                      modelMinX: meta.modelMinX, modelMaxX: meta.modelMaxX,
                      modelMinZ: meta.modelMinZ, modelMaxZ: meta.modelMaxZ,
                      speeds, lengths };
    this._weatherParticles = mesh;
    this.scene.add(mesh);
  }

  // ── Particle step ─────────────────────────────────────────────────────────

  stepParticles(dt: number) {
    this._weatherTime += dt;
    if (this._coverMoves) this._stepCover(dt);

    // Lightning flash decay
    if (this._lightningFlash > 0) {
      this._lightningFlash = Math.max(0, this._lightningFlash - dt * 3.2);
      this._flash(this._lightningFlash);
    } else if (this._lightningTimer > 0) {
      this._lightningTimer -= dt;
      if (this._lightningTimer <= 0) {
        this._lightningFlash = reducedMotion() ? 0 : 1;
        this._flash(this._lightningFlash);
        this._lightningTimer = 3 + Math.random() * 9;
      }
    }

    const obj = this._weatherParticles;
    if (!obj) return;

    if (obj instanceof THREE.Group) {
      // snow-rain: step each child
      for (const child of obj.children) {
        this._stepObject(child as THREE.LineSegments | THREE.Points, dt);
      }
    } else {
      this._stepObject(obj as THREE.LineSegments | THREE.Points, dt);
    }
  }

  /**
   * L'éclair : tout le ciel s'allume, deux fois de suite, puis retombe.
   *
   * Pas de lampe ajoutée à la scène : le nombre de lampes est inscrit dans
   * chaque shader, et en ajouter une les recompile tous. L'orage figeait la
   * maison à chaque éclair.
   */
  private _flash(left: number) {
    const f = left <= 0 ? 0 : left > 0.72 || left < 0.5 ? left : left * 0.2;
    this.hemiLight.intensity += f * 3.2 - this._flashAdded;
    this._flashAdded = f * 3.2;
    this.scene.backgroundIntensity = 1 + f * 0.9;
  }

  private _stepObject(obj: THREE.LineSegments | THREE.Points, dt: number) {
    const { particleType, spreadX, spreadZ, cx, cz, yTop, yBot,
            modelMinX, modelMaxX, modelMinZ, modelMaxZ,
            speeds, lengths, phases } = obj.userData as {
      particleType: string; spreadX: number; spreadZ: number;
      cx: number; cz: number; yTop: number; yBot: number;
      modelMinX: number; modelMaxX: number; modelMinZ: number; modelMaxZ: number;
      speeds: Float32Array; lengths?: Float32Array; phases?: Float32Array;
    };

    const spawnXZ = (): [number, number] => {
      let x: number, z: number, tries = 0;
      do {
        x = cx + (Math.random() - 0.5) * spreadX;
        z = cz + (Math.random() - 0.5) * spreadZ;
        tries++;
      } while (tries < 30 && x > modelMinX && x < modelMaxX && z > modelMinZ && z < modelMaxZ);
      return [x, z];
    };

    const geo = obj.geometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const t = this._weatherTime;

    if (particleType === 'rain' || particleType === 'hail') {
      const windX = -0.08 + Math.sin(t * 0.35) * (particleType === 'hail' ? 0.015 : 0.04);
      const windZ = Math.sin(t * 0.22) * (particleType === 'hail' ? 0.01 : 0.02);
      for (let i = 0, pi = 0; i < arr.length; i += 6, pi++) {
        const spd = speeds[pi];
        const len = lengths![pi];
        const dy  = spd * dt;
        arr[i+1] -= dy; arr[i+4] -= dy;
        arr[i+0] += windX * dt * spd; arr[i+3] += windX * dt * spd;
        arr[i+2] += windZ * dt * spd; arr[i+5] += windZ * dt * spd;
        if (arr[i+4] < yBot) {
          const [x, z] = spawnXZ();
          arr[i+0] = x;                     arr[i+1] = yTop;
          arr[i+2] = z;                     arr[i+3] = x + windX * len / spd;
          arr[i+4] = yTop - len;            arr[i+5] = z + windZ * len / spd;
        }
      }
    } else if (particleType === 'snow') {
      // Ces amplitudes sont multipliées par le temps seul : ce sont donc des
      // vitesses, et elles doivent suivre l'échelle du modèle. Les vents de la
      // pluie, eux, multiplient une vitesse déjà mise à l'échelle et restent
      // adimensionnés.
      const k = this._wScale;
      const macroWindX = Math.sin(t * 0.15) * 0.25 * k;
      const macroWindZ = Math.cos(t * 0.12) * 0.15 * k;
      for (let i = 0, pi = 0; i < arr.length; i += 3, pi++) {
        const spd = speeds[pi];
        const ph  = phases![pi];
        arr[i+1] -= spd * dt;
        arr[i+0] += (macroWindX + Math.sin(t * 0.6 + ph) * 0.12 * k) * dt;
        arr[i+2] += (macroWindZ + Math.cos(t * 0.4 + ph * 1.3) * 0.08 * k) * dt;
        if (arr[i+1] < yBot) {
          const [x, z] = spawnXZ();
          arr[i+0] = x; arr[i+1] = yTop; arr[i+2] = z;
        }
      }
    } else if (particleType === 'wind') {
      // Oscillating wind direction, predominantly +X
      const windX = 1.5 + Math.sin(t * 0.1) * 0.5;
      const windZ = Math.cos(t * 0.13) * 0.35;
      const windLen = Math.sqrt(windX * windX + windZ * windZ);
      for (let i = 0, pi = 0; i < arr.length; i += 6, pi++) {
        const spd = speeds[pi];
        const len = lengths![pi];
        // Move head
        arr[i+0] += windX * spd * dt;
        arr[i+2] += windZ * spd * dt;
        // Tail dynamically trails behind head along wind direction
        arr[i+3] = arr[i+0] - (windX / windLen) * len;
        arr[i+4] = arr[i+1];
        arr[i+5] = arr[i+2] - (windZ / windLen) * len;
        // Respawn at upwind edge (left side) when head exits spread
        if (arr[i+0] > cx + spreadX * 0.52 || Math.abs(arr[i+2] - cz) > spreadZ * 0.55) {
          arr[i+0] = cx - spreadX * 0.5 + (Math.random() - 0.5) * 2 * this._wScale;
          arr[i+1] = yBot + Math.random() * (yTop - yBot) * 0.55;
          arr[i+2] = cz + (Math.random() - 0.5) * spreadZ * 0.9;
          arr[i+3] = arr[i+0] - (windX / windLen) * len;
          arr[i+4] = arr[i+1];
          arr[i+5] = arr[i+2] - (windZ / windLen) * len;
        }
      }
    }

    pos.needsUpdate = true;
  }

  // ── Sky position ──────────────────────────────────────────────────────────

  /** Hauteur du soleil, sa direction dans la scène, celle de la lune. */
  private _lastSky: [number, THREE.Vector3, THREE.Vector3 | null] = [60, new THREE.Vector3(0, Math.sqrt(3) / 2, 0.5), null];
  private _dome: SkyDome | null = null;
  private _stars: SkyStars | null = null;
  /** Sous un ciel peint, la brume a la couleur de son horizon, quelle que soit la météo : le sol s'y fond. */
  private _skyFog: THREE.Color | null = null;
  private _clouds: SkyClouds | null = null;

  /** Le style de ciel a changé : on le repose, au même soleil. */
  refreshSky() {
    this.setSky(...this._lastSky);
  }

  /** Sans soleil réel : le plein jour, à la hauteur réglée. */
  restSky() {
    const elevation = this.getConfig()?.rendering?.sky_elevation ?? 60;
    this.setSky(elevation, new THREE.Vector3().copy(towards({ elevation, azimuth: 180 }) as THREE.Vector3), null);
  }

  setSky(elevation: number, sun: THREE.Vector3, moon: THREE.Vector3 | null) {
    if (!this.sky) return;
    this._lastSky = [elevation, sun, moon];
    this.sky.material.uniforms['sunPosition'].value.copy(sun);
    const t = Math.max(0, Math.min(1, elevation / 30));
    this.sky.material.uniforms['turbidity'].value = THREE.MathUtils.lerp(10, 3, t);
    this.sky.material.uniforms['rayleigh'].value = THREE.MathUtils.lerp(3, 1.2, t);
    const transparentBg = this.getConfig()?.rendering?.transparent_background === true;
    const style = this.getConfig()?.rendering?.sky_style ?? 'auto';
    const painted = style !== 'simple' && !transparentBg;
    if (!painted) this._skyFog = null;
    if (!painted && this._dome) {
      this._dome.dispose(); this._stars?.dispose(); this._clouds?.dispose();
      this._dome = this._stars = this._clouds = null;
    }
    if (transparentBg) {
      this.sky.visible = false;
    } else if (style !== 'simple') {
      // Un ciel peint, qui suit l'heure ; en automatique, la météo aussi.
      const now: SkyMoment = { look: skyLook(style, this._weatherState), elevation, sun, moon };
      this.sky.visible = false;
      if (!this._dome) {
        this._dome = new SkyDome(); this._stars = new SkyStars(); this._clouds = new SkyClouds();
        this.scene.add(this._dome.mesh, this._stars.mesh, this._clouds.mesh);
      }
      for (const part of [this._dome, this._stars, this._clouds]) part?.set(now);
      this.scene.background = skyUnder(now.look, elevation);
      this._skyFog = skyHorizon(now.look, elevation);
      if (this.scene.fog) (this.scene.fog as THREE.FogExp2).color.copy(this._skyFog);
    } else if (elevation < -5) {
      this.sky.visible = false;
      this.scene.background = new THREE.Color(0x05080f);
      if (this.scene.fog) (this.scene.fog as THREE.FogExp2).color.setHex(0x05080f);
    } else {
      this.sky.visible = true;
      this.scene.background = null;
      // Fog: sky blue during day, muted warm grey at golden hour (not orange)
      const fogHex = elevation > 20 ? 0x9fc8e8 : 0xb8a898;
      if (this.scene.fog) (this.scene.fog as THREE.FogExp2).color.setHex(fogHex);
    }
    // Les flaques reflètent l'horizon ; elles, l'exposition les éclaircit.
    if (this._skyFog) this.outdoor.sky.value.copy(this._skyFog).multiplyScalar(THREE.MathUtils.lerp(1.2, 0.6, clarity(elevation)));
    else if (this.scene.fog) this.outdoor.sky.value.copy((this.scene.fog as THREE.FogExp2).color);
  }

  // ── Light occlusion (invisible shadow-casting roof) ──────────────────────

  private _occlusionMesh: THREE.Mesh | null = null;

  /**
   * Add an invisible plane above the model that casts shadows downward,
   * simulating a closed roof for light calculations. The plane is invisible
   * in the final render but participates in shadow mapping.
   */
  addOcclusion(modelBox: THREE.Box3) {
    this.removeOcclusion();
    const size = modelBox.getSize(new THREE.Vector3());
    // Cover the full footprint with generous margin
    const spreadX = size.x * 1.4;
    const spreadZ = size.z * 1.4;
    const geo = new THREE.PlaneGeometry(spreadX, spreadZ);

    // The trick: use a standard material so Three.js shadow map renders this mesh
    // during the depth pass, but make it fully transparent to the main camera.
    // - side: DoubleSide ensures the shadow is cast regardless of light direction
    // - opacity: 0 + transparent: true → invisible in main render
    // - The shadow map renderer ignores opacity and uses the depth material,
    //   so the mesh still writes to the shadow map correctly.
    const mat = new THREE.MeshStandardMaterial({
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      // Prevent this invisible mesh from writing to the main depth buffer
      // (avoids occluding other objects in the camera view)
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    // Place just above the model top
    // Écart relatif : un plafond exporté à la hauteur exacte du modèle
    // scintillerait contre ce plan.
    mesh.position.y = size.y / 2 + Math.max(size.x, size.y, size.z) * 2e-3;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    // Ensure the shadow map uses a proper depth material
    mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      side: THREE.DoubleSide,
    });
    // Don't let raycaster pick this up
    mesh.raycast = () => {};
    mesh.name = '__owlnest_occlusion';
    // renderOrder very high so transparency doesn't hide other objects
    mesh.renderOrder = 999;
    this.scene.add(mesh);
    this._occlusionMesh = mesh;
  }

  removeOcclusion() {
    if (this._occlusionMesh) {
      this.scene.remove(this._occlusionMesh);
      this._occlusionMesh.geometry.dispose();
      (this._occlusionMesh.material as THREE.Material).dispose();
      this._occlusionMesh.customDepthMaterial?.dispose();
      this._occlusionMesh = null;
    }
  }

  get hasOcclusion() { return this._occlusionMesh !== null; }

  // ── Ground ────────────────────────────────────────────────────────────────

  private _groundMesh: THREE.Mesh | THREE.Group | null = null;
  private _garden: THREE.Group | null = null;

  /** Le jardin autour de la maison (réglage), à la hauteur du sol. */
  private _plantGarden(box: THREE.Box3, groundY: number, reach: number, config: CardConfig) {
    const garden = buildGarden(box, groundY, reach, config?.rendering?.garden ?? 'none');
    if (!garden) return;
    garden.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) this.outdoor.dress(m.material as THREE.Material); });
    this.scene.add(garden);
    this._garden = garden;
  }

  addGround(originalBox: THREE.Box3, config: CardConfig) {
    this.removeGround();
    const size = originalBox.getSize(new THREE.Vector3());

    /**
     * Écart entre le sol du décor et le plancher du modèle.
     *
     * Il était fixé à 0,01 unité — un dixième de millimètre sur un export en
     * centimètres, bien en dessous de ce que la carte de profondeur distingue.
     * Les deux plans scintillaient dès qu'on activait un sol.
     *
     * Deux millièmes de l'envergure : invisible à l'œil, largement au-dessus du
     * seuil de résolution. Même constante que la séparation des dalles
     * coplanaires, pour la même raison.
     */
    const span = Math.max(size.x, size.y, size.z, 1e-6);
    const gap = span * 2e-3;
    // Deux écarts sous le plancher : il faut laisser la place au disque du
    // podium, qui vient se glisser entre les deux. Un seul écart le ramènerait
    // exactement au niveau du plancher, donc au scintillement de départ.
    // Sous le point le plus bas du modèle, et non à la moitié de sa hauteur :
    // une maison à étages n'est pas centrée verticalement sur l'origine (elle
    // l'est sur son rez-de-chaussée), et flottait au-dessus du sol.
    const groundY = (Number.isFinite(originalBox.min.y) ? originalBox.min.y : -size.y / 2) - gap * 2;
    const groundHex = config?.rendering?.ground_color
      ? parseInt(config.rendering.ground_color.replace('#', ''), 16)
      : 0x4a6741;
    const style: GroundStyle = groundStyleOf(config?.rendering);
    const scale = config?.rendering?.ground_scale ?? 1.0;

    this.groundY = groundY + (style === 'podium' ? gap * 1.5 : 0);
    if (style === 'none') return;

    const maxDim = Math.max(size.x, size.z);
    this.outdoor.unit.value = maxDim > 100 ? 100 : 1;
    const group = new THREE.Group();
    group.name = '__owlnest_ground';

    if (style === 'podium') {
      // Snow-globe-style presentation base
      const radius = maxDim * 0.9 * scale;
      const baseHeight = maxDim * 0.07;
      const rimThickness = baseHeight * 0.18;
      // Un dixième de l'épaisseur du bord — la proportion d'origine, mais
      // exprimée relativement au lieu d'une valeur en unités.
      const rimInset = rimThickness * 0.1;

      // ─ Black base body (slightly tapered cylinder)
      const baseGeo = new THREE.CylinderGeometry(radius * 0.97, radius * 1.03, baseHeight, 64);
      const baseMat = new THREE.MeshStandardMaterial({
        color: 0x111111,
        roughness: 0.85,
        metalness: 0.05,
      });
      const base = new THREE.Mesh(baseGeo, baseMat);
      base.position.y = groundY - baseHeight / 2;
      base.receiveShadow = true;
      base.castShadow = true;

      // ─ Metallic rim ring (torus around top edge)
      const rimGeo = new THREE.TorusGeometry(radius * 0.97, rimThickness, 16, 64);
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0xc0c0c0,
        roughness: 0.2,
        metalness: 0.85,
      });
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = groundY + rimInset;
      rim.receiveShadow = true;

      // ─ Thin bottom lip ring (dark metal accent)
      const lipGeo = new THREE.TorusGeometry(radius * 1.03, rimThickness * 0.6, 12, 64);
      const lipMat = new THREE.MeshStandardMaterial({
        color: 0x333333,
        roughness: 0.35,
        metalness: 0.7,
      });
      const lip = new THREE.Mesh(lipGeo, lipMat);
      lip.rotation.x = Math.PI / 2;
      lip.position.y = groundY - baseHeight + rimInset;
      lip.receiveShadow = true;

      // ─ Presentation disc (user-colored top surface)
      const discGeo = new THREE.CylinderGeometry(radius * 0.94, radius * 0.94, gap, 64);
      const discMat = this.outdoor.dress(new THREE.MeshStandardMaterial({
        color: groundHex,
        roughness: 0.6,
        metalness: 0.08,
      }), true);
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.position.y = groundY + gap;
      disc.receiveShadow = true;

      group.add(base);
      group.add(rim);
      group.add(lip);
      group.add(disc);
      this.scene.add(group);
      this._groundMesh = group as unknown as THREE.Mesh;
      this._plantGarden(originalBox, groundY + gap, radius * 0.9, config);
      return;
    }

    let geo: THREE.BufferGeometry;
    // Jusqu'où le jardin peut s'étendre, depuis le centre.
    let reach: number;
    switch (style) {
      case 'disc': {
        const radius = maxDim * 1.0 * scale;
        geo = new THREE.CircleGeometry(radius, 64);
        reach = radius;
        break;
      }
      case 'infinite': {
        // Un disque plein, puis une couronne qui s'efface (ajoutée plus bas) :
        // le sol se fond dans le ciel au lieu de s'arrêter net sur une arête.
        geo = new THREE.CircleGeometry(maxDim * INFINITE_SOLID, 64);
        reach = maxDim * 2.5;
        break;
      }
      case 'square':
      default: {
        const spread = maxDim * 6 * scale;
        geo = new THREE.PlaneGeometry(spread, spread);
        reach = spread / 2;
        break;
      }
    }

    // Un grain d'herbe très léger, répété tous les deux mètres : la pelouse
    // n'est plus un aplat, sans rien charger.
    const metres = maxDim > 100 ? 200 : 2;
    const map = grassTexture();
    if (map && geo.attributes.uv) {
      const box = new THREE.Box3().setFromBufferAttribute(geo.attributes.position as THREE.BufferAttribute);
      const w = box.max.x - box.min.x;
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / metres), uv.getY(i) * (w / metres));
    }
    const mat = new THREE.MeshStandardMaterial({ color: groundHex, roughness: 1, metalness: 0, ...(map ? { map } : {}) });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = groundY;
    mesh.receiveShadow = true;
    if (style === 'infinite') {
      // La couronne : opaque au bord du disque, transparente au loin. Derrière
      // elle, on voit le bas du ciel peint, de la couleur de l'horizon.
      const ring = new THREE.RingGeometry(maxDim * INFINITE_SOLID, maxDim * INFINITE_EDGE, 64, 1);
      const pos = ring.getAttribute('position');
      const rgba = new Float32Array(pos.count * 4);
      const uv = ring.getAttribute('uv') as THREE.BufferAttribute;
      const mid = maxDim * (INFINITE_SOLID + INFINITE_EDGE) / 2;
      const offset = (maxDim * INFINITE_SOLID) / metres;
      for (let i = 0; i < pos.count; i++) {
        const far = Math.hypot(pos.getX(i), pos.getY(i)) > mid;
        rgba.set([1, 1, 1, far ? 0 : 1], i * 4);
        // Le même grain que le disque, sans décalage au raccord.
        uv.setXY(i, pos.getX(i) / metres + offset, pos.getY(i) / metres + offset);
      }
      ring.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
      const fade = mat.clone();
      fade.vertexColors = true;
      fade.transparent = true;
      fade.depthWrite = false;
      this.outdoor.dress(fade, true);
      const edge = new THREE.Mesh(ring, fade);
      edge.receiveShadow = false;
      mesh.add(edge);
    }
    this.outdoor.dress(mat, true);
    this.scene.add(mesh);
    this._groundMesh = mesh;
    this._plantGarden(originalBox, groundY, reach, config);
  }

  updateGroundColor(hexColor: string | undefined) {
    if (!this._groundMesh) return;
    const hex = hexColor ? parseInt(hexColor.replace('#', ''), 16) : 0x4a6741;
    const applyColor = (obj: THREE.Object3D) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
        mat.color.setHex(hex);
        mat.needsUpdate = true;
      }
    };
    // Le sol peut porter d'autres mailles (socle, couronne du sol infini).
    this._groundMesh.traverse(applyColor);
  }

  removeGround() {
    if (this._garden) {
      this.scene.remove(this._garden);
      this._garden.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        (o as THREE.InstancedMesh).dispose?.();
      });
      this._garden = null;
    }
    if (this._groundMesh) {
      this.scene.remove(this._groundMesh);
      const dispose = (obj: THREE.Object3D) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
          const mat = (obj as THREE.Mesh).material;
          if (Array.isArray(mat)) mat.forEach(m => m.dispose());
          else (mat as THREE.Material).dispose();
        }
      };
      this._groundMesh.traverse(dispose);
      this._groundMesh = null;
    }
  }

  get hasGround() { return this._groundMesh !== null; }

  // ── Cleanup ───────────────────────────────────────────────────────────────

  removeWeatherParticles() {
    this._flash(0);
    this._lightningFlash = 0;
    this._lightningTimer = 0;

    if (!this._weatherParticles) return;
    this.scene.remove(this._weatherParticles);

    const disposeObject = (obj: THREE.Object3D) => {
      if (obj instanceof THREE.LineSegments || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    };

    if (this._weatherParticles instanceof THREE.Group) {
      this._weatherParticles.children.forEach(disposeObject);
    } else {
      disposeObject(this._weatherParticles);
    }

    this._weatherParticles = null;
    this._weatherTime = 0;

    // Ni le brouillard, ni l'éclairage, ni le ciel ne sont touchés ici : c'est
    // le rôle de `_resetAtmosphere()` et de `setSky()`. Les mêler rendait la
    // remise à zéro dépendante de la présence de particules, et la fin d'une
    // averse faisait apparaître un ciel de midi en pleine nuit.
    // NOTE: _weatherType is NOT reset here — that's the caller's responsibility
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private _makeBoxMeta(box: THREE.Box3) {
    const size = box.getSize(new THREE.Vector3());
    return {
      cx:        (box.min.x + box.max.x) / 2,
      cz:        (box.min.z + box.max.z) / 2,
      yTop:       box.max.y + 5,
      yBot:       box.min.y - 0.5,
      spreadX:    Math.max(size.x * 2, 12),
      spreadZ:    Math.max(size.z * 2, 12),
      modelMinX:  box.min.x,
      modelMaxX:  box.max.x,
      modelMinZ:  box.min.z,
      modelMaxZ:  box.max.z,
    };
  }

  private _makeSpawnXZ(meta: ReturnType<typeof this._makeBoxMeta>) {
    const { cx, cz, spreadX, spreadZ, modelMinX, modelMaxX, modelMinZ, modelMaxZ } = meta;
    return (): [number, number] => {
      let x: number, z: number, tries = 0;
      do {
        x = cx + (Math.random() - 0.5) * spreadX;
        z = cz + (Math.random() - 0.5) * spreadZ;
        tries++;
      } while (tries < 30 && x > modelMinX && x < modelMaxX && z > modelMinZ && z < modelMaxZ);
      return [x, z];
    };
  }
}
