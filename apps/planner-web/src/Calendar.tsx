import {Inbox} from './Inbox';
import {saveView,clearView} from './offline';
import React,{useState,useEffect,useRef} from 'react';
import {dispatch,watch,type Snapshot} from './sync';
import {snapshot,loadCalendar,request,teamPath,type Published,type Race,type Roster} from './api';
import {Availability,LimitFields} from './Availability';
import type {Translate} from './i18n';

import {LivePage} from './LivePage';
import {PlanPage} from './PlanPage';
import type {Training} from '@stintview/planner';

type Data={training:Training[];checked:number;snapshots:Snapshot[];catalog:Published[];races:Race[];roster:Roster};
const describe=(race:Published)=>new Date(race.startMs).toLocaleString(document.documentElement.lang||'de',
  {dateStyle:'medium',timeStyle:'long'})+' · '+race.seriesId+' · '+race.layout;

export function Calendar({teamId,t,admin=false,onExpired,userId,pushKey}:{teamId:string;userId?:string;pushKey?:string;t:Translate;admin?:boolean;onExpired:()=>void}){
  const base=teamPath(teamId);
  const [data,setData]=useState<Data>();
  const [selected,select]=useState('');
  const [status,setMessage]=useState<''|'error'|'saved'|'conflict'>('');
  const message=status&&t(status);
  const [busy,setBusy]=useState(false);
  const [link,setLink]=useState('');
  const [offline,setOffline]=useState(!navigator.onLine);
  const [now,tick]=useState(Date.now);
  const [mail,ring]=useState(0);
  const generation=useRef(0);
  const latest=useRef<Data>();
  latest.current=data;
  function stale(){
    ++generation.current;
    setOffline(true);
  }
  async function load(){
    const token=++generation.current;
    const [catalog,races]=await Promise.all([loadCalendar(),request<Race[]>(base+'/races')]);
    const snapshots=await Promise.all(races.map(r=>snapshot(r.key)));
    const roster=await request<Roster>(base+'/roster');
    const training=await request<Training[]>(base+'/training');
    if(token!==generation.current)return;
    show({training,catalog,races,roster,snapshots,checked:Date.now()});
    ring(n=>n+1);
  }
  function show(next:Data){
    const {roster,races,snapshots}=next;
    if(userId){
      const name=(id:string|null)=>roster.members.find(m=>m.memberId===id)?.displayName||id||'';
      saveView(userId,snapshots.map((s,i)=>({
        car:s.key.carEntryId,race:races[i]!.race.seriesId+' · '+races[i]!.race.layout,version:s.version,
        stints:s.plan.stints.map((row,j)=>({start:s.forecast.starts[j]??row.from,driver:name(row.driverId),spotter:name(row.spotterId)}))
      })),teamId);
    }
    latest.current=next;
    setData(next);
    setOffline(!navigator.onLine);
  }
  // Takes one newer plan without loading the rest. Changed registrations need the roster too.
  function apply(s:Snapshot){
    const old=latest.current;
    const i=old?.snapshots.findIndex(v=>JSON.stringify(v.key)===JSON.stringify(s.key))??-1;
    if(!old||i<0||old.snapshots[i]!.inputRevision!==s.inputRevision)return load();
    if(s.seq<old.snapshots[i]!.seq)return Promise.resolve();
    ++generation.current;
    show({...old,checked:Date.now(),snapshots:old.snapshots.map((v,j)=>i===j?s:v)});
    return Promise.resolve();
  }
  function failed(error:unknown){
    if(error instanceof Error&&error.message==='403'){clearView();setData(undefined);setMessage('error')}
    else if(error instanceof Error&&error.message==='401')onExpired();
    else if(error instanceof Error&&error.message==='409'){
      setMessage('conflict');
      load().catch(stale);
    }else{
      if(error instanceof TypeError||error instanceof Error&&/^5\d\d$/.test(error.message))stale();
      setMessage('error');
    }
  }
  useEffect(()=>{
    const refresh=()=>load().catch(error=>{
      stale();
      failed(error);
    });
    refresh();
    const stop=watch(teamId,refresh,stale,h=>{
      if('inbox' in h){ring(n=>n+1);return}
      if(!('key' in h)){refresh();return}
      const known=latest.current?.snapshots.find(v=>JSON.stringify(v.key)===JSON.stringify(h.key));
      if(!known){refresh();return}
      if(known.seq<h.seq)snapshot(h.key).then(apply).catch(error=>{stale();failed(error)});
    });
    const timer=setInterval(()=>tick(Date.now()),15000);
    return ()=>{++generation.current;stop();clearInterval(timer)};
  },[base]);
  async function run(fn:()=>Promise<void>){
    setBusy(true);
    setMessage('');
    try{await fn();await load();setMessage('saved')}
    catch(error){failed(error)}
    finally{setBusy(false)}
  }
  if(!data)return <p>{message||t('loading')}</p>;
  const {catalog,races,roster}=data;
  const chief=roster.role==='chief';
  const slots=new Map<string,Published>();
  for(const entry of races)slots.set(entry.key.slotId,entry.race);
  const slotId=selected&&slots.has(selected)?selected:races[0]?.key.slotId;
  const upcoming=catalog.filter(r=>r.startMs+r.durationSec*1000>now);
  const grouped=new Map<string,Published[]>();
  for(const r of upcoming)grouped.set(r.eventId,[...grouped.get(r.eventId)??[],r]);
  const events=[...grouped.values()];
  const when=(ms:number)=>new Date(ms).toLocaleString(document.documentElement.lang||'de',
    {weekday:'short',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short'});
  const race=slotId&&slots.get(slotId);
  const cars=races.filter(r=>r.key.slotId===slotId);
  const entry=cars[0];
  const registrations=roster.registrations.filter(r=>r.slotId===slotId);
  const mine=registrations.find(r=>r.memberId===roster.memberId);
  const carName=(id:string)=>id==='first'?t('first'):id;
  const current=(car:Race)=>data.snapshots[races.indexOf(car)]!;
  return <fieldset disabled={busy||offline}>
    {offline&&<p role="alert">{t('offline')} {Math.max(0,Math.floor((now-data.checked)/60000))} {t('minutes')}</p>}
    <details>
      <summary>{t('team')} · {roster.profile.displayName||t('name')}</summary>
      <form onSubmit={e=>{
        e.preventDefault();
        const d=new FormData(e.currentTarget);
        run(()=>request(base+'/roster',{type:'profile',displayName:d.get('name'),
          maxDrive:Number(d.get('maxDrive')),maxActive:Number(d.get('maxActive'))}));
      }}>
        <label>{t('name')}<input name="name" required maxLength={80} defaultValue={roster.profile.displayName}/></label>
        <LimitFields t={t} value={roster.profile}/>
        <button>{t('profile')}</button>
      </form>
      {admin&&chief&&<>
        <button onClick={()=>run(async()=>setLink((await request<{url:string}>(base+'/invite',{})).url))}>{t('invite')}</button>
        {link&&<input readOnly value={link} onFocus={e=>e.target.select()}/>}
        {roster.members.filter(m=>m.memberId!==roster.memberId).map(m=>
          <div className="row" key={m.memberId}>{m.displayName||m.memberId}
            <button onClick={()=>confirm(t('confirm'))&&run(async()=>{await request(base+'/revoke',{memberId:m.memberId});setLink('')})}>{t('ban')}</button>
            <button onClick={()=>confirm(t('confirmTransfer'))&&run(()=>request(base+'/transfer',{memberId:m.memberId}))}>{t('transfer')}</button>
          </div>)}
      </>}
    </details>
    {userId&&<Inbox teamId={teamId} pushKey={pushKey} t={t} select={select} checked={mail}
      names={new Map(roster.members.map(m=>[m.memberId,m.displayName]))}/>}
    <details open={!races.length}>
      <summary>{t('races')} · {events.length}</summary>
      {!events.length&&<p>{t('noRaces')}</p>}
      {events.map(starts=><section key={starts[0]!.eventId}>
        <h2>{starts[0]!.seriesId} · {starts[0]!.layout}</h2>
        {starts[0]!.durationSec/3600} h · {starts[0]!.classes.join(' / ')} · {starts[0]!.season}
        {starts.map(r=><div className="start" key={r.slotId}>
          <span>{when(r.startMs)}</span>
          {slots.has(r.slotId)?<><b>{t('inPlan')}</b><button onClick={()=>{select(r.slotId);setMessage('');
            document.getElementById('calendar')?.scrollIntoView()}}>{t('show')}</button></>:
            chief&&<button className="primary" onClick={()=>run(async()=>{await request(base+'/races',{slotId:r.slotId});select(r.slotId)})}>{t('copy')}</button>}
        </div>)}
      </section>)}
    </details>
    <h1 id="calendar">{t('calendar')}</h1>
    {!race?<p>{t('empty')}</p>:<>
      <label>{t('slot')}
        <select value={slotId} onChange={e=>{select(e.target.value);setMessage('')}}>
          {[...slots.values()].sort((a,b)=>a.startMs-b.startMs).map(r=>
            <option key={r.slotId} value={r.slotId}>{describe(r)} {r.slot}</option>)}
        </select>
      </label>
      <section>
        <h2>{race.seriesId} · {race.layout}</h2>
        {describe(race)} · {race.durationSec/3600} h · {race.classes.join(' / ')}
        {entry?.correction&&<details><summary>{t('changed')}</summary><pre>{JSON.stringify(entry.correction,null,2)}</pre></details>}
        {chief&&entry&&(
          <form className="row" onSubmit={e=>{
            e.preventDefault();
            const carEntryId=new FormData(e.currentTarget).get('car');
            run(()=>request(base+'/races',{slotId,carEntryId}));
          }}>
            <label>{t('car')}<input name="car" required maxLength={256}/></label>
            <button>{t('addCar')}</button>
          </form>)}
      </section>
      {entry&&<>
        <div className="pair"><Availability key={JSON.stringify([slotId,mine??roster.profile])} t={t} entry={entry} profile={roster.profile}
          registration={mine} run={run}/>
        <section><h2>{t('roster')} · {cars.map(c=>carName(c.key.carEntryId)+' · '+t('version')+' '+current(c).version).join(' / ')}</h2>
          {registrations.map(r=><div key={r.memberId} className="row">
            <strong>{roster.members.find(m=>m.memberId===r.memberId)?.displayName||r.memberId}</strong>
            {r.spotterOnly&&t('spot')}
            {!r.windows.length&&'—'}
            {r.carEntryId?carName(r.carEntryId):t('open')}
            {chief&&cars.filter(c=>c.key.carEntryId!==r.carEntryId).map(c=>
              <button key={c.key.carEntryId} onClick={()=>run(async()=>{await dispatch(current(c),{type:'assign',memberId:r.memberId})})}>{t('assign')} · {carName(c.key.carEntryId)}</button>)}
          </div>)}
        </section></div>
        <p role="status">{message}</p>
        {cars.map(c=><React.Fragment key={JSON.stringify(c.key)}>
          <LivePage s={current(c)} roster={roster} entry={c} t={t} reload={load} apply={apply}/>
          {!current(c).race&&<PlanPage key={JSON.stringify([c.key.teamId,c.key.eventId,c.key.slotId,c.key.carEntryId])}
          t={t} current={current(c)} snapshots={data.snapshots} entry={c} training={data.training} roster={roster} run={run}/>}
        </React.Fragment>)}
      </>}
    </>}
    {!entry&&<p role="status">{message}</p>}
  </fieldset>;
}
