import {Inbox} from './Inbox';
import {saveView,clearView} from './offline';
import React,{useState,useEffect,useRef} from 'react';
import {dispatch,watch,type Snapshot} from './sync';
import {snapshot,loadCalendar,refusal,request,teamPath,type HttpError,type Published,type Race,type Roster} from './api';
import {Availability} from './Availability';
import {mobileWords as m,type Translate} from './i18n';

import {LivePage} from './LivePage';
import {Races} from './Races';
import {allowedCars,car as carInfo,trackKey} from './cars';
import {PlanPage} from './PlanPage';
import type {Training} from '@stintview/planner';

type Data={tracks:Map<string,number>;training:Training[];checked:number;snapshots:Snapshot[];catalog:Published[];races:Race[];roster:Roster};
const describe=(race:Published)=>new Date(race.startMs).toLocaleString(document.documentElement.lang||'de',
  {weekday:'short',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' · '+race.seriesId+' · '+race.layout;

/** The team page (its races, the available races, inbox, management) or, with a slot, the page of one start. */
export function Calendar({teamId,t,onExpired,userId,pushKey,slot,go}:{teamId:string;userId?:string;pushKey?:string;t:Translate;
  onExpired:()=>void;slot:string;go:(slot?:string)=>void}){
  const base=teamPath(teamId);
  const [data,setData]=useState<Data>();
  const select=(id:string)=>{if(id!==slot)go(id||undefined)};
  const [unread,setUnread]=useState(0);
  const [status,setMessage]=useState<''|'error'|'saved'|'conflict'|'otherTeam'>('');
  const [otherTeam,setOtherTeam]=useState('');
  const message=status&&t(status)+(status==='otherTeam'?' '+otherTeam:'');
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
    const list=await request<{name:string;trackId:number}[]>('/tracks').catch(()=>[]);
    const tracks=new Map(Array.isArray(list)?list.map(r=>[r.name,r.trackId]):[]);
    if(token!==generation.current)return;
    show({tracks,training,catalog,races,roster,snapshots,checked:Date.now()});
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
    else if(refusal(error)==='other-team'){
      setOtherTeam(String((error as HttpError).body&&((error as HttpError).body as {team?:unknown}).team||''));
      setMessage('otherTeam');
    }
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
  const carName=(c:Race)=>carInfo(c.model)?.name??(c.key.carEntryId==='first'?t('first'):c.key.carEntryId);
  const current=(car:Race)=>data.snapshots[races.indexOf(car)]!;
  const enteredIn=(id:string)=>roster.registrations.some(r=>r.slotId===id&&r.memberId===roster.memberId&&r.windows.length>0);
  const banner=offline&&<p role="alert">{t('offline')} {Math.max(0,Math.floor((now-data.checked)/60000))} {t('minutes')}</p>;
  const race=slot?slots.get(slot):undefined;
  if(!race){
    const ours=[...slots.values()].filter(r=>r.startMs+r.durationSec*1000>now).sort((a,b)=>a.startMs-b.startMs);
    return <fieldset disabled={busy||offline}>
      {banner}
      <section>
        <h2>{t('ourRaces')}</h2>
        {!ours.length&&<p>{t('noOurRaces')}</p>}
        {ours.map(r=><div className="start" key={r.slotId}>
          <span>{describe(r)} · {races.filter(c=>c.key.slotId===r.slotId).map(carName).join(' / ')}</span>
          <span className={enteredIn(r.slotId)?'badge on':'badge'}>{t(enteredIn(r.slotId)?'entered':'notEntered')}</span>
          <button className="primary" onClick={()=>go(r.slotId)}>{t(enteredIn(r.slotId)?'show':'joinPlan')}</button>
        </div>)}
      </section>
      <details className="block">
        <summary><h2>{t('available')}</h2></summary>
        <Races catalog={catalog} now={now} planned={new Set(slots.keys())} chief={chief} t={t}
          entered={new Set([...slots.keys()].filter(enteredIn))} open={id=>go(id)}
          take={(id,model)=>run(async()=>{await request(base+'/races',{slotId:id,model});go(id)})}/>
      </details>
      <details className="block">
        <summary><h2>{m('inbox')+(unread?' · '+unread:'')}</h2></summary>
        {userId&&<Inbox teamId={teamId} pushKey={pushKey} t={t} checked={mail} onUnread={setUnread}
          select={id=>go(id)} names={new Map(roster.members.map(x=>[x.memberId,x.displayName]))}/>}
      </details>
      {chief&&<details className="block">
        <summary><h2>{t('manage')}</h2></summary>
        <button onClick={()=>run(async()=>setLink((await request<{url:string}>(base+'/invite',{})).url))}>{t('invite')}</button>
        {link&&<input readOnly value={link} onFocus={e=>e.target.select()}/>}
        {roster.members.filter(x=>x.memberId!==roster.memberId).map(x=>
          <div className="row" key={x.memberId}>{x.displayName||x.memberId}
            <button onClick={()=>confirm(t('confirm'))&&run(async()=>{await request(base+'/revoke',{memberId:x.memberId});setLink('')})}>{t('ban')}</button>
            <button onClick={()=>confirm(t('confirmTransfer'))&&run(()=>request(base+'/transfer',{memberId:x.memberId}))}>{t('transfer')}</button>
          </div>)}
      </details>}
      <p role="status">{message}</p>
    </fieldset>;
  }
  const slotId=slot;
  const cars=races.filter(r=>r.key.slotId===slotId);
  const entry=cars[0];
  const registrations=roster.registrations.filter(r=>r.slotId===slotId);
  const mine=registrations.find(r=>r.memberId===roster.memberId);
  const choices=allowedCars(race.classes);
  const used=new Set(cars.map(c=>c.key.carEntryId));
  return <fieldset disabled={busy||offline}>
    {banner}
    <button onClick={()=>go()}>← {t('team')}</button>
    <section>
      <h2>{race.seriesId} · {race.layout}</h2>
      {describe(race)} · {race.durationSec/3600} h · {race.classes.join(' / ')}
      {entry?.correction&&<details><summary>{t('changed')}</summary><pre>{JSON.stringify(entry.correction,null,2)}</pre></details>}
      {cars.map(c=><div className="row" key={c.key.carEntryId}>
        {chief?<label>{c.key.carEntryId==='first'?t('first'):t('car')}
          <select value={c.model??''} onChange={e=>run(()=>request(base+'/races',{slotId,carEntryId:c.key.carEntryId,model:e.target.value}))}>
            {!c.model&&<option value="">{t('chooseCar')}</option>}
            {choices.map(x=><option key={x.path} value={x.path}>{x.cls} · {x.name}</option>)}
          </select></label>:<b>{carName(c)}</b>}
      </div>)}
      {chief&&entry&&<form className="row" onSubmit={e=>{
        e.preventDefault();
        const model=String(new FormData(e.currentTarget).get('model'));
        let id=model,n=1;
        while(used.has(id))id=model+'-'+(++n);
        run(()=>request(base+'/races',{slotId,carEntryId:id,model}));
      }}>
        <label>{t('car')}<select name="model" required defaultValue="">
          <option value="" disabled>{t('chooseCar')}</option>
          {choices.map(x=><option key={x.path} value={x.path}>{x.cls} · {x.name}</option>)}
        </select></label>
        <button>{t('addCar')}</button>
      </form>}
    </section>
    {entry&&<>
      <div className="pair"><Availability key={JSON.stringify([slotId,mine??roster.profile])} t={t} entry={entry} profile={roster.profile}
        registration={mine} run={run}/>
      <section><h2>{t('roster')} · {cars.map(c=>carName(c)+' · '+t('version')+' '+current(c).version).join(' / ')}</h2>
        {registrations.map(r=><div key={r.memberId} className="row">
          <strong>{roster.members.find(x=>x.memberId===r.memberId)?.displayName||r.memberId}</strong>
          {r.spotterOnly&&t('spot')}
          {!r.windows.length&&'—'}
          {r.carEntryId?carName(cars.find(c=>c.key.carEntryId===r.carEntryId)??cars[0]!):t('open')}
          {chief&&cars.filter(c=>c.key.carEntryId!==r.carEntryId).map(c=>
            <button key={c.key.carEntryId} onClick={()=>run(async()=>{await dispatch(current(c),{type:'assign',memberId:r.memberId})})}>{t('assign')} · {carName(c)}</button>)}
        </div>)}
      </section></div>
      <p role="status">{message}</p>
      {cars.map(c=><React.Fragment key={JSON.stringify(c.key)}>
        <LivePage s={current(c)} roster={roster} entry={c} t={t} reload={load} apply={apply}/>
        {!current(c).race&&<PlanPage key={JSON.stringify([c.key.teamId,c.key.eventId,c.key.slotId,c.key.carEntryId,c.model])}
        t={t} current={current(c)} snapshots={data.snapshots} entry={c} training={data.training} roster={roster} run={run} carName={carName(c)} trackId={data.tracks.get(trackKey(race.layout))??0}/>}
      </React.Fragment>)}
    </>}
  </fieldset>;
}
