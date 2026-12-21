import {fresh} from './requests';
import type {Snapshot} from '../../../packages/protocol/src/cloud';
import type {TeamStorage} from './team-schema';
import type {RaceSql} from './catalog';
import {OVERTIME_MS} from './live';
import {OVERDUE_MS} from '../../../packages/planner/src/endurance/live';
import {schedule,type Reminder} from './reminders';

export type Notice=Reminder & {id:string;type:'arrival'|'shift'|'missing'|'early';sentAt:number};
type Batch={at:number;version:number;forecastRevision:number};
/** The earliest check-in that counts for a duty, like the check-in before the race. */
const CHECK_IN_MS=3600000;
const keyOf=(r:Reminder)=>JSON.stringify([r.memberId,r.block]);

export function acknowledge(sql:RaceSql,member:string,id:string){
  if(!inbox(sql,member).some(n=>n.id===id))return false;
  sql.exec('INSERT INTO receipts(id,member,seen) VALUES (?,?,1) ON CONFLICT(id,member) DO UPDATE SET seen=1',id,member);
  return true;
}
export function inbox(sql:RaceSql,memberId:string){
  return [...sql.exec("SELECT json_set(payload,'$.delivery',coalesce(status,'queued'),'$.seen',coalesce(seen,0)) AS payload FROM notices n LEFT JOIN receipts r ON n.id=r.id AND r.member=? WHERE n.member=? OR json_extract(payload,'$.type')='missing' ORDER BY n.rowid DESC",memberId,memberId)]
    .map(row=>JSON.parse(row.payload) as Notice);
}

// One wake-up per entry. Derive the actual deliveries from the committed plan inside
// the same transaction, including presence changes since the alarm was armed.
export function queue(sql:RaceSql,entry:string,s:Snapshot,now:number,deliver=false,posted:Notice[]=[]){
  const latest=new Map<string,Notice>();
  const missing=new Set<string>();
  for(const row of sql.exec('SELECT payload FROM notices WHERE entry=? ORDER BY rowid',entry)){
    const n=JSON.parse(row.payload) as Notice;
    if(n.type==='early')continue;
    if(n.type==='missing')missing.add(keyOf(n));
    else{
      latest.set(keyOf(n),n);
      missing.delete(keyOf(n));
    }
  }
  const contacts=new Map<string,number>();
  for(const e of s.events){
    if(e.type==='checkIn'||e.type==='heartbeat')contacts.set(e.memberId,e.at);
    if(e.type==='checkOut')contacts.delete(e.memberId);
  }
  let at=Infinity;
  if(s.live&&s.race){
    // Without any event the forecast still has to follow an overdue stop and end a forgotten race.
    const {finishMs}=s.race,end=s.forecast.stints?.[s.race.index]?.endMs??finishMs;
    const overdue=end+OVERDUE_MS;
    at=end<finishMs&&overdue>now&&overdue<finishMs?overdue:Math.max(now+1000,finishMs+OVERTIME_MS);
  }
  const members=new Set([...sql.exec('SELECT memberId AS payload FROM registrations WHERE slotId=?',s.key.slotId)].map(row=>row.payload));
  for(const r of s.requests??[]){
    if(r.accepted!==undefined||!fresh({...s,serverMs:now},r)||!members.has(r.memberId))continue;
    if([...sql.exec('SELECT id FROM notices WHERE id=?',r.id)].length)continue;
    if(!deliver){at=Math.min(at,now);continue}
    const n:Notice={key:s.key,id:r.id,type:'early',sentAt:now,block:r.stintId,memberId:r.memberId,
      start:r.start,end:r.end,remindAt:now,dueAt:r.arrival,version:r.version,forecastRevision:r.forecastRevision};
    sql.exec('INSERT INTO notices VALUES (?,?,?,?)',r.id,entry,r.memberId,JSON.stringify(n));
    posted.push(n);
  }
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
      posted.push(notice);
      sql.exec('INSERT OR IGNORE INTO notices VALUES (?,?,?,?)',id,entry,r.memberId,JSON.stringify(notice));
    }
    if(!last)post('arrival',r.remindAt);
    else if(shifted)post('shift',now);
    // A check-in for this duty stands until check-out, even if the phone is locked afterwards.
    const contact=contacts.get(r.memberId);
    if((!missing.has(key)||shifted)&&!(contact!==undefined&&contact>=r.start-CHECK_IN_MS))post('missing',r.dueAt);
  }
  if(Number.isFinite(at)){
    const batch=JSON.stringify({at,version:s.version,forecastRevision:s.forecastRevision} satisfies Batch);
    // Unchanged wake-ups cost no write. Every check-in signal passes here once a minute.
    if(![...sql.exec('SELECT payload FROM outbox WHERE id=? AND payload=?',entry,batch)].length)
      sql.exec('INSERT OR REPLACE INTO outbox VALUES (?,?)',entry,batch);
  }else sql.exec('DELETE FROM outbox WHERE id=?',entry);
}

export function outbox(storage:TeamStorage){
  const {sql}=storage;
  function next(){
    const row=[...sql.exec("SELECT min(json_extract(payload,'$.at')) AS payload FROM outbox")][0];
    return row?.payload==null?Infinity:Number(row.payload);
  }
  async function drain(nowMs:number){
    const posted:Notice[]=[];
    storage.transactionSync(()=>{
      for(const row of [...sql.exec("SELECT id AS carEntryId,payload FROM outbox WHERE json_extract(payload,'$.at')<=CAST(? AS INTEGER)",String(nowMs))]){
        const entry=row.carEntryId,batch=JSON.parse(row.payload) as Batch;
        const plan=[...sql.exec('SELECT payload FROM plans WHERE entry=?',entry)][0];
        if(!plan){sql.exec('DELETE FROM outbox WHERE id=?',entry);continue}
        const s=JSON.parse(plan.payload) as Snapshot;
        queue(sql,entry,s,nowMs,batch.version===s.version&&batch.forecastRevision===s.forecastRevision,posted);
      }
    });
    return posted;
  }
  function current(n:Notice,now:number){
    const row=[...sql.exec('SELECT p.payload FROM plans p JOIN notices n ON n.entry=p.entry WHERE n.id=?',n.id)][0];
    if(!row)return false;
    const s=JSON.parse(row.payload) as Snapshot;
    if(n.type==='early')return !!s.requests?.some(r=>r.id===n.id&&r.accepted===undefined&&fresh({...s,serverMs:now},r));
    return s.version===n.version&&s.forecastRevision===n.forecastRevision&&schedule(s,now).some(r=>keyOf(r)===keyOf(n));
  }
  return {next,drain,current};
}
