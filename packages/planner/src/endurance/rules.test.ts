import {expect,test} from 'vitest';
import {fairShare,shareReport,validate} from './rules';
import type {Plan,RaceInput} from './types';

function race():RaceInput {
  return {startMs:1200000,durationSeconds:12000,track:1,car:2,pace:60,litresPerLap:1,usableLitres:100,
    rules:{fairShare:false}, participants:['a','b','c'].map(memberId=>({
      memberId,windows:[[0,20000000]],maxDrive:2,maxActive:3
    }))};
}
function plan(roles:string):Plan {
  return {stints:[...roles].map((r,n)=>({id:String(n),laps:30,
    driverId:r==='F'?'a':'b',spotterId:r==='S'?'a':'c'}))};
}
const codes=(p:Plan,i:RaceInput)=>validate(p,i).map(v=>v.code);

test('fairShareBoundary',()=>{
  expect([100,104,105].map(n=>fairShare(n,2))).toEqual([13,13,14]);
  expect(()=>fairShare(100,0)).toThrow();
  const i=race(), p=plan('FS');
  i.rules={fairShare:true,registeredDrivers:['a','b']};
  p.stints[0]!.laps=13;
  p.stints[1]!.laps=91;
  expect(validate(p,i)).toEqual([]);
  p.stints[1]!.laps=92;
  expect(validate(p,i)).toEqual([{code:'fair-share',memberId:'a'}]);
  i.fixedDuties=[{memberId:'a',interval:[0,1],key:{teamId:'t',eventId:'e',slotId:'s',carEntryId:'other'}}];
  expect(codes(p,i)).toContain('overlap');
});
test('spotting resets driving, only a free stint resets activity',()=>{
  const i=race();
  i.participants[0]!.maxDrive=1;
  expect(codes(plan('FSF'),i)).toEqual([]);
  expect(codes(plan('FFSS'),i)).toEqual(['max-drive','max-active']);
  expect(codes(plan('FS-FS'),i)).toEqual([]);
});
test('both roles require full preparation, distinct members and checked rules',()=>{
  const i=race();
  i.participants[2]!.windows=[[1,20000000]];
  expect(codes(plan('F'),i)).toEqual(['unavailable']);
  const p=plan('F');
  p.stints[0]!.spotterId='a';
  expect(codes(p,i)).toContain('same-role');
  delete i.rules;
  expect(codes(p,i)).toContain('unchecked');
});
test('confirmed reserve counts, crew excluded, provisional and empty lists flagged',()=>{
  const i=race(),p=plan('FS');
  i.rules={fairShare:true};
  expect(shareReport(p,i)).toMatchObject({provisional:true,minimum:8});
  i.rules.registeredDrivers=['a','b','reserve'];
  expect(validate(p,i)).toEqual([{code:'fair-share',memberId:'reserve'}]);
  i.rules.registeredDrivers=[];
  expect(shareReport(p,i)?.minimum).toBeNull();
  expect(codes(p,i)).toContain('unchecked');
});
test('actual credits do not assume planned driver, final excludes future laps',()=>{
  const i=race(),p=plan('FS');
  i.rules={fairShare:true,registeredDrivers:['a','b']};
  i.actual={'0':{startMs:i.startMs,endMs:3000000,laps:30}};
  expect(codes(p,i)).toContain('unknown-laps');
  i.credits={teamLaps:30,byDriver:{a:3,b:27}};
  expect(shareReport(p,i)?.drivers[0]).toMatchObject({actual:3,planned:0,remaining:5});
  i.credits.final=true;
  delete i.pace;
  expect(shareReport(p,i)).toMatchObject({minimum:4,teamLaps:30});
});
test('delayed credits cannot erase known completed laps',()=>{
  const i=race(),p=plan('FS');
  i.rules={fairShare:true,registeredDrivers:['a','b']};
  i.actual={'0':{startMs:i.startMs,endMs:3000000,laps:30}};
  i.credits={teamLaps:20,byDriver:{a:20}};
  expect(shareReport(p,i)).toMatchObject({teamLaps:60,minimum:8,unknownLaps:10});
  expect(codes(p,i)).toContain('unknown-laps');
});
test('misassigned crew cannot reduce the provisional minimum',()=>{
  const i=race(),p=plan('FS');
  i.rules={fairShare:true};
  i.participants[0]!.spotterOnly=true;
  expect(shareReport(p,i)).toMatchObject({minimum:15,drivers:[{memberId:'b'}]});
  expect(codes(p,i)).toContain('ineligible');
});
test('current stint counts only remaining laps and crew cannot drive',()=>{
  const i=race(),p=plan('FS');
  i.rules={fairShare:true,registeredDrivers:['a','b']};
  i.current={id:'0',nowMs:1800000,remainingLaps:20,remainingLapSeconds:60};
  i.credits={teamLaps:10,byDriver:{a:10}};
  expect(shareReport(p,i)).toMatchObject({teamLaps:60,drivers:[
    {actual:10,planned:20},{actual:0,planned:30}
  ]});
  i.participants[0]!.spotterOnly=true;
  expect(codes(p,i)).toEqual(['ineligible']);
  i.rules.fairShare=false;
  expect(shareReport(p,i)).toBeNull();
});
