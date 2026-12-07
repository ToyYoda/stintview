import { describe, expect, it } from 'vitest';
import { InputBuffer } from './feed.ts';

/** 30 Hz samples from t = 100 s with the brake given as a function of time. */
function buffer(seconds: number, brake: (t: number) => number) {
  const buf = new InputBuffer();
  const samples = Array.from({ length: Math.round(seconds * 30) }, (_, i) => [0, 0, brake(100 + i / 30), 1]);
  buf.push({ t: 'inputs', st: 100, dt: 1 / 30, samples, steerMax: 0, speed: 0, gear: 3 } as never);
  return buf;
}
const near = (t: number, at: number) => Math.abs(t - at) < 0.01;

describe('InputBuffer.max', () => {
  const buf = buffer(4, (t) => (near(t, 100.5) ? 0.9 : near(t, 102.5) ? 0.6 : 0.1));

  it('takes the highest brake value inside the window only', () => {
    expect(buf.max(2, 101.9, 103.9)).toBeCloseTo(0.6);
    expect(buf.max(2, 100, 102)).toBeCloseTo(0.9);
  });

  it('is 0 for a window without samples', () => {
    expect(buf.max(2, 200, 202)).toBe(0);
  });
});

describe('InputBuffer.lastBrakeZone', () => {
  // Corner 1: 101–102 s, peak 0.9 with a short lift (trail braking) at 101.5 s.
  // Corner 2: 120–121 s, peak 0.6. Off the brake (0.02) in between.
  const buf = buffer(30, (t) => {
    if (t >= 101 && t < 102) return near(t, 101.2) ? 0.9 : t > 101.5 && t < 101.6 ? 0 : 0.5;
    if (t >= 120 && t < 121) return near(t, 120.5) ? 0.6 : 0.3;
    return 0.02;
  });

  it('holds the last corner long after braking, beyond the 12 s sample buffer', () => {
    const z = buf.lastBrakeZone(119)!;
    expect(z.peak).toBeCloseTo(0.9);
    expect(z.start).toBeCloseTo(101);
    expect(z.end).toBeCloseTo(102, 1);
  });

  it('a short lift does not end the zone', () => {
    expect(buf.brakeZones.length).toBe(2);
  });

  it('a chicane (second, lighter braking within 1.5 s) stays one corner with the first peak', () => {
    const chicane = buffer(10, (t) => (t >= 101 && t < 102 ? 0.9 : t >= 103 && t < 103.5 ? 0.2 : 0));
    expect(chicane.brakeZones.length).toBe(1);
    expect(chicane.lastBrakeZone(108)!.peak).toBeCloseTo(0.9);
    expect(chicane.lastBrakeZone(108)!.end).toBeCloseTo(103.5, 1);
  });

  it('braking again after a longer pause is the next corner', () => {
    const two = buffer(10, (t) => (t >= 101 && t < 102 ? 0.9 : t >= 104 && t < 104.5 ? 0.2 : 0));
    expect(two.brakeZones.length).toBe(2);
    expect(two.lastBrakeZone(108)!.peak).toBeCloseTo(0.2);
  });

  it('switches to the next corner as it starts, with the peak so far', () => {
    expect(buf.lastBrakeZone(120.2)!.peak).toBeCloseTo(0.3);
    expect(buf.lastBrakeZone(120.2)!.end).toBeNull();
    expect(buf.lastBrakeZone(125)!.peak).toBeCloseTo(0.6);
  });

  it('nothing before the first braking', () => {
    expect(buf.lastBrakeZone(100.5)).toBeNull();
  });
});
