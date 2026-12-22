import { fileURLToPath } from 'node:url';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { Miniflare } from 'miniflare';
import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import { fetch, authenticate } from './index';
import type { Env } from './env';

const origin = 'https://planner.test';
const login = '/api/v1/auth/discord';
let env: Env;
let mf: Miniflare;
let dir: string;
let now: number;
let discordId: string;
beforeEach(async () => {
  now = 100000;
  discordId = '22';
  const root = fileURLToPath(new URL('../.wrangler/', import.meta.url));
  mkdirSync(root, { recursive: true });
  dir = mkdtempSync(root + 'test-');
  mf = new Miniflare({ script: 'export default {}', modules: true, compatibilityDate: '2026-05-01',
    d1Databases: ['DB'], d1Persist: dir });
  const DB = await mf.getD1Database('DB');
  for (const file of ['0001_identity.sql', '0008_names.sql', '0009_starts.sql','0010_profiles.sql','0011_tracks.sql']) {
    const sql = readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8');
    for (const stmt of sql.split(';').filter(s => s.trim())) await DB.prepare(stmt).run();
  }
  let id = 0;
  env = { DB, ORIGIN: origin, ADMIN_DISCORD_ID: '11', DISCORD_CLIENT_ID: '33',
    DISCORD_CLIENT_SECRET: 'fake', now: () => now, id: () => String(++id),
    discord: vi.fn(async (url: string) => {
      if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'fixture' });
      if (url.endsWith('/users/@me')) return Response.json({ id: discordId, username: 'user' + discordId, global_name: 'Fahrer ' + discordId });
      throw Error(url);
    }) };
});
afterEach(async () => {
  await mf.dispose();
  rmSync(dir, { recursive: true, maxRetries: 3 });
});

function get(path: string, cookie = '') {
  return fetch(new Request(origin + path, { headers: { cookie } }), env);
}
function cookieOf(res: Response) {
  return res.headers.get('set-cookie')!.split(';')[0]!;
}
async function start() {
  const res = await get(login);
  const params = new URL(res.headers.get('location')!).searchParams;
  expect(params.get('scope')).toBe('identify');
  expect(params.get('redirect_uri')).toBe(origin + login + '/callback');
  const state = params.get('state')!;
  return { state, callback: (s = state, cookie = cookieOf(res)) =>
    get(login + '/callback?code=ok&state=' + s, cookie) };
}
async function session(res: Response) {
  const cookie = cookieOf(res);
  const { csrf } = await (await get('/api/v1/session', cookie)).json();
  return { cookie, origin, 'x-csrf-token': csrf };
}
function createTeam(headers: Record<string, string>) {
  return fetch(new Request(origin + '/api/v1/teams', { method: 'POST', headers,
    body: JSON.stringify({ name: 'Test' }) }), env);
}
test('oauthState', async () => {
  expect((await get('/api/v1/health')).status).toBe(200);
  const { callback, state } = await start();
  // Opening the login writes nothing. Anybody can do that as often as they like.
  const states = () => env.DB.prepare('SELECT count(*) AS n FROM oauth_states').first('n');
  expect(await states()).toBe(0);
  expect((await callback('wrong')).status).toBe(400);
  expect((await callback(state, '')).status).toBe(400);
  expect(env.discord).not.toHaveBeenCalled();
  const valid = await callback();
  expect(valid.status).toBe(302);
  expect(valid.headers.get('set-cookie')).toMatch(/Secure; HttpOnly; SameSite=Lax/);
  expect(valid.headers.getSetCookie().at(-1)).toMatch(/^__Host-oauth=;.*Max-Age=0/);
  expect((await callback()).status).toBe(400);
  expect(await states()).toBe(1);
  const late = await start();
  now += 300000;
  expect((await late.callback()).status).toBe(400);
  // Every signed-in person may found teams, up to ten as team chief.
  const own = await session(valid);
  for (let i = 0; i < 10; i++) expect((await createTeam(own)).status).toBe(201);
  expect((await createTeam(own)).status).toBe(429);
});
test('admin requires origin and csrf, session only grants membership in created team', async () => {
  discordId = '11';
  const headers = await session(await (await start()).callback());
  expect((await createTeam({ ...headers, origin: 'https://other.test' })).status).toBe(403);
  expect((await createTeam({ ...headers, 'x-csrf-token': '' })).status).toBe(403);
  const res = await createTeam(headers);
  expect(res.status).toBe(201);
  const { teamId } = await res.json();
  const actor = (id: string) => authenticate(new Request(origin + '/api/v1/teams/' + id, { headers }), env);
  expect(await actor(teamId)).toMatchObject({ teamId, role: 'chief' });
  expect(await actor('other')).toBeNull();
  now += 31 * 86400000;
  expect(await actor(teamId)).toBeNull();
  expect((await createTeam(headers)).status).toBe(401);
});

test('the session names the signed-in Discord account and follows a later rename', async () => {
  const first = await start();
  const cookie = cookieOf(await first.callback());
  expect((await (await get('/api/v1/session', cookie)).json()).name).toBe('Fahrer 22');
  env.discord = vi.fn(async (url: string) => url.endsWith('/oauth2/token')
    ? Response.json({ access_token: 'fixture' }) : Response.json({ id: discordId, username: 'neu', global_name: null }));
  const again = await start();
  const renamed = cookieOf(await again.callback());
  expect((await (await get('/api/v1/session', renamed)).json()).name).toBe('neu');
  expect(await env.DB.prepare('SELECT count(*) AS n FROM user_names').first('n')).toBe(1);
});
