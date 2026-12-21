import {test,expect} from 'vitest';
import {schedule} from './reminders';
import type {Snapshot} from '../../../packages/protocol/src/cloud';
import {entries} from './entries';
import {TeamObject} from './team-object';
import {forgetRecords} from './privacy';
import {queue,outbox,inbox} from './outbox';
import type {RaceSql} from './catalog';

const start=4000000;
const idOf=({key:k}:Snapshot)=>JSON.stringify([k.teamId,k.eventId,k.slotId,k.carEntryId]);
function fixture():Snapshot{
  return {key:{teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'},version:1,inputRevision:1,
    forecastRevision:1,seq:1,serverMs:0,source:null,updatedMs:0,finalized:true,canActivate:true,
    plan:{stints:[{id:'one',driverId:'a',spotterId:null,from:start,to:start+3600000},
      {id:'two',driverId:null,spotterId:'a',from:start+3600000,to:start+7200000}]},
    forecast:{starts:[start,start+3600000]},events:[]};
}
test('arrivalBlock',()=>{
  const consecutiveRoles=schedule(fixture(),0);
  const first=consecutiveRoles[0]!;
  expect(first.remindAt).toBe(start-1800000);
  expect(first.dueAt).toBe(start-1200000);
  expect(consecutiveRoles).toHaveLength(1);
  const nowMs=start-100;
  const overdue=schedule(fixture(),nowMs)[0]!;
  expect(overdue.remindAt).toBe(nowMs);
});

function setup(){
  const {DatabaseSync}=process.getBuiltinModule('node:sqlite')!;
  const db=new DatabaseSync(':memory:');
  const sql:RaceSql={exec:(q,...params)=>db.prepare(q).all(...params) as any};
  entries(sql).save({memberId:'a',slotId:'s',carEntryId:'c',windows:[[0,start+7200000]],maxActive:5,maxDrive:4,spotterOnly:false});
  const storage={sql,transactionSync:<T>(fn:()=>T)=>fn()};
  const save=(s:Snapshot,now=0,enqueue=true)=>{
    sql.exec('INSERT OR REPLACE INTO plans VALUES (?,?)',idOf(s),JSON.stringify(s));
    if(enqueue)queue(sql,idOf(s),s,now);
  };
  return {storage,save,sql,db};
}

test('restart without relay or browser, earliest alarm across entries, timeout and privacy',async()=>{
  const {storage,save,sql,db}=setup(),s=fixture(),later=fixture();
  later.key.carEntryId='second';
  later.forecast.starts[0]=start+2000000;
  save(later);
  save(s);
  let now=start-1700000,alarm=0;
  let ready:Promise<unknown>|undefined;
  const obj=new TeamObject({getWebSockets:()=>[],blockConcurrencyWhile:f=>ready=f(),
    storage:{...storage,get:async()=>undefined,put:async()=>{},setAlarm:async at=>{alarm=at}}},
    {now:()=>now} as any);
  await ready;
  expect(alarm).toBe(start-1800000);
  await obj.alarm();
  expect(inbox(sql,'a')).toMatchObject([{type:'arrival'}]);
  expect(inbox(sql,'b')).toEqual([]);
  expect(alarm).toBe(start-1200000);
  now=alarm;
  s.events.push({memberId:'a',seq:2,at:now-60000,type:'checkIn'});
  save(s,now);
  await obj.alarm();
  // The check-in covers the duty even without further signals. Only checking out reopens it.
  expect(alarm).toBe(start+200000);
  expect(inbox(sql,'b')).toEqual([]);
  now+=300000;
  s.events.push({memberId:'a',seq:3,at:now,type:'checkOut'});
  save(s,now);
  await obj.alarm();
  await obj.alarm();
  expect(inbox(sql,'b')).toMatchObject([{type:'missing',memberId:'a'}]);
  expect(alarm).toBe(start+200000);
  forgetRecords(sql,'a',true);
  now=alarm;
  await obj.alarm();
  expect(inbox(sql,'a')).toEqual([]);
  db.close();
});

test('cumulative shifts, revision fence and cancellation',async()=>{
  const {storage,save,sql,db}=setup(),s=fixture();
  const now=start-1400000;
  const flush=()=>outbox(storage).drain(now);
  save(s);
  await flush();
  for(const delta of [150000,299999,300000]){
    s.forecast.starts[0]=start+delta;
    s.forecastRevision++;
    save(s,now);
    await flush();
    expect(inbox(sql,'a')).toHaveLength(delta===300000?2:1);
  }
  expect(inbox(sql,'a')[0]).toMatchObject({type:'shift',start:start+300000});
  s.forecast.starts[0]=start-500000;
  save(s,now);
  s.version++;
  s.canActivate=false;
  save(s,now,false);
  await flush();
  expect(inbox(sql,'a')).toHaveLength(2);
  expect(outbox(storage).next()).toBe(Infinity);
  db.close();
});

test('missing attendance is checked again after a notified delay',async()=>{
  const {storage,save,sql,db}=setup(),s=fixture();
  const due=start-1200000;
  const jobs=outbox(storage);
  save(s);
  await jobs.drain(due);
  expect(inbox(sql,'team')).toMatchObject([{type:'missing',start}]);
  s.forecast.starts[0]=start+600000;
  s.forecastRevision++;
  save(s,due+1);
  await jobs.drain(due+1);
  expect(inbox(sql,'a')[0]?.type).toBe('shift');
  expect(jobs.next()).toBe(due+600000);
  await jobs.drain(due+600000);
  await jobs.drain(due+600000);
  expect(inbox(sql,'team').map(n=>n.start)).toEqual([start+600000,start]);
  s.forecast.starts[0]=start+610000;
  save(s,due+600001);
  expect(jobs.next()).toBe(Infinity);
  db.close();
});

test('alarm carries a silent live race on and ends a forgotten one',async()=>{
  const {storage,save,sql,db}=setup(),s=fixture();
  const finishMs=start+7200000;
  s.live=true;
  s.race={index:0,startMs:start,pitSeconds:0,finishMs,stops:[]};
  s.forecast.stints=[{id:'one',startMs:start,endMs:start+3600000,laps:0},{id:'two',startMs:start+3600000,endMs:finishMs,laps:0}] as never;
  let now=start+3600000,alarm=0;
  let ready:Promise<unknown>|undefined;
  sql.exec('CREATE TABLE races(slotId TEXT PRIMARY KEY,payload TEXT)');
  sql.exec('CREATE TABLE entries(slotId TEXT,carEntryId TEXT,PRIMARY KEY(slotId,carEntryId))');
  sql.exec('INSERT INTO races VALUES (?,?)','s',JSON.stringify({eventId:'e',startMs:start,durationSec:7200}));
  sql.exec('INSERT INTO entries VALUES (?,?)','s','c');
  save(s,now);
  const hints:unknown[]=[];
  const socket={send:(b:Uint8Array)=>hints.push(JSON.parse(new TextDecoder().decode(b)))};
  const obj=new TeamObject({getWebSockets:()=>[socket] as never,blockConcurrencyWhile:f=>ready=f(),
    storage:{...storage,get:async()=>undefined,put:async()=>{},setAlarm:async at=>{alarm=at}}},{now:()=>now} as any);
  await ready;
  const read=():Snapshot=>JSON.parse([...sql.exec('SELECT payload FROM plans')][0]!.payload);
  for(let i=0;i<3;i++){now=Math.max(now,alarm);await obj.alarm()}
  expect(now).toBeGreaterThan(start+3600000);
  expect(read().forecast.stints![0]!.endMs).toBeGreaterThan(start+3660000);
  expect(read().forecast.stints![1]!.endMs).toBe(finishMs);
  expect(hints).toContainEqual({key:s.key,seq:read().seq});
  now=finishMs+1800000;
  await obj.alarm();
  expect(read()).toMatchObject({live:false,race:{finished:true}});
  expect(read().events.at(-1)).toMatchObject({type:'race',memberId:'',race:{type:'finish'}});
  const {seq}=read();
  await obj.alarm();
  expect(read().seq).toBe(seq);
  db.close();
});
