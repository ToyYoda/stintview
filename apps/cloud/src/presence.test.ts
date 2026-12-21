import {test,expect} from 'vitest';
import {dutyEvent} from './presence';
import {history} from '../../../packages/planner/src/endurance/history';
import type {DutyAction,Snapshot} from '../../../packages/protocol/src/cloud';

test('24 hours of guest heartbeats stay bounded alongside scored laps',()=>{
  const s:Snapshot={live:true,key:{teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'},events:[],serverMs:0,
    seq:0,version:1,inputRevision:1,forecastRevision:0,updatedMs:0,source:null,plan:{stints:[]},forecast:{starts:[]}};
  const guests=Array.from({length:6},()=>crypto.randomUUID());
  function send(memberId:string,type:'checkIn'|'heartbeat'|'checkOut'|'spotter'){
    const race=dutyEvent(s,{type} satisfies DutyAction,{memberId,userId:'u',teamId:'t',role:'member'},guests);
    if(!race)return false;
    s.events.push({seq:++s.seq,type,race,memberId,at:s.serverMs});
    return true;
  }
  for(const id of guests)send(id,'checkIn');
  for(let i=1;i<=1440;i++){
    s.serverMs=i*60000;
    if(i===500)send(guests[0]!,'checkIn');
    if(i===900)send(guests[1]!,'spotter');
    if(i%2===0)s.events.push({seq:++s.seq,type:'race',at:s.serverMs,memberId:guests[5]!,
      race:{type:'score',at:s.serverMs,laps:i/2}});
    for(const id of guests)if(!send(id,'heartbeat'))throw Error('missing heartbeat');
  }
  expect(new TextEncoder().encode(JSON.stringify(s)).length).toBeLessThan(150000);
  expect(s.events.filter(e=>e.type==='heartbeat')).toHaveLength(6);
  send(guests[0]!,'checkOut');
  s.serverMs+=180000;
  expect(send(guests[2]!,'heartbeat')).toBe(false);
  send(guests[2]!,'checkIn');
  const rows=history(s.events.flatMap(e=>e.race?[e.race]:[]),s.serverMs+1000);
  expect(rows.filter(v=>v.memberId===guests[0])).toMatchObject([{startMs:0,endMs:86400000,stale:false}]);
  expect(rows.find(v=>v.role==='spotter')).toMatchObject({startMs:54000000});
  expect(rows.filter(v=>v.memberId===guests[2])).toMatchObject([
    {startMs:0,endMs:86400000,stale:true},{startMs:s.serverMs,stale:false}]);
});
