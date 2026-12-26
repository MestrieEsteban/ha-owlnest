/**
 * Lance les tests unitaires.
 *
 * Les modules testables du projet (moteur de règles, géométrie des ouvrants,
 * descripteurs, profils qualité) n'ont besoin ni de DOM ni de navigateur. On les
 * compile en JavaScript dans un dossier temporaire avec esbuild — déjà présent
 * via Vite — puis on laisse le lanceur intégré de Node exécuter les fichiers
 * `*.test.mjs`.
 *
 * L'arborescence de `src/` est reproduite telle quelle dans le dossier
 * temporaire, pour que les imports relatifs des tests fonctionnent sans
 * réécriture.
 *
 * Pas de framework, pas de dépendance ajoutée.
 *
 * `node scripts/test.mjs walk` ne lance que les fichiers dont le chemin contient
 * « walk » : de quoi travailler sur un module sans attendre tous les autres.
 * `!walk` lance tous les autres : deux moitiés peuvent tourner en même temps.
 */
import { execFileSync } from 'node:child_process';
import { rmSync, readdirSync, copyFileSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { build } from 'esbuild';

/** Modules compilés vers le dossier de test, avec leurs dépendances internes. */
const ENTRIES = [
  'src/rules/engine.ts',
  'src/rules/types.ts',
  'src/rules/ideas.ts',
  'src/types.ts',
  'src/parts.ts',
  'src/pin-look.ts',
  'src/pin-sprite.ts',
  'src/parts-clips.ts',
  'src/parts-runtime.ts',
  'src/model-outline.ts',
  'src/part-highlight.ts',
  'src/part-tint.ts',
  'src/room-env.ts',
  'src/gpu-ready.ts',
  'src/part-carry.ts',
  'src/effects-runtime.ts',
  'src/state-value-label.ts',
  'src/scene.ts',
  'src/coplanar.ts',
  'src/lights.ts',
  'src/light-budget.ts',
  'src/lamp-shadows.ts',
  'src/lamp-stage.ts',
  'src/sharpness.ts',
  'src/state-watch.ts',
  'src/card/edit-home.ts',
  'src/card/daylight.ts',
  'src/card/sky-paint.ts',
  'src/card/north.ts',
  'src/card/own-sky.ts',
  'src/replay/sun.ts',
  'src/replay/past.ts',
  'src/replay/ahead.ts',
  'src/replay/tomorrow.ts',
  'src/replay/replay.ts',
  'src/walk/ground.ts',
  'src/walk/way-in.ts',
  'src/walk/walker.ts',
  'src/auto/links.ts',
  'src/auto/foresee.ts',
  'src/auto/read.ts',
  'src/auto/recipe.ts',
  'src/auto/ideas.ts',
  'src/layers/measures.ts',
  'src/talk/understand.ts',
  'src/talk/whenever.ts',
  'src/talk/forecast.ts',
  'src/talk/act.ts',
  'src/talk/answers.ts',
  'src/talk/assist.ts',
  'src/talk/propose.ts',
  'src/ai/helper.ts',
  'src/ai/asks.ts',
  'src/auto/routine.ts',
  'src/glance/glance.ts',
  'src/moods/recipes.ts',
  'src/season/cover.ts',
  'src/season/drifts.ts',
  'src/shades/spots.ts',
  'src/shades/mesh.ts',
  'src/shades/shades.ts',
  'src/shades/orders.ts',
  'src/alive/spots.ts',
  'src/alive/rounds.ts', 'src/alive/mesh.ts', 'src/alive/robot.ts', 'src/alive/touch.ts',
  'src/season/window-light.ts',
  'src/season/tree.ts',
  'src/season/christmas.ts',
  'src/export/solid.ts',
  'src/export/relief.ts',
  'src/export/print.ts',
  'src/export/files.ts',
  'src/light-fields.ts',
  'src/light-emissive.ts',
  'src/light-mesh.ts',
  'src/batching.ts',
  'src/scale.ts',
  'src/model-errors.ts',
  'src/i18n.ts',
  'src/demo.ts',
  'src/import/obj-to-glb.ts',
  'src/import/plan.ts',
  'src/import/upload.ts',
  'src/import/sh3d.ts',
  'src/import/lighten.ts',
  'src/import/sh3d-parts.ts',
  'src/card/lovelace-config.ts',
  'src/card/framing.ts',
  'src/plan/build.ts',
  'src/plan/graph.ts',
  'src/plan/migrate.ts',
  'src/plan/footprint.ts',
  'src/plan/geometry.ts',
  'src/plan/templates.ts',
  'src/scene.ts',
  'src/plan/furniture.ts',
  'src/plan/catalog.ts',
  'src/plan/procedural.ts',
  'src/plan/sizes.ts',
  'src/plan/furnish.ts',
  'src/import/sh3d-home.ts',
  'src/import/sh3d-furniture.ts',
  'src/import/sh3d-migrate.ts',
  'src/plan/low-walls.ts',
  'src/plan/room-views.ts',
  'src/plan/auto-place.ts',
  'src/plan/floors.ts',
  'src/plan/rooms.ts',
  'src/plan/brief-read.ts',
  'src/plan/brief.ts',
  'src/plan/describe.ts',
  'src/plan/arrange.ts',
  'src/plan/known-home.ts',
  'src/plan/roof.ts',
  'src/plan/stairs.ts',
  'src/plan/punch.ts',
  'src/plan/house.ts',
  'src/plan/construct.ts',
  'src/plan/looks.ts',
  'src/plan/share.ts',
  'src/plan/follow-rooms.ts',
  'src/plan/known-devices.ts',
  'src/entities/registry.ts',
  'src/ai/ask.ts',
  'src/ai/home-ai.ts',
  'src/ai/sample.ts',
  'src/ai/drafts.ts',
  'src/ai/guide.ts',
  'src/ai/brand.ts',
  'src/ai/shots.ts',
  'src/entities/format.ts',
  'src/ui/drag-scroll.ts',
  'src/ui/theme.ts',
  'src/ui/editor-styles.ts',
  'src/scene-file.ts',
  'src/undo-key.ts',
];

/**
 * Le dossier de build reste dans le projet, et non dans `%TEMP%`.
 *
 * Les tests qui manipulent de la géométrie importent `three` : depuis un
 * dossier temporaire hors projet, Node ne saurait pas le résoudre. Placé ici,
 * la résolution remonte naturellement jusqu'à `node_modules/`.
 */
const only = process.argv[2];
const out = only ? `.test-build-${only.replace(/!/g, 'not-').replace(/\W+/g, '-')}` : '.test-build';
const wanted = (path) => !only || (only.startsWith('!') ? !path.includes(only.slice(1)) : path.includes(only));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** Tous les `*.test.mjs` sous `src/`, chemin relatif au projet. */
function findTests(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...findTests(full));
    else if (name.endsWith('.test.mjs')) found.push(full);
  }
  return found;
}

try {
  // Tout en une seule passe : lancer esbuild module par module prenait
  // l'essentiel du temps des tests.
  await build({
    entryPoints: [...new Set(ENTRIES)],
    outbase: 'src',
    outdir: out,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    // Un module partagé n'existe qu'une fois, comme dans la carte : la langue choisie par un test vaut pour tous ses modules.
    splitting: true,
    format: 'esm',
    platform: 'node',
    // `three` reste externe : embarquer une seconde copie dans le bundle
    // ferait cohabiter deux jeux de classes, et un objet construit par le
    // test ne serait plus reconnu par le module testé.
    external: ['three'],
    logLevel: 'warning',
  });

  const tests = findTests('src').filter((f) => wanted(f.replace(/\\/g, '/')));
  const copied = [];
  for (const file of tests) {
    const dest = join(out, relative('src', file));
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(file, dest);
    copied.push(dest);
  }

  if (tests.length === 0) {
    console.log('Aucun fichier *.test.mjs trouvé.');
    process.exit(0);
  }

  // Les fichiers sont passes un par un, et non le dossier : Node 24 traite un
  // repertoire nu comme un module a charger et echoue avant d'avoir teste quoi
  // que ce soit. La liste explicite fonctionne sur toutes les versions.
  execFileSync(process.execPath, ['--test', ...copied], { stdio: 'inherit' });
} finally {
  rmSync(out, { recursive: true, force: true });
}
