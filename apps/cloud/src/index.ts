import {allowed} from './push';
import { training } from './training';
import { desktopRoute, authenticate, identity, login, oauth, validWrite } from './auth';
import { stream } from './pilot';
import { catalog, syncCatalog } from './catalog';
import { uuid } from './env';
import { devices } from './devices';
import { CleanupPending, privacy } from './privacy';
import { members, Forbidden, type MemberEnv } from './members';
import { explanation } from './explain';
export { TeamObject } from './team-object';
export { authenticate } from './auth';

const forwarded = (req: Request) => {
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const name of ['cookie', 'x-csrf-token', 'origin']) { const v = req.headers.get(name); if (v) headers.set(name, v); }
  return headers;
};
/** A new member's roster name comes from the person's profile. */
export async function nameInTeam(env: MemberEnv, req: Request, userId: string, teamId: string) {
  const profile = await env.DB.prepare('SELECT displayName FROM user_profiles WHERE userId=?').bind(userId).first<{displayName:string}>();
  if (!profile) return;
  const path = '/api/v1/teams/' + encodeURIComponent(teamId) + '/roster';
  await env.TEAMS?.getByName(teamId).fetch(new Request(new URL(path, req.url), {
    method: 'POST', headers: forwarded(req), body: JSON.stringify({ type: 'profile', displayName: profile.displayName }),
  }));
}

export async function fetch(req: Request, env: MemberEnv): Promise<Response> {
  const { pathname } = new URL(req.url);
  const get = req.method === 'GET';
  if (get && pathname === '/api/v1/health') return Response.json({ ok: true });
  if (get && (pathname === login || pathname === login + '/callback')) return oauth(req, env);
  if (req.method === 'POST' && pathname.startsWith('/api/v1/devices/'))
    return devices(req, env, pathname.slice('/api/v1/devices/'.length));
  const stats = /^\/api\/v1\/teams\/([^/]+)\/training$/.exec(pathname);
  if (stats) return training(req,env,stats[1]!);
  const route = /^\/api\/v1\/teams\/([^/]+)\/stream$/.exec(pathname);
  if (get && route && !new URL(req.url).searchParams.has('planner')) return stream(req, env, route[1]!);
  const desktop=desktopRoute(req);
  if(desktop)return env.TEAMS?.getByName(desktop).fetch(req)??new Response(null,{status:503});
  const user = await identity(req, env);
  if (get && pathname === '/api/v1/devices' && user) {
    const rows = await env.DB.prepare('SELECT deviceId FROM devices WHERE userId=? AND tokenHash IS NOT NULL')
      .bind(user.userId).all();
    return Response.json(rows.results, { headers: { 'cache-control': 'no-store' } });
  }
  if (!user) return new Response(null, { status: 401 });
  if (get && pathname === '/api/v1/session') {
    const profile = await env.DB.prepare('SELECT displayName,iracingName FROM user_profiles WHERE userId=?').bind(user.userId)
      .first<{displayName:string;iracingName:string}>();
    return Response.json({ userId:user.userId,name:user.name,profile:profile??{displayName:user.name??'',iracingName:''},pushKey:env.VAPID_PRIVATE?env.VAPID_PUBLIC:undefined,csrf: user.csrf, admin: user.discordId === env.ADMIN_DISCORD_ID }, { headers: { 'cache-control': 'no-store' } });
  }
  if (!get && !validWrite(req, env, user)) return new Response(null, { status: 403 });
  if (/^\/api\/v1\/catalog(?:\/|$)/.test(pathname))
    return catalog(req,env,user.discordId === env.ADMIN_DISCORD_ID);
  if(req.method==='POST'&&pathname==='/api/v1/logout'){
    const endpoint=(await req.json().catch(()=>null))?.endpoint;
    await env.DB.batch([
      env.DB.prepare('DELETE FROM subscriptions WHERE subscription=? AND memberId IN (SELECT memberId FROM members WHERE userId=?)')
        .bind(typeof endpoint==='string'?endpoint:'',user.userId),
      env.DB.prepare('DELETE FROM sessions WHERE userId=? AND csrf=?').bind(user.userId,user.csrf)
    ]);
    return new Response(null,{status:204,headers:{'set-cookie':'__Host-session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0'}});
  }
  if(req.method==='POST'&&/^\/api\/v1\/teams\/[^/]+\/push$/.test(pathname)){
    const actor=await authenticate(req,env);
    if(!actor)return new Response(null,{status:403});
    const body=await req.json().catch(()=>null);
    if(!allowed(body?.endpoint)||typeof body.enabled!=='boolean'||body.enabled&&(!env.VAPID_PRIVATE||!env.VAPID_PUBLIC))
      return new Response(null,{status:422});
    const db=env.DB;
    if(body.enabled)await db.batch([
      db.prepare('DELETE FROM subscriptions WHERE subscription=? AND memberId IN (SELECT memberId FROM members WHERE userId<>?)')
        .bind(body.endpoint,user.userId),
      db.prepare('INSERT OR IGNORE INTO subscriptions VALUES (?,?)').bind(actor.memberId,body.endpoint)
    ]);
    else await db.prepare('DELETE FROM subscriptions WHERE memberId=? AND subscription=?').bind(actor.memberId,body.endpoint).run();
    return new Response(null,{status:204});
  }
  if (get && pathname === '/api/v1/tracks') {
    const rows = await env.DB.prepare('SELECT name,trackId FROM tracks').all();
    return Response.json(rows.results,{headers:{'cache-control':'no-store'}});
  }
  if (get && pathname === '/api/v1/teams') {
    const rows = await env.DB.prepare('SELECT teamId,name,role,memberId FROM teams JOIN members USING(teamId) WHERE userId=?')
      .bind(user.userId).all();
    return Response.json(rows.results,{headers:{'cache-control':'no-store'}});
  }
  if (req.method === 'POST' && /^\/api\/v1\/teams\/[^/]+\/explain$/.test(pathname)) return explanation(req, env);
  const raceRoute = /^\/api\/v1\/teams\/([^/]+)\/(?:races|roster|commands|snapshot|reminders|stream)$/.exec(pathname);
  if (raceRoute && (get || req.method === 'POST'))
    return env.TEAMS?.getByName(raceRoute[1]!).fetch(req) ?? new Response(null,{status:503});
  if (get && (pathname === '/api/v1/export' || /^\/api\/v1\/teams\/[^/]+\/export$/.test(pathname))) {
    const actor = await authenticate(req, env);
    if (!actor && pathname !== '/api/v1/export') return new Response(null, { status: 403 });
    const data = privacy(env);
    try {
      const bytes = actor ? await data.exportData(actor, 'team') : await data.self(user.userId);
      return new Response(new Uint8Array(bytes), { headers: {
        'content-type': 'application/json', 'cache-control': 'no-store',
        'content-disposition': 'attachment; filename="export.json"',
      } });
    } catch (error) {
      return new Response(null, { status: error instanceof Forbidden ? 403 : 503 });
    }
  }
  if (req.method === 'POST' && pathname === '/api/v1/profile') {
    // One name for all teams. Each team keeps its copy in its roster, so the name is sent to every team.
    const data = await req.json().catch(() => null);
    const displayName = typeof data?.displayName === 'string' && data.displayName.trim();
    const iracingName = typeof data?.iracingName === 'string' ? data.iracingName.trim() : '';
    if (!displayName || displayName.length > 80 || iracingName.length > 80) return new Response(null, { status: 422 });
    await env.DB.prepare(`INSERT INTO user_profiles VALUES (?,?,?) ON CONFLICT(userId) DO UPDATE SET
      displayName=excluded.displayName,iracingName=excluded.iracingName`).bind(user.userId, displayName, iracingName).run();
    const teams = await env.DB.prepare('SELECT teamId FROM members WHERE userId=?').bind(user.userId).all<{teamId:string}>();
    for (const { teamId } of teams.results) {
      const path = '/api/v1/teams/' + encodeURIComponent(teamId) + '/roster';
      await env.TEAMS?.getByName(teamId).fetch(new Request(new URL(path, req.url), {
        method: 'POST', headers: forwarded(req), body: JSON.stringify({ type: 'profile', displayName }),
      }));
    }
    return new Response(null, { status: 204 });
  }
  if (req.method === 'POST' && pathname === '/api/v1/teams') {
    // Every signed-in person may found teams; a cap keeps strangers from filling the database.
    const owned = await env.DB.prepare("SELECT count(*) AS n FROM members WHERE userId=? AND role='chief'").bind(user.userId).first<{n:number}>();
    if ((owned?.n ?? 0) >= 10) return new Response(null, { status: 429 });
    const data = await req.json().catch(() => null);
    const name = typeof data?.name === 'string' && data.name.trim();
    if (!name || name.length > 100) return new Response(null, { status: 422 });
    const teamId = uuid(env);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO teams(teamId,name) VALUES (?,?)').bind(teamId, name),
      env.DB.prepare("INSERT INTO members(memberId,teamId,userId,role) VALUES (?,?,?,'chief')")
        .bind(uuid(env), teamId, user.userId),
    ]);
    await nameInTeam(env, req, user.userId, teamId);
    return Response.json({ teamId }, { status: 201 });
  }
  if (req.method === 'POST') {
    const access = members(env);
    try {
      if (pathname === '/api/v1/erase') {
        const teams = await access.abandoned(user.userId);
        if (teams.length) return Response.json({ error: 'transfer-required', teams }, { status: 409 });
        await privacy(env).erase(user.userId);
        return new Response(null, { status: 204 });
      }
      if (/^\/api\/v1\/teams\/[^/]+\/leave$/.test(pathname)) {
        const actor = await authenticate(req, env);
        if (!actor) throw new Forbidden();
        await privacy(env).afterCommit(await access.leave(actor));
        return new Response(null, { status: 204 });
      }
      if (pathname === '/api/v1/join') {
        const data = await req.json().catch(() => null);
        if (typeof data?.code !== 'string') return new Response(null, { status: 422 });
        const joined = await access.join(user.userId, data.code);
        const teamId = (joined as {teamId?:unknown})?.teamId;
        if (typeof teamId === 'string') await nameInTeam(env, req, user.userId, teamId);
        return Response.json(joined);
      }
      const op = /^\/api\/v1\/teams\/[^/]+\/(invite|revoke|transfer)$/.exec(pathname);
      if (op) {
        const actor = await authenticate(req, env);
        if (!actor) throw new Forbidden();
        if (op[1] === 'invite') {
          const code = await access.rotate(actor);
          return Response.json({ url: env.ORIGIN + '/#invite=' + encodeURIComponent(code) },
            { headers: { 'cache-control': 'no-store' } });
        }
        const data = await req.json().catch(() => null);
        if (typeof data?.memberId !== 'string') return new Response(null, { status: 422 });
        if (op[1] === 'transfer') await access.transfer(actor, data.memberId);
        else await access.revoke(actor, data.memberId);
        return new Response(null, { status: 204 });
      }
    } catch (error) {
      if (error instanceof CleanupPending) return new Response(null, { status: 202 });
      return new Response(null, { status: error instanceof Forbidden ? 403 : 503 });
    }
  }
  return new Response(null, { status: 404 });
}

const catalogCron = '0 4 * * *';
// Every 15 minutes: cleanup. Daily (and at self-host start): the shared race list.
export default { fetch, scheduled: (event: { cron?: string }, env: MemberEnv) =>
  event.cron === catalogCron ? syncCatalog(env) : privacy(env).retry() };
