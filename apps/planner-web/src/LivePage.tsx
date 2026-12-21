import React from 'react';
import {EndurancePanel} from '@stintview/planner-ui';
import type {Explanation,Reply,Snapshot} from '../../../packages/protocol/src/cloud';
import {replyOf,request,snapshot,teamPath,type Race,type Roster} from './api';
import type {Translate} from './i18n';
import type {Candidate,RaceInput} from '@stintview/planner';

// Alternatives may run a short search per candidate, so they leave the main thread.
const compare=(input:RaceInput,version:number)=>new Promise<Candidate[]>((resolve,reject)=>{
  const w=new Worker(new URL('./solver.worker.ts',import.meta.url),{type:'module'});
  w.onmessage=({data})=>{w.terminate();resolve(data)};
  w.onerror=e=>{w.terminate();reject(e)};
  w.postMessage({input,version});
});

export function LivePage({s,roster,entry,t,reload,apply}:{s:Snapshot;roster:Roster;entry:Race;t:Translate;reload:()=>Promise<void>;apply:(s:Snapshot)=>Promise<void>}){
  const {key}=s;
  return <>
    {!s.race&&s.canActivate&&<button onClick={()=>void reload().catch(()=>{})}>{t('refresh')}</button>}
    <EndurancePanel snapshot={s} actor={{memberId:roster.memberId,teamId:key.teamId,role:roster.role}}
      people={roster.members.map(m=>({id:m.memberId,name:m.displayName}))} t={t}
      availability={roster.registrations.filter(p=>p.slotId===key.slotId&&p.carEntryId===key.carEntryId)}
      assigned={roster.registrations.filter(p=>p.slotId===key.slotId&&p.carEntryId===key.carEntryId).map(p=>p.memberId)}
      fairShare={entry.race.rules?.fairShare===true} alternatives={compare}
      explain={candidates=>request<Explanation[]>(teamPath(key.teamId)+'/explain',
        {candidates,locale:document.documentElement.lang==='en'?'en':'de'})}
      send={async cmd=>{
        const take=(current:Snapshot)=>void apply(current).catch(()=>{});
        try{
          const reply=await request<Snapshot>(teamPath(key.teamId)+'/commands',cmd);
          take(reply);
          return reply;
        }catch(e){
          let reply:Reply|undefined=replyOf(e);
          if(!reply&&e instanceof Error&&e.message==='409')reply={error:'conflict',current:await snapshot(key)};
          if(reply&&'error' in reply&&reply.error==='conflict')take(reply.current);
          else void reload().catch(()=>{});
          if(reply)return reply;
          throw e;
        }
      }}/>
  </>;
}
