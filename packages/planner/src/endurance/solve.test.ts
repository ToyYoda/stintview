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

// Rest that a simple local search reached with unlimited time, less one stint.
test.each([[4,5.4],[5,7.6]])('24 h with %i people keeps long rests within the time limit',(n,hours)=>{
  const input=race(24,[...'abcde'].slice(0,n));
  for (const p of input.participants) Object.assign(p,{maxDrive:2,maxActive:3,pace:141.35,litresPerLap:3.4});
  const result=solve(input,2000);
  expect(validate(result.plan,input).filter(v=>v.code!=='unchecked')).toEqual([]);
  expect(score(result.plan,input)[0]! / 3600).toBeGreaterThan(hours);
});
test('narrow windows are kept, locked roles stay when time runs out',()=>{
  const input=race(24,[...'abcdef']);
  const H=3600000, all:[number,number]=[-H,26*H];
  const windows:[number,number][][]=[[[-H,12*H]],[[-H,9*H],[17*H,26*H]],[[8*H,26*H]],[[-H,6*H],[14*H,26*H]],[[4*H,20*H]],[all]];
  for (const [i,p] of input.participants.entries()) Object.assign(p,{maxDrive:2,maxActive:3,windows:windows[i]});
  input.fixedStints=[{id:'x',driverId:null,spotterId:'b'},{id:'y',driverId:'d',spotterId:null}];
  const {plan,complete}=solve(input,2000);
  expect(complete).toBe(true);
  expect(validate(plan,input).filter(v=>v.code!=='unchecked' && v.code!=='unknown-laps')).toEqual([]);
  expect(plan.stints[0]).toMatchObject({id:'x',spotterId:'b'});
  expect(plan.stints[1]).toMatchObject({id:'y',driverId:'d'});
  expect(new Set(plan.stints.map(s=>s.id)).size).toBe(plan.stints.length);
});
