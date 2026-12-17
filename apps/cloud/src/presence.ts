import type {Actor,Action,EntryKey,RaceEvent,Snapshot} from '../../../packages/protocol/src/cloud';
import {timeoutMs} from '../../../packages/planner/src/endurance/history';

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
  if(!s.live)return;
  switch(a.type){
    case 'heartbeat':case 'checkOut':{
      const last=[...s.events].reverse().find(e=>e.memberId===memberId&&['checkIn','heartbeat','checkOut'].includes(e.type));
      if(!last||last.type==='checkOut'||at-last.at>=timeoutMs)return;
      break;
    }
    case 'spotter':if(s.race?.driverId===memberId||!participants.includes(memberId))return;break;
    case 'release':{
      const last=[...s.events].reverse().find(e=>e.type==='spotter'||e.type==='release');
      if(last?.type!=='spotter'||last.memberId!==memberId)return;
      break;
    }
    case 'checkIn':break;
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
