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
  expect(tier(usage(meter, { floor:.96 }))).toBe('control');
});

test('sum pilot and external consumption per quota before taking the maximum', () => {
  const meter = { inbound:0, requests:60000, activeSeconds:62400 };
  expect(tier(usage(meter, { requests:35000 }))).toBe('control');
  expect(tier(usage(meter, { gbSeconds:4550 }))).toBe('control');
  expect(tier(usage(meter, { gbSeconds:2600, requests:10000 }))).toBe('reduced');
});
