import { authenticate, hash, identity } from './auth';
import { deviceActor } from './devices';
import { time, type Env } from './env';

export async function training(req:Request,env:Env,teamId:string) {
  const status = (status:number) => new Response(null,{status});
  if (req.method === 'GET') {
    if (!await authenticate(req,env)) return status(await identity(req,env) ? 403 : 401);
    const rows = await env.DB.prepare('SELECT training.* FROM training JOIN members USING(memberId) WHERE teamId=?')
      .bind(teamId).all();
    return Response.json(rows.results,{headers:{'cache-control':'no-store'}});
  }
  const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token || req.method !== 'POST') return status(401);
  const actor = await deviceActor(env,token,teamId);
  if (!actor) return status(403);
  const body = await req.json().catch(()=>null) as Record<string,unknown>|null;
  const {trackName,...rest} = body ?? {};
  if (!body || Object.keys(rest).length !== 7 || trackName!==undefined && (typeof trackName!=='string' || trackName.length>160)) return status(422);
  const {track,car,pace,litresPerLap,samples,source,at} = rest;
  const id = (v:unknown):v is number => typeof v==='number' && Number.isSafeInteger(v) && v>0;
  if (!id(track)||!id(car)||!id(samples)||samples>100||!id(at)||at>time(env)+60000 ||
      typeof pace!=='number'||!(pace>10 && pace<1800) ||
      !(litresPerLap===null || typeof litresPerLap==='number' && litresPerLap>0 && litresPerLap<=1000) ||
      !(source==='ibt'||source==='live'||source==='mixed')) return status(422);
  const result = await env.DB.prepare(`INSERT INTO training
    SELECT memberId,?,?,?,?,?,?,? FROM members JOIN devices USING(userId) WHERE memberId=? AND tokenHash=?
    ON CONFLICT(memberId,track,car) DO UPDATE SET pace=excluded.pace,litresPerLap=excluded.litresPerLap,
      samples=excluded.samples,source=excluded.source,at=excluded.at WHERE excluded.at>=training.at`)
    .bind(track,car,pace,litresPerLap,samples,source,at,actor.memberId,await hash(token)).run();
  // The layout name lets the planner find the TrackID of a race from the race list.
  if (result.success && result.meta.changes && typeof trackName==='string' && trackName.trim())
    await env.DB.prepare('INSERT OR REPLACE INTO tracks VALUES (?,?)').bind(trackKey(trackName),track).run();
  return status(result.success ? 204 : 503);
}

/** "Name – Config" (iRacing) and "Name · Config" (race list) become the same key. */
export const trackKey=(name:string)=>name.toLowerCase().split(/\s+[–·-]\s+/).map(x=>x.trim()).filter(Boolean).join('|');
