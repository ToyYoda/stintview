import { hash, type Actor } from './auth';
import { uuid, type Env } from './env';

export type MemberEnv = Env & {
  TEAMS?: { getByName(teamId: string): { fetch(req: Request): Promise<Response> } };
};

export class Forbidden extends Error {}

export function members(env: MemberEnv) {
  const db = env.DB;
  async function authorize(actor: Actor, teamId: string): Promise<boolean> {
    if (actor.teamId !== teamId) return false;
    return !!await db.prepare('SELECT 1 FROM members WHERE memberId=? AND userId=? AND teamId=? AND role=?')
      .bind(actor.memberId, actor.userId, teamId, actor.role).first();
  }

  async function admin(actor: Actor) {
    if (actor.role !== 'chief' || !await authorize(actor, actor.teamId) ||
      !await db.prepare('SELECT 1 FROM users WHERE userId=? AND discordId=?')
        .bind(actor.userId, env.ADMIN_DISCORD_ID).first()) throw new Forbidden();
  }

  async function rotate(actor: Actor) {
    await admin(actor);
    const code = uuid(env);
    await db.prepare('INSERT INTO invitations VALUES (?,?) ON CONFLICT(teamId) DO UPDATE SET hash=excluded.hash')
      .bind(actor.teamId, await hash(code)).run();
    return code;
  }

  async function join(userId: string, code: string): Promise<Actor> {
    const digest = await hash(code);
    const [, result] = await db.batch([
      db.prepare(`INSERT INTO members(memberId,teamId,userId,role)
        SELECT ?,teamId,?,'member' FROM invitations i WHERE hash=?
        AND NOT EXISTS (SELECT 1 FROM bans WHERE teamId=i.teamId AND userId=?)
        ON CONFLICT(teamId,userId) DO NOTHING`).bind(uuid(env), userId, digest, userId),
      db.prepare('SELECT m.* FROM members m JOIN invitations USING(teamId) WHERE hash=? AND userId=?')
        .bind(digest, userId),
    ]);
    const actor = result?.results[0] as Actor | undefined;
    if (!actor) throw new Forbidden();
    return actor;
  }

  async function revoke(actor: Actor, memberId: string): Promise<void> {
    await admin(actor);
    const teamId = actor.teamId;
    // Delete membership and its subscriptions atomically. Keep a retryable tombstone
    // even if the object is temporarily unreachable.
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO bans(memberId,teamId,userId)
        SELECT memberId,teamId,userId FROM members WHERE teamId=? AND memberId=? AND role='member'`)
        .bind(teamId, memberId),
      db.prepare("DELETE FROM members WHERE teamId=? AND memberId=? AND role='member'").bind(teamId, memberId),
    ]);
    const ban = await db.prepare('SELECT pending FROM bans WHERE teamId=? AND memberId=?')
      .bind(teamId, memberId).first<{ pending: number }>();
    if (!ban) throw new Forbidden();
    if (!ban.pending) return;
    const response = await env.TEAMS?.getByName(teamId).fetch(new Request('https://team/revoke',
      { method: 'POST', body: memberId }));
    if (!response?.ok) throw Error('sync');
    await db.prepare('UPDATE bans SET pending=0 WHERE memberId=?').bind(memberId).run();
  }

  async function leave(actor: Actor) {
    if (actor.role !== 'member' || !await authorize(actor, actor.teamId)) throw new Forbidden();
    const key = await hash(actor.userId);
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO former_members SELECT memberId,teamId,userId FROM members
        WHERE memberId=? AND userId=? AND teamId=? AND role='member'`)
        .bind(actor.memberId, actor.userId, actor.teamId),
      db.prepare('INSERT OR IGNORE INTO cleanup SELECT memberId,teamId,? FROM former_members WHERE memberId=?')
        .bind(key, actor.memberId),
      db.prepare("DELETE FROM members WHERE memberId=? AND role='member'").bind(actor.memberId),
    ]);
    return key;
  }

  return { authorize, rotate, join, revoke, leave };
}
