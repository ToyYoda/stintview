import { TeamObject } from './team-object';
import type { MemberEnv } from './members';
import { Miniflare } from 'miniflare';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { encode, decode } from '@msgpack/msgpack';
import { hash } from './auth';

import { test, expect } from 'vitest';
import { Relay } from './relay';
const actor = { userId:'u', memberId:'m', teamId:'a', role:'member' } as const;

test('staleAfterWake', () => {
  const room = new Relay('a');
  expect(room.claim(actor,'a','same',0)).toBe('active');
  const old = room.epoch;
  const wake = new Relay('a',room.save());
  expect(wake.claim(actor,'b','same',9999)).toBe('standby');
  expect(wake.claim(actor,'b','same',10001)).toBe('active');
  expect(wake.claim(actor,'c','other',20000)).toBe('standby');
  expect(wake.receive({version:1,sourceId:'a',epoch:old,sessionId:'same',seq:1,payloads:[encode({t:"fuel",laps:[]})]},20000)).toBe(false);
});

test('pilot WebSocket via Worker and SQLite TeamObject, device revocation', async ({onTestFinished}) => {
  const bundle = await build({entryPoints:[fileURLToPath(new URL('./index.ts',import.meta.url))],
    bundle:true,format:'esm',write:false});
  const root = fileURLToPath(new URL('../.wrangler/',import.meta.url));
  mkdirSync(root,{recursive:true});
  const dir = mkdtempSync(root+'relay-');
  const mf = new Miniflare({d1Persist:dir+'/db',durableObjectsPersist:dir+'/do',modules:true, script:bundle.outputFiles[0]!.text, compatibilityDate:'2026-05-01',
    bindings:{ORIGIN:'http://localhost',ADMIN_DISCORD_ID:'22',PILOT_TEAM_ID:'a',PILOT_CAR_ENTRY_ID:'car'},d1Databases:['DB'],
    durableObjects:{TEAMS:{className:'TeamObject',useSQLite:true}}});
  onTestFinished(async () => {await mf.dispose();rmSync(dir,{recursive:true,maxRetries:3})});
  const db = await mf.getD1Database('DB');
  for (const migration of ['0001_identity','0002_members','0003_devices','0004_cleanup','0008_names','0009_starts','0010_profiles','0011_tracks']) {
    const sql = readFileSync(new URL('../migrations/' + migration + '.sql',import.meta.url),'utf8');
    for (const statement of sql.split(';').filter(s=>s.trim())) await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO users VALUES ('u','11')").run();
  await db.prepare("INSERT INTO teams VALUES ('a','A')").run();
  await db.prepare("INSERT INTO members VALUES ('m','a','u','member')").run();
  await db.prepare("INSERT INTO devices(deviceId,userId,tokenHash,expiresMs) VALUES ('d','u',?,0)")
    .bind(await hash('token')).run();
  const headers = {authorization:'Bearer token',upgrade:'websocket','sec-websocket-protocol':'stintview.v1'};
  const open = (path='a/stream')=>mf.dispatchFetch('http://localhost/api/v1/teams/'+path,{headers});
  expect((await open('b/stream')).status).toBe(403);
  expect((await open('a/stream?carEntryId=other')).status).toBe(403);
  const response = await open();
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const messages: any[] = [];
  let close = 0;
  ws.addEventListener('message',e=>messages.push(decode(new Uint8Array(e.data as ArrayBuffer))));
  ws.addEventListener('close',e=>{close=e.code;ws.close()});
  ws.accept();
  ws.send(encode({t:'driving',driving:true,session:'race',driverName:'test'}));
  await expect.poll(()=>messages[3]?.t).toBe('lease');
  expect(messages[0]).toMatchObject({t:'ready',carEntryId:'car'});
  expect(messages[1].t).toBe('snapshot');
  const {sourceId,sessionId,epoch} = messages[3];
  ws.send(encode({sourceId,sessionId,epoch,seq:0,version:1,payloads:[encode({t:'fuel',laps:[],tankCapacity:77})]}));
  await expect.poll(()=>messages[4]?.tankCapacity).toBe(77);
  const unlink = await mf.dispatchFetch('http://localhost/api/v1/devices/unlink',
    {method:'POST',headers:{authorization:headers.authorization}});
  expect(unlink.status).toBe(204);
  await expect.poll(()=>close).toBe(4003);
  expect((await open()).status).toBe(403);

  await db.prepare("INSERT INTO users VALUES ('admin','22')").run();
  await db.prepare("INSERT INTO members VALUES ('owner','a','admin','chief')").run();
  for (const id of ['admin','u']) {
    await db.prepare("INSERT INTO sessions VALUES (?,?,'csrf',?)")
      .bind(await hash(id),id,Date.now()+60000).run();
  }
  for (const action of ['devices/revoke','teams/a/leave','teams/a/revoke','erase']) {
    await db.prepare("INSERT OR REPLACE INTO devices(deviceId,userId,tokenHash,expiresMs) VALUES ('d','u',?,0)")
      .bind(await hash('token')).run();
    const connection = (await open()).webSocket!;
    let revoked = false;
    connection.addEventListener('close', e=>{revoked=e.code===4003;connection.close()});
    let ready = false;
    connection.addEventListener('message',e=>{ready ||= (decode(new Uint8Array(e.data as ArrayBuffer)) as {t:string}).t === 'lease'});
    connection.accept();
    connection.send(encode({t:'driving',driving:true,session:'race',driverName:'test'}));
    await expect.poll(()=>ready).toBe(true);
    const user = action === 'teams/a/revoke' ? 'admin' : 'u';
    const result = await mf.dispatchFetch('http://localhost/api/v1/'+action,{
      method:'POST',headers:{cookie:'__Host-session='+user,origin:'http://localhost','x-csrf-token':'csrf'},
      body:JSON.stringify({deviceId:'d',memberId:'m'}),
    });
    expect(result.status,action).toBe(204);

    await expect.poll(()=>revoked,{message:action,timeout:3000}).toBe(true);
    expect((await open()).status).toBe(403);
    if (action.startsWith('teams/')) {
      await db.prepare('DELETE FROM bans').run();
      await db.prepare("INSERT INTO members VALUES ('m','a','u','member')").run();
    }
  }
},20000);

test('driver swap merges histories, sends legacy standby and resets after 5 minutes', () => {
  const r = new Relay('a');
  const seen: any[] = [];
  for (const [id, sourceId] of ['a','b'].entries()) {
    r.attach({id,sourceId,actor},msg=>{ if (sourceId === 'b') seen.push(msg); });
  }
  r.claim(actor,'a','same',0);
  const frame = (sourceId:string,lap:number) => ({
    version:1 as const,sourceId,sessionId:'same',seq:0,epoch:r.epoch,
    payloads:[encode({t:'fuel',laps:[{lap}],tankCapacity:44}),
      encode({t:'tyres',measurements:[{lap,sessionTime:lap*100}]})],
  });
  const a = frame('a',1);
  expect(r.receive(a,1)).toBe(true);
  expect(r.receive(a,2)).toBe(false);
  for (let t=2000;t<=10000;t+=2000) {
    expect(r.claim(actor,'b','same',t)).toBe('standby');
    expect(seen.at(-1)).toEqual({t:'standby',reason:'other-driver'});
  }
  expect(r.claim(actor,'b','same',12000)).toBe('active');
  expect(r.receive({...a,seq:1},12001)).toBe(false);
  expect(r.receive(frame('b',2),12002)).toBe(true);
  expect(r.message('b','  box  ','red',12003)).toMatchObject({text:'box'});
  const wake = new Relay('a',r.save());
  wake.attach({id:1,sourceId:'b',actor},msg=>seen.push(msg));
  expect(seen.at(-1)).toMatchObject({t:'snapshot',messages:[{text:'box'}],telemetry:[
    {t:'fuel',laps:[{lap:1},{lap:2}]},{t:'tyres',measurements:[{lap:1},{lap:2}]}]});
  expect(wake.message('b','again','red',12004)).toBeNull();
  expect(wake.claim(actor,'b','other',312002)).toBe('standby');
  expect(seen.at(-1)).toEqual({t:'standby',reason:'other-session'});
  expect(wake.claim(actor,'b','other',312003)).toBe('active');
  expect(wake.save().room.latest).toEqual([]);
});

test('hibernation reattaches socket, honors attachment sequence, reclaims uncertain lease', async () => {
  const room = new Relay('a');
  const now = Date.now();
  room.claim(actor,'s','race',now);
  room.receive({sourceId:'s',sessionId:'race',seq:3,epoch:1,version:1,
    payloads:[encode({t:'status',lap:3})]},now);
  let attachment = {actor,deviceId:'d',sourceId:'s',id:1,carEntryId:'car',epoch:room.epoch,seq:4,lastDataAt:now};
  const seen: any[] = [];
  const socket = {
    send(data:Uint8Array){seen.push(decode(data))},
    close(){throw Error('unexpected close')},
    serializeAttachment(data:typeof attachment){attachment=data},
    deserializeAttachment(){return attachment},
  };
  const env = {
    PILOT_TEAM_ID:'a',PILOT_CAR_ENTRY_ID:'car',
    DB:{prepare:()=>({bind:()=>({first:async()=>({ok:true})})})},
  } as unknown as MemberEnv;
  const frame = (seq:number,epoch=1) => encode({sourceId:'s',sessionId:'race',seq,epoch,version:1,
    payloads:[encode({t:'fuel',laps:[],tankCapacity:seq})]}).slice().buffer as ArrayBuffer;
  const displayMessages: any[] = [];
  const display = {
    ...socket,
    deserializeAttachment:()=>({...attachment,id:2,sourceId:'viewer'}),
    send(data:Uint8Array){displayMessages.push(decode(data))},
  };
  let init:Promise<unknown> | undefined;
  const state = {
    getWebSockets:()=>[socket,display],
    blockConcurrencyWhile<T>(fn:()=>Promise<T>) { const result=fn(); init=result; return result; },
    storage:{get:async()=>room.save(),put:async()=>{},setAlarm:async()=>{}},
  };
  const wake = new TeamObject(state,env);
  await init;
  await wake.webSocketMessage(socket,frame(4));
  expect(seen).toEqual([{t:'lease',sourceId:'s',sessionId:'race',epoch:2,seq:0,resync:true}]);
  await wake.webSocketMessage(socket,frame(5));
  expect(seen).toHaveLength(1);
  expect(displayMessages).toEqual([]);
  await wake.webSocketMessage(socket,frame(5,2));
  expect(displayMessages).toEqual([{t:'fuel',laps:[],tankCapacity:5}]);
  expect(seen.at(-1)).toMatchObject({t:'fuel',tankCapacity:5});
  attachment.epoch = 0;
  const uncertain = new TeamObject(state,env);
  await init;
  await uncertain.webSocketMessage(socket,frame(6));
  expect(seen.at(-1)).toMatchObject({t:'snapshot',telemetry:[]});
  const claim = encode({t:'driving',driving:true,session:'race',driverName:'test'});
  await uncertain.webSocketMessage(socket,claim.slice().buffer as ArrayBuffer);
  expect(seen.at(-1)).toMatchObject({t:'lease',epoch:2,seq:0});
});

test('every team gets live telemetry, and a driver sends only to the team of his running start', async ({onTestFinished}) => {
  const bundle = await build({entryPoints:[fileURLToPath(new URL('./index.ts',import.meta.url))],
    bundle:true,format:'esm',write:false});
  const root = fileURLToPath(new URL('../.wrangler/',import.meta.url));
  mkdirSync(root,{recursive:true});
  const dir = mkdtempSync(root+'teams-');
  const mf = new Miniflare({d1Persist:dir+'/db',durableObjectsPersist:dir+'/do',modules:true, script:bundle.outputFiles[0]!.text, compatibilityDate:'2026-05-01',
    bindings:{ORIGIN:'http://localhost',ADMIN_DISCORD_ID:'22',PILOT_CAR_ENTRY_ID:'car'},d1Databases:['DB'],
    durableObjects:{TEAMS:{className:'TeamObject',useSQLite:true}}});
  onTestFinished(async () => {await mf.dispose();rmSync(dir,{recursive:true,maxRetries:3})});
  const db = await mf.getD1Database('DB');
  for (const migration of ['0001_identity','0002_members','0003_devices','0004_cleanup','0008_names','0009_starts','0010_profiles','0011_tracks']) {
    const sql = readFileSync(new URL('../migrations/' + migration + '.sql',import.meta.url),'utf8');
    for (const statement of sql.split(';').filter(s=>s.trim())) await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO users VALUES ('u','11')").run();
  await db.prepare("INSERT INTO teams VALUES ('a','A'),('b','B')").run();
  await db.prepare("INSERT INTO members VALUES ('ma','a','u','member'),('mb','b','u','member')").run();
  await db.prepare("INSERT INTO devices(deviceId,userId,tokenHash,expiresMs) VALUES ('d','u',?,0)").bind(await hash('token')).run();
  const headers = {authorization:'Bearer token',upgrade:'websocket','sec-websocket-protocol':'stintview.v1'};
  const open = (team:string)=>mf.dispatchFetch('http://localhost/api/v1/teams/'+team+'/stream',{headers});
  await db.prepare("INSERT INTO user_names VALUES ('u','dana#1')").run();
  await db.prepare("INSERT INTO user_profiles VALUES ('u','Dana','Dana Doe')").run();
  const live = async()=>(await mf.dispatchFetch('http://localhost/api/v1/devices/live',{method:'POST',headers:{authorization:'Bearer token'}})).json();
  // Without an entry for a running start, any of the driver's teams may receive.
  expect(await live()).toEqual({});
  const first = await open('a');
  expect(first.status).toBe(101);
  first.webSocket!.accept();
  first.webSocket!.close();
  const now = Date.now();
  await db.prepare("INSERT INTO starts VALUES ('u','slot','b',?,?)").bind(now+30*60000,now+6*3600000).run();
  expect(await live()).toEqual({teamId:'b',teamName:'B',slotId:'slot'});
  expect((await open('a')).status).toBe(409);
  const second = await open('b');
  expect(second.status).toBe(101);
  const messages:any[] = [];
  second.webSocket!.addEventListener('message',e=>messages.push(decode(new Uint8Array(e.data as ArrayBuffer))));
  second.webSocket!.accept();
  await expect.poll(()=>messages[0]?.t).toBe('ready');
  // Team messages carry the name from the sender's profile, not an id.
  second.webSocket!.send(encode({t:'send-message',text:'Box',color:'red'}));
  await expect.poll(()=>messages.find(m=>m.t==='message')).toMatchObject({text:'Box',from:'Dana'});
  second.webSocket!.close();
  expect((await open('c')).status).toBe(403);
},20000);
