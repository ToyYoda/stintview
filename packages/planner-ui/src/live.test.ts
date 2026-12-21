import {test,expect} from 'vitest';
import {editableStints,previewLive} from '../../planner/src/endurance/replan';
import type {Snapshot} from '../../protocol/src/cloud';
test('lockedPast',()=>{
  const stints=Array.from({length:6},(_,i)=>({id:String(i),driverId:'a',spotterId:'c',from:i*600000,to:(i+1)*600000}));
  const s:Snapshot={live:true,race:{index:2,finishMs:3600000,stops:[],pitSeconds:0},serverMs:1000,plan:{stints},
    version:1,forecastRevision:2,seq:1,inputRevision:1,key:{teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'},
    updatedMs:0,source:null,events:[],forecast:{starts:stints.map(v=>v.from),stints:stints.map(v=>({id:v.id,startMs:v.from,endMs:v.to,laps:0,source:'live'}))}};
  expect(editableStints(s)).toEqual([4,5,6]);
  const a={type:'replan' as const,forecastRevision:2,changes:[{id:'3',driverId:'ben',minutes:9}]};
  expect(previewLive(s,{...a,forecastRevision:1})).toMatchObject({error:'conflict'});
  expect(previewLive(s,{...a,changes:[{id:'2',driverId:'ben'}]})).toMatchObject({error:'invalid'});
  const next=previewLive(s,a);
  if('error' in next)throw Error(next.error);
  expect(next.plan.stints[3]!.driverId).toBe('ben');
  // The duration set by hand stays marked: strategy candidates keep it.
  expect(next.plan.stints[3]!.minutes).toBe(9);
  expect(next.forecast.starts[4]).toBe(2340000);
  expect(s.plan.stints[3]!.driverId).toBe('a');
});

test('alternatives start on their own only in an open panel and back off after a failure',async()=>{
  const {automatic,RETRY_MS}=await import('./EndurancePanel');
  expect(automatic(true,false,undefined,1000)).toBe(true);
  // Collapsed pit wall panel or a running computation: no automatic start.
  expect(automatic(false,false,undefined,1000)).toBe(false);
  expect(automatic(true,true,undefined,1000)).toBe(false);
  // After a failure the next 10 s snapshots do not retry, only after the pause.
  expect(automatic(true,false,1000,1000+10000)).toBe(false);
  expect(automatic(true,false,1000,1000+RETRY_MS-1)).toBe(false);
  expect(automatic(true,false,1000,1000+RETRY_MS)).toBe(true);
});

test('a declined or expired request keeps a recompute due until a comparison starts',async()=>{
  const {watch}=await import('./EndurancePanel');
  const ask={id:'q',memberId:'m',stintId:'3',role:'driver' as const,start:5000,expires:9000};
  let w=watch({declined:[],pending:new Map(),stale:false},[ask],1000);
  expect(w.stale).toBe(false);
  // The decline arrives while the panel is collapsed: the mark stays over later snapshots.
  w=watch(w,[{...ask,accepted:false}],2000);
  expect(w.stale).toBe(true);
  expect(w.declined).toEqual([{memberId:'m',stintId:'3',role:'driver',start:5000}]);
  w=watch(w,[{...ask,accepted:false}],3000);
  expect(w.stale).toBe(true);
  // An expired request is also due; a granted one is not.
  const e=watch(watch({declined:[],pending:new Map(),stale:false},[ask],1000),[ask],9000);
  expect(e.stale).toBe(true);
  const g=watch(watch({declined:[],pending:new Map(),stale:false},[ask],1000),[{...ask,accepted:true}],2000);
  expect(g.stale).toBe(false);
});
