import { test, expect } from 'vitest';
import { account, budget, tier, usage } from './budget';

test('oneDay', () => {
  expect(budget(864000,86400).requests).toBe(43200);
  expect(tier(.85)).toBe('reduced');
  expect(tier(.95)).toBe('control');
  expect(tier(.8)).toBe('reduced');
  expect(tier(.799)).toBe('full');
  expect(tier(usage({ inbound:0, activeSeconds:86400, requests:0 }))).toBe('reduced');
  expect(tier(usage({ inbound:1000000, activeSeconds:0, requests:45000 }))).toBe('control');
});

test('UTC rollover resets requests and charges only the new day', () => {
  const meter = account(undefined, 86399000, false, false);
  expect(account(meter, 86401000, true, true)).toEqual({
    inbound:1, requests:0, activeSeconds:1, lastMs:86401000,
  });
  expect(tier(usage(meter, .96))).toBe('control');
});
