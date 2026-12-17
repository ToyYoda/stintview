import { authenticate, type Actor } from './auth';
import { races, type RaceSql } from './catalog';
import type { MemberEnv } from './members';
import type { EntryKey } from '../../../packages/planner/src/endurance/events';
import { mergeWindows, parseWindow } from '../../../packages/planner/src/endurance/availability';

type Profile = {displayName:string; maxDrive:number; maxActive:number};
type Registration = Omit<Profile,'displayName'> & {
  slotId:string; memberId:string; windows:[number,number][]; spotterOnly:boolean;
  carEntryId:string|null;
};
const positive = (n: unknown) => typeof n==='number' && Number.isSafeInteger(n) && n>0;
const invalid = () => new Response(null,{status:422});

export function entries(sql: RaceSql) {
  sql.exec('CREATE TABLE IF NOT EXISTS profiles(memberId TEXT PRIMARY KEY,payload TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS registrations(memberId TEXT,slotId TEXT,payload TEXT NOT NULL,PRIMARY KEY(memberId,slotId))');
  function forget(memberId:string) {
    sql.exec('DELETE FROM profiles WHERE memberId=?',memberId);
    sql.exec('DELETE FROM registrations WHERE memberId=?',memberId);
  }
  function read<T>(query:string,...params:string[]): T[] {
    return Array.from(sql.exec(query,...params),row=>JSON.parse(row.payload));
  }
  function profile(memberId:string):Profile {
    return read<Profile>('SELECT payload FROM profiles WHERE memberId=?',memberId)[0] ??
      {displayName:'',maxDrive:2,maxActive:3};
  }
  function registration(id:string,slot:string) {
    return read<Registration>('SELECT payload FROM registrations WHERE memberId=? AND slotId=?',id,slot)[0];
  }
  function save(row:Registration) {
    sql.exec('INSERT OR REPLACE INTO registrations VALUES (?,?,?)',row.memberId,row.slotId,JSON.stringify(row));
  }
  async function assign(actor:Actor,key:EntryKey,memberId:string):Promise<void> {
    if (actor.role!=='chief' || actor.teamId!==key?.teamId) throw new Response(null,{status:403});
    if (typeof key.slotId!=='string' || typeof key.carEntryId!=='string') throw invalid();
    const [race] = read<{eventId:string}>('SELECT payload FROM races JOIN entries USING(slotId) WHERE slotId=? AND carEntryId=?',
      key.slotId,key.carEntryId);
    const row = registration(memberId,key.slotId);
    if (!row || !race || race.eventId!==key.eventId) throw invalid();
    save({...row,carEntryId:key.carEntryId});
  }
  return {forget,profile,registration,save,assign,
    all:()=>read<Registration>('SELECT payload FROM registrations')};
}

export async function rosterRequest(req:Request,env:MemberEnv,sql:RaceSql) {
  const actor = await authenticate(req,env);
  if (!actor) return new Response(null,{status:403});
  races(env,sql);
  const store = entries(sql);
  const {memberId,role,teamId} = actor;
  const {results} = await env.DB.prepare('SELECT memberId,role FROM members WHERE teamId=?')
    .bind(teamId).all<{memberId:string;role:string}>();
  const ids = new Set(results.map(m=>m.memberId));
  if (!ids.has(memberId)) return new Response(null,{status:403});
  const profile = store.profile(memberId);
  if (req.method==='GET') {
    const members = results.map(m=>({...m,displayName:store.profile(m.memberId).displayName}));
    return Response.json({memberId,role,profile,members,registrations:store.all().filter(r=>ids.has(r.memberId))},
      {headers:{'cache-control':'no-store'}});
  }
  const body = await req.json().catch(()=>null);
  if (!body) return invalid();
  try {
    if (body.type==='assign') {
      if (!ids.has(body.memberId)) return invalid();
      await store.assign(actor,body.key,body.memberId);
    } else if (body.type==='profile') {
      const {displayName,maxDrive,maxActive} = body;
      if (typeof displayName!=='string' || !displayName.trim() || displayName.length>80 ||
        !positive(maxDrive) || !positive(maxActive)) return invalid();
      sql.exec('INSERT OR REPLACE INTO profiles VALUES (?,?)',memberId,
        JSON.stringify({displayName:displayName.trim(),maxDrive,maxActive}));
    } else if (body.type==='register') {
      const {slotId,windows,zone,maxDrive=profile.maxDrive,maxActive=profile.maxActive,spotterOnly=false} = body;
      if (typeof slotId!=='string' || !Array.isArray(windows) || windows.length>128 ||
        !positive(maxDrive) || !positive(maxActive) || typeof spotterOnly!=='boolean' ||
        ![...sql.exec('SELECT payload FROM races WHERE slotId=?',slotId)].length) return invalid();
      const previous = store.registration(memberId,slotId);
      store.save({slotId,memberId,maxDrive,maxActive,spotterOnly,carEntryId:previous?.carEntryId ?? null,
        windows:mergeWindows(windows.map(w=>parseWindow(w,zone)))});
    } else return invalid();
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof RangeError) return invalid();
    throw error;
  }
  return new Response(null,{status:204});
}
