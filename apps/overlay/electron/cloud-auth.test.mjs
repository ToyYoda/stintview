import { test, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hash } from '../../cloud/src/auth';
import { fetch } from '../../cloud/src/index';
import { cloudAuth } from './cloud-auth.cjs';
import { deviceActor } from '../../cloud/src/devices';

test('pairOnce', async ({ onTestFinished }) => {
  const { Miniflare } = createRequire(new URL('../../cloud/package.json',import.meta.url))('miniflare');
  const dir = mkdtempSync(fileURLToPath(new URL('../../cloud/pair-', import.meta.url)));
  const mf = new Miniflare({ script: 'export default {}', modules: true, compatibilityDate: '2026-05-01',
    d1Databases: ['DB'], d1Persist: dir });
  onTestFinished(async () => {
    await mf.dispose();
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  const DB = await mf.getD1Database('DB');
  for (const migration of ['0001_identity', '0002_members', '0003_devices', '0008_names','0009_starts','0010_profiles','0011_tracks']) {
    const sql = readFileSync(new URL('../../cloud/migrations/' + migration + '.sql', import.meta.url), 'utf8');
    for (const stmt of sql.split(';').filter(s => s.trim())) await DB.prepare(stmt).run();
  }
  await DB.prepare("INSERT INTO users VALUES ('u','11')").run();
  await DB.prepare("INSERT INTO teams VALUES ('a','A')").run();
  await DB.prepare("INSERT INTO members VALUES ('m','a','u','member')").run();
  await DB.prepare("INSERT INTO sessions VALUES (?,'u','csrf',999999)").bind(await hash('session')).run();
  let now = 0;
  const origin = 'http://localhost:8797';
  const env = { DB, ORIGIN: origin, now: () => now };
  const post = (op,body,headers) => fetch(new Request(origin+'/api/v1/devices/'+op,
    { method:'POST', body:JSON.stringify(body), headers }), env);
  const browser = { origin, cookie:'__Host-session=session', 'x-csrf-token':'csrf' };
  const open = vi.fn();
  const file = dir+'/device';
  const safeStorage = { isEncryptionAvailable:()=>true, encryptString:s=>Buffer.from(s.split('').reverse().join('')),
    decryptString:b=>b.toString().split('').reverse().join('') };
  const { teams, live, beginPair, finishPair, unlink, readRendererState } = cloudAuth({
    safeStorage, file, open, request:(url,init)=>fetch(new Request(url,init),env)
  });
  const { deviceCode:code,url } = await beginPair();
  expect(open).toHaveBeenCalledWith(url);
  expect(await finishPair(code)).toBe(false);
  expect((await post('approve',{code})).status).toBe(401);
  expect((await post('approve',{code},browser)).ok).toBe(true);
  expect((await post('finish',{code,proof:'wrong'})).ok).toBe(false);
  expect(await finishPair(code)).toBe(true);
  expect(await finishPair(code)).toBe(false);
  expect(await readRendererState()).not.toHaveProperty('token');
  const token = safeStorage.decryptString(readFileSync(file));
  expect(await teams()).toEqual([{teamId:'a',teamName:'A'}]);
  expect(await live()).toEqual({});
  await DB.prepare("INSERT INTO starts VALUES ('u','slot','a',?,?)").bind(now+3600000,now+7200000).run();
  expect(await live()).toEqual({teamId:'a',teamName:'A',slotId:'slot'});
  const changed = cloudAuth({ safeStorage, file, open, origin:'https://test.invalid' });
  expect(changed.readRendererState().paired).toBe(false);
  expect(() => changed.token()).toThrow();
  expect(url).not.toContain(token);
  expect(await deviceActor(env,token,'a')).toMatchObject({ memberId:'m' });
  expect(await deviceActor(env,token,'b')).toBeNull();
  const [{deviceId}] = await (await fetch(new Request(origin+'/api/v1/devices',{headers:browser}),env)).json();
  expect((await post('revoke',{deviceId},browser)).ok).toBe(true);
  expect(await deviceActor(env,token,'a')).toBeNull();
  await expect(teams()).rejects.toThrow();
  await unlink();
  const second = await beginPair();
  await post('approve',{code:second.deviceCode},browser);
  expect(await finishPair(second.deviceCode)).toBe(true);
  const other = safeStorage.decryptString(readFileSync(file));
  await DB.prepare('DELETE FROM sessions').run();
  await unlink();
  expect(await deviceActor(env,other,'a')).toBeNull();
  await DB.prepare("INSERT INTO sessions VALUES (?,'u','csrf',999999)").bind(await hash('session')).run();
  const {deviceCode:expiredCode} = await beginPair();
  expect((await post('approve',{code:expiredCode},browser)).ok).toBe(true);
  await DB.prepare('DELETE FROM sessions').run();
  now = 120000;
  expect(await finishPair(expiredCode)).toBe(false);
  safeStorage.isEncryptionAvailable = ()=>false;
  await expect(beginPair()).rejects.toThrow();
});

test('parallel unlink cannot delete a newly paired device', async ({ onTestFinished }) => {
  const dir = mkdtempSync(fileURLToPath(new URL('../../cloud/pair-', import.meta.url)));
  onTestFinished(() => rmSync(dir, { recursive: true }));
  const file = dir + '/device';
  const safeStorage = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s),
    decryptString: b => b.toString() };
  const replies = [];
  let generation = 0;
  const auth = cloudAuth({ safeStorage, file, open: vi.fn(), request: async url => {
    if (url.endsWith('/unlink')) return new Promise(resolve => replies.push(resolve));
    if (url.endsWith('/begin')) return Response.json({ code: String(++generation), proof: 'proof' });
    return Response.json({ token: 'device-' + generation });
  } });
  async function pair() {
    const { deviceCode } = await auth.beginPair();
    expect(await auth.finishPair(deviceCode)).toBe(true);
  }
  await pair();
  const first = auth.unlink();
  const second = auth.unlink();
  replies[0](new Response(null, { status: 204 }));
  await first;
  await pair();
  replies[1]?.(new Response(null, { status: 204 }));
  await second;
  expect(auth.readRendererState().paired).toBe(true);
  expect(readFileSync(file, 'utf8')).toBe('device-2');
  expect(replies).toHaveLength(1);
  expect(first).toBe(second);
  const retry = auth.unlink();
  replies[1](new Response(null, { status: 204 }));
  await retry;
  expect(auth.readRendererState().paired).toBe(false);
});
