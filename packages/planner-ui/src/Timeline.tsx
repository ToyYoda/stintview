import React,{useState} from 'react';
import type {Forecast,Plan} from '@stintview/planner';
import './plan.css';

type Role='driver'|'spotter';
export const widthRatio=(seconds:number,unit:number)=>seconds/unit;
export function assignRole(plan:Plan,stintId:string,role:Role,memberId:string|null):Plan{
  const key=role==='driver'?'driverId':'spotterId';
  const other=role==='driver'?'spotterId':'driverId';
  return {stints:plan.stints.map(s=>s.id!==stintId?s:{...s,[key]:memberId,
    [other]:memberId!==null&&s[other]===memberId?s[key]:s[other]})};
}

export type TimelineProps={
  plan:Plan;forecast:Forecast;people:{id:string;name:string}[];lockedUntil:number;
  t:(key:Role|'open'|'stint'|'minutesShort'|'laps')=>string;onChange:(plan:Plan)=>void;
};
export function Timeline({plan,forecast,people,lockedUntil,t,onChange}:TimelineProps){
  const [selected,select]=useState<{id:string;person:string|null}>();
  const unit=Math.max(...forecast.stints.map(s=>s.seconds),1);
  const rows=[...people,{id:null,name:t('open')}];
  const clock=(ms:number)=>new Date(ms).toLocaleString(document.documentElement.lang||'de',
    {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  return <>
    <div className="sv-axis">
      <div className="sv-names"><strong>{t('stint')}</strong>{rows.map(p=><span key={p.id??''}>{p.name}</span>)}</div>
      {forecast.stints.map((s,i)=>{
        const stint=plan.stints[i]!;
        const locked=s.startMs<=lockedUntil;
        return <div key={s.id} style={{flex:'0 0 '+widthRatio(s.seconds,unit)*150+'px'}}>
          <strong title={clock(s.startMs)+' – '+clock(s.endMs)}>#{i+1} · {clock(s.startMs)}<br/>
            {Math.round(s.seconds/60)} {t('minutesShort')} · {s.laps||'—'} {t('laps')}</strong>
          {rows.map(p=>{
            const role=p.id!==null&&p.id===stint.driverId?'driver':p.id!==null&&p.id===stint.spotterId?'spotter':null;
            return <button type="button" key={p.id??''} className={role??''} disabled={locked}
              aria-label={t('stint')+' '+(i+1)+' · '+p.name+(role?' · '+t(role):'')}
              onClick={()=>select({id:s.id,person:p.id})}
              draggable={!locked&&!!role}
              onDragStart={e=>e.dataTransfer.setData('text/plain',JSON.stringify([s.id,role]))}
              onDragOver={e=>{if(!locked)e.preventDefault()}}
              onDrop={e=>{
                e.preventDefault();
                if(!locked&&!e.currentTarget.matches(':disabled'))for(const r of ['driver','spotter'] as const)
                  if(e.dataTransfer.getData('text/plain')===JSON.stringify([s.id,r]))onChange(assignRole(plan,s.id,r,p.id));
              }}>{role?t(role)[0]:p.id===null&&(!stint.driverId||!stint.spotterId)?'!':'·'}</button>;
          })}
        </div>;
      })}
    </div>
    {selected&&forecast.stints.some(s=>s.id===selected.id&&s.startMs>lockedUntil)&&<div className="row">
      {t('stint')} {plan.stints.findIndex(s=>s.id===selected.id)+1} · {rows.find(p=>p.id===selected.person)?.name}
      {(['driver','spotter'] as const).map(role=><button key={role} onClick={()=>{
        onChange(assignRole(plan,selected.id,role,selected.person));select(undefined);
      }}>{t(role)}</button>)}
    </div>}
  </>;
}
