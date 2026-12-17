import type {Binding,EntryKey,RaceEvent,RaceProgress,SessionRef,Snapshot} from '../../../protocol/src/cloud';
export type {Binding,RaceEvent,SessionRef} from '../../../protocol/src/cloud';
export type RaceState=RaceProgress & Pick<Snapshot,'plan'|'forecast'>;

export function bind(key:EntryKey,session:SessionRef):Binding {
  if(session.kind!=='Race'||!/^\d+\/[1-9]\d*$/.test(session.sessionId)||
     ![session.track,session.car,session.carIdx].every(x=>Number.isSafeInteger(x)&&x>=0)||
     !session.track||!session.car||session.carIdx>=64)throw RangeError('session');
  return {key,session};
}

// Replay boundaries against the committed, unshifted durations on every change.
export function reduceRace(state:RaceState,event:RaceEvent):RaceState {
  const {at,type}=event;
  if(state.finished||!Number.isSafeInteger(at)||at<(state.startMs??state.plan.stints[0]!.from))return state;
  const next={...state,stops:state.stops.map(s=>({...s}))};
  const stop=next.stops.at(-1);
  switch(type){
    case 'announce':{
      const {pace,position,pit,lap}=event;
      if(![position,pit].every(x=>Number.isFinite(x)&&x>=0&&x<=1)||
         !Number.isFinite(pace)||pace<10||pace>1800||![1,2].includes(lap)||
         stop&&stop.exit===undefined)return state;
      const distance=pit-position;
      next.announcement=at+Math.round((distance+(distance<=0?1:0)+lap-1)*pace*1000);
      break;
    }
    case 'missed':case 'cancel':
      if(!next.announcement)return state;
      delete next.announcement;
      break;
    case 'entry':
      if(stop&&(stop.exit===undefined||at<=stop.exit))return state;
      // Entries are strictly ordered per race, including after a reconnect.
      next.stops.push({id:String(at),at});
      next.index++;
      delete next.announcement;
      break;
    case 'exit':
      if(!stop||stop.exit!==undefined||at<=stop.at)return state;
      stop.exit=at;
      if(event.reason){stop.reason=event.reason;next.index--}
      else stop.regular=true;
      break;
    case 'confirm':{
      const target=next.stops.find(s=>s.id===event.stopId);
      if(!target?.reason||target.regular!==undefined||typeof event.regular!=='boolean')return state;
      target.regular=event.regular;
      if(event.regular)next.index++;
      break;
    }
    case 'score': next.scored=event.laps;break;
    case 'driver': next.driverId=event.memberId;break;
    case 'finish': next.finished=true;delete next.announcement;break;
    default:return state;
  }
  return projectRace(next);
}

export function projectRace(state:RaceState):RaceState {
  const next={...state};
  const starts:number[]=[];
  const stints:NonNullable<Snapshot['forecast']['stints']>=[];
  const regular=next.stops.filter(s=>!s.reason||s.regular);
  const first=next.index-regular.length;
  let start=state.startMs??state.plan.stints[0]!.from;
  for(const [i,s] of state.plan.stints.entries()){
    if(start>=state.finishMs&&i>next.index)break;
    const service=regular[i-first-1];
    const adjustment=service?.exit?service.exit-service.at-state.pitSeconds*1000:0;
    const boundary=regular[i-first]?.at??(i===next.index?next.announcement:undefined);
    const end=boundary??Math.min(state.finishMs,start+s.to-s.from+adjustment);
    const basis=state.forecast.stints?.find(v=>v.id===s.id);
    starts.push(start);
    stints.push({...basis,id:s.id,startMs:start,endMs:end,source:'live',laps:basis?.laps??0,
      seconds:(end-start)/1000,...(service?.exit?{stopSeconds:(service.exit-service.at)/1000}:{})});
    start=end;
  }
  next.gapMs=Math.max(0,state.finishMs-start);
  next.forecast={...state.forecast,starts,stints};
  return next;
}
