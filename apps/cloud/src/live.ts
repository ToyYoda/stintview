import type {RaceEvent,RaceSample,SessionRef,Snapshot} from '../../../packages/protocol/src/cloud';
import {bind,reduceRace,projectRace,shifted} from '../../../packages/planner/src/endurance/live';
import {plannedStop} from '../../../packages/planner/src/endurance/draft';
import {median} from '../../../packages/planner/src/stats';

/** A live race without a finish event ends by itself this long after the scheduled finish. */
export const OVERTIME_MS=1800000;

export function same(a:SessionRef,b:SessionRef){
  return a.kind===b.kind&&a.sessionId===b.sessionId&&a.car===b.car&&a.track===b.track&&a.carIdx===b.carIdx;
}

export function activate(s:Snapshot,race:{startMs:number;durationSec:number},session:SessionRef|null,sample?:RaceSample){
  const finishMs=race.startMs+race.durationSec*1000;
  if(!s.finalized||!s.canActivate||s.race||!s.settings||s.serverMs<race.startMs-3600000||s.serverMs>=finishMs)return false;
  const progress={index:0,finishMs,pitSeconds:plannedStop(s.settings),stops:[]};
  if(session===null)s.race={...progress,startMs:s.serverMs};
  else{
    if(!sample||!session||!same(session,sample.session)||(s.settings.track&&session.track!==s.settings.track)||(s.settings.car&&session.car!==s.settings.car))return false;
    try{s.race={...progress,binding:bind(s.key,sample.session),last:s.serverMs>=race.startMs?sample:undefined}}catch{return false}
  }
  if(session===null){
    const {forecast,gapMs}=projectRace({...s.race,plan:s.plan,forecast:s.forecast});
    s.forecast=forecast;
    s.race.gapMs=gapMs;
  }
  s.live=true;
  return true;
}

export function applyEvent(s:Snapshot,event:RaceEvent){
  if(!s.race||!s.live||!event)return false;
  const state={...s.race,plan:s.plan,forecast:s.forecast};
  const next=reduceRace(state,event);
  if(state===next)return false;
  const {plan,forecast,...progress}=next;
  s.race=progress;
  // Scored laps and driver changes publish new times only once they really move.
  if(!['score','driver'].includes(event.type)||shifted(s.forecast,forecast)){
    s.forecast=forecast;
    s.forecastRevision++;
  }
  if(progress.finished)s.live=false;
  return true;
}

/** Carries a live race on without an event: an overdue stop moves the following duties, a forgotten race ends. */
export function advance(s:Snapshot):RaceEvent|boolean{
  if(!s.live||!s.race||!s.plan.stints.length)return false;
  if(s.serverMs>=s.race.finishMs+OVERTIME_MS){
    const last=s.events.filter(e=>e.race&&['score','driver','entry','exit'].includes(e.race.type)).at(-1)?.at??0;
    const event:RaceEvent={type:'finish',at:Math.max(s.race.finishMs,last+1)};
    return applyEvent(s,event)&&event;
  }
  const {plan:_,forecast,...race}=projectRace({...s.race,plan:s.plan,forecast:s.forecast},s.serverMs);
  if(!shifted(s.forecast,forecast))return false;
  s.race=race;
  s.forecast=forecast;
  s.forecastRevision++;
  return true;
}

// Remaining range from the fuel burned on the last clean laps of this driver.
function measure(s:Snapshot,m:RaceSample,laps:number,uncertain:boolean){
  const r=s.race!,at=s.serverMs,old=r.usage;
  const usage:NonNullable<typeof r.usage>={at,lap:laps,litres:m.fuel,perLap:uncertain?[]:old?.perLap??[]};
  r.usage=usage;
  if(uncertain||m.road||!Number.isFinite(m.fuel)||!old)return;
  const litres=old.litres-m.fuel,seconds=(at-old.at)/1000;
  // Refuelling, tows and missed laps say nothing about consumption.
  if(laps!==old.lap+1||litres<=0||seconds<10||seconds>1800||r.stops.some(v=>v.at>old.at||(v.exit??0)>old.at))return;
  usage.perLap=[...usage.perLap,{litres,seconds}].slice(-5);
  if(usage.perLap.length<3)return;
  const burn=median(usage.perLap.map(v=>v.litres))!,pace=median(usage.perLap.map(v=>v.seconds))!;
  r.rangeMs=at+Math.round(Math.max(0,Math.floor((m.fuel-(s.settings?.reserve??0))/burn))*pace*1000);
}

export function observe(s:Snapshot,m:RaceSample,memberId:string):RaceEvent[]{
  const r=s.race;
  if(!s.live||!r?.binding||!same(r.binding.session,m.session)||s.serverMs<s.plan.stints[0]!.from)return [];
  const events:RaceEvent[]=[];
  const at=s.serverMs;
  const laps=m.completed;
  if(memberId!==r.driverId){
    events.push({type:'driver',memberId,at});
    r.awaitingScore=true;
    delete r.usage;
  }
  if(laps!==undefined&&Number.isSafeInteger(laps)&&laps>=0&&(laps!==r.scored||r.awaitingScore)){
    // Even an unchanged baseline has to persist across telemetry callbacks.
    const uncertain=!!r.awaitingScore;
    measure(s,m,laps,uncertain);
    events.push({type:'score',at,laps,uncertain});
    delete r.awaitingScore;
  }
  if(r.last&&!r.last.road&&m.road)events.push({type:'entry',at});
  else if(r.last?.road&&!m.road){
    const stop=r.stops.at(-1);
    const reason=r.last.penalty?'penalty':r.last.repair?'repair':!stop||at-stop.at<10000?'driveThrough':
      m.fuel<=r.last.fuel+0.5&&r.driverId===memberId?'uncertain':undefined;
    events.push({type:'exit',at,reason});
  }else if(r.announcement&&at>r.announcement+15000&&!m.road)events.push({type:'missed',at});
  r.last=r.last?.road&&m.road?{...r.last,repair:r.last.repair||m.repair,penalty:r.last.penalty||m.penalty}:m;
  return events;
}
