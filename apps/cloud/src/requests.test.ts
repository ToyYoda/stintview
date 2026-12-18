import {exception} from './requests';
const {DatabaseSync}=process.getBuiltinModule('node:sqlite')!;
import {test,expect} from 'vitest';
import {commands} from './commands';
import {entries} from './entries';
import type {RaceSql} from './catalog';

test.each(['pit','decline','accept','timeout'])('staleConsent %s',async mode=>{
  const db=new DatabaseSync(':memory:');
  const sql:RaceSql={exec:(query,...params)=>db.prepare(query).all(...params) as any};
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'a'};
  sql.exec('CREATE TABLE races(slotId TEXT,payload TEXT)');
  sql.exec('CREATE TABLE entries(slotId TEXT,carEntryId TEXT)');
  sql.exec('INSERT INTO races VALUES (?,?)','s',JSON.stringify({eventId:'e',startMs:100,durationSec:3600}));
  sql.exec('INSERT INTO entries VALUES (?,?)','s','a');
  for(const memberId of ['a','ben','c'])entries(sql).save({memberId,slotId:'s',carEntryId:'a',maxDrive:6,
    maxActive:6,spotterOnly:false,windows:[[memberId==="ben"?800100:-1200000,3600100]]});
  let now=100;
  const api=commands({sql,transactionSync:fn=>fn()},()=>now,()=>{});
  const actor={teamId:'t',userId:'u',memberId:'a',role:'member'} as const;
  const {inputRevision}=await api.snapshot(key);
  const draft={settings:{track:0,car:0,usableLitres:100,reserve:0,manualMinutes:10,pitSeconds:0,drivers:[]},
    stints:Array.from({length:6},(_,i)=>({id:String(i),driverId:i===4?'ben':'a',spotterId:'c'}))};
  const cmd={key,inputRevision,commandId:'save',baseVersion:0};
  expect(await api.dispatch(actor,{...cmd,action:{type:'save',draft}})).toMatchObject({version:1});
  expect(await api.dispatch(actor,{...cmd,commandId:'final',baseVersion:1,action:{type:'finalize',acceptWarnings:true}})).toMatchObject({version:2});
  cmd.baseVersion=2;
  expect(await api.dispatch(actor,{...cmd,commandId:'live',action:{type:'bind',session:null}})).toMatchObject({live:true});
  const rev=async()=>(await api.snapshot(key)).forecastRevision;
  const changes=[{id:'4',driverId:'a'},{id:'3',driverId:'ben'}];
  const before=await api.snapshot(key);
  const shifted=structuredClone(before);
  const next=structuredClone(before);
  next.plan.stints[3]!.driverId='ben';
  const need=()=>exception(shifted,next,'ben','3',[[800100,3600100]]);
  shifted.forecast.stints![4]!.startMs=2200100;
  expect(need()?.previous).toBe(2200100);
  shifted.forecast.stints![4]!.startMs=1700100;
  expect(need()).toBeUndefined();
  shifted.plan.stints[5]!.driverId='ben';
  expect(need()).toBeUndefined();
  const forecastRevision=await rev();
  const ask=()=>api.dispatch(actor,{...cmd,commandId:'ask',action:{type:'ask',changes,forecastRevision}});
  const apply=()=>api.dispatch(actor,{...cmd,commandId:'apply',action:{type:'replan',changes,forecastRevision}});
  expect(await apply()).toMatchObject({error:'invalid'});
  expect(await ask()).toMatchObject({requests:[{memberId:'ben',arrival:600100,start:1800100,previous:2400100}]});
  const id=(await api.snapshot(key)).requests![0]!.id;
  const ben={...actor,memberId:'ben'};
  expect(await api.answer(actor,id,2,true)).toMatchObject({error:'forbidden'});
  if(mode==='accept'){
    expect(await api.answer(ben,id,2,true)).toMatchObject({plan:before.plan});
    expect(await api.dispatch(actor,{...cmd,commandId:'different',action:{type:'replan',forecastRevision,
      changes:[changes[0]!,{id:'3',driverId:'ben',minutes:9}]}})).toMatchObject({error:'invalid'});
    expect(await apply()).toMatchObject({version:3});
    expect((await api.snapshot(key)).plan.stints[3]?.driverId).toBe('ben');
    expect(await api.dispatch(actor,{...cmd,baseVersion:3,commandId:'later',action:{type:'replan',
      forecastRevision:await rev(),changes:[{id:'5',minutes:9}]}})).toMatchObject({version:4});
    db.close();
    return;
  }
  if(mode==='timeout')now+=300000;
  if(mode==='decline')expect(await api.answer(ben,id,2,false)).toMatchObject({plan:before.plan});
  if(mode==='pit')await api.dispatch(actor,{...cmd,commandId:'pit',action:{type:'race',forecastRevision,event:{type:'entry',at:0}}});
  expect(await api.answer(ben,id,2,true)).toMatchObject({error:'expired'});
  if(mode!=='pit')expect(await apply()).toMatchObject({error:'invalid'});
  expect((await api.snapshot(key)).plan).toEqual(before.plan);
  db.close();
});
