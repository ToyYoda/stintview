import React from 'react';
import type {Session,Team} from './api';
import type {Translate} from './i18n';

/** The start page after signing in: one profile for all teams, the teams with their role, and founding a team. */
export function Home({session,teams,t,perform,save,create,open}:{session:Session;teams:Team[];t:Translate;
  perform:(fn:()=>Promise<void>)=>void;save:(profile:Session['profile'])=>Promise<void>;
  create:(name:string)=>Promise<void>;open:(teamId:string)=>void}){
  return <div className="home">
    <section>
      <h2>{t('myProfile')}</h2>
      <p>{t('profileHint')}</p>
      <form onSubmit={e=>{
        e.preventDefault();
        const d=new FormData(e.currentTarget);
        perform(()=>save({displayName:String(d.get('displayName')),iracingName:String(d.get('iracingName'))}));
      }}>
        <label>{t('displayName')}<input name="displayName" required maxLength={80} defaultValue={session.profile.displayName}/></label>
        <label>{t('iracingName')}<input name="iracingName" maxLength={80} defaultValue={session.profile.iracingName}/></label>
        <button>{t('profile')}</button>
      </form>
    </section>
    <section>
      <h2>{t('myTeams')}</h2>
      {!teams.length&&<p>{t('noTeams')}</p>}
      <div className="teams">{teams.map(team=><button key={team.teamId} className="team" onClick={()=>open(team.teamId)}>
        <b>{team.name}</b><small>{t(team.role)}</small>
      </button>)}</div>
      <form className="row" onSubmit={e=>{
        e.preventDefault();
        const form=e.currentTarget;
        const name=String(new FormData(form).get('name'));
        perform(async()=>{await create(name);form.reset()});
      }}>
        <label>{t('team')}<input name="name" required maxLength={100}/></label>
        <button>{t('create')}</button>
      </form>
    </section>
  </div>;
}
