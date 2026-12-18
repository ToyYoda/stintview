import { median } from '../stats';
import { stationaryTime } from './service';
import type { Basis, Estimate, EstimateInput, Forecast, Plan, RaceInput, Stint } from './types';

const positive = (v?:number):v is number => v !== undefined && Number.isFinite(v) && v > 0;
function value(i:EstimateInput,key:'pace'|'litresPerLap'):[number|null,Basis] {
  for (const source of ['fixed','live','training','team'] as const) {
    const n = (source === 'fixed' ? i : i[source])?.[key];
    if (positive(n)) return [n,source];
  }
  return [null,'manual'];
}

export function estimate(i:EstimateInput):Estimate {
  const [pace,source] = value(i,'pace');
  const [litresPerLap,fuelSource] = value(i,'litresPerLap');
  const reserve = i.reserve ?? 0;
  if (!(reserve >= 0 && Number.isFinite(reserve))) throw RangeError('reserve');
  const laps = litresPerLap && positive(i.usableLitres)
    ? Math.max(0,Math.floor((i.usableLitres-reserve)/litresPerLap)) : 0;
  if (pace && laps) return {pace,source,litresPerLap,fuelSource,laps,seconds:laps*pace};
  if (!positive(i.manualMinutes)) throw RangeError('missing-estimate');
  return {pace,source:'manual',litresPerLap,fuelSource,laps:0,seconds:i.manualMinutes*60};
}

// A saving stint burns its target consumption and runs slower by the given loss.
function saving(e:Estimate,s:Stint['saving'],i:EstimateInput):Estimate {
  if (!s) return e;
  const loss = s.loss ?? 0;
  if (!positive(s.litresPerLap) || !(loss >= 0 && Number.isFinite(loss))) throw RangeError('saving');
  const laps = Math.max(0,Math.floor((i.usableLitres-(i.reserve ?? 0))/s.litresPerLap));
  const pace = e.pace === null ? null : e.pace+loss;
  return {...e,litresPerLap:s.litresPerLap,fuelSource:'fixed',...(pace && laps ? {pace,laps,seconds:laps*pace} : {})};
}

export function forecast(plan:Plan,i:RaceInput):Forecast {
  const result:Forecast = {starts:[],stints:[],stopsCharged:0};
  const typical = (key:'pace'|'litresPerLap') =>
    median(i.participants.map(p=>value({...p,usableLitres:i.usableLitres},key)[0] ?? 0).filter(positive)) ?? undefined;
  const team = i.team ?? {pace:typical('pace'),litresPerLap:typical('litresPerLap')};
  const finish = i.startMs + i.durationSeconds*1000;
  let startMs = i.startMs;
  for (const stint of plan.stints) {
    const past = Object.hasOwn(i.actual ?? {},stint.id) && i.actual?.[stint.id];
    if (past) {
      result.starts.push(past.startMs);
      result.stints.push({...past,id:stint.id,seconds:(past.endMs-past.startMs)/1000,
        source:'live',fuelSource:'live',pace:null,litresPerLap:null,stopSeconds:0});
      startMs = past.endMs;
      continue;
    }
    const current = i.current?.id === stint.id ? i.current : undefined;
    const driver = i.participants.find(p=>p.memberId === stint.driverId);
    const e = saving(estimate({...i,...driver,team}),stint.saving,i);
    const service = i.service;
    const pit = result.starts.length > 0 && !current;
    const stopSeconds = pit && service ? service.laneLoss +
      stationaryTime({...service,...stint.service},service).stationary : 0;
    if (pit) result.stopsCharged++;
    if (stint.laps !== undefined && (!Number.isSafeInteger(stint.laps) || stint.laps<1)) throw RangeError('laps');
    let laps = current?.remainingLaps ?? stint.laps ?? e.laps;
    let seconds = e.seconds;
    let last = true;
    const origin = current?.nowMs ?? startMs;
    const left = (finish-origin)/1000;
    // A duration set by hand keeps its span, stop included, whatever laps or saving say.
    const fixed = current ? undefined : i.fixed?.[stint.id];
    if (fixed !== undefined) {
      if (!(fixed > 0 && Number.isFinite(fixed))) throw RangeError('fixed');
      laps = 0;
      seconds = Math.min(left,fixed);
      last = seconds>=left;
    } else if (e.pace && (laps || e.source !== 'manual')) {
      if (!Number.isSafeInteger(laps) || laps<1) throw RangeError('laps');
      const first = stopSeconds + (pit ? i.outSeconds ?? 0 : 0) + (current?.remainingLapSeconds ?? e.pace);
      // The first crossing strictly after expiry ends a timed race.
      const needed = Math.max(1,Math.floor((left-first)/e.pace + 1e-10)+2);
      last = needed<=laps;
      laps = Math.min(needed,laps);
      seconds = first + (laps-1)*e.pace + (last ? 0 : i.inSeconds ?? 0);
    } else {
      const elapsed = (origin-startMs)/1000;
      seconds = Math.max(0,Math.min(left,stopSeconds+seconds-elapsed));
      last = seconds>=left;
    }
    const endMs = origin + Math.round(seconds*1000);
    result.starts.push(startMs);
    result.stints.push({...e,id:stint.id,startMs,endMs,laps,seconds:(endMs-startMs)/1000,stopSeconds});
    if (last) break;
    startMs = endMs;
  }
  return result;
}
