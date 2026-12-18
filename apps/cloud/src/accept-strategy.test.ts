const {DatabaseSync}=process.getBuiltinModule('node:sqlite')!;
import {test,expect} from 'vitest';
import {commands} from './commands';
import {adopt} from './accept-strategy';
import {deviceCommand} from './team-object';
import {entries} from './entries';
import type {RaceSql} from './catalog';
import type {Command,Snapshot} from '../../../packages/protocol/src/cloud';
import {alternatives,review} from '../../../packages/planner/src/endurance/strategy';
import {forecast} from '../../../packages/planner/src/endurance/forecast';
import {agreed,matches} from '../../../packages/planner/src/endurance/agreement';
import {strategyInput} from '../../../packages/planner/src/endurance/replan';

test('freshAlternatives',async()=>{
  const db=new DatabaseSync(':memory:');
  const sql:RaceSql={exec:(query,...params)=>db.prepare(query).all(...params) as any};
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'a'};
  sql.exec('CREATE TABLE races(slotId TEXT,payload TEXT)');
  sql.exec('CREATE TABLE entries(slotId TEXT,carEntryId TEXT)');
  sql.exec('INSERT INTO races VALUES (?,?)','s',JSON.stringify({eventId:'e',startMs:100,durationSec:21000}));
  sql.exec('INSERT INTO entries VALUES (?,?)','s','a');
  // ben drives the second stint until 12070100. a spots the third one, arrives from 10870100 at the earliest
  // and then drives the last one.
  const windows:Record<string,[number,number][]>={a:[[-1200000,6200100],[10870100,22000000]],
    ben:[[-1200000,12070100]],c:[[-1200000,30000000]]};
  for(const memberId of ['a','ben','c'])entries(sql).save({memberId,slotId:'s',carEntryId:'a',maxDrive:6,
    maxActive:6,spotterOnly:false,windows:windows[memberId]!});
  const people=()=>entries(sql).all();
  let now=100;
  const api=commands({sql,transactionSync:fn=>fn()},()=>now,()=>{});
  const actor={teamId:'t',userId:'u',memberId:'c',role:'member'} as const;
  const {inputRevision}=await api.snapshot(key);
  const drivers=['a','ben','c'].map(memberId=>({memberId,pace:100,litresPerLap:1}));
  const draft={settings:{track:0,car:0,usableLitres:60,reserve:0,manualMinutes:10,pitSeconds:70,drivers},
    stints:[{id:'s0',driverId:'a',spotterId:'ben'},{id:'s1',driverId:'ben',spotterId:'c'},{id:'s2',driverId:'c',spotterId:'a'},{id:'s3',driverId:'a',spotterId:'c'}]};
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
  // The version binds. Future starts may drift by up to a minute before the comparison is outdated.
  const drift=(ms:number)=>({...conditional,times:conditional.times.map((t,i)=>i?{...t,startMs:t.startMs+ms,endMs:t.endMs+ms}:t)});
  expect(await api.accept(actor,command(before,'drift'),drift(60000))).toMatchObject({error:'consent-required'});
  expect(await api.accept(actor,command(before,'drift2'),drift(-60001))).toMatchObject({error:'conflict'});
  // After a decline, the same or an even earlier start of a's duty is no longer offered as conditional.
  const declined=[{memberId:'a',stintId:'s2',role:'spotter' as const,start:11970100}];
  const without=alternatives(strategyInput(before,people(),{declined})!,before.version);
  expect(without.some(c=>c.consents.some(x=>x.memberId==='a'))).toBe(false);
  expect(without.find(c=>c.reason==='stint'&&c.plan.stints[1]?.laps===58)?.conflicts)
    .toContainEqual({code:'unavailable',memberId:'a',stintId:'s2'});

  expect(await api.accept(actor,command(before,'ask',true),conditional)).toMatchObject({version:2,
    requests:[{memberId:'a',stintId:'s2',role:'spotter',previous:12170100,start:11970100}]});
  const request=(await api.snapshot(key)).requests![0]!;
  expect(await api.answer({...actor,memberId:'a'},request.id,2,true)).toMatchObject({version:2});
  const taken=await api.accept(actor,command(before,'take2'),conditional);
  expect(taken).toMatchObject({version:3,requests:[],exceptions:[{memberId:'a',stintId:'s2'}],race:{conflicts:[]}});
  const adopted=await api.snapshot(key);
  expect(adopted.plan.stints.map(s=>[s.id,s.driverId,s.spotterId,s.laps])).toEqual(
    [['s0','a','ben',undefined],['s1','ben','c',58],['s2','c','a',undefined],['s3','a','c',undefined]]);
  expect(adopted.forecast.stints?.map(f=>f.startMs)).toEqual(conditional.times.map(t=>t.startMs));
  // The same command id repeats the reply without a second version.
  expect(await api.accept(actor,command(before,'take2'),conditional)).toEqual(taken);

  // (c) The forecast drifts 30 s earlier: the stored agreement stays valid, without a live conflict.
  now=6020100;
  expect(await api.dispatch(actor,{...command(adopted,'pit'),action:{type:'race',forecastRevision:adopted.forecastRevision,
    event:{type:'announce',at:0,position:0,pit:.5,pace:100,lap:1}}})).toMatchObject({version:3,race:{conflicts:[]},
    exceptions:[{memberId:'a',stintId:'s2',start:11970100}]});
  const drifted=await api.snapshot(key);
  expect(drifted.forecast.stints?.[2]?.startMs).toBe(11940100);

  // (b) Outside the agreement it needs a new one on both sides: two minutes earlier, or the other role.
  const probe=(edit:(t:{id:string})=>object)=>{
    const input=strategyInput(drifted,people())!;
    const plan={stints:input.strategy!.plan.stints.map(t=>({...t,...edit(t)}))};
    const times=forecast(plan,input).stints.map(({id,startMs,endMs})=>({id,startMs,endMs}));
    return {review:review(input,plan),proposal:{version:drifted.version,inputRevision:drifted.inputRevision,plan,times}};
  };
  const earlier=probe(t=>t.id==='s1'?{laps:57}:{});
  expect(earlier.review).toMatchObject({conflicts:[],consents:[{memberId:'a',stintId:'s2',role:'spotter',start:11840100}]});
  expect(await api.accept(actor,command(drifted,'earlier'),earlier.proposal as never)).toMatchObject({error:'consent-required'});
  const swapped=probe(t=>t.id==='s2'?{driverId:'a',spotterId:'c'}:{});
  expect(swapped.review?.consents).toEqual([expect.objectContaining({memberId:'a',stintId:'s2',role:'driver'})]);
  expect(await api.accept(actor,command(drifted,'swapped'),swapped.proposal as never)).toMatchObject({error:'consent-required'});

  // (a) The agreement counts: nothing proposes to undo it. A repair starts a's duty 90 s later than agreed (still before a's own window), so the non-final s2
  // ends after the agreement but inside a's own window: adoptable on both sides.
  const repaired=alternatives(strategyInput(drifted,people(),{repair:{source:'manual',seconds:120}})!,drifted.version);
  expect(repaired.some(c=>c.consents.length||c.reason==='stint')).toBe(false);
  const repair=repaired.find(c=>c.reason==='repair')!;
  expect(repair).toMatchObject({conflicts:[],consents:[],plan:{stints:[{id:'s0'},{id:'s1',service:{repair:120}},{id:'s2',spotterId:'a'},{id:'s3'}]}});
  expect(repair.times[2]!.startMs-drifted.exceptions![0]!.start).toBe(90000);
  expect(repair.times[2]!.endMs).toBeGreaterThan(drifted.exceptions![0]!.end);
  expect(await api.accept(actor,command(drifted,'repair'),repair)).toMatchObject({version:4,
    exceptions:[{memberId:'a',stintId:'s2'}],race:{conflicts:[]}});
  const repairedState=await api.snapshot(key);

  // Manual replanning writes the same state and makes every earlier proposal stale. It still works with the agreement.
  const fuel={savingLitresPerLap:.6};
  const old=alternatives(strategyInput(repairedState,people(),fuel)!,repairedState.version);
  expect(old.length).toBeGreaterThan(0);
  expect(await api.dispatch(actor,{...command(repairedState,'manual'),action:{type:'replan',forecastRevision:repairedState.forecastRevision,
    changes:[{id:'s1',driverId:'c',spotterId:'ben'}]}})).toMatchObject({version:5});
  const saved=await api.snapshot(key);
  const stale=await api.accept(actor,command(saved,'old'),old[0]!) as {error:string};
  expect(stale.error).toBe("conflict");
  const recomputed=alternatives(strategyInput(saved,people(),fuel)!,saved.version);
  expect(recomputed[0]!.version).toBe(saved.version);
  // Fuel saving removes the last stop. The server can forecast that plan, but ben cannot spot until the finish.
  const fuelSaving=recomputed.find(c=>c.reason==='fuel')!;
  const shorter=adopt(saved,fuelSaving,people(),false) as Snapshot;
  expect(shorter.plan.stints.map(s=>s.id)).toEqual(['s0','s1','s2']);
  expect(shorter.forecast.stints?.at(-1)?.endMs).toBe(21000100);
  expect(fuelSaving.conflicts).toEqual([{code:'unavailable',memberId:'ben',stintId:'s1'}]);
  expect(await api.accept(actor,command(saved,'fuel'),fuelSaving)).toMatchObject({error:'invalid'});

  // Several minutes later a's own window covers the duty, so the agreement is no longer needed and no conflict remains.
  // d takes over ben's spotting, so s1 may run longer: an unrelated replan that keeps the agreement.
  entries(sql).save({memberId:'d',slotId:'s',carEntryId:'a',maxDrive:6,maxActive:6,spotterOnly:false,windows:[[-1200000,30000000]]});
  const joined=await api.snapshot(key);
  expect(joined.inputRevision).toBe(saved.inputRevision+1);
  expect(await api.dispatch(actor,{...command(joined,'d'),action:{type:'replan',forecastRevision:joined.forecastRevision,
    changes:[{id:'s1',spotterId:'d'}]}})).toMatchObject({version:6,race:{conflicts:[]}});
  const crewed=await api.snapshot(key);
  const longer=alternatives(strategyInput(crewed,people(),{repair:{source:'manual',seconds:330}})!,crewed.version)
    .find(c=>c.reason==='repair')!;
  expect(longer.times[2]!.startMs-crewed.exceptions![0]!.start).toBe(420000);
  expect(longer).toMatchObject({conflicts:[],consents:[]});
  expect(await api.accept(actor,command(crewed,'later'),longer)).toMatchObject({version:7,race:{conflicts:[]},exceptions:[]});
  db.close();
});

test('paired desktops send the same live commands, including strategies',()=>{
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'a'};
  const send=(type:string,k=key)=>deviceCommand(key,{key:k,commandId:'1',baseVersion:0,inputRevision:0,action:{type} as never});
  expect(['strategy','ask','answer','replan'].map(type=>send(type))).toEqual([true,true,true,true]);
  expect(send('assign')).toBe(false);
  expect(send('strategy',{...key,carEntryId:'b'})).toBe(false);
  expect(deviceCommand(undefined,{key,commandId:'1',baseVersion:0,inputRevision:0,action:{type:'strategy'}})).toBe(false);
});

test('one rule for agreements and consents',()=>{
  const g={memberId:'a',stintId:'s2',role:'spotter' as const,start:12000000,end:15000000};
  const windows=[[13000000,16000000]];
  // A later end is fine inside the member's own window, a start may be up to 60 s earlier.
  expect(agreed(g,{...g,start:12030000,end:15600000},windows,20000000)).toBe(true);
  expect(agreed(g,{...g,start:g.start-60000},windows,20000000)).toBe(true);
  expect(agreed(g,{...g,start:g.start-60001},windows,20000000)).toBe(false);
  expect(agreed(g,{...g,end:16500000},windows,20000000)).toBe(false);
  expect(agreed(g,{...g,role:'driver'},windows,20000000)).toBe(false);
  expect(agreed(g,{...g,stintId:'s3'},windows,20000000)).toBe(false);
  // A start several minutes later stays agreed while the end is covered; leaving every window it is not.
  expect(agreed(g,{...g,start:g.start+300000,end:g.end+300000},windows,20000000)).toBe(true);
  expect(agreed(g,{...g,start:g.start+300000,end:16300000},windows,20000000)).toBe(false);
  // (d) Requests and agreements match a displayed consent within 60 s.
  expect(matches(g,{...g,start:g.start+30000})).toBe(true);
  expect(matches(g,{...g,start:g.start-61000})).toBe(false);
  expect(matches(g,{...g,start:g.start+61000})).toBe(false);
});

test('strategy commands: strict ask, manual durations and stale candidates',async()=>{
  const db=new DatabaseSync(':memory:');
  const sql:RaceSql={exec:(query,...params)=>db.prepare(query).all(...params) as any};
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'a'};
  sql.exec('CREATE TABLE races(slotId TEXT,payload TEXT)');
  sql.exec('CREATE TABLE entries(slotId TEXT,carEntryId TEXT)');
  sql.exec('INSERT INTO races VALUES (?,?)','s',JSON.stringify({eventId:'e',startMs:100,durationSec:21000}));
  sql.exec('INSERT INTO entries VALUES (?,?)','s','a');
  for(const memberId of ['a','b','c'])entries(sql).save({memberId,slotId:'s',carEntryId:'a',maxDrive:4,
    maxActive:5,spotterOnly:memberId==='c',windows:[[-1200000,30000000]]});
  const people=()=>entries(sql).all();
  let now=100;
  const api=commands({sql,transactionSync:fn=>fn()},()=>now,()=>{});
  const actor={teamId:'t',userId:'u',memberId:'c',role:'chief'} as const;
  const {inputRevision}=await api.snapshot(key);
  const drivers=['a','b','c'].map(memberId=>({memberId,pace:100,litresPerLap:1}));
  const draft={settings:{track:0,car:0,usableLitres:60,reserve:0,manualMinutes:10,pitSeconds:70,drivers},
    stints:[{id:'s0',driverId:'a',spotterId:'c'},{id:'s1',driverId:'b',spotterId:'c'},{id:'s2',driverId:'a',spotterId:'c'},{id:'s3',driverId:'b',spotterId:'c'}]};
  const cmd={key,inputRevision,commandId:'save',baseVersion:0};
  await api.dispatch(actor,{...cmd,action:{type:'save',draft}});
  await api.dispatch(actor,{...cmd,commandId:'final',baseVersion:1,action:{type:'finalize',acceptWarnings:true}});
  expect(await api.dispatch(actor,{...cmd,commandId:'live',baseVersion:2,action:{type:'bind',session:null}})).toMatchObject({live:true});

  // A duration set by hand for s2.
  const live=await api.snapshot(key);
  expect(await api.dispatch(actor,{key,commandId:'minutes',baseVersion:live.version,inputRevision,
    action:{type:'replan',forecastRevision:live.forecastRevision,changes:[{id:'s2',minutes:50}]}})).toMatchObject({version:3});
  const manual=await api.snapshot(key);
  expect(manual.plan.stints[2]).toMatchObject({minutes:50});
  const span=(s:Snapshot)=>s.forecast.stints![2]!.endMs-s.forecast.stints![2]!.startMs;
  expect(span(manual)).toBe(3000000);
  const repair=alternatives(strategyInput(manual,people(),{repair:{source:'manual',seconds:60}})!,manual.version)
    .find(c=>c.reason==='repair')!;
  expect(repair).toMatchObject({running:0,plan:{stints:[{id:'s0'},{id:'s1',service:{repair:60}},{id:'s2'},{id:'s3'}]}});
  expect(repair.times[2]!.endMs-repair.times[2]!.startMs).toBe(3000000);
  const strategy=(s:Snapshot,commandId:string,action:object):Command=>
    ({key,commandId,baseVersion:s.version,inputRevision:s.inputRevision,action:{type:'strategy',...action} as never});

  // Only a boolean ask and no other fields: anything else neither adopts nor asks.
  for(const [id,action] of [['one',{candidate:repair,ask:1}],['text',{candidate:repair,ask:'x'}],
    ['extra',{candidate:repair,note:'x'}]] as const)
    expect(await api.dispatch(actor,strategy(manual,id,action))).toEqual({error:'invalid'});
  expect(await api.snapshot(key)).toMatchObject({version:3,plan:manual.plan});

  // Candidates keep the manual duration, the server refuses laps or saving for it.
  const lapped={...repair,plan:{stints:repair.plan.stints.map(t=>t.id==='s2'?{...t,laps:20}:t)}};
  expect(await api.accept(actor,strategy(manual,'lapped',{}),lapped)).toEqual({error:'invalid'});
  expect(await api.accept(actor,strategy(manual,'repair',{}),repair)).toMatchObject({version:4});
  const adopted=await api.snapshot(key);
  expect(adopted.plan.stints[1]).toMatchObject({service:{repair:60}});
  expect(adopted.plan.stints[2]).toMatchObject({minutes:50});
  expect(span(adopted)).toBe(3000000);
  expect(adopted.forecast.stints?.map(f=>f.startMs)).toEqual(repair.times.map(t=>t.startMs));

  // A stop since the computation makes a candidate for the now running stint outdated, not invalid.
  const again=alternatives(strategyInput(adopted,people(),{repair:{source:'manual',seconds:30}})!,adopted.version)
    .find(c=>c.reason==='repair')!;
  expect(again.plan.stints[1]?.service).toEqual({repair:90});
  now=3000000;
  expect(await api.dispatch(actor,{key,commandId:'entry',baseVersion:adopted.version,inputRevision,
    action:{type:'race',forecastRevision:adopted.forecastRevision,event:{type:'entry',at:0}}})).toMatchObject({version:4,race:{index:1}});
  const stopped=await api.snapshot(key);
  expect(await api.accept(actor,strategy(stopped,'stale',{}),again)).toMatchObject({error:'conflict'});
  // A candidate that changes a stint it already saw running stays invalid.
  const forged={...again,running:1,plan:{stints:again.plan.stints.map(t=>t.id==='s1'?{...t,driverId:'a'}:t)}};
  expect(await api.accept(actor,strategy(stopped,'forged',{}),forged)).toEqual({error:'invalid'});
  expect(await api.accept(actor,strategy(stopped,'future',{}),{...again,running:2})).toEqual({error:'invalid'});
  db.close();
});
