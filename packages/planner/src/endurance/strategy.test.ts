import { expect,test } from 'vitest';
import { alternatives,savingThreshold } from './strategy';
import type { RaceInput,Stint } from './types';

const always=[[-1200000,90000000]] as [number,number][];
// About 100 laps at 100 s, a full tank lasts 60 laps and the only stop costs 70 s in the lane.
function race(stints:Stint[],strategy:Partial<NonNullable<RaceInput['strategy']>>={}):RaceInput {
  return {startMs:0,durationSeconds:9990,track:1,car:1,usableLitres:60,pace:100,litresPerLap:1,
    rules:{fairShare:false},participants:['a','b','c'].map(memberId=>({memberId,windows:always})),
    service:{laneLoss:70,fillRate:2,tyreTime:0,simultaneous:false,fuel:0,tyres:0,repair:0},
    strategy:{plan:{stints},inputRevision:4,...strategy}};
}
const pair=[{id:'s1',driverId:'a',spotterId:'b'},{id:'s2',driverId:'b',spotterId:'a'}];

test('netGain',()=>{
  expect(savingThreshold(70,100)).toBeCloseTo(.70);
  expect(savingThreshold(0,100)).toBeNull();

  const fuel=(savingLoss?:number)=>alternatives(race(pair,{savingLitresPerLap:.6,savingLoss}),7)
    .filter(c=>c.reason==='fuel');
  // 0.9 s over 100 laps outweighs the single 70 s stop that disappears.
  expect(fuel(.9)).toEqual([]);
  expect(fuel(.5)[0]).toMatchObject({netSeconds:20,threshold:null,stops:0,version:7,inputRevision:4});
  expect(fuel()[0]).toMatchObject({netSeconds:70,stops:0});
  expect(fuel()[0]!.threshold).toBeCloseTo(.70);
  // A lighter tank that keeps the stop earns nothing.
  expect(alternatives(race(pair,{savingLitresPerLap:.9,savingLoss:0}),7).filter(c=>c.reason==='fuel')).toEqual([]);

  const input=race(pair,{savingLitresPerLap:.6,savingLoss:.5,repair:{source:'secured',seconds:30}});
  input.service!.fuel=60;
  const options=alternatives(input,7);
  expect(options.length).toBeLessThanOrEqual(3);
  expect(new Set(options.map(c=>JSON.stringify(c.plan))).size).toBe(options.length);
  expect(options.some(c=>c.netSeconds<0 && c.reason==="fuel")).toBe(false);
  expect(options.map(c=>c.reason)).toEqual(expect.arrayContaining(['fuel','finish','repair']));
  const finish=options.find(c=>c.reason==='finish')!;
  // The last stop only fills the 40 laps to the final crossing: 40 l instead of 60 l at 2 l/s.
  // Its shorter stop wins the 40th lap that the 39 litres of the first guess would miss.
  expect(finish.plan.stints[1]!.service).toEqual({fuel:40});
  expect(finish.netSeconds).toBe(10);
  expect(finish.times.map(t=>t.startMs)).toEqual([0,6000000]);
  expect(options.find(c=>c.reason==='repair')).toMatchObject({netSeconds:-30,plan:{stints:[pair[0],{...pair[1],service:{repair:30}}]}});
  for (const c of options) expect(c).toMatchObject({version:7,inputRevision:4,conflicts:[],consents:[]});

  // Nothing to vary is no alternative, and neither is a race without any estimate.
  const noSolution=alternatives({...race(pair),pace:undefined,litresPerLap:undefined},7);
  expect(noSolution).toEqual([]);
  expect(alternatives(race(pair),7)).toEqual([]);
  expect(alternatives({...race(pair),strategy:undefined},7)).toEqual([]);
});

test('damage needs a value and past stints stay fixed',()=>{
  const suspected=alternatives(race(pair,{repair:{source:'suspected'}}),1);
  expect(suspected.filter(c=>c.reason==='repair')).toEqual([]);
  const stints=[{id:'s0',driverId:'c',spotterId:'a'},...pair];
  const input=race(stints,{repair:{source:'manual',seconds:12},savingLitresPerLap:.6});
  input.durationSeconds=13000;
  input.service!.fuel=0;
  input.actual={s0:{startMs:0,endMs:3000000,laps:30}};
  for (const c of alternatives(input,1)) {
    expect(c.plan.stints[0]).toEqual(stints[0]);
    expect(c.times[0]).toEqual({id:'s0',startMs:0,endMs:3000000});
  }
  expect(alternatives(input,1).find(c=>c.reason==='repair')?.plan.stints[1]?.service).toEqual({repair:12});
});

test('earlier handover stays conditional until consent',()=>{
  const stints=[{id:'s1',driverId:'a',spotterId:'b'},{id:'s2',driverId:'b',spotterId:'c'}];
  const input=race(stints);
  input.participants=[
    {memberId:'a',windows:[[-1200000,5800000]]},
    {memberId:'b',windows:always},
    {memberId:'c',windows:[[4800000,90000000]]}];
  const options=alternatives(input,2);
  const early=options.find(c=>c.reason==='stint');
  expect(early?.plan.stints[0]?.laps).toBe(58);
  expect(early?.conflicts).toEqual([]);
  expect(early?.consents).toEqual([{memberId:'c',stintId:'s2',role:'spotter',previous:6000000,start:5800000,
    end:early!.times[1]!.endMs}]);
});
