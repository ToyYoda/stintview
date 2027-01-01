import React,{useEffect,useState,useRef} from 'react';
import {request,teamPath} from './api';
import {mobileWords as m,type Mobile,type Translate} from './i18n';
import type {View} from './offline';

type Mail={id:string;type:'arrival'|'shift'|'missing'|'early';start:number;key:{carEntryId:string;slotId:string};
  memberId:string;delivery:'queued'|'sent'|'failed';seen:number};
const date=(ms:number)=>new Date(ms).toLocaleString(document.documentElement.lang||'de');
export async function subscription(){
  return (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
}
export function Offline({view,t}:{view:View;t:Translate}){
  return <div>
    <p role="alert">{t('offline')} {Math.max(0,Math.floor((Date.now()-view.checked)/60000))} {t('minutes')}</p>
    {view.cars.map((car,i)=><section key={i}>
      <h2>{car.race} · {car.car==='first'?t('first'):car.car}</h2>
      <p>{t('version')} {car.version}</p>
      {car.stints.map((s,j)=><p key={j}>{date(s.start)}<br/>{t('driver')} · {s.driver||t('open')}<br/>{t('spotter')} · {s.spotter||t('open')}</p>)}
    </section>)}
  </div>;
}
export function Inbox({teamId,pushKey,t,select,names,checked,onUnread}:{teamId:string;pushKey?:string;t:Translate;
  select:(slot:string)=>void;names:Map<string,string>;checked:number;onUnread?:(count:number)=>void}){
  const [items,set]=useState<Mail[]>([]);
  const [status,message]=useState<Mobile>();
  const [error,fail]=useState(false);
  const [busy,wait]=useState(false);
  const base=teamPath(teamId);
  const last=useRef(0);
  const generation=useRef(0);
  async function load(force=false){
    if(!force&&Date.now()-last.current<3000)return;
    last.current=Date.now();
    const id=++generation.current;
    try{
      const data=await request<Mail[]>(base+'/reminders');
      if(id===generation.current){set(data);fail(false)}
    }catch{if(id===generation.current)fail(true)}
  }
  useEffect(()=>{
    void load();
    const timer=setInterval(()=>{if(navigator.onLine&&!document.hidden)void load()},300000);
    return ()=>clearInterval(timer);
  },[base,checked]);
  // A tapped push message opens the app here.
  useEffect(()=>{
    if(sessionStorage.getItem('open')!=='inbox')return;
    sessionStorage.removeItem('open');
    document.querySelector('#inbox')?.scrollIntoView();
  },[]);
  async function change(enabled:boolean){
    wait(true);
    try{
      if(enabled&&await Notification.requestPermission()!=='granted')throw Error();
      const sub=await subscription()||(enabled&&await (await navigator.serviceWorker.ready).pushManager
        .subscribe({userVisibleOnly:true,applicationServerKey:pushKey}));
      if(sub)await request(base+'/push',{endpoint:sub.endpoint,enabled});
      message(enabled?'enabled':'disabled');
    }catch{message('unavailable')}finally{wait(false)}
  }
  const unread=items.filter(n=>!n.seen).length;
  useEffect(()=>onUnread?.(unread),[unread]);
  return <section id="inbox">
    {pushKey&&'PushManager' in window&&'serviceWorker' in navigator?<div className="row">
      <button disabled={busy} onClick={()=>change(true)}>{m('enable')}</button>
      <button disabled={busy} onClick={()=>change(false)}>{m('disable')}</button>
    </div>:<p>{m('unavailable')}</p>}
    {status&&<p role="status">{m(status)}</p>}
    {error?<p role="alert">{t('error')}</p>:!items.length&&<p>{m('noMail')}</p>}
    {items.map(n=><section key={n.id}>
      <b>{m(n.type)} · {n.key.carEntryId==='first'?t('first'):n.key.carEntryId}</b>
      <p>{names.get(n.memberId)} · {date(n.start)} · {m(n.delivery)}</p>
      <div className="row">{n.seen?m('read'):<button onClick={()=>request(base+'/reminders',{id:n.id}).then(()=>load(true),()=>fail(true))}>{m('mark')}</button>}
      <button onClick={()=>select(n.key.slotId)}>{m('plan')}</button></div>
    </section>)}
  </section>;
}
