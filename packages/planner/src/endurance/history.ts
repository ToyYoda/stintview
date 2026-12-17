import type {Snapshot} from '../../../protocol/src/cloud';
import type {RaceEvent} from './live';

export function attendanceOpen(s:Snapshot,now=s.serverMs){
  const start=s.forecast.starts[0];
  return !!s.live||(!s.race&&!!s.finalized&&!!s.canActivate&&start!==undefined&&now>=start-3600000&&now<start);
}

export type DutySegment={
  memberId:string; role:'driver'|'spotter'|'guest'; startMs:number; endMs:number;
  stale?:boolean; index:number;
};
export const timeoutMs=180000;

// A new check-in after checkout or expiry invalidates all earlier devices.
export function currentCheckIn(events:readonly RaceEvent[],memberId:string,ref:string){
  for(let i=events.length-1;i>=0;i--){
    const e=events[i]!;
    if((e.type!=='checkIn'&&e.type!=='checkOut')||e.memberId!==memberId)continue;
    if(e.type==='checkOut')return false;
    if(e.checkInRef===ref)return true;
    if(!e.continuous)return false;
  }
  return false;
}

export function history(events:readonly RaceEvent[],nowMs:number):DutySegment[]{
  const end=events.find(e=>e.type==='finish')?.at??nowMs;
  const roles:DutySegment[]=[];
  const guests:DutySegment[]=[];
  const active=new Map<string,{startMs:number;last:number}>();
  const stops=new Map<number,boolean>();
  let entry:number|undefined;
  function close(id:string,at:number){
    const row=active.get(id);
    if(!row)return;
    const stale=at-row.last>=timeoutMs;
    guests.push({memberId:id,role:'guest',startMs:row.startMs,endMs:stale?row.last:at,stale,index:0});
    active.delete(id);
  }
  // Last explicit correction wins only for its own interval.
  function replace(role:'driver'|'spotter',memberId:string|null,startMs:number,endMs:number){
    for(const row of [...roles]){
      if(row.role!==role||row.endMs<=startMs||row.startMs>=endMs)continue;
      if(row.endMs>endMs)roles.push({...row,startMs:endMs});
      row.endMs=startMs;
    }
    if(memberId)roles.push({role,memberId,startMs,endMs,index:0});
  }
  for(const e of events){
    switch(e.type){
      case 'entry':entry=e.at;stops.set(entry,true);break;
      case 'exit':if(entry!==undefined&&e.reason)stops.set(entry,false);break;
      case 'confirm':stops.set(Number(e.stopId),e.regular);break;
      case 'driver':case 'spotter':replace(e.type,e.memberId,e.at,end);break;
      case 'release':replace('spotter',null,e.at,end);break;
      case 'checkOut':close(e.memberId,e.at);break;
      case 'checkIn':case 'heartbeat':{
        const id=e.memberId,row=active.get(id);
        if(row&&!e.continuous&&e.at-row.last>=timeoutMs)close(id,e.at);
        if(active.has(id)||e.type==='checkIn')active.set(id,{startMs:active.get(id)?.startMs??e.at,last:e.at});
      }
    }
  }
  for(const id of active.keys())close(id,end);
  for(const e of events)if(e.type==='correction')replace(e.role,e.memberId,e.startMs,e.endMs);
  const boundaries=[...stops].filter(([,regular])=>regular).map(([at])=>at);
  const result:DutySegment[]=[];
  for(const row of [...roles,...guests]){
    const other=roles.filter(r=>r.memberId===row.memberId&&r.startMs<r.endMs&&
      (row.role==='guest'||row.role==='spotter'&&r.role==='driver'));
    const cuts=[...boundaries,...other.flatMap(r=>[r.startMs,r.endMs])].sort((a,b)=>a-b);
    let startMs=row.startMs;
    if(row.stale&&row.startMs===row.endMs&&!other.some(r=>r.startMs<=startMs&&startMs<r.endMs))
      result.push({...row,index:boundaries.filter(t=>t<=startMs).length});
    for(const endMs of [...cuts.filter(t=>t<row.endMs),row.endMs]){
      if(endMs<=startMs)continue;
      if(!other.some(r=>r.startMs<=startMs&&startMs<r.endMs))
        result.push({...row,startMs,endMs,index:boundaries.filter(t=>t<=startMs).length});
      startMs=endMs;
    }
  }
  return result.sort((a,b)=>a.startMs-b.startMs);
}

export function scoredLaps(events:readonly RaceEvent[]){
  const drivers=history(events,(events.at(-1)?.at??0)+1).filter(s=>s.role==='driver');
  let total=0;
  const credits=new Map<string,number>();
  for(const e of events)if(e.type==='score'){
    const driver=drivers.find(d=>d.startMs<=e.at&&e.at<d.endMs);
    if(e.laps<total)credits.clear();
    if(e.laps===total+1&&!e.uncertain&&driver)
      credits.set(driver.memberId,(credits.get(driver.memberId)??0)+1);
    total=e.laps;
  }
  return {total,byDriver:Object.fromEntries(credits),unknown:total-[...credits.values()].reduce((a,b)=>a+b,0)};
}
