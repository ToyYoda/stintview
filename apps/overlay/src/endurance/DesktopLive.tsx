import {clock} from '../../../../packages/planner-ui/src/LivePlan';
import React,{useEffect,useRef,useState} from 'react';
import {EndurancePanel} from '../../../../packages/planner-ui/src/EndurancePanel';
import {words} from '../../../../packages/planner-ui/src/words';
import {readLive,sendLive,type LiveData} from './adapter';

// Every request counts towards the daily cloud quota of the whole team.
const OPEN_MS=15000,LIVE_MS=30000,RETRY_MS=10000,IDLE_MS=60000;
export function DesktopLive({lang}:{lang:'de'|'en'}){
  const [data,set]=useState<LiveData|null>();
  const [error,failed]=useState(false);
  // Strategy alternatives compute on this thread: only while the panel is open.
  const [open,setOpen]=useState(false);
  const shown=useRef(open);
  shown.current=open;
  const token=useRef(0);
  const t=words(lang);
  async function refresh(){
    const seq=++token.current;
    try{
      const latest=await readLive();
      if(seq===token.current){set(latest);failed(false)}
      return !latest?.snapshot.race?IDLE_MS:shown.current?OPEN_MS:LIVE_MS;
    }catch{
      if(seq===token.current)failed(true);
      return RETRY_MS;
    }
  }
  useEffect(()=>{
    let stopped=false,timer:number;
    async function poll(){
      const wait=await refresh();
      if(!stopped)timer=window.setTimeout(poll,wait);
    }
    void poll();
    return ()=>{stopped=true;token.current++;clearTimeout(timer)};
  },[]);
  if(!data)return null;
  const s=data.snapshot,r=s.race;
  if(!r)return null;
  const current=s.plan.stints[r.index],next=s.plan.stints[r.index+1];
  const name=(id?:string|null)=>id ? data.people.find(p=>p.id===id)?.name||id : t('open');
  const stop=r.stops.at(-1);
  return <section>
    {error&&<p role="alert">{t('staleLive')}</p>}
    <details onToggle={e=>setOpen(e.currentTarget.open)}>
      <summary>
        <strong>{t('live')} · {t('stint')} {r.index+1}/{s.plan.stints.length}</strong>
        <span>{t('driverMark')} · {name(r.driverId??current?.driverId)}　S · {name(current?.spotterId)}</span>
        <b>{stop && stop.exit===undefined ? t('boxEntry')+' '+clock(stop.at) :
          t('box')+' '+clock(r.announcement??s.forecast.stints?.[r.index]?.endMs)}</b>
        {next&&<span>→ {t('driverMark')} · {name(next.driverId)}　S · {name(next.spotterId)}</span>}
        {!!r.conflicts?.length&&<b>{t('liveIssues')} · {r.conflicts.length}</b>}
      </summary>
    <fieldset disabled={error} style={{border:0,minWidth:0,padding:0}}>
      <EndurancePanel key={JSON.stringify([data.snapshot.key,data.actor.memberId])}
        {...data} t={t} open={open} send={async cmd=>{
          if(error)return {error:'forbidden'};
          try{return await sendLive(cmd)}
          catch(e){failed(true);throw e}
          finally{void refresh()}
        }}/>
    </fieldset>
    </details>
  </section>;
}
