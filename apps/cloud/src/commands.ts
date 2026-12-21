import {fresh,exception,consent} from './requests';
import {queue} from './outbox';
import type {Actor,Command,EntryKey,Reply,Snapshot} from '../../../packages/protocol/src/cloud';
import {previewLive} from '../../../packages/planner/src/endurance/replan';
import {applyPlan,withdraw} from './plan-actions';
import type {RaceEvent,RaceSample} from '../../../packages/protocol/src/cloud';
import {activate,advance,applyEvent,observe} from './live';
import {planningInput,type Training} from '../../../packages/planner/src/endurance/draft';
import {validate} from '../../../packages/planner/src/endurance/rules';
import {dutyInterval} from '../../../packages/planner/src/endurance/live';
import type {ServiceBlock} from '../../../packages/planner/src/endurance/availability';
import {hash} from './auth';
import {agreed} from '../../../packages/planner/src/endurance/agreement';
import {acceptor,adopt} from './accept-strategy';
import {entries} from './entries';
import {dutyEvent} from './presence';
import type {TeamStorage} from './team-schema';

const label=(v:unknown):v is string=>typeof v==='string' && v.length>0 && v.length<=256;
const id=(k:EntryKey)=>JSON.stringify([k.teamId,k.eventId,k.slotId,k.carEntryId]);
const invalid={error:'invalid'} as const;
/** Stored replies per team for retried commands. Older ones answer with the current state or a conflict. */
const KEPT_REPLIES=200;

export function commands(storage:TeamStorage,now:()=>number,broadcast:(s:Snapshot)=>void,
  verified:()=>{sample:RaceSample;actor:Actor}|undefined=()=>undefined) {
  const {sql}=storage;
  const roster=entries(sql);
  function read<T>(query:string,...params:string[]):T|undefined {
    const row=[...sql.exec(query,...params)][0];
    return row && JSON.parse(row.payload);
  }
  function load(key:EntryKey) {
    const {teamId,eventId,slotId,carEntryId}=key;
    if(![teamId,eventId,slotId,carEntryId].every(label))return;
    const race=read<{eventId:string;startMs:number;durationSec:number;rules?:{fairShare?:unknown}}>(
      'SELECT payload FROM races JOIN entries USING(slotId) WHERE slotId=? AND carEntryId=?',slotId,carEntryId);
    if(!race || race.eventId!==eventId)return;
    const inputRevision=read<number>('SELECT revision AS payload FROM revisions WHERE slotId=?',slotId)??0;
    const saved=read<Snapshot>('SELECT payload FROM plans WHERE entry=?',id(key));
    const current:Snapshot={key:{teamId,eventId,slotId,carEntryId},version:0,seq:0,forecastRevision:0,
      source:null,updatedMs:0,plan:{stints:[]},forecast:{starts:[]},events:[],...saved,inputRevision,serverMs:now()};
    // Time passes without events: an overdue stop or a forgotten finish becomes a stored change once.
    const passed=advance(current);
    if(passed){
      if(passed!==true)current.events.push({seq:current.seq+1,memberId:'',at:passed.at,type:'race',race:passed});
      current.seq++;
      store(current);
      broadcast(current);
    }
    if(current.requests)current.requests=current.requests.filter(r=>fresh(current,r));
    return {current,race};
  }
  /** Brings every running race up to now. Called by the alarm and before another race starts. */
  function refresh(){
    for(const row of [...sql.exec("SELECT payload FROM plans WHERE json_extract(payload,'$.live')=1")])
      load((JSON.parse(row.payload) as Snapshot).key);
  }
  async function snapshot(key:EntryKey):Promise<Snapshot>{
    const state=load(key);
    if(!state)throw new Response(null,{status:422});
    const names=[...sql.exec("SELECT json_object('id',memberId,'name',displayName) AS payload FROM former_names")];
    if(names.length)state.current.formerNames=Object.fromEntries(names.map(row=>{
      const {id,name}=JSON.parse(row.payload);
      return [id,name];
    }));
    const m=verified()?.sample;
    return m?{...state.current,detected:m.session,sample:m}:state.current;
  }
  function duties(key:EntryKey){
    const booked:ServiceBlock[]=[];
    for(const row of sql.exec('SELECT payload FROM plans WHERE entry<>?',id(key))){
      const other:Snapshot=JSON.parse(row.payload);
      for(const [i,s] of other.plan.stints.entries()){
        const interval=dutyInterval(other,i);
        if(interval)for(const memberId of [s.driverId,s.spotterId])
          if(memberId)booked.push({key:other.key,memberId,interval});
      }
    }
    return booked;
  }
  function persist(current:Snapshot,memberId:string,type:Command['action']['type'],race?:RaceEvent){
    if(type==='withdraw')current.exceptions=current.exceptions?.filter(g=>g.memberId!==memberId);
    if(!['ask','answer','race','bind','checkIn','heartbeat','checkOut'].includes(type))current.version++;
    current.events.push({seq:++current.seq,memberId,at:current.serverMs,type,race});
    store(current);
  }
  function store(current:Snapshot){
    const entry=id(current.key);
    if(current.requests)current.requests=current.requests.filter(r=>fresh(current,r));
    if(current.race&&current.settings){
      const people=participants(current.key);
      current.race.conflicts=current.forecast.stints?.flatMap((f,i)=>{
        const stint=current.plan.stints[i]!;
        const finish=current.race!.finishMs;
        return (['driver','spotter'] as const).some(role=>{
          const id=stint[role==='driver'?'driverId':'spotterId'];
          if(!id)return true; // an open role stays a live conflict
          const windows=people.find(p=>p.memberId===id)?.windows??[];
          const duty={memberId:id,stintId:stint.id,role,start:f.startMs,end:Math.min(f.endMs,finish)};
          return !current.exceptions?.some(g=>agreed(g,duty,windows,finish))&&!windows.some(([a,b])=>a<=f.startMs&&b>=duty.end);
        })?[stint.id]:[];
      })??[];
    }
    current.updatedMs=current.serverMs;
    sql.exec('INSERT OR REPLACE INTO plans VALUES (?,?)',entry,JSON.stringify(current));
    queue(sql,entry,current,current.serverMs);
  }
  function participants(key:EntryKey,members?:ReadonlySet<string>){
    return roster.all().filter(p=>p.slotId===key.slotId&&p.carEntryId===key.carEntryId&&(!members||members.has(p.memberId)));
  }
  // Registration writes, including administrative removal, invalidate only impacted duties.
  function recheck(memberId:string,slotId?:string){
    for(const row of [...sql.exec('SELECT payload FROM plans')]){
      const {key}=JSON.parse(row.payload) as Snapshot;
      if(slotId&&slotId!==key.slotId)continue;
      const state=load(key);
      if(!state)continue;
      const {current,race}=state;
      if(current.race?.finished||!current.settings||!current.finalized&&!current.live)continue;
      const people=participants(key);
      const input=planningInput(race,people,[],current.settings);
      input.actual=Object.fromEntries(current.plan.stints.map(s=>[s.id,{startMs:s.from,endMs:s.to,laps:0}]));
      const affected=new Set(validate(current.plan,input).filter(v=>v.memberId===memberId&&v.stintId).map(v=>v.stintId!));
      if(!affected.size)continue;
      Object.assign(current,withdraw(current.plan,memberId,current.serverMs,!!current.live,affected,current.race?.index));
      persist(current,memberId,'withdraw');
      broadcast(current);
    }
  }
  async function dispatch(actor:Actor,command:Command,members?:ReadonlySet<string>,training:Training[]=[]):Promise<Reply>{
    if(members&&!members.has(actor.memberId)||actor.teamId!==command?.key?.teamId)return {error:'forbidden'};
    const {key,commandId,baseVersion,inputRevision,action}=command;
    if(!label(commandId)||!Number.isSafeInteger(baseVersion)||baseVersion<0||
       !Number.isSafeInteger(inputRevision)||inputRevision<0)return invalid;
    if(![key.eventId,key.slotId,key.carEntryId,key.teamId].every(label))return invalid;
    const digest=await hash(JSON.stringify(command));
    let committed:Snapshot|undefined;
    const reply=storage.transactionSync<Reply>(()=>{
      const mine=roster.registration(actor.memberId,key.slotId);
      const guest=['checkIn','heartbeat','checkOut'].includes(action?.type);
      if(actor.role!=='chief'&&!guest&&(action?.type==='assign'||mine?.carEntryId!==key.carEntryId))return {error:'forbidden'};
      const entry=id(key);
      const params=[entry,actor.memberId,commandId];
      const cached=read<{digest:string;reply?:Snapshot}>('SELECT payload FROM replies WHERE entry=? AND member=? AND id=?',...params);
      if(cached)return cached.digest===digest?cached.reply??load(key)?.current??invalid:invalid;
      const state=load(key);
      if(!state)return invalid;
      const {current,race}=state;
      if(action?.type!=='answer'&&(current.version!==baseVersion||current.inputRevision!==inputRevision))
        return {error:'conflict',current};
      let event:RaceEvent|undefined;
      // A strategy that only asks for agreement is logged as 'ask' and keeps the version.
      let asking=false;
      if(action?.type==='answer'){
        const request=current.requests?.find(r=>r.id===action.requestId);
        if(!request||request.accepted!==undefined||request.version!==baseVersion)return {error:'expired'};
        if(request.memberId!==actor.memberId)return {error:'forbidden'};
        if(typeof action.accepted!=='boolean')return invalid;
        if(current.inputRevision!==inputRevision)return {error:'expired'};
        request.accepted=action.accepted;
      }
      else if(current.race?.finished&&action?.type!=='correction')return invalid;
      else if(guest||['spotter','release','correction'].includes(action?.type)){
        event=dutyEvent(current,action,actor,participants(key,members).map(p=>p.memberId));
        if(!event)return invalid;
      }else if(action?.type==='bind'){
        const source=verified();
        if(action.session!==null){
          refresh();
          if(active())return {error:'race-active'};
        }
        if(action.session!==null&&(!source||source.actor.teamId!==key.teamId||
           !participants(key,members).some(p=>p.memberId===source.actor.memberId)))return invalid;
        if(!activate(current,race,action.session,source?.sample))return invalid;
      }else if(action?.type==='race'){
        if(current.forecastRevision!==action.forecastRevision)return {error:'conflict',current};
        if(!action.event)return invalid;
        event={...action.event,at:current.serverMs};
        // Only a verified recorder produces driver and scored lap events.
        if(!['announce','entry','exit','finish','missed','cancel','confirm'].includes(event.type))return invalid;
        const fields=event.type==='announce'?['pace','position','pit','lap']:
          event.type==='confirm'?['stopId','regular']:event.type==='exit'?['reason']:[];
        if(Object.keys(event).some(k=>!['type','at',...fields].includes(k)))return invalid;
        if(event.type==='exit'&&event.reason&&!['driveThrough','penalty','repair','uncertain'].includes(event.reason))return invalid;
        if(!applyEvent(current,event))return invalid;
      }else if(action?.type==='replan'||action?.type==='ask'||action?.type==='strategy'){
        const people=participants(key,members);
        const strategy=action.type==='strategy';
        if(strategy&&(Object.keys(action).some(k=>!['type','candidate','ask'].includes(k))||
           action.ask!==undefined&&typeof action.ask!=='boolean'))return invalid;
        const next=strategy?adopt(current,action.candidate,people,race.rules?.fairShare===true):
          previewLive(current,{...action,type:'replan'});
        if('error' in next)return next;
        const input=planningInput(race,people,current.training??[],current.settings!);
        input.key=key;
        input.fixedDuties=duties(key);
        const rows=next.forecast.stints!;
        input.actual=Object.fromEntries(rows.map(row=>[row.id,row]));
        const future=new Set(rows.slice(current.race!.index+1).map(row=>row.id));
        const activePlan={stints:next.plan.stints.slice(0,rows.length)};
        const ask=asking=action.type==='ask'||strategy&&action.ask===true;
        let requested=false;
        next.exceptions=[];
        for(const v of validate(activePlan,input)){
          if(!v.stintId||!future.has(v.stintId)||['open-driver','open-spotter'].includes(v.code))continue;
          if(v.code!=='unavailable'||!v.memberId)return invalid;
          const i=rows.findIndex(row=>row.id===v.stintId),row=rows[i]!;
          const duty={memberId:v.memberId,stintId:v.stintId,start:row.startMs,end:row.endMs,
            role:activePlan.stints[i]!.driverId===v.memberId?'driver' as const:'spotter' as const};
          const granted=current.exceptions?.find(g=>agreed(g,duty,people.find(p=>p.memberId===v.memberId)?.windows??[],current.race!.finishMs));
          if(granted){next.exceptions.push(granted);continue}
          const need=exception(current,next,v.memberId,v.stintId,people.find(p=>p.memberId===v.memberId)?.windows??[]);
          if(!need)return invalid;
          if(ask&&consent(current,need,actor.memberId,false))continue;
          // Strategy adoption without the person's agreement stays conditional.
          if(!consent(current,need,actor.memberId,ask))return strategy&&!ask?{error:'consent-required'}:invalid;
          if(!ask)next.exceptions.push({memberId:need.memberId,stintId:need.stintId,role:need.role,start:need.start,end:need.end});
          requested=true;
        }
        if(ask&&!requested)return invalid;
        if(!ask)Object.assign(current,next);
      }else if(action?.type==='withdraw'){
        if(!mine||mine.carEntryId!==key.carEntryId)return invalid;
        roster.save({...mine,windows:[]});
        current.inputRevision=load(key)!.current.inputRevision;
        Object.assign(current,withdraw(current.plan,mine.memberId,current.serverMs,!!current.live,undefined,current.race?.index));
      }else if(action?.type==='assign'&&label(action.memberId)){
        const row=roster.registration(action.memberId,key.slotId);
        if(current.finalized||current.live||!row||members&&!members.has(action.memberId))return invalid;
        if(row.carEntryId!==null&&row.carEntryId!==key.carEntryId){
          const previous=load({...key,carEntryId:row.carEntryId});
          if(!previous||previous.current.finalized||previous.current.plan.stints.some(s=>
            s.driverId===row.memberId||s.spotterId===row.memberId))return invalid;
        }
        roster.save({...row,carEntryId:key.carEntryId});
        current.inputRevision=load(key)!.current.inputRevision;
      }else if(current.live||!action||!applyPlan(current,action,race,participants(key,members),training,duties(key)))return invalid;
      persist(current,actor.memberId,asking?'ask':action.type,event);
      // A repeated sign of life is harmless. It needs neither a stored reply nor a reload in every browser.
      if(action.type==='heartbeat')return current;
      sql.exec('INSERT INTO replies VALUES (?,?,?,?)',...params,JSON.stringify({digest,reply:guest?undefined:current}));
      sql.exec('DELETE FROM replies WHERE rowid<=(SELECT max(rowid) FROM replies)-CAST(? AS INTEGER)',String(KEPT_REPLIES));
      committed=current;
      return current;
    });
    if(committed)broadcast(committed);
    return reply;
  }
  function active(){
    return read<Snapshot>("SELECT payload FROM plans WHERE json_extract(payload,'$.live')=1 AND json_extract(payload,'$.race.binding') IS NOT NULL LIMIT 1");
  }
  function telemetry(actor:Actor,source:string){
    const m=verified()?.sample,key=active()?.key;
    if(!m||!key||key.teamId!==actor.teamId||roster.registration(actor.memberId,key.slotId)?.carEntryId!==key.carEntryId)return;
    const state=load(key);
    if(!state)return;
    const s=state.current;
    const last=s.race?.last;
    const events=observe(s,m,actor.memberId);
    let changed=false;
    storage.transactionSync(()=>{
      for(const event of events)if(applyEvent(s,event)){
        s.source=source;
        persist(s,actor.memberId,'race',event);
        changed=true;
      }
      if(!changed&&s.race?.last?.road&&JSON.stringify(last)!==JSON.stringify(s.race.last))
        sql.exec('UPDATE plans SET payload=? WHERE entry=?',JSON.stringify(s),id(key));
    });
    if(changed)broadcast(s);
  }
  async function desktop(actor:Actor){
    const key=active()?.key;
    if(!key||key.teamId!==actor.teamId)return null;
    const race=read<{rules?:{fairShare?:boolean}}>('SELECT payload FROM races WHERE slotId=?',key.slotId);
    const assigned=participants(key).map(p=>p.memberId);
    const current=await snapshot(key);
    const ids=new Set([...assigned,actor.memberId,...current.events.flatMap(e=>e.memberId?[e.memberId]:[])]);
    return {snapshot:current,availability:participants(key).map(({memberId,windows,maxDrive,maxActive,spotterOnly})=>
      ({memberId,windows,maxDrive,maxActive,spotterOnly})),fairShare:race?.rules?.fairShare===true,assigned,
      actor:{teamId:actor.teamId,role:actor.role,memberId:actor.memberId},
      people:[...ids].map(id=>({id,name:roster.profile(id).displayName}))};
  }
  async function answer(actor:Actor,requestId:string,version:number,accepted:boolean):Promise<Reply>{
    for(const row of sql.exec('SELECT payload FROM plans')){
      const s:Snapshot=JSON.parse(row.payload);
      if(s.key.teamId===actor.teamId&&s.requests?.some(r=>r.id===requestId))
        return dispatch(actor,{key:s.key,commandId:crypto.randomUUID(),inputRevision:s.inputRevision,
          baseVersion:version,action:{type:'answer',requestId,accepted}});
    }
    return {error:'expired'};
  }
  return {accept:acceptor(dispatch),answer,dispatch,snapshot,recheck,refresh,telemetry,active,desktop};
}
