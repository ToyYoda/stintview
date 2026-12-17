import type {Snapshot,Takeover} from '../../../packages/protocol/src/cloud';
import {schedule} from './reminders';

export function fresh(s:Snapshot,r:Takeover){
  return s.live&&r.version===s.version&&r.forecastRevision===s.forecastRevision&&
    r.inputRevision===s.inputRevision&&s.serverMs<r.expires;
}

// Only the missing beginning of an otherwise covered duty may be waived.
export function exception(s:Snapshot,next:Snapshot,memberId:string,stintId:string,windows:readonly (readonly number[])[]){
  const i=next.plan.stints.findIndex(row=>row.id===stintId);
  const row=next.plan.stints[i]!,f=next.forecast.stints![i]!;
  const block=schedule(next,s.serverMs).find(b=>b.memberId===memberId&&b.block===stintId);
  if(!block||block.start<=s.serverMs||
    !windows.some(([a,b])=>a!>block.dueAt&&a!<=f.endMs&&b!>=f.endMs))return;
  const role=row.driverId===memberId?'driver':'spotter';
  const old=s.plan.stints.slice(s.race!.index+1).find(v=>
    v[role==='driver'?'driverId':'spotterId']===memberId&&v.from>block.start);
  if(!old)return;
  return {memberId,stintId,role,previous:old.from,start:block.start,end:f.endMs,arrival:block.dueAt,
    version:s.version,inputRevision:s.inputRevision,forecastRevision:s.forecastRevision} as const;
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
