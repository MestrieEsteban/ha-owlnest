/**
 * walk/visit.ts — entrer chez soi, à hauteur d'yeux.
 *
 * La caméra descend devant la porte d'entrée, la porte s'ouvre, on est chez
 * soi. Ensuite, on touche le sol pour avancer, une porte pour la franchir, un
 * escalier pour le prendre. Les flèches marchent aussi. Les lampes, les portes
 * et les pastilles restent les vraies : on allume le salon depuis le salon.
 *
 * « Visite guidée » fait le tour toute seule, pièce par pièce et niveau par
 * niveau, et peut en faire une vidéo.
 *
 * Ce fichier tient la barre, les gestes et la caméra. Où l'on peut marcher est
 * dans ground.ts, comment on marche dans walker.ts.
 */
import * as THREE from 'three';
import type { PlanDoc } from '../plan/types';
import { type FloorView, nextFloor, shownFloors } from '../plan/floors';
import type { RoomView } from '../plan/room-views';
import { type Pt, add, mul, pointInPolygon } from '../plan/geometry';
import { t, getLang } from '../i18n';
import { icon } from '../ui/icons';
import { Film, canFilm } from '../replay/film';
import { type Aim, type Flight, Ground, type Spot, yawTo } from './ground';
import { EYE, Walker } from './walker';
import { entranceOf } from './way-in';
import { buildCeilings, disposeCeilings, SHAFT_NAME } from './ceilings';

export interface VisitHost {
  /** Le calque de la carte, où se pose la barre. */
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Ce que regarde la caméra : le reste de la carte s'y fie. */
  target: THREE.Vector3;
  /** Le point du plan au centre de la scène. */
  origin: Pt;
  /** Hauteur du sol du rez-de-chaussée, dans la scène. */
  groundY: () => number;
  plan: () => PlanDoc;
  levels: () => FloorView[];
  level: () => number;
  /** Montre un autre niveau : la maison se reconstruit jusqu'à lui. */
  showLevel: (k: number) => void;
  /** Le groupe d'un niveau construit. */
  group: (k: number) => THREE.Object3D | null;
  rooms: () => RoomView[];
  /** Une ligne sur la pièce : sa température, ses lampes allumées. */
  about: (room: string) => string;
  /** On vient d'entrer dans une pièce ; `null` : dehors. */
  entered: (room: string | null) => void;
  /** Ces ouvertures s'ouvrent devant le visiteur, les autres reviennent à leur état. */
  hold: (openings: string[]) => void;
  /** De combien une ouverture est ouverte, de 0 à 1. */
  openness: (opening: string) => number;
  redraw: () => void;
  shadows: () => void;
  toast: (message: string, warn?: boolean) => void;
  /** Un appareil à portée de main sous ce point : sa fiche s'ouvre. */
  touch: (x: number, y: number) => boolean;
  /** La vue de toute la maison, pour ce champ de vision. */
  overview: (fov: number) => { pos: THREE.Vector3; target: THREE.Vector3 };
  /** Le visiteur est sorti. */
  close: () => void;
}

interface Pose { pos: THREE.Vector3; look: THREE.Vector3; fov: number }
interface Glide { from: Pose; via: THREE.Vector3; to: () => Pose; at: number; time: number; wait: number; done: () => void }
interface Tour { seen: Set<string>; levels: number[]; total: number; hold: number; yaw: number }

/** Le champ de vision, assez large pour se sentir dans la pièce. */
const WIDE = (88 * Math.PI) / 180;
const NEAR = 0.06;
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchy = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** À l'intérieur, la lumière du jour rebondit sur le sol et les murs : sans elle, les plafonds sont noirs. */
const BOUNCE = new THREE.Color('#fbf6ff');
const smooth = (k: number) => k * k * k * (k * (k * 6 - 15) + 10);

export class Visit {
  private readonly walker = new Walker();
  private readonly grounds = new Map<number, Ground>();
  private readonly spots = new Map<string, Spot | null>();
  private readonly lids: THREE.Group[] = [];
  private lidShown = true;
  private readonly ring: THREE.Mesh;
  private readonly bar: HTMLDivElement;
  private readonly name = document.createElement('b');
  private readonly info = document.createElement('small');
  private readonly map = document.createElement('canvas');
  private readonly tourBtn = document.createElement('button');
  private readonly filmBtn = document.createElement('button');
  private readonly shade = document.createElement('div');
  private readonly off: (() => void)[] = [];
  private readonly saved: { fov: number; near: number };
  private glide: Glide | null = null;
  private curtain: { dark: number; way: 1 | -1; run: (() => void) | null } | null = null;
  private tour: Tour | null = null;
  private film: Film | null = null;
  private room: string | null | undefined;
  private press: { id: number; x: number; y: number; x0: number; y0: number; t: number; moved: boolean } | null = null;
  private hover: { x: number; y: number } | null = null;
  private goal: Pt | null = null;
  private held = '';
  private keys = new Set<string>();
  private climbing = false;
  private fresh = true;
  private mapAt = 0;
  private mapKey = '';
  private mapBack: HTMLCanvasElement | null = null;
  private readonly sight = new Map<string, boolean>();
  private sightAt = 0;
  private leaving = false;
  /** Le niveau où l'on était avant la visite : on y revient en sortant. */
  private readonly home: number;
  private closed = false;
  private told: { id: string | null | undefined; at: number } = { id: undefined, at: 0 };

  /** `room` : la pièce où entrer ; sinon la porte d'entrée, ou la plus grande pièce. */
  constructor(private readonly host: VisitHost, room: string | null) {
    const { camera } = host;
    this.saved = { fov: camera.fov, near: camera.near };
    this.home = host.level();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.2, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 40;
    ring.visible = false;
    ring.name = 'owlnest_step';
    ring.userData.owlnestLive = true;
    ring.raycast = () => {};
    this.ring = ring;
    host.scene.add(ring);
    this.shade.className = 'ow-shade';
    host.root.append(this.shade);
    this.bar = this.build();
    host.root.append(this.bar);
    this.listen();
    this.mountLids();
    this.enter(room);
  }

  get height(): number { return this.bar.offsetHeight; }

  // ── Le niveau où l'on est ────────────────────────────────────────────────

  private view(k = this.host.level()): FloorView { return this.host.levels()[k]; }

  private ground(k = this.host.level()): Ground {
    let g = this.grounds.get(k);
    if (!g) {
      const plan = this.host.plan(), v = this.view(k), up = nextFloor(plan, k, 1), low = nextFloor(plan, k, -1);
      g = new Ground(v.doc, {
        outside: k === 0,
        rise: up ? up.elevation - v.elevation : undefined,
        from: low ? { stairs: low.doc.stairs ?? [], rise: v.elevation - low.elevation } : undefined,
      });
      this.grounds.set(k, g);
    }
    return g;
  }

  /** D'où regarder une pièce : calculé une fois, gardé pour la visite. */
  private spot(r: RoomView): Spot | null {
    const key = `${this.host.level()}:${r.id}`;
    let s = this.spots.get(key);
    if (s === undefined) {
      const g = this.ground();
      s = g.bestSpot(r.poly, g.passes(this.walker.at) ? this.walker.at : undefined) ?? g.bestSpot(r.poly);
      this.spots.set(key, s);
    }
    return s;
  }

  private mountLids() {
    this.lids.splice(0).forEach(disposeCeilings);
    const plan = this.host.plan(), k = this.host.level();
    for (const v of shownFloors(plan, k)) {
      const up = nextFloor(plan, v.index, 1), own = v.index === k;
      const g = buildCeilings(v.doc, up ? up.elevation - v.elevation : undefined, own), to = this.host.group(v.index);
      if (!to) continue;
      g.visible = !own || this.lidShown;
      to.add(g);
      g.updateMatrixWorld(true);
      this.lids.push(g);
    }
    this.host.shadows();
  }

  /** Vu d'au-dessus, le plafond de l'étage montré s'efface : on voit dedans. */
  private lid(y: number) {
    const v = this.view(), show = y < this.host.groundY() + v.elevation + (v.doc.wallHeight ?? 2.5);
    if (show === this.lidShown) return;
    this.lidShown = show;
    const own = this.lids[this.lids.length - 1];
    if (own) own.visible = show;
    this.host.shadows();
  }

  // ── La caméra ────────────────────────────────────────────────────────────

  private fov(): number {
    const aspect = this.host.camera.aspect || 1.6;
    const v = 2 * Math.atan(Math.tan(WIDE / 2) / aspect);
    return Math.min(78, Math.max(50, (v * 180) / Math.PI));
  }

  private pose(): Pose {
    const { host, walker: w } = this, c = Math.cos(w.pitch);
    const pos = new THREE.Vector3(w.x - host.origin.x, host.groundY() + w.alt + EYE, w.y - host.origin.y);
    const look = new THREE.Vector3(-Math.sin(w.yaw) * c, Math.sin(w.pitch), -Math.cos(w.yaw) * c).multiplyScalar(2).add(pos);
    return { pos, look, fov: this.fov() };
  }

  private put(p: Pose) {
    const { camera, target } = this.host;
    camera.position.copy(p.pos);
    target.copy(p.look);
    if (Math.abs(camera.fov - p.fov) > 1e-3 || camera.near !== NEAR) { camera.fov = p.fov; camera.near = NEAR; camera.updateProjectionMatrix(); }
    camera.lookAt(p.look);
    this.lid(p.pos.y);
    this.host.redraw();
  }

  private now(): Pose {
    const { camera, target } = this.host;
    return { pos: camera.position.clone(), look: target.clone(), fov: camera.fov };
  }

  private flyTo(to: () => Pose, via: THREE.Vector3, time: number, done: () => void, wait = 0) {
    this.glide = { from: this.now(), via, to, at: 0, time: calm() ? 0.01 : time, wait, done };
  }

  private stepGlide(dt: number) {
    const g = this.glide!;
    if (g.wait > 0) { g.wait -= dt; this.host.redraw(); return; }
    g.at = Math.min(1, g.at + dt / g.time);
    const k = smooth(g.at), b = g.to(), a = g.from, q = 1 - k;
    const pos = a.pos.clone().multiplyScalar(q * q).addScaledVector(g.via, 2 * q * k).addScaledVector(b.pos, k * k);
    // Le regard se pose avant les pieds.
    const l = smooth(Math.min(1, g.at * 1.25));
    this.put({ pos, look: a.look.clone().lerp(b.look, l), fov: a.fov + (b.fov - a.fov) * k });
    if (g.at >= 1) { this.glide = null; g.done(); }
  }

  /** Un clignement : la maison change pendant que l'écran est noir. */
  private blink(run: () => void) {
    this.walker.halt();
    this.curtain = { dark: this.curtain?.dark ?? 0, way: 1, run };
  }

  private stepCurtain(dt: number) {
    const c = this.curtain;
    if (!c) return;
    c.dark = Math.min(1, Math.max(0, c.dark + (c.way * dt) / (c.way > 0 ? 0.18 : 0.35)));
    this.shade.style.opacity = String(c.dark);
    if (c.way > 0 && c.dark >= 1) { c.run?.(); c.run = null; c.way = -1; }
    else if (c.way < 0 && c.dark <= 0) this.curtain = null;
    this.host.redraw();
  }

  // ── Entrer, sortir ───────────────────────────────────────────────────────

  private enter(room: string | null, wait = 0) {
    const { host, walker } = this, g = this.ground(), rooms = host.rooms(), alt = this.view().elevation;
    const way = !room && host.level() === 0 ? entranceOf(this.view().doc) : null;
    // Devant la porte, à trois pas, s'il y a de la place dehors.
    const outside = way && [3.4, 2.6, 1.9].map((d) => add(way.at, mul(way.out, d))).find((p) => g.passes(p) && g.path(p, add(way.at, mul(way.out, -1))));
    if (way && outside) {
      walker.put(outside, alt, yawTo(outside, way.at), -0.02);
      const to = this.pose(), via = to.pos.clone().add(new THREE.Vector3(way.out.x * 7, 3.6, way.out.y * 7)), ahead = mul(way.out, -1), hall = rooms.find((x) => x.id === way.room);
      // Un pas passé la porte, qui se referme derrière soi, en regardant devant.
      const p = [1.9, 1.7, 1.5, 1.3].map((d) => add(way.at, mul(ahead, d))).find((q) => g.passes(q) && g.path(outside, q)), arrival = p && { ...p, yaw: g.lookAhead(p, ahead) };
      if (arrival && hall && hall.area < 14) this.spots.set(`${host.level()}:${hall.id}`, arrival);
      this.flyTo(() => this.pose(), via, 2.1, () => {
        const s = arrival ?? (hall && this.spot(hall));
        if (this.tour) this.nextStop();
        else if (s) walker.go(g, s, { look: true, yaw: s.yaw });
        else walker.go(g, add(way.at, mul(ahead, 1.4)), { look: true });
      }, wait);
      return;
    }
    const r = rooms.find((x) => x.id === room) ?? rooms[0], s = r ? this.spot(r) : null;
    const at = s ?? g.nearest(add(host.origin, { x: 0, y: 0 }), undefined, 30) ?? host.origin;
    walker.put(at, alt, s?.yaw ?? 0);
    const to = this.pose();
    this.flyTo(() => this.pose(), new THREE.Vector3(to.pos.x, Math.max(host.camera.position.y * 0.55, to.pos.y + 4), to.pos.z), 1.7, () => { if (this.tour) this.nextStop(); }, wait);
  }

  /** Ressort par le haut : la maison entière réapparaît. */
  leave() {
    if (this.leaving) return;
    this.leaving = true;
    if (!this.film) this.stopTour();
    this.tour = null;
    this.walker.halt();
    this.hover = null;
    this.goal = null;
    this.ring.visible = false;
    this.bar.classList.add('ow-hidden');
    // La vidéo se termine sur la maison entière, tous ses étages posés.
    const top = this.host.levels().reduce((m, v) => (v.elevation > this.view(m).elevation ? v.index : m), 0);
    const end = this.film ? top : this.home;
    if (this.host.level() === end) { this.rise(); return; }
    this.blink(() => {
      this.showLevel(end);
      // On réapparaît au-dessus du toit, déjà en train de s'éloigner.
      const o = this.host.overview(this.saved.fov);
      this.put({ pos: o.target.clone().lerp(o.pos, 0.55), look: o.target, fov: this.saved.fov });
      this.rise();
    });
  }

  private rise() {
    const from = this.now(), to = this.host.overview(this.saved.fov);
    const end = { pos: to.pos, look: to.target, fov: this.saved.fov };
    this.flyTo(() => end, new THREE.Vector3(from.pos.x, from.pos.y + (to.pos.y - from.pos.y) * 0.75, from.pos.z), 1.8, () => {
      if (!this.film) { this.host.close(); return; }
      // Un dernier instant sur la maison entière, puis le fichier.
      this.flyTo(() => end, end.pos, 1.2, () => { this.stopFilm(true); this.host.close(); });
    });
  }

  // ── Aller quelque part ───────────────────────────────────────────────────

  private get busy(): boolean { return !!this.glide || !!this.curtain?.run || this.climbing || this.leaving; }

  /** La barre des pièces : on y va à pied, par les portes. */
  goRoom(id: string) {
    const r = this.host.rooms().find((x) => x.id === id), s = r && this.spot(r);
    if (!s || this.busy || this.film) return;
    this.stopTour();
    this.walkTo(s);
  }

  private walkTo(s: Spot, done?: () => void) {
    const { walker } = this, g = this.ground();
    this.goal = s;
    if (calm() || !walker.go(g, s, { look: true, yaw: s.yaw, done: () => { this.goal = null; done?.(); } })) {
      this.blink(() => { walker.put(s, this.view().elevation, s.yaw); this.goal = null; this.put(this.pose()); done?.(); });
    }
  }

  /** Un autre niveau : par l'escalier s'il y en a un, sinon en un clignement. */
  goLevel(k: number, done?: () => void) {
    const from = this.host.level();
    if (k === from || (this.busy && !done) || (this.film && !done)) return;
    if (!done) this.stopTour();
    const plan = this.host.plan(), way = this.view(k).elevation > this.view().elevation ? 1 : -1, next = nextFloor(plan, from, way), g = this.ground();
    const flight = next?.index === k ? (way > 0 ? g.up : g.down).find((f) => this.reaches(f, way > 0)) : undefined;
    if (flight && this.take(flight, way > 0, done)) return;
    this.blink(() => {
      this.showLevel(k);
      const back = nextFloor(plan, k, way > 0 ? -1 : 1)?.index === from ? (way > 0 ? this.ground().down : this.ground().up)[0] : undefined;
      const end = back && (way > 0 ? back.line[back.line.length - 1] : back.line[0]);
      const big = this.host.rooms()[0], s = (big && this.spot(big)) || null, at = (end && this.ground().nearest(end, undefined, 1.2)) ?? s ?? this.host.origin;
      this.walker.put(at, this.view().elevation, s ? (end ? yawTo(at, s) : s.yaw) : 0);
      this.put(this.pose());
      done?.();
    });
  }

  private reaches(f: Flight, up: boolean): boolean {
    const g = this.ground(), p = up ? f.line[0] : f.line[f.line.length - 1];
    return !!g.path(this.walker.at, g.passes(p) ? p : g.nearest(p, this.walker.at, 0.6) ?? p);
  }

  /** Prend l'escalier. Vers une cave, la maison se rebâtit pendant un clignement : elle se montre seule. */
  private take(f: Flight, up: boolean, done?: () => void): boolean {
    const { host, walker } = this, from = host.level(), to = nextFloor(host.plan(), from, up ? 1 : -1);
    if (!to) return false;
    const low = up ? this.view() : to, dark = low.elevation < -0.01;
    const g = this.ground(), done2 = () => { this.climbing = false; if (!up) this.showLevel(to.index); this.settle(); done?.(); };
    const foot = f.line[up ? 0 : f.line.length - 1];
    if (dark || calm()) {
      const go = () => {
        this.blink(() => {
          this.showLevel(to.index);
          const end = f.line[up ? f.line.length - 1 : 0], near = this.ground().nearest(end, undefined, 1.5) ?? end;
          const away = f.line[up ? f.line.length - 3 : 2];
          walker.put(near, to.elevation, yawTo(away, near));
          this.climbing = false;
          this.put(this.pose());
          done?.();
        });
      };
      const p = g.passes(foot) ? foot : g.nearest(foot, walker.at, 0.6);
      if (!p) return false;
      this.climbing = true;
      if (calm() || !walker.go(g, p, { look: true, yaw: yawTo(foot, f.line[up ? 2 : f.line.length - 3]), done: go })) go();
      return true;
    }
    this.climbing = walker.climb(g, f, up, low.elevation, { onto: up ? () => this.showLevel(to.index) : undefined, done: done2 });
    return this.climbing;
  }

  private showLevel(k: number) {
    this.host.showLevel(k);
    this.mapKey = '';
    this.mountLids();
    this.room = undefined;
  }

  /** En haut des marches : un pas de côté si l'on est contre un mur. */
  private settle() {
    const g = this.ground(), w = this.walker;
    w.alt = this.view().elevation;
    if (!g.stands(w.at)) { const p = g.nearest(w.at, undefined, 1); if (p && !this.tour) w.go(g, p); }
  }

  // ── La visite guidée ─────────────────────────────────────────────────────

  private key = (k: number, id: string) => `${k}:${id}`;

  /** Les pièces d'un niveau qui valent un arrêt. */
  private stops(k: number): RoomView[] {
    const all = this.host.level() === k ? this.host.rooms() : [];
    return all.filter((r) => r.area >= 3);
  }

  guide(film: boolean) {
    if (this.film) return;
    if (this.tour) { this.stopTour(); if (!film) return; }
    if (this.busy && !film) return;
    const levels = [...this.host.levels()].sort((a, b) => a.elevation - b.elevation), at = film ? 0 : this.host.level(), h = this.view(at).elevation;
    this.tour = {
      seen: new Set(), hold: 0, yaw: 0,
      levels: [at, ...levels.filter((v) => v.elevation > h).map((v) => v.index), ...levels.filter((v) => v.elevation < h).reverse().map((v) => v.index)],
      total: Math.max(1, this.host.levels().reduce((n, v) => n + v.doc.rooms.length, 0)),
    };
    this.paintTour();
    if (!film) { this.nextStop(); return; }
    this.blink(() => {
      this.glide = null;
      this.climbing = false;
      if (this.host.level() !== 0) this.showLevel(0);
      const o = this.host.overview(this.saved.fov);
      this.put({ pos: o.pos, look: o.target, fov: this.saved.fov });
      try {
        this.film = new Film(this.host.canvas.width, this.host.canvas.height);
        this.filmBtn.classList.add('ow-rec');
        this.paintTour();
        this.say(t('visitTitle'), t('visitFilming'));
      } catch (e) {
        console.warn('[Owlnest] video', e);
        this.host.toast(t('replayFilmNo'), true);
      }
      this.enter(null, 1.3);
    });
  }

  private nextStop() {
    const tour = this.tour;
    if (!tour || this.closed) return;
    const { host, walker } = this, k = host.level(), g = this.ground();
    const left = this.stops(k).filter((r) => !tour.seen.has(this.key(k, r.id))).map((r) => ({ r, s: this.spot(r) })).filter((x): x is { r: RoomView; s: Spot } => !!x.s);
    if (left.length) {
      const far = g.reach(walker.at, left.map((x) => x.s));
      let i = 0;
      far.forEach((d, j) => { if (d < far[i]) i = j; });
      const { r, s } = left[i];
      this.walkTo(s, () => {
        if (this.tour !== tour) return;
        tour.seen.add(this.key(k, r.id));
        tour.hold = r.area > 18 ? 3 : 2.1;
        tour.yaw = s.yaw;
      });
      return;
    }
    tour.levels = tour.levels.filter((x) => x !== k);
    const to = tour.levels[0];
    if (to === undefined) { this.leave(); return; }
    this.goLevel(to, () => this.nextStop());
  }

  private stepTour(dt: number) {
    const tour = this.tour;
    if (!tour || tour.hold <= 0) return;
    // Un regard lent d'un côté de la pièce à l'autre.
    this.walker.face(tour.yaw + (tour.hold > 1.2 ? 0.26 : -0.22), -0.06, 0.95);
    tour.hold -= dt;
    if (tour.hold <= 0) { tour.hold = 0; this.nextStop(); }
  }

  private stopTour() {
    if (!this.tour) return;
    this.tour = null;
    if (!this.climbing) this.walker.halt();
    this.stopFilm(false);
    this.paintTour();
  }

  private stopFilm(keep: boolean) {
    const film = this.film;
    if (!film) return;
    this.film = null;
    this.filmBtn.classList.remove('ow-rec');
    const { toast } = this.host;
    void film.finish(keep ? `owlnest-${new Date().toISOString().slice(0, 10)}` : null)
      .then((kept) => { if (kept) toast(t('replayFilmReady')); })
      .catch((e) => { console.warn('[Owlnest] video', e); toast(t('replayFilmNo'), true); });
  }

  /** Une image vient d'être dessinée : la vidéo la prend. */
  rendered() {
    if (!this.film) return;
    const whole = this.leaving || (!!this.glide && !this.room), rooms = this.host.levels().reduce((n, v) => n + v.doc.rooms.length, 0);
    const r = whole ? null : this.host.rooms().find((x) => x.id === this.room);
    this.film.add(this.host.canvas, {
      clock: r?.name ?? (whole ? t('visitHome') : t('visitOutside')),
      date: r ? this.area(r) : t('visitRooms').replace('{n}', String(rooms)),
      part: this.leaving ? 1 : (this.tour?.seen.size ?? 0) / (this.tour?.total ?? 1), told: null, ink: '',
      dim: this.curtain?.dark ?? 0,
    });
  }

  /** De 0 (dehors) à 1 (à l'intérieur) : l'œil s'habitue, en une demi-seconde. */
  private indoor = 0;

  /**
   * L'éclairage d'une image vue de l'intérieur. La fonction rendue remet tout :
   * le ciel, la météo et la nuit restent réglés par la carte, on n'y touche que
   * le temps du dessin.
   */
  lit(hemi: THREE.HemisphereLight, renderer: THREE.WebGLRenderer, night: boolean): () => void {
    const k = this.indoor;
    if (k < 0.01) return () => {};
    const ground = hemi.groundColor.clone(), { intensity } = hemi, exposure = renderer.toneMappingExposure;
    hemi.groundColor.lerp(hemi.color.clone().multiply(BOUNCE).multiplyScalar(night ? 0.55 : 0.66), k);
    hemi.intensity *= 1 + (night ? 0.1 : 0.62) * k;
    renderer.toneMappingExposure *= 1 + (night ? 0 : 0.24) * k;
    return () => {
      hemi.groundColor.copy(ground);
      hemi.intensity = intensity;
      renderer.toneMappingExposure = exposure;
    };
  }

  private adapt(dt: number) {
    const v = this.view(), { y } = this.host.camera.position;
    // De la rue, la cage d'escalier dépasserait du toit.
    const shaft = this.lids[this.lids.length - 1]?.getObjectByName(SHAFT_NAME), indoors = !!this.room;
    if (shaft && shaft.visible !== indoors) { shaft.visible = indoors; this.host.shadows(); this.host.redraw(); }
    const inside = this.lidShown && (this.host.level() !== 0 || !!this.room) && y > this.host.groundY() + v.elevation - 0.5 ? 1 : 0;
    if (Math.abs(inside - this.indoor) < 0.004) { this.indoor = inside; return; }
    this.indoor += (inside - this.indoor) * (1 - Math.exp(-dt / 0.35));
    this.host.redraw();
  }

  /** La carte a changé de taille : le champ de vision suit. */
  resized() { if (!this.glide) this.put(this.pose()); this.mapKey = ''; }

  // ── À chaque image ───────────────────────────────────────────────────────

  step(dt: number) {
    if (this.closed) return;
    this.stepCurtain(dt);
    if (this.closed) return;
    this.adapt(dt);
    if (this.glide) { this.stepGlide(dt); this.where(); this.paintMap(); return; }
    if (this.curtain?.way === 1) return;
    const g = this.ground(), { walker, host } = this;
    walker.keys = this.driven();
    this.stepTour(dt);
    const level = host.level(), moved = walker.step(dt, g, (id) => host.openness(id));
    if (this.closed) return;
    const wants = walker.wants(level === host.level() ? g : this.ground()), key = wants.join();
    if (key !== this.held) { this.held = key; host.hold(wants); host.redraw(); }
    if (moved && !this.glide) { this.put(this.pose()); this.fresh = this.fresh && !walker.speed; }
    this.aimRing();
    this.where();
    this.paintMap();
  }

  /** Une pastille se voit-elle d'ici ? Celle d'une autre pièce reste derrière son mur. */
  shows(name: string, x: number, z: number): boolean {
    if (this.glide) return false;
    const now = performance.now();
    if (now - this.sightAt > 160) { this.sight.clear(); this.sightAt = now; }
    let seen = this.sight.get(name);
    if (seen === undefined) {
      const p = { x: x + this.host.origin.x, y: z + this.host.origin.y }, w = this.walker, d = Math.hypot(p.x - w.x, p.y - w.y);
      seen = d < 9 && this.ground().sees(w.at, p, (id) => this.host.openness(id) < 0.5);
      this.sight.set(name, seen);
    }
    return seen;
  }

  private area(r: RoomView): string {
    const m = getLang() === 'en' ? 'en' : getLang();
    return `${new Intl.NumberFormat(m, { maximumFractionDigits: r.area < 10 ? 1 : 0 }).format(r.area)} m²`;
  }

  private where() {
    const { walker: w, host } = this;
    let best: RoomView | null = null;
    for (const r of host.rooms()) if (pointInPolygon(w.at, r.poly) && (!best || r.area < best.area)) best = r;
    // Dans une porte ou un placard, on reste dans la pièce qu'on quitte.
    const id = best?.id ?? (this.ground().gateAt(w.at) || (host.level() !== 0 && this.room) ? this.room : null) ?? null;
    if (id !== this.room) { this.room = id; this.mapKey = ''; if (!this.glide) host.entered(id); }
    if (this.film) return;
    // La maison vit pendant la visite : une lampe qu'on allume se compte aussitôt, sans tout relire à chaque image.
    const now = performance.now();
    if (id === this.told.id && now - this.told.at < 300) return;
    this.told = { id, at: now };
    const r = host.rooms().find((x) => x.id === id);
    const about = r ? [this.area(r), host.about(r.id)].filter(Boolean).join(' · ') : '';
    this.say(r?.name ?? t('visitOutside'), this.fresh && !this.tour ? t(touchy() ? 'visitHintTouch' : 'visitHintMouse') : about);
  }

  private say(name: string, info: string) {
    if (this.name.textContent !== name) this.name.textContent = name;
    if (this.info.textContent !== info) this.info.textContent = info;
  }

  // ── Les gestes ───────────────────────────────────────────────────────────

  private aimAt(x: number, y: number): Aim | null {
    const r = this.host.canvas.getBoundingClientRect(), { camera } = this.host;
    if (!r.width || !r.height) return null;
    const d = new THREE.Vector3(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1, 0.5).unproject(camera).sub(camera.position).normalize();
    return this.ground().aim(this.walker.at, EYE, { x: d.x, y: d.z, h: d.y }, (id) => this.host.openness(id) < 0.5);
  }

  /** L'endroit où un geste mènerait. */
  private place(a: Aim): Pt | null {
    if (a.kind === 'stairs') return a.at;
    const g = this.ground();
    return g.nearest(a.at, this.walker.at, a.kind === 'floor' ? 2.5 : 1.6);
  }

  private tap(x: number, y: number) {
    if (this.busy || this.film || this.host.touch(x, y)) return;
    const a = this.aimAt(x, y);
    if (!a) return;
    const g = this.ground(), { walker } = this;
    if (a.kind === 'stairs') {
      const f = (a.up ? g.up : g.down).find((q) => q.id === a.id);
      if (f && this.take(f, a.up)) return;
    }
    const p = this.place(a);
    if (!p) { this.host.toast(t('visitNoWay')); return; }
    if (calm()) { this.blink(() => { walker.put(p, this.view().elevation, walker.yaw); this.put(this.pose()); }); return; }
    this.goal = p;
    // Tout droit, on garde les yeux où ils sont ; autour d'un mur, on regarde où l'on va.
    const turns = a.kind === 'gate' || !g.sees(walker.at, p, () => false);
    if (!walker.go(g, p, { look: turns, done: () => { this.goal = null; } })) { this.goal = null; this.host.toast(t('visitNoWay')); }
  }

  /** L'anneau posé au sol : où l'on irait, ou bien où l'on va. */
  private aimRing() {
    const { ring, host } = this;
    let at = this.tour ? null : this.goal;
    if (!at && this.hover && !this.busy && !this.press && !this.film && !this.tour) {
      const a = this.aimAt(this.hover.x, this.hover.y);
      at = a && this.place(a);
      if (a?.kind === 'gate' && a.gate) at = add(a.gate.at, mul(a.gate.normal, ((this.walker.x - a.gate.at.x) * a.gate.normal.x + (this.walker.y - a.gate.at.y) * a.gate.normal.y > 0 ? 1 : -1) * 0.45));
    }
    const show = !!at;
    if (!show && !ring.visible) return;
    if (at) {
      const x = at.x - host.origin.x, z = at.y - host.origin.y, y = host.groundY() + this.view().elevation + 0.02;
      const pulse = this.goal ? 1 + 0.12 * Math.sin(performance.now() / 170) : 1;
      if (ring.visible && Math.abs(ring.position.x - x) + Math.abs(ring.position.z - z) < 1e-3 && Math.abs(ring.scale.x - pulse) < 1e-3) return;
      ring.position.set(x, y, z);
      ring.scale.setScalar(pulse);
    }
    ring.visible = show;
    host.redraw();
  }

  private driven() {
    const on = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    return {
      ahead: on('ArrowUp', 'KeyW') - on('ArrowDown', 'KeyS'),
      side: on('KeyD') - on('KeyA'),
      turn: on('ArrowRight', 'KeyE') - on('ArrowLeft', 'KeyQ'),
      hurry: !!on('ShiftLeft', 'ShiftRight'),
    };
  }

  private listen() {
    const c = this.host.canvas;
    const on = (el: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as unknown as EventListener, opts);
      this.off.push(() => el.removeEventListener(type, fn as unknown as EventListener, opts));
    };
    on(c, 'pointerdown', (e: PointerEvent) => {
      if (e.button || this.glide || this.film) return;
      if (this.press) { this.press.moved = true; return; }
      this.stopTour();
      this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp, moved: false };
      try { c.setPointerCapture(e.pointerId); } catch { /* pointeur déjà parti */ }
    });
    on(c, 'pointermove', (e: PointerEvent) => {
      const p = this.press;
      if (!p) { this.hover = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null; return; }
      if (e.pointerId !== p.id) return;
      if (!p.moved && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 7) p.moved = true;
      if (p.moved) {
        // L'image suit le doigt, comme si on tenait le mur.
        const v = (this.host.camera.fov * Math.PI) / 180, per = v / Math.max(1, c.clientHeight);
        this.walker.look((e.clientX - p.x) * per * 1.1, (e.clientY - p.y) * per);
      }
      p.x = e.clientX;
      p.y = e.clientY;
    });
    const up = (e: PointerEvent) => {
      const p = this.press;
      if (!p || e.pointerId !== p.id) return;
      this.press = null;
      if (e.type === 'pointerup' && !p.moved && e.timeStamp - p.t < 600) this.tap(e.clientX, e.clientY);
    };
    on(c, 'pointerup', up);
    on(c, 'pointercancel', up);
    on(c, 'pointerleave', () => { this.hover = null; });
    on(c, 'wheel', (e: WheelEvent) => {
      e.preventDefault();
      if (this.busy || this.film) return;
      this.stopTour();
      this.walker.nudge(e.deltaY < 0 ? 0.55 : -0.55);
      this.goal = null;
    }, { passive: false });
    // Sur la fenêtre, avant tout le monde : « A » et « E » sont des raccourcis de Home Assistant.
    const KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight', 'Escape']);
    const typing = (e: Event) => { const el = e.composedPath()[0] as HTMLElement | undefined; return !!el?.matches?.('input, textarea, select, [contenteditable], [contenteditable] *'); };
    on(window, 'keydown', (e: KeyboardEvent) => {
      if (!KEYS.has(e.code) || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      // Dans la barre, les flèches et Échap gardent leur rôle, sauf pour quitter.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') { this.leave(); return; }
      if (this.film || this.leaving) return;
      if (!e.code.startsWith('Shift')) { this.stopTour(); if (!this.climbing && this.walker.walking) this.walker.halt(); this.goal = null; }
      this.keys.add(e.code);
    }, { capture: true });
    on(window, 'keyup', (e: KeyboardEvent) => { this.keys.delete(e.code); }, { capture: true });
    on(window, 'blur', () => this.keys.clear());
  }

  // ── La barre ─────────────────────────────────────────────────────────────

  private build(): HTMLDivElement {
    const bar = document.createElement('div');
    bar.className = 'ow-surface ow-mode ow-visit';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', t('visitTitle'));
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.map.className = 'ow-minimap';
    this.map.setAttribute('role', 'img');
    this.map.setAttribute('aria-label', t('visitMap'));
    this.map.title = t('visitMap');
    this.map.addEventListener('click', (e) => { e.stopPropagation(); this.tapMap(e); });
    const where = document.createElement('div');
    where.className = 'ow-where';
    where.setAttribute('aria-live', 'polite');
    where.append(this.name, this.info);
    const tools = document.createElement('div');
    tools.className = 'ow-tools';
    this.tourBtn.type = 'button';
    this.tourBtn.className = 'ow-btn';
    this.tourBtn.addEventListener('click', (e) => { e.stopPropagation(); this.guide(false); });
    tools.append(this.tourBtn);
    const ib = (el: HTMLButtonElement, name: string, label: string, run: () => void) => {
      el.type = 'button';
      el.className = 'ow-ib';
      el.title = label;
      el.setAttribute('aria-label', label);
      el.append(icon(name, 18));
      el.addEventListener('click', (e) => { e.stopPropagation(); run(); });
      return el;
    };
    if (canFilm()) tools.append(ib(this.filmBtn, 'film', t('visitFilm'), () => { if (this.film) this.leave(); else this.guide(true); }));
    const close = ib(document.createElement('button'), 'close', t('visitClose'), () => { this.stopTour(); this.leave(); });
    close.classList.add('ow-x');
    tools.append(close);
    bar.append(this.map, where, tools);
    this.paintTour();
    return bar;
  }

  private paintTour() {
    this.tourBtn.replaceChildren(icon(this.tour ? 'pause' : 'play', 15), document.createTextNode(t(this.tour ? 'visitTourStop' : 'visitTour')));
    this.tourBtn.disabled = !!this.film;
  }

  /** Du plan vers la petite carte. */
  private mapFit(): { k: number; x: number; y: number; w: number; h: number } | null {
    const w = this.map.clientWidth, h = this.map.clientHeight, { nodes } = this.view().doc;
    if (!w || !h || !nodes.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    const k = Math.min((w - 14) / Math.max(0.5, x1 - x0), (h - 14) / Math.max(0.5, y1 - y0));
    return { k, x: w / 2 - ((x0 + x1) / 2) * k, y: h / 2 - ((y0 + y1) / 2) * k, w, h };
  }

  private tapMap(e: MouseEvent) {
    const f = this.mapFit(), r = this.map.getBoundingClientRect();
    if (!f || this.busy || this.film) return;
    const p = { x: (e.clientX - r.left - f.x) / f.k, y: (e.clientY - r.top - f.y) / f.k };
    this.stopTour();
    const g = this.ground(), room = this.host.rooms().find((x) => pointInPolygon(p, x.poly)), at = g.nearest(p, this.walker.at, 2);
    const s = room && room.id !== this.room ? this.spot(room) : null;
    if (at) this.walkTo({ ...at, yaw: s ? yawTo(at, s) : yawTo(this.walker.at, at) });
  }

  private paintMap() {
    const now = performance.now();
    if (now - this.mapAt < 60) return;
    const f = this.mapFit(), dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    if (!f) return;
    this.mapAt = now;
    const key = `${this.host.level()}:${this.room}:${f.w}x${f.h}`, css = getComputedStyle(this.bar);
    const ink = css.getPropertyValue('--ow-text').trim() || '#e2e8f0', acc = css.getPropertyValue('--ow-acc').trim() || '#38bdf8';
    if (key !== this.mapKey || !this.mapBack) { this.mapKey = key; this.mapBack = this.mapPlan(f, dpr, ink, acc); }
    const c = this.map, ctx = c.getContext('2d');
    if (!ctx) return;
    if (c.width !== this.mapBack.width || c.height !== this.mapBack.height) { c.width = this.mapBack.width; c.height = this.mapBack.height; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(this.mapBack, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = this.walker, x = Math.min(f.w - 6, Math.max(6, f.x + w.x * f.k)), y = Math.min(f.h - 6, Math.max(6, f.y + w.y * f.k));
    if (this.goal) {
      ctx.fillStyle = acc;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(f.x + this.goal.x * f.k, f.y + this.goal.y * f.k, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.translate(x, y);
    ctx.rotate(-w.yaw);
    const cone = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
    cone.addColorStop(0, acc);
    cone.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cone;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 24, -Math.PI / 2 - 0.62, -Math.PI / 2 + 0.62);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = acc;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private mapPlan(f: { k: number; x: number; y: number; w: number; h: number }, dpr: number, ink: string, acc: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = Math.round(f.w * dpr);
    c.height = Math.round(f.h * dpr);
    const ctx = c.getContext('2d')!, { doc } = this.view();
    ctx.setTransform(dpr * f.k, 0, 0, dpr * f.k, dpr * f.x, dpr * f.y);
    for (const r of this.host.rooms()) {
      ctx.beginPath();
      r.poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.globalAlpha = r.id === this.room ? 0.36 : 0.12;
      ctx.fillStyle = r.id === this.room ? acc : ink;
      ctx.fill();
    }
    const at = new Map(doc.nodes.map((n) => [n.id, n]));
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = ink;
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.5 / f.k;
    for (const w of doc.walls) {
      const a = at.get(w.a), b = at.get(w.b);
      if (!a || !b || w.height === 0) continue;
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      // Le mur s'interrompt à chaque porte.
      let from = 0;
      const line = (s: number, e: number) => { if (e - s < 0.05) return; ctx.beginPath(); ctx.moveTo(a.x + ux * s, a.y + uy * s); ctx.lineTo(a.x + ux * e, a.y + uy * e); ctx.stroke(); };
      for (const o of doc.openings.filter((x) => x.wall === w.id && x.kind !== 'window').sort((p, q) => p.offset - q.offset)) { line(from, o.offset - o.width / 2); from = o.offset + o.width / 2; }
      line(from, L);
    }
    ctx.globalAlpha = 1;
    return c;
  }

  dispose() {
    if (this.closed) return;
    this.closed = true;
    this.tour = null;
    this.stopFilm(false);
    this.off.splice(0).forEach((f) => f());
    this.bar.remove();
    this.shade.remove();
    this.ring.removeFromParent();
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
    this.lids.splice(0).forEach(disposeCeilings);
    this.host.hold([]);
    const { camera } = this.host;
    camera.fov = this.saved.fov;
    camera.near = this.saved.near;
    camera.updateProjectionMatrix();
    this.host.shadows();
    this.host.redraw();
  }
}
