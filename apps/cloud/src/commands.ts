import type {Actor,CloudStint,Command,EntryKey,Reply,Snapshot} from '../../../packages/protocol/src/cloud';
import {covers,hasForeignDuty,type ServiceBlock} from '../../../packages/planner/src/endurance/availability';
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
  function validate(key:EntryKey,plan:CloudStint[],start:number,end:number,members?:ReadonlySet<string>) {
    if(!Array.isArray(plan)||plan.length>512)return false;
    const booked:ServiceBlock[]=[];
    for(const row of sql.exec('SELECT payload FROM plans WHERE entry<>?',id(key))){
      const other:Snapshot=JSON.parse(row.payload);
      for(const s of other.plan.stints)for(const memberId of [s.driverId,s.spotterId])
        if(memberId)booked.push({key:other.key,memberId,interval:[s.from,s.to]});
    }
    const ids=new Set<string>();
    for(const s of plan){
      if(!label(s?.id)||ids.has(s.id)||!Number.isSafeInteger(s.from)||!Number.isSafeInteger(s.to)||
         s.from<start||s.to<=s.from||s.to>end||s.driverId!==null&&s.driverId===s.spotterId)return false;
      ids.add(s.id);
      start=s.to;
      for(const memberId of [s.driverId,s.spotterId]){
        if(memberId===null)continue;
        if(!label(memberId)||members&&!members.has(memberId))return false;
        const row=roster.registration(memberId,key.slotId);
        if(!row||row.carEntryId!==key.carEntryId||row.spotterOnly&&memberId===s.driverId||
          !covers(row.windows,s.from,s.to)||hasForeignDuty({key,memberId,interval:[s.from,s.to]},booked))return false;
      }
    }
    return true;
  }
  async function dispatch(actor:Actor,command:Command,members?:ReadonlySet<string>):Promise<Reply>{
    if(actor.role!=='chief'||actor.teamId!==command?.key?.teamId)return {error:'forbidden'};
    const {key,commandId,baseVersion,inputRevision,action}=command;
    if(!label(commandId)||!Number.isSafeInteger(baseVersion)||baseVersion<0||
       !Number.isSafeInteger(inputRevision)||inputRevision<0)return invalid;
    const digest=await hash(JSON.stringify(command));
    let committed:Snapshot|undefined;
    const reply=storage.transactionSync<Reply>(()=>{
      const entry=id(key);
      const params=[entry,actor.memberId,commandId];
      const cached=read<{digest:string;reply:Snapshot}>('SELECT payload FROM replies WHERE entry=? AND member=? AND id=?',...params);
      if(cached)return cached.digest===digest?cached.reply:invalid;
      const state=load(key);
      if(!state)return invalid;
      const {current,race}=state;
      if(current.version!==baseVersion||current.inputRevision!==inputRevision)return {error:'conflict',current};
      if(action?.type==='confirm'){
        if(!validate(key,action.plan,race.startMs,race.startMs+race.durationSec*1000,members))return invalid;
        current.plan.stints=action.plan.map(({id,driverId,spotterId,from,to})=>({id,driverId,spotterId,from,to}));
      }else if(action?.type==='assign'&&label(action.memberId)){
        const row=roster.registration(action.memberId,key.slotId);
        if(!row||members&&!members.has(action.memberId))return invalid;
        if(row.carEntryId!==null&&row.carEntryId!==key.carEntryId){
          const previous=load({...key,carEntryId:row.carEntryId});
          if(!previous||previous.current.plan.stints.some(s=>
            s.driverId===row.memberId||s.spotterId===row.memberId))return invalid;
        }
        roster.save({...row,carEntryId:key.carEntryId});
        current.inputRevision=load(key)!.current.inputRevision;
      }else return invalid;
      current.version++;
      current.updatedMs=current.serverMs;
      current.events.push({seq:++current.seq,memberId:actor.memberId,at:current.serverMs,type:action.type});
      sql.exec('INSERT OR REPLACE INTO plans VALUES (?,?)',entry,JSON.stringify(current));
      sql.exec('INSERT INTO replies VALUES (?,?,?,?)',...params,JSON.stringify({digest,reply:current}));
      if(action.type==='confirm'&&current.plan.stints.length)
        sql.exec('INSERT INTO outbox VALUES (?,?)',JSON.stringify([entry,current.version]),
          JSON.stringify({key:current.key,version:current.version,type:'test'}));
      committed=current;
      return current;
    });
    if(committed)broadcast(committed);
    return reply;
  }
  return {dispatch,snapshot};
}
