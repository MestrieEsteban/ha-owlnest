/**
 * card/room-marks.ts — la maison montre de quoi elle parle : le sol d'une pièce
 * s'éclaire un instant, une valeur se pose au-dessus. Pendant qu'elle réfléchit,
 * une lueur passe de pièce en pièce.
 */
import * as THREE from 'three';
import type { FloorView } from '../plan/floors';
import type { Pt } from '../plan/geometry';
import { followRoom, mistRooms } from '../layers/mist';

export interface MarksHost {
  root: HTMLElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  origin: () => Pt;
  groundY: () => number;
  levels: () => FloorView[];
  level: () => number;
  redraw: () => void;
}
export interface Mark { room: string; text: string; ink: string }

interface Lit { key: string; area: number; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; at: THREE.Vector3; label: HTMLElement | null }

export class RoomMarks {
  private readonly group = new THREE.Group();
  private readonly labels = document.createElement('div');
  private rooms: Lit[] = [];
  private built = '';
  private glowing = new Map<string, number>();
  private marks: Mark[] = [];
  private thinking = false;
  private clock = 0;
  private ink = new THREE.Color('#38bdf8');

  constructor(private readonly host: MarksHost) {
    this.group.name = 'owlnest_marks';
    this.group.userData.owlnestLive = true;
    host.scene.add(this.group);
    this.labels.className = 'ow-levels';
    host.root.append(this.labels);
  }

  /** Éclaire ces pièces un moment (`étage:pièce`). */
  glow(rooms: string[], ink = '#38bdf8', ms = 2800) {
    this.ink = new THREE.Color(ink);
    this.glowing = new Map(rooms.map((r) => [r, ms / 1000]));
    this.host.redraw();
  }

  /** Laisse une pièce éclairée (`étage:pièce`), sans rien redessiner une fois allumée. `null` l'éteint. */
  hold(room: string | null) { this.glow(room ? [room] : [], '#38bdf8', Infinity); }

  think(on: boolean) { this.thinking = on; this.clock = 0; if (on) this.ink = new THREE.Color('#38bdf8'); this.host.redraw(); }

  /** Des valeurs posées dans les pièces. */
  show(marks: Mark[]) { this.marks = marks; this.paint(); this.host.redraw(); }

  private paint() {
    this.labels.replaceChildren();
    for (const r of this.rooms) {
      const m = this.marks.find((x) => x.room === r.key);
      r.label = null;
      if (!m) continue;
      const el = document.createElement('div'), b = document.createElement('b');
      el.className = 'ow-level ow-still';
      el.style.setProperty('--ink', m.ink);
      b.textContent = m.text;
      el.append(b);
      this.labels.append(el);
      r.label = el;
    }
  }

  private rebuild() {
    this.clear();
    const { host } = this, k = host.level(), v = host.levels()[k], o = host.origin();
    if (!v) return;
    this.group.position.set(-o.x, host.groundY() + v.elevation, -o.y);
    for (const { view, mesh, at } of mistRooms(v.doc)) {
      this.group.add(mesh);
      this.rooms.push({ key: `${k}:${view.id}`, area: view.area, mesh, at: new THREE.Vector3(at.x - o.x, host.groundY() + v.elevation + 0.6, at.y - o.y), label: null });
    }
    this.paint();
  }

  step(dt: number) {
    const { host } = this, v = host.levels()[host.level()], key = `${host.level()}|${v?.elevation}|${v?.doc.walls.length}|${v?.doc.nodes.length}`;
    if (key !== this.built) { this.built = key; this.rebuild(); }
    this.clock += dt;
    let moving = this.thinking;
    this.rooms.forEach((r, i) => {
      const left = this.glowing.get(r.key) ?? 0, m = r.mesh.material;
      if (left > 0) this.glowing.set(r.key, left - dt);
      // Une vague, de la première pièce à la dernière.
      const wave = this.thinking ? Math.max(0, Math.sin(this.clock * 3.4 - i * 0.85)) ** 3 * 0.75 : 0;
      const goal = Math.max(wave, left > 0 ? Math.min(1, left / 0.7) : 0), was = r.mesh.visible ? m.opacity : 0, next = was + (goal - was) * Math.min(1, dt / 0.12);
      if (goal < 0.004 && next < 0.012) { if (r.mesh.visible) { r.mesh.visible = false; moving = true; } return; }
      if (!r.mesh.visible) { r.mesh.visible = true; m.opacity = 0; }
      m.opacity = next;
      m.color.copy(this.ink);
      if (left !== Infinity || Math.abs(next - goal) > 0.004) moving = true;
    });
    for (const r of this.rooms) if (r.label) followRoom(r.label, r.at, r.area, host.camera, host.canvas);
    if (moving) host.redraw();
  }

  private clear() {
    for (const r of this.rooms) { r.mesh.geometry.dispose(); r.mesh.material.dispose(); }
    this.group.clear();
    this.rooms = [];
    this.labels.replaceChildren();
  }

  dispose() { this.clear(); this.group.removeFromParent(); this.labels.remove(); this.host.redraw(); }
}
