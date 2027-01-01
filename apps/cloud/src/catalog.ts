import type { Actor } from '@stintview/protocol';
import { eligible, type CatalogRow, type EntryKey } from '../../../packages/planner/src/endurance/events';
import { authenticate, hash } from './auth';
import { time } from './env';
import type { MemberEnv } from './members';

type Slot = CatalogRow & { eventId: string; slotId: string };
type Published = Slot & { publishedMs: number };

// Only the publication timestamp is metadata. Preserve array order and nested rule fields.
function content({publishedMs: _, ...slot}: Slot & {publishedMs?: number}) {
  return JSON.stringify(slot, (_key, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
}
type RecordRow = { payload: string; publishedMs: number };
const decode = (r: RecordRow): Published => ({...JSON.parse(r.payload), publishedMs:r.publishedMs});
const invalid = () => new Response(null,{status:422});
const label = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 256;

function checked(r: CatalogRow): boolean {
  return !!r && [r.source,r.id,r.season,r.seriesId,r.layout].every(label) &&
    (r.slot === undefined || label(r.slot)) &&
    Number.isSafeInteger(r.startMs) && Number.isFinite(new Date(r.startMs).valueOf()) &&
    Number.isInteger(r.officialDay) && r.officialDay >= 0 && r.officialDay <= 6 &&
    Number.isSafeInteger(r.durationSec) && r.durationSec > 0 &&
    Array.isArray(r.classes) && r.classes.length > 0 && r.classes.every(label) &&
    !!r.rules && typeof r.rules === 'object' && !Array.isArray(r.rules);
}

async function current(env: MemberEnv, slotId: string) {
  const row = await env.DB.prepare('SELECT * FROM catalog WHERE slotId=?').bind(slotId).first<RecordRow>();
  return row && decode(row);
}

async function lookup(env: MemberEnv, ids: string[]) {
  const rows = await env.DB.prepare('SELECT * FROM catalog WHERE slotId IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(ids)).all<RecordRow>();
  return new Map(rows.results.map(decode).map(row=>[row.slotId,row]));
}

export async function catalog(req: Request, env: MemberEnv, admin: boolean) {
  const path = new URL(req.url).pathname;
  if (req.method === 'GET' && path === '/api/v1/catalog') {
    const rows = await env.DB.prepare('SELECT * FROM catalog WHERE eligible=1').all<RecordRow>();
    return Response.json(rows.results.map(decode).sort((a,b)=>a.startMs-b.startMs));
  }
  if (!admin) return new Response(null,{status:403});
  if (req.method !== 'POST' || !['/api/v1/catalog/preview','/api/v1/catalog/publish'].includes(path))
    return new Response(null,{status:404});
  const changes = await apply(env, await req.json().catch(()=>null), path.endsWith('/publish'));
  return changes ? Response.json(changes) : invalid();
}

/** Compares rows with the published catalog and, when asked to, publishes the differences. Null for invalid rows. */
export async function apply(env: MemberEnv, rows: unknown, publish: boolean) {
  if (!Array.isArray(rows) || !rows.length || !rows.every(checked)) return null;
  const slots = new Map<string,Slot>();
  for (const {source,id,slot,season,seriesId,layout,startMs,officialDay,durationSec,classes,rules} of rows) {
    const eventId = await hash(JSON.stringify([source,id]));
    const slotId = await hash(JSON.stringify([eventId,slot]));
    const after = {source,id,slot,season,seriesId,layout,startMs,officialDay,durationSec,classes,rules,eventId,slotId};
    const duplicate = slots.get(slotId);
    if (duplicate && content(duplicate) !== content(after)) return null;
    slots.set(slotId,after);
  }
  const changes = [];
  const writes = [];
  const existing = await lookup(env,[...slots.keys()]);
  for (const after of slots.values()) {
    const before = existing.get(after.slotId) ?? null;
    const included = eligible(after);
    if (!before && !included) continue;
    if (before && content(before) === content(after)) continue;
    changes.push({before,after,included});
    writes.push(env.DB.prepare('INSERT OR REPLACE INTO catalog VALUES (?,?,?,?)')
      .bind(after.slotId,JSON.stringify(after),time(env),Number(included)));
  }
  if (publish && writes.length) await env.DB.batch(writes);
  return changes;
}

/** The shared race list every team picks from. The server fetches it, so new races arrive without anybody importing them. */
export async function syncCatalog(env: MemberEnv) {
  if (!env.CATALOG_URL) return;
  const res = await fetch(env.CATALOG_URL, { redirect: 'follow', headers: { accept: 'application/json' } });
  if (!res.ok) throw Error('catalog ' + res.status);
  const changes = await apply(env, await res.json(), true);
  if (!changes) throw Error('catalog invalid');
  if (changes.length) console.log('Catalog: ' + changes.length + ' races added or changed');
}

export interface RaceSql {
  exec(query:string,...params:string[]): Iterable<{payload:string; carEntryId:string; model?:string|null}>;
}

export function races(env: MemberEnv, sql: RaceSql) {
  sql.exec('CREATE TABLE IF NOT EXISTS races(slotId TEXT PRIMARY KEY, payload TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS entries(slotId TEXT, carEntryId TEXT, PRIMARY KEY(slotId,carEntryId))');
  // The car model (iRacing folder name, e.g. porsche992rgt3) an entry drives.
  sql.exec('CREATE TABLE IF NOT EXISTS entry_models(slotId TEXT, carEntryId TEXT, model TEXT NOT NULL, PRIMARY KEY(slotId,carEntryId))');

  async function copyRace(actor: Actor, slotId: string, carEntryId = 'first', model?: unknown): Promise<EntryKey> {
    if (actor.role !== 'chief') throw new Response(null,{status:403});
    if (!label(slotId) || !label(carEntryId)) throw invalid();
    if (model !== undefined && (typeof model !== 'string' || !/^[a-z0-9_]{1,64}$/.test(model))) throw invalid();
    const race = await current(env,slotId);
    if (!race || !eligible(race)) throw invalid();
    // Further vehicles share the same frozen parameters, even after a source correction.
    sql.exec('INSERT OR IGNORE INTO races VALUES (?,?)',slotId,JSON.stringify(race));
    sql.exec('INSERT OR IGNORE INTO entries VALUES (?,?)',slotId,carEntryId);
    if (model) sql.exec('INSERT OR REPLACE INTO entry_models VALUES (?,?,?)',slotId,carEntryId,model);
    return {teamId:actor.teamId,eventId:race.eventId,slotId,carEntryId};
  }

  async function list(teamId:string) {
    const rows = [...sql.exec('SELECT payload,carEntryId,model FROM races JOIN entries USING(slotId) LEFT JOIN entry_models USING(slotId,carEntryId)')];
    const copies = rows.map(({payload,carEntryId,model}) => ({race:JSON.parse(payload) as Published,carEntryId,model}));
    const catalog = await lookup(env,copies.map(x=>x.race.slotId));
    return copies.map(({race,carEntryId,model}) => {
      const {slotId,eventId} = race;
      const latest = catalog.get(slotId);
      const correction = latest && content(latest) !== content(race) ? latest : null;
      return {key:{teamId,eventId,slotId,carEntryId},race,correction,...model?{model}:{}};
    });
  }
  return {copyRace,list};
}

export async function raceRequest(req: Request, env: MemberEnv, sql: RaceSql) {
  const actor = await authenticate(req,env);
  if (!actor) return new Response(null,{status:403});
  const store = races(env,sql);
  if (req.method === 'GET') return Response.json(await store.list(actor.teamId));
  const body = await req.json().catch(()=>null) as Partial<EntryKey> & {model?:unknown} | null;
  if (!body?.slotId) return invalid();
  try {
    return Response.json(await store.copyRace(actor,body.slotId,body.carEntryId,body.model));
  } catch (e) {
    if (e instanceof Response) return e;
    throw e;
  }
}
