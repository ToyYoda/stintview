import {Offline,subscription} from './Inbox';
import {clearView,identify,readView,type View} from './offline';
import {mobileWords} from './i18n';
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Calendar} from './Calendar';
import {Home} from './Home';
import {forget,refusal,request,type Session,type Team} from './api';
import {words} from './i18n';
import './app.css';

if(import.meta.env.PROD&&'serviceWorker' in navigator)void navigator.serviceWorker.register('/sw.js').catch(()=>{});
const fragment=new URLSearchParams(location.hash.slice(1));
for(const key of ['invite','pair']){
  const value=fragment.get(key);
  if(value)sessionStorage.setItem(key,value);
}
if(fragment.has('inbox'))sessionStorage.setItem('open','inbox');
if(['invite','pair','inbox'].some(key=>fragment.has(key)))history.replaceState(null,'','/');
/** Pages: #/ start page, #/team/<id> team page, #/team/<id>/race/<slot> one start of the team. */
function route(){
  const match=/^#\/team\/([^/]+)(?:\/race\/([^/]+))?/.exec(location.hash);
  return {teamId:match?decodeURIComponent(match[1]!):'',slot:match?.[2]?decodeURIComponent(match[2]):''};
}
export const go=(teamId?:string,slot?:string)=>{
  location.hash=teamId?'#/team/'+encodeURIComponent(teamId)+(slot?'/race/'+encodeURIComponent(slot):''):'#/';
};

function App(){
  const [lang,setLang]=useState<'de'|'en'>(localStorage.getItem('language')==='en'?'en':'de');
  document.documentElement.lang=lang;
  useEffect(()=>{
    if(!import.meta.env.PROD||!('serviceWorker' in navigator))return;
    let active=true;
    void navigator.serviceWorker.ready.then(worker=>{
      if(active)worker.active?.postMessage({language:lang});
    }).catch(()=>{});
    return ()=>{active=false};
  },[lang]);
  const t=words(lang);
  const [session,setSession]=useState<Session|null>();
  const [cached,show]=useState<View|null>(null);
  function expire(){
    forget();clearView();show(null);setTeams([]);setSession(null);
  }
  const [teams,setTeams]=useState<Team[]>([]);
  const [place,move]=useState(route);
  useEffect(()=>{
    const changed=()=>move(route());
    window.addEventListener('hashchange',changed);
    return ()=>window.removeEventListener('hashchange',changed);
  },[]);
  const [pending,setPending]=useState(false);
  const [status,setStatus]=useState<'error'|'ok'|'transferFirst'>();
  const [revision,refresh]=useState(0);
  const team=teams.find(x=>x.teamId===place.teamId);

  async function perform(action:()=>Promise<void>,silent=false){
    setPending(true);
    setStatus(undefined);
    try{
      await action();
      if(!silent)setStatus('ok');
    }catch(error){
      if(error instanceof Error&&error.message==='401')expire();
      else setStatus(refusal(error)==='transfer-required'?'transferFirst':'error');
    }finally{setPending(false)}
  }
  async function load(){
    try{
      const account=await request<Session>('/session');
      if(localStorage.getItem('planner-owner')!==account.userId)clearView();
      const list=await request<Team[]>('/teams');
      if(list.length)identify(account.userId,list.map(team=>team.teamId));else clearView();
      show(null);setSession(account);setTeams(list);
    }catch(error){
      if(error instanceof TypeError){
        const view=readView();
        if(view){show(view);return}
      }
      throw error;
    }
  }
  useEffect(()=>{
    perform(load,true);
    const changed=(e:StorageEvent)=>{if(e.key==='planner-owner')location.reload()};
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[]);
  useEffect(()=>{
    if(!cached)return;
    const retry=()=>perform(load,true);
    window.addEventListener('online',retry);
    return ()=>window.removeEventListener('online',retry);
  },[cached]);

  return <>
    <header>
      <img src="/logo-light.webp" alt="Outcast Endurance"/>
      <b>STINTVIEW<small>ENDURANCE PLANNER</small></b>
      {session&&<span className="account">{t('signedIn')} <strong>{session.name||'Discord'}</strong></span>}
      {session&&<button disabled={pending} onClick={()=>perform(async()=>{
        const sub=await subscription().catch(()=>null);
        await request('/logout',{endpoint:sub?.endpoint});
        sessionStorage.removeItem('invite');sessionStorage.removeItem('pair');
        expire();
        await sub?.unsubscribe().catch(()=>{});
      },true)}>{mobileWords('logout')}</button>}
      <button onClick={()=>{
        const next=lang==='de'?'en':'de';
        localStorage.setItem('language',next);
        setLang(next);
      }}>{lang==='de'?'EN':'DE'}</button>
    </header>
    {status&&<p role={status==='ok'?'status':'alert'}>{t(status)}</p>}
    {cached?<Offline view={cached} t={t}/>:session===undefined?pending&&<p>{t('loading')}</p>:session===null?
      <section><a className="primary" href="/api/v1/auth/discord">{t('login')}</a></section>:
      <fieldset disabled={pending}>
        {(['invite','pair'] as const).map(key=>sessionStorage.getItem(key)&&<section key={key}>
          <button className="primary" onClick={()=>perform(async()=>{
            await request(key==='invite'?'/join':'/devices/approve',{code:sessionStorage.getItem(key)});
            sessionStorage.removeItem(key);
            await load();
          })}>{t(key==='invite'?'join':'pair')}</button>
          <button onClick={()=>{sessionStorage.removeItem(key);refresh(n=>n+1)}}>{t('cancel')}</button>
        </section>)}
        {team?<>
          <nav className="crumbs"><button onClick={()=>go()}>← {t('backTeams')}</button>
            <b>{team.name}</b><small>{t(team.role)}</small></nav>
          <Calendar userId={session.userId} pushKey={session.pushKey} key={team.teamId+':'+revision} teamId={team.teamId}
            slot={place.slot} go={slot=>go(team.teamId,slot)} onExpired={()=>{setStatus(undefined);expire()}} t={t}/>
        </>:<Home session={session} teams={teams} t={t} perform={perform} open={id=>go(id)}
          save={async profile=>{await request('/profile',profile);await load()}}
          create={async name=>{const result=await request<{teamId:string}>('/teams',{name});await load();go(result.teamId)}}/>}
      </fieldset>}
  </>;
}

createRoot(document.getElementById('root')!).render(<App/>);
