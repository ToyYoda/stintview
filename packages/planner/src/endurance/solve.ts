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

export function solve(input:RaceInput,budgetMs=2000):SolveResult {
  const deadline=performance.now()+(Number.isFinite(budgetMs)?budgetMs:2000);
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
      const blocked=validate(plan,input).some(v=>v.code!=='unchecked' && v.code!=='unknown-laps' &&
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
  const complete=quality.length>0;
  return {plan:best,complete,status:timeout?'timeout':missing?'missing-estimate':complete?'optimal':'impossible',
    warnings:complete ? validate(best,input) : []};
}
