import type {RaceInput,RaceParticipant,Plan,Values} from './types';
import {forecast} from './forecast';

export interface Training extends Values {memberId:string;track:number;car:number}
export function planningInput(
  race:{startMs:number;durationSec:number;rules?:Record<string,unknown>},
  people:RaceParticipant[], training:Training[],
  settings:{track:number;car:number;usableLitres:number;reserve:number;manualMinutes:number;pitSeconds:number;
    registered?:string[];drivers:(Values & {memberId:string})[]}
):RaceInput {
  const {track,car,usableLitres,reserve,manualMinutes,pitSeconds}=settings;
  const participants=people.map(p=>{
    const value=settings.drivers.find(v=>v.memberId===p.memberId);
    return {...p,...value,training:training.find(v=>v.memberId===p.memberId&&v.track===track&&v.car===car)};
  });
  const fairShare=race.rules?.fairShare===true;
  return {startMs:race.startMs,durationSeconds:race.durationSec,track,car,usableLitres,reserve,manualMinutes,
    participants,service:{laneLoss:pitSeconds,fillRate:1,tyreTime:0,simultaneous:false,fuel:0,tyres:0,repair:0},
    rules:{fairShare,unchecked:typeof race.rules?.fairShare!=='boolean'||Object.keys(race.rules??{}).some(k=>k!=='fairShare'),
      registeredDrivers:settings.registered}};
}
export function covered(plan:Plan,input:RaceInput){
  const f=forecast(plan,input);
  const last=f.stints.at(-1);
  const finish=input.startMs+input.durationSeconds*1000;
  return !!last&&plan.stints.length===f.starts.length&&(last.endMs>finish||last.endMs===finish&&!last.laps);
}

// Extend a short draft with explicit vacancies. Preserve IDs while times move.
export function fillGaps(plan:Plan,input:RaceInput):Plan{
  const result={stints:plan.stints.slice(0,forecast(plan,input).starts.length)};
  const ids=new Set(result.stints.map(s=>s.id));
  while(result.stints.length<512&&!covered(result,input)){
    let id='stint-'+(result.stints.length+1);
    while(ids.has(id))id+='-';
    ids.add(id);
    result.stints.push({id,driverId:null,spotterId:null});
  }
  return result;
}
