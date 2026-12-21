import { test, expect } from 'vitest';
import { estimate, forecast } from './forecast';
const base = { usableLitres:100,reserve:1,litresPerLap:3.4,pace:141.35 };
const stints = ['a','b','c'].map(id=>({id,driverId:id,spotterId:null}));
const input = {...base,startMs:1000,durationSeconds:9000,track:1,car:2,participants:[],
  service:{laneLoss:20,fillRate:2,tyreTime:10,simultaneous:true,tyres:4,fuel:10,repair:3}};
test('variableStints',()=>{
  expect(estimate(base).laps).toBe(29);
  const result = forecast({stints},input);
  expect(result.starts[1]! - result.starts[0]!).toBe(Math.round(29*141.35*1000));
  expect(result.stopsCharged).toBe(stints.length-1);
  expect(result.stints.map(s=>s.stopSeconds)).toEqual([0,33,33]);
  expect(result.stints.at(-1)?.laps).toBe(6);
});
test('in and out once, last lap after exact expiry',()=>{
  const result = forecast({stints},{...input,pace:100,durationSeconds:3000,inSeconds:2,outSeconds:3,
    service:{...input.service,simultaneous:false}});
  expect(result.starts[1]).toBe(2903000);
  expect(result.stints[1]).toMatchObject({stopSeconds:38,laps:1,endMs:3044000});
  expect(forecast({stints},{...input,pace:100,durationSeconds:200}).stints[0]?.laps).toBe(3);
});
test('fallback per field and current stint',()=>{
  expect(estimate({...base,pace:undefined,litresPerLap:0,live:{pace:90,litresPerLap:0},
    training:{pace:92,litresPerLap:3}})).toMatchObject({laps:33,pace:90,fuelSource:'training'});
  expect(estimate({usableLitres:0,manualMinutes:41.5}).seconds).toBe(2490);
  expect(forecast({stints},{...input,current:{id:'a',nowMs:80000,remainingLaps:2,remainingLapSeconds:20}})
    .starts[1]).toBe(241350);
});
test('manual duration includes time already driven',()=>{
  const current = {id:'a',nowMs:input.startMs+20*60000,remainingLaps:0,remainingLapSeconds:0};
  const result = forecast({stints},{...input,pace:undefined,manualMinutes:40,current});
  expect(result.starts[1]).toBe(input.startMs+40*60000);
});
test('explicit zero laps are invalid even with pace',()=>{
  expect(()=>forecast({stints:[{...stints[0]!,laps:0}]},input)).toThrow('laps');
});
