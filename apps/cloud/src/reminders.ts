import type {Snapshot,EntryKey} from '../../../packages/protocol/src/cloud';

export type Reminder={
  key:EntryKey;version:number;forecastRevision:number;memberId:string;block:string;
  start:number;end:number;remindAt:number;dueAt:number;
};

export function schedule(s:Snapshot,nowMs:number):Reminder[]{
  if(s.race?.finished||!(s.live||s.finalized&&s.canActivate))return [];
  const blocks:Reminder[]=[];
  let previous=new Map<string,Reminder>();
  for(const [i,stint] of s.plan.stints.entries()){
    const start=s.forecast.starts[i];
    if(start===undefined)break; // live forecast may end before the original plan
    const end=s.forecast.stints?.[i]?.endMs??s.forecast.starts[i+1]??start+stint.to-stint.from;
    const current=new Map<string,Reminder>();
    for(const memberId of new Set([stint.driverId,stint.spotterId])){
      if(!memberId)continue;
      let block=previous.get(memberId);
      if(block)block.end=end;
      else{
        block={key:s.key,version:s.version,forecastRevision:s.forecastRevision,memberId,block:stint.id,
          start,end,remindAt:Math.max(nowMs,start-1800000),dueAt:start-1200000};
        blocks.push(block);
      }
      current.set(memberId,block);
    }
    previous=current;
  }
  return blocks.filter(b=>b.end>nowMs);
}
