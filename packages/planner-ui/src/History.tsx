import React,{useEffect,useRef,useState} from 'react';
import {attendanceOpen,currentCheckIn,history,scoredLaps,timeoutMs,fairShare as minimum} from '@stintview/planner';
import type {Snapshot,DutyAction} from '../../protocol/src/cloud';

type Props={
  snapshot:Snapshot;me:string;people:{id:string;name:string}[];chief:boolean;fairShare:boolean;
  send:(a:DutyAction)=>Promise<boolean>;
  t:(key:'first'|'history'|'checkIn'|'checkOut'|'takeover'|'release'|'guest'|'stale'|'actualDuty'|'plannedDuty'|
    'driverMark'|'correction'|'unknownLaps'|'scored'|'missingLaps'|'stint'|'driver'|'spotter'|'open'|
    'from'|'until'|'cancel'|'provisional'|'invalid')=>string;
};
const iso=(at:number)=>new Date(at).toISOString();
export function parseUtc(value:string){
  return /(?:Z|[+-]\d\d:\d\d)$/.test(value)?Date.parse(value):NaN;
}
export function History({snapshot:s,me,people,chief,send,t,fairShare}:Props){
  const events=s.events.flatMap(e=>e.race?[e.race]:[]);
  const latest=[...events].reverse();
  const spot=latest.find(e=>e.type==='spotter'||e.type==='release');
  const mine=spot?.type==='spotter'&&spot.memberId===me;
  const last=latest.find(e=>'memberId' in e&&e.memberId===me&&['checkIn','heartbeat','checkOut'].includes(e.type));
  const [clock,setClock]=useState(s.serverMs);
  const ticking=s.live||!s.race&&(s.finalized||!!last);
  useEffect(()=>{
    const origin=performance.now();
    if(!ticking)return;
    const tick=setInterval(()=>setClock(s.serverMs+Math.floor(performance.now()-origin)),10000);
    return ()=>clearInterval(tick);
  },[ticking,s.serverMs]);
  const now=ticking?Math.max(clock,s.serverMs):s.serverMs;
  const open=attendanceOpen(s,now);
  const checked=last&&last.type!=='checkOut'&&now-last.at<timeoutMs;
  const [index,select]=useState<number>();
  const [error,setError]=useState(false);
  // The check-in belongs to this tab. A reload keeps it, a second device has to check in itself.
  const slot='check-in:'+JSON.stringify([s.key,me]);
  const [device,remember]=useState(()=>{try{return sessionStorage.getItem(slot)??''}catch{return ''}});
  const setDevice=(ref:string)=>{
    remember(ref);
    try{if(ref)sessionStorage.setItem(slot,ref);else sessionStorage.removeItem(slot)}catch{/* private mode */}
  };
  const authorized=!!device&&currentCheckIn(events,me,device);
  const run=async(a:DutyAction)=>{
    const ok=await send(a).catch(()=>false);
    setError(!ok);
    if(ok&&a.type==='checkIn')setDevice(a.checkInRef!);
    if(ok&&a.type==='checkOut')setDevice('');
    return ok;
  };
  const submit=useRef(run);
  submit.current=run;
  useEffect(()=>{
    if(!checked||!open||!authorized)return;
    const timer=setInterval(()=>void submit.current({type:'heartbeat',checkInRef:device}),60000);
    return ()=>clearInterval(timer);
  },[checked,open,device,authorized]);
  const r=s.race;
  const attendance=<>
      {open&&(!checked||!authorized)&&<button onClick={()=>run({type:'checkIn',checkInRef:crypto.randomUUID()})}>{t('checkIn')}</button>}
      {checked&&<button onClick={()=>run({type:'checkOut'})}>{t('checkOut')}</button>}
  </>;
  if(!r)return open||checked?<section>{s.key.carEntryId==='first'?t('first'):s.key.carEntryId} · {attendance}
    {error&&<p role="alert">{t('invalid')}</p>}
  </section>:null;
  const rows=history(events,now);
  const laps=scoredLaps(events);
  const name=(id?:string|null)=>id?people.find(p=>p.id===id)?.name||s.formerNames?.[id]||id:t('open');
  const registered=s.settings?.registered;
  const drivers=new Set([...(registered??s.plan.stints.flatMap(p=>p.driverId?[p.driverId]:[])),...Object.keys(laps.byDriver)]);
  const target=fairShare&&r.finished&&registered?.length&&laps.total?minimum(laps.total,registered.length):null;
  const bounds=[r.startMs??s.plan.stints[0]!.from,...r.stops.filter(v=>!v.reason||v.regular).map(v=>v.at),
    events.find(e=>e.type==='finish')?.at??now];
  const stint=index===undefined?undefined:s.plan.stints[index];
  const start=index===undefined?undefined:bounds[index],end=index===undefined?undefined:bounds[index+1];
  return <section>
    <h3>{t('history')}</h3>
    {s.live&&<>
      {attendance}
      <button disabled={r.driverId===me&&!mine} onClick={()=>run({type:mine?'release':'spotter'})}>{t(mine?'release':'takeover')}</button>
      <p>{t('driver')} · {name(r.driverId)} · {t('spotter')} · {name(spot?.type==='spotter'&&spot.memberId!==r.driverId?spot.memberId:null)}</p>
    </>}
    <p>{t('scored')} · {r.scored??'—'} · {t('unknownLaps')} {laps.unknown} {fairShare&&(!registered||laps.unknown>0||r.scored===undefined)&&t('provisional')}</p>
    {[...drivers].map(id=><div key={id}>{name(id)} · {laps.byDriver[id]??0}
      {target!==null&&<> / {target} · {t('missingLaps')} {Math.max(0,target-(laps.byDriver[id]??0))}</>}</div>)}
    {bounds.slice(1).map((_,i)=><button key={i} onClick={()=>select(i)}>{t('stint')} {i+1}</button>)}
    {start!==undefined&&end!==undefined&&<dialog ref={el=>{if(el&&!el.open)el.showModal()}} onClose={()=>select(undefined)}>
      <button onClick={()=>select(undefined)}>{t('cancel')}</button>
      {stint&&<p>{t('plannedDuty')} · {iso(stint.from)} – {iso(stint.to)} · {name(stint.driverId)} / {name(stint.spotterId)}</p>}
      <p>{t('actualDuty')} · {iso(start)} – {iso(end)}</p>
      {(['driver','spotter','guest'] as const).map(role=>{
        let next=start;
        const list=rows.filter(v=>v.index===index&&v.role===role);
        const gap=(a:number,b:number)=>role!=='guest'&&a<b&&<div>{t('open')} · {iso(a)} – {iso(b)}</div>;
        return <section key={role}><strong>{t(role)}</strong>
          {list.map((v,i)=>{
            const before=gap(next,v.startMs);
            next=v.endMs;
            return <div key={i}>{before}<span style={role==='guest'?{opacity:.75,border:'1px dashed'}:undefined}>
              {role==='driver'?t('driverMark'):'S'} · {name(v.memberId)} · {iso(v.startMs)} – {iso(v.endMs)} {v.stale&&t('stale')}
            </span></div>;
          })}{gap(next,end)}</section>;
      })}
      {s.events.map(e=>e.race?.type==='correction'&&e.race.startMs<end&&e.race.endMs>start&&
        <p key={e.seq}>{t('correction')} · {name(e.memberId)} · {iso(e.at)} · {t(e.race.role)} · {name(e.race.memberId)} · {iso(e.race.startMs)} – {iso(e.race.endMs)}</p>)}
      {chief&&<form onSubmit={e=>{
        e.preventDefault();
        const d=new FormData(e.currentTarget);
        const startMs=parseUtc(String(d.get('start'))),endMs=parseUtc(String(d.get('end')));
        if(!(startMs<endMs)){setError(true);return}
        void run({type:'correction',role:d.get('role')==='driver'?'driver':'spotter',
          memberId:String(d.get('person'))||null,startMs,endMs});
      }}>
        <select name="role"><option value="driver">{t('driver')}</option><option value="spotter">{t('spotter')}</option></select>
        <select name="person"><option value="">{t('open')}</option>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <label>{t('from')} UTC<input name="start" defaultValue={iso(start)} required/></label>
        <label>{t('until')} UTC<input name="end" defaultValue={iso(end)} required/></label>
        <button>{t('correction')}</button>
      </form>}
      {error&&<p role="alert">{t('invalid')}</p>}
    </dialog>}
    {error&&index===undefined&&<p role="alert">{t('invalid')}</p>}
  </section>;
}
