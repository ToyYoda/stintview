import {observe,applyEvent} from './live';
import type {Snapshot} from '../../../packages/protocol/src/cloud';
import {test,expect} from 'vitest';
import {pack} from '@stintview/protocol';
import {Relay} from './relay';
import {commands} from './commands';
import type {RaceSql} from './catalog';
import {entries} from './entries';
import {exportRecords,forgetRecords} from './privacy';
import {presence} from './presence';

test('confirmed car, source lease and pit edge gate actual events',async()=>{
  const {DatabaseSync}=process.getBuiltinModule('node:sqlite')!;
  const db=new DatabaseSync(':memory:');
  const sql:RaceSql={exec:(query,...params)=>db.prepare(query).all(...params) as any};
  const actor={teamId:'t',userId:'u',memberId:'m',role:'chief'} as const;
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'actual'};
  sql.exec('CREATE TABLE races(slotId TEXT,payload TEXT)');
  sql.exec('CREATE TABLE entries(slotId TEXT,carEntryId TEXT)');
  sql.exec('INSERT INTO races VALUES (?,?)','s',JSON.stringify({eventId:'e',startMs:100,durationSec:3600}));
  sql.exec('INSERT INTO entries VALUES (?,?)','s','actual');
  for(const memberId of ['m','s'])entries(sql).save({memberId,slotId:'s',carEntryId:'actual',maxDrive:2,maxActive:3,
    spotterOnly:false,windows:[[-1200000,3600100]]});
  const relay=new Relay('t');
  let now=100;
  const api=commands({sql,transactionSync:fn=>fn()},()=>now,()=>{},()=>relay.verified(now));
  const {inputRevision}=await api.snapshot(key);
  const draft={settings:{track:3,car:4,usableLitres:100,reserve:0,manualMinutes:60,pitSeconds:0,drivers:[]},
    stints:[{id:'one',driverId:'m',spotterId:'s'}]};
  const cmd={key,inputRevision,commandId:'a',baseVersion:0};
  expect(await api.dispatch(actor,{...cmd,action:{type:'save',draft}})).toMatchObject({version:1});
  expect(await api.dispatch(actor,{...cmd,commandId:'b',baseVersion:1,action:{type:'finalize',acceptWarnings:true}})).toMatchObject({version:2});
  const session={sessionId:'1/2',carIdx:1,kind:'Race',track:3,car:4};
  const bind={...cmd,commandId:'c',baseVersion:2,action:{type:'bind' as const,session}};
  expect(await api.dispatch(actor,bind)).toMatchObject({error:'invalid'});
  relay.claim(actor,'src','1/2',now);
  function frame(seq:number,road:boolean,carIdx=1){
    const race={session:{...session,carIdx},road,position:0.3,fuel:20,lap:2,completed:seq>4?1:0,pace:120,repair:false,penalty:false};
    const msg={version:1 as const,sourceId:'src',sessionId:'1/2',epoch:relay.epoch,seq,
      payloads:[pack({t:'status',race,onPitRoad:road,sessionTime:seq,lap:2,lapDistPct:0.3,fuelLevel:20,
        flags:0,odometer:{LF:1,RF:1,LR:1,RR:1}})]};
    expect(relay.receive(msg,++now)).toBe(true);
    api.telemetry(actor,'src');
    expect(relay.receive(msg,now)).toBe(false);
  }
  frame(1,false);
  const original=entries(sql).registration('m','s')!;
  entries(sql).save({...original,carEntryId:'other'});
  expect(await api.dispatch(actor,{...bind,inputRevision:(await api.snapshot(key)).inputRevision})).toMatchObject({error:'invalid'});
  entries(sql).save(original);
  bind.inputRevision=(await api.snapshot(key)).inputRevision;
  cmd.inputRevision=bind.inputRevision;
  expect(await api.dispatch(actor,bind)).toMatchObject({live:true,version:2});
  expect(await api.desktop(actor)).toMatchObject({snapshot:{key,live:true},assigned:expect.arrayContaining(['m','s'])});
  // The pit wall computes alternatives with the same member limits as the server.
  expect((await api.desktop(actor))?.availability?.sort((x,y)=>x.memberId.localeCompare(y.memberId))).toEqual(['m','s'].map(memberId=>({memberId,
    windows:[[-1200000,3600100]],maxDrive:2,maxActive:3,spotterOnly:false})));
  frame(2,true,2);
  expect((await api.snapshot(key)).race?.stops).toHaveLength(0);
  frame(3,true);
  frame(4,true);
  frame(5,false);
  frame(6,true);
  frame(7,false);
  const saved=await api.snapshot(key);
  expect(saved.race?.stops).toEqual([{id:'103',at:103,exit:105,reason:'driveThrough'},
    {id:'106',at:106,exit:107,reason:'driveThrough'}]);
  expect(saved.race?.index).toBe(0);
  expect(await api.dispatch(actor,{...cmd,commandId:'d',baseVersion:2,action:{type:'race',
    forecastRevision:saved.forecastRevision,event:{type:'confirm',stopId:'103',regular:true,at:0}}})).toMatchObject({race:{index:1}});
  expect((await api.snapshot(key)).race?.stops.map(s=>s.regular)).toEqual([true,undefined]);
  const guest={...actor,memberId:'guest',role:'member' as const};
  const spotter={...guest,memberId:'s'};
  await presence(api).checkIn(guest,key);
  const takeover={...cmd,commandId:'take',baseVersion:2,action:{type:'spotter' as const}};
  expect(await api.dispatch(guest,takeover)).toMatchObject({error:'forbidden'});
  expect(await api.dispatch(spotter,takeover)).toMatchObject({version:3});
  now+=60000;
  const finish={...cmd,commandId:'finish',baseVersion:3,action:{type:'race' as const,
    event:{type:'finish' as const,at:0},forecastRevision:(await api.snapshot(key)).forecastRevision}};
  expect(await api.dispatch(actor,finish)).toMatchObject({live:false});
  expect(await api.dispatch(guest,{...takeover,baseVersion:3,action:{type:'heartbeat'}})).toMatchObject({error:'invalid'});
  expect(await api.desktop(actor)).toBeNull();
  const correction={...cmd,commandId:'correct',baseVersion:3,action:{type:'correction' as const,role:'spotter' as const,
    startMs:101,endMs:106,memberId:'s'}};
  expect(await api.dispatch(spotter,correction)).toMatchObject({error:'invalid'});
  expect(await api.dispatch(actor,correction)).toMatchObject({version:4});
  const data=exportRecords(sql,now);
  expect(data.plans[0]?.laps).toMatchObject({total:1,byDriver:{m:1}});
  expect(data.plans[0]?.duties).toContainEqual(expect.objectContaining({role:'guest',memberId:'guest',endMs:now}));
  sql.exec('INSERT INTO profiles VALUES (?,?)','m',JSON.stringify({displayName:'Mira'}));
  forgetRecords(sql,'m',false);
  expect(exportRecords(sql,now).names).toContainEqual({memberId:'m',displayName:'Mira'});
  forgetRecords(sql,'m',true);
  const cleaned=exportRecords(sql,now);
  expect(JSON.stringify(cleaned)).not.toMatch(/Mira|"m"/);
  expect(cleaned.plans[0]?.duties.map(row=>row.endMs)).toEqual(data.plans[0]?.duties.map(row=>row.endMs));
  expect([...sql.exec('SELECT payload FROM replies')].map(r=>r.payload).join()).not.toContain('"m"');
  db.close();
});

test('driver change with missing counter waits for a new baseline',()=>{
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'};
  const session={sessionId:'1/2',carIdx:1,kind:'Race',track:3,car:4};
  const s:Snapshot={live:true,key,events:[],serverMs:1000,seq:0,version:1,inputRevision:1,forecastRevision:0,
    updatedMs:0,source:null,plan:{stints:[{id:'one',driverId:'a',spotterId:null,from:0,to:100000}]},forecast:{starts:[]},
    race:{binding:{session,key},scored:1,driverId:'a',index:0,pitSeconds:0,finishMs:100000,stops:[]}};
  const sample=(completed?:number)=>{
    const events=observe(s,{session,road:false,position:0,fuel:20,lap:2,completed,pace:120,repair:false,penalty:false},'b');
    for(const event of events)applyEvent(s,event);
    return events;
  };
  sample();
  sample(-1);
  expect(sample(2)).toMatchObject([{type:'score',uncertain:true}]);
  expect(sample(3)).toMatchObject([{type:'score',uncertain:false}]);
});

test('range follows measured fuel, small moves keep the published times',()=>{
  const key={teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'};
  const session={sessionId:'1/2',carIdx:1,kind:'Race',track:3,car:4};
  const s:Snapshot={live:true,key,events:[],serverMs:0,seq:0,version:1,inputRevision:1,forecastRevision:0,
    updatedMs:0,source:null,settings:{track:3,car:4,usableLitres:100,reserve:2,manualMinutes:60,pitSeconds:0,drivers:[]},
    plan:{stints:[{id:'one',driverId:'a',spotterId:null,from:0,to:3600000},{id:'two',driverId:'b',spotterId:null,from:3600000,to:7200000}]},
    forecast:{starts:[0,3600000],stints:[{id:'one',startMs:0,endMs:3600000,laps:0},{id:'two',startMs:3600000,endMs:7200000,laps:0}] as never},
    race:{binding:{session,key},scored:0,driverId:'a',index:0,startMs:0,pitSeconds:0,finishMs:7200000,stops:[]}};
  const lap=(n:number,fuel:number)=>{
    s.serverMs=n*100000;
    for(const e of observe(s,{session,road:false,position:0,fuel,lap:n,completed:n,pace:100,repair:false,penalty:false},'a'))applyEvent(s,e);
  };
  for(let n=1;n<=4;n++)lap(n,62-2*n);
  // Three measured laps: 54 l left, 2 l reserve, 2 l per lap, 100 s per lap.
  expect(s.race!.rangeMs).toBe(400000+26*100000);
  expect(s.forecast.stints![0]!.endMs).toBe(3000000);
  const revision=s.forecastRevision;
  lap(5,52);
  expect(s.race!.rangeMs).toBe(3000000);
  expect(s.forecastRevision).toBe(revision);
  lap(6,80);
  expect(s.race!.rangeMs).toBe(3000000);
});
