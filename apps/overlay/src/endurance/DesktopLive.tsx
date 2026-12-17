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
    }catch{if(seq===token.current){failed(true)}}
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
  if(!data)return null;
  return <section>
    {error&&<p role="alert">{t('staleLive')}</p>}
    <fieldset disabled={error} style={{border:0,minWidth:0,padding:0}}>
      <EndurancePanel key={JSON.stringify([data.snapshot.key,data.actor.memberId])}
        {...data} t={t} send={async cmd=>{
          if(error)return {error:'forbidden'};
          try{return await sendLive(cmd)}
          catch(e){failed(true);throw e}
          finally{void refresh()}
        }}/>
    </fieldset>
  </section>;
}
