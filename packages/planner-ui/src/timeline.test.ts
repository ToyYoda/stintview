import {test,expect} from 'vitest';
import {assignRole,widthRatio} from './Timeline';
import {forecast,planningInput,fillGaps,validate} from '@stintview/planner';
import {applyPlan,withdraw} from '../../../apps/cloud/src/plan-actions';

test('stableDrag',()=>{
  const before={stints:['a','b'].map((id,i)=>({id,driverId:'x',spotterId:'y',from:i+1,to:i+2}))};
  const afterDrop=assignRole(before,'b','driver','y');
  expect(widthRatio(57,63)).toBeCloseTo(57/63);
  expect(afterDrop.stints[1]).toMatchObject({id:before.stints[1]!.id,driverId:'y',spotterId:'x'});
  const afterWithdrawal=withdraw(before,'x',0,false);
  expect(afterWithdrawal.canActivate).toBe(false);
  expect(afterWithdrawal.plan).toEqual(before);
  expect(withdraw(before,'x',1,true).plan.stints.map(s=>s.driverId)).toEqual(['x',null]);
});

test('fallback gaps, matching training and manual pace change downstream starts',()=>{
  const input=planningInput({startMs:0,durationSec:7200,rules:{fairShare:true}},
    [{memberId:'x'},{memberId:'y'}],
    [{memberId:'x',track:3,car:1,pace:80,litresPerLap:3},{memberId:'x',track:2,car:1,pace:90,litresPerLap:3}],
    {track:2,car:1,usableLitres:90,reserve:0,pitSeconds:60,manualMinutes:60,drivers:[{memberId:'y',pace:100}]});
  const gaps=fillGaps({stints:[]},input);
  expect(validate(gaps,input)).toContainEqual({code:'open-spotter',stintId:'stint-1'});
  const x=assignRole(gaps,'stint-1','driver','x');
  expect(forecast(x,input).starts[1]).toBe(2700000);
  expect(forecast(assignRole(x,'stint-1','driver','y'),input).starts[1]).toBe(3000000);
});

test('live withdrawal only unlocks the vacated role',()=>{
  const settings={track:0,car:0,usableLitres:100,reserve:0,manualMinutes:60,pitSeconds:0,drivers:[]};
  const race={startMs:0,durationSec:10800};
  const people=['a','b','c','d'].map(memberId=>({memberId,windows:[[-1200000,10800000] as [number,number]]}));
  const plan={stints:['a','b','c'].map((driverId,i)=>({id:String(i),driverId,spotterId:'d',from:i*3600000,to:(i+1)*3600000}))};
  const state={settings,finalized:true,live:true,serverMs:1000,forecastRevision:0,...withdraw(plan,'b',1000,true)};
  const apply=(stints=plan.stints,config=settings)=>applyPlan(structuredClone(state) as unknown as import('../../../packages/protocol/src/cloud').Snapshot,
    {type:'save',draft:{settings:config,stints}},race,people,[],[]);
  expect(apply(plan.stints.map((s,i)=>i===2?{...s,driverId:'a'}:s))).toBe(false);
  expect(apply(plan.stints.map((s,i)=>i===1?{...s,spotterId:'a'}:s))).toBe(false);
  expect(apply(plan.stints,{...settings,reserve:3})).toBe(false);
  expect(apply(plan.stints.map((s,i)=>i===1?{...s,driverId:'a'}:s))).toBe(true);
});

import {parseUtc} from './History';
test('UTC correction requires a zone',()=>{
  expect(parseUtc('2026-10-25T02:30')).toBeNaN();
  expect(parseUtc('2026-10-25T02:30Z')).toBe(Date.UTC(2026,9,25,2,30));
  expect(parseUtc('2026-10-25T02:30+02:00')).toBe(Date.UTC(2026,9,25,0,30));
});
