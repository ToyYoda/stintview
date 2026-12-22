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
  for (const migration of ['0001_identity','0002_members','0003_devices','0004_cleanup','0005_catalog','0006_training','0008_names','0009_starts','0010_profiles','0011_tracks']) {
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
  expect(await list('teams')).toEqual([{teamId:'a',name:'A',memberId:'c',role:'chief'}]);
  const roster = 'teams/a/roster';
  const self = (body:unknown)=>api(roster,body,'u');
  const profile = {type:'profile',displayName:'Test',maxDrive:3,maxActive:4};
  expect((await self(profile)).status).toBe(204);
  const register = {type:'register',slotId,memberId:'c',zone:'Europe/Berlin',
    windows:[['2026-01-31T23:30+01:00','2026-02-01T04:30+01:00']]};
  for (const bad of [{maxDrive:0},{maxActive:2.5},{windows:[['bad','bad']]},{slotId:'missing'}])
    expect((await self({...register,...bad})).status).toBe(422);
  expect((await self(register)).status).toBe(204);
  expect((await api(roster,{type:'assign',key:planned[1].key,memberId:'m'})).status).toBe(422);
  const commands='teams/a/commands';
  const key=planned[1].key;
  const snapshot='teams/a/snapshot?'+new URLSearchParams(key);
  const initial=await (await api(snapshot)).json() as any;
  expect(initial).toMatchObject({version:0,inputRevision:1});
  const assignment={action:{type:'assign',memberId:'m'},key,commandId:'1',baseVersion:0,inputRevision:1};
  expect((await api(commands,assignment,'u')).status).toBe(403);
  expect((await api(commands,{...assignment,key:{...key,teamId:'b'}})).status).toBe(403);
  await db.prepare("INSERT INTO devices(deviceId,userId,tokenHash,expiresMs) VALUES ('d','u',?,0)").bind(await hash('device')).run();
  const desktop=(url:string,body?:unknown)=>mf.dispatchFetch('http://localhost/api/v1/'+url,{
    headers:{authorization:'Bearer device'},method:body?'POST':'GET',body:JSON.stringify(body)});
  const active='teams/a/active';
  expect(await (await desktop(active)).json()).toBeNull();
  expect((await desktop(snapshot)).status).toBe(401);
  expect((await desktop(commands,assignment)).status).toBe(403);
  expect((await desktop(commands,{...assignment,action:{type:'checkIn'}})).status).toBe(403);
  await db.prepare("DELETE FROM devices WHERE deviceId='d'").run();
  expect((await desktop(active)).status).toBe(403);
  const sub=await mf.dispatchFetch('http://localhost/api/v1/teams/a/stream?planner=1',{
    headers:{origin:'http://localhost',cookie:'__Host-session=admin',upgrade:'websocket'}});
  expect(sub.status).toBe(101);
  const socket=sub.webSocket!;
  socket.accept();
  const notice=new Promise(resolve=>socket.addEventListener('message',e=>{
    resolve(JSON.parse(new TextDecoder().decode(e.data as ArrayBuffer)));
  }));
  expect((await api(commands,assignment)).status).toBe(200);
  expect(await notice).toMatchObject({key,seq:1});
  socket.close();
  expect((await api(commands,assignment)).status).toBe(200);
  expect((await api(commands,{...assignment,commandId:'2'})).status).toBe(409);
  expect(await (await api(snapshot)).json()).toMatchObject({version:1,inputRevision:2});
  expect((await self({...profile,maxDrive:1})).status).toBe(204);
  const result = await (await api(roster)).json() as any;
  expect(result.members).toContainEqual({memberId:'m',role:'member',displayName:'Test'});
  expect(result.registrations).toEqual([{memberId:'m',slotId,maxDrive:3,maxActive:4,spotterOnly:false,
    carEntryId:assignment.key.carEntryId,windows:[register.windows[0]!.map(Date.parse)]}]);
  expect((await self({...register,windows:[]})).status).toBe(204);
  expect(await (await api(roster)).json()).toMatchObject({registrations:[{windows:[],carEntryId:assignment.key.carEntryId}]});
  const full={...register,windows:[['2026-01-31T23:30+01:00','2026-02-01T08:30+01:00']]};
  expect((await self(full)).status).toBe(204);
  expect((await api(roster,full)).status).toBe(204);
  const post=async(action:unknown,session='u')=>{
    const current=await (await api(snapshot)).json() as any;
    return api(commands,{key,action,baseVersion:current.version,inputRevision:current.inputRevision,
      commandId:crypto.randomUUID()},session);
  };
  expect((await post({type:'assign',memberId:'c'},'admin')).status).toBe(200);
  const settings={track:0,car:0,usableLitres:100,reserve:0,manualMinutes:360,pitSeconds:0,drivers:[]};
  const save=(driverId:string|null)=>post({type:'save',draft:{settings,stints:[{id:'one',driverId,spotterId:'c'}]}});
  const finalize={type:'finalize',acceptWarnings:true};
  expect((await save(null)).status).toBe(200);
  expect((await post(finalize)).status).toBe(422);
  expect((await save('m')).status).toBe(200);
  expect(await (await post({type:'undo'})).json()).toMatchObject({plan:{stints:[{driverId:null}]}});
  expect((await save('m')).status).toBe(200);
  expect((await post({...finalize,acceptWarnings:false})).status).toBe(422);
  expect(await (await post(finalize)).json()).toMatchObject({canActivate:true});
  expect((await save(null)).status).toBe(422);
  expect((await self({...register,windows:[]})).status).toBe(204);
  expect(await (await api(snapshot)).json()).toMatchObject({canActivate:false,finalized:true,plan:{stints:[{driverId:'m'}]}});
  expect((await post({type:'reopen'})).status).toBe(200);
  expect((await save('m')).status).toBe(422);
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
  // A driver in two teams takes part in a start for one of them only.
  await db.prepare("INSERT INTO teams VALUES ('b','B')").run();
  await db.prepare("INSERT INTO members VALUES ('mb','b','u','member'), ('cb','b','admin','chief')").run();
  expect((await api('teams/b/races',{slotId})).status).toBe(200);
  expect((await self(register)).status).toBe(204);
  const elsewhere = await api('teams/b/roster',register,'u');
  expect(elsewhere.status).toBe(409);
  expect(await elsewhere.json()).toEqual({error:'other-team',team:'A'});
  expect((await api('teams/b/roster',{...register,windows:[]},'u')).status).toBe(204);
  expect((await self({...register,windows:[]})).status).toBe(204);
  expect((await api('teams/b/roster',register,'u')).status).toBe(204);
  expect(await db.prepare("SELECT teamId FROM starts WHERE userId='u'").all()).toMatchObject({results:[{teamId:'b'}]});
  // Each entry names its car model; a second car gets its own entry.
  expect((await api('teams/b/races',{slotId,model:'Not a path'})).status).toBe(422);
  expect((await api('teams/b/races',{slotId,carEntryId:'first',model:'porsche992rgt3'})).status).toBe(200);
  expect((await api('teams/b/races',{slotId,carEntryId:'bmwm4gt3',model:'bmwm4gt3'})).status).toBe(200);
  expect((await list('teams/b/races')).map(r=>[r.key.carEntryId,r.model]).sort()).toEqual([['bmwm4gt3','bmwm4gt3'],['first','porsche992rgt3']]);
  // One profile for all teams: the name reaches the roster of every team.
  expect((await api('profile',{displayName:'Ulli',iracingName:'Ulrich Example'},'u')).status).toBe(204);
  expect(await (await api('session',undefined,'u')).json()).toMatchObject({profile:{displayName:'Ulli',iracingName:'Ulrich Example'}});
  for (const team of ['a','b'])
    expect((await (await api('teams/'+team+'/roster',undefined,'u')).json() as any).profile.displayName).toBe('Ulli');
  expect((await api('profile',{displayName:' '},'u')).status).toBe(422);
},20000);
