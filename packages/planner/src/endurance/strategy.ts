import { covers } from './availability';
import { covered } from './draft';
import { forecast } from './forecast';
import { validate } from './rules';
import { score,solve } from './solve';
import type { Candidate,Consent,Forecast,Plan,RaceInput,Stint,Strategy,StrategyReason,Violation } from './types';

/** Search budget per candidate that needs a new crew. Alternatives run synchronously. */
const SOLVE_MS=50;
const PREP=20*60000;
const soft=new Set<Violation['code']>(['unchecked','unknown-laps']);
const hard=(vs:Violation[])=>vs.filter(v=>!soft.has(v.code)).length;
const key=(v:Violation)=>[v.code,v.memberId,v.stintId].join('|');
const sign=(p:Plan)=>JSON.stringify(p.stints.map(s=>[s.id,s.driverId,s.spotterId,s.laps ?? null,s.service ?? null,s.saving ?? null]));

/** Seconds per lap that saving fuel may cost before the stop it removes stops paying off. */
export function savingThreshold(savedSeconds:number,remainingLaps:number):number|null {
  const n=savedSeconds/remainingLaps;
  return savedSeconds>0 && remainingLaps>0 && Number.isFinite(n) ? n : null;
}

// Up to three distinct alternatives to the last saved version.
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
  const before=validate(base,input).filter(v=>!soft.has(v.code));
  const known=new Set(before.map(key));
  const people=new Map(input.participants.map(p=>[p.memberId,p]));
  const turn=(input.inSeconds ?? 0)+(input.outSeconds ?? 0);
  const future=(f:Forecast)=>f.stints.slice(from).filter((_,n)=>from+n>0);
  // Saving only applies to future stints, so the current stint keeps its pace in times and penalty.
  const savingLaps=(p:Plan,f:Forecast,loss:(t:Stint)=>number)=>
    f.stints.reduce((sum,t,n)=>sum+(n>=from && p.stints[n]?.saving ? t.laps*loss(p.stints[n]!) : 0),0);
  // Lane, service, in and out time plus the pace lost while saving, for the rest of the race.
  const penalty=(p:Plan,f:Forecast)=>future(f).reduce((sum,t)=>sum+t.stopSeconds+turn,0)+
    savingLaps(p,f,t=>t.saving?.loss ?? 0);
  const baseScore=score(base,input), basePenalty=penalty(base,f0);
  type Found=Candidate & {fresh:number;saving:number};
  const found:Found[]=[];

  // Only the missing beginning of an otherwise covered, unchanged duty may wait for consent.
  // The 20-minute lead-in is part of the same 'unavailable' check.
  const consent=(v:Violation,plan:Plan,f:Forecast):Consent|undefined=>{
    const n=plan.stints.findIndex(t=>t.id===v.stintId), old=base.stints.findIndex(t=>t.id===v.stintId);
    const row=plan.stints[n], memberId=v.memberId;
    if (v.code!=='unavailable' || !row || !memberId) return;
    const role=row.driverId===memberId ? 'driver' : 'spotter';
    const field=role==='driver' ? 'driverId' : 'spotterId';
    const start=f.stints[n]!.startMs, end=f.stints[n]!.endMs, previous=f0.stints[old]?.startMs;
    const prev=plan.stints[n-1];
    const prep=prev && (prev.driverId===memberId || prev.spotterId===memberId) && f.stints[n-1]?.endMs===start ? 0 : PREP;
    if (row[field]!==memberId || base.stints[old]?.[field]!==memberId || previous===undefined || start>=previous ||
      !covers(people.get(memberId)?.windows ?? [],previous-prep,end)) return;
    // A declined request stays a conflict for that start and every earlier one.
    if (s.declined?.some(d=>d.memberId===memberId && d.stintId===row.id && d.role===role && start<=d.start)) return;
    return {memberId,stintId:row.id,role,previous,start,end};
  };
  const assess=(plan:Plan)=>{
    const f=forecast(plan,input);
    const conflicts:Violation[]=[], consents:Consent[]=[];
    let fresh=0;
    for (const v of validate(plan,input)) {
      const old=soft.has(v.code) || known.has(key(v));
      const c=old ? undefined : consent(v,plan,f);
      if (c) consents.push(c);
      else {
        conflicts.push(v);
        if (!old) fresh++;
      }
    }
    return {plan,f,conflicts,consents,fresh};
  };
  // New conflicts: search a new crew for the shifted future, keeping past, current and unshifted stints.
  const recrew=(r:ReturnType<typeof assess>)=>{
    const k=r.f.stints.findIndex((t,n)=>n>=from && t.startMs!==f0.stints[n]?.startMs);
    if (k<0) return r;
    const fixedStints=r.plan.stints.map((t,n)=>n<k ? t : {...t,driverId:null,spotterId:null});
    const solved=solve({...input,fixedStints},SOLVE_MS);
    if (!solved.complete || !covered(solved.plan,input)) return r;
    const next=assess(solved.plan);
    return next.fresh<r.fresh ? next : r;
  };
  const evaluate=(reason:StrategyReason,stints:Stint[]):Found|undefined=>{
    const plan={stints};
    if (sign(plan)===sign(base) || !covered(plan,input)) return;
    let r=assess(plan);
    if (r.fresh) r=recrew(r);
    return {id:'',version,inputRevision:s.inputRevision,reason,plan:r.plan,
      netSeconds:basePenalty-penalty(r.plan,r.f),threshold:null,stops:future(r.f).length,
      times:r.f.stints.map(({id,startMs,endMs})=>({id,startMs,endMs})),
      rest:score(r.plan,input)[0] ?? 0,conflicts:r.conflicts,consents:r.consents,fresh:r.fresh,
      saving:savingLaps(r.plan,r.f,()=>1)};
  };
  const resolves=(c:Found)=>before.some(v=>!c.conflicts.some(w=>key(w)===key(v)));
  const add=(c:Found|undefined,keep:(c:Found)=>boolean)=>{
    if (c && keep(c)) found.push(c);
  };
  const attempt=(run:()=>void)=>{
    try { run(); } catch (e) { if (!(e instanceof RangeError)) throw e; }
  };
  const tank=(lpl:number|null|undefined)=>lpl ? Math.floor((input.usableLitres-(input.reserve ?? 0))/lpl) : 0;
  const head=base.stints.slice(0,from);
  // Stops at the given stints only take in what the following stint burns, never more than configured.
  // A shorter stop may win a lap, so repeat with the larger amount until it holds.
  const fill=(stints:Stint[],at:number[])=>{
    const service=input.service;
    if (!service) return stints;
    let rows=stints;
    for (let k=0; k<4; k++) {
      const f=forecast({stints:rows},input);
      let changed=false;
      rows=rows.map((t,n)=>{
        const row=f.stints[n];
        if (!at.includes(n) || n<1 || !row?.litresPerLap) return t;
        const full={...service,...stints[n]!.service}.fuel;
        const need=Math.min(full,Math.ceil(row.laps*row.litresPerLap*10)/10);
        const fuel=k ? Math.max(t.service?.fuel ?? full,need) : need;
        if (fuel===(t.service?.fuel ?? full)) return t;
        changed=true;
        return {...t,service:{...t.service,fuel}};
      });
      if (!changed) return rows;
    }
    return stints;
  };

  // Fuel saving counts only if a whole stop disappears. Try the fewest stints first.
  attempt(()=>{
    const lpl=s.savingLitresPerLap, loss=s.savingLoss, laps=tank(lpl);
    const total=f0.stints.slice(from).reduce((n,t)=>n+t.laps,0);
    for (let count=Math.max(1,Math.ceil(total/laps)); lpl && laps>0 && count<f0.stints.length-from; count++) {
      const saving={litresPerLap:lpl,...(loss===undefined ? {} : {loss})};
      const stints=[...head,...base.stints.slice(from,from+count).map(({laps:_,...t})=>({...t,saving}))];
      const c=evaluate('fuel',fill(stints,stints.map((_,n)=>n).slice(from)));
      if (!c || c.stops>=future(f0).length) continue;
      if (loss===undefined) {
        c.threshold=savingThreshold(c.netSeconds,c.saving);
        if (c.threshold!==null) found.push(c);
      } else if (c.netSeconds>0) found.push(c);
      break;
    }
  });

  // Remaining tank: the last stop fills only the laps to the final crossing.
  attempt(()=>{
    const n=f0.stints.length-1;
    if (n>=from) add(evaluate('finish',fill(base.stints,[n])),c=>c.netSeconds>0);
  });

  // Box earlier or later only to resolve conflicts.
  attempt(()=>{
    const row=base.stints[from]!, f=f0.stints[from]!;
    if (!before.length || from>=f0.stints.length-1) return;
    for (const d of [-1,-2,1,2]) {
      const laps=f.laps+d;
      if (laps<1 || laps>tank(f.litresPerLap)) continue;
      add(evaluate('stint',[...head,{...row,laps},...base.stints.slice(from+1)]),resolves);
    }
  });

  // Swap roles in the next two stints, or the drivers between them.
  for (const j of [from,from+1]) attempt(()=>{
    const row=base.stints[j], next=base.stints[j+1];
    if (!row) return;
    const options=[[...base.stints.slice(0,j),{...row,driverId:row.spotterId,spotterId:row.driverId},...base.stints.slice(j+1)]];
    if (next) options.push([...base.stints.slice(0,j),{...row,driverId:next.driverId},{...next,driverId:row.driverId},
      ...base.stints.slice(j+2)]);
    for (const stints of options) {
      if (stints.some(t=>t.driverId===null)) continue;
      add(evaluate('driver',stints),c=>resolves(c) || (!c.fresh && better(score(c.plan,input),baseScore)));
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

  // Candidates with new conflicts stay visible behind conflict-free ones.
  found.sort((a,b)=>a.fresh-b.fresh || hard(a.conflicts)-hard(b.conflicts) || a.consents.length-b.consents.length ||
    b.netSeconds-a.netSeconds || b.rest-a.rest);
  const seen=new Set<string>();
  const unique=found.filter(c=>!seen.has(sign(c.plan)) && !!seen.add(sign(c.plan)));
  const picked=unique.slice(0,3);
  // Reported damage needs a decision even when it ranks last.
  const repair=unique.find(c=>c.reason==='repair');
  if (repair && !picked.includes(repair)) picked[2]=repair;
  return picked.map(({fresh,saving,...c},n)=>({...c,id:c.reason+'-'+(n+1)}));
}

function better(a:number[],b:number[]) {
  for (const [i,n] of a.entries()) if (n!==b[i]) return n>b[i]!;
  return false;
}
