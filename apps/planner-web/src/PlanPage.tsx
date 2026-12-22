import React,{useEffect,useRef,useState} from 'react';
import {Timeline} from '@stintview/planner-ui';
import {canServe,covered,dutyInterval,fillGaps,forecast,mergeWindows,planningInput,shareReport,validate,
  type Plan,type SolveResult,type Training,type Interval} from '@stintview/planner';
import type {Action,PlanSettings,Snapshot} from '../../../packages/protocol/src/cloud';
import type {Race,Roster} from './api';
import {dispatch} from './sync';
import {car as carInfo} from './cars';
import type {Translate} from './i18n';

const defaults:PlanSettings={track:0,car:0,usableLitres:100,reserve:0,manualMinutes:60,pitSeconds:75,drivers:[]};
type Props={t:Translate;entry:Race;current:Snapshot;snapshots:Snapshot[];training:Training[];roster:Roster;
  run:(fn:()=>Promise<void>)=>Promise<void>;carName:string;trackId:number};
/** A new plan starts from the chosen car: its iRacing CarID (for practice data and the live link) and its tank. */
const start=(entry:Race,track:number):PlanSettings=>{
  const info=carInfo(entry.model);
  return {...defaults,track,car:info?.id??0,usableLitres:info?.litres??defaults.usableLitres};
};
/** Track and car come from the race list and the chosen car; a plan saved before an ID was known takes it now. */
const known=(s:PlanSettings|undefined,entry:Race,track:number)=>s?{...s,track:s.track||track,car:s.car||carInfo(entry.model)?.id||0}:start(entry,track);
export function PlanPage(props:Props){
  const [basis,hold]=useState<Props>();
  const conflict=!!basis&&basis.current.version!==props.current.version;
  // A draft stays on its plan version. Changed availability applies at once: the draft is checked and
  // calculated with it, never with the windows from before.
  const used=conflict?basis:props;
  return <Editor {...used} key={used.current.version}
    hold={active=>hold(active?basis??props:undefined)} conflict={conflict}/>;
}

function Editor({t,entry,current,snapshots,training,roster,run,hold,conflict,carName,trackId=0}:Props&{
  hold:(active:boolean)=>void;conflict:boolean
}){
  const {key,race}=entry;
  const people=roster.registrations.filter(p=>p.slotId===key.slotId&&p.carEntryId===key.carEntryId);
  const mine=people.find(p=>p.memberId===roster.memberId);
  const edit=!!mine||roster.role==='chief';
  const locked=!edit||!!current.finalized&&!current.live;
  const name=(id:string)=>roster.members.find(m=>m.memberId===id)?.displayName||id;
  const [settings,setSettings]=useState(known(current.settings,entry,trackId));
  const [plan,setPlan]=useState<Plan>(current.plan);
  const [dirty,change]=useState(false);
  const [busy,computing]=useState(false);
  const [status,message]=useState<SolveResult['status']|'bestFound'|'error'>();
  const worker=useRef<Worker>();
  useEffect(()=>()=>worker.current?.terminate(),[]);
  const safe={...settings,drivers:settings.drivers.filter(d=>people.some(p=>p.memberId===d.memberId)),
    registered:settings.registered?.filter(id=>people.some(p=>p.memberId===id&&!p.spotterOnly))};
  if(!safe.registered?.length)delete safe.registered;
  const input=planningInput(race,people,dirty?training:current.training??training,safe);
  input.key=key;
  input.fixedDuties=snapshots.filter(s=>s!==current).flatMap(s=>s.plan.stints.flatMap((row,i)=>
    [row.driverId,row.spotterId].flatMap(memberId=>{
      const interval=memberId&&dutyInterval(s,i);
      return interval?[{memberId:memberId!,key:s.key,interval:interval as Interval}]:[];
    })));
  const invalid=settings.usableLitres<=settings.reserve||settings.reserve<0||settings.usableLitres>1000||
    settings.manualMinutes<1||settings.manualMinutes>1440||settings.pitSeconds<0||settings.pitSeconds>3600||
    settings.refuelRate!==undefined&&!(settings.refuelRate>=0.1&&settings.refuelRate<=100)||
    [settings.tyreSeconds,settings.inSeconds,settings.outSeconds].some(n=>n!==undefined&&!(n>=0&&n<=600))||
    [settings.track,settings.car].some(id=>!Number.isSafeInteger(id)||id<0)||
    safe.drivers.some(d=>d.pace!==undefined&&(d.pace<10||d.pace>1800)||
      d.litresPerLap!==undefined&&(d.litresPerLap<0.01||d.litresPerLap>1000));
  const preview=invalid?{stints:[]}:dirty?fillGaps(plan,input):plan;
  const f=forecast(preview,input);
  const share=shareReport(preview,input);
  const count=(n?:number|null)=>share?.uncertain?'—':n??'—';
  const hours=new Intl.NumberFormat(document.documentElement.lang||'de',{minimumFractionDigits:1,maximumFractionDigits:1});
  const issues=validate(preview,input).filter(v=>!current.live||!v.stintId||
    f.stints.some(s=>s.id===v.stintId&&s.startMs>current.serverMs));
  const warnings=issues.filter(v=>v.code==='unchecked'||v.code==='unknown-laps');
  const away=new Set(issues.flatMap(v=>v.code==='unavailable'?[v.stintId]:[])).size;
  const hard=issues.filter(v=>!warnings.includes(v));
  function update(p:Plan){hold(true);setPlan(p);change(true)}
  function configure(p:Partial<PlanSettings>){hold(true);setSettings({...safe,...p});change(true)}
  function stop(){worker.current?.terminate();computing(false)}
  function generate(){
    const w=worker.current=new Worker(new URL('./solver.worker.ts',import.meta.url),{type:'module'});
    hold(true);
    computing(true);
    message(undefined);
    w.onmessage=({data}:MessageEvent<SolveResult>)=>{
      stop();message(data.status==='timeout'&&data.complete?'bestFound':data.status);update(data.plan);
    };
    w.onerror=()=>{stop();if(!dirty)hold(false);message('error')};
    w.postMessage({input:{...input,participants:planningInput(race,people,training,safe).participants}});
  }
  function send(action:Action){
    run(async()=>{
      await dispatch(current,action);
      hold(false);
      change(false);
    });
  }
  const heading=current.live?'live':current.finalized?current.canActivate?'locked':'blocked':'draft';
  return <section>
    <h2>{carName} · {t(heading)} · {t('version')} {current.version}</h2>
    {conflict&&<p role="alert">{t('conflict')}</p>}
    <details>
      <summary>{t('params')}</summary>
      <fieldset disabled={locked||busy||current.live}>
        <p>{t('settingsHint')} {!current.settings&&entry.model&&t('tankHint')}</p>
        <p><b>{race.layout}</b> · {carName}</p>
        <div className="sv-settings">{(['usableLitres','reserve','manualMinutes','pitSeconds'] as const).map(k=>
          <label key={k}>{t(k)}<input type="number" min={0} step="any" value={settings[k]||''}
            onChange={e=>configure({[k]:Number(e.target.value)})}/></label>)}
        {(['refuelRate','tyreSeconds','inSeconds','outSeconds'] as const).map(k=>
          <label key={k}>{t(k)}<input type="number" min={0} step="any" value={settings[k]||''}
            onChange={e=>configure({[k]:Number(e.target.value)||undefined})}/></label>)}</div>
        <label><input type="checkbox" checked={settings.simultaneous===true}
          onChange={e=>configure({simultaneous:e.target.checked||undefined})}/>{t('simultaneous')}</label>
        <p>{t('serviceHint')}</p>
        {input.participants.map(p=><div key={p.memberId}>
          <h3>{name(p.memberId)}</h3>
          {p.training&&<p>{t('training')} · {p.training.samples} {t('laps')} · {p.training.pace} s · {p.training.litresPerLap??'—'} l</p>}
          {!p.spotterOnly&&<>
            <div className="sv-settings">{(['pace','litresPerLap'] as const).map(k=><label key={k}>{t(k)}
              <input type="number" min={0} step="any" value={p[k]??''} onChange={e=>{
                const driver=safe.drivers.find(d=>d.memberId===p.memberId)??{memberId:p.memberId};
                configure({drivers:[...safe.drivers.filter(d=>d!==driver),{...driver,[k]:Number(e.target.value)||undefined}]});
              }}/></label>)}</div>
            <label><input type="checkbox" checked={safe.registered?.includes(p.memberId)??false}
              onChange={e=>configure({registered:e.target.checked?[...safe.registered??[],p.memberId]:
                safe.registered?.filter(id=>id!==p.memberId)})}/>{t('registered')}</label>
          </>}
        </div>)}
      </fieldset>
    </details>
    {status&&<p role="status">{t(status)}</p>}
    {invalid&&<p role="alert">{t('invalid')}</p>}
    {!!f.stints.length&&<>
      {!locked&&<p>{t('hint')}</p>}
      {!!away&&<p role="alert">{away} {t('awayStints')}{!locked&&!current.live&&' '+t('awayFix')}</p>}
      <Timeline t={t} lockedPlan={current.live?current.plan:undefined} people={people.map(p=>({id:p.memberId,name:name(p.memberId)}))} plan={preview} forecast={f}
        available={(id,i)=>canServe(preview,f,i,id,people.find(p=>p.memberId===id)?.windows??[])}
        lockedUntil={locked||busy?Infinity:current.live?current.serverMs:-Infinity} onChange={update}/>
      {issues.map((v,i)=>{
        const s=f.stints.find(x=>x.id===v.stintId);
        return <div key={i} role="alert">{s&&'#'+(f.stints.indexOf(s)+1)+' · '+new Date(s.startMs).toLocaleString()+' · '}
          {v.memberId&&name(v.memberId)+' · '}{t(v.code)}</div>;
      })}
      {share?.provisional&&<p>{t('provisional')}</p>}
      <div className="row">{people.map(p=>{
        const d=share?.drivers.find(x=>x.memberId===p.memberId);
        const duties:Interval[]=input.fixedDuties!.filter(b=>b.memberId===p.memberId).map(b=>b.interval);
        for(const [i,s] of f.stints.entries()){
          const row=preview.stints[i]!;
          if(row.driverId===p.memberId||row.spotterId===p.memberId)duties.push([s.startMs,s.endMs]);
        }
        let end=race.startMs,rest=0;
        const finish=race.startMs+race.durationSec*1000;
        for(const [a,b] of mergeWindows(duties)){
          rest=Math.max(rest,Math.min(finish,a-1200000)-end);
          end=Math.max(end,b);
        }
        return <div key={p.memberId}><b>{name(p.memberId)}</b><br/>
          {t('rest')} {hours.format(Math.max(rest,finish-end)/3600000)} h
          {d&&<><br/>{t('minimum')} {count(share?.minimum)} · {t('planned')} {count(d.planned)} · {t('remaining')} {count(d.remaining)}</>}</div>;
      })}</div>
    </>}
    {edit&&<div className="row">
      {busy?<button onClick={()=>{stop();if(!dirty)hold(false)}}>{t('cancel')}</button>:locked?
        <button onClick={()=>send({type:'reopen'})}>{t('reopen')}</button>:<>
          {!current.live&&<button disabled={invalid} onClick={generate}>{t('generate')}</button>}
          {dirty?<><button onClick={()=>{hold(false);setSettings(known(current.settings,entry,trackId));setPlan(current.plan);change(false);message(undefined)}}>{t('discard')}</button>
            <button className="primary" disabled={conflict||!covered(preview,input)||hard.some(v=>!['open-driver','open-spotter','fair-share'].includes(v.code))}
              onClick={()=>send({type:'save',draft:{settings:current.live?settings:safe,stints:preview.stints}})}>{t('savePlan')}</button></>:
            <>
              {!current.live&&current.undo&&<button onClick={()=>send({type:'undo'})}>{t('undo')}</button>}
              {!current.live&&!!f.stints.length&&<button className="primary" disabled={!!hard.length||!covered(preview,input)}
                onClick={()=>{if(!warnings.length||confirm(t('accept')))send({type:'finalize',acceptWarnings:!!warnings.length})}}>{t('finalize')}</button>}
            </>}
        </>}
    </div>}
    {mine&&!conflict&&!!mine.windows.length&&<button onClick={()=>{if(confirm(t('confirmWithdraw')))send({type:'withdraw'})}}>{t('withdraw')}</button>}
  </section>;
}
