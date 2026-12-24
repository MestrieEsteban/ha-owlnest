/**
 * Mesure les meubles du catalogue et écrit `src/plan/sizes.ts`.
 *
 *   node scripts/furniture-sizes.mjs
 *
 * Connaître l'emprise d'un meuble sans télécharger son modèle permet de
 * meubler une pièce d'un coup, et de poser une lampe à la bonne hauteur même
 * si la table de nuit dessous n'est pas encore arrivée. À relancer quand on
 * ajoute un meuble au catalogue ; un test vérifie que la table est à jour.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const DIR = 'custom_components/owlnest/frontend/furniture';

/** Emprise d'un fichier glTF binaire, d'après les bornes de ses géométries. */
function glbSize(file) {
  const buf = readFileSync(file);
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
  const box = new THREE.Box3();
  const visit = (i, parent) => {
    const n = json.nodes[i];
    const local = n.matrix ? new THREE.Matrix4().fromArray(n.matrix) : new THREE.Matrix4().compose(
      new THREE.Vector3(...(n.translation ?? [0, 0, 0])),
      new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])),
      new THREE.Vector3(...(n.scale ?? [1, 1, 1])),
    );
    const world = parent.clone().multiply(local);
    for (const p of n.mesh === undefined ? [] : json.meshes[n.mesh].primitives) {
      const a = json.accessors[p.attributes.POSITION];
      const k = !a.normalized ? 1 : a.componentType === 5122 ? 32767 : a.componentType === 5120 ? 127 : 1;
      const v = (q) => new THREE.Vector3(...q.map((x) => x / k));
      box.union(new THREE.Box3(v(a.min), v(a.max)).applyMatrix4(world));
    }
    for (const c of n.children ?? []) visit(c, world);
  };
  for (const i of json.scenes[json.scene ?? 0].nodes) visit(i, new THREE.Matrix4());
  return box.getSize(new THREE.Vector3());
}

/** Largeur, profondeur et hauteur de chaque meuble, en mètres. */
export function measureCatalog({ CATALOG, catalogScale, buildProcedural }) {
  return Object.fromEntries(CATALOG.map((c) => {
    const made = buildProcedural(c.id);
    const s = made
      ? new THREE.Box3().setFromObject(made).getSize(new THREE.Vector3())
      : glbSize(`${DIR}/${c.id}.glb`).multiplyScalar(catalogScale(c));
    return [c.id, [s.x, s.z, s.y].map((v) => Math.round(v * 1000) / 1000)];
  }));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { build } = await import('esbuild');
  const load = async (entry) => {
    const out = await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', external: ['three'], write: false });
    const file = `.sizes-${entry.replace(/\W/g, '')}.mjs`;
    writeFileSync(file, out.outputFiles[0].text);
    try { return await import(pathToFileURL(file).href); } finally { (await import('node:fs')).rmSync(file); }
  };
  const sizes = measureCatalog({ ...(await load('src/plan/catalog.ts')), ...(await load('src/plan/procedural.ts')) });
  const rows = Object.entries(sizes).map(([id, s]) => `  ${id}: [${s.join(', ')}],`);
  writeFileSync('src/plan/sizes.ts', `/**
 * Emprise de chaque meuble du catalogue : largeur, profondeur, hauteur, en
 * mètres. Fichier écrit par \`node scripts/furniture-sizes.mjs\`.
 */
export const SIZES: Record<string, readonly [number, number, number]> = {
${rows.join('\n')}
};
`);
  console.log(`${rows.length} meubles mesurés`);
}
