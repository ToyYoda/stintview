import { covered } from './draft';
import { forecast } from './forecast';
import { validate } from './rules';
import { score } from './solve';
import type { Candidate,Consent,Forecast,Plan,RaceInput,Stint,Strategy,StrategyReason,Values,Violation } from './types';

const soft=new Set<Violation['code']>(['unchecked','unknown-laps']);
const hard=(vs:Violation[])=>vs.filter(v=>!soft.has(v.code)).length;
const key=(v:Violation)=>[v.code,v.memberId,v.stintId].join('|');
const sign=(p:Plan)=>JSON.stringify(p.stints.map(s=>[s.id,s.driverId,s.spotterId,s.laps ?? null,s.service ?? null]));

/** Seconds per lap that saving fuel may cost before the stop it removes stops paying off. */
export function savingThreshold(savedSeconds:number,remainingLaps:number):number|null {
  const n=savedSeconds/remainingLaps;
  return savedSeconds>0 && remainingLaps>0 && Number.isFinite(n) ? n : null;
}

// Pace loss applies to every source the estimate could pick.
function slower(i:RaceInput,loss:number):RaceInput {
  const add=<T extends Values>(v:T)=>v.pace ? {...v,pace:v.pace+loss} : v;
  const each=<T extends Values>(v?:T)=>v && add(v);
  return {...add(i),live:each(i.live),training:each(i.training),team:each(i.team),
    participants:i.participants.map(p=>({...add(p),live:each(p.live),training:each(p.training)}))};
}

// Up to three distinct, implementable alternatives to the last saved version.
export function alternatives(input:RaceInput,version:number):Candidate[] {
  const s=input.strategy;
  if (!s) return [];
  try {
    return search(input,s,version);
  } catch (e) {
    if (e instanceof RangeError) return [];
    throw e;
  }
}

function search(input:RaceInput,s:Strategy,version:number):Candidate[] {
  const f0=forecast(s.plan,input);
  const base:Plan={stints:s.plan.stints.slice(0,f0.stints.length)};
  const from=base.stints.findIndex(t=>t.id!==input.current?.id && !Object.hasOwn(input.actual ?? {},t.id));
  if (from<0 || !covered(base,input)) return [];
  const before=validate(base,input);
  const known=new Set(before.map(key));
  const turn=(input.inSeconds ?? 0)+(input.outSeconds ?? 0);
  const future=(f:Forecast)=>f.stints.slice(from).filter((_,n)=>from+n>0);
  const cost=(f:Forecast)=>future(f).reduce((sum,t)=>sum+t.stopSeconds+turn,0);
  const baseScore=score(base,input), baseCost=cost(f0);
  type Found=Candidate & {saved:number;laps:number};
  const found:Found[]=[];

  const evaluate=(reason:StrategyReason,stints:Stint[],loss=0):Found|undefined=>{
    const plan={stints};
    const i=loss ? slower(input,loss) : input;
    if (sign(plan)===sign(base) || !covered(plan,i)) return;
    const f=forecast(plan,i);
    const conflicts:Violation[]=[], consents:Consent[]=[];
    for (const v of validate(plan,i)) {
      if (soft.has(v.code) || known.has(key(v))) { conflicts.push(v); continue; }
      // Only the earlier start of an unchanged duty may wait for consent.
      const n=stints.findIndex(t=>t.id===v.stintId), old=base.stints.findIndex(t=>t.id===v.stintId);
      const role=stints[n]?.driverId===v.memberId ? 'driver' : 'spotter';
      const field=role==='driver' ? 'driverId' : 'spotterId';
      const start=f.stints[n]?.startMs, previous=f0.stints[old]?.startMs;
      if (v.code!=='unavailable' || !v.memberId || stints[n]?.[field]!==v.memberId ||
        base.stints[old]?.[field]!==v.memberId || start===undefined || previous===undefined || start>=previous) return;
      consents.push({memberId:v.memberId,stintId:v.stintId!,role,previous,start,end:f.stints[n]!.endMs});
    }
    const laps=f.stints.slice(from).reduce((n,t)=>n+t.laps,0);
    const saved=baseCost-cost(f);
    return {id:'',version,inputRevision:s.inputRevision,reason,plan,netSeconds:saved-loss*laps,threshold:null,
      stops:future(f).length,times:f.stints.map(({id,startMs,endMs})=>({id,startMs,endMs})),
      rest:score(plan,i)[0] ?? 0,conflicts,consents,saved,laps};
  };
  const add=(c:Found|undefined,keep:(c:Found)=>boolean)=>{
    if (c && keep(c)) found.push(c);
  };
  const attempt=(run:()=>void)=>{
    try { run(); } catch (e) { if (!(e instanceof RangeError)) throw e; }
  };
  const tank=(lpl:number|null|undefined)=>lpl ? Math.floor((input.usableLitres-(input.reserve ?? 0))/lpl) : 0;
  const head=base.stints.slice(0,from);

  // Fuel saving counts only if a whole stop disappears. Try the fewest stints first.
  attempt(()=>{
    const laps=tank(s.savingLitresPerLap), loss=s.savingLoss;
    const total=f0.stints.slice(from).reduce((n,t)=>n+t.laps,0);
    for (let count=Math.max(1,Math.ceil(total/laps)); laps>0 && count<f0.stints.length-from; count++) {
      const c=evaluate('fuel',[...head,...base.stints.slice(from,from+count).map(t=>({...t,laps}))],loss);
      if (!c || c.stops>=future(f0).length) continue;
      if (loss===undefined) {
        c.threshold=savingThreshold(c.saved,c.laps);
        if (c.threshold!==null) found.push(c);
      } else if (c.netSeconds>0) found.push(c);
      break;
    }
  });

  // Fill the last stop only for the laps to the final crossing. A shorter stop may need one more lap.
  attempt(()=>{
    const n=f0.stints.length-1, row=base.stints[n]!;
    if (n<from || n<1 || !input.service) return;
    const full={...input.service,...row.service}.fuel;
    let fuel=0, c:Found|undefined, f=f0;
    for (let k=0; k<3; k++) {
      const last=f.stints[n]!;
      const need=last.litresPerLap ? Math.ceil(last.laps*last.litresPerLap*10)/10 : Infinity;
      if (need<=fuel) break;
      fuel=need;
      if (fuel>=full) return;
      c=evaluate('finish',[...base.stints.slice(0,n),{...row,service:{...row.service,fuel}}]);
      if (!c) return;
      f=forecast(c.plan,input);
    }
    add(c,c=>c.netSeconds>0 && f.stints[n]!.laps*(f.stints[n]!.litresPerLap ?? 0)<=fuel+1e-9);
  });

  // Box earlier or later only to resolve conflicts.
  attempt(()=>{
    const row=base.stints[from]!, f=f0.stints[from]!;
    if (!hard(before) || from>=f0.stints.length-1) return;
    for (const d of [-1,-2,1,2]) {
      const laps=f.laps+d;
      if (laps<1 || laps>tank(f.litresPerLap)) continue;
      add(evaluate('stint',[...head,{...row,laps},...base.stints.slice(from+1)]),c=>hard(c.conflicts)<hard(before));
    }
  });

  // Swap roles in the next two stints, or the drivers between them.
  for (const j of [from,from+1]) attempt(()=>{
    const row=base.stints[j], next=base.stints[j+1];
    if (!row) return;
    const variants=[{...row,driverId:row.spotterId,spotterId:row.driverId}];
    const swapped=next && [{...row,driverId:next.driverId},{...next,driverId:row.driverId}];
    for (const stints of [[...base.stints.slice(0,j),variants[0]!,...base.stints.slice(j+1)],
      ...(swapped ? [[...base.stints.slice(0,j),...swapped,...base.stints.slice(j+2)]] : [])]) {
      if (stints.some(t=>t.driverId===null)) continue;
      add(evaluate('driver',stints),c=>hard(c.conflicts)<hard(before) || better(score(c.plan,input),baseScore));
    }
  });

  // Damage repairs at the next stop that is still to come.
  attempt(()=>{
    const r=s.repair;
    const j=Math.max(from,1);
    const row=base.stints[j];
    if (!r || !('seconds' in r) || !(r.seconds>0) || !row) return;
    add(evaluate('repair',[...base.stints.slice(0,j),{...row,service:{...row.service,repair:(row.service?.repair ?? 0)+r.seconds}},
      ...base.stints.slice(j+1)]),()=>true);
  });

  found.sort((a,b)=>hard(a.conflicts)-hard(b.conflicts) || a.consents.length-b.consents.length ||
    b.netSeconds-a.netSeconds || b.rest-a.rest);
  const seen=new Set<string>();
  const unique=found.filter(c=>!seen.has(sign(c.plan)) && !!seen.add(sign(c.plan)));
  const picked=unique.slice(0,3);
  // Reported damage needs a decision even when it ranks last.
  const repair=unique.find(c=>c.reason==='repair');
  if (repair && !picked.includes(repair)) picked[2]=repair;
  return picked.map(({saved,laps,...c},n)=>({...c,id:c.reason+'-'+(n+1)}));
}

function better(a:number[],b:number[]) {
  for (const [i,n] of a.entries()) if (n!==b[i]) return n>b[i]!;
  return false;
}
