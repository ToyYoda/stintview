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
      // Strategy candidates keep a duration set by hand (see strategyInput).
      row.minutes=n;
      basis[i]!.laps=0;
    }
  }
  const {plan,forecast,...race}=projectRace({...s.race,plan:{stints},forecast:{...s.forecast,stints:basis}},s.serverMs);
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
/** Live input for alternatives. Browser and server build it from the same snapshot.
 * Past stints and the running stint stay fixed at their live times. */
export function strategyInput(s:Snapshot,people:RaceParticipant[],options:StrategyOptions={},fairShare=false):RaceInput|undefined{
  const r=s.race,first=s.plan.stints[0];
  if(!s.live||!r||r.finished||!s.settings||!first||!s.forecast.stints)return;
  const race={startMs:first.from,durationSec:(r.finishMs-first.from)/1000,rules:{fairShare}};
  const input=planningInput(race,people,s.training??[],s.settings);
  input.key=s.key;
  input.actual=Object.fromEntries(s.forecast.stints.slice(0,r.index+1).map(({id,startMs,endMs,laps},i)=>
    [id,{startMs,endMs:i===r.index&&endMs<r.finishMs?Math.max(endMs,Math.min(s.serverMs,r.finishMs)):endMs,laps}]));
  // Future stints with a duration set by hand keep it in every candidate.
  input.fixed=Object.fromEntries(s.plan.stints.flatMap((t,i):[string,number][]=>i>r.index&&t.minutes!==undefined?[[t.id,Math.round(t.minutes*60000)/1000]]:[]));
  // Granted agreements count only for their own duty, as the server checks them.
  input.strategy={...options,inputRevision:s.inputRevision,agreements:s.exceptions??[],
    plan:{stints:s.plan.stints.map(({from:_,to:__,minutes:___,...stint})=>stint)}};
  return input;
}
