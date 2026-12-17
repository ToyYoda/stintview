import type {RaceEvent,RaceSample,SessionRef,Snapshot} from '../../../packages/protocol/src/cloud';
import {bind,reduceRace,projectRace} from '../../../packages/planner/src/endurance/live';

export function same(a:SessionRef,b:SessionRef){
  return a.kind===b.kind&&a.sessionId===b.sessionId&&a.car===b.car&&a.track===b.track&&a.carIdx===b.carIdx;
}

export function activate(s:Snapshot,race:{startMs:number;durationSec:number},session:SessionRef|null,sample?:RaceSample){
  const finishMs=race.startMs+race.durationSec*1000;
  if(!s.finalized||!s.canActivate||s.race||!s.settings||s.serverMs<race.startMs-3600000||s.serverMs>=finishMs)return false;
  const progress={index:0,finishMs,pitSeconds:s.settings.pitSeconds,stops:[]};
  if(session===null)s.race={...progress,startMs:s.serverMs};
  else{
    if(!sample||!session||!same(session,sample.session)||session.track!==s.settings.track||session.car!==s.settings.car)return false;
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
  s.forecast=forecast;
  s.forecastRevision++;
  if(progress.finished)s.live=false;
  return true;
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
  }
  if(laps!==undefined&&Number.isSafeInteger(laps)&&laps>=0&&(laps!==r.scored||r.awaitingScore)){
    // Even an unchanged baseline has to persist across telemetry callbacks.
    events.push({type:'score',at,laps,uncertain:!!r.awaitingScore});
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
