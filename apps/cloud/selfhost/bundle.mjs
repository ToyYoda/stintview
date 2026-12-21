// Bundles the unchanged Worker for the self-hosted server: node selfhost/bundle.mjs <target folder>
import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const cloud = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] ?? path.join(cloud, 'selfhost/dist'));
mkdirSync(out, { recursive: true });
await build({ entryPoints: [path.join(cloud, 'src/index.ts')], outfile: path.join(out, 'worker.js'), bundle: true, format: 'esm' });
cpSync(path.join(cloud, 'migrations'), path.join(out, 'migrations'), { recursive: true });
cpSync(path.join(cloud, '../planner-web/dist'), path.join(out, 'web'), { recursive: true });
for (const file of ['server.mjs', 'backup.mjs', 'vapid.mjs']) cpSync(path.join(cloud, 'selfhost', file), path.join(out, file));
