import React,{useEffect,useRef,useState} from 'react';
import {EndurancePanel} from '../../../../packages/planner-ui/src/EndurancePanel';
import {words} from '../../../../packages/planner-ui/src/words';
import {readLive,sendLive,type LiveData} from './adapter';

export function DesktopLive({lang}:{lang:'de'|'en'}){
  const [data,set]=useState<LiveData|null>();
  const [error,failed]=useState(false);
  const token=useRef(0);
  const t=words(lang);
  async function refresh(){
    const seq=++token.current;
    try{
      const latest=await readLive();
      if(seq===token.current){set(latest);failed(false)}
    }catch{if(seq===token.current){set(null);failed(true)}}
  }
  useEffect(()=>{
    let stopped=false,timer:number;
    async function poll(){
      await refresh();
      if(!stopped)timer=window.setTimeout(poll,10000);
    }
    void poll();
    return ()=>{stopped=true;token.current++;clearTimeout(timer)};
  },[]);
  if(error)return <p role="alert">{t('error')}</p>;
  if(!data)return null;
  const {roster,active}=data;
  return <section>
    {!active.length&&<p>{t('noLive')}</p>}
    {active.map(({snapshot:s,fairShare})=><EndurancePanel key={JSON.stringify([s.key,roster.memberId])}
      snapshot={s} t={t} fairShare={fairShare} actor={{memberId:roster.memberId,teamId:s.key.teamId,role:roster.role}}
      people={roster.members.map(m=>({id:m.memberId,name:m.displayName}))}
      assigned={roster.registrations.filter(p=>p.slotId===s.key.slotId&&p.carEntryId===s.key.carEntryId).map(p=>p.memberId)}
      send={async cmd=>{try{return await sendLive(cmd)}finally{void refresh()}}}/>)}
  </section>;
}
