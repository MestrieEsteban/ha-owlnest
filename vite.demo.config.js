import { defineConfig } from 'vite';
import { cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { integrationFiles } from './vite.config.js';

const here = dirname(fileURLToPath(import.meta.url));

/** Home Assistant sert les meubles depuis l'intégration : le site emporte les siens (4 Mo, chargés un par un). */
function furniture() {
  return {
    name: 'owlnest-demo-furniture',
    apply: 'build',
    config: () => ({ define: { 'import.meta.env.VITE_FURNITURE_URL': JSON.stringify('./furniture/') } }),
    closeBundle() {
      cpSync(join(here, 'custom_components', 'owlnest', 'frontend', 'furniture'), join(here, 'dist-demo', 'furniture'), { recursive: true });
    },
  };
}

// Démo en ligne : la vraie carte sur un Home Assistant simulé (demo/).
// `npm run demo` pour la lancer en local, `npm run build:demo` pour produire
// le site statique publié sur GitHub Pages.
export default defineConfig({
  root: 'demo',
  plugins: [integrationFiles(), furniture()],
  // Chemins relatifs : le site est servi sous /ha-owlnest/ sur GitHub Pages.
  base: './',
  publicDir: false,
  build: {
    outDir: '../dist-demo',
    emptyOutDir: true,
    target: 'es2022',
  },
  server: {
    port: Number(process.env.DEMO_PORT ?? 5180),
    strictPort: true,
    fs: { allow: ['..'] },
  },
});
