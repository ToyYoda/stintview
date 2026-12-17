import { hash, type Actor } from './auth';
import { Forbidden, members, type MemberEnv } from './members';

export class CleanupPending extends Error {}

export function privacy(env: MemberEnv) {
  const db = env.DB;
  const encode = (data: unknown) => new TextEncoder().encode(JSON.stringify(data));

  async function self(userId: string) {
    const [account, memberships, devices, former, bans] = await db.batch([
      db.prepare('SELECT userId,discordId FROM users WHERE userId=?').bind(userId),
      db.prepare('SELECT memberId,teamId,role FROM members WHERE userId=?').bind(userId),
      db.prepare('SELECT deviceId FROM devices WHERE userId=? AND tokenHash IS NOT NULL').bind(userId),
      db.prepare('SELECT memberId,teamId FROM former_members WHERE userId=?').bind(userId),
      db.prepare('SELECT memberId,teamId FROM bans WHERE userId=?').bind(userId),
    ]);
    if (!account?.results.length) throw new Forbidden();
    return encode({ account: account.results[0], memberships: memberships?.results,
      devices: devices?.results, former: former?.results, bans: bans?.results });
  }

  async function exportData(actor: Actor, scope: 'self' | 'team'): Promise<Uint8Array> {
    if (!await members(env).authorize(actor, actor.teamId)) throw new Forbidden();
    if (scope === 'self') return self(actor.userId);
    if (actor.role !== 'chief') throw new Forbidden();
    const team = await db.prepare('SELECT teamId,name FROM teams WHERE teamId=?').bind(actor.teamId).first();
    // Only planning and race records belong here once the team object stores them.
    return encode({ team });
  }

  async function retry(retryKey?: string) {
    const query = retryKey ? db.prepare('SELECT * FROM cleanup WHERE retryKey=?').bind(retryKey)
      : db.prepare('SELECT * FROM cleanup');
    const jobs = await query.all<{ memberId: string; teamId: string }>();
    let failed = false;
    for (const { memberId, teamId } of jobs.results) {
      try {
        // At this stage the object only holds live connections. A 204 acknowledges closure.
        const result = await env.TEAMS?.getByName(teamId).fetch(new Request('https://team/revoke',
          { method: 'POST', body: memberId }));
        if (result?.status !== 204) throw Error('sync');
        await db.prepare('DELETE FROM cleanup WHERE memberId=?').bind(memberId).run();
      } catch {
        failed = true;
      }
    }
    if (failed) throw Error('sync');
  }

  // Only after a successful D1 commit. The scheduled handler retries without a session.
  async function afterCommit(key: string) {
    try {
      await retry(key);
    } catch {
      throw new CleanupPending();
    }
  }

  async function erase(userId: string): Promise<void> {
    const key = await hash(userId);
    // Persist only opaque routing data before the FK cascade removes all personal links.
    await db.batch([
      ...['members', 'former_members', 'bans'].map(table =>
        db.prepare('INSERT OR IGNORE INTO cleanup SELECT memberId,teamId,? FROM ' + table + ' WHERE userId=?')
          .bind(key, userId)),
      db.prepare("DELETE FROM invitations WHERE teamId IN (SELECT teamId FROM members WHERE userId=? AND role='chief')")
        .bind(userId),
      db.prepare('DELETE FROM users WHERE userId=?').bind(userId),
    ]);
    await afterCommit(key);
  }

  return { self, exportData, erase, retry, afterCommit };
}
