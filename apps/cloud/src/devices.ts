import { hash, identity, validWrite, type Actor } from './auth';
import { time, uuid, type Env } from './env';

import type { MemberEnv } from './members';
import { liveTeam } from './pilot';

// Route pilot device deletion through the same object that serializes upgrades.
// No successful deletion can race an in-flight handshake or leave its socket open.
async function remove(env: MemberEnv, sql: string, ...args: string[]) {
  const match = await env.DB.prepare('SELECT deviceId,userId FROM devices WHERE ' + sql).bind(...args)
    .first<{ deviceId: string; userId: string | null }>();
  if (!match) return status(204);
  const teams = (await env.DB.prepare('SELECT teamId FROM members WHERE userId=?').bind(match.userId).all<{ teamId: string }>())
    .results.map(r => r.teamId).filter(team => liveTeam(env, team));
  for (const team of teams) {
    const result = await env.TEAMS?.getByName(team).fetch(
      new Request('https://team/device', { method:'POST', body:match.deviceId }));
    if (!result?.ok) return status(503);
  }
  await env.DB.prepare('DELETE FROM devices WHERE deviceId=?').bind(match.deviceId).run();
  return status(204);
}
export {deviceActor} from './auth';

export function currentStart(env: MemberEnv, userId: string, now: number) {
  return env.DB.prepare(`SELECT s.teamId,t.name AS teamName,s.slotId FROM starts s JOIN teams t USING(teamId)
    JOIN members m ON m.teamId=s.teamId AND m.userId=s.userId
    WHERE s.userId=? AND s.startMs-3600000<=? AND s.endMs>=? ORDER BY s.startMs LIMIT 1`)
    .bind(userId, now, now).first<{ teamId: string; teamName: string; slotId: string }>();
}

/** Pairings waiting for approval at the same time. Each one expires after two minutes. */
const PENDING = 10;
const status = (status: number) => new Response(null, { status });
const json = (body: object) => Response.json(body, { headers: { 'cache-control': 'no-store' } });

export async function devices(req: Request, env: MemberEnv, op: string) {
  const db = env.DB;
  if (op === 'teams') {
    const bearer = req.headers.get('authorization')?.match(/^Bearer (\S+)$/);
    if (!bearer) return status(401);
    const digest = await hash(bearer[1]!);
    const rows = await db.prepare(`SELECT teamId,name AS teamName FROM devices
      JOIN members USING(userId) JOIN teams USING(teamId) WHERE tokenHash=? ORDER BY name,teamId`)
      .bind(digest).all();
    if (!rows.results.length && !await db.prepare('SELECT deviceId FROM devices WHERE tokenHash=?').bind(digest).first())
      return status(401);
    return json(rows.results);
  }
  if (op === 'live') {
    // The team of the start this PC's driver takes part in, from an hour before it until its end.
    const bearer = req.headers.get('authorization')?.match(/^Bearer (\S+)$/);
    if (!bearer) return status(401);
    const device = await db.prepare('SELECT userId FROM devices WHERE tokenHash=?').bind(await hash(bearer[1]!)).first<{ userId: string | null }>();
    if (!device) return status(401);
    return json(await currentStart(env, device.userId ?? '', time(env)) ?? {});
  }
  if (op === 'unlink') {
    const bearer = req.headers.get('authorization')?.match(/^Bearer (\S+)$/);
    if (!bearer) return status(401);
    return remove(env, 'tokenHash=?', await hash(bearer[1]!));
  }
  if (op === 'begin') {
    const code = uuid(env), proof = uuid(env);
    const now = time(env);
    // Pairing starts without a session. The cap bounds what strangers can write per day.
    const open = await db.prepare('SELECT count(*) AS n FROM devices WHERE tokenHash IS NULL AND expiresMs>?')
      .bind(now).first<{ n: number }>();
    if (open && open.n >= PENDING) return status(429);
    await db.batch([
      db.prepare('DELETE FROM devices WHERE tokenHash IS NULL AND expiresMs<=?').bind(now),
      db.prepare('INSERT INTO devices(deviceId,codeHash,proofHash,expiresMs) VALUES(?,?,?,?)')
        .bind(uuid(env), await hash(code), await hash(proof), now + 120000),
    ]);
    return json({ code, proof });
  }
  const data = await req.json().catch(() => null);
  if (op === 'finish') {
    if (typeof data?.code !== 'string' || typeof data?.proof !== 'string') return status(422);
    const token = uuid(env);
    const result = await db.prepare(`UPDATE devices SET tokenHash=?,codeHash=NULL,proofHash=NULL
      WHERE codeHash=? AND proofHash=? AND expiresMs>? AND userId IN (SELECT userId FROM members)`)
      .bind(await hash(token), await hash(data.code), await hash(data.proof), time(env)).run();
    return result.meta.changes ? json({ token }) : status(403);
  }
  const user = await identity(req, env);
  if (!user) return status(401);
  if (!validWrite(req, env, user)) return status(403);
  if (op === 'revoke' && typeof data?.deviceId === 'string') {
    return remove(env, 'deviceId=? AND userId=?', data.deviceId, user.userId);
  }
  if (op === 'approve' && typeof data?.code === 'string') {
    const result = await db.prepare(`UPDATE devices SET userId=? WHERE userId IS NULL
      AND codeHash=? AND expiresMs>? AND EXISTS (SELECT 1 FROM members WHERE userId=?)`)
      .bind(user.userId, await hash(data.code), time(env), user.userId).run();
    return status(result.meta.changes ? 204 : 403);
  }
  return status(422);
}
