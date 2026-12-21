import { conflicts, covers, hasForeignDuty } from './availability';
import { forecast } from './forecast';
import type { Forecast, Plan, RaceInput, ShareReport, Violation } from './types';

function lapCount(n:number) {
  if (!Number.isSafeInteger(n) || n<0) throw RangeError('laps');
  return n;
}
export function fairShare(teamLaps:number,drivers:number):number {
  if (!Number.isSafeInteger(drivers) || drivers<1) throw RangeError('drivers');
  return Math.ceil(lapCount(teamLaps)/(4*drivers));
}

export function shareReport(plan:Plan,input:RaceInput):ShareReport|null {
  if (!input.rules?.fairShare) return null;
  return calculate(plan,input,input.credits?.final ? [] : forecast(plan,input).stints);
}

function calculate(plan:Plan,input:RaceInput,stints:Forecast['stints']):ShareReport {
  const registered=input.rules?.registeredDrivers;
  const crew=new Set(input.participants.filter(p=>p.spotterOnly).map(p=>p.memberId));
  const ids=new Set(registered ?? plan.stints.flatMap(({driverId})=>
    driverId===null || crew.has(driverId) ? [] : [driverId]));
  const actual=new Map(Object.entries(input.credits?.byDriver ?? {}));
  const planned=new Map<string,number>();
  let past=0, future=0, open=0;
  let uncertain=!!input.current && !input.credits;
  for (const [n,s] of stints.entries()) {
    if (Object.hasOwn(input.actual ?? {},s.id)) {
      past+=lapCount(s.laps);
    } else {
      const id=plan.stints[n]!.driverId;
      future+=lapCount(s.laps);
      if (!s.laps) uncertain=true;
      if (id===null) open+=s.laps;
      else planned.set(id,(planned.get(id) ?? 0)+s.laps);
    }
  }
  // Credits can lag completed stints or already include part of the current one.
  const reported=lapCount(input.credits?.teamLaps ?? past);
  if (reported<past) uncertain=true;
  const scored=Math.max(past,reported);
  const credited=[...actual.values()].reduce((sum,n)=>sum+lapCount(n),0);
  if (credited>scored || [...actual.keys()].some(id=>!ids.has(id))) uncertain=true;
  const unknownLaps=Math.max(0,scored-credited)+open;
  const teamLaps=scored+future;
  const minimum=ids.size ? fairShare(teamLaps,ids.size) : null;
  const drivers=[...ids].map(memberId=>{
    const done=actual.get(memberId) ?? 0;
    return {memberId,actual:done,planned:planned.get(memberId) ?? 0,remaining:Math.max(0,(minimum ?? 0)-done)};
  });
  return {provisional:!registered,teamLaps,minimum,unknownLaps,uncertain,drivers};
}

/** Whether a person could serve a stint of this plan, including preparation before a new block. */
export function canServe(plan:Plan,f:Forecast,index:number,memberId:string,windows:readonly (readonly number[])[]):boolean {
  const s=f.stints[index], before=plan.stints[index-1];
  if (!s) return true;
  const joined=index>0 && !!before && (before.driverId===memberId || before.spotterId===memberId);
  return covers(windows.map(([a,b])=>[a!,b!]),s.startMs-(joined ? 0 : 20*60000),s.endMs);
}

export function validate(plan:Plan,input:RaceInput):Violation[] {
  const errors:Violation[]=[];
  const f=forecast(plan,input);
  const report=input.rules?.fairShare ? calculate(plan,input,input.credits?.final ? [] : f.stints) : null;
  if (!input.rules || input.rules.unchecked || report?.provisional || report?.minimum===null)
    errors.push({code:'unchecked'});
  if (report?.unknownLaps || report?.uncertain) errors.push({code:'unknown-laps'});
  for (const d of report?.drivers ?? []) {
    if (d.remaining>d.planned) errors.push({code:'fair-share',memberId:d.memberId});
  }

  const participants=new Map(input.participants.map(p=>[p.memberId,p]));
  const last=new Map<string,{index:number;drive:number;active:number;end:number}>();
  for (const [index,s] of f.stints.entries()) {
    const {driverId,spotterId}=plan.stints[index]!;
    if (driverId===null) errors.push({code:'open-driver',stintId:s.id});
    // Explicit laps of a saving stint must fit the tank at its target consumption.
    if (plan.stints[index]!.saving && s.litresPerLap && !Object.hasOwn(input.actual ?? {},s.id) && input.current?.id!==s.id &&
      s.laps*s.litresPerLap>input.usableLitres-(input.reserve ?? 0)+1e-9) errors.push({code:'tank',stintId:s.id});
    if (spotterId===null) errors.push({code:'open-spotter',stintId:s.id});
    if (driverId!==null && driverId===spotterId) errors.push({code:'same-role',stintId:s.id});
    for (const memberId of new Set([driverId,spotterId])) {
      if (memberId===null) continue;
      const add=(code:Violation['code'])=>errors.push({code,memberId,stintId:s.id});
      const p=participants.get(memberId);
      const driving=memberId===driverId;
      const roster=input.rules?.registeredDrivers;
      if (!p || (driving && (p.spotterOnly || (roster && !roster.includes(memberId))))) add('ineligible');
      const prev=last.get(memberId);
      const consecutive=prev?.index===index-1;
      const drive=driving ? (consecutive ? prev.drive : 0)+1 : 0;
      const active=(consecutive ? prev.active : 0)+1;
      if (drive>(p?.maxDrive ?? Infinity)) add('max-drive');
      if (active>(p?.maxActive ?? Infinity)) add('max-active');
      const prep=consecutive && prev.end===s.startMs ? 0 : 20*60000;
      if (!covers(p?.windows ?? [],s.startMs-prep,s.endMs)) add('unavailable');
      const duties=input.fixedDuties ?? [];
      const interval:[number,number]=[s.startMs,s.endMs];
      if (input.key ? hasForeignDuty({key:input.key,memberId,interval},duties)
        : conflicts([interval],duties.filter(b=>b.memberId===memberId).map(b=>b.interval))) add('overlap');
      last.set(memberId,{index,drive,active,end:s.endMs});
    }
  }
  return errors;
}
