import React,{useState} from 'react';
import {localChoices,type Interval} from '@stintview/planner';
import {stamp,zone,saveWindows,type Limits,type Race,type Registration} from './api';
import type {Translate} from './i18n';

export function LimitFields({t,value}:{t:Translate;value:Limits}){
  return <div className="row">{(['maxDrive','maxActive'] as const).map(field=>
    <label key={field}>{t(field==='maxDrive'?'drive':'active')}
      <input type="number" min="1" required name={field} defaultValue={value[field]}/>
    </label>)}</div>;
}

export function Moment({t,label,value,set,timezone=zone}:{
  t:Translate;label:string;value:string;set:(v:string)=>void;timezone?:string
}){
  const choices=localChoices(value.slice(0,16),timezone);
  return <label>{label}
    <input required type="datetime-local" value={value.slice(0,16)} onChange={e=>{
      const v=e.currentTarget.value;
      set(localChoices(v,timezone)[0]??v);
    }}/>
    {choices.length>1&&<select aria-label={label+' · '+t('offset')} value={value}
      onChange={e=>set(e.target.value)}>
      {choices.map(c=><option key={c} value={c}>UTC{c.slice(16)}</option>)}
    </select>}
  </label>;
}

export function Availability({t,entry,registration,profile,run}:{
  t:Translate;entry:Race;registration?:Registration;profile:Limits;run:(fn:()=>Promise<void>)=>void
}){
  const [rows,setRows]=useState(()=>registration?.windows.map(w=>w.map(stamp))??[]);
  const [invalid,setInvalid]=useState(false);
  const saved=registration?.windows.map(w=>w.map(stamp))??[];
  const unsaved=JSON.stringify(rows)!==JSON.stringify(saved);
  const spans=rows.map(([a,b])=>[Date.parse(a!),Date.parse(b!)] as const);
  const merged=spans.some(([a,b],i)=>spans.some(([c,d],j)=>i<j&&a<d&&c<b));
  const {startMs,durationSec}=entry.race;
  return <form onSubmit={e=>{
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const windows=rows.map(([a,b]):Interval=>[Date.parse(a!),Date.parse(b!)]);
    if(rows.some(row=>row.some(s=>!localChoices(s.slice(0,16),zone).includes(s)))||
      windows.some(([a,b])=>!(a<b)))return setInvalid(true);
    setInvalid(false);
    run(()=>saveWindows(entry.key,windows,Number(data.get('maxDrive')),Number(data.get('maxActive')),data.has('spot')));
  }}>
    <h2>{t('windows')}</h2>
    <p>{zone} · {t('none')}</p>
    {rows.map((row,i)=><div className="row window" key={i}>
      {row.map((v,j)=><Moment key={j} t={t} label={t(j?'until':'from')} value={v}
        set={s=>setRows(rows.map((r,k)=>k===i?r.map((x,l)=>l===j?s:x):r))}/>)}
      <button type="button" onClick={()=>setRows(rows.filter((_,k)=>k!==i))}>{t('remove')}</button>
    </div>)}
    <button type="button" onClick={()=>setRows([...rows,[stamp(startMs),stamp(startMs+durationSec*1000)]])}>{t('add')}</button>
    <LimitFields t={t} value={registration??profile}/>
    <label><input name="spot" type="checkbox" defaultChecked={registration?.spotterOnly}/>{t('spot')}</label>
    {merged&&<p>{t('merged')}</p>}
    {unsaved&&<p role="alert">{t('unsaved')}</p>}
    {invalid&&<p role="alert">{t('invalid')}</p>}
    <button className="primary">{t('save')}</button>
  </form>;
}
