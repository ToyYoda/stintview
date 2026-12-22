import type {Notice} from './outbox';
import { removeAccess } from './pilot';
import type {Snapshot} from '../../../packages/protocol/src/cloud';
import {history,scoredLaps} from '../../../packages/planner/src/endurance/history';
import type {RaceSql} from './catalog';
import {entries} from './entries';
import { hash, type Actor } from './auth';
import { Forbidden, members, type MemberEnv } from './members';

export class CleanupPending extends Error {}

export function privacy(env: MemberEnv) {
  const db = env.DB;
  const encode = (data: unknown) => new TextEncoder().encode(JSON.stringify(data));

  async function self(userId: string) {
    const [account, memberships, devices, former, bans, training] = await db.batch([
      db.prepare('SELECT userId,discordId,name,displayName,iracingName FROM users LEFT JOIN user_names USING(userId) LEFT JOIN user_profiles USING(userId) WHERE userId=?').bind(userId),
      db.prepare('SELECT memberId,teamId,role FROM members WHERE userId=?').bind(userId),
      db.prepare('SELECT deviceId FROM devices WHERE userId=? AND tokenHash IS NOT NULL').bind(userId),
      db.prepare('SELECT memberId,teamId FROM former_members WHERE userId=?').bind(userId),
      db.prepare('SELECT memberId,teamId FROM bans WHERE userId=?').bind(userId),
      db.prepare('SELECT training.* FROM training JOIN members USING(memberId) WHERE userId=?').bind(userId),
    ]);
    if (!account?.results.length) throw new Forbidden();
    const duties=[],reminders:Notice[]=[];
    for(const {teamId,memberId} of [...memberships?.results??[],...former?.results??[],...bans?.results??[]] as {teamId:string;memberId:string}[]){
      const result=await env.TEAMS?.getByName(String(teamId)).fetch(new Request('https://team/export'));
      if(!result?.ok)throw Error('sync');
      const {plans,notices}=await result.json() as ReturnType<typeof exportRecords>;
      reminders.push(...(notices??[]).filter(n=>n.memberId===memberId));
      for(const plan of plans){
        const segments=plan.duties.filter(row=>row.memberId===memberId);
        if(segments.length)duties.push({key:plan.key,segments,laps:plan.laps.byDriver[String(memberId)]??0});
      }
    }
    return encode({ account: account.results[0], memberships: memberships?.results,duties,reminders,
      training: training?.results, devices: devices?.results, former: former?.results, bans: bans?.results });
  }

  async function exportData(actor: Actor, scope: 'self' | 'team'): Promise<Uint8Array> {
    if (!await members(env).authorize(actor, actor.teamId)) throw new Forbidden();
    if (scope === 'self') return self(actor.userId);
    if (actor.role !== 'chief') throw new Forbidden();
    const team = await db.prepare('SELECT teamId,name FROM teams WHERE teamId=?').bind(actor.teamId).first();
    const response=await env.TEAMS?.getByName(actor.teamId).fetch(new Request('https://team/export'));
    if(!response?.ok)throw Error('sync');
    return encode({team,records:await response.json()});
  }

  async function retry(retryKey?: string) {
    const query = retryKey ? db.prepare('SELECT * FROM cleanup WHERE retryKey=?').bind(retryKey)
      : db.prepare('SELECT * FROM cleanup');
    const jobs = await query.all<{ memberId: string; teamId: string }>();
    let failed = false;
    for (const { memberId, teamId } of jobs.results) {
      try {
        // The object acknowledges only after cleaning its plans and cached replies.
        const result = await env.TEAMS?.getByName(teamId).fetch(new Request('https://team/revoke',
          { method: 'POST', body: memberId }));
        if (result?.status !== 204) throw Error('sync');
        await db.prepare('DELETE FROM cleanup WHERE memberId=?').bind(memberId).run();
      } catch {
        failed = true;
      }
    }
    if (failed) throw Error('sync');
  }

  // Only after a successful D1 commit. The scheduled handler retries without a session.
  async function afterCommit(key: string) {
    try {
      await retry(key);
    } catch {
      throw new CleanupPending();
    }
  }

  async function erase(userId: string): Promise<void> {
    const key = await hash(userId);
    // Persist only opaque routing data before the FK cascade removes all personal links.
    await removeAccess(env, { kind: 'erase', userId, key });
    await afterCommit(key);
  }

  return { self, exportData, erase, retry, afterCommit };
}

export function exportRecords(sql:RaceSql,now:number){
  const roster=entries(sql);
  const names=[...sql.exec("SELECT json_object('memberId',memberId,'displayName',displayName) AS payload FROM former_names UNION ALL SELECT json_object('memberId',memberId,'displayName',json_extract(payload,'$.displayName')) FROM profiles")]
    .map(r=>JSON.parse(r.payload));
  const plans=[...sql.exec('SELECT payload FROM plans')].map(r=>{
    const {key,version,plan,forecast,events,settings}=JSON.parse(r.payload) as Snapshot;
    const race=events.flatMap(e=>e.race?[e.race]:[]);
    return {key,version,plan,forecast,events,settings,duties:history(race,now),laps:scoredLaps(race)};
  });
  const notices=[...sql.exec('SELECT payload FROM notices')].map(r=>JSON.parse(r.payload) as Notice);
  return {names,plans,notices,registrations:roster.all()};
}

export function forgetRecords(sql:RaceSql,id:string,erase:boolean,recheck?:()=>void){
  const roster=entries(sql);
  if(erase)sql.exec('DELETE FROM former_names WHERE memberId=?',id);
  else sql.exec('INSERT OR IGNORE INTO former_names VALUES (?,?)',id,roster.profile(id).displayName);
  roster.forget(id);
  sql.exec('DELETE FROM receipts WHERE member=? OR id IN (SELECT id FROM notices WHERE member=?)',id,id);
  sql.exec('DELETE FROM notices WHERE member=?',id);
  recheck?.();
  sql.exec('DELETE FROM replies WHERE member=?',id);
  const anonymous='anonymous-'+crypto.randomUUID();
  function clean(s:Snapshot){
    s.exceptions=s.exceptions?.filter(g=>g.memberId!==id);
    s.requests=s.requests?.filter(r=>r.memberId!==id&&r.sender!==id);
    s.training=s.training?.filter(t=>t.memberId!==id);
    for(const settings of [s.settings,s.undo?.settings]){
      if(!settings)continue;
      settings.drivers=settings.drivers.filter(d=>d.memberId!==id);
      if(erase&&settings.registered?.includes(id))delete settings.registered;
    }
    if(!erase)return;
    if(s.formerNames)delete s.formerNames[id];
    for(const stint of [...s.plan.stints,...s.undo?.stints??[]]){
      if(stint.driverId===id)stint.driverId=anonymous;
      if(stint.spotterId===id)stint.spotterId=anonymous;
    }
    if(s.race?.driverId===id)s.race.driverId=anonymous;
    for(const event of s.events){
      if(event.memberId===id)event.memberId=anonymous;
      if(event.race&&'memberId' in event.race&&event.race.memberId===id)event.race.memberId=anonymous;
    }
    s.source=null;
  }
  for(const table of ['plans','replies']){
    for(const row of [...sql.exec('SELECT rowid AS carEntryId,payload FROM '+table)]){
      const data=JSON.parse(row.payload);
      if(table==='replies'&&!data.reply)continue;
      clean(data.reply??data);
      sql.exec('UPDATE '+table+' SET payload=? WHERE rowid=?',JSON.stringify(data),String(row.carEntryId));
    }
  }
}
