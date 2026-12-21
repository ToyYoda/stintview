import type {Actor,Action,EntryKey,RaceEvent,Snapshot} from '../../../packages/protocol/src/cloud';
import {attendanceOpen,currentCheckIn,timeoutMs} from '../../../packages/planner/src/endurance/history';

export function dutyEvent(s:Snapshot,a:Action,actor:Actor,participants:string[]):RaceEvent|undefined{
  const at=s.serverMs,memberId=actor.memberId;
  if(a.type==='correction'){
    const {role,startMs,endMs,memberId}=a;
    const finish=s.events.find(e=>e.race?.type==='finish')?.at??at;
    if(actor.role!=='chief'||!s.race||!['driver','spotter'].includes(role)||
      !Number.isSafeInteger(startMs)||!Number.isSafeInteger(endMs)||startMs>=endMs||
      startMs<(s.race.startMs??s.plan.stints[0]!.from)||endMs>finish||
      memberId!==null&&!participants.includes(memberId))return;
    return {type:'correction',role,memberId,startMs,endMs,at};
  }
  if(!s.live&&a.type!=='checkOut'&&
    (!(a.type==='checkIn'||a.type==='heartbeat')||!attendanceOpen(s)))return;
  switch(a.type){
    case 'checkIn':case 'heartbeat':case 'checkOut':{
      const ref=a.checkInRef;
      if(ref!==undefined&&(typeof ref!=='string'||!/^[a-f0-9-]{36}$/.test(ref)))return;
      if(a.type==='heartbeat'&&ref&&!currentCheckIn(s.events.flatMap(e=>e.race?[e.race]:[]),memberId,ref))return;
      const checkInRef=a.type==='checkIn'?ref:undefined;
      for(let i=s.events.length-1;i>=0;i--){
        const last=s.events[i]!;
        if(last.memberId!==memberId||!['checkIn','heartbeat','checkOut'].includes(last.type))continue;
        if(last.type==='checkOut'||at-last.at>=timeoutMs)break;
        if(a.type==='checkOut')return {type:a.type,memberId,at};
        // Only the server can attest continuity. Keep every explicit check-in and
        // duty change, replacing the latest heartbeat with the new contact.
        if(last.type==='heartbeat')s.events.splice(i,1);
        return {type:a.type,memberId,at,continuous:true,checkInRef};
      }
      if(a.type!=='checkIn')return;
      return {type:a.type,memberId,at,checkInRef};
    }
    case 'spotter':if(s.race?.driverId===memberId||!participants.includes(memberId))return;break;
    case 'release':{
      const last=[...s.events].reverse().find(e=>e.type==='spotter'||e.type==='release');
      if(last?.type!=='spotter'||last.memberId!==memberId)return;
      break;
    }
    default:return;
  }
  return {type:a.type,memberId,at};
}

export function presence(api:Pick<ReturnType<typeof import('./commands').commands>,'snapshot'|'dispatch'>){
  async function checkIn(actor:Actor,key:EntryKey):Promise<void>{
    const {version:baseVersion,inputRevision}=await api.snapshot(key);
    const reply=await api.dispatch(actor,{key,commandId:crypto.randomUUID(),baseVersion,inputRevision,action:{type:'checkIn'}});
    if('error' in reply)throw Error(reply.error);
  }
  return {checkIn};
}
