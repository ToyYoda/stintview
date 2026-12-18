import React from 'react';
import {EndurancePanel} from '@stintview/planner-ui';
import type {Reply,Snapshot} from '../../../packages/protocol/src/cloud';
import {request,snapshot,teamPath,type Race,type Roster} from './api';
import type {Translate} from './i18n';

export function LivePage({s,roster,entry,t,reload}:{s:Snapshot;roster:Roster;entry:Race;t:Translate;reload:()=>Promise<void>}){
  const {key}=s;
  return <>
    {!s.race&&s.canActivate&&<button onClick={()=>void reload().catch(()=>{})}>{t('refresh')}</button>}
    <EndurancePanel snapshot={s} actor={{memberId:roster.memberId,teamId:key.teamId,role:roster.role}}
      people={roster.members.map(m=>({id:m.memberId,name:m.displayName}))} t={t}
      availability={roster.registrations.filter(p=>p.slotId===key.slotId&&p.carEntryId===key.carEntryId)}
      assigned={roster.registrations.filter(p=>p.slotId===key.slotId&&p.carEntryId===key.carEntryId).map(p=>p.memberId)}
      fairShare={entry.race.rules?.fairShare===true}
      send={async cmd=>{
        try{return await request<Reply>(teamPath(key.teamId)+'/commands',cmd)}
        catch(e){
          if(e instanceof Error&&e.message==='409')return {error:'conflict',current:await snapshot(key)};
          throw e;
        }
        finally{void reload().catch(()=>{})}
      }}/>
  </>;
}
