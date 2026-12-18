import type {Snapshot} from '../../../protocol/src/cloud';

// Only the missing beginning of an otherwise covered duty may be waived.
export function earlyDuty(s:Snapshot,next:Snapshot,memberId:string,stintId:string,windows:readonly (readonly number[])[],block:{start:number;dueAt:number}|undefined){
  const i=next.plan.stints.findIndex(row=>row.id===stintId);
  const row=next.plan.stints[i]!,f=next.forecast.stints![i]!;
  if(!block||block.start<=s.serverMs||windows.some(([a,b])=>a!<=block.dueAt&&b!>=f.endMs)||
    !windows.some(([a,b])=>a!>block.dueAt&&a!<=f.endMs&&b!>=f.endMs))return;
  const role=row.driverId===memberId?'driver':'spotter';
  const previous=s.forecast.stints?.find((_,index)=>index>s.race!.index&&
    s.plan.stints[index]?.[role==='driver'?'driverId':'spotterId']===memberId);
  if(!previous||previous.startMs<=block.start)return;
  return {memberId,stintId,role,previous:previous.startMs,start:block.start,end:f.endMs,arrival:block.dueAt,
    version:s.version,inputRevision:s.inputRevision,forecastRevision:s.forecastRevision} as const;
}
