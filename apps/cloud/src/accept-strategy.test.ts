const {DatabaseSync}=process.getBuiltinModule('node:sqlite')!;
import {test,expect} from 'vitest';
import {commands} from './commands';
import {adopt} from './accept-strategy';
import {entries} from './entries';
import type {RaceSql} from './catalog';
import type {Command,Snapshot} from '../../../packages/protocol/src/cloud';
import {alternatives} from '../../../packages/planner/src/endurance/strategy';
import {strategyInput} from '../../../packages/planner/src/endurance/replan';

test('freshAlternatives',async()=>{
  const db=new DatabaseSync(':memory:');
  const sql:RaceSql={exec:(query,...params)=>db.prepare(query).all(...params) as any};
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'a'};
  sql.exec('CREATE TABLE races(slotId TEXT,payload TEXT)');
  sql.exec('CREATE TABLE entries(slotId TEXT,carEntryId TEXT)');
  sql.exec('INSERT INTO races VALUES (?,?)','s',JSON.stringify({eventId:'e',startMs:100,durationSec:15000}));
  sql.exec('INSERT INTO entries VALUES (?,?)','s','a');
  // ben drives the second stint until 12070100. a spots the last one and arrives from 10870100 at the earliest.
  const windows:Record<string,[number,number][]>={a:[[-1200000,6200100],[10870100,20000000]],
    ben:[[-1200000,12070100]],c:[[-1200000,20000000]]};
  for(const memberId of ['a','ben','c'])entries(sql).save({memberId,slotId:'s',carEntryId:'a',maxDrive:6,
    maxActive:6,spotterOnly:false,windows:windows[memberId]!});
  const people=()=>entries(sql).all();
  let now=100;
  const api=commands({sql,transactionSync:fn=>fn()},()=>now,()=>{});
  const actor={teamId:'t',userId:'u',memberId:'c',role:'member'} as const;
  const {inputRevision}=await api.snapshot(key);
  const drivers=['a','ben','c'].map(memberId=>({memberId,pace:100,litresPerLap:1}));
  const draft={settings:{track:0,car:0,usableLitres:60,reserve:0,manualMinutes:10,pitSeconds:70,drivers},
    stints:[{id:'s0',driverId:'a',spotterId:'ben'},{id:'s1',driverId:'ben',spotterId:'c'},{id:'s2',driverId:'c',spotterId:'a'}]};
  const cmd={key,inputRevision,commandId:'save',baseVersion:0};
  expect(await api.dispatch(actor,{...cmd,action:{type:'save',draft}})).toMatchObject({version:1});
  expect(await api.dispatch(actor,{...cmd,commandId:'final',baseVersion:1,action:{type:'finalize',acceptWarnings:true}})).toMatchObject({version:2});
  // A start 100 s late pushes ben's stint past his window.
  now=100100;
  expect(await api.dispatch(actor,{...cmd,commandId:'live',baseVersion:2,action:{type:'bind',session:null}})).toMatchObject({live:true});
  const command=(s:Snapshot,commandId:string,ask?:boolean):Command=>
    ({key,commandId,baseVersion:s.version,inputRevision:s.inputRevision,action:{type:'strategy',...ask?{ask}:{}}});
  const before=await api.snapshot(key);
  expect(before.race?.conflicts).toEqual(['s1']);
  const options=alternatives(strategyInput(before,people())!,before.version);
  expect(options.length).toBeGreaterThan(0);
  // Boxing two laps earlier ends ben's stint in time but needs a in the last stint 100 s earlier than planned.
  const conditional=options.find(c=>c.consents.length)!;
  expect(conditional).toMatchObject({version:2,reason:'stint',consents:[{memberId:'a',stintId:'s2',role:'spotter'}]});

  // No answer is no consent, and persons stay unchanged.
  const unconfirmed=await api.accept(actor,command(before,'take'),conditional) as {error:string};
  expect(unconfirmed.error).toBe("consent-required");
  expect((await api.snapshot(key)).plan).toEqual(before.plan);
  // The server checks the candidate itself.
  const forged={...conditional,plan:{stints:conditional.plan.stints.map((s,i)=>i?s:{...s,driverId:'c'})}};
  expect(await api.accept(actor,command(before,'forged'),forged)).toMatchObject({error:'invalid'});
  const shifted={...conditional,times:conditional.times.map(t=>({...t,endMs:t.endMs+1000}))};
  expect(await api.accept(actor,command(before,'shifted'),shifted)).toMatchObject({error:'conflict'});

  expect(await api.accept(actor,command(before,'ask',true),conditional)).toMatchObject({version:2,
    requests:[{memberId:'a',stintId:'s2',role:'spotter',previous:12170100,start:11970100}]});
  const request=(await api.snapshot(key)).requests![0]!;
  expect(await api.answer({...actor,memberId:'a'},request.id,2,true)).toMatchObject({version:2});
  const taken=await api.accept(actor,command(before,'take2'),conditional);
  expect(taken).toMatchObject({version:3,requests:[],exceptions:[{memberId:'a',stintId:'s2'}],race:{conflicts:[]}});
  const adopted=await api.snapshot(key);
  expect(adopted.plan.stints.map(s=>[s.id,s.driverId,s.spotterId,s.laps])).toEqual(
    [['s0','a','ben',undefined],['s1','ben','c',58],['s2','c','a',undefined]]);
  expect(adopted.forecast.stints?.map(f=>f.startMs)).toEqual(conditional.times.map(t=>t.startMs));
  // The same command id repeats the reply without a second version.
  expect(await api.accept(actor,command(before,'take2'),conditional)).toEqual(taken);

  // Manual replanning writes the same state and makes every earlier proposal stale.
  const fuel={savingLitresPerLap:.6};
  const old=alternatives(strategyInput(adopted,people(),fuel)!,adopted.version);
  expect(old.length).toBeGreaterThan(0);
  expect(await api.dispatch(actor,{...command(adopted,'manual'),action:{type:'replan',forecastRevision:adopted.forecastRevision,
    changes:[{id:'s1',driverId:'c',spotterId:'ben'}]}})).toMatchObject({version:4});
  const saved=await api.snapshot(key);
  const stale=await api.accept(actor,command(saved,'old'),old[0]!) as {error:string};
  expect(stale.error).toBe("conflict");
  const recomputed=alternatives(strategyInput(saved,people(),fuel)!,saved.version);
  expect(recomputed[0]!.version).toBe(saved.version);
  // Fuel saving removes the last stop. The server can forecast that plan, but ben cannot spot until the finish.
  const fuelSaving=recomputed.find(c=>c.reason==='fuel')!;
  const shorter=adopt(saved,fuelSaving,people(),false) as Snapshot;
  expect(shorter.plan.stints.map(s=>s.id)).toEqual(['s0','s1']);
  expect(shorter.forecast.stints?.at(-1)?.endMs).toBe(15000100);
  expect(fuelSaving.conflicts).toEqual([{code:'unavailable',memberId:'ben',stintId:'s1'}]);
  expect(await api.accept(actor,command(saved,'fuel'),fuelSaving)).toMatchObject({error:'invalid'});
  // Boxing one lap later no longer needs a's early arrival.
  const later=recomputed.find(c=>c.reason==='stint'&&!c.conflicts.length&&!c.consents.length)!;
  expect(await api.accept(actor,command(saved,'later'),later)).toMatchObject({version:5,exceptions:[],
    plan:{stints:[{id:'s0'},{id:'s1',laps:59},{id:'s2'}]}});
  db.close();
});
