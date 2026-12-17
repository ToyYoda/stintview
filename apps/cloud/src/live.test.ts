import {test,expect} from 'vitest';
import {pack} from '@stintview/protocol';
import {Relay} from './relay';
import {commands} from './commands';
import type {RaceSql} from './catalog';
import {entries} from './entries';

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
  const api=commands({sql,transactionSync:fn=>fn()},()=>now,()=>{},()=>relay.sample(now));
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
    const race={session:{...session,carIdx},road,position:0.3,fuel:20,lap:2,pace:120,repair:false,penalty:false};
    const msg={version:1 as const,sourceId:'src',sessionId:'1/2',epoch:relay.epoch,seq,
      payloads:[pack({t:'status',race,onPitRoad:road,sessionTime:seq,lap:2,lapDistPct:0.3,fuelLevel:20,
        flags:0,odometer:{LF:1,RF:1,LR:1,RR:1}})]};
    expect(relay.receive(msg,++now)).toBe(true);
    api.telemetry(actor,'src');
    expect(relay.receive(msg,now)).toBe(false);
  }
  frame(1,false);
  expect(await api.dispatch(actor,bind)).toMatchObject({live:true,version:2});
  frame(2,true,2);
  expect((await api.snapshot(key)).race?.stops).toHaveLength(0);
  frame(3,true);
  frame(4,true);
  frame(5,false);
  const saved=await api.snapshot(key);
  expect(saved.race?.stops).toEqual([{at:103,exit:105,reason:'driveThrough'}]);
  expect(saved.race?.index).toBe(0);
  expect(await api.dispatch(actor,{...cmd,commandId:'d',baseVersion:2,action:{type:'race',
    forecastRevision:saved.forecastRevision,event:{type:'confirm',regular:true,at:0}}})).toMatchObject({race:{index:1}});
  db.close();
});
