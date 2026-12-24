/**
 * La journée en vidéo : chaque image de la 3D, avec l'heure et ce qui vient
 * d'arriver, enregistrée par le navigateur. Rien ne sort de l'appareil tant
 * que la personne n'envoie pas elle-même le fichier.
 */

/** Du plus partageable au plus répandu. */
const TYPES = ['video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

const bestType = () => (typeof MediaRecorder === 'undefined' ? null : TYPES.find((x) => MediaRecorder.isTypeSupported(x)) ?? null);

export function canFilm(): boolean {
  return !!bestType() && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
}

export interface Shot {
  /** En grand : l'heure, ou la pièce. */
  clock: string;
  date: string;
  part: number;
  told: string | null;
  ink: string;
  /** De 0 à 1 : l'image s'éteint, entre deux lieux. */
  dim?: number;
}

/** Plus grand côté de la vidéo : assez pour un téléphone, assez léger pour être envoyé. */
const LARGEST = 1600;

export class Film {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly recorder: MediaRecorder;
  private readonly chunks: Blob[] = [];
  private readonly type: string;

  constructor(width: number, height: number) {
    const type = bestType();
    if (!type) throw new Error('no recorder');
    const k = Math.min(1, LARGEST / Math.max(width, height));
    // Les codecs veulent des côtés pairs.
    this.canvas.width = Math.max(2, Math.round((width * k) / 2) * 2);
    this.canvas.height = Math.max(2, Math.round((height * k) / 2) * 2);
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('no canvas');
    this.ctx = ctx;
    this.type = type;
    this.recorder = new MediaRecorder(this.canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 7_000_000 });
    this.recorder.addEventListener('dataavailable', (e) => { if (e.data.size) this.chunks.push(e.data); });
    this.recorder.start(1000);
  }

  /** Une image, juste après son rendu : plus tard, la carte graphique l'aurait effacée. */
  add(from: HTMLCanvasElement, shot: Shot) {
    const { ctx } = this, w = this.canvas.width, h = this.canvas.height, u = Math.min(w, h) / 100;
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(from, 0, 0, w, h);
    if (shot.dim) {
      ctx.fillStyle = `rgba(5,8,16,${shot.dim})`;
      ctx.fillRect(0, 0, w, h);
    }
    const shade = ctx.createLinearGradient(0, h - 26 * u, 0, h);
    shade.addColorStop(0, 'rgba(4,8,18,0)');
    shade.addColorStop(1, 'rgba(4,8,18,0.72)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, h - 26 * u, w, 26 * u);
    const font = (weight: number, size: number) => { ctx.font = `${weight} ${size * u}px Inter, system-ui, sans-serif`; };
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    font(800, 10);
    ctx.fillText(shot.clock, 4 * u, h - 7 * u);
    const after = ctx.measureText(shot.clock).width;
    font(500, 3.2);
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.fillText(shot.date, 6.5 * u + after, h - 11.4 * u);
    if (shot.told) {
      font(700, 3.4);
      ctx.fillStyle = shot.ink;
      ctx.beginPath();
      ctx.arc(7.6 * u + after, h - 8.1 * u, 1.1 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(shot.told, 10 * u + after, h - 7 * u, Math.max(20, w - after - 34 * u));
    }
    font(700, 2.6);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('Owlnest', w - 4 * u, h - 7 * u);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(4 * u, h - 3.6 * u, w - 8 * u, 0.6 * u);
    ctx.fillStyle = '#fff';
    ctx.fillRect(4 * u, h - 3.6 * u, (w - 8 * u) * shot.part, 0.6 * u);
  }

  /** Arrête, puis propose le fichier : la feuille de partage sur un téléphone, sinon un téléchargement. */
  async finish(name: string | null): Promise<boolean> {
    if (this.recorder.state !== 'inactive') {
      const ended = new Promise<void>((done) => this.recorder.addEventListener('stop', () => done(), { once: true }));
      this.recorder.stop();
      await ended;
    }
    this.recorder.stream.getTracks().forEach((x) => x.stop());
    if (!name || !this.chunks.length) return false;
    const plain = this.type.split(';')[0];
    const file = new File(this.chunks, `${name}.${plain === 'video/mp4' ? 'mp4' : 'webm'}`, { type: plain });
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; } catch { /* refusé ou trop tard : on le télécharge */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    return true;
  }
}
