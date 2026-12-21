import {test,expect,vi} from 'vitest';
import {push,allowed} from './push';
import {acknowledge,inbox,outbox,queue} from './outbox';
import {entries} from './entries';
import type {Snapshot} from '../../../packages/protocol/src/cloud';
import {offlineView} from '../../planner-web/src/offline';

test('inboxFallback',async()=>{
  const {DatabaseSync}=process.getBuiltinModule('node:sqlite')!;
  const db=new DatabaseSync(':memory:');
  const sql={exec:(q:string,...args:string[])=>db.prepare(q).all(...args) as any};
  entries(sql).save({memberId:'a',slotId:'s',carEntryId:'c',windows:[[0,9000000]],maxActive:5,maxDrive:4,spotterOnly:false});
  const s:Snapshot={key:{teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'},version:1,inputRevision:1,
    forecastRevision:1,seq:1,serverMs:0,source:null,updatedMs:0,finalized:true,canActivate:true,
    plan:{stints:[{id:'one',driverId:'a',spotterId:null,from:1600000,to:2600000}]},
    forecast:{starts:[1600000]},events:[]};
  sql.exec('INSERT INTO plans VALUES (?,?)','c',JSON.stringify(s));
  queue(sql,'c',s,0);
  const jobs=outbox({sql,transactionSync:f=>f()});
  const due=await jobs.drain(1);
  expect(inbox(sql,'a')).toHaveLength(1);
  expect(inbox(sql,'b')).toHaveLength(0);
  expect(jobs.current(due[0]!,1)).toBe(true);
  expect(acknowledge(sql,'b',due[0]!.id)).toBe(false);
  expect(acknowledge(sql,'a',due[0]!.id)).toBe(true);
  expect(inbox(sql,'a')).toMatchObject([{seen:1,delivery:'queued'}]);
  expect(await jobs.drain(1)).toEqual([]);
  const endpoint='https://fcm.googleapis.com/push/test';
  const gone={subscription:endpoint as string|null};
  const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const send=vi.fn(async()=>new Response(null,{status:410}));
  const env={VAPID_PRIVATE:JSON.stringify(await crypto.subtle.exportKey('jwk',key.privateKey)),
    VAPID_PUBLIC:'test',ORIGIN:'https://test.example',DB:{prepare:(query:string)=>({bind:()=>({
      all:async()=>({results:[{subscription:endpoint,memberId:'a'}]}),
      run:async()=>{if(query.startsWith('DELETE'))gone.subscription=null}
    })})}};
  expect(await push(env as any,send).notify(due[0]!)).toBe('failed');
  expect(gone.subscription).toBeNull();
  expect(send).toHaveBeenCalledWith(endpoint,expect.objectContaining({redirect:'manual'}));
  expect(allowed('https://fcm.googleapis.com.bad.test/path')).toBe(false);
  expect(allowed('http://fcm.googleapis.com/path')).toBe(false);
  expect(allowed('https://wns2-db5p.notify.windows.com/w/?token=x')).toBe(true);
  expect(allowed('https://notify.windows.com.bad.test/w/')).toBe(false);
  expect(allowed('https://bad.test/.notify.windows.com')).toBe(false);
  expect(offlineView([]).canConfirm).toBe(false);
  s.live=true;
  s.requests=[{memberId:'a',id:'early',sender:'b',stintId:'one',role:'driver',previous:1600000,start:900000,
    end:2600000,arrival:100,expires:1000,version:1,forecastRevision:1,inputRevision:1}];
  sql.exec('UPDATE plans SET payload=?',JSON.stringify(s));
  queue(sql,'c',s,2);
  expect(jobs.next()).toBe(2);
  const early=await jobs.drain(2);
  expect(early).toMatchObject([{type:'early'}]);
  expect(jobs.current(early[0]!,2)).toBe(true);
  expect(jobs.current(early[0]!,1000)).toBe(false);
  s.requests[0]!.accepted=false;
  sql.exec('UPDATE plans SET payload=?',JSON.stringify(s));
  expect(jobs.current(early[0]!,3)).toBe(false);
  db.close();
});
