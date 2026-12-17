import { expect,test } from 'vitest';
import { score,solve } from './solve';
import { validate } from './rules';
import type { RaceInput,Plan } from './types';

function race(hours:number,ids:string[]):RaceInput {
  return {startMs:0,durationSeconds:hours*3600,track:1,car:1,usableLitres:90,manualMinutes:60,
    rules:{fairShare:false},participants:ids.map(memberId=>({memberId,windows:[[-1200000,90000000]]}))};
}
test('restFirst compares all 16 joint assignments',()=>{
  const input=race(4,['b','a']);
  const scores=Array.from({length:16},(_,mask)=>{
    const plan:Plan={stints:Array.from({length:4},(_,i)=>({
      id:String(i),driverId:mask>>i&1?'a':'b',spotterId:mask>>i&1?'b':'a'
    }))};
    return score(plan,input);
  });
  const exhaustiveBestScore=scores.sort((a,b)=>{
    for (const [i,n] of a.entries()) if (n!==b[i]) return b[i]!-n;
    return 0;
  })[0];
  const result=solve(input,1000);
  expect(result.status).toBe('optimal');
  expect(score(result.plan,input)).toEqual(exhaustiveBestScore);
  expect(result.plan.stints.map(s=>s.driverId)).toEqual(['a','a','b','b']);
  const impossible=race(4,['a']);
  expect(solve(impossible,100)).toMatchObject({complete:false,status:'impossible'});
  expect(solve(input,0)).toMatchObject({complete:false,status:'timeout'});
});
test('eight hours between services minus preparation',()=>{
  const input=race(18,['a','b','c','s']);
  input.participants[3]!.spotterOnly=true;
  const plan={stints:[...'abbbbbbbbaccccccca'].map((driverId,i)=>({id:String(i),driverId,spotterId:'s'}))};
  expect(score(plan,input)[0]!/60).toBe(460);
});
test('24 h under budget',()=>{
  const ids=[...'abcdef'];
  const input=race(24,ids);
  Object.assign(input,{pace:101,litresPerLap:2.6,rules:{fairShare:true,registeredDrivers:ids}});
  for (const p of input.participants) Object.assign(p,{maxDrive:2,maxActive:3});
  const budgetMs=500;
  const start=performance.now();
  const result=solve(input,budgetMs);
  // Allow for scheduling pauses on shared CI runners.
  expect(performance.now()-start).toBeLessThan(3*budgetMs);
  expect(result.complete).toBe(true);
  expect(validate(result.plan,input)).toEqual([]);
  expect(result.plan.stints.length).toBeGreaterThanOrEqual(24);
  expect(score(result.plan,input)[0]).toBeGreaterThan(10*3600);
});
test('preserves locked roles and distinguishes missing estimates',()=>{
  const input=race(2,['a','b']);
  input.fixedStints=[{id:'locked',driverId:null,spotterId:'a'}];
  expect(solve(input).plan.stints[0]).toEqual({id:'locked',driverId:'b',spotterId:'a'});
  delete input.manualMinutes;
  expect(solve(input).status).toBe('missing-estimate');
});
