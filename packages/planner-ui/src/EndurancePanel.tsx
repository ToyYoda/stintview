import React,{useEffect,useRef,useState} from 'react';
import {History} from './History';
import {Compare} from './Compare';
import {allowed,clock,command,LivePlan,type LiveProps} from './LivePlan';
import {alternatives} from '../../planner/src/endurance/strategy';
import {strategyInput,type StrategyOptions} from '../../planner/src/endurance/replan';
import type {Candidate} from '../../planner/src/endurance/types';
import type {Action,Explanation,RaceEvent,Reply,Takeover} from '../../protocol/src/cloud';

const pitLocations=new Map<string,string>();
/** Pause after a failed comparison before a snapshot may start the next one on its own. */
export const RETRY_MS=60000;
/** Whether a new snapshot may start a comparison by itself: only in an open panel, never twice at once,
 * and not again within RETRY_MS after a failure. A click on Compare always computes. */
export function automatic(open:boolean,computing:boolean,failedAt:number|undefined,now:number){
  return open&&!computing&&(failedAt===undefined||now-failedAt>=RETRY_MS);
}
type Declined=NonNullable<StrategyOptions['declined']>;
type Watched=Pick<Takeover,'id'|'memberId'|'stintId'|'role'|'start'|'expires'|'accepted'>;
/** Declined earlier duties stay excluded; open requests are watched for an answer or expiry. A decline, an
 * expiry or a withdrawn request marks the comparison stale. The mark stays until a comparison actually
 * starts and succeeds, so an answer that arrives while the panel is collapsed or backing off is not lost. */
export function watch(w:{declined:Declined;pending:Map<string,number>;stale:boolean},requests:Watched[],serverMs:number){
  let {declined,stale}=w;
  for(const q of requests)if(q.accepted===false&&!declined.some(d=>d.memberId===q.memberId&&d.stintId===q.stintId&&
    d.role===q.role&&d.start===q.start)){
    declined=[...declined,{memberId:q.memberId,stintId:q.stintId,role:q.role,start:q.start}];
    stale=true;
  }
  for(const [id,expires] of w.pending)if(expires<=serverMs||!requests.some(q=>q.id===id&&q.accepted===undefined))
    stale||=!requests.some(q=>q.id===id&&q.accepted===true);
  const pending=new Map(requests.filter(q=>q.accepted===undefined&&q.expires>serverMs).map(q=>[q.id,q.expires]));
  return {declined,pending,stale};
}
export function EndurancePanel(props:LiveProps){
  const {snapshot:s,t,actor,people,fairShare}=props;
  const [error,setError]=useState<'conflict'|'error'|'consentRequired'|'raceActive'>();
  const send:LiveProps['send']=async cmd=>{
    let result:Reply;
    try{result=await props.send(cmd)}catch{result={error:'invalid'}}
    setError('error' in result?result.error==='conflict'?'conflict':result.error==='consent-required'?'consentRequired':result.error==='race-active'?'raceActive':'error':undefined);
    return result;
  };
  const submit=async(a:Action)=>!('error' in await send(command(s,a)));
  const race=(event:RaceEvent)=>submit({type:'race',forecastRevision:s.forecastRevision,event});
  const r=s.race;
  const id=JSON.stringify(s.key);
  const sample=r?.binding?.session.sessionId===s.sample?.session.sessionId&&r?.binding?.session.carIdx===s.sample?.session.carIdx?s.sample:undefined;
  const inPit=r?.stops.at(-1)?.exit===undefined&&!!r?.stops.length;
  // Alternatives from the last saved version. A new version or input revision discards them.
  const [found,setFound]=useState<{version:number;inputRevision:number;list:Candidate[]}>();
  const [computing,setComputing]=useState(false);
  // An explanation belongs to exactly one candidate set and never changes it.
  const [explained,setExplained]=useState<{list:Candidate[];result:Explanation[]}>();
  const [explaining,setExplaining]=useState(false);
  const options=useRef<StrategyOptions>({});
  const basis=useRef<{end?:number;stops:number}>();
  const replan=useRef<HTMLDivElement>(null);
  const watched=useRef({declined:[] as Declined,pending:new Map<string,number>(),stale:false});
  const failedAt=useRef<number>();
  const open=props.open!==false;
  const candidates=found&&found.version===s.version&&found.inputRevision===s.inputRevision?found.list:undefined;
  const name=(id:string|null)=>id?people.find(p=>p.id===id)?.name||s.formerNames?.[id]||id:t('open');
  async function compare(o=options.current){
    const people=(props.availability??[]).map(p=>({...p,windows:p.windows.map(([a,b])=>[a!,b!] as [number,number])}));
    const input=strategyInput(s,people,{...o,declined:watched.current.declined},fairShare);
    if(!input||!r||computing)return;
    // A failed comparison keeps the mark, so the next allowed snapshot tries again.
    const stale=watched.current.stale;
    watched.current.stale=false;
    options.current=o;
    basis.current={end:s.forecast.stints?.[r.index]?.endMs,stops:r.stops.length};
    setComputing(true);
    try{
      const list=await (props.alternatives??((i,v)=>Promise.resolve(alternatives(i,v))))(input,s.version);
      setFound({version:s.version,inputRevision:s.inputRevision,list});
      failedAt.current=undefined;
    }catch{setError('error');failedAt.current=Date.now();watched.current.stale||=stale}
    finally{setComputing(false)}
  }
  // A declined or outdated request recomputes the comparison as soon as the panel may (see watch). Coupled
  // races also compare on their own after a conflict, a stop or a shift of five minutes or more (see automatic).
  useEffect(()=>{
    watched.current=watch(watched.current,s.requests??[],s.serverMs);
    if(!automatic(open,computing,failedAt.current,Date.now())||!s.live||!r)return;
    if(watched.current.stale&&found){void compare();return}
    if(!r.binding)return;
    const end=s.forecast.stints?.[r.index]?.endMs,b=basis.current;
    const moved=!!b&&end!==undefined&&b.end!==undefined&&Math.abs(end-b.end)>=300000;
    if(!b)basis.current={end,stops:r.stops.length};
    if(moved||b&&r.stops.length!==b.stops||!candidates&&!!r.conflicts?.length)void compare();
  },[s,open]);
  async function explainFound(){
    const list=found?.list;
    if(!list||!props.explain||explaining)return;
    setExplaining(true);
    try{setExplained({list,result:await props.explain(list)})}catch{setExplained({list,result:[]})}
    finally{setExplaining(false)}
  }
  async function adopt(c:Candidate,ask:boolean){
    const result=await send(command(s,{type:'strategy',candidate:c,...ask?{ask}:{}}));
    // Adopted or outdated proposals disappear. A missing agreement keeps the comparison visible.
    if('error' in result?result.error==='conflict':!ask)setFound(undefined);
  }
  return <section className="sv-live">
    {error&&<p role="alert">{t(error)}</p>}
    {!r&&allowed(props)&&s.canActivate&&<>
      <button onClick={()=>submit({type:'bind',session:null})}>{t('manualStart')} · {s.key.carEntryId==='first'?t('first'):s.key.carEntryId}</button>
      {s.detected&&<button onClick={()=>submit({type:'bind',session:s.detected!})}>{t('bindRace')} · {s.detected.sessionId} · #{s.detected.carIdx}</button>}
    </>}
    {r&&<>
      <div ref={replan}><LivePlan {...props} send={send}/></div>
      {s.live&&<Compare snapshot={s} t={t} clock={clock} name={name} candidates={candidates} busy={computing} can={allowed(props)}
        damage={r.stops.at(-1)?.reason==='repair'||!!sample?.repair} onCompute={o=>void compare(o)} onAccept={(c,ask)=>void adopt(c,ask)}
        onManual={()=>replan.current?.scrollIntoView()}
        explanations={candidates&&explained?.list===found?.list?explained?.result:undefined} explaining={explaining}
        onExplain={props.explain&&(()=>void explainFound())}/>}
      {s.live&&allowed(props)&&<>
        {!inPit&&<form onSubmit={e=>{
          e.preventDefault();
          const data=new FormData(e.currentTarget);
          void race({type:'announce',at:0,position:Number(data.get('position')),pit:Number(data.get('pit')),
            pace:Number(data.get('pace')),lap:data.get('lap')==='2'?2:1});
        }}>
          <label>{t('positionFraction')}<input name="position" type="number" step="any" min={0} max={1} required defaultValue={sample?.position}/></label>
          <label>{t('pitFraction')}<input name="pit" defaultValue={pitLocations.get(id)} onChange={e=>pitLocations.set(id,e.target.value)} type="number" step="any" min={0} max={1} required/></label>
          <label>{t('pace')}<input name="pace" type="number" step="any" min={10} max={1800} required defaultValue={sample?.pace}/></label>
          <label>{t('box')}<select name="lap"><option value="1">{t('nextLap')}</option><option value="2">{t('secondLap')}</option></select></label>
          <button>{t('announcePit')}</button>
        </form>}
        {r.announcement&&<button onClick={()=>race({type:'cancel',at:0})}>{t('cancel')} · {clock(r.announcement)}</button>}
        <button onClick={()=>race({type:inPit?'exit':'entry',at:0})}>{t(inPit?'boxExit':'boxEntry')}</button>
        {r.stops.filter(v=>v.reason&&v.regular===undefined).map(v=><div key={v.id}>{clock(v.at)}
          <button onClick={()=>race({type:'confirm',at:0,stopId:v.id,regular:true})}>{t('regular')}</button>
          <button onClick={()=>race({type:'confirm',at:0,stopId:v.id,regular:false})}>{t('ignoreStop')}</button>
        </div>)}
        <button onClick={()=>{if(window.confirm(t('finishRace')+'?'))void race({type:'finish',at:0})}}>{t('finishRace')}</button>
      </>}
      {!r.binding&&<p>{t('manualDriver')}</p>}
    </>}
    <History snapshot={s} me={actor.memberId} people={people} chief={actor.role==='chief'} fairShare={fairShare} t={t} send={submit}/>
  </section>;
}
