import type {Actor,CloudStint,Command,PlannedStint,Proposal,Reply,Snapshot} from '../../../packages/protocol/src/cloud';
import type {Candidate,RaceParticipant} from '../../../packages/planner/src/endurance/types';
import {covered} from '../../../packages/planner/src/endurance/draft';
import {forecast} from '../../../packages/planner/src/endurance/forecast';
import {projectRace} from '../../../packages/planner/src/endurance/live';
import {strategyInput} from '../../../packages/planner/src/endurance/replan';
import {validate} from '../../../packages/planner/src/endurance/rules';

const invalid={error:'invalid'} as const;
/** Tolerated shift of a future stint start between comparison and adoption. */
export const DRIFT=60000;
const label=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=256;
const role=(v:unknown)=>v===null||label(v);
const amount=(v:unknown,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max;
const only=(v:object,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
function shape(v:PlannedStint){
  const {laps,service,saving}=v??{};
  return !!v&&typeof v==='object'&&label(v.id)&&role(v.driverId)&&role(v.spotterId)&&
    only(v,['id','driverId','spotterId','laps','service','saving'])&&
    (laps===undefined||Number.isSafeInteger(laps)&&laps>=1&&laps<=10000)&&
    (service===undefined||!!service&&typeof service==='object'&&only(service,['fuel','tyres','repair'])&&
      Object.values(service).every(n=>n===undefined||amount(n,3600)))&&
    (saving===undefined||!!saving&&typeof saving==='object'&&only(saving,['litresPerLap','loss'])&&
      amount(saving.litresPerLap,1000)&&saving.litresPerLap>0&&(saving.loss===undefined||amount(saving.loss,60)));
}
const extras=({laps,service,saving}:PlannedStint)=>({...laps===undefined?{}:{laps},
  ...service?{service:{...service}}:{},...saving?{saving:{...saving}}:{}});

/** Next live state for a strategy candidate. The server forecasts it again and never trusts the sender's times. */
export function adopt(current:Snapshot,candidate:Proposal|undefined,people:RaceParticipant[],fairShare:boolean):Snapshot|Exclude<Reply,Snapshot>{
  const r=current.race,c=candidate;
  if(!current.live||!r||r.finished||!current.forecast.stints)return invalid;
  if(!c||typeof c!=='object'||!Array.isArray(c.plan?.stints)||!Array.isArray(c.times))return invalid;
  // A new version or input revision discards every earlier recommendation.
  if(c.version!==current.version||c.inputRevision!==current.inputRevision)return {error:'conflict',current};
  const rows=c.plan.stints,saved=current.plan.stints;
  if(rows.length<=r.index||rows.length>saved.length||!rows.every(shape)||rows.some((s,i)=>s.id!==saved[i]!.id))return invalid;
  const same=(a:PlannedStint,b:PlannedStint)=>JSON.stringify([a.driverId,a.spotterId,extras(a)])===JSON.stringify([b.driverId,b.spotterId,extras(b)]);
  // A candidate changes only stints after the one running at its computation. If a stop has started
  // one of those since then, the candidate is outdated, not invalid.
  const running=c.running===undefined?r.index:c.running;
  if(!Number.isSafeInteger(running)||running<0||running>r.index)return invalid;
  const changed=rows.slice(0,r.index+1).map((s,i)=>!same(s,saved[i]!));
  if(changed.slice(0,running+1).some(Boolean))return invalid;
  if(changed.some(Boolean))return {error:'conflict',current};
  // A duration set by hand stays: its laps and saving may not change.
  const kept=(a:PlannedStint,b:PlannedStint)=>JSON.stringify([a.laps,a.saving])===JSON.stringify([b.laps,b.saving]);
  if(rows.some((s,i)=>i>r.index&&saved[i]!.minutes!==undefined&&!kept(s,saved[i]!)))return invalid;
  const ids=new Set(people.map(p=>p.memberId));
  if(rows.some(s=>[s.driverId,s.spotterId].some(id=>id!==null&&!ids.has(id))))return invalid;
  const input=strategyInput(current,people,{},fairShare);
  if(!input)return invalid;
  const plan={stints:rows.map(s=>({id:s.id,driverId:s.driverId,spotterId:s.spotterId,...extras(s)}))};
  let f;
  try{
    f=forecast(plan,input);
    if(!covered(plan,input)||validate(plan,input).some(v=>v.code==='tank'))return invalid;
  }catch(e){
    if(e instanceof RangeError)return invalid;
    throw e;
  }
  const times=f.stints.map(({id,startMs,endMs})=>({id,startMs,endMs}));
  // The version binds. The forecast drifts every lap, so only a future start moved by more than a minute
  // asks for a new comparison. The server keeps its own times.
  const moved=(t:Proposal['times'][number]|undefined,i:number)=>!t||t.id!==times[i]!.id||
    !(Math.abs(t.startMs-times[i]!.startMs)<=DRIFT);
  if(c.times.length!==times.length||times.some((_,i)=>i>r.index&&moved(c.times[i],i)))return {error:'conflict',current};
  const stints:CloudStint[]=plan.stints.map((s,i)=>{
    if(i<=r.index)return saved[i]!;
    const minutes=saved[i]!.minutes,from=times[i]!.startMs;
    // A manual duration keeps its full span; the projection cuts it at the finish.
    return {id:s.id,driverId:s.driverId,spotterId:s.spotterId,from,
      to:minutes===undefined?times[i]!.endMs:from+Math.round(minutes*60000),...minutes===undefined?{}:{minutes},...extras(s)};
  });
  const basis=current.forecast.stints.map((row,i)=>i>r.index&&f.stints[i]?{...row,laps:f.stints[i]!.laps}:row);
  const {plan:next,forecast:projected,...race}=projectRace({...r,plan:{stints},forecast:{...current.forecast,stints:basis}},current.serverMs);
  return {...current,plan:next,forecast:projected,race,forecastRevision:current.forecastRevision+1};
}

type Dispatch=(actor:Actor,command:Command)=>Promise<Reply>;
/** Adoption runs through the same versioned command path as manual replanning. */
export function acceptor(dispatch:Dispatch){
  return function accept(actor:Actor,command:Command,candidate:Candidate):Promise<Reply>{
    const action=command?.action;
    if(action?.type!=='strategy')return Promise.resolve(invalid);
    return dispatch(actor,{...command,action:{...action,candidate}});
  };
}
