import {test,expect} from 'vitest';
import {history,scoredLaps} from './history';
import type {RaceEvent} from './live';

test('presenceIsNotDuty',()=>{
  const events:RaceEvent[]=[{type:'spotter',at:0,memberId:'mira'},
    {type:'checkIn',at:0,memberId:'guest'},{type:'checkIn',at:100,memberId:'guest'}];
  for(let i=1;i<=20;i++)events.push({type:'heartbeat',at:i*60000,memberId:'guest'});
  const rows=history(events,23*60000);
  expect(rows.filter(s=>s.role==='spotter').map(s=>s.memberId)).toEqual(['mira']);
  const guests=rows.filter(s=>s.role==='guest');
  expect(guests).toHaveLength(1);
  expect(guests[0]).toMatchObject({startMs:0,endMs:20*60000,stale:true});
  events.push({type:'checkOut',memberId:'guest',at:20*60000+1});
  expect(history(events,23*60000).find(s=>s.role==='guest')?.endMs).toBe(1200001);
});

test('finish, correction, stint boundaries and missing attribution',()=>{
  const events:RaceEvent[]=[{type:'driver',memberId:'a',at:0},{type:'score',at:1,laps:1},
    {type:'entry',at:2},{type:'exit',at:3},{type:'driver',memberId:'b',at:4},
    {type:'score',at:4,laps:3},{type:'finish',at:6},
    {type:'correction',role:'driver',memberId:'c',at:7,startMs:3,endMs:4}];
  expect(history(events,10).map(s=>[s.startMs,s.endMs,s.memberId])).toEqual([[0,2,'a'],[2,3,'a'],[3,4,'c'],[4,6,'b']]);
  expect(scoredLaps(events)).toEqual({total:3,byDriver:{a:1},unknown:2});
});
