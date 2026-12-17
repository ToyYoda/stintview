import { test, expect } from 'vitest';
import { unpack, type Telemetry, type SessionInfo } from '@stintview/protocol';
import { batch, FrameBatcher } from './index';

const session = {
  t: 'session', track: 'A', car: 'B', driverName: 'C', teamName: 'D',
  sessionType: 'Race', carIdx: 1, carNumber: 2, sessionId: 'race', headings: [1, 2],
} satisfies SessionInfo & { headings: number[] };

test('batchOneSecond', () => {
  const samples = Array.from({ length: 30 }, (_, i) => {
    const ms = 57 + Math.floor(i * 1000 / 30);
    return [
      { ms, data: { ...session } },
      { ms, data: { t: 'standings', sessionTime: i, rows: [], mode: i < 15 ? 'best' : 'race' } },
      { ms, data: { t: 'inputs', st: i / 30, dt: 1 / 30, samples: [[i, 0, 0, 1]], steerMax: 1, speed: 10, gear: 1 } },
    ] satisfies { ms: number; data: Telemetry }[];
  }).flat();
  const frames = batch(samples);
  expect(frames.length).toBeLessThanOrEqual(10);
  const decoded = frames.flatMap(frame => frame.payloads.map(bytes => unpack<Telemetry>(bytes)));
  const decodedInputs = decoded.flatMap(data => data.t === 'inputs' ? data.samples : []);
  expect(decodedInputs).toHaveLength(30);
  expect(decodedInputs.map(sample => sample[0])).toEqual(Array.from({ length: 30 }, (_, i) => i));
  const maps = decoded.filter(data => data.t === 'session');
  expect(maps[0]).toEqual(session);
  const repeatedMaps = maps.slice(1);
  expect(repeatedMaps).toHaveLength(0);
  expect(decoded.filter(data => data.t === 'standings')).toHaveLength(2);
});

test('half-open windows and source metadata', () => {
  const frames = batch([0, 99, 100].map(ms => ({ ms, data: { ...session, driverName: String(ms) } })),
    { sourceId: 'device', epoch: 3, seq: 9, sessionId: 'race' });
  expect(frames.map(f => f.payloads.length)).toEqual([2, 1]);
  expect(frames[1]).toMatchObject({ version: 1, sourceId: 'device', epoch: 3, seq: 10, sessionId: 'race' });
});

test('one lease keeps sequence and map between flushes, rejecting mixed sessions atomically', () => {
  const sender = new FrameBatcher({ sourceId: 'device', epoch: 1, seq: 1, sessionId: 'race' });
  const first = { ms: 0, data: session };
  expect(() => sender.batch([first, { ms: 5, data: { ...session, sessionId: 'other' } }])).toThrow();
  expect(sender.batch([first], 100)[0]?.seq).toBe(1);
  expect(sender.batch([{ ...first, ms: 100 }])).toEqual([]);
  const changed = { ...session, headings: [3, 4] };
  expect(sender.batch([{ ms: 200, data: changed }], 300)[0]?.seq).toBe(2);
});

test('a late timer leaves the partial window open across flushes', () => {
  const sender = new FrameBatcher({ sourceId: 'device', epoch: 1, seq: 1, sessionId: 'race' });
  const samples = [0, 33, 66, 100, 133, 166, 200].map(ms => ({ ms, data: { ...session, driverName: String(ms) } }));
  const late = sender.batch(samples.slice(0, 5), 140);
  expect(late.map(f => f.payloads.length)).toEqual([3]);
  const next = sender.batch(samples.slice(5), 200);
  expect(next.map(f => f.payloads.length)).toEqual([3]);
  expect(sender.batch([], 299)).toEqual([]);
  expect(sender.batch([], 300).map(f => f.seq)).toEqual([3]);
});
