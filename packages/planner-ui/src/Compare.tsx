import React,{useState} from 'react';
import type {Candidate,Consent} from '../../planner/src/endurance/types';
import type {StrategyOptions} from '../../planner/src/endurance/replan';
import type {PlannedStint,Snapshot} from '../../protocol/src/cloud';
import type {Translate} from './words';

// The server allows open roles and warnings, every other future conflict blocks the adoption.
const allowed=['unchecked','unknown-laps','open-driver','open-spotter','fair-share'];
const reasons={fuel:'reasonFuel',stint:'reasonStint',finish:'reasonFinish',repair:'reasonRepair',driver:'reasonDriver'} as const;

export type CompareProps={
  snapshot:Snapshot; t:Translate; clock:(ms?:number)=>string; name:(id:string|null)=>string;
  /** Candidates of the current version and input revision, undefined until computed. */
  candidates?:readonly Candidate[]; busy?:boolean;
  /** Only an authorised member may ask for agreement or adopt. */
  can:boolean;
  /** A stop for repairs or a reported damage: ask for the repair time. */
  damage?:boolean;
  onCompute:(options:StrategyOptions)=>void;
  onAccept:(candidate:Candidate,ask:boolean)=>void;
  onManual:()=>void;
};

export function Compare({snapshot:s,t,clock,name,candidates,busy,can,damage,onCompute,onAccept,onManual}:CompareProps){
  const [litres,setLitres]=useState('');
  const [loss,setLoss]=useState('');
  const [repair,setRepair]=useState('');
  const r=s.race;
  if(!r)return null;
  const rows=s.forecast.stints??[];
  const hours=(n:number)=>(n/3600).toFixed(1)+' h';
  const request=(c:Consent)=>s.requests?.find(q=>q.memberId===c.memberId&&q.stintId===c.stintId&&q.role===c.role&&q.start===c.start);
  // An agreement already recorded in the plan satisfies the same earlier duty.
  const granted=(c:Consent)=>!!s.exceptions?.some(g=>g.memberId===c.memberId&&g.stintId===c.stintId&&g.role===c.role&&g.start===c.start);
  const agreed=(c:Consent)=>granted(c)||request(c)?.accepted===true;
  // A declined agreement removes the candidate. No answer is no agreement.
  const list=candidates?.filter(c=>!c.consents.some(x=>request(x)?.accepted===false));
  const duty=(p:PlannedStint|undefined)=>!p?'':[name(p.driverId)+' / '+name(p.spotterId),
    p.laps&&p.laps+' '+t('laps'),p.saving&&p.saving.litresPerLap+' '+t('litresPerLap'),
    p.service?.fuel!==undefined&&p.service.fuel+' l',p.service?.repair&&t('reasonRepair')+' '+p.service.repair+' s'].filter(Boolean).join(' · ');
  const options=():StrategyOptions=>({
    ...Number(litres)>0?{savingLitresPerLap:Number(litres)}:{},
    ...Number(litres)>0&&loss!==''&&Number(loss)>=0?{savingLoss:Number(loss)}:{},
    ...Number(repair)>0?{repair:{source:'manual' as const,seconds:Number(repair)}}:{}});
  return <section className="sv-compare">
    <h3>{t('strategy')}{list&&<> · {list.length} {t('alternatives')}</>}</h3>
    {damage&&<p role="alert">{t('damage')}</p>}
    <form onSubmit={e=>{e.preventDefault();onCompute(options())}}>
      <label>{t('savingLitres')}<input type="number" min={0} step="any" value={litres} onChange={e=>setLitres(e.target.value)}/></label>
      <label>{t('savingLoss')}<input type="number" min={0} step="any" value={loss} onChange={e=>setLoss(e.target.value)}/></label>
      <label>{t('repairSeconds')}<input type="number" min={0} step="any" value={repair} onChange={e=>setRepair(e.target.value)}/></label>
      <button disabled={busy}>{busy?t('loading'):t('compare')}</button>
    </form>
    {list&&!list.length&&<p>{t('noAlternative')} <button onClick={onManual}>{t('replanManually')}</button></p>}
    {list?.map((c,n)=>{
      const blocking=c.conflicts.filter(v=>!allowed.includes(v.code));
      const ready=!blocking.length&&c.consents.every(agreed);
      const open=c.consents.some(x=>!request(x)&&!granted(x));
      const count=Math.max(rows.length,c.times.length);
      return <article key={n}>
        <strong>{n+1} · {t(reasons[c.reason])} · {t('net')} {c.netSeconds>0?'+':''}{Math.round(c.netSeconds*10)/10} s · {t('stops')} {c.stops} · {t('rest')} {hours(c.rest)}
          {c.threshold!==null&&<> · {t('breakEven')} {c.threshold.toFixed(2)}</>}</strong>
        {Array.from({length:count},(_,i)=>i).filter(i=>i>r.index).map(i=>{
          const before=rows[i],after=c.times[i];
          return <p key={i}>#{i+1} · {before?clock(before.startMs)+' – '+clock(before.endMs)+' · '+duty(s.plan.stints[i]):'—'}
            {' → '}{after?clock(after.startMs)+' – '+clock(after.endMs)+' · '+duty(c.plan.stints[i]):t('dropped')}</p>;
        })}
        {!!blocking.length&&<p role="alert">{t('liveIssues')} · {blocking.map(v=>[
          v.stintId&&'#'+(c.plan.stints.findIndex(x=>x.id===v.stintId)+1),v.memberId&&name(v.memberId),t(v.code)].filter(Boolean).join(' · ')).join(', ')}</p>}
        {!!c.consents.length&&<div>
          <b>{t('conditional')}</b>
          {c.consents.map(x=>{
            const q=request(x);
            return <p key={x.memberId+x.stintId}>{name(x.memberId)} · {t('stint')} {c.plan.stints.findIndex(v=>v.id===x.stintId)+1} · {t(x.role)}
              {' · '}{clock(x.previous)} → {clock(x.start)} – {clock(x.end)}{(q||granted(x))&&' · '+t(agreed(x)?'agreedEarly':'pendingEarly')}</p>;
          })}
        </div>}
        {can&&<>
          {open&&!blocking.length&&<button disabled={busy} onClick={()=>onAccept(c,true)}>{t('askConsent')}</button>}
          <button disabled={busy||!ready} onClick={()=>onAccept(c,false)}>{t('adopt')}</button>
        </>}
      </article>;
    })}
  </section>;
}
