import { removeAccess } from './pilot';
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
    await removeAccess(env, { kind: 'revoke', memberId, teamId });
    const ban = await db.prepare('SELECT pending FROM bans WHERE teamId=? AND memberId=?')
      .bind(teamId, memberId).first<{ pending: number }>();
    if (!ban) throw new Forbidden();
    if (!ban.pending) return;
    const response = await env.TEAMS?.getByName(teamId).fetch(new Request('https://team/revoke',
      { method: 'POST', body: memberId }));
    if (!response?.ok) throw Error('sync');
    await db.prepare('UPDATE bans SET pending=0 WHERE memberId=?').bind(memberId).run();
  }

  /** Hands the team lead to another member. Both roles change together or not at all. */
  async function transfer(actor: Actor, memberId: string) {
    if (actor.role !== 'chief' || memberId === actor.memberId || !await authorize(actor, actor.teamId)) throw new Forbidden();
    const [, raised] = await db.batch([
      db.prepare(`UPDATE members SET role='member' WHERE memberId=? AND role='chief'
        AND EXISTS (SELECT 1 FROM members m WHERE m.memberId=? AND m.teamId=? AND m.role='member')`)
        .bind(actor.memberId, memberId, actor.teamId),
      db.prepare(`UPDATE members SET role='chief' WHERE memberId=? AND teamId=? AND role='member'
        AND NOT EXISTS (SELECT 1 FROM members m WHERE m.teamId=? AND m.role='chief')`)
        .bind(memberId, actor.teamId, actor.teamId),
    ]);
    if (!raised?.meta.changes) throw new Forbidden();
  }

  /** Teams that would lose their only lead while other members remain. */
  async function abandoned(userId: string) {
    const { results } = await db.prepare(`SELECT teamId FROM members c WHERE userId=? AND role='chief'
      AND EXISTS (SELECT 1 FROM members m WHERE m.teamId=c.teamId AND m.userId<>c.userId)
      AND NOT EXISTS (SELECT 1 FROM members m WHERE m.teamId=c.teamId AND m.userId<>c.userId AND m.role='chief')`)
      .bind(userId).all<{ teamId: string }>();
    return results.map(r => r.teamId);
  }

  async function leave(actor: Actor) {
    if (actor.role !== 'member' || !await authorize(actor, actor.teamId)) throw new Forbidden();
    const key = await hash(actor.userId);
    await removeAccess(env, { kind: 'leave', actor, key });
    return key;
  }

  return { authorize, rotate, join, revoke, leave, transfer, abandoned };
}
