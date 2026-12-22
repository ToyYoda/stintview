import { fileURLToPath } from 'node:url';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { Miniflare } from 'miniflare';
import { expect, test, vi } from 'vitest';
import type { Candidate } from '../../../packages/planner/src/endurance/types';
import { explain } from './explain';
import { hash } from './auth';
import { fetch } from './index';

const stint = (id: string, driverId: string | null, spotterId: string | null, laps = 30) => ({ id, driverId, spotterId, laps });
const candidate = (id: string, reason: Candidate['reason'], extra: Partial<Candidate> = {}): Candidate => ({
  id, version: 3, inputRevision: 2, running: 0, reason, netSeconds: 12.34, threshold: null, stops: 2, rest: 7200,
  plan: { stints: [stint('s0', 'Philipp', 'anna'), stint('s1', 'anna', 'Philipp'), stint('s2', 'Philipp', null)] },
  times: [{ id: 's0', startMs: 0, endMs: 3600000 }, { id: 's1', startMs: 3600000, endMs: 7200000 }, { id: 's2', startMs: 7200000, endMs: 10800000 }],
  conflicts: [], consents: [], ...extra,
});
const three = [
  candidate('fuel-1', 'fuel', { threshold: 0.4, consents: [{ memberId: 'Philipp', stintId: 's2', role: 'driver', previous: 7500000, start: 7200000, end: 10800000 }] }),
  candidate('stint-1', 'stint', { netSeconds: -3, stops: 3 }),
  candidate('driver-1', 'driver', { conflicts: [{ code: 'unavailable', memberId: 'Philipp', stintId: 's2' }] }),
];
const answer = (body: unknown) => async (_input?: unknown) => ({ response: typeof body === 'string' ? body : JSON.stringify(body) });

test('aiOptional', async () => {
  const explainWhenQuotaExceeded = () => explain(three, 'de', {
    run: async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons') },
  });
  expect(await explainWhenQuotaExceeded()).toEqual([]);

  const planBeforeAi = structuredClone(three);
  let serializedPrompt = '';
  const run = vi.fn(async (input: unknown) => {
    serializedPrompt = JSON.stringify(input);
    return answer({ explanations: [
      { ref: 'invented', factors: ['net'] },
      { ref: '2', factors: ['net', 'stops', 'bogus', 'fuel', 'consent', 'net'] },
      { ref: '1', factors: ['fuel', 'consent', 'threshold', 'conflict'], text: 'Box in 2 laps for 99 l' },
      { ref: '1', factors: ['rest'] },
    ] })();
  });
  const accepted = await explain(three, 'en', { run });
  const acceptedCandidateIds = accepted.map(e => e.candidateId);
  expect(serializedPrompt).not.toContain('Philipp');
  expect(serializedPrompt).not.toContain('anna');
  const sent = JSON.parse(JSON.parse(serializedPrompt).messages[1].content);
  expect(sent.candidates[0].consents[0].member).toBe('A');
  expect(sent.candidates[2].conflicts[0]).toEqual({ code: 'unavailable', stint: 3, member: 'A' });
  expect(acceptedCandidateIds).not.toContain('invented');
  // Only known candidates and codes that fit the candidate survive; the AI's own text and numbers never do.
  expect(accepted).toEqual([
    { candidateId: 'stint-1', rank: 1, factors: ['net', 'stops'] },
    { candidateId: 'fuel-1', rank: 2, factors: ['fuel', 'consent', 'threshold'] },
  ]);
  expect(run).toHaveBeenCalledTimes(1);
  const planAfterAi = three;
  expect(planAfterAi).toEqual(planBeforeAi);

  // Without AI, with an unfit answer or a timeout the comparison stays as it is.
  expect(await explain(three, 'de')).toEqual([]);
  expect(await explain(three, 'de', { run: answer('Candidate 1 is best.') })).toEqual([]);
  expect(await explain(three, 'de', { run: answer({ explanations: 'all' }) })).toEqual([]);
  expect(await explain(three, 'de', { run: () => new Promise(() => {}), wait: () => Promise.resolve() })).toEqual([]);
  // Zero, one and three solutions, without AI and with a stub.
  const empty = vi.fn(answer({ explanations: [] }));
  expect(await explain([], 'de', { run: empty })).toEqual([]);
  expect(empty).not.toHaveBeenCalled();
  expect(await explain([three[1]!], 'de')).toEqual([]);
  expect(await explain([three[1]!], 'de', { run: answer('```json\n{"explanations":[{"ref":"1","factors":["stops"]}]}\n```') }))
    .toEqual([{ candidateId: 'stint-1', rank: 1, factors: ['stops'] }]);
  expect(await explain(three, 'de', { run: answer({ explanations: [{ ref: '3', factors: ['conflict', 'driver'] }] }) }))
    .toEqual([{ candidateId: 'driver-1', rank: 1, factors: ['conflict', 'driver'] }]);
});

test('explanations only for members of the team, on request', async ({ onTestFinished }) => {
  const root = fileURLToPath(new URL('../.wrangler/', import.meta.url));
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(root + 'explain-');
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
  await DB.prepare("INSERT INTO users VALUES ('chief','11'),('other','22')").run();
  await DB.prepare("INSERT INTO teams VALUES ('a','A'),('b','B')").run();
  await DB.prepare("INSERT INTO members VALUES ('m','a','chief','chief'),('o','b','other','chief')").run();
  await DB.prepare("INSERT INTO sessions VALUES (?,'chief','csrf',100)").bind(await hash('chief')).run();
  await DB.prepare("INSERT INTO sessions VALUES (?,'other','csrf',100)").bind(await hash('other')).run();
  const teams = vi.fn();
  const env = { DB, ORIGIN: 'https://planner.test', ADMIN_DISCORD_ID: '11', DISCORD_CLIENT_ID: '33',
    DISCORD_CLIENT_SECRET: 'fake', now: () => 1, TEAMS: { getByName: teams } };
  const post = (session: string | null, body: unknown, e: object = env) => fetch(new Request(env.ORIGIN + '/api/v1/teams/a/explain', {
    method: 'POST', body: JSON.stringify(body),
    headers: { origin: env.ORIGIN, 'x-csrf-token': 'csrf', ...session ? { cookie: '__Host-session=' + session } : {} } }), e as typeof env);
  const body = { candidates: three, locale: 'de' };
  expect((await post(null, body)).status).toBe(401);
  expect((await post('other', body)).status).toBe(403);
  expect((await post('chief', { candidates: 'x', locale: 'de' })).status).toBe(422);
  expect((await post('chief', { candidates: three, locale: 'fr' })).status).toBe(422);
  // Without the optional binding the answer is simply empty.
  const none = await post('chief', body);
  expect(none.status).toBe(200);
  expect(await none.json()).toEqual([]);
  const run = vi.fn(answer({ explanations: [{ ref: '1', factors: ['fuel'] }] }));
  const ai = await post('chief', body, { ...env, AI: { run: (_model: string, input: unknown) => run(input) } });
  expect(await ai.json()).toEqual([{ candidateId: 'fuel-1', rank: 1, factors: ['fuel'] }]);
  expect(run).toHaveBeenCalledTimes(1);
  // The explanation never reaches the team object: no version, plan or candidate changes.
  expect(teams).not.toHaveBeenCalled();
});
