const {DatabaseSync}=process.getBuiltinModule('node:sqlite')!;
import {test,expect} from 'vitest';
import {commands} from './commands';
import {entries} from './entries';
import type {RaceSql} from './catalog';
import type {SessionRef} from '../../../packages/protocol/src/cloud';

test('a pit entry invalidates the future diff even without a plan version change',async()=>{
  const db=new DatabaseSync(':memory:');
  const sql:RaceSql={exec:(query,...params)=>db.prepare(query).all(...params) as any};
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'a'};
  sql.exec('CREATE TABLE races(slotId TEXT,payload TEXT)');
  sql.exec('CREATE TABLE entries(slotId TEXT,carEntryId TEXT)');
  sql.exec('INSERT INTO races VALUES (?,?)','s',JSON.stringify({eventId:'e',startMs:100,durationSec:3600}));
  sql.exec('INSERT INTO entries VALUES (?,?)','s','a');
  for(const memberId of ['a','ben','c'])entries(sql).save({memberId,slotId:'s',carEntryId:'a',maxDrive:6,
    maxActive:6,spotterOnly:false,windows:[[-1200000,3600100]]});
  let now=100;
  const api=commands({sql,transactionSync:fn=>fn()},()=>now,()=>{});
  const actor={teamId:'t',userId:'u',memberId:'a',role:'member'} as const;
  const {inputRevision}=await api.snapshot(key);
  const draft={settings:{track:0,car:0,usableLitres:100,reserve:0,manualMinutes:10,pitSeconds:0,drivers:[]},
    stints:Array.from({length:6},(_,i)=>({id:String(i),driverId:'a',spotterId:'c'}))};
  const cmd={key,inputRevision,commandId:'save',baseVersion:0};
  expect(await api.dispatch(actor,{...cmd,action:{type:'save',draft}})).toMatchObject({version:1});
  expect(await api.dispatch(actor,{...cmd,commandId:'final',baseVersion:1,action:{type:'finalize',acceptWarnings:true}})).toMatchObject({version:2});
  cmd.baseVersion=2;
  expect(await api.dispatch(actor,{...cmd,commandId:'live',action:{type:'bind',session:null}})).toMatchObject({live:true});
  const rev=async()=>(await api.snapshot(key)).forecastRevision;
  const old=await rev();
  for(const type of ['entry','exit','entry','exit'] as const){
    now+=10000;
    await api.dispatch(actor,{...cmd,commandId:String(now),action:{type:'race',forecastRevision:await rev(),event:{type,at:0}}});
  }
  const replan=(id:string,forecastRevision:number)=>api.dispatch(actor,{...cmd,commandId:'change'+id+forecastRevision,
    action:{type:'replan',forecastRevision,changes:[{id,driverId:'ben'}]}});
  expect(await replan('3',old)).toMatchObject({error:'conflict'});
  expect(await replan('2',await rev())).toMatchObject({error:'invalid'});
  expect(await replan('3',await rev())).toMatchObject({version:3});
  expect((await api.snapshot(key)).plan.stints[3]?.driverId).toBe('ben');
  db.close();
});

test('concurrentConfirm',async()=>{
  const db=new DatabaseSync(':memory:');
  const sql:RaceSql={exec:(query,...params)=>db.prepare(query).all(...params) as any};
  const storage={sql,transactionSync<T>(fn:()=>T){
    db.exec('BEGIN');
    try{const result=fn();db.exec('COMMIT');return result}
    catch(e){db.exec('ROLLBACK');throw e}
  }};
  const actor={teamId:'t',userId:'u',memberId:'m',role:'chief'} as const;
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'a'};
  sql.exec('CREATE TABLE races(slotId TEXT,payload TEXT)');
  sql.exec('CREATE TABLE entries(slotId TEXT,carEntryId TEXT)');
  sql.exec('INSERT INTO races VALUES (?,?)','s',JSON.stringify({eventId:'e',startMs:100,durationSec:3600}));
  sql.exec('INSERT INTO entries VALUES (?,?)','s','a');
  sql.exec('INSERT INTO entries VALUES (?,?)','s','b');
  const registration={memberId:'m',slotId:'s',carEntryId:'a',maxDrive:2,maxActive:3,spotterOnly:false,windows:[[-1200000,3600100]] as [number,number][]};
  entries(sql).save(registration);
  entries(sql).save({...registration,memberId:"s"});
  const notices:number[]=[];
  const open=()=>commands(storage,()=>50,s=>notices.push(s.seq));
  const {dispatch,snapshot}=open();
  const {inputRevision}=await snapshot(key);
  const plan=[{id:'one',driverId:'m',spotterId:'s'}];
  const settings={track:0,car:0,usableLitres:100,reserve:0,manualMinutes:60,pitSeconds:0,drivers:[]};
  const cmd={key,commandId:'1',baseVersion:0,inputRevision,action:{type:'save' as const,draft:{settings,stints:plan}}};
  expect(await dispatch(actor,{...cmd,action:{...cmd.action,draft:{settings,stints:[{...plan[0]!,driverId:'absent'}]}}})).toMatchObject({error:'invalid'});
  expect(await dispatch(actor,cmd)).toMatchObject({version:1});
  db.exec('DELETE FROM outbox');
  const next={...cmd,commandId:'2',baseVersion:1,action:{type:'finalize' as const,acceptWarnings:true}};
  const first=await dispatch(actor,next);
  const [retry,otherTab]=await Promise.all([dispatch(actor,next),dispatch(actor,{...next,commandId:'3'})]);
  expect([first,retry]).toMatchObject([{version:2},{version:2}]);
  expect(retry).toEqual(first);
  expect([...sql.exec('SELECT * FROM outbox')]).toHaveLength(1);
  expect(notices).toEqual([1,2]);
  expect(otherTab).toMatchObject({error:'conflict',current:{version:2}});
  expect(await open().snapshot(key)).toMatchObject({version:2});
  expect(await dispatch({...actor,memberId:'outsider',role:'member'},next)).toMatchObject({error:'forbidden'});
  expect(await dispatch(actor,{...next,baseVersion:2})).toMatchObject({error:'invalid'});
  const switchCar={...cmd,key:{...key,carEntryId:'b'},action:{type:'assign' as const,memberId:'m'}};
  expect(await dispatch(actor,switchCar)).toMatchObject({error:'invalid'});
  expect(entries(sql).registration('m','s')?.carEntryId).toBe('a');
  expect(await dispatch(actor,{...cmd,commandId:'locked',baseVersion:2})).toMatchObject({error:'invalid'});
  expect(await dispatch({...actor,role:'member'},{...cmd,commandId:'withdraw',baseVersion:2,action:{type:'withdraw'}}))
    .toMatchObject({version:3,canActivate:false,finalized:true});
  expect([...sql.exec('SELECT * FROM outbox')]).toHaveLength(0);
  entries(sql).save({...registration,carEntryId:'b'});
  expect(await dispatch(actor,{...next,commandId:'4',baseVersion:2})).toMatchObject({error:'conflict'});
  const other={...key,carEntryId:'b'};
  entries(sql).save({...registration,memberId:'s',carEntryId:'b'});
  expect(await dispatch(actor,{...cmd,key:other,inputRevision:(await snapshot(other)).inputRevision})).toMatchObject({error:'invalid'});
  db.close();
});

test('signs of life stay silent, a second race waits, retries stay bounded',async()=>{
  const db=new DatabaseSync(':memory:');
  const sql:RaceSql={exec:(q,...args)=>db.prepare(q).all(...args) as any};
  sql.exec('CREATE TABLE races(slotId TEXT,payload TEXT)');
  sql.exec('CREATE TABLE entries(slotId TEXT,carEntryId TEXT)');
  const actor={teamId:'t',userId:'u',memberId:'a',role:'chief'} as const;
  let now=100,hints=0;
  const api=commands({sql,transactionSync:fn=>fn()},()=>now,()=>{hints++});
  const live=async(car:string)=>{
    const key={teamId:'t',eventId:'e'+car,slotId:'s'+car,carEntryId:car};
    sql.exec('INSERT INTO races VALUES (?,?)',key.slotId,JSON.stringify({eventId:key.eventId,startMs:100,durationSec:3600}));
    sql.exec('INSERT INTO entries VALUES (?,?)',key.slotId,car);
    // Different people, so that only the running race stands in the way.
    for(const id of ['a','b'])entries(sql).save({memberId:id+car,slotId:key.slotId,carEntryId:car,maxDrive:9,maxActive:9,
      spotterOnly:false,windows:[[-1200000,9000000]]});
    const {inputRevision}=await api.snapshot(key);
    const cmd={key,inputRevision,baseVersion:0};
    await api.dispatch(actor,{...cmd,commandId:'save'+car,action:{type:'save',draft:{stints:[{id:'1',driverId:'a'+car,spotterId:'b'+car}],
      settings:{track:0,car:0,usableLitres:100,reserve:0,manualMinutes:60,pitSeconds:0,drivers:[]}}}});
    await api.dispatch(actor,{...cmd,baseVersion:1,commandId:'final'+car,action:{type:'finalize',acceptWarnings:true}});
    return {key,bind:(session:SessionRef|null=null)=>api.dispatch(actor,{...cmd,baseVersion:2,commandId:'bind'+car+now,action:{type:'bind',session}})};
  };
  const one=await live('1'),two=await live('2');
  expect(await one.bind()).toMatchObject({live:true});
  // As if the first car had been bound to its iRacing session.
  sql.exec("UPDATE plans SET payload=json_set(payload,'$.race.binding',json(?)) WHERE json_extract(payload,'$.live')=1",
    JSON.stringify({session:{sessionId:'0/1',carIdx:1,kind:'Race',track:0,car:0},key:one.key}));
  expect(await two.bind({sessionId:'1/2',carIdx:1,kind:'Race',track:3,car:4})).toEqual({error:'race-active'});
  const me={...actor,memberId:'a1'};
  const {inputRevision,version}=await api.snapshot(one.key);
  const cmd={key:one.key,inputRevision,baseVersion:version};
  expect(await api.dispatch(me,{...cmd,commandId:'in',action:{type:'checkIn'}})).toMatchObject({live:true});
  const replies=()=>[...sql.exec('SELECT count(*) AS payload FROM replies')][0]!.payload;
  const before={hints,replies:replies()};
  now+=60000;
  const beat=await api.dispatch(me,{...cmd,commandId:'beat',action:{type:'heartbeat'}});
  expect(beat).toMatchObject({live:true});
  expect({hints,replies:replies()}).toEqual(before);
  for(let i=0;i<230;i++)await api.dispatch(me,{...cmd,commandId:'n'+i,action:{type:i%2?'checkIn':'checkOut'}});
  expect(Number(replies())).toBeLessThanOrEqual(201);
  // The first race was never finished. Half an hour after its end the next one can start.
  now=3600100+1800000;
  api.refresh();
  expect((await api.snapshot(one.key)).live).toBe(false);
  db.close();
});
