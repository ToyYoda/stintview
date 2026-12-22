// Bundles the recorder into a single CommonJS file that the desktop app runs as an Electron utility
// process – so users don't need Node.js installed – and what the app's main process loads: the
// planner connection and the display pages' data (since 0.25). With --demo also the demo tools the
// app can run instead of the recorder (STINTVIEW_DEMO, see CLAUDE.md); never part of a release.
import { build } from 'esbuild';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const apps = join(here, '..', '..');

const outdir = join(here, '..', 'dist-bundles');
rmSync(outdir, { recursive: true, force: true }); // bundles of an older version don't get into the installer

await build({
  entryPoints: {
    'cloud-bridge': join(apps, 'recorder', 'src', 'cloud-bridge.ts'),
    recorder: join(apps, 'recorder', 'src', 'main.ts'),
    'team-feed': join(apps, 'recorder', 'src', 'team-feed.ts'),
    ...(process.argv.includes('--demo') ? {
      'demo-standings': join(apps, 'recorder', 'src', 'dev', 'demo-standings.ts'),
      'fake-hazard': join(apps, 'recorder', 'src', 'dev', 'fake-hazard.ts'),
    } : {}),
  },
  outdir,
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outExtension: { '.js': '.cjs' }, // the package is "type": "module"
  // koffi is a native module shipped next to the app; ws' native speedups are optional.
  external: ['koffi', 'bufferutil', 'utf-8-validate'],
  logLevel: 'info',
});
