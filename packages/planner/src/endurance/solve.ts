import { forecast } from './forecast';
import { mergeWindows } from './availability';
import { validate } from './rules';
import type { Interval } from '../types';
import type { Plan,RaceInput,SolveResult,Stint } from './types';

function spread(times:number[]) {
  return times.length ? Math.min(...times)-Math.max(...times) : 0;
}

// Higher is better. Count service as duty, including preparation before each block.
export function score(plan:Plan,input:RaceInput):number[] {
  const race=forecast(plan,input).stints;
  const finish=input.startMs+input.durationSeconds*1000;
  const rests:number[]=[], driving:number[]=[], spotting:number[]=[];
  let blocks=0;
  for (const p of input.participants) {
    const duty:Interval[]=[];
    let drive=0,spot=0;
    for (const [i,s] of race.entries()) {
      const pair=plan.stints[i]!;
      if (pair.driverId===p.memberId) drive+=s.seconds;
      else if (pair.spotterId===p.memberId) spot+=s.seconds;
      else continue;
      duty.push([s.startMs,s.endMs]);
    }
    blocks+=mergeWindows(duty).length;
    spotting.push(spot);
    if (p.spotterOnly || (input.rules?.registeredDrivers && !input.rules.registeredDrivers.includes(p.memberId))) continue;
    driving.push(drive);
    for (const b of input.fixedDuties ?? []) {
      const k=input.key;
      if (b.memberId===p.memberId && (!k || (k.teamId===b.key.teamId &&
        (k.eventId!==b.key.eventId || k.slotId!==b.key.slotId || k.carEntryId!==b.key.carEntryId))))
        duty.push(b.interval);
    }
    let end=input.startMs, longest=0;
    for (const [a,b] of mergeWindows(duty)) {
      longest=Math.max(longest,Math.min(finish,a-1200000)-end);
      end=Math.max(end,b);
    }
    rests.push(Math.max(longest,finish-end)/1000);
  }
  return [...rests.sort((a,b)=>a-b),spread(driving),spread(spotting),-blocks,
    race.reduce((n,s)=>n+s.laps,0),-(race.at(-1)?.endMs ?? finish)/1000];
}

function better(a:number[],b:number[],plan:Plan,best:Plan) {
  if (!b.length) return true;
  for (const [i,value] of a.entries()) if (value!==b[i]) return value>b[i]!;
  return JSON.stringify(plan.stints.map(s=>[s.driverId,s.spotterId])) <
    JSON.stringify(best.stints.map(s=>[s.driverId,s.spotterId]));
}

const passes=(v:{code:string})=>v.code==='unchecked' || v.code==='unknown-laps';

/**
 * Improves a plan by small random changes until the deadline. The full search is exact but only gets through
 * short races. For longer ones it stays near its first solution, which leaves little rest.
 * Every start and the random sequence are fixed. Locked roles never change.
 */
function improve(input:RaceInput,ids:string[],first:Plan|undefined,deadline:number):Plan|undefined {
  const finish=input.startMs+input.durationSeconds*1000;
  const fixed=input.fixedStints ?? [];
  const reserved=new Set(fixed.map(s=>s.id));
  let seed=7;
  const random=(n:number)=>{ seed=(Math.imul(seed,1664525)+1013904223)>>>0; return Math.floor(seed/2**32*n); };
  const row=(i:number,driverId:string,spotterId:string):Stint=>{
    let id='stint-'+(i+1);
    while (reserved.has(id)) id+='-';
    const lock=fixed[i];
    return {id,...lock,driverId:lock?.driverId ?? driverId,spotterId:lock?.spotterId ?? spotterId};
  };
  // Pace decides the number of stints. Cut or fill the plan so that it just covers the finish.
  function rate(stints:Stint[]) {
    for (;;) {
      if (stints.some(s=>s.driverId===s.spotterId)) return;
      let rows;
      try { rows=forecast({stints},input).stints; } catch { return; }
      const end=rows.findIndex(s=>s.endMs>finish || (s.endMs===finish && !s.laps));
      if (end>=0) {
        if (end+1<fixed.length) return;
        const plan={stints:stints.slice(0,end+1)};
        return {plan,faults:validate(plan,input).filter(v=>!passes(v)).length,quality:score(plan,input)};
      }
      const last=rows.at(-1);
      if (stints.length>500 || (last && last.endMs<=last.startMs)) return;
      const pair=stints[stints.length-3] ?? stints.at(-1);
      stints=[...stints,row(stints.length,pair?.driverId ?? ids[0]!,pair?.spotterId ?? ids[1]!)];
    }
  }
  const compare=(a:number[],b:number[])=>{
    for (const [i,v] of a.entries()) if (Math.abs(v-b[i]!)>1e-6) return v-b[i]!;
    return 0;
  };
  // Groups of people work in turns, each group for one or more parts of the race.
  function start(round:number) {
    const groups=Math.max(1,Math.min(Math.floor(ids.length/2),1+(round+1)%3));
    const parts=groups*(1+Math.floor(round/3)%3), offset=random(ids.length);
    const order=ids.map((_,i)=>ids[(i+offset)%ids.length]!);
    const count=first?.stints.length ?? Math.max(1,Math.round(input.durationSeconds/3600));
    return Array.from({length:count},(_,i)=>{
      const group=Math.floor(i*parts/count)%groups;
      const pool=order.filter((_,j)=>j%groups===group);
      return row(i,pool[i%pool.length]!,pool[(i+1)%pool.length]!);
    });
  }
  let best=first && rate(first.stints);
  if (best?.faults) best=undefined;
  for (let round=0;performance.now()<deadline;round++) {
    let current=(round || !best) ? rate(start(round)) : best;
    if (!current) { if (round>50 && !best) return; continue; }
    for (let stall=0;stall<1500 && performance.now()<deadline;stall++) {
      const stints=current.plan.stints.map(s=>({...s})), n=stints.length;
      const from=random(n), move=random(10);
      if (move<2) {
        // One person takes over a run of stints from another, in both roles.
        const a=ids[random(ids.length)]!, b=ids[random(ids.length)]!, to=Math.min(n,from+2+random(6));
        for (let i=from;i<to;i++) {
          const s=stints[i]!, swap=(id:string|null)=>id===a ? b : id===b ? a : id;
          stints[i]={...s,...row(i,swap(s.driverId)!,swap(s.spotterId)!),id:s.id};
        }
      } else for (let k=0;k<=random(3);k++) {
        const i=random(n), j=k ? random(n) : from, x=stints[i]!, y=stints[j]!;
        const put=(at:number,driverId:string,spotterId:string)=>{
          stints[at]={...row(at,driverId,spotterId),id:stints[at]!.id};
        };
        if (move<5) put(i,ids[random(ids.length)]!,x.spotterId!);
        else if (move<8) put(i,x.driverId!,ids[random(ids.length)]!);
        else { put(i,y.driverId!,y.spotterId!); put(j,x.driverId!,x.spotterId!); }
      }
      const next=rate(stints);
      if (!next || next.faults>current.faults) continue;
      const gain=next.faults<current.faults ? 1 : compare(next.quality,current.quality);
      if (gain<0) continue;
      current=next;
      if (gain>0) stall=0;
    }
    if (!current.faults && (!best || compare(current.quality,best.quality)>0)) best=current;
  }
  return best?.plan;
}

export function solve(input:RaceInput,budgetMs=2000):SolveResult {
  const budget=Number.isFinite(budgetMs) ? budgetMs : 2000;
  const began=performance.now();
  const deadline=began+budget*0.3;
  const finish=input.startMs+input.durationSeconds*1000;
  const ids=input.participants.map(p=>p.memberId).sort();
  const fixed=input.fixedStints ?? [];
  const reserved=new Set(fixed.map(s=>s.id));
  const plan:Plan={stints:[]};
  let best:Plan={stints:[]}, quality:number[]=[], missing=false, timeout=false;

  // Prefer shifts of at least three people so two can work while one rests.
  // This changes traversal order only. Never merge histories.
  function* pairs(startMs:number):Generator<Stint> {
    const shifts=Math.max(1,Math.floor(ids.length/3));
    const shift=Math.floor(shifts*(startMs-input.startMs)/(finish-input.startMs));
    const preferred=new Set(ids.slice(Math.floor(shift*ids.length/shifts),Math.floor((shift+1)*ids.length/shifts)));
    const lock=fixed[plan.stints.length];
    let id='stint-'+(plan.stints.length+1);
    while (reserved.has(id)) id+='-';
    const order=(role:'driverId'|'spotterId')=>{
      const counts=new Map(ids.map(key=>[key,0]));
      for (const s of plan.stints) {
        const key=s[role];
        if (key!==null) counts.set(key,(counts.get(key) ?? 0)+1);
      }
      return [...ids].sort((a,b)=>Number(preferred.has(b))-Number(preferred.has(a)) ||
        counts.get(a)!-counts.get(b)!);
    };
    const spotters=order('spotterId');
    for (const driverId of order('driverId')) {
      if (driverId!==(lock?.driverId ?? driverId)) continue;
      for (const spotterId of spotters) {
        if (spotterId!==driverId && spotterId===(lock?.spotterId ?? spotterId))
          yield {id,...lock,driverId,spotterId};
      }
    }
  }

  const stack=[pairs(input.startMs)];
  while (stack.length) {
    if (performance.now()>=deadline) { timeout=true; break; }
    const next=stack.at(-1)!.next();
    if (next.done) {
      stack.pop();
      plan.stints.pop();
      continue;
    }
    plan.stints.push(next.value);
    try {
      const last=forecast(plan,input).stints.at(-1)!;
      const done=last.endMs>finish || (last.endMs===finish && !last.laps);
      // Fair share depends on final lap count. Other hard violations persist.
      const blocked=validate(plan,input).some(v=>!passes(v) &&
        (done || v.code!=='fair-share'));
      if (!blocked && last.endMs>last.startMs) {
        if (!done) { stack.push(pairs(last.endMs)); continue; }
        if (plan.stints.length>=fixed.length) {
          const candidate=score(plan,input);
          if (better(candidate,quality,plan,best)) {
            best={stints:[...plan.stints]};
            quality=candidate;
          }
        }
      }
    } catch (e) {
      if (!(e instanceof RangeError && e.message==='missing-estimate')) throw e;
      missing=true;
    }
    plan.stints.pop();
  }
  if (timeout && ids.length>1) {
    const found=improve(input,ids,quality.length ? best : undefined,began+budget);
    if (found) { best=found; quality=score(found,input); }
  }
  const complete=quality.length>0;
  return {plan:best,complete,status:timeout?'timeout':missing?'missing-estimate':complete?'optimal':'impossible',
    warnings:complete ? validate(best,input) : []};
}
