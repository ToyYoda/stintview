import { authenticate, identity, login, oauth, validWrite } from './auth';
import { stream } from './pilot';
import { catalog } from './catalog';
import { uuid } from './env';
import { devices } from './devices';
import { CleanupPending, privacy } from './privacy';
import { members, Forbidden, type MemberEnv } from './members';
export { TeamObject } from './team-object';
export { authenticate } from './auth';

export async function fetch(req: Request, env: MemberEnv): Promise<Response> {
  const { pathname } = new URL(req.url);
  const get = req.method === 'GET';
  if (get && pathname === '/api/v1/health') return Response.json({ ok: true });
  if (get && (pathname === login || pathname === login + '/callback')) return oauth(req, env);
  if (req.method === 'POST' && pathname.startsWith('/api/v1/devices/'))
    return devices(req, env, pathname.slice('/api/v1/devices/'.length));
  const route = /^\/api\/v1\/teams\/([^/]+)\/stream$/.exec(pathname);
  if (get && route) return stream(req, env, route[1]!);
  const user = await identity(req, env);
  if (get && pathname === '/api/v1/devices' && user) {
    const rows = await env.DB.prepare('SELECT deviceId FROM devices WHERE userId=? AND tokenHash IS NOT NULL')
      .bind(user.userId).all();
    return Response.json(rows.results, { headers: { 'cache-control': 'no-store' } });
  }
  if (get && pathname === '/') {
    const de = req.headers.get('accept-language')?.startsWith('de');
    const label = user ? (de ? 'Angemeldet' : 'Signed in') :
      '<a href="' + login + '">' + (de ? 'Mit Discord anmelden' : 'Sign in with Discord') + '</a>';
    const join = user ? `<button hidden id="join">${de ? 'Team beitreten' : 'Join team'}</button>` : '';
    const script = `<script>
      const pair = new URLSearchParams(location.hash.slice(1)).get('pair');
      if (pair) {
        sessionStorage.setItem('pair',pair);
        history.replaceState(null,'','/');
      }
      if (document.getElementById('join') && sessionStorage.getItem('pair')) {
        const approve = document.createElement('button');
        approve.textContent = '${de ? 'Nur eigenen PC koppeln' : 'Pair only your own PC'}';
        document.body.append(approve);
        approve.onclick = async () => {
          try {
            const { csrf } = await (await fetch('/api/v1/session')).json();
            const result = await fetch('/api/v1/devices/approve',{method:'POST',headers:{'x-csrf-token':csrf},
              body:JSON.stringify({code:sessionStorage.getItem('pair')})});
            if (!result.ok) throw Error();
            sessionStorage.removeItem('pair');
            approve.disabled = true;
            approve.textContent = '${de ? 'Bestätigt' : 'Approved'}';
          } catch { approve.textContent = '${de ? 'Kopplung fehlgeschlagen' : 'Pairing failed'}'; }
        };
      }
      const code = new URLSearchParams(location.hash.slice(1)).get('invite');
      if (code) {
        sessionStorage.setItem('invite',code);
        history.replaceState(null,'','/');
      }
      const button = document.getElementById('join');
      if (button && sessionStorage.getItem('invite')) {
        button.hidden = false;
        button.onclick = async () => {
          try {
            const { csrf } = await (await fetch('/api/v1/session')).json();
            const result = await fetch('/api/v1/join',{method:'POST',headers:{'x-csrf-token':csrf},
              body:JSON.stringify({code:sessionStorage.getItem('invite')})});
            if (!result.ok) throw Error();
            sessionStorage.removeItem('invite');
            button.disabled = true;
            button.textContent = '${de ? 'Beigetreten' : 'Joined'}';
          } catch { button.textContent = '${de ? 'Beitritt fehlgeschlagen' : 'Join failed'}'; }
        };
      }
    </script>`;
    return new Response('<!doctype html><title>StintView</title>' + label + join + script,
      { headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-store',
        'content-security-policy': "frame-ancestors 'none'" } });
  }
  if (!user) return new Response(null, { status: 401 });
  if (get && pathname === '/api/v1/session') {
    return Response.json({ csrf: user.csrf }, { headers: { 'cache-control': 'no-store' } });
  }
  if (!get && !validWrite(req, env, user)) return new Response(null, { status: 403 });
  if (/^\/api\/v1\/catalog(?:\/|$)/.test(pathname))
    return catalog(req,env,user.discordId === env.ADMIN_DISCORD_ID);
  if (get && pathname === '/api/v1/teams') {
    const rows = await env.DB.prepare('SELECT teamId,name,role,memberId FROM teams JOIN members USING(teamId) WHERE userId=?')
      .bind(user.userId).all();
    return Response.json(rows.results,{headers:{'cache-control':'no-store'}});
  }
  const raceRoute = /^\/api\/v1\/teams\/([^/]+)\/(?:races|roster)$/.exec(pathname);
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
  if (req.method === 'POST' && pathname === '/api/v1/teams') {
    if (user.discordId !== env.ADMIN_DISCORD_ID) return new Response(null, { status: 403 });
    const data = await req.json().catch(() => null);
    const name = typeof data?.name === 'string' && data.name.trim();
    if (!name || name.length > 100) return new Response(null, { status: 422 });
    const teamId = uuid(env);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO teams(teamId,name) VALUES (?,?)').bind(teamId, name),
      env.DB.prepare("INSERT INTO members(memberId,teamId,userId,role) VALUES (?,?,?,'chief')")
        .bind(uuid(env), teamId, user.userId),
    ]);
    return Response.json({ teamId }, { status: 201 });
  }
  if (req.method === 'POST') {
    const access = members(env);
    try {
      if (pathname === '/api/v1/erase') {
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
        return Response.json(await access.join(user.userId, data.code));
      }
      const op = /^\/api\/v1\/teams\/[^/]+\/(invite|revoke)$/.exec(pathname);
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
        await access.revoke(actor, data.memberId);
        return new Response(null, { status: 204 });
      }
    } catch (error) {
      if (error instanceof CleanupPending) return new Response(null, { status: 202 });
      return new Response(null, { status: error instanceof Forbidden ? 403 : 503 });
    }
  }
  return new Response(null, { status: 404 });
}

export default { fetch, scheduled: (_event: unknown, env: MemberEnv) => privacy(env).retry() };
