import type { Interval } from '../types';

export function mergeWindows(input: readonly Interval[]): Interval[] {
  const result: Interval[] = [];
  for (const [from,to] of [...input].sort((a,b)=>a[0]-b[0])) {
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from >= to)
      throw new RangeError('window');
    const prev = result.at(-1);
    if (prev && from <= prev[1]) prev[1] = Math.max(prev[1],to);
    else result.push([from,to]);
  }
  return result;
}

export function covers(windows: Interval[], from:number, to:number): boolean {
  return from < to && mergeWindows(windows).some(([a,b])=>a<=from && b>=to);
}

// Pass actual or planned service blocks, never uncommitted availability.
export function conflicts(own: readonly Interval[], other: readonly Interval[]): boolean {
  const prep = 20*60_000;
  const busy = mergeWindows(other);
  return mergeWindows(own).some(([a,b])=>busy.some(([c,d])=>a-prep<d && c-prep<b));
}

function clock(zone:string) {
  if (!zone || typeof zone !== 'string') throw new RangeError('zone');
  return new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
}
const local = (fmt:Intl.DateTimeFormat,ms:number)=>fmt.format(ms).replace(' ','T');
const valid = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/;

export function localChoices(value:string, zone:string): string[] {
  const ms = Date.parse(value+'Z');
  if (!valid.test(value) || !Number.isFinite(ms)) return [];
  const fmt = clock(zone);
  const choices = new Set<string>();
  // Sample both sides of any daylight-saving transition and verify the round trip.
  for (const t of [ms-86400000,ms,ms+86400000]) {
    const offset = Date.parse(local(fmt,t)+'Z')-t;
    if (local(fmt,ms-offset)!==value) continue;
    const sign = offset<0 ? '-' : '+';
    choices.add(value+sign+new Date(Math.abs(offset)).toISOString().slice(11,16));
  }
  return [...choices].sort((a,b)=>Date.parse(a)-Date.parse(b));
}

export function parseWindow(value:unknown,zone:string): Interval {
  if (!Array.isArray(value) || value.length!==2) throw new RangeError('window');
  const fmt = clock(zone);
  const parse = (s:unknown)=>{
    if (typeof s!=='string' || !valid.test(s.slice(0,16)) || !/^[+-]\d\d:\d\d$/.test(s.slice(16))
      || local(fmt,Date.parse(s))!==s.slice(0,16)) throw new RangeError('timestamp');
    return Date.parse(s);
  };
  return mergeWindows([[parse(value[0]),parse(value[1])]])[0]!;
}

export interface ServiceBlock {
  key: import('./events').EntryKey;
  memberId:string;
  interval:Interval;
}

export function hasForeignDuty(candidate:ServiceBlock, booked:readonly ServiceBlock[]):boolean {
  const {key,memberId,interval} = candidate;
  const other = booked.filter(b=>b.memberId===memberId && b.key.teamId===key.teamId &&
    (b.key.eventId!==key.eventId || b.key.slotId!==key.slotId || b.key.carEntryId!==key.carEntryId));
  return conflicts([interval],other.map(b=>b.interval));
}
