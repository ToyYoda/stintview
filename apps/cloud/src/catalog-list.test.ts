import { Miniflare } from 'miniflare';
import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { eligible, type CatalogRow } from '../../../packages/planner/src/endurance/events';
import { syncCatalog } from './catalog';
import type { MemberEnv } from './members';

const list = JSON.parse(readFileSync(new URL('../catalog/iracing.json', import.meta.url), 'utf8')) as CatalogRow[];
let mf: Miniflare | undefined;
afterEach(async () => { vi.unstubAllGlobals(); await mf?.dispose(); });

test('the shared race list only holds eligible races, each start once', () => {
  expect(list.length).toBeGreaterThan(0);
  expect(list.filter(row => !eligible(row))).toEqual([]);
  const keys = list.map(row => row.source + '/' + row.id + '/' + row.slot);
  expect(new Set(keys).size).toBe(keys.length);
  for (const row of list) expect(new Date(row.startMs).getUTCDay()).toBe(row.officialDay);
});

test('the server publishes the fetched race list and stays quiet when nothing changed', async () => {
  mf = new Miniflare({ script: 'export default {}', modules: true, compatibilityDate: '2026-05-01', d1Databases: ['DB'] });
  const DB = await mf.getD1Database('DB');
  const sql = readFileSync(new URL('../migrations/0005_catalog.sql', import.meta.url), 'utf8');
  await DB.prepare(sql.trim().replace(/;$/, '')).run();
  const fetch = vi.fn(async () => Response.json(list));
  vi.stubGlobal('fetch', fetch);
  const env = { DB, CATALOG_URL: 'https://example.test/races.json' } as unknown as MemberEnv;
  await syncCatalog(env);
  expect(fetch).toHaveBeenCalledWith('https://example.test/races.json', expect.anything());
  expect(await DB.prepare('SELECT count(*) AS n FROM catalog WHERE eligible=1').first('n')).toBe(list.length);
  await syncCatalog(env);
  expect(await DB.prepare('SELECT count(*) AS n FROM catalog').first('n')).toBe(list.length);
  fetch.mockResolvedValueOnce(Response.json([{ broken: true }]));
  await expect(syncCatalog(env)).rejects.toThrow('catalog invalid');
  await syncCatalog({ ...env, CATALOG_URL: undefined });
});
