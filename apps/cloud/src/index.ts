import { identity, login, oauth, validWrite } from './auth';
import { uuid, type Env } from './env';
export { authenticate } from './auth';

export async function fetch(req: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(req.url);
  const get = req.method === 'GET';
  if (get && pathname === '/api/v1/health') return Response.json({ ok: true });
  if (get && (pathname === login || pathname === login + '/callback')) return oauth(req, env);
  const user = await identity(req, env);
  if (get && pathname === '/') {
    const de = req.headers.get('accept-language')?.startsWith('de');
    const label = user ? (de ? 'Angemeldet' : 'Signed in') :
      '<a href="' + login + '">' + (de ? 'Mit Discord anmelden' : 'Sign in with Discord') + '</a>';
    return new Response('<!doctype html><title>StintView</title>' + label,
      { headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-store' } });
  }
  if (!user) return new Response(null, { status: 401 });
  if (get && pathname === '/api/v1/session') {
    return Response.json({ csrf: user.csrf }, { headers: { 'cache-control': 'no-store' } });
  }
  if (!get && !validWrite(req, env, user)) return new Response(null, { status: 403 });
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
  return new Response(null, { status: 404 });
}

export default { fetch };
