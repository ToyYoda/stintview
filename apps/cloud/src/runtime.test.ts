import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// workerd (Cloudflare and the self-hosted server) throws on redirect:'error'. Mocks in other tests do not notice.
it('outgoing requests only use redirect modes the Workers runtime accepts', () => {
  const dir = new URL('./', import.meta.url);
  const offenders = readdirSync(dir).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .filter(f => /redirect\s*:\s*['"]error['"]/.test(readFileSync(new URL(f, dir), 'utf8')));
  expect(offenders).toEqual([]);
});
