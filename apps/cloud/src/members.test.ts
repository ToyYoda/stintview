import { fileURLToPath } from 'node:url';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { Miniflare } from 'miniflare';
import { expect, test, vi } from 'vitest';
import { members } from './members';
import { TeamObject } from './team-object';
import { hash } from './auth';
import { fetch } from './index';

test('isolatedTeams', async ({ onTestFinished }) => {
  const root = fileURLToPath(new URL('../.wrangler/', import.meta.url));
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(root + 'members-');
  const mf = new Miniflare({ script: 'export default {}', modules: true, compatibilityDate: '2026-05-01',
    d1Databases: ['DB'], d1Persist: dir });
  onTestFinished(async () => {
    await mf.dispose();
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  const DB = await mf.getD1Database('DB');
  for (const migration of ['0001_identity', '0002_members','0008_names','0009_starts','0010_profiles','0011_tracks']) {
    const sql = readFileSync(new URL('../migrations/' + migration + '.sql', import.meta.url), 'utf8');
    for (const stmt of sql.split(';').filter(s => s.trim())) await DB.prepare(stmt).run();
  }
  await DB.prepare("INSERT INTO users VALUES ('admin','11'),('anna','22')").run();
  await DB.prepare("INSERT INTO teams VALUES ('a','A'),('b','B')").run();
  await DB.prepare("INSERT INTO members VALUES ('m','a','admin','chief')").run();
  await DB.prepare("INSERT INTO sessions VALUES (?,'anna','csrf',100)").bind(await hash('session')).run();
  const close = vi.fn();
  const getWebSockets = vi.fn(() => [{ close }]);
  const team = new TeamObject({ getWebSockets });
  const sync = vi.fn((req: Request) => team.fetch(req));
  let id = 0;
  const env = { DB, ORIGIN: 'https://planner.test', ADMIN_DISCORD_ID: '11', DISCORD_CLIENT_ID: '33',
    DISCORD_CLIENT_SECRET: 'fake', now: () => 1, id: () => String(++id),
    TEAMS: { getByName: (name: string) => {
      expect(name).toBe('a');
      return { fetch: sync };
    } } };
  const chief = { userId: 'admin', memberId: 'm', teamId: 'a', role: 'chief' as const };
  const { rotate, join, authorize, revoke, transfer, abandoned } = members(env);
  const expired = await rotate(chief);
  await DB.prepare("INSERT INTO sessions VALUES (?,'admin','csrf',100)").bind(await hash('admin')).run();
  const invite = await fetch(new Request(env.ORIGIN + '/api/v1/teams/a/invite', { method: 'POST',
    headers: { origin: env.ORIGIN, cookie: '__Host-session=admin', 'x-csrf-token': 'csrf' } }), env);
  const link = new URL((await invite.json()).url);
  expect(link.search).toBe('');
  const oldCode = new URLSearchParams(link.hash.slice(1)).get('invite')!;
  expect(await DB.prepare('SELECT hash FROM invitations').first('hash')).toBe(await hash(oldCode));
  await expect(join('anna', expired)).rejects.toThrow();
  const post = () => fetch(new Request(env.ORIGIN + '/api/v1/join', { method: 'POST',
    headers: { origin: env.ORIGIN, cookie: '__Host-session=session', 'x-csrf-token': 'csrf' },
    body: JSON.stringify({ code: oldCode, userId: 'admin' }) }), env);
  const anna = await (await post()).json();
  expect(anna.userId).toBe('anna');
  expect(await join('anna', oldCode)).toEqual(anna);
  expect(await authorize(anna, 'b')).toBe(false);
  expect(await authorize(anna, 'a')).toBe(true);
  await expect(rotate(anna)).rejects.toThrow();
  await expect(revoke(anna, chief.memberId)).rejects.toThrow();
  await DB.prepare('INSERT INTO subscriptions VALUES (?,?)').bind(anna.memberId, 'fixture').run();
  sync.mockRejectedValueOnce(Error('offline'));
  await expect(revoke(chief, anna.memberId)).rejects.toThrow();
  expect(await authorize(anna, anna.teamId)).toBe(false);
  await revoke(chief, anna.memberId);
  expect(getWebSockets).toHaveBeenCalledWith(anna.memberId);
  expect(close).toHaveBeenCalled();
  expect(await DB.prepare('SELECT * FROM subscriptions').first()).toBeNull();
  expect(await authorize(anna, anna.teamId)).toBe(false);
  await expect(join(anna.userId, oldCode)).rejects.toThrow();
  expect((await post()).status).toBe(403);
  // The ban also ends the link. A new account of the same person cannot use the old one.
  expect(await DB.prepare('SELECT * FROM invitations').first()).toBeNull();

  const next = await rotate(chief);
  await DB.prepare("INSERT INTO users VALUES ('ben','44')").run();
  const ben = await join('ben', next);
  await expect(transfer(ben, chief.memberId)).rejects.toThrow();
  await expect(transfer(chief, 'other')).rejects.toThrow();
  expect(await authorize(chief, 'a')).toBe(true);
  expect(await abandoned('admin')).toEqual(['a']);
  const write = (op: string, body: object) => fetch(new Request(env.ORIGIN + '/api/v1' + op, { method: 'POST',
    headers: { origin: env.ORIGIN, cookie: '__Host-session=admin', 'x-csrf-token': 'csrf' }, body: JSON.stringify(body) }), env);
  expect((await write('/erase', {})).status).toBe(409);
  expect((await write('/teams/a/transfer', { memberId: ben.memberId })).status).toBe(204);
  expect((await DB.prepare("SELECT memberId,role FROM members WHERE teamId='a' ORDER BY role").all()).results)
    .toEqual([{ memberId: ben.memberId, role: 'chief' }, { memberId: 'm', role: 'member' }]);
  expect((await write('/teams/a/transfer', { memberId: ben.memberId })).status).toBe(403);
  expect(await abandoned('admin')).toEqual([]);
}, 20000);
