import type {Actor,Command,EntryKey,Reply,Snapshot} from '../../../packages/protocol/src/cloud';
import {applyPlan,withdraw} from './plan-actions';
import {planningInput,type Training} from '../../../packages/planner/src/endurance/draft';
import {validate} from '../../../packages/planner/src/endurance/rules';
import type {ServiceBlock} from '../../../packages/planner/src/endurance/availability';
import {hash} from './auth';
import {entries} from './entries';
import type {TeamStorage} from './team-schema';

const label=(v:unknown):v is string=>typeof v==='string' && v.length>0 && v.length<=256;
const id=(k:EntryKey)=>JSON.stringify([k.teamId,k.eventId,k.slotId,k.carEntryId]);
const invalid={error:'invalid'} as const;

export function commands(storage:TeamStorage,now:()=>number,broadcast:(s:Snapshot)=>void) {
  const {sql}=storage;
  const roster=entries(sql);
  function read<T>(query:string,...params:string[]):T|undefined {
    const row=[...sql.exec(query,...params)][0];
    return row && JSON.parse(row.payload);
  }
  function load(key:EntryKey) {
    const {teamId,eventId,slotId,carEntryId}=key;
    if(![teamId,eventId,slotId,carEntryId].every(label))return;
    const race=read<{eventId:string;startMs:number;durationSec:number}>(
      'SELECT payload FROM races JOIN entries USING(slotId) WHERE slotId=? AND carEntryId=?',slotId,carEntryId);
    if(!race || race.eventId!==eventId)return;
    const inputRevision=read<number>('SELECT revision AS payload FROM revisions WHERE slotId=?',slotId)??0;
    const saved=read<Snapshot>('SELECT payload FROM plans WHERE entry=?',id(key));
    const current:Snapshot={key:{teamId,eventId,slotId,carEntryId},version:0,seq:0,forecastRevision:0,
      source:null,updatedMs:0,plan:{stints:[]},forecast:{starts:[]},events:[],...saved,inputRevision,serverMs:now()};
    return {current,race};
  }
  async function snapshot(key:EntryKey):Promise<Snapshot>{
    const state=load(key);
    if(!state)throw new Response(null,{status:422});
    return state.current;
  }
  function duties(key:EntryKey){
    const booked:ServiceBlock[]=[];
    for(const row of sql.exec('SELECT payload FROM plans WHERE entry<>?',id(key))){
      const other:Snapshot=JSON.parse(row.payload);
      for(const s of other.plan.stints)for(const memberId of [s.driverId,s.spotterId])
        if(memberId)booked.push({key:other.key,memberId,interval:[s.from,s.to]});
    }
    return booked;
  }
  function persist(current:Snapshot,memberId:string,type:Command['action']['type']){
    const entry=id(current.key);
    current.version++;
    current.updatedMs=current.serverMs;
    current.events.push({seq:++current.seq,memberId,at:current.serverMs,type});
    sql.exec('INSERT OR REPLACE INTO plans VALUES (?,?)',entry,JSON.stringify(current));
    sql.exec('DELETE FROM outbox WHERE id=?',entry);
    if(current.finalized&&current.canActivate||current.live)
      sql.exec('INSERT INTO outbox VALUES (?,?)',entry,JSON.stringify({key:current.key,version:current.version,type:'test'}));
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
      if(!current.settings||!current.finalized&&!current.live)continue;
      const people=participants(key);
      const input=planningInput(race,people,[],current.settings);
      input.actual=Object.fromEntries(current.plan.stints.map(s=>[s.id,{startMs:s.from,endMs:s.to,laps:0}]));
      const affected=new Set(validate(current.plan,input).filter(v=>v.memberId===memberId&&v.stintId).map(v=>v.stintId!));
      if(!affected.size)continue;
      Object.assign(current,withdraw(current.plan,memberId,current.serverMs,!!current.live,affected));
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
      if(actor.role!=='chief'&&(action?.type==='assign'||mine?.carEntryId!==key.carEntryId))return {error:'forbidden'};
      const entry=id(key);
      const params=[entry,actor.memberId,commandId];
      const cached=read<{digest:string;reply:Snapshot}>('SELECT payload FROM replies WHERE entry=? AND member=? AND id=?',...params);
      if(cached)return cached.digest===digest?cached.reply:invalid;
      const state=load(key);
      if(!state)return invalid;
      const {current,race}=state;
      if(current.version!==baseVersion||current.inputRevision!==inputRevision)return {error:'conflict',current};
      if(action?.type==='withdraw'){
        if(!mine||mine.carEntryId!==key.carEntryId)return invalid;
        roster.save({...mine,windows:[]});
        current.inputRevision=load(key)!.current.inputRevision;
        Object.assign(current,withdraw(current.plan,mine.memberId,current.serverMs,!!current.live));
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
      }else if(!action||!applyPlan(current,action,race,participants(key,members),training,duties(key)))return invalid;
      persist(current,actor.memberId,action.type);
      sql.exec('INSERT INTO replies VALUES (?,?,?,?)',...params,JSON.stringify({digest,reply:current}));
      committed=current;
      return current;
    });
    if(committed)broadcast(committed);
    return reply;
  }
  return {dispatch,snapshot,recheck};
}
