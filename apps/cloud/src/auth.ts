import { time, uuid, type Env } from './env';

import type { Actor } from '../../../packages/protocol/src/cloud';
export type { Actor };
export type Identity = { userId: string; discordId: string; csrf: string };
export const login = '/api/v1/auth/discord';
const callback = login + '/callback';
const ttl = 7 * 86400;

export async function hash(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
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
    method: 'POST', redirect: 'error',
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code', code, redirect_uri: env.ORIGIN + callback }),
  });
  if (!token.ok) return null;
  const access = (await token.json())?.access_token;
  if (typeof access !== 'string' || !access) return null;
  const profile = await send('https://discord.com/api/users/@me', {
    redirect: 'error', headers: { authorization: 'Bearer ' + access },
  });
  if (!profile.ok) return null;
  const id = (await profile.json())?.id;
  return typeof id === 'string' && /^\d+$/.test(id) ? id : null;
}

export async function oauth(req: Request, env: Env) {
  const { pathname, searchParams } = new URL(req.url);
  const db = env.DB;
  if (!env.DISCORD_CLIENT_SECRET || !env.DISCORD_CLIENT_ID) return new Response(null, { status: 503 });
  if (pathname === login) {
    const state = uuid(env);
    const browser = uuid(env);
    await db.batch([
      db.prepare('DELETE FROM oauth_states WHERE expiresMs <= ?').bind(time(env)),
      db.prepare('INSERT INTO oauth_states VALUES (?,?)').bind(await hash(state + ':' + browser), time(env) + 300000),
    ]);
    const params = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, scope: 'identify',
      response_type: 'code', state, redirect_uri: env.ORIGIN + callback });
    return redirect('https://discord.com/oauth2/authorize?' + params, 'oauth', browser, 300);
  }

  const state = searchParams.get('state');
  const code = searchParams.get('code');
  const browser = cookie(req, 'oauth');
  if (pathname !== callback || !code || !state || !browser ||
      !await db.prepare('DELETE FROM oauth_states WHERE hash=? AND expiresMs>? RETURNING hash')
        .bind(await hash(state + ':' + browser), time(env)).first()) return new Response(null, { status: 400 });

  const discordId = await discordUser(env, code).catch(() => null);
  if (!discordId) return new Response(null, { status: 401 });
  const session = uuid(env);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expiresMs <= ?').bind(time(env)),
    db.prepare('INSERT INTO users VALUES (?,?) ON CONFLICT(discordId) DO NOTHING').bind(uuid(env), discordId),
    db.prepare('INSERT INTO sessions SELECT ?,userId,?,? FROM users WHERE discordId=?')
      .bind(await hash(session), uuid(env), time(env) + ttl * 1000, discordId),
  ]);
  return redirect(env.ORIGIN + '/', 'session', session, ttl);
}

export async function identity(req: Request, env: Env): Promise<Identity | null> {
  const session = cookie(req, 'session');
  if (!session) return null;
  return env.DB.prepare('SELECT userId,discordId,csrf FROM sessions JOIN users USING(userId) WHERE hash=? AND expiresMs>?')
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
  const match=/^\/api\/v1\/teams\/([^/]+)\/(races|roster|snapshot|commands)$/.exec(new URL(req.url).pathname);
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
