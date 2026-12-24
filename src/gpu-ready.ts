/**
 * gpu-ready.ts — compiler les matières sans figer l'écran, et savoir s'arrêter.
 *
 * `renderer.compileAsync` de three attend que chaque matière soit prête, sans
 * limite : si l'une est jetée entre-temps, sa réponse ne vient jamais, et il
 * repose la question cent fois par seconde jusqu'à la fermeture de la page. Sur
 * une tablette murale allumée toute l'année, cela ne passe pas inaperçu. Ici,
 * une matière jetée ne se fait plus attendre, et l'attente a une fin.
 */
import type * as THREE from 'three';

interface Program { program?: unknown; isReady: () => boolean }

export function compileReady(renderer: Pick<THREE.WebGLRenderer, 'compile' | 'properties'>, scene: THREE.Object3D, camera: THREE.Camera, patience = 1500): Promise<void> {
  const left = renderer.compile(scene, camera) as unknown as Set<THREE.Material>, t0 = Date.now();
  return new Promise((done) => {
    const look = () => {
      left.forEach((m) => {
        const p = (renderer.properties.get(m) as { currentProgram?: Program } | undefined)?.currentProgram;
        if (!p || p.program === undefined || p.isReady()) left.delete(m);
      });
      if (!left.size || Date.now() - t0 >= patience) done(); else setTimeout(look, 16);
    };
    look();
  });
}
