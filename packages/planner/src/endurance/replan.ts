import type {Replan,Snapshot,Reply} from '../../../protocol/src/cloud';
import {projectRace} from './live';
import {planningInput} from './draft';
import type {RaceInput,RaceParticipant,Strategy} from './types';

export function editableStints(s:Snapshot){
  return s.live&&s.race&&!s.race.finished?s.forecast.starts.flatMap((_,i)=>i>s.race!.index?[i+1]:[]):[];
}

export function previewLive(s:Snapshot,a:Replan):Reply{
  const invalid={error:'invalid'} as const;
  if(!s.live||!s.race||s.race.finished)return invalid;
  if(a.forecastRevision!==s.forecastRevision)return {error:'conflict',current:s};
  const rows=s.forecast.stints;
  if(!rows||!Array.isArray(a.changes)||!a.changes.length||a.changes.length>rows.length)return invalid;
  const stints=s.plan.stints.map(v=>({...v}));
  const seen=new Set<string>();
  const basis=rows.map(v=>({...v}));
  for(const change of a.changes){
    const i=stints.findIndex(v=>v.id===change?.id);
    if(i<=s.race.index||!rows[i]||seen.has(change.id)||
       Object.keys(change).some(k=>!['id','driverId','spotterId','minutes'].includes(k)))return invalid;
    seen.add(change.id);
    const row=stints[i]!;
    for(const role of ['driverId','spotterId'] as const){
      const id=change[role];
      if(id===undefined)continue;
      if(id!==null&&(typeof id!=='string'||!id||id.length>256))return invalid;
      row[role]=id;
    }
    const n=change.minutes;
    if(n!==undefined){
      if(!Number.isFinite(n)||n<1||n>1440)return invalid;
      row.to=row.from+Math.round(n*60000);
      basis[i]!.laps=0;
    }
  }
  const {plan,forecast,...race}=projectRace({...s.race,plan:{stints},forecast:{...s.forecast,stints:basis}});
  if(a.changes.some(c=>!forecast.stints?.some(f=>f.id===c.id)))return invalid;
  for(const [i,row] of stints.entries()){
    if(i<=race.index)continue;
    const start=forecast.starts[i];
    if(start===undefined)continue;
    row.to=start+(row.to-row.from);
    row.from=start;
  }
  return {...s,plan,forecast,race,forecastRevision:s.forecastRevision+1};
}

export type StrategyOptions=Pick<Strategy,'savingLitresPerLap'|'savingLoss'|'repair'|'declined'>;
const PREP=20*60000;
/** Live input for alternatives. Browser and server build it from the same snapshot.
 * Past stints and the running stint stay fixed at their live times. */
export function strategyInput(s:Snapshot,people:RaceParticipant[],options:StrategyOptions={},fairShare=false):RaceInput|undefined{
  const r=s.race,first=s.plan.stints[0];
  if(!s.live||!r||r.finished||!s.settings||!first||!s.forecast.stints)return;
  const race={startMs:first.from,durationSec:(r.finishMs-first.from)/1000,rules:{fairShare}};
  // A granted earlier duty counts as availability from its arrival. Up to the finish it also covers the final crossing.
  const agreed=(memberId:string)=>(s.exceptions??[]).filter(g=>g.memberId===memberId).map(g=>
    [g.start-PREP,g.end>=r.finishMs?Number.MAX_SAFE_INTEGER:g.end] as [number,number]);
  const input=planningInput(race,people.map(p=>agreed(p.memberId).length?{...p,windows:[...p.windows??[],...agreed(p.memberId)]}:p),
    s.training??[],s.settings);
  input.key=s.key;
  input.actual=Object.fromEntries(s.forecast.stints.slice(0,r.index+1).map(({id,startMs,endMs,laps})=>[id,{startMs,endMs,laps}]));
  input.strategy={...options,inputRevision:s.inputRevision,
    plan:{stints:s.plan.stints.map(({from:_,to:__,...stint})=>stint)}};
  return input;
}
