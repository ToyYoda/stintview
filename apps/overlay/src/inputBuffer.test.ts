import { describe, expect, it } from 'vitest';
import { InputBuffer } from './feed.ts';

describe('InputBuffer.max', () => {
  const buf = new InputBuffer();
  // 30 Hz from t = 100 s: brake 0.9 at 100.5 s, 0.6 at 102.5 s
  const samples = Array.from({ length: 120 }, (_, i) => {
    const t = 100 + i / 30;
    const brake = Math.abs(t - 100.5) < 0.01 ? 0.9 : Math.abs(t - 102.5) < 0.01 ? 0.6 : 0.1;
    return [0, 0, brake, 1] as [number, number, number, number];
  });
  buf.push({ t: 'inputs', st: 100, dt: 1 / 30, samples, steerMax: 0, speed: 0, gear: 3 } as never);

  it('takes the highest brake value inside the window only', () => {
    expect(buf.max(2, 101.9, 103.9)).toBeCloseTo(0.6);
    expect(buf.max(2, 100, 102)).toBeCloseTo(0.9);
  });

  it('is 0 for a window without samples', () => {
    expect(buf.max(2, 200, 202)).toBe(0);
  });
});
