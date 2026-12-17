import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Calendar} from './Calendar';
import {request,type Session,type Team} from './api';
import {words} from './i18n';
import './app.css';

const fragment=new URLSearchParams(location.hash.slice(1));
for(const key of ['invite','pair']){
  const value=fragment.get(key);
  if(value)sessionStorage.setItem(key,value);
}
if(location.hash)history.replaceState(null,'','/');

function App(){
  const [lang,setLang]=useState<'de'|'en'>(localStorage.getItem('language')==='en'?'en':'de');
  document.documentElement.lang=lang;
  const t=words(lang);
  const [session,setSession]=useState<Session|null>();
  const [teams,setTeams]=useState<Team[]>([]);
  const [selected,select]=useState('');
  const [pending,setPending]=useState(false);
  const [status,setStatus]=useState<'error'|'ok'>();
  const [preview,setPreview]=useState('');
  const [json,edit]=useState('');
  const [revision,refresh]=useState(0);
  const teamId=selected||teams[0]?.teamId;

  async function perform(action:()=>Promise<void>,silent=false){
    setPending(true);
    setStatus(undefined);
    try{
      await action();
      if(!silent)setStatus('ok');
    }catch(error){
      if(error instanceof Error&&error.message==='401')setSession(null);
      else setStatus('error');
    }finally{setPending(false)}
  }
  async function load(){
    setSession(await request<Session>('/session'));
    setTeams(await request<Team[]>('/teams'));
  }
  useEffect(()=>{perform(load,true)},[]);

  return <>
    <header>
      <img src="/logo-light.webp" alt="Outcast Endurance"/>
      <b>STINTVIEW<small>ENDURANCE PLANNER</small></b>
      <button onClick={()=>{
        const next=lang==='de'?'en':'de';
        localStorage.setItem('language',next);
        setLang(next);
      }}>{lang==='de'?'EN':'DE'}</button>
    </header>
    {status&&<p role={status==='error'?'alert':'status'}>{t(status)}</p>}
    {session===undefined?pending&&<p>{t('loading')}</p>:session===null?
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
        {session.admin&&<details>
          <summary>{t('create')} / {t('catalog')}</summary>
          <form className="row" onSubmit={e=>{
            e.preventDefault();
            const name=new FormData(e.currentTarget).get('name');
            perform(async()=>{
              const result=await request<{teamId:string}>('/teams',{name});
              await load();
              select(result.teamId);
            });
          }}>
            <label>{t('team')}<input name="name" required maxLength={100}/></label>
            <button>{t('create')}</button>
          </form>
          <label>{t('catalog')}<textarea rows={5} value={json} onChange={e=>{edit(e.target.value);setPreview('')}}/></label>
          <button onClick={()=>perform(async()=>{
            const changes=await request<unknown[]>('/catalog/preview',JSON.parse(json));
            setPreview(JSON.stringify(changes,null,2));
          })}>{t('preview')}</button>
          {preview&&<><pre>{preview}</pre>{preview!=='[]'&&
            <button className="primary" onClick={()=>perform(async()=>{
              await request('/catalog/publish',JSON.parse(json));
              setPreview('');
              refresh(n=>n+1);
            })}>{t('publish')}</button>}</>}
        </details>}
        <nav>{teams.map(team=><button key={team.teamId} aria-pressed={team.teamId===teamId}
          onClick={()=>select(team.teamId)}>{team.name}</button>)}</nav>
        {teamId?<Calendar key={teamId+':'+revision} teamId={teamId} admin={session.admin} onExpired={()=>{setStatus(undefined);setSession(null)}} t={t}/>:<p>{t('waiting')}</p>}
      </fieldset>}
  </>;
}

createRoot(document.getElementById('root')!).render(<App/>);
