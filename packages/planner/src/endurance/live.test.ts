import {test,expect} from 'vitest';
import {reduceRace,type RaceState} from './live';
const utc=(time:string)=>Date.parse('2026-12-17T'+time+':00Z');
test('pitThenActual',()=>{
  const starts=['13:58','14:58','15:58','16:58'].map(utc);
  const stints=starts.map((from,i)=>({from,to:from+3600000,id:String(i),driverId:null,spotterId:null}));
  const state:RaceState={plan:{stints},forecast:{starts},index:2,stops:[],finishMs:utc('17:58'),pitSeconds:60};
  const announce={type:'announce',at:utc('16:32'),position:0.2,pit:0.95,pace:240,lap:1} as const;
  const next=reduceRace(state,announce);
  expect(next.forecast.starts[3]).toBe(utc('16:35'));
  expect(next.plan.stints.map(s=>s.id)).toEqual(stints.map(s=>s.id));
  expect(next.gapMs).toBe(23*60000);
  for(const type of ['cancel','missed'] as const)
    expect(reduceRace(next,{type,at:utc('16:33')}).forecast.starts[3]).toBe(utc('16:58'));
  const later=reduceRace(next,{...announce,position:0.45,pace:200,lap:2});
  expect(later.forecast.starts[3]).toBe(utc('16:37'));
  const entry={type:'entry',at:utc('16:36')} as const;
  const actual=reduceRace(later,entry);
  expect(actual.forecast.starts[3]).toBe(utc('16:36'));
  expect(reduceRace(actual,entry).stops).toHaveLength(1);
  expect(reduceRace(actual,{type:'exit',at:utc('16:38')}).gapMs).toBe(21*60000);
});

test('pre-grid entry cannot precede the race start',()=>{
  const state:RaceState={plan:{stints:[{id:'one',driverId:null,spotterId:null,from:100,to:500}]},
    forecast:{starts:[100]},index:0,finishMs:500,pitSeconds:0,stops:[]};
  expect(reduceRace(state,{type:'entry',at:99})).toBe(state);
  expect(reduceRace(state,{type:'entry',at:120}).forecast.stints?.[0]?.endMs).toBe(120);
});
