import {teamSchema} from './team-schema';
import { authenticate } from './auth';
import { races, type RaceSql } from './catalog';
import type { MemberEnv } from './members';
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
  teamSchema(sql);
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
  return {forget,profile,registration,save,
    all:()=>read<Registration>('SELECT payload FROM registrations')};
}

/**
 * A driver takes part in a start for one team only. Taking part means having at least one availability window.
 * Returns the name of the other team when the start is already taken there.
 */
export async function claimStart(env:MemberEnv,userId:string,teamId:string,slotId:string,
  race:{startMs:number;durationSec:number},taking:boolean):Promise<string|null> {
  if (!taking) {
    await env.DB.prepare('DELETE FROM starts WHERE userId=? AND slotId=? AND teamId=?').bind(userId,slotId,teamId).run();
    return null;
  }
  const endMs = race.startMs + race.durationSec*1000;
  await env.DB.prepare(`INSERT INTO starts VALUES (?,?,?,?,?) ON CONFLICT(userId,slotId)
    DO UPDATE SET startMs=excluded.startMs,endMs=excluded.endMs WHERE teamId=excluded.teamId`)
    .bind(userId,slotId,teamId,race.startMs,endMs).run();
  const owner = await env.DB.prepare('SELECT teamId,name FROM starts JOIN teams USING(teamId) WHERE userId=? AND slotId=?')
    .bind(userId,slotId).first<{teamId:string;name:string}>();
  return owner && owner.teamId!==teamId ? owner.name : null;
}

export async function rosterRequest(req:Request,env:MemberEnv,sql:RaceSql,changed?:(memberId:string,slotId:string)=>void) {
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
    if (body.type==='profile') {
      const {displayName,maxDrive=profile.maxDrive,maxActive=profile.maxActive} = body;
      if (typeof displayName!=='string' || !displayName.trim() || displayName.length>80 ||
        !positive(maxDrive) || !positive(maxActive)) return invalid();
      sql.exec('INSERT OR REPLACE INTO profiles VALUES (?,?)',memberId,
        JSON.stringify({displayName:displayName.trim(),maxDrive,maxActive}));
    } else if (body.type==='register') {
      const {slotId,windows,zone,maxDrive=profile.maxDrive,maxActive=profile.maxActive,spotterOnly=false} = body;
      const race = typeof slotId==='string' ? [...sql.exec('SELECT payload FROM races WHERE slotId=?',slotId)][0] : undefined;
      if (!race || !Array.isArray(windows) || windows.length>128 ||
        !positive(maxDrive) || !positive(maxActive) || typeof spotterOnly!=='boolean') return invalid();
      const merged = mergeWindows(windows.map(w=>parseWindow(w,zone)));
      const busy = await claimStart(env,actor.userId,teamId,slotId,JSON.parse(race.payload),merged.length>0);
      if (busy) return Response.json({error:'other-team',team:busy},{status:409});
      const previous = store.registration(memberId,slotId);
      store.save({slotId,memberId,maxDrive,maxActive,spotterOnly,carEntryId:previous?.carEntryId ?? null,windows:merged});
      changed?.(memberId,slotId);
    } else return invalid();
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof RangeError) return invalid();
    throw error;
  }
  return new Response(null,{status:204});
}
