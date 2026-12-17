import React,{useEffect,useState} from 'react';
import {fairShare} from '@stintview/planner';
import {editableStints,previewLive} from '../../planner/src/endurance/replan';
import type {Actor,Action,Command,LiveChange,Reply,Snapshot} from '../../protocol/src/cloud';
import {RequestCard} from './RequestCard';
import {Timeline} from './Timeline';
import type {Translate} from './words';

export type LiveProps={
  snapshot:Snapshot; actor:Pick<Actor,'memberId'|'role'|'teamId'>;
  people:{id:string;name:string}[];assigned:string[];fairShare:boolean;t:Translate;
  send:(command:Command)=>Promise<Reply>;
};
export const clock=(ms?:number)=>ms===undefined?'—':new Date(ms).toLocaleString(document.documentElement.lang||'de',
  {month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
export function command(s:Snapshot,action:Action):Command{
  return {key:s.key,baseVersion:s.version,inputRevision:s.inputRevision,action,commandId:crypto.randomUUID()};
}
export const allowed=(p:LiveProps)=>p.actor.role==='chief'||p.assigned.includes(p.actor.memberId);
const revision=(s:Snapshot)=>[s.version,s.inputRevision,s.forecastRevision].join('/');
export function LivePlan(props:LiveProps){
  const {snapshot:s,actor,t,people,assigned,send}=props;
  const [basis,hold]=useState('');
  const [history,save]=useState<LiveChange[][]>([]);
  const [busy,wait]=useState(false);
  const [expired,expire]=useState<string[]>([]);
  useEffect(()=>{
    const timers=s.requests?.map(r=>setTimeout(()=>expire(ids=>[...ids,r.id]),Math.max(0,r.expires-s.serverMs)));
    return ()=>timers?.forEach(clearTimeout);
  },[s.requests,s.serverMs]);
  const requests=s.requests?.filter(r=>!expired.includes(r.id));
  const r=s.race;
  if(!r)return null;
  const changes=history.at(-1)??[];
  const dirty=changes.length>0;
  const stale=dirty&&basis!==revision(s);
  const action={type:'replan' as const,forecastRevision:s.forecastRevision,changes};
  const next=dirty?previewLive(s,action):s;
  const valid=!('error' in next);
  const view=valid?next:s;
  const rows=view.forecast.stints??[];
  const current=rows[r.index];
  const display=(id:string)=>people.find(p=>p.id===id)?.name||s.formerNames?.[id]||id;
  const ids=new Set([...assigned,...s.plan.stints.flatMap(row=>[row.driverId,row.spotterId])]);
  const name=(id:string|null)=>{
    if(!id)return t('open');
    const text=display(id);
    return [...ids].some(other=>other&&other!==id&&display(other)===text)?text+' ['+id+']':text;
  };
  const label=(v:Snapshot,i:number,precise=false)=>{
    const row=v.plan.stints[i]!,f=v.forecast.stints?.[i];
    if(!f)return '—';
    const time=(ms:number)=>precise?new Date(ms).toISOString():clock(ms);
    const duration=precise?' · '+Number(((row.to-row.from)/60000).toFixed(5))+' '+t('minutesShort'):'';
    return time(f.startMs)+' – '+time(f.endMs)+duration+' · '+name(row.driverId)+' / '+name(row.spotterId);
  };
  const diffs=s.plan.stints.flatMap((row,i)=>{
    const next=view.plan.stints[i]!,before=s.forecast.stints?.[i],after=rows[i];
    const timed=before?.startMs!==after?.startMs||before?.endMs!==after?.endMs||row.to-row.from!==next.to-next.from;
    if(!timed&&row.driverId===next.driverId&&row.spotterId===next.spotterId)return [];
    return [<p key={row.id}>#{i+1} · {label(s,i,timed)} → {label(view,i,timed)}</p>];
  });
  const blocked=s.requests?.some(request=>{
    const i=view.plan.stints.findIndex(row=>row.id===request.stintId);
    return rows[i]?.startMs===request.start&&rows[i]?.endMs===request.end&&
      view.plan.stints[i]?.[request.role==='driver'?'driverId':'spotterId']===request.memberId&&
      (!request.accepted||expired.includes(request.id));
  });
  const mine=view.plan.stints.findIndex((v,i)=>i>=r.index&&[v.driverId,v.spotterId].includes(actor.memberId));
  const arrival=rows[mine]?.startMs;
  const editable=allowed(props)&&s.live;
  const drivers=s.settings?.registered;
  const remaining=rows.slice(r.index+1);
  const total=r.scored!==undefined&&remaining.every(v=>v.laps)&&current?.laps?
    r.scored+remaining.reduce((n,f)=>n+f.laps,0)+Math.round(current.laps*Math.max(0,Math.min(1,
      (current.endMs-s.serverMs)/Math.max(1,current.endMs-current.startMs)))):undefined;
  function change(c:LiveChange){
    hold(revision(s));
    const base=s.plan.stints.find(row=>row.id===c.id)!;
    const patch={...changes.find(d=>d.id===c.id),...c};
    for(const role of ['driverId','spotterId'] as const)if(patch[role]===base[role])delete patch[role];
    if(patch.minutes!==undefined&&Math.round(patch.minutes*60000)===base.to-base.from)delete patch.minutes;
    const pending=changes.filter(d=>d.id!==c.id);
    if(Object.keys(patch).length>1)pending.push(patch);
    save([...history,pending]);
  }
  return <section>
    <h3>{t(r.finished?'finished':'live')} · {s.key.carEntryId==='first'?t('first'):s.key.carEntryId} · {t('stint')} {r.index+1} / {rows.length}</h3>
    {current&&<p>{label(s,r.index)}</p>}
    {s.live&&<>
      <progress max={Math.max(1,r.finishMs-(r.startMs??rows[0]?.startMs??0))}
        value={Math.max(0,s.serverMs-(r.startMs??rows[0]?.startMs??0))}/>
      <p>{t('arrive')} · {clock(arrival===undefined?undefined:arrival-1200000)} · {t('box')} · {clock(r.announcement??current?.endMs)}</p>
      <p>{t('liveIssues')} · {r.conflicts?.map(id=>'#'+(s.plan.stints.findIndex(v=>v.id===id)+1)).join(', ')||'—'}
        {' · '}{t('gap')} {Math.ceil((view.race?.gapMs??0)/60000)}</p>
      {props.fairShare&&<p>{t('estimateShare')} · {drivers?.length&&total!==undefined?fairShare(total,drivers.length):t('unknown-laps')}</p>}
    </>}
    <fieldset disabled={busy}>
      {editable&&requests?.map(request=><RequestCard key={request.id} request={request}
        number={s.plan.stints.findIndex(row=>row.id===request.stintId)+1}
        name={name(request.memberId)} clock={clock} t={t}
        respond={request.memberId!==actor.memberId?undefined:async accepted=>{
          wait(true);
          try{await send(command(s,{type:'answer',requestId:request.id,accepted}))}finally{wait(false)}
        }}/>)}
      <Timeline t={t} people={people.filter(p=>assigned.includes(p.id)).map(p=>({...p,name:name(p.id)}))} plan={view.plan}
        lockedUntil={editable&&!stale&&valid?current?.startMs??Infinity:Infinity}
        forecast={{starts:view.forecast.starts,stopsCharged:r.index,stints:rows.map(f=>({...f,source:'live',fuelSource:'live',
          pace:null,litresPerLap:null,seconds:(f.endMs-f.startMs)/1000,stopSeconds:f.stopSeconds??0}))}}
        onChange={plan=>plan.stints.forEach(({id,driverId,spotterId},i)=>{
          const old=view.plan.stints[i]!;
          if(old.driverId!==driverId||old.spotterId!==spotterId)change({id,
            ...(old.driverId!==driverId?{driverId}:{}),...(old.spotterId!==spotterId?{spotterId}:{})});
        })}/>
      {editable&&editableStints(s).map(n=>{
        const old=s.plan.stints[n-1]!;
        return <label key={old.id}>#{n} · {t('minutesShort')}
          <input type="number" disabled={stale} min={1} max={1440} step="any"
            value={changes.find(c=>c.id===old.id)?.minutes??Number(((old.to-old.from)/60000).toFixed(2))}
            onChange={e=>change({id:old.id,minutes:Number(e.target.value)})}/></label>;
      })}
      {dirty&&<>
        {diffs}
        {!valid&&<p role="alert">{t('error')}</p>}
        {stale&&<p role="alert">{t('conflict')} <button disabled={!valid} onClick={()=>hold(revision(s))}>{t('reviewLive')}</button></p>}
        <button onClick={()=>save(history.slice(0,-1))}>{t('undo')}</button>
        <button disabled={stale||!valid||!editable||!diffs.length} onClick={async()=>{
          wait(true);
          try{await send(command(s,{...action,type:'ask'}))}finally{wait(false)}
        }}>{t('askEarly')}</button>
        <button onClick={()=>save([])}>{t('discard')}</button>
        <button disabled={blocked||stale||!valid||!editable||!diffs.length} onClick={async()=>{
          wait(true);
          try{if(!('error' in await send(command(s,action))))save([])}finally{wait(false)}
        }}>{t('applyLive')}</button>
      </>}
    </fieldset>
  </section>;
}
