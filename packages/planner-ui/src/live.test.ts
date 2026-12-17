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
  expect(next.forecast.starts[4]).toBe(2340000);
  expect(s.plan.stints[3]!.driverId).toBe('a');
});
