import { Miniflare } from 'miniflare';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { hash } from './auth';

import { test, expect } from 'vitest';
import { eligible } from '../../../packages/planner/src/endurance/events';
test('calendarFilter', async ({onTestFinished}) => {
  const bundle = await build({entryPoints:[fileURLToPath(new URL('./index.ts',import.meta.url))],
    bundle:true,format:'esm',write:false});
  const root = fileURLToPath(new URL('../.wrangler/',import.meta.url));
  mkdirSync(root,{recursive:true});
  const dir = mkdtempSync(root+'calendar-');
  const mf = new Miniflare({d1Persist:dir+'/db',durableObjectsPersist:dir+'/do',modules:true, script:bundle.outputFiles[0]!.text, compatibilityDate:'2026-05-01',
    bindings:{ORIGIN:'http://localhost',ADMIN_DISCORD_ID:'22'},d1Databases:['DB'],
    durableObjects:{TEAMS:{className:'TeamObject',useSQLite:true}}});
  onTestFinished(async () => {await mf.dispose();rmSync(dir,{recursive:true,maxRetries:3})});
  const db = await mf.getD1Database('DB');
  for (const migration of ['0001_identity','0002_members','0003_devices','0004_cleanup','0005_catalog']) {
    const sql = readFileSync(new URL('../migrations/' + migration + '.sql',import.meta.url),'utf8');
    for (const statement of sql.split(';').filter(s=>s.trim())) await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO users VALUES ('u','11')").run();
  await db.prepare("INSERT INTO teams VALUES ('a','A')").run();
  await db.prepare("INSERT INTO users VALUES ('admin','22')").run();
  await db.prepare("INSERT INTO members VALUES ('m','a','u','member'), ('c','a','admin','chief')").run();
  for (const id of ['admin','u']) await db.prepare("INSERT INTO sessions VALUES (?,?,'csrf',?)")
    .bind(await hash(id),id,Date.now()+60000).run();
  const api = (path:string, body?:unknown, session='admin') => mf.dispatchFetch('http://localhost/api/v1/'+path,{
    headers:{origin:'http://localhost',cookie:'__Host-session='+session,'x-csrf-token':'csrf'},
    method:body?'POST':'GET',body:JSON.stringify(body)});
  const base = {source:'test',season:'2026',seriesId:'other',layout:'GP',startMs:Date.UTC(2026,1,1),
    durationSec:14400,classes:['GT'],rules:{drivers:{min:2,max:6},fuel:100},officialDay:6};
  const rows = [{...base,id:'6h',durationSec:21600},{...base,id:'nec4',seriesId:'NEC'},
    {...base,id:'gtSat',seriesId:'GT Endurance Series by Simucube'},
    {...base,id:'gtSun',seriesId:'GT Endurance Series by Simucube',officialDay:0},{...base,id:'short'}];
  expect(rows.filter(eligible).map(x=>x.id)).toEqual(['6h','nec4','gtSat']);
  const list = async (path='catalog') => (await api(path)).json() as Promise<any[]>;
  expect((await api('catalog/publish',rows,'u')).status).toBe(403);
  expect((await api('catalog/publish',[base])).status).toBe(422);
  expect((await api('catalog/preview',rows)).status).toBe(200);
  expect(await list()).toHaveLength(0);
  for(let i=0;i<2;i++) expect((await api('catalog/publish',rows)).status).toBe(200);
  const items = await list();
  expect(items).toHaveLength(3);
  const {slotId} = items.find(x=>x.id==='6h');
  const path = 'teams/a/races';
  expect((await api(path,{slotId},'u')).status).toBe(403);
  expect((await api('teams/b/races',{slotId})).status).toBe(403);
  for(const carEntryId of [undefined,undefined,'second'])
    expect((await api(path,{slotId,carEntryId})).status).toBe(200);
  const changed = {...rows[0],startMs:base.startMs+3600000};
  expect(await (await api('catalog/preview',[changed])).json()).toMatchObject([
    {before:{startMs:base.startMs},after:{startMs:changed.startMs}}]);
  await api('catalog/publish',[changed]);
  const planned = await list(path);
  expect(planned).toHaveLength(2);
  expect(planned[0].race.startMs).toBe(base.startMs);
  expect(planned[0].correction.startMs).toBe(changed.startMs);
  const reordered = {...rows[0],rules:{fuel:100,drivers:{max:6,min:2}}};
  expect((await api('catalog/publish',[reordered])).status).toBe(200);
  expect((await list(path))[0].correction).toBeNull();
  expect(await (await api('catalog/preview',[rows[0]])).json()).toEqual([]);
  expect(await (await api('catalog/preview',[rows[0],reordered])).json()).toEqual([]);
  const later = {...changed,slot:'late',startMs:changed.startMs+7200000};
  await api('catalog/publish',[later,later]);
  const second = (await list()).find(x=>x.slot==='late');
  expect(second.eventId).toBe(planned[0].key.eventId);
  expect(second.slotId).not.toBe(slotId);
  expect(await (await api('catalog/preview',[later])).json()).toEqual([]);
},20000);
