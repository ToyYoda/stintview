import { time, uuid, type Env } from './env';

import type { Actor } from '../../../packages/protocol/src/cloud';
export type { Actor };
export type Identity = { userId: string; discordId: string; csrf: string; name: string | null };
export const login = '/api/v1/auth/discord';
const callback = login + '/callback';
const ttl = 7 * 86400;

export async function hash(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

// Signed sign-in state in the browser's own cookie. Strangers opening the login write nothing to the database.
async function signature(env: Env, value: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('oauth-state:' + env.DISCORD_CLIENT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

function cookie(req: Request, name: string) {
  const prefix = '__Host-' + name + '=';
  return req.headers.get('cookie')?.split(';').map(c => c.trim())
    .find(c => c.startsWith(prefix))?.slice(prefix.length);
}

function redirect(location: string, name: string, value: string, seconds: number) {
  return new Response(null, { status: 302, headers: {
    location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
    'set-cookie': '__Host-' + name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + seconds,
  } });
}

async function discordUser(env: Env, code: string) {
  const send = env.discord ?? globalThis.fetch;
  const token = await send('https://discord.com/api/oauth2/token', {
    method: 'POST', redirect: 'manual',
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code', code, redirect_uri: env.ORIGIN + callback }),
  });
  if (!token.ok) return null;
  const access = (await token.json())?.access_token;
  if (typeof access !== 'string' || !access) return null;
  const profile = await send('https://discord.com/api/users/@me', {
    redirect: 'manual', headers: { authorization: 'Bearer ' + access },
  });
  if (!profile.ok) return null;
  const user = await profile.json() as { id?: unknown; global_name?: unknown; username?: unknown } | null;
  if (typeof user?.id !== 'string' || !/^\d+$/.test(user.id)) return null;
  const shown = [user.global_name, user.username].find(v => typeof v === 'string' && v.trim());
  return { id: user.id, name: typeof shown === 'string' ? shown.trim().slice(0, 80) : null };
}

export async function oauth(req: Request, env: Env) {
  const { pathname, searchParams } = new URL(req.url);
  const db = env.DB;
  if (!env.DISCORD_CLIENT_SECRET || !env.DISCORD_CLIENT_ID) return new Response(null, { status: 503 });
  if (pathname === login) {
    const browser = uuid(env) + '.' + (time(env) + 300000);
    const state = await signature(env, browser);
    const params = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, scope: 'identify',
      response_type: 'code', state, redirect_uri: env.ORIGIN + callback });
    return redirect('https://discord.com/oauth2/authorize?' + params, 'oauth', browser, 300);
  }

  const state = searchParams.get('state');
  const code = searchParams.get('code');
  const browser = cookie(req, 'oauth');
  // Equal digests instead of equal strings: the comparison reveals nothing about the expected state.
  if (pathname !== callback || !code || !state || !browser || !(Number(browser.split('.')[1]) > time(env)) ||
      await hash(state) !== await hash(await signature(env, browser))) return new Response(null, { status: 400 });

  const used = await hash(state + ':' + browser);
  if (await db.prepare('SELECT hash FROM oauth_states WHERE hash=?').bind(used).first())
    return new Response(null, { status: 400 });

  const user = await discordUser(env, code).catch(() => null);
  if (!user) return new Response(null, { status: 401 });
  const discordId = user.id;
  const session = uuid(env);
  await db.batch([
    // Only finished sign-ins are remembered, so that none works twice.
    db.prepare('DELETE FROM oauth_states WHERE expiresMs <= ?').bind(time(env)),
    db.prepare('INSERT INTO oauth_states VALUES (?,?)').bind(used, Number(browser.split('.')[1])),
    db.prepare('DELETE FROM sessions WHERE expiresMs <= ?').bind(time(env)),
    db.prepare('INSERT INTO users VALUES (?,?) ON CONFLICT(discordId) DO NOTHING').bind(uuid(env), discordId),
    db.prepare('INSERT INTO sessions SELECT ?,userId,?,? FROM users WHERE discordId=?')
      .bind(await hash(session), uuid(env), time(env) + ttl * 1000, discordId),
    user.name
      ? db.prepare('INSERT INTO user_names SELECT userId,? FROM users WHERE discordId=? ON CONFLICT(userId) DO UPDATE SET name=excluded.name')
        .bind(user.name, discordId)
      : db.prepare('DELETE FROM user_names WHERE userId IN (SELECT userId FROM users WHERE discordId=?)').bind(discordId),
  ]);
  const done = redirect(env.ORIGIN + '/', 'session', session, ttl);
  done.headers.append('set-cookie', '__Host-oauth=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  return done;
}

export async function identity(req: Request, env: Env): Promise<Identity | null> {
  const session = cookie(req, 'session');
  if (!session) return null;
  return env.DB.prepare('SELECT userId,discordId,csrf,name FROM sessions JOIN users USING(userId) LEFT JOIN user_names USING(userId) WHERE hash=? AND expiresMs>?')
    .bind(await hash(session), time(env)).first<Identity>();
}

export function validWrite(req: Request, env: Env, user: Identity) {
  return req.headers.get('origin') === env.ORIGIN && req.headers.get('x-csrf-token') === user.csrf;
}

export async function deviceActor(env: Env, token: string, teamId: string) {
  return env.DB.prepare(`SELECT memberId,userId,teamId,role FROM devices JOIN members USING(userId)
    WHERE tokenHash=? AND teamId=?`).bind(await hash(token), teamId).first<Actor>();
}

export function desktopRoute(req:Request){
  if(!req.headers.get('authorization')?.startsWith('Bearer '))return;
  const match=/^\/api\/v1\/teams\/([^/]+)\/(active|commands)$/.exec(new URL(req.url).pathname);
  if(match&&req.method===(match[2]==='commands'?'POST':'GET'))return match[1];
}

export async function authenticate(req: Request, env: Env): Promise<Actor | null> {
  const teamId = /^\/api\/v1\/teams\/([^/]+)/.exec(new URL(req.url).pathname)?.[1];
  if (!teamId) return null;
  if(desktopRoute(req))return deviceActor(env,req.headers.get('authorization')!.slice(7),teamId);
  const user = await identity(req, env);
  if (!user || (req.method !== 'GET' && !validWrite(req, env, user))) return null;
  return env.DB.prepare('SELECT memberId,userId,teamId,role FROM members WHERE teamId=? AND userId=?')
    .bind(teamId, user.userId).first<Actor>();
}
