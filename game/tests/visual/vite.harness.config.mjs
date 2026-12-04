// Vite build config for the T14/T22 headless Three.js inspection harnesses.
// The shipped app build uses game/vite.config.ts (single index.html entry);
// this config only bundles the test-only harness pages under
// game/tests/visual/harness/ into game/tests/visual/out/harness/, which is
// gitignored. Invoked by tests/visual/cockpit-baseline.mjs and
// spatial-panels-baseline.mjs via the local vite binary.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const harnessDir = resolve(here, 'harness');

export default defineConfig({
  // Root is the harness directory so cockpit.html is emitted at the outDir
  // root instead of preserving its nested path. The harness modules import
  // ../../../src and three, which Vite resolves by walking up node_modules.
  root: harnessDir,
  base: './',
  build: {
    outDir: resolve(here, 'out', 'harness'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        cockpit: resolve(harnessDir, 'cockpit.html'),
        spatial: resolve(harnessDir, 'spatial.html'),
      },
    },
  },
});
