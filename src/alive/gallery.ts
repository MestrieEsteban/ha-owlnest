/**
 * alive/gallery.ts — les images que les télés montrent, toutes dans une seule.
 *
 * L'affiche du film ou la pochette du disque vient de Home Assistant
 * (`entity_picture`). Une image qu'on n'a pas le droit de lire, ou qui n'arrive
 * pas, ne casse rien : l'écran garde son film sans titre.
 */
import * as THREE from 'three';
import { CELLS } from './mesh';

export interface Shown { cell: number; /** Sa couleur moyenne, qui éclaire la pièce. */ tone: [number, number, number] }

export class Gallery {
  private canvas: HTMLCanvasElement | null = null;
  private pen: CanvasRenderingContext2D | null = null;
  private small: CanvasRenderingContext2D | null = null;
  readonly texture = { value: null as THREE.Texture | null };
  private owners: (string | null)[] = Array.from({ length: CELLS.cols * CELLS.rows }, () => null);

  private open(): boolean {
    if (this.pen) return true;
    if (typeof document === 'undefined') return false;
    const make = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    this.canvas = make(CELLS.w * CELLS.cols, CELLS.h * CELLS.rows);
    this.pen = this.canvas.getContext('2d');
    this.small = make(16, 9).getContext('2d', { willReadFrequently: true });
    if (!this.pen || !this.small) return false;
    const t = new THREE.CanvasTexture(this.canvas);
    // Lue telle quelle : le shader écrit déjà dans les couleurs de l'écran.
    t.colorSpace = THREE.NoColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    this.texture.value = t;
    return true;
  }

  /** Charge une image pour cet appareil, dans sa case. */
  async show(owner: string, url: string): Promise<Shown | null> {
    if (!this.open()) return null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.src = url;
    try { await img.decode(); } catch { return null; }
    let cell = this.owners.indexOf(owner);
    if (cell < 0) cell = this.owners.indexOf(null);
    if (cell < 0 || !img.width || !this.pen || !this.small) return null;
    const { w, h } = CELLS, x = (cell % CELLS.cols) * w, y = Math.floor(cell / CELLS.cols) * h, pen = this.pen, r = img.width / img.height;
    try {
      // Réduite à presque rien puis agrandie : un fond flou, sans filtre que les vieux navigateurs ignorent.
      this.small.drawImage(img, 0, (img.height - img.width / (16 / 9)) / 2, img.width, img.width / (16 / 9), 0, 0, 16, 9);
      const px = this.small.getImageData(0, 0, 16, 9).data, sum = [0, 0, 0];
      let weight = 0;
      for (let i = 0; i < px.length; i += 4) {
        // Les couleurs franches comptent plus que le gris et le noir.
        const top = Math.max(px[i], px[i + 1], px[i + 2]), k = 0.1 + (top - Math.min(px[i], px[i + 1], px[i + 2])) / 255 + top / 510;
        for (let c = 0; c < 3; c++) sum[c] += px[i + c] * k;
        weight += k * 255;
      }
      this.owners[cell] = owner;
      pen.save();
      pen.beginPath();
      pen.rect(x, y, w, h);
      pen.clip();
      pen.imageSmoothingEnabled = true;
      pen.drawImage(this.small.canvas, x, y, w, h);
      if (Math.abs(r - 16 / 9) > 0.25) { pen.fillStyle = 'rgba(0,0,0,.35)'; pen.fillRect(x, y, w, h); }
      // Un film remplit l'écran ; une pochette carrée ou une affiche se montre en entier.
      const fill = r > 1.45 ? Math.max(w / img.width, h / img.height) : (h * 0.94) / img.height;
      pen.drawImage(img, x + (w - img.width * fill) / 2, y + (h - img.height * fill) / 2, img.width * fill, img.height * fill);
      pen.restore();
      if (this.texture.value) this.texture.value.needsUpdate = true;
      const tone = sum.map((v) => v / weight), lift = Math.max(...tone);
      return { cell, tone: tone.map((v) => Math.min(1, (v / Math.max(lift, 0.05)) * Math.max(lift, 0.55))) as [number, number, number] };
    } catch {
      return null;
    }
  }

  /** L'appareil n'a plus d'image : sa case peut servir à un autre. */
  leave(owner: string) { const i = this.owners.indexOf(owner); if (i >= 0) this.owners[i] = null; }

  dispose() { this.texture.value?.dispose(); this.texture.value = null; this.pen = this.small = this.canvas = null; this.owners.fill(null); }
}
