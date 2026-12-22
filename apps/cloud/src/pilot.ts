import type { MemberEnv } from './members';

export const protocol = 'stintview.v1';
/** Live telemetry runs in every team's object. On Cloudflare, PILOT_TEAM_ID can narrow it to one team for the free allowance. */
export const liveTeam = (env: MemberEnv, teamId: string | undefined) =>
  !!teamId && !!env.PILOT_CAR_ENTRY_ID && (!env.PILOT_TEAM_ID || env.PILOT_TEAM_ID === teamId);
export function stream(req: Request, env: MemberEnv, teamId: string) {
  if (!liveTeam(env, teamId) || new URL(req.url).search)
    return new Response(null, {status:403});
  if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket' ||
      req.headers.get('sec-websocket-protocol') !== protocol)
    return new Response(null, {status:426});
  if (!env.TEAMS) return new Response(null, {status:503});
  return env.TEAMS.getByName(teamId).fetch(req);
}

export type Removal =
  | { kind: 'revoke'; memberId: string; teamId: string }
  | { kind: 'leave'; actor: import('./auth').Actor; key: string }
  | { kind: 'erase'; userId: string; key: string };

// The object gates upgrades and incoming frames for the duration of a pilot
// deletion. Non-pilot D1 transactions and post-commit retries stay local.
export async function removeAccess(env: MemberEnv, change: Removal) {
  const teams = change.kind === 'erase'
    ? (await env.DB.prepare('SELECT DISTINCT teamId FROM members WHERE userId=?').bind(change.userId).all<{ teamId: string }>())
      .results.map(r => r.teamId)
    : [change.kind === 'leave' ? change.actor.teamId : change.teamId];
  const live = teams.filter(team => liveTeam(env, team));
  // The first object commits; the others only close the sockets (repeating the removal changes nothing).
  for (const team of live) {
    const response = await env.TEAMS?.getByName(team).fetch(new Request('https://team/remove', {
      method: 'POST', body: JSON.stringify(change),
    }));
    if (!response?.ok) throw Error('sync');
  }
  if (!live.length) await commitRemoval(env, change);
}

export async function commitRemoval(env: MemberEnv, change: Removal) {
  const db = env.DB;
  if (change.kind === 'revoke') {
    const { memberId, teamId } = change;
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO bans(memberId,teamId,userId)
        SELECT memberId,teamId,userId FROM members WHERE teamId=? AND memberId=? AND role='member'`)
        .bind(teamId, memberId),
      db.prepare("DELETE FROM starts WHERE teamId=? AND userId=(SELECT userId FROM members WHERE memberId=? AND role='member')").bind(teamId, memberId),
      db.prepare("DELETE FROM members WHERE teamId=? AND memberId=? AND role='member'").bind(teamId, memberId),
      // The known link dies with the ban. A ban is lost when its user erases the account.
      db.prepare('DELETE FROM invitations WHERE teamId=? AND EXISTS (SELECT 1 FROM bans WHERE teamId=? AND memberId=?)')
        .bind(teamId, teamId, memberId),
    ]);
  }
  if (change.kind === 'leave') {
    const { actor, key } = change;
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO former_members SELECT memberId,teamId,userId FROM members
        WHERE memberId=? AND userId=? AND teamId=? AND role='member'`)
        .bind(actor.memberId, actor.userId, actor.teamId),
      db.prepare('INSERT OR IGNORE INTO cleanup SELECT memberId,teamId,? FROM former_members WHERE memberId=?')
        .bind(key, actor.memberId),
      db.prepare("DELETE FROM starts WHERE teamId=? AND userId=? AND EXISTS (SELECT 1 FROM members WHERE memberId=? AND role='member')")
        .bind(actor.teamId, actor.userId, actor.memberId),
      db.prepare("DELETE FROM members WHERE memberId=? AND role='member'").bind(actor.memberId),
    ]);
  }
  if (change.kind === 'erase') {
    const { userId, key } = change;
    await db.batch([
      ...['members', 'former_members', 'bans'].map(table =>
        db.prepare('INSERT OR IGNORE INTO cleanup SELECT memberId,teamId,? FROM ' + table + ' WHERE userId=?')
          .bind(key, userId)),
      db.prepare("DELETE FROM invitations WHERE teamId IN (SELECT teamId FROM members WHERE userId=? AND role='chief')")
        .bind(userId),
      db.prepare('DELETE FROM invitations WHERE teamId IN (SELECT teamId FROM bans WHERE userId=?)').bind(userId),
      db.prepare('DELETE FROM users WHERE userId=?').bind(userId),
    ]);
  }
}
