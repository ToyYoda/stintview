import { describe, expect, it } from 'vitest';
import { lapStats } from './stats.ts';
import type { LapRecord } from './types.ts';

const T0 = Date.UTC(2026, 9, 10, 12);

function lap(time: number, extra: Partial<LapRecord> = {}): LapRecord {
  return {
    id: Math.random().toString(36), track: 1, trackName: 'Suzuka', car: 2, carName: 'Porsche', time, fuel: 3,
    tank: 90, at: T0, session: 'race', wet: false, src: 'live', ...extra,
  };
}

describe('lapStats', () => {
  it('uses dry non-qualifying laps, pace within 3 % of the best', () => {
    const laps = [
      lap(100), lap(101), lap(102), lap(102.5), lap(110), // 110 = traffic, outside 3 %
      lap(95, { session: 'qualify' }), lap(90, { wet: true }), lap(99, { track: 7 }),
      lap(101, { fuel: 3.4, tank: 100 }),
    ];
    const s = lapStats(laps, 1, 2);
    expect(s.best).toBe(100);
    expect(s.pace).toBe(101);
    expect(s.fuel).toBe(3);
    expect(s.tank).toBe(100);
    expect(s.laps).toBe(6);
  });

  it('is empty without laps on the combination', () => {
    expect(lapStats([lap(100)], 9, 2)).toEqual({ laps: 0, best: null, pace: null, fuel: null, tank: null });
  });
});
