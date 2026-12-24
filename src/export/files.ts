/**
 * export/files.ts — les deux formats que lisent les logiciels d'impression.
 *
 * Le 3MF d'abord : un seul fichier, à la bonne taille, avec chaque morceau à
 * son nom et déjà posé sur le plateau. Le STL pour les logiciels d'avant.
 */
import { strToU8, zipSync } from 'fflate';
import type { Placed, PrintPiece } from './print';

/** Un STL binaire, en millimètres. */
export function stl(piece: Pick<PrintPiece, 'tris'>): Uint8Array {
  const { tris } = piece, n = tris.length / 9, out = new DataView(new ArrayBuffer(84 + n * 50)), head = 'Owlnest';
  for (let i = 0; i < head.length; i++) out.setUint8(i, head.charCodeAt(i));
  out.setUint32(80, n, true);
  for (let t = 0; t < n; t++) {
    const p = t * 9, at = 84 + t * 50, u = [0, 1, 2].map((k) => tris[p + 3 + k] - tris[p + k]), v = [0, 1, 2].map((k) => tris[p + 6 + k] - tris[p + k]);
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...c) || 1;
    c.forEach((x, k) => out.setFloat32(at + k * 4, x / l, true));
    for (let k = 0; k < 9; k++) out.setFloat32(at + 12 + k * 4, tris[p + k], true);
  }
  return new Uint8Array(out.buffer);
}

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const num = (v: number) => String(+v.toFixed(4));

/** Un 3MF : chaque morceau à son nom, rangé sur son plateau. */
export function threeMf(pieces: readonly PrintPiece[], placed: readonly Placed[], bed: number, title: string): Uint8Array {
  const objects = pieces.map((p, n) => {
    const verts: string[] = [], faces: string[] = [], { tris } = p;
    p.shells.forEach((from, s) => {
      // Les sommets se partagent dans un même volume, jamais d'un volume à l'autre : chacun reste fermé de son côté.
      const seen = new Map<string, number>(), to = (p.shells[s + 1] ?? tris.length / 9) * 9;
      for (let t = from * 9; t < to; t += 9) {
        const ids = [0, 3, 6].map((k) => {
          const key = `x="${num(tris[t + k])}" y="${num(tris[t + k + 1])}" z="${num(tris[t + k + 2])}"`;
          let i = seen.get(key);
          if (i === undefined) { i = verts.length; seen.set(key, i); verts.push(`<vertex ${key}/>`); }
          return i;
        });
        if (ids[0] !== ids[1] && ids[1] !== ids[2] && ids[0] !== ids[2]) faces.push(`<triangle v1="${ids[0]}" v2="${ids[1]}" v3="${ids[2]}"/>`);
      }
    });
    return `<object id="${n + 1}" type="model" name="${xml(p.name)}"><mesh><vertices>${verts.join('')}</vertices><triangles>${faces.join('')}</triangles></mesh></object>`;
  });
  const items = placed.map((q) => {
    const [, d] = pieces[q.piece].size, x = q.x + q.plate * bed * 1.2, y = q.y;
    // Tourné d'un quart de tour, le morceau repart de son nouveau coin.
    const m = q.turned ? [0, 1, 0, -1, 0, 0, 0, 0, 1, x + d, y, 0] : [1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, 0];
    return `<item objectid="${q.piece + 1}" transform="${m.map(num).join(' ')}"/>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${xml(title)}</metadata><metadata name="Application">Owlnest</metadata><resources>${objects.join('')}</resources><build>${items.join('')}</build></model>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  }, { level: 6 });
}

/** Un nom de fichier sans accent ni espace. */
export const fileName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'maison';

/** Les STL : un seul fichier, ou un zip avec un fichier par morceau, numérotés du bas vers le haut. */
export function stlFiles(pieces: readonly PrintPiece[], base: string): { name: string; data: Uint8Array; type: string } {
  if (pieces.length === 1) return { name: `${base}.stl`, data: stl(pieces[0]), type: 'model/stl' };
  return { name: `${base}-stl.zip`, data: zipSync(Object.fromEntries(pieces.map((p, i) => [`${i + 1}-${fileName(p.name)}.stl`, stl(p)])), { level: 6 }), type: 'application/zip' };
}
