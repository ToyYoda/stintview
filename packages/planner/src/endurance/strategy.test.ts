import { expect,test } from 'vitest';
import { alternatives,savingThreshold } from './strategy';
import { forecast } from './forecast';
import { validate } from './rules';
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
  expect(fuel(.5)[0]).toMatchObject({netSeconds:20,threshold:null,stops:0,version:7,inputRevision:4,
    plan:{stints:[{...pair[0],saving:{litresPerLap:.6,loss:.5}}]}});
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

test('saving stints carry their consumption, fuel and slower pace',()=>{
  const stints=[{id:'s0',driverId:'c',spotterId:'a'},...pair];
  const input=race(stints,{savingLitresPerLap:.6});
  input.durationSeconds=12500;
  input.service!.fuel=60;
  input.actual={s0:{startMs:0,endMs:3000000,laps:30}};
  const fuel=alternatives(input,1).find(c=>c.reason==='fuel')!;
  // 95 laps at 0.6 l take in 57 l instead of the configured 60 l.
  expect(fuel.plan.stints).toEqual([stints[0],{...pair[0],saving:{litresPerLap:.6},service:{fuel:57}}]);
  expect(fuel.netSeconds).toBe(101.5);
  expect(fuel.threshold).toBeCloseTo(101.5/95);
  // The stored plan reproduces the candidate's times and fits the tank.
  expect(forecast(fuel.plan,input).stints.map(({id,startMs,endMs})=>({id,startMs,endMs}))).toEqual(fuel.times);
  expect(validate(fuel.plan,input).map(v=>v.code)).not.toContain('tank');
  // Only saving stints are checked: explicit laps of a normal stint stay as valid as before.
  const {saving:_,...plain}=fuel.plan.stints[1]!;
  expect(validate({stints:[stints[0]!,{...plain,laps:95}]},input).map(v=>v.code)).not.toContain('tank');
  expect(validate({stints:[stints[0]!,{...fuel.plan.stints[1]!,laps:101},pair[1]!]},{...input,durationSeconds:20000}))
    .toContainEqual({code:'tank',stintId:'s1'});
  // A known loss slows the saving stint in the stored plan as well.
  const slow=alternatives({...input,strategy:{...input.strategy!,savingLoss:.2}},1).find(c=>c.reason==='fuel')!;
  expect(forecast(slow.plan,input).stints.map(({id,startMs,endMs})=>({id,startMs,endMs}))).toEqual(slow.times);
  const laps=forecast(slow.plan,input).stints[1]!.laps;
  expect(slow.netSeconds).toBeCloseTo(200-70-Number(slow.plan.stints[1]!.service?.fuel)/2-.2*laps);
});

test('a later end past the window is a conflict, not a consent',()=>{
  const stints=[{id:'s1',driverId:'a',spotterId:'b'},{id:'s2',driverId:'b',spotterId:'c'}];
  const input=race(stints);
  // b laps in 103 s, so boxing two laps earlier lets the final crossing slip to 10093 s.
  input.participants=[
    {memberId:'a',windows:[[-1200000,5800000]]},
    {memberId:'b',pace:103,windows:always},
    {memberId:'c',windows:[[4800000,10090000]]}];
  const early=alternatives(input,2).find(c=>c.reason==='stint');
  expect(early?.plan.stints[0]?.laps).toBe(58);
  expect(early?.times[1]).toEqual({id:'s2',startMs:5800000,endMs:10093000});
  expect(early?.consents).toEqual([]);
  expect(early?.conflicts).toEqual([{code:'unavailable',memberId:'c',stintId:'s2'}]);
});

test('shifted duties get a new crew instead of disappearing',()=>{
  const stints=[{id:'s1',driverId:'a',spotterId:'b'},{id:'s2',driverId:'b',spotterId:'d'},{id:'s3',driverId:'c',spotterId:'a'}];
  const input=race(stints,{repair:{source:'secured',seconds:30}});
  input.durationSeconds=14000;
  input.participants=[...'abd'].map(memberId=>({memberId,windows:always}));
  // c can drive the planned last stint to 14040 s, but not the 30 s later one.
  input.participants.push({memberId:'c',windows:[[-1200000,14050000]]});
  const repair=alternatives(input,3).find(c=>c.reason==='repair')!;
  expect(repair.plan.stints.slice(0,2)).toEqual([stints[0],{...stints[1],service:{repair:30}}]);
  expect(repair.plan.stints[2]?.id).toBe('s3');
  expect([repair.plan.stints[2]?.driverId,repair.plan.stints[2]?.spotterId]).not.toContain('c');
  expect(repair.conflicts).toEqual([]);
});

test('one alternative, or the best three of more',()=>{
  // Only the reported repair varies the plan: exactly one candidate.
  const one=alternatives(race(pair,{repair:{source:'secured',seconds:30}}),1);
  expect(one).toMatchObject([{id:'repair-1',reason:'repair',plan:{stints:[pair[0],{...pair[1],service:{repair:30}}]}}]);

  // a leaves at 5900 s: boxing one or two laps earlier, a smaller last fill and the repair make four.
  const stints=[{id:'s1',driverId:'a',spotterId:'b'},{id:'s2',driverId:'b',spotterId:'c'}];
  const input=race(stints,{repair:{source:'secured',seconds:30}});
  input.service!.fuel=60;
  input.participants=[{memberId:'a',windows:[[-1200000,5900000]]},{memberId:'b',windows:always},{memberId:'c',windows:always}];
  const {repair:_,...withoutRepair}=input.strategy!;
  expect(alternatives({...input,strategy:withoutRepair},2).map(c=>c.reason)).toEqual(['stint','stint','finish']);
  // Conflict-free candidates come first; the reported repair keeps the last place instead of the finish fill.
  const three=alternatives(input,2);
  expect(three.map(c=>[c.id,c.plan.stints[0]?.laps])).toEqual([['stint-1',59],['stint-2',58],['repair-3',undefined]]);
  expect(three.some(c=>c.reason==='finish')).toBe(false);
});

test('an unknown saving loss ranks behind a known net effect',()=>{
  const input=race(pair,{savingLitresPerLap:.6});
  input.service!.fuel=60;
  // Saving away the stop (70 s lane, 30 s fuel) gains up to 100 s, the smaller last fill certainly 10 s.
  const options=alternatives(input,1);
  expect(options.map(c=>[c.reason,c.netSeconds])).toEqual([['finish',10],['fuel',100]]);
  expect(options[1]!.threshold).toBeCloseTo(1);
  // With a known loss the net effect counts as usual.
  expect(alternatives(race(pair,{savingLitresPerLap:.6,savingLoss:.1}),1)[0]).toMatchObject({reason:'fuel',threshold:null});
});

test('a duration set by hand stays in every candidate',()=>{
  const stints=[{id:'s0',driverId:'c',spotterId:'a'},{id:'s1',driverId:'a',spotterId:'b'},{id:'s2',driverId:'b',spotterId:'a'}];
  const input=race(stints,{savingLitresPerLap:.6,repair:{source:'manual',seconds:20}});
  input.durationSeconds=13000;
  input.service!.fuel=60;
  input.actual={s0:{startMs:0,endMs:3000000,laps:30}};
  // Without the manual duration, fuel saving would change s1.
  expect(alternatives(input,1).some(c=>c.plan.stints[1]?.saving)).toBe(true);
  input.fixed={s1:4000};
  const options=alternatives(input,1);
  expect(options.length).toBeGreaterThan(0);
  for (const c of options) {
    expect(c.running).toBe(0);
    const s1=c.plan.stints[1]!;
    expect([s1.laps,s1.saving]).toEqual([undefined,undefined]);
    expect(c.times[1]).toEqual({id:'s1',startMs:3000000,endMs:7000000});
  }
  expect(options.find(c=>c.reason==='repair')?.plan.stints[1]?.service).toEqual({repair:20});
});
