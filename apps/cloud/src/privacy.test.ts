import { fileURLToPath } from 'node:url';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { Miniflare } from 'miniflare';
import { expect, test, vi } from 'vitest';
import { privacy } from './privacy';
import { TeamObject } from './team-object';
import { hash } from './auth';
import worker, { fetch } from './index';

test('retryDeletion', async ({ onTestFinished }) => {
  const root = fileURLToPath(new URL('../.wrangler/', import.meta.url));
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(root + 'privacy-');
  const mf = new Miniflare({ script: 'export default {}', modules: true, compatibilityDate: '2026-05-01',
    d1Databases: ['DB'], d1Persist: dir });
  onTestFinished(async () => {
    await mf.dispose();
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  const DB = await mf.getD1Database('DB');
  for (const migration of ['0001_identity', '0002_members','0003_devices','0004_cleanup','0006_training','0007_push','0008_names','0009_starts','0010_profiles','0011_tracks']) {
    const sql = readFileSync(new URL('../migrations/' + migration + '.sql', import.meta.url), 'utf8');
    for (const stmt of sql.split(';').filter(s => s.trim())) await DB.prepare(stmt).run();
  }
  await DB.prepare("INSERT INTO users VALUES ('admin','11'),('anna','22')").run();
  await DB.prepare("INSERT INTO teams VALUES ('a','A'),('b','B')").run();
  await DB.prepare("INSERT INTO members VALUES ('m','a','admin','chief')").run();
  await DB.prepare("INSERT INTO sessions VALUES (?,'anna','csrf',100)").bind(await hash('session')).run();
  await DB.prepare("INSERT INTO members VALUES ('one','a','anna','member'),('two','b','anna','member')").run();
  await DB.prepare("INSERT INTO subscriptions VALUES ('one','private')").run();
  await DB.prepare("INSERT INTO devices(deviceId,userId,expiresMs,tokenHash) VALUES ('phone','anna',100,?)").bind(await hash('secret')).run();
  const sync = vi.fn((req: Request) => new TeamObject({ getWebSockets: () => [] }).fetch(req));
  const env = { DB, ORIGIN: 'http://localhost:8797', ADMIN_DISCORD_ID: '11', DISCORD_CLIENT_ID: '33',
    DISCORD_CLIENT_SECRET: 'fake', now: () => 1, TEAMS: { getByName: () => ({ fetch: sync }) } };
  const chief = { userId: 'admin', memberId: 'm', teamId: 'a', role: 'chief' as const };
  const member = { userId: 'anna', memberId: 'one', teamId: 'a', role: 'member' as const };
  const { exportData, erase } = privacy(env);
  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  await expect(exportData(member,'team')).rejects.toThrow();
  expect(decode(await exportData(chief,'team'))).not.toMatch(/anna|admin|private|phone|secret|two|discord/i);
  expect(decode(await exportData(member,'self'))).toContain('phone');
  const post = (path: string) => fetch(new Request(env.ORIGIN + '/api/v1/' + path, { method:'POST',
    headers: { origin:env.ORIGIN, cookie:'__Host-session=session', 'x-csrf-token':'csrf' } }), env);
  const get = (path: string) => fetch(new Request(env.ORIGIN + '/api/v1/' + path,
    { headers: { cookie:'__Host-session=session' } }), env);
  await DB.prepare("INSERT INTO sessions VALUES (?,'anna','other',100)").bind(await hash('tablet')).run();
  const logout=await fetch(new Request(env.ORIGIN+'/api/v1/logout',{method:'POST',
    headers:{origin:env.ORIGIN,cookie:'__Host-session=tablet','x-csrf-token':'other'},body:'{}'}),env);
  expect(logout.status).toBe(204);
  expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
  expect(await DB.prepare("SELECT * FROM sessions WHERE csrf='other'").first()).toBeNull();
  const upload = (team:string,at:number) => fetch(new Request(env.ORIGIN+'/api/v1/teams/'+team+'/training',{
    method:'POST',headers:{Authorization:'Bearer secret'},
    body:JSON.stringify({track:1,car:2,pace:120,litresPerLap:null,samples:4,source:'ibt',at})
  }),env);
  expect((await upload('a',1)).status).toBe(204);
  expect((await upload('b',1)).status).toBe(204);
  expect((await upload('c',1)).status).toBe(403);
  // The layout name teaches the server the TrackID, so the planner can find it from the race list.
  const named = await fetch(new Request(env.ORIGIN+'/api/v1/teams/b/training',{method:'POST',headers:{Authorization:'Bearer secret'},
    body:JSON.stringify({track:1,trackName:'Circuit Paul Ricard – Grand Prix',car:2,pace:120,litresPerLap:null,samples:4,source:'ibt',at:2})}),env);
  expect(named.status).toBe(204);
  await expect((await get('tracks')).json()).resolves.toContainEqual({name:'circuit paul ricard|grand prix',trackId:1});
  expect((await get('teams/c/training')).status).toBe(403);
  expect((await fetch(new Request(env.ORIGIN+'/api/v1/teams/a/training'),env)).status).toBe(401);
  await expect((await get('teams/a/training')).json()).resolves.toMatchObject([{memberId:'one',samples:4}]);
  expect(JSON.parse(decode(await exportData(member,'self'))).training).toHaveLength(2);
  expect(decode(await exportData(chief,'team'))).not.toContain('training');
  expect((await get('teams/a/export')).status).toBe(403);
  expect((await get('teams/b/export')).status).toBe(403);
  sync.mockClear().mockRejectedValueOnce(Error('offline'));
  expect((await post('teams/a/leave')).status).toBe(202);
  expect((await post('teams/a/leave')).status).toBe(403);
  await worker.scheduled({}, env);
  expect(sync).toHaveBeenCalledTimes(2);
  expect(await DB.prepare('SELECT * FROM cleanup').first()).toBeNull();
  expect((await DB.prepare('SELECT * FROM training').all()).results).toHaveLength(1);
  const personal = await get('export');
  expect(personal.headers.get('cache-control')).toBe('no-store');
  expect(await personal.text()).not.toMatch(/secret|csrf|admin/);
  expect(await DB.prepare('SELECT * FROM subscriptions').first()).toBeNull();
  expect(await DB.prepare('SELECT * FROM devices').first()).toBeTruthy();
  expect(await DB.prepare('SELECT * FROM former_members').first()).toBeTruthy();
  sync.mockClear().mockRejectedValueOnce(Error('offline'));

  const subscribe=(endpoint:string)=>fetch(new Request(env.ORIGIN+'/api/v1/teams/b/push',{method:'POST',
    headers:{origin:env.ORIGIN,cookie:'__Host-session=session','x-csrf-token':'csrf'},
    body:JSON.stringify({endpoint,enabled:true})}),{...env,VAPID_PUBLIC:'stub',VAPID_PRIVATE:'stub'});
  expect((await subscribe('https://localhost/push')).status).toBe(422);
  expect((await subscribe('https://fcm.googleapis.com/test')).status).toBe(204);
  expect(await DB.prepare('SELECT memberId FROM subscriptions').first()).toEqual({memberId:'two'});
  expect((await post('erase')).status).toBe(202);

  expect((await post('erase')).status).toBe(401);
  expect(await DB.prepare('SELECT * FROM training').first()).toBeNull();
  expect(await DB.prepare('SELECT * FROM subscriptions').first()).toBeNull();
  expect(await DB.prepare('SELECT * FROM sessions').first()).toBeNull();
  expect(await DB.prepare('SELECT * FROM devices').first()).toBeNull();
  expect(await DB.prepare('SELECT * FROM former_members').first()).toBeNull();
  expect(sync).toHaveBeenCalledTimes(2);
  await worker.scheduled({}, env);
  expect(sync).toHaveBeenCalledTimes(3);
  await erase('anna');
  await erase('anna');
  expect(sync).toHaveBeenCalledTimes(3);
  expect(await DB.prepare('SELECT * FROM cleanup').first()).toBeNull();
  expect(await DB.prepare("SELECT * FROM users WHERE userId='anna'").first()).toBeNull();
  expect(await DB.prepare("SELECT * FROM members WHERE memberId='m'").first()).toBeTruthy();
}, 15000);
