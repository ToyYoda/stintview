import type {Action,CloudStint,Snapshot,PlanSettings} from '../../../packages/protocol/src/cloud';
import {planningInput,covered,type Training} from '../../../packages/planner/src/endurance/draft';
import {forecast} from '../../../packages/planner/src/endurance/forecast';
import {validate} from '../../../packages/planner/src/endurance/rules';
import type {RaceParticipant} from '../../../packages/planner/src/endurance/types';
import type {ServiceBlock} from '../../../packages/planner/src/endurance/availability';

export function withdraw(plan:Snapshot['plan'],memberId:string,now:number,live:boolean,affected?:Set<string>,index?:number){
  return {canActivate:false,plan:{stints:plan.stints.map((s,i)=>
    !live||(index===undefined?s.from<=now:i<=index)||affected&&!affected.has(s.id)?s:{...s,
      driverId:s.driverId===memberId?null:s.driverId,spotterId:s.spotterId===memberId?null:s.spotterId})}};
}

const range=(x:number,min:number,max:number)=>Number.isFinite(x)&&x>=min&&x<=max;
function valid(s:PlanSettings){
  return s&&Number.isSafeInteger(s.track)&&s.track>=0&&Number.isSafeInteger(s.car)&&s.car>=0&&
    range(s.usableLitres,1,1000)&&range(s.reserve,0,s.usableLitres-0.01)&&
    range(s.manualMinutes,1,1440)&&range(s.pitSeconds,0,3600)&&
    (s.refuelRate===undefined||range(s.refuelRate,0.1,100))&&(s.tyreSeconds===undefined||range(s.tyreSeconds,0,600))&&
    (s.inSeconds===undefined||range(s.inSeconds,0,600))&&(s.outSeconds===undefined||range(s.outSeconds,0,600))&&
    (s.simultaneous===undefined||typeof s.simultaneous==='boolean')&&Array.isArray(s.drivers)&&
    s.drivers.every(v=>v&&Object.keys(v).every(k=>['memberId','pace','litresPerLap'].includes(k))&&
      (v.pace===undefined||range(v.pace,10,1800))&&(v.litresPerLap===undefined||range(v.litresPerLap,0.01,1000)))&&
    new Set(s.drivers.map(d=>d.memberId)).size===s.drivers.length&&
    Object.keys(s).every(k=>['track','car','usableLitres','reserve','manualMinutes','pitSeconds','refuelRate','tyreSeconds',
      'simultaneous','inSeconds','outSeconds','drivers','registered'].includes(k));
}
export function applyPlan(current:Snapshot,action:Action,race:Parameters<typeof planningInput>[0],
  people:RaceParticipant[],training:Training[],fixedDuties:ServiceBlock[]){
  if(action.type==='reopen'){
    if(!current.finalized||current.live)return false;
    current.finalized=current.canActivate=false;
    return true;
  }
  if(current.finalized&&!current.live)return false;
  const previous=current.settings&&{settings:current.settings,stints:current.plan.stints};
  const draft=action.type==='save'?action.draft:action.type==='undo'?current.undo:
    action.type==='finalize'&&!current.live?previous:undefined;
  if(!draft||!valid(draft.settings)||!Array.isArray(draft.stints)||!draft.stints.length||draft.stints.length>512)return false;
  const {settings}=draft;
  // A finalized live plan has no gaps until the server records a withdrawal as null.
  // General live replanning must use a separate action.
  if(current.live){
    if(action.type!=='save'||JSON.stringify(settings)!==JSON.stringify(current.settings)||
      draft.stints.length!==current.plan.stints.length)return false;
    let filled=false;
    for(const [i,old] of current.plan.stints.entries()){
      const next=draft.stints[i];
      if(next?.id!==old.id)return false;
      for(const role of ['driverId','spotterId'] as const){
        if(next[role]===old[role])continue;
        if(old.from<=current.serverMs||old[role]!==null)return false;
        filled=true;
      }
    }
    if(!filled)return false;
  }
  const ids=new Set(people.map(p=>p.memberId));
  if(!current.live&&settings.drivers.some(d=>!ids.has(d.memberId)))return false;
  if(!current.live&&settings.registered!==undefined&&(!Array.isArray(settings.registered)||!settings.registered.length||
    settings.registered.some(id=>!people.some(p=>p.memberId===id&&!p.spotterOnly))||
    new Set(settings.registered).size!==settings.registered.length))return false;
  const stats=(action.type==='finalize'||current.live?current.training??[]:training).filter(t=>
    ids.has(t.memberId)&&t.track===settings.track&&t.car===settings.car);
  const input={...planningInput(race,people,stats,settings),fixedDuties,key:current.key};
  const seen=new Set<string>();
  const stints:CloudStint[]=[];
  for(const s of draft.stints){
    if(!s||typeof s.id!=='string'||!s.id||s.id.length>256||seen.has(s.id))return false;
    seen.add(s.id);
    stints.push({id:s.id,driverId:s.driverId,spotterId:s.spotterId,from:0,to:0});
  }
  const plan={stints};
  const f=forecast(plan,input);
  if(!covered(plan,input))return false;
  for(const [i,s] of stints.entries()){
    const predicted=f.stints[i]!;
    s.from=predicted.startMs;
    s.to=predicted.endMs;
    const old=current.plan.stints[i];
    if(current.live&&(s.from<=current.serverMs||old&&old.from<=current.serverMs)){
      if(!old||JSON.stringify(old)!==JSON.stringify(s))return false;
    }else if([s.driverId,s.spotterId].some(id=>id!==null&&!ids.has(id)))return false;
  }
  if(current.live&&current.plan.stints.slice(stints.length).some(s=>s.from<=current.serverMs))return false;
  const issues=validate(plan,input).filter(v=>!current.live||!v.stintId||
    stints.some(s=>s.id===v.stintId&&s.from>current.serverMs));
  const final=action.type==='finalize';
  if(issues.some(v=>{
    if(v.code==='unchecked'||v.code==='unknown-laps')return final&&action.acceptWarnings!==true;
    return final||!['open-driver','open-spotter','fair-share'].includes(v.code);
  }))return false;
  if(final){
    if(JSON.stringify(current.forecast)!==JSON.stringify(f))return false;
    current.finalized=current.canActivate=true;
  }else{
    current.undo=previous;
    current.forecastRevision++;
  }
  current.training=stats;
  current.settings=settings;
  current.plan=plan;
  current.forecast=f;
  return true;
}
