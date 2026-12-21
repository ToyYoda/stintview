import {earlyDuty} from '../../../packages/planner/src/endurance/exception';
import type {Snapshot,Takeover} from '../../../packages/protocol/src/cloud';
import {schedule} from './reminders';

export function fresh(s:Snapshot,r:Takeover){
  return s.live&&r.version===s.version&&r.forecastRevision===s.forecastRevision&&
    r.inputRevision===s.inputRevision&&s.serverMs<r.expires;
}

export function exception(s:Snapshot,next:Snapshot,memberId:string,stintId:string,windows:readonly (readonly number[])[]){
  const block=schedule(next,s.serverMs).find(b=>b.memberId===memberId&&b.block===stintId);
  return earlyDuty(s,next,memberId,stintId,windows,block);
}
export function consent(s:Snapshot,need:NonNullable<ReturnType<typeof exception>>,sender:string,ask:boolean){
  const found=s.requests?.find(r=>fresh(s,r)&&r.memberId===need.memberId&&r.stintId===need.stintId&&
    r.role===need.role&&r.start===need.start&&r.end===need.end&&r.arrival===need.arrival);
  if(found)return ask?found.accepted===undefined:found.accepted===true;
  if(!ask)return false;
  const requests=s.requests??=[];
  if(requests.length>=100)return false;
  requests.push({...need,sender,id:crypto.randomUUID(),expires:Math.min(need.start,s.serverMs+300000)});
  return true;
}
