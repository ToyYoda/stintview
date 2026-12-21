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
  plan:Plan;lockedPlan?:Plan;forecast:Forecast;people:{id:string;name:string}[];lockedUntil:number;
  /** Whether a person can serve this stint. Unknown persons and tools without windows leave it out. */
  available?:(memberId:string,index:number)=>boolean;
  t:(key:Role|'away'|'lapsShort'|'open'|'stint'|'minutesShort'|'laps')=>string;onChange:(plan:Plan)=>void;
};
export function Timeline({plan,lockedPlan,forecast,people,lockedUntil,t,onChange,available}:TimelineProps){
  const [selected,select]=useState<{id:string;person:string|null}>();
  function editable(id:string,role:Role,person:string|null){
    if(!lockedPlan)return true;
    const s=lockedPlan.stints.find(row=>row.id===id);
    return !!s&&(role==='driver'?s.driverId===null&&s.spotterId!==person:s.spotterId===null&&s.driverId!==person);
  }
  const unit=Math.max(...forecast.stints.map(s=>s.seconds),1);
  const rows=[...people,{id:null,name:t('open')}];
  const lang=document.documentElement.lang||'de';
  const time=(ms:number)=>new Date(ms).toLocaleTimeString(lang,{hour:'2-digit',minute:'2-digit'});
  const day=(ms:number)=>new Date(ms).toLocaleDateString(lang,{day:'2-digit',month:'2-digit'});
  const clock=(ms:number)=>new Date(ms).toLocaleString(document.documentElement.lang||'de',
    {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  return <>
    <div className="sv-axis">
      <div className="sv-names"><strong>{t('stint')}</strong>{rows.map(p=><span key={p.id??''}>{p.name}</span>)}</div>
      {forecast.stints.map((s,i)=>{
        const stint=plan.stints[i]!;
        const locked=s.startMs<=lockedUntil||!!lockedPlan&&!lockedPlan.stints.some(row=>
          row.id===s.id&&(row.driverId===null||row.spotterId===null));
        return <div key={s.id} style={{flexGrow:widthRatio(s.seconds,unit)}}>
          <strong title={clock(s.startMs)+' – '+clock(s.endMs)+' · '+(s.laps||'—')+' '+t('laps')}>
            #{i+1}<br/>{!i||day(s.startMs)!==day(forecast.stints[i-1]!.startMs)?day(s.startMs):'\u00a0'}<br/>
            {time(s.startMs)}<br/>{Math.round(s.seconds/60)} {t('minutesShort')}<br/>{s.laps||'—'} {t('lapsShort')}</strong>
          {rows.map(p=>{
            const role=p.id!==null&&p.id===stint.driverId?'driver':p.id!==null&&p.id===stint.spotterId?'spotter':null;
            const away=p.id!==null&&!!available&&!available(p.id,i);
            return <button type="button" key={p.id??''} className={[role,away&&'away'].filter(Boolean).join(' ')} disabled={locked}
              aria-label={t('stint')+' '+(i+1)+' · '+p.name+(role?' · '+t(role):'')}
              title={away?t('away'):undefined}
              onClick={()=>select({id:s.id,person:p.id})}
              draggable={!locked&&!!role}
              onDragStart={e=>e.dataTransfer.setData('text/plain',JSON.stringify([s.id,role]))}
              onDragOver={e=>{if(!locked)e.preventDefault()}}
              onDrop={e=>{
                e.preventDefault();
                if(!locked&&!e.currentTarget.matches(':disabled'))for(const r of ['driver','spotter'] as const)
                  if(editable(s.id,r,p.id)&&e.dataTransfer.getData('text/plain')===JSON.stringify([s.id,r]))onChange(assignRole(plan,s.id,r,p.id));
              }}>{role?t(role)[0]:p.id===null&&(!stint.driverId||!stint.spotterId)?'!':'·'}</button>;
          })}
        </div>;
      })}
    </div>
    {selected&&forecast.stints.some(s=>s.id===selected.id&&s.startMs>lockedUntil)&&<div className="row">
      {t('stint')} {plan.stints.findIndex(s=>s.id===selected.id)+1} · {rows.find(p=>p.id===selected.person)?.name}
      {(['driver','spotter'] as const).map(role=><button key={role} disabled={!editable(selected.id,role,selected.person)} onClick={()=>{
        onChange(assignRole(plan,selected.id,role,selected.person));select(undefined);
      }}>{t(role)}</button>)}
    </div>}
  </>;
}
