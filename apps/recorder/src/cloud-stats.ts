import { lapStats, validLap, type LapRecord } from '@stintview/planner';

export function aggregates(laps:LapRecord[],since?:number) {
  if (!since || !Number.isSafeInteger(since) || since<0) return [];
  const groups = new Map<string,Map<number,LapRecord>>();
  for (const lap of laps) {
    if (!validLap(lap) || lap.wet || lap.session==='qualify' || lap.at<=since) continue;
    const key = lap.track+'/'+lap.car;
    const group = groups.get(key) ?? new Map<number,LapRecord>();
    group.set(lap.at,lap);
    groups.set(key,group);
  }
  return [...groups.values()].map(group=>{
    const recent = [...group.values()].sort((a,b)=>b.at-a.at).slice(0,100);
    const {track,car,at,src,trackName} = recent[0]!;
    const stats = lapStats(recent,track,car);
    return {track,...trackName?{trackName}:{},car,at,pace:stats.pace,litresPerLap:stats.fuel,samples:stats.laps,
      source:recent.every(l=>l.src===src) ? src : 'mixed'};
  });
}
