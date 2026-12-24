/**
 * walk/walker.ts — le visiteur : où il est, où il regarde, comment il marche.
 *
 * Il suit un chemin à l'allure d'un pas, ralentit avant de s'arrêter, attend
 * qu'une porte s'ouvre, tourne la tête vers où il va. Ou bien on le conduit au
 * clavier. Aucune 3D ici : la carte lit sa position et y met la caméra.
 */
import type { Pt } from '../plan/geometry';
import { aheadOf, type Flight, type Gate, type Ground, yawTo } from './ground';

/** Hauteur des yeux, en mètres. */
export const EYE = 1.6;
const STROLL = 1.55;
const HURRY = 2.5;
const STAIRS = 1.05;
const ACCEL = 3.2;
/** On attend une porte à cette distance, pour qu'elle s'ouvre sans nous toucher. */
const WAIT = 1.05;
const TILT = 1.25;

export interface Step { x: number; y: number; alt: number }

interface Route {
  pts: Step[];
  /** Distance parcourue à chaque point. */
  at: number[];
  gates: { gate: Gate; s: number }[];
  /** La tête suit le chemin. Sinon elle reste où l'on regardait. */
  look: boolean;
  /** Où regarder en arrivant. */
  yaw?: number;
  marks: { s: number; run: () => void }[];
  done?: () => void;
}

const turn = (a: number) => { const r = (a + Math.PI) % (2 * Math.PI); return (r < 0 ? r + 2 * Math.PI : r) - Math.PI; };

export class Walker {
  x = 0;
  y = 0;
  /** Hauteur du sol sous ses pieds, au-dessus du rez-de-chaussée. */
  alt = 0;
  yaw = 0;
  pitch = 0;
  speed = 0;
  /** Ce que demandent les touches : de -1 à 1. */
  keys = { ahead: 0, side: 0, turn: 0, hurry: false };
  private yawGoal = 0;
  private pitchGoal = 0;
  /** Vitesse à laquelle la tête rejoint où elle va : vive à la main, posée en marchant. */
  private ease = 0.3;
  private route: Route | null = null;
  private s = 0;
  private push = 0;
  private vx = 0;
  private vy = 0;

  get walking(): boolean { return !!this.route; }
  get at(): Pt { return { x: this.x, y: this.y }; }
  /** Où il va, s'il va quelque part. */
  get goal(): Pt | null { return this.route?.pts[this.route.pts.length - 1] ?? null; }

  put(p: Pt, alt: number, yaw: number, pitch = -0.05) {
    this.x = p.x;
    this.y = p.y;
    this.alt = alt;
    this.yaw = this.yawGoal = yaw;
    this.pitch = this.pitchGoal = pitch;
    this.halt();
  }

  /** S'arrête là où il est, et garde la tête où elle est. */
  halt() {
    this.route = null;
    this.speed = 0;
    this.push = 0;
    this.vx = this.vy = 0;
  }

  /** Marche jusqu'à un point du niveau. `false` : aucun passage. */
  go(ground: Ground, to: Pt, opts: { look?: boolean; yaw?: number; done?: () => void } = {}): boolean {
    const line = ground.path(this.at, to);
    if (!line) return false;
    this.follow(ground, line.map((p) => ({ ...p, alt: this.alt })), opts);
    return true;
  }

  /**
   * Prend un escalier, d'un bout à l'autre : au pied (`onto`), la maison montre
   * le niveau où l'on va. `up` : on monte. Les hauteurs du chemin sont celles
   * de la maison entière, le niveau peut changer en route.
   */
  climb(ground: Ground, flight: Flight, up: boolean, low: number, opts: { onto?: () => void; done?: () => void } = {}): boolean {
    const steps = flight.line.map((p) => ({ x: p.x, y: p.y, alt: low + p.h }));
    if (!up) steps.reverse();
    const line = ground.path(this.at, steps[0]);
    if (!line) return false;
    const before = line.map((p) => ({ ...p, alt: this.alt }));
    this.follow(ground, [...before, ...steps.slice(1)], { look: true, done: opts.done });
    const r = this.route!;
    if (opts.onto) r.marks.push({ s: r.at[before.length - 1] - 0.05, run: opts.onto });
    return true;
  }

  private follow(ground: Ground, pts: Step[], opts: { look?: boolean; yaw?: number; done?: () => void }) {
    const at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    const gates: Route['gates'] = [];
    // Les portes du chemin, dans l'ordre, au milieu de leur traversée.
    let inside: { gate: Gate; from: number } | null = null;
    const total = at[at.length - 1];
    for (let s = 0; s <= total + 0.05; s += 0.05) {
      const p = along(pts, at, Math.min(s, total)), g = p.alt === pts[0].alt ? ground.gateAt(p) : null;
      if (inside && g !== inside.gate) { gates.push({ gate: inside.gate, s: (inside.from + s) / 2 }); inside = null; }
      if (g && !inside) inside = { gate: g, from: s };
    }
    if (inside) gates.push({ gate: inside.gate, s: total });
    this.route = { pts, at, gates, look: opts.look ?? false, yaw: opts.yaw, marks: [], done: opts.done };
    this.s = 0;
    this.push = 0;
    this.ease = 0.38;
  }

  /** Tourne la tête à la main : elle ne suit plus le chemin. */
  look(dyaw: number, dpitch: number) {
    if (this.route) this.route.look = false;
    this.yawGoal += dyaw;
    this.pitchGoal = Math.max(-TILT, Math.min(TILT, this.pitchGoal + dpitch));
    this.ease = 0.045;
  }

  /** Tourne la tête vers une direction, sans se presser. */
  face(yaw: number, pitch = -0.05, ease = 0.5) {
    this.yawGoal = this.yaw + turn(yaw - this.yaw);
    this.pitchGoal = pitch;
    this.ease = ease;
  }

  /** Un coup de molette : quelques pas en avant ou en arrière. */
  nudge(by: number) {
    if (this.route) this.halt();
    this.push = Math.max(-1.6, Math.min(1.6, this.push + by));
  }

  /** Les portes qui doivent être ouvertes en ce moment. */
  wants(ground: Ground): string[] {
    const r = this.route;
    if (r) return r.gates.filter((g) => g.gate.leaf && g.s > this.s - 0.95 && g.s < this.s + 2.6).map((g) => g.gate.id);
    const d = aheadOf(this.yaw);
    return ground.gates.filter((g) => {
      if (!g.leaf) return false;
      const x = g.at.x - this.x, y = g.at.y - this.y, far = Math.hypot(x, y);
      return far < 0.75 || (far < 1.6 && (x * d.x + y * d.y) / far > 0.6);
    }).map((g) => g.id);
  }

  /** Avance. `opened` dit de combien une porte est ouverte (de 0 à 1). `true` : quelque chose a bougé. */
  step(dt: number, ground: Ground, opened: (id: string) => number): boolean {
    const moved = this.route ? this.along(dt, opened) : this.drive(dt, ground, opened);
    const k = 1 - Math.exp(-dt / this.ease);
    const dy = this.yawGoal - this.yaw, dp = this.pitchGoal - this.pitch;
    this.yaw += dy * k;
    this.pitch += dp * k;
    if (Math.abs(dy) + Math.abs(dp) < 1e-4) return moved;
    return true;
  }

  private along(dt: number, opened: (id: string) => number): boolean {
    const r = this.route!, total = r.at[r.at.length - 1], left = total - this.s;
    let stop = left;
    const next = r.gates.find((g) => g.gate.leaf && g.s > this.s + 0.15);
    if (next && opened(next.gate.id) < 0.72) stop = Math.min(stop, Math.max(0, next.s - WAIT - this.s));
    const here = along(r.pts, r.at, this.s), soon = along(r.pts, r.at, Math.min(total, this.s + 0.4));
    const stairs = Math.abs(soon.alt - here.alt) > 0.02;
    const top = stairs ? STAIRS : this.keys.hurry || total > 6.5 ? HURRY : STROLL;
    this.speed = Math.min(top, this.speed + ACCEL * dt, Math.sqrt(2 * ACCEL * stop) + 0.02);
    this.s = Math.min(total, this.s + Math.min(this.speed * dt, Math.max(stop, 0)));
    const p = along(r.pts, r.at, this.s);
    this.x = p.x;
    this.y = p.y;
    this.alt = p.alt;
    for (const m of r.marks.filter((x) => x.s <= this.s)) { r.marks.splice(r.marks.indexOf(m), 1); m.run(); }
    if (this.route !== r) return true;
    if (r.look) {
      if (r.yaw !== undefined && total - this.s < 1.1) this.face(r.yaw, -0.05, 0.42);
      else {
        // On regarde où l'on sera dans un instant, pas le prochain pas.
        const q = along(r.pts, r.at, Math.min(total, this.s + 1.15));
        if (Math.hypot(q.x - p.x, q.y - p.y) > 0.25) {
          const climb = q.alt - p.alt;
          this.face(yawTo(p, q), stairs ? Math.max(-0.5, Math.min(0.16, climb * 0.35 - 0.05)) : -0.05, 0.34);
        }
      }
    }
    if (total - this.s < 0.012) {
      this.route = null;
      this.speed = 0;
      r.done?.();
    }
    return true;
  }

  private drive(dt: number, ground: Ground, opened: (id: string) => number): boolean {
    const { keys } = this;
    if (keys.turn) { this.yawGoal -= keys.turn * 1.9 * dt; this.ease = 0.08; }
    const d = aheadOf(this.yaw), L = Math.hypot(keys.ahead, keys.side) || 1, top = keys.hurry ? HURRY * 1.3 : STROLL * 1.15;
    let gx = ((d.x * keys.ahead - d.y * keys.side) / L) * top, gy = ((d.y * keys.ahead + d.x * keys.side) / L) * top;
    if (this.push) {
      const by = Math.sign(this.push) * Math.min(Math.abs(this.push), 2.4 * dt);
      this.push = Math.abs(this.push) < 0.01 ? 0 : this.push - by;
      gx += (d.x * by) / dt;
      gy += (d.y * by) / dt;
    }
    const k = 1 - Math.exp(-dt / 0.09);
    this.vx += (gx - this.vx) * k;
    this.vy += (gy - this.vy) * k;
    this.speed = Math.hypot(this.vx, this.vy);
    if (this.speed < 0.02) { this.vx = this.vy = 0; this.speed = 0; return !!keys.turn; }
    const to = ground.slide(this.at, { x: this.x + this.vx * dt, y: this.y + this.vy * dt });
    // Une porte encore fermée se laisse le temps de s'ouvrir.
    const g = ground.gateAt(to);
    if (g?.leaf && !ground.gateAt(this.at) && opened(g.id) < 0.55) return true;
    this.x = to.x;
    this.y = to.y;
    return true;
  }
}

/** Le point à `s` mètres du départ. */
export function along(pts: readonly Step[], at: readonly number[], s: number): Step {
  let i = 0;
  while (i < at.length - 2 && at[i + 1] < s) i++;
  const a = pts[i], b = pts[i + 1] ?? a, L = (at[i + 1] ?? at[i]) - at[i], k = L > 1e-9 ? Math.min(1, Math.max(0, (s - at[i]) / L)) : 1;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, alt: a.alt + (b.alt - a.alt) * k };
}
