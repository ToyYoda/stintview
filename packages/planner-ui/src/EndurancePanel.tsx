import React,{useState} from 'react';
import {History} from './History';
import {allowed,clock,command,LivePlan,type LiveProps} from './LivePlan';
import type {Action,RaceEvent,Reply} from '../../protocol/src/cloud';

const pitLocations=new Map<string,string>();
export function EndurancePanel(props:LiveProps){
  const {snapshot:s,t,actor,people,fairShare}=props;
  const [error,setError]=useState<'conflict'|'error'>();
  const send:LiveProps['send']=async cmd=>{
    let result:Reply;
    try{result=await props.send(cmd)}catch{result={error:'invalid'}}
    setError('error' in result?result.error==='conflict'?'conflict':'error':undefined);
    return result;
  };
  const submit=async(a:Action)=>!('error' in await send(command(s,a)));
  const race=(event:RaceEvent)=>submit({type:'race',forecastRevision:s.forecastRevision,event});
  const r=s.race;
  const id=JSON.stringify(s.key);
  const sample=r?.binding?.session.sessionId===s.sample?.session.sessionId&&r?.binding?.session.carIdx===s.sample?.session.carIdx?s.sample:undefined;
  const inPit=r?.stops.at(-1)?.exit===undefined&&!!r?.stops.length;
  return <section className="sv-live">
    {error&&<p role="alert">{t(error)}</p>}
    {!r&&allowed(props)&&s.canActivate&&<>
      <button onClick={()=>submit({type:'bind',session:null})}>{t('manualStart')} · {s.key.carEntryId==='first'?t('first'):s.key.carEntryId}</button>
      {s.detected&&<button onClick={()=>submit({type:'bind',session:s.detected!})}>{t('bindRace')} · {s.detected.sessionId} · #{s.detected.carIdx}</button>}
    </>}
    {r&&<>
      <LivePlan {...props} send={send}/>
      {s.live&&allowed(props)&&<>
        {!inPit&&<form onSubmit={e=>{
          e.preventDefault();
          const data=new FormData(e.currentTarget);
          void race({type:'announce',at:0,position:Number(data.get('position')),pit:Number(data.get('pit')),
            pace:Number(data.get('pace')),lap:data.get('lap')==='2'?2:1});
        }}>
          <label>{t('positionFraction')}<input name="position" type="number" step="any" min={0} max={1} required defaultValue={sample?.position}/></label>
          <label>{t('pitFraction')}<input name="pit" defaultValue={pitLocations.get(id)} onChange={e=>pitLocations.set(id,e.target.value)} type="number" step="any" min={0} max={1} required/></label>
          <label>{t('pace')}<input name="pace" type="number" step="any" min={10} max={1800} required defaultValue={sample?.pace}/></label>
          <label>{t('box')}<select name="lap"><option value="1">{t('nextLap')}</option><option value="2">{t('secondLap')}</option></select></label>
          <button>{t('announcePit')}</button>
        </form>}
        {r.announcement&&<button onClick={()=>race({type:'cancel',at:0})}>{t('cancel')} · {clock(r.announcement)}</button>}
        <button onClick={()=>race({type:inPit?'exit':'entry',at:0})}>{t(inPit?'boxExit':'boxEntry')}</button>
        {r.stops.filter(v=>v.reason&&v.regular===undefined).map(v=><div key={v.id}>{clock(v.at)}
          <button onClick={()=>race({type:'confirm',at:0,stopId:v.id,regular:true})}>{t('regular')}</button>
          <button onClick={()=>race({type:'confirm',at:0,stopId:v.id,regular:false})}>{t('ignoreStop')}</button>
        </div>)}
        <button onClick={()=>{if(window.confirm(t('finishRace')+'?'))void race({type:'finish',at:0})}}>{t('finishRace')}</button>
      </>}
      {!r.binding&&<p>{t('manualDriver')}</p>}
      <History snapshot={s} me={actor.memberId} people={people} chief={actor.role==='chief'} fairShare={fairShare} t={t} send={submit}/>
    </>}
  </section>;
}
