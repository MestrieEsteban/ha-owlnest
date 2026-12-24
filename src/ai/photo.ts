/**
 * ai/photo.ts — la photo d'un plan, prête à être lue.
 *
 * Elle part dans un carré blanc : une IA donne alors les mêmes unités dans les
 * deux sens, et un plan en largeur n'est pas déformé. On retient où la photo
 * tombe dans ce carré, pour la remettre pile sous le plan.
 */

export interface Photo {
  /** Ce qu'on montre et qu'on garde en fond de plan : la photo telle quelle, réduite. */
  src: string;
  /** Hauteur sur largeur. */
  aspect: number;
  /** Le carré envoyé à l'IA. */
  square: Blob;
  /** Où tombe la photo dans le carré, de 0 à 1000. */
  frame: { x: number; y: number; w: number; h: number };
  /** Ses pixels, réduits, pour y chercher les murs (voir plan/trace.ts). */
  pixels: ImageData;
}

/** Côté du carré envoyé : au-delà, les IA réduisent elles-mêmes l'image. */
const SQUARE = 1536;
/** Côté de l'image dans laquelle on cherche les murs. */
const TRACED = 1000;

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  // Un PNG transparent serait lu comme un plan noir sur noir.
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  return { c, g };
};

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('image'))), 'image/jpeg', 0.88));

/** Prépare une photo choisie, déposée ou collée. */
export async function preparePhoto(file: Blob): Promise<Photo> {
  const bmp = await createImageBitmap(file);
  const { width: w, height: h } = bmp, long = Math.max(w, h);
  const kept = canvas(...fit(w, h, 1600));
  kept.g.drawImage(bmp, 0, 0, kept.c.width, kept.c.height);

  const sq = canvas(SQUARE, SQUARE), k = SQUARE / long;
  const x = (SQUARE - w * k) / 2, y = (SQUARE - h * k) / 2;
  sq.g.drawImage(bmp, x, y, w * k, h * k);

  const small = canvas(...fit(w, h, TRACED));
  small.g.drawImage(bmp, 0, 0, small.c.width, small.c.height);
  bmp.close();
  const u = 1000 / SQUARE;
  return {
    src: kept.c.toDataURL('image/jpeg', 0.8),
    aspect: h / w,
    square: await toBlob(sq.c),
    frame: { x: x * u, y: y * u, w: w * k * u, h: h * k * u },
    pixels: small.g.getImageData(0, 0, small.c.width, small.c.height),
  };
}

const fit = (w: number, h: number, most: number): [number, number] => {
  const k = Math.min(1, most / Math.max(w, h));
  return [w * k, h * k];
};

/** L'image dans un presse-papiers ou un glisser-déposer, s'il y en a une. */
export function imageIn(data: DataTransfer | null): File | null {
  return Array.from(data?.files ?? []).find((f) => f.type.startsWith('image/')) ?? null;
}
