import {localChoices,type Interval,type EntryKey,type CatalogRow} from '@stintview/planner';
import type {Reply,Snapshot} from '../../../packages/protocol/src/cloud';

export type Session={userId:string;pushKey?:string;csrf:string;admin:boolean};
export type Team={teamId:string;name:string};
export type Published=CatalogRow & {slotId:string;eventId:string};
export type Race={key:EntryKey;race:Published;correction:Published|null};
export type Limits={maxDrive:number;maxActive:number};
export type Registration=Limits & {memberId:string;slotId:string;carEntryId:string|null;windows:Interval[];spotterOnly:boolean};
export type Roster={
  memberId:string;role:'chief'|'member';profile:Limits & {displayName:string};
  members:{memberId:string;displayName:string}[];registrations:Registration[];
};

export class HttpError extends Error{
  constructor(readonly status:number,readonly body?:unknown){super(String(status))}
}
/** Commands answer refusals with a typed reply (403, 409, 422), so the panel can name the reason. */
export function replyOf(e:unknown):Exclude<Reply,Snapshot>|undefined{
  if(!(e instanceof HttpError)||![403,409,422].includes(e.status))return;
  const body=e.body as {error?:unknown}|undefined;
  return body&&typeof body==='object'&&typeof body.error==='string'?body as Exclude<Reply,Snapshot>:undefined;
}
export async function request<T=void>(path:string,body?:unknown):Promise<T>{
  const init:RequestInit={cache:'no-store'};
  if(body!==undefined){
    const {csrf}=await request<Session>('/session');
    init.method='POST';
    init.headers={'content-type':'application/json','x-csrf-token':csrf};
    init.body=JSON.stringify(body);
  }
  const res=await fetch('/api/v1'+path,init);
  if(!res.ok)throw new HttpError(res.status,await res.json().catch(()=>undefined));
  return res.status===204?undefined as T:res.json();
}
export const snapshot=(key:EntryKey)=>request<import('./sync').Snapshot>(
  teamPath(key.teamId)+'/snapshot?'+new URLSearchParams({...key}));
export const loadCalendar=()=>request<Published[]>('/catalog');
export const teamPath=(id:string)=>'/teams/'+encodeURIComponent(id);
export const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
export function stamp(ms:number){
  const local=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(ms).replace(' ','T');
  return localChoices(local,zone).find(s=>Date.parse(s)===Math.floor(ms/60000)*60000)!;
}
export function saveWindows(key:EntryKey,windows:Interval[],maxDrive:number,maxActive:number,spotterOnly=false){
  return request(teamPath(key.teamId)+'/roster',{type:'register',slotId:key.slotId,
    windows:windows.map(w=>w.map(stamp)),zone,maxDrive,maxActive,spotterOnly});
}
