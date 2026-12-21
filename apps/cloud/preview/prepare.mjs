// Generate the isolated preview config from explicit inputs. Never read or copy .dev.vars.
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const dir = new URL('../.wrangler/preview/', import.meta.url);
const database = process.argv[2] ?? '00000000-0000-0000-0000-000000000001';
if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(database)) throw Error('Expected a D1 UUID');
await mkdir(new URL('assets/', dir), {recursive:true});
for (const [file, dest] of [['StintView-Planner-Demo.html','index.html'],['StintView-Teamhandbuch.pdf','handbuch.pdf']]) {
  await copyFile(new URL('../../../docs/' + file, import.meta.url), new URL('assets/' + dest, dir));
}
const name = 'stintview-planner-test';
const config = {
  name, main: '../../preview/worker.ts', compatibility_date:'2026-05-01', workers_dev:true,
  preview_urls:false, assets:{directory:'./assets',binding:'ASSETS',run_worker_first:true},
  durable_objects:{bindings:[{name:'TEAMS',class_name:'TeamObject'}]},
  migrations:[{tag:'v1',new_sqlite_classes:['TeamObject']}],
  d1_databases:[{binding:'DB',database_name:name,database_id:database,migrations_dir:'../../migrations'}],
};
await writeFile(new URL('wrangler.json',dir), JSON.stringify(config,null,2));
console.log(fileURLToPath(new URL('wrangler.json',dir)));
