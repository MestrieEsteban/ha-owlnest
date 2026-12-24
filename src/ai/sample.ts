/**
 * ai/sample.ts — un plan d'exemple, pour voir la magie sans plan sous la main.
 *
 * Un croquis au stylo sur papier quadrillé, dessiné ici même, et sa lecture
 * toute prête : aucune IA n'est appelée, et la feuille le dit. Le croquis est
 * tracé d'après le plan que donne cette lecture : les deux tombent juste, et
 * suivent la langue de la personne.
 */

import { t } from '../i18n';
import { planFromBrief } from '../plan/brief';
import { readBrief } from '../plan/brief-read';
import { faces, wallEnds, wallLength } from '../plan/graph';
import { add, mul, norm, perp, sub, centroid, pointInPolygon, type Pt } from '../plan/geometry';
import { ROOM_TYPES, type RoomType } from '../plan/rooms';
import type { PlanDoc } from '../plan/types';

/** La feuille, en mètres représentés : un format photo couché. */
const SHEET = { w: 16, h: 12 };
/** Le coin du logement sur la feuille. */
const AT = { x: 1.8, y: 3.3 };

/** Les pièces, en mètres : sorte, gauche, haut, droite, bas, et si sa taille est écrite dedans. */
const ROOMS: [RoomType, number, number, number, number, boolean?][] = [
  ['living', 0, 0, 5.8, 4.2, true],
  ['terrace', 0, -2.4, 5.8, 0],
  ['kitchen', 0, 4.2, 3.8, 8],
  ['entrance', 3.8, 4.2, 5.8, 8],
  ['corridor', 5.8, 4.2, 12.4, 5.3],
  ['bedroom', 5.8, 0, 9.1, 4.2, true],
  ['bedroom', 9.1, 0, 12.4, 4.2],
  ['bathroom', 5.8, 5.3, 8.2, 8],
  ['toilet', 8.2, 5.3, 9.3, 8],
  ['office', 9.3, 5.3, 12.4, 8, true],
];

/** Portes et fenêtres : sorte, x, y, pièces reliées (-1 : dehors), et ce qui change. */
const OPENINGS: [string, number, number, number, number, Record<string, unknown>?][] = [
  ['door', 4.8, 8, 3, -1, { entry: true }],
  ['open', 1.9, 4.2, 0, 2],
  ['passage', 4.8, 4.2, 3, 0],
  ['passage', 5.8, 4.75, 3, 4],
  ['door', 8.4, 4.2, 4, 5],
  ['door', 9.9, 4.2, 4, 6],
  ['door', 7.4, 5.3, 4, 7],
  ['door', 8.75, 5.3, 4, 8],
  ['door', 10, 5.3, 4, 9],
  ['slider', 2.9, 0, 0, 1, { width_m: 2.4 }],
  ['window', 0, 2.2, 0, -1, { width_m: 1.4 }],
  ['window', 0, 6.2, 2, -1, { width_m: 1.2 }],
  ['window', 7.45, 0, 5, -1, { width_m: 1.4 }],
  ['window', 10.75, 0, 6, -1, { width_m: 1.4 }],
  ['window', 7, 8, 7, -1, { width_m: 0.6 }],
  ['window', 10.9, 8, 9, -1, { width_m: 1.2 }],
];

/** La lecture du croquis, telle qu'une IA l'écrirait. */
export function sampleAnswer(): string {
  const X = (v: number) => Math.round(((v + AT.x) / SHEET.w) * 1000), Y = (v: number) => Math.round(((v + AT.y) / SHEET.h) * 1000);
  const seen: Partial<Record<RoomType, number>> = {};
  const total = (k: RoomType) => ROOMS.filter((r) => r[0] === k).length;
  const names = ROOMS.map(([k]) => {
    seen[k] = (seen[k] ?? 0) + 1;
    return t(ROOM_TYPES[k].label) + (total(k) > 1 ? ` ${seen[k]}` : '');
  });
  const named = (i: number) => (i < 0 ? 'outside' : names[i]);
  return JSON.stringify({
    units: 'image',
    floors: [{
      level: 0,
      rooms: ROOMS.map(([type, x0, y0, x1, y1, written], i) => ({
        name: names[i], type, box: [X(x0), Y(y0), X(x1), Y(y1)],
        ...(written ? { size_m: [Math.round((x1 - x0) * 100) / 100, Math.round((y1 - y0) * 100) / 100] } : {}),
      })),
      openings: OPENINGS.map(([type, x, y, a, b, more]) => ({ type, at: [X(x), Y(y)], between: [named(a), named(b)], ...more })),
    }],
    notes: t('magicSampleNote'),
  });
}

// ── Le croquis ─────────────────────────────────────────────────────────────

const INK = '#26304f', PEN = '#33508f';

/** Le croquis de cette lecture, en photo. */
export async function sampleSketch(): Promise<Blob> {
  const { plan, image } = planFromBrief(readBrief(sampleAnswer()), { aspect: SHEET.h / SHEET.w });
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = 1200;
  draw(c.getContext('2d')!, plan, image[0], c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('sample'))), 'image/jpeg', 0.92));
}

function draw(g: CanvasRenderingContext2D, plan: PlanDoc, at: { x: number; y: number; width: number }, W: number, H: number) {
  // Toujours le même tremblé : l'exemple ne change pas d'une fois à l'autre.
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const k = W / at.width;
  const px = (p: Pt): Pt => ({ x: (p.x - at.x) * k, y: (p.y - at.y) * k });

  /** Un point du plan, dans les mètres de `ROOMS`. */
  const onSheet = (p: Pt): Pt => { const q = px(p); return { x: (q.x / W) * SHEET.w - AT.x, y: (q.y / H) * SHEET.h - AT.y }; };

  g.fillStyle = '#fbf8ef';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(96,150,196,0.26)';
  g.lineWidth = 1.4;
  g.beginPath();
  for (let i = 0; i <= W; i += 40) { g.moveTo(i, 0); g.lineTo(i, H); }
  for (let i = 0; i <= H; i += 40) { g.moveTo(0, i); g.lineTo(W, i); }
  g.stroke();

  /** Un trait de stylo : deux passages, chacun un peu de travers. */
  const stroke = (a: Pt, b: Pt, width: number, color = INK) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    const wob = Math.min(3, 1 + width / 4);
    for (let n = 0; n < 2; n++) {
      const m = { x: (a.x + b.x) / 2 + rnd() * wob * 1.6, y: (a.y + b.y) / 2 + rnd() * wob * 1.6 };
      g.beginPath();
      g.moveTo(a.x + rnd() * wob, a.y + rnd() * wob);
      g.quadraticCurveTo(m.x, m.y, b.x + rnd() * wob, b.y + rnd() * wob);
      g.stroke();
    }
  };

  const all = faces(plan);
  const inside = (p: Pt) => all.some((f) => pointInPolygon(p, f.poly));
  for (const w of plan.walls) {
    const [a, b] = wallEnds(plan, w), L = wallLength(plan, w);
    const dir = norm(sub(b, a)), n = perp(dir);
    const on = (u: number, d = 0) => px(add(add(a, mul(dir, u)), mul(n, d)));
    const holes = plan.openings.filter((o) => o.wall === w.id).sort((p, q) => p.offset - q.offset);
    const low = (w.height ?? plan.wallHeight) < 1.3;
    const mid = add(a, mul(dir, L / 2));
    const outer = !low && inside(add(mid, mul(n, 0.3))) !== inside(sub(mid, mul(n, 0.3)));
    const pen = low ? 3 : outer ? 11 : 8;
    let u = 0;
    for (const o of holes) {
      const u0 = o.offset - o.width / 2, u1 = o.offset + o.width / 2;
      if (u0 > u) stroke(on(u), on(u0), pen);
      u = u1;
      if (o.kind === 'window' || o.kind === 'slider') {
        for (const d of [-0.055, 0.055]) stroke(on(u0, d), on(u1, d), 2.4, PEN);
        for (const e of [u0, u1]) stroke(on(e, -0.09), on(e, 0.09), 3, PEN);
      } else if (o.kind === 'door') {
        // Le vantail ouvert et son arc, comme sur tous les plans.
        const s = o.swing === 'front' ? 1 : -1, start = o.hinge === 'start';
        const hinge = start ? u0 : u1, lock = start ? u1 : u0;
        const tip = on(hinge, s * o.width), pivot = on(hinge), end = on(lock);
        stroke(pivot, tip, 3, PEN);
        const a0 = Math.atan2(tip.y - pivot.y, tip.x - pivot.x), a1 = Math.atan2(end.y - pivot.y, end.x - pivot.x);
        g.strokeStyle = PEN;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(pivot.x, pivot.y, o.width * k, a0, a1, ((a1 - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI < 0);
        g.stroke();
      }
    }
    if (u < L) stroke(on(u), on(L), pen);
  }

  const hand = '"Segoe Print","Bradley Hand","Comic Sans MS",cursive';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = INK;
  const num = (v: number) => v.toFixed(2).replace('.', ',');
  for (const r of plan.rooms) {
    const f = all.filter((q) => pointInPolygon(r.seed, q.poly)).sort((p, q) => p.area - q.area)[0];
    if (!f) continue;
    const c = px(centroid(f.poly));
    const xs = f.poly.map((p) => p.x), wide = (Math.max(...xs) - Math.min(...xs)) * k;
    // Le plan range ses pièces à sa façon : on retrouve la nôtre par sa place.
    const mid = centroid(f.poly);
    const type = ROOMS.find(([, x0, y0, x1, y1]) => { const p = onSheet(mid); return p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1; });
    let size = 34;
    g.font = `${size}px ${hand}`;
    const fits = Math.min(1, (wide - 26) / g.measureText(r.name).width);
    size = Math.max(17, Math.round(size * fits));
    g.save();
    g.translate(c.x, c.y);
    g.rotate(rnd() * 0.05);
    g.font = `${size}px ${hand}`;
    g.fillText(r.name, 0, type?.[5] ? -18 : 0);
    if (type?.[5]) {
      g.font = `24px ${hand}`;
      g.fillStyle = PEN;
      g.fillText(`${num(type[3] - type[1])} × ${num(type[4] - type[2])}`, 0, 22);
      g.fillStyle = INK;
    }
    g.restore();
  }

  // Une ombre douce en travers : la feuille a l'air posée sur une table.
  const shade = g.createLinearGradient(0, 0, W, H);
  shade.addColorStop(0, 'rgba(255,255,255,0.18)');
  shade.addColorStop(0.55, 'rgba(120,96,60,0)');
  shade.addColorStop(1, 'rgba(90,70,40,0.17)');
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
}
