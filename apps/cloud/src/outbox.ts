import type {Snapshot} from '../../../packages/protocol/src/cloud';
import {timeoutMs} from '../../../packages/planner/src/endurance/history';
import type {TeamStorage} from './team-schema';
import type {RaceSql} from './catalog';
import {schedule,type Reminder} from './reminders';

export type Notice=Reminder & {id:string;type:'arrival'|'shift'|'missing';sentAt:number};
type Batch={at:number;version:number;forecastRevision:number};
const keyOf=(r:Reminder)=>JSON.stringify([r.memberId,r.block]);

export function inbox(sql:RaceSql,memberId:string){
  return [...sql.exec("SELECT payload FROM notices WHERE member=? OR json_extract(payload,'$.type')='missing' ORDER BY rowid DESC",memberId)]
    .map(row=>JSON.parse(row.payload) as Notice);
}

// One wake-up per entry. Derive the actual deliveries from the committed plan inside
// the same transaction, including presence changes since the alarm was armed.
export function queue(sql:RaceSql,entry:string,s:Snapshot,now:number,deliver=false){
  const latest=new Map<string,Notice>();
  const missing=new Set<string>();
  for(const row of sql.exec('SELECT payload FROM notices WHERE entry=? ORDER BY rowid',entry)){
    const n=JSON.parse(row.payload) as Notice;
    if(n.type==='missing')missing.add(keyOf(n));
    else{
      latest.set(keyOf(n),n);
      missing.delete(keyOf(n));
    }
  }
  const contacts=new Map<string,number>();
  for(const e of s.events){
    if(e.type==='checkIn'||e.type==='heartbeat')contacts.set(e.memberId,e.at+timeoutMs);
    if(e.type==='checkOut')contacts.delete(e.memberId);
  }
  let at=Infinity;
  const members=new Set([...sql.exec('SELECT memberId AS payload FROM registrations WHERE slotId=?',s.key.slotId)].map(row=>row.payload));
  for(const r of schedule(s,now)){
    if(!members.has(r.memberId))continue;
    const key=keyOf(r),last=latest.get(key);
    // Each announced change starts a new attendance deadline, even when
    // the forecast returns to a previously announced time.
    const shifted=last&&Math.abs(last.start-r.start)>=300000;
    function post(type:Notice['type'],time:number){
      if(time>=r.end)return;
      if(!deliver||time>now){at=Math.min(at,time);return}
      const id=JSON.stringify([entry,key,type,r.version,r.forecastRevision,r.start]);
      const notice:Notice={...r,id,type,sentAt:now};
      sql.exec('INSERT OR IGNORE INTO notices VALUES (?,?,?,?)',id,entry,r.memberId,JSON.stringify(notice));
    }
    if(!last)post('arrival',r.remindAt);
    else if(shifted)post('shift',now);
    if(!missing.has(key)||shifted)post('missing',Math.max(r.dueAt,contacts.get(r.memberId)??0));
  }
  if(Number.isFinite(at)){
    const batch:Batch={at,version:s.version,forecastRevision:s.forecastRevision};
    sql.exec('INSERT OR REPLACE INTO outbox VALUES (?,?)',entry,JSON.stringify(batch));
  }else sql.exec('DELETE FROM outbox WHERE id=?',entry);
}

export function outbox(storage:TeamStorage){
  const {sql}=storage;
  function next(){
    const row=[...sql.exec("SELECT min(json_extract(payload,'$.at')) AS payload FROM outbox")][0];
    return row?.payload==null?Infinity:Number(row.payload);
  }
  async function drain(nowMs:number){
    storage.transactionSync(()=>{
      for(const row of [...sql.exec("SELECT id AS carEntryId,payload FROM outbox WHERE json_extract(payload,'$.at')<=CAST(? AS INTEGER)",String(nowMs))]){
        const entry=row.carEntryId,batch=JSON.parse(row.payload) as Batch;
        const plan=[...sql.exec('SELECT payload FROM plans WHERE entry=?',entry)][0];
        if(!plan){sql.exec('DELETE FROM outbox WHERE id=?',entry);continue}
        const s=JSON.parse(plan.payload) as Snapshot;
        queue(sql,entry,s,nowMs,batch.version===s.version&&batch.forecastRevision===s.forecastRevision);
      }
    });
  }
  return {next,drain};
}
