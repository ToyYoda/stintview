import { describe, expect, it } from 'vitest';
import { countryCode } from './country.ts';
import { bestClassPositions, bestProjection, betweenRows, classBestStandings, focusCar, physicalGap, classStandings, computeBestStandings, relativeRows, computeStandings, isRaceSession, lappingRows, officialBestLaps, parseGrid, parseSessions, PitStopTracker, RaceField, StandingsTracker, trackGap, type CarInfo, type CarProgress, type PitState } from './standings.ts';
import type { Standings } from '@stintview/protocol';

const info = new Map<number, CarInfo>(
  Array.from({ length: 20 }, (_, i) => [i, { number: String(i + 1).padStart(2, '0'), name: `Driver ${i}` }]),
);
/** Car i is at `progress[i]` laps; class 0 unless given. */
const field = (progress: number[], classes: number[] = []): CarProgress[] =>
  progress.map((p, i) => ({ carIdx: i, progress: p, lastLap: 480 + i, classId: classes[i] ?? 0 }));

describe('computeStandings', () => {
  it('orders by distance on track, not by the official position', () => {
    // car 3 is ahead on track mid-lap although it may still be behind in iRacing's position
    const rows = computeStandings(field([5.2, 5.1, 5.0, 5.25]), 1, info);
    expect(rows.map((r) => [r.pos, r.carIdx])).toEqual([[1, 3], [2, 0], [3, 1], [4, 2]]);
    expect(rows.find((r) => r.isTeam)).toMatchObject({ pos: 3, number: '02', name: 'Driver 1' });
  });

  it('shows P1-P3 and three cars ahead and behind, without duplicates', () => {
    const progress = Array.from({ length: 15 }, (_, i) => 20 - i); // car i at P(i+1)
    const rows = computeStandings(field(progress), 9, info); // team at P10
    expect(rows.map((r) => r.pos)).toEqual([1, 2, 3, 7, 8, 9, 10, 11, 12, 13]);
    const nearTop = computeStandings(field(progress), 2, info); // team at P3
    expect(nearTop.map((r) => r.pos)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('ranks within the team car\'s class in multi-class races', () => {
    const rows = computeStandings(field([9, 8, 7, 6], [1, 0, 1, 0]), 3, info); // GT class = 0
    expect(rows.map((r) => [r.pos, r.carIdx])).toEqual([[1, 1], [2, 3]]);
  });

  it('returns nothing when the team car is not on track', () => {
    expect(computeStandings(field([1, 2]), 7, info)).toEqual([]);
  });
});

const car = (progress: number, estTime: number | null, lastLap: number | null = 100): CarProgress =>
  ({ carIdx: 0, progress, lastLap, classId: 0, estTime });

describe('RaceField: cars that finished or left stay in the order', () => {
  const order = (cars: CarProgress[], team = 2) => computeStandings(cars, team, info, 10, 10).map((r) => r.carIdx);
  const without = (cars: CarProgress[], ...idx: number[]) => cars.filter((c) => !idx.includes(c.carIdx));

  it('keeps a car that leaves the world during the race at its last place', () => {
    const rf = new RaceField();
    rf.update(field([5.5, 5.4, 5.3]), 100, 4);
    const rows = computeStandings(rf.update(without(field([5.6, 5.5, 5.4]), 0), 101, 4), 2, info);
    expect(rows.find((r) => r.isTeam)!.pos).toBe(3);
  });

  it('does not keep cars seen before the race is on', () => {
    const rf = new RaceField();
    rf.update(field([0.5, 0.4, 0.3]), 1, 1);
    expect(rf.update(without(field([0.5, 0.4, 0.3]), 0), 2, 1).map((c) => c.carIdx)).toEqual([1, 2]);
  });

  it('freezes finishers at the line: the cool-down lap and leaving the car change nothing', () => {
    const rf = new RaceField();
    rf.update(field([9.99, 9.95, 9.9]), 100, 4);
    rf.update(field([10.01, 9.97, 9.92]), 101, 5); // leader over the line as the flag comes out
    rf.update(field([10.2, 10.02, 9.94]), 110, 5); // car 1 finishes too
    expect(order(rf.update(field([10.3, 10.6, 9.96]), 140, 6))).toEqual([0, 1, 2]); // car 1 faster on the cool-down lap
    const after = rf.update(without(field([0, 0, 9.98]), 0, 1), 150, 6); // both out of the car
    expect(order(after)).toEqual([0, 1, 2]);
    expect(computeStandings(after, 2, info).find((r) => r.carIdx === 1)!.gap).toBeGreaterThan(0);
    const done = rf.update(field([0, 0, 10.01]).slice(2), 160, 6);
    const rows = computeStandings(done, 2, info);
    expect(rows.map((r) => r.carIdx)).toEqual([0, 1, 2]);
    expect(rows.find((r) => r.carIdx === 1)!.gap).toBeCloseTo(50); // finish times 110 and 160
  });

  it('a lapped car finishes on its own lap, behind', () => {
    const rf = new RaceField();
    rf.update(field([9.99, 8.5]), 100, 4);
    rf.update(field([10.01, 8.6]), 101, 5);
    const out = rf.update(without(field([0, 9.01]), 0), 200, 5);
    expect(computeStandings(out, 1, info).map((r) => [r.carIdx, r.lapsGap])).toEqual([[0, 1], [1, 0]]);
  });
});

describe('trackGap', () => {
  it('uses the time estimate on the same lap', () => {
    expect(trackGap(car(5.6, 58), car(5.5, 52), 100)).toBeCloseTo(6); // ahead
    expect(trackGap(car(5.4, 45), car(5.5, 52), 100)).toBeCloseTo(-7); // behind
  });

  it('bridges the start/finish line with the lap time', () => {
    // car ahead has just crossed the line (est 2 s), we are at 97 s of a 100 s lap
    expect(trackGap(car(6.02, 2), car(5.97, 97), 100)).toBeCloseTo(5);
    expect(trackGap(car(5.97, 97), car(6.02, 2), 100)).toBeCloseTo(-5);
  });

  it('bridges the line with the estimated lap of iRacing, not the real one', () => {
    // estimate scale 105 s, real lap 100 s: car ahead 2 s (est) past the line, we 3 s (est) before it
    const est = (progress: number, estTime: number, estLap = 105): CarProgress => ({ ...car(progress, estTime), estLap });
    expect(trackGap(est(6.02, 2), est(5.97, 102), 100)).toBeCloseTo(5);
    expect(trackGap(est(5.97, 102), est(6.02, 2), 100)).toBeCloseTo(-5);
    // not scaled with the last lap (a pit stop lap would distort every gap)
    expect(trackGap(est(5.6, 63), est(5.5, 52.5), 180)).toBeCloseTo(10.5);
    // other class (estimated lap 120 s) halfway round = halfway on our scale
    expect(trackGap({ ...car(5.6, 60), estLap: 120 }, est(5.5, 42), 100)).toBeCloseTo(10.5);
  });
});

describe('trackGap: the estimate restarting', () => {
  // 100 s estimated lap = last lap; car 5 s behind us on track
  it('car right behind, its estimate already restarted before the line', () => {
    const notes: string[] = [];
    // we 99.5 % (est 99.5), it 94.5 % but its estimate restarted (0.4 instead of 94.5)
    expect(trackGap(car(5.945, 0.4), car(5.995, 99.5), 100, (l) => notes.push(l))).toBeCloseTo(0.9);
    expect(notes).toHaveLength(1); // wrapped away from the line: logged
    // up to 0.20 the same case gave −99.1 (signs agreed, no wrap)
  });

  it('estimate jumping mid-lap: the distance counts, logged', () => {
    const notes: string[] = [];
    // last km of a 465 s lap: car 0.5 % behind us, but its estimate says 300 s less
    const est = (progress: number, estTime: number): CarProgress => ({ ...car(progress, estTime), estLap: 465 });
    expect(trackGap(est(5.955, 143), est(5.96, 446), 470, (l) => notes.push(l))).toBeCloseTo(-0.005 * 465);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('from the distance');
  });

  it('slow corner: estimate twice the distance gap stays', () => {
    const est = (progress: number, estTime: number): CarProgress => ({ ...car(progress, estTime), estLap: 465 });
    // 0.2 % of the lap = 0.93 s by distance, 2.0 s by the estimate (slow section)
    expect(trackGap(est(5.5, 230), est(5.502, 232), 470)).toBeCloseTo(-2);
  });

  it('a normal gap stays as it is and is not logged', () => {
    const notes: string[] = [];
    expect(trackGap(car(5.45, 44), car(5.5, 50), 100, (l) => notes.push(l))).toBeCloseTo(-6);
    // across the line (car in front has crossed it): the wrap is due, not logged
    expect(trackGap(car(6.02, 2), car(5.97, 97), 100, (l) => notes.push(l))).toBeCloseTo(5);
    expect(notes).toHaveLength(0);
  });
});

describe('trackGap (whole laps)', () => {
  it('adds whole laps for lapped cars', () => {
    expect(trackGap(car(4.5, 50), car(5.6, 58), 100)).toBeCloseTo(-108);
  });

  it('falls back to distance × lap time without estimates, null without lap time', () => {
    expect(trackGap(car(5.6, null), car(5.5, null), 100)).toBeCloseTo(10);
    expect(trackGap(car(5.6, null), car(5.5, null), null)).toBeNull();
  });
});

describe('gap on track (physicalGap)', () => {
  const est = (carIdx: number, progress: number, estTime: number, lastLap: number | null = null): CarProgress =>
    ({ carIdx, progress, lastLap, classId: 0, estTime, estLap: 465 });

  it('needs no lap time: works before our first lap', () => {
    expect(physicalGap(est(1, 0.53, 250), est(0, 0.5, 236))).toBeCloseTo(14);
  });

  it('ignores lap counts: a car right behind us whose count is a lap ahead (pits) stays right behind', () => {
    // last km of the lap: we at 0.95, the car at 0.947 but its count says one lap more
    expect(physicalGap(est(1, 31.947, 440), est(0, 30.95, 441.5, 470))).toBeCloseTo(-1.5);
  });

  it('across the line: one estimated lap added', () => {
    expect(physicalGap(est(1, 6.005, 2), est(0, 5.99, 460.5))).toBeCloseTo(6.5);
  });

  it('duel: a class neighbour on the same race lap shows the gap on track', () => {
    // count a lap more but 0.3 % behind on track (same race lap by the numbers: 0.997)
    const rows = computeStandings([est(0, 30.95, 441.5, 470), est(1, 31.947, 440)], 0, info);
    const r = rows.find((x) => x.carIdx === 1)!;
    expect(r.lapsGap).toBe(0);
    expect(r.gap).toBeCloseTo(-1.5); // up to 0.23.0: about +468 s
  });
});

describe('computeStandings extras', () => {
  it('reports gap, lap difference, tyre age and pit status per row', () => {
    const cars: CarProgress[] = [
      { carIdx: 0, progress: 5.5, lastLap: 100, classId: 0, estTime: 50 },
      { carIdx: 1, progress: 5.6, lastLap: 99, classId: 0, estTime: 60, onPitRoad: true },
    ];
    const rows = computeStandings(cars, 0, info, 3, 3, { tyreLaps: (i) => (i === 1 ? 12 : null) });
    expect(rows[0]).toMatchObject({ carIdx: 1, gap: 10, lapsGap: 0, tyreLaps: 12, inPit: true });
    expect(rows[1]).toMatchObject({ carIdx: 0, gap: 0, isTeam: true, tyreLaps: null, inPit: false });
  });
});

describe('Stint column across a restart of StintView', () => {
  const frame = (vars: Record<string, number | number[]>) => ({
    num: (n: string, i = 0) => { const v = vars[n]; return Array.isArray(v) ? v[i]! : (v ?? NaN); },
    has: (n: string) => n in vars,
    count: (n: string) => { const v = vars[n]; return Array.isArray(v) ? v.length : 0; },
    bool: (n: string) => vars[n] === 1,
  }) as never;
  const race = (t: number, laps: number[], pit: number[]) => frame({
    SessionTime: t, SessionNum: 2, SessionState: 4, PlayerCarIdx: 0,
    CarIdxLapCompleted: laps, CarIdxLapDistPct: laps.map(() => 0.5), CarIdxOnPitRoad: pit,
  });
  const memory = () => {
    const kept = new Map<string, PitState>();
    return { load: (k: string) => kept.get(k) ?? null, save: (k: string, s: PitState) => { kept.set(k, structuredClone(s)); } };
  };
  const stint = (s: Standings | null, carIdx: number) => s?.rows.find((r) => r.carIdx === carIdx)?.tyreLaps;

  it('sends live lap fractions on the class rows for the pit wall', () => {
    const tracker = new StandingsTracker(() => {});
    const result = tracker.onFrame(race(1000, [5, 6], [0, 0]));
    expect(result?.classes?.flatMap(c => c.rows.map(r => r.lapDistPct))).toEqual([0.5, 0.5]);
  });

  it('keeps the laps since the last stop for the same session', () => {
    const store = memory();
    const before = new StandingsTracker(() => {}, store);
    before.setSessionId('100/200');
    before.onFrame(race(1000, [5, 5], [0, 1]));
    before.onFrame(race(1001, [5, 5], [0, 0])); // car 1 leaves the pits after lap 5
    before.onFrame(race(1012, [6, 6], [0, 0])); // saved
    const after = new StandingsTracker(() => {}, store);
    after.setSessionId('100/200');
    expect(stint(after.onFrame(race(1500, [9, 9], [0, 0])), 1)).toBe(4);
    const other = new StandingsTracker(() => {}, store);
    other.setSessionId('100/201'); // another race
    expect(stint(other.onFrame(race(1500, [9, 9], [0, 0])), 1)).toBeNull();
  });

  it('a few frames with another SessionNum do not reset it (race 22.11.2026)', () => {
    const lines: string[] = [];
    const s = new StandingsTracker((l) => lines.push(l));
    s.onFrame(race(1000, [0, 0], [0, 0])); // start: both counted from lap 0
    s.onFrame(race(1001, [5, 5], [0, 1]));
    s.onFrame(race(1002, [5, 5], [0, 0])); // car 1 left the pits after lap 5
    for (let i = 0; i < 10; i++) expect(s.onFrame(frame({ SessionTime: 3 + i, SessionNum: 0, PlayerCarIdx: 0, CarIdxLapCompleted: [0, 0], CarIdxLapDistPct: [0.5, 0.5], CarIdxOnPitRoad: [0, 0] }))).toBeNull();
    const after = s.onFrame(race(1010, [8, 8], [0, 0]));
    expect([stint(after, 0), stint(after, 1)]).toEqual([8, 3]);
    expect(lines.some((l) => l.includes('ignored 10 frame(s)'))).toBe(true);
  });

  it('own car: one count with the others; a stop without new tyres keeps counting, new tyres start anew (23.11.2026)', () => {
    const own = (t: number, laps: number, pit: number, odo: number) => frame({
      SessionTime: t, SessionNum: 2, SessionState: 4, PlayerCarIdx: 0,
      CarIdxLapCompleted: [laps, laps], CarIdxLapDistPct: [0.5, 0.5], CarIdxOnPitRoad: [pit, pit],
      LFodometer: odo, RFodometer: odo, LRodometer: odo, RRodometer: odo,
    });
    const s = new StandingsTracker(() => {});
    s.setDrivers(new Map(), 5000);
    s.onFrame(own(1000, 0, 0, 9000)); // formation lap and the way out of the pits on the tyres
    expect(stint(s.onFrame(own(1002, 3, 0, 26000)), 0)).toBe(3); // as the others, not 5
    s.onFrame(own(1004, 5, 1, 36000)); // fuel only
    s.onFrame(own(1006, 5, 0, 36400));
    expect([stint(s.onFrame(own(1008, 7, 0, 46000)), 0), stint(s.onFrame(own(1010, 7, 0, 46100)), 1)]).toEqual([7, 2]);
    s.onFrame(own(1012, 9, 1, 56000)); // new tyres
    s.onFrame(own(1013, 9, 1, 0));
    s.onFrame(own(1014, 9, 0, 300));
    expect(stint(s.onFrame(own(1016, 11, 0, 10300)), 0)).toBe(2);
  });

  it('a new SessionNum that lasts starts the counting anew', () => {
    const s = new StandingsTracker(() => {});
    s.onFrame(race(1000, [0, 0], [0, 0]));
    const next = (t: number) => frame({ SessionTime: t, SessionNum: 3, SessionState: 4, PlayerCarIdx: 0, CarIdxLapCompleted: [7, 7], CarIdxLapDistPct: [0.5, 0.5], CarIdxOnPitRoad: [0, 0] });
    for (let i = 0; i < 179; i++) s.onFrame(next(i / 60));
    expect(stint(s.onFrame(next(10)), 1)).toBeNull(); // new session, seen mid-session: unknown
  });
});

describe('PitStopTracker', () => {
  it('counts laps since the car left pit road', () => {
    const p = new PitStopTracker();
    p.update([{ carIdx: 3, laps: 10, onPitRoad: false }]);
    expect(p.laps(3, 10)).toBeNull(); // first seen mid-race, no stop seen yet
    p.update([{ carIdx: 3, laps: 11, onPitRoad: true }]);
    p.update([{ carIdx: 3, laps: 11, onPitRoad: false }]);
    expect(p.laps(3, 15)).toBe(4);
  });

  it('counts from the start when the car is seen before its first lap', () => {
    const p = new PitStopTracker();
    p.update([{ carIdx: 1, laps: 0, onPitRoad: false }]);
    expect(p.laps(1, 7)).toBe(7);
    p.reset();
    expect(p.laps(1, 7)).toBeNull();
  });

  it('new session: a car first seen with the old lap count still counts from the start (12.10.2026)', () => {
    const p = new PitStopTracker();
    p.update([{ carIdx: 2, laps: 6, onPitRoad: false }]); // qualifying laps in the race's first frame
    for (let i = 0; i < 30; i++) p.update([{ carIdx: 2, laps: 0, onPitRoad: false }]); // lap 0 lasts
    expect(p.laps(2, 5)).toBe(5);
  });

  it('a single frame with lap count 0 does not undo a stop (race 23.11.2026)', () => {
    const p = new PitStopTracker();
    p.update([{ carIdx: 4, laps: 0, onPitRoad: false }]);
    p.update([{ carIdx: 4, laps: 15, onPitRoad: true }]);
    p.update([{ carIdx: 4, laps: 15, onPitRoad: false }]); // left the pits after lap 15
    p.update([{ carIdx: 4, laps: 0, onPitRoad: false }]); // torn frame
    p.update([{ carIdx: 4, laps: 16, onPitRoad: false }]);
    expect(p.laps(4, 18)).toBe(3);
    const q = new PitStopTracker();
    q.update([{ carIdx: 5, laps: 12, onPitRoad: false }]); // seen mid-race
    q.update([{ carIdx: 5, laps: 0, onPitRoad: false }]); // torn frame: not "seen from the start"
    expect(q.laps(5, 13)).toBeNull();
  });
});

describe('countryCode', () => {
  it('maps iRacing flair names to flag codes', () => {
    expect(countryCode('Germany')).toBe('de');
    expect(countryCode('Netherlands')).toBe('nl');
    expect(countryCode('United Kingdom')).toBe('gb');
    expect(countryCode('England')).toBe('gb-eng');
    expect(countryCode('Czech Republic')).toBe('cz');
    expect(countryCode('Bosnia and Herzegovina')).toBe('ba');
  });

  it('has no flag for Global / none', () => {
    expect(countryCode('Global')).toBeNull();
    expect(countryCode('-none-')).toBeNull();
    expect(countryCode(undefined)).toBeNull();
  });
});

describe('lappingRows', () => {
  const at = (carIdx: number, progress: number, classId = 0, onPitRoad = false): CarProgress =>
    ({ carIdx, progress, lastLap: 100, classId, onPitRoad });

  it('backmarker right in front, lapper right behind', () => {
    const rows = lappingRows([
      at(0, 10.50),
      at(1, 9.55, 1), // physically 5 % ahead, a lap down (other class) -> backmarker
      at(2, 10.60), // further ahead, same lap
      at(3, 11.47), // physically 3 % behind, a lap up -> lapper
      at(4, 10.40), // further behind, same lap
    ], 0, info, 100);
    expect(rows.map((r) => [r.carIdx, r.lap, r.otherClass])).toEqual([[1, 'backmarker', true], [3, 'lapper', false]]);
    expect(rows[0]!.gap).toBeCloseTo(5);
    expect(rows[1]!.gap).toBeCloseTo(-3);
  });

  it('nothing when the neighbours are on our lap, and cars in the pits are ignored', () => {
    expect(lappingRows([at(0, 10.5), at(1, 10.55), at(2, 10.45)], 0, info, 100)).toEqual([]);
    expect(lappingRows([at(0, 10.5), at(1, 9.52, 0, true), at(2, 10.6)], 0, info, 100)).toEqual([]);
  });
});

describe('betweenRows', () => {
  const at = (carIdx: number, progress: number, classId = 0, onPitRoad = false): CarProgress =>
    ({ carIdx, progress, lastLap: 100, classId, onPitRoad });

  it('cars on another lap between us and our class neighbours, nearest first', () => {
    const cars = [
      at(0, 10.50), // us
      at(1, 10.70), // class neighbour in front
      at(2, 10.30), // class neighbour behind
      at(3, 9.60, 1), // 10 % ahead, a lap down (other class)
      at(4, 8.55), // 5 % ahead, two laps down
      at(5, 10.60, 1), // 10 % ahead, same lap (other class) -> not shown
      at(6, 9.65, 0, true), // in the pits -> not shown
      at(7, 11.40, 1), // 10 % behind, a lap up
      at(8, 9.80), // further ahead than the neighbour in front -> not shown
    ];
    const { ahead, behind } = betweenRows(cars, 0, 1, 2, info, 100);
    expect(ahead.map((r) => [r.carIdx, r.lapsGap])).toEqual([[4, -2], [3, -1]]);
    expect(ahead[0]!.gap).toBeCloseTo(5);
    expect(ahead[1]!.otherClass).toBe(true);
    expect(behind.map((r) => [r.carIdx, r.lapsGap])).toEqual([[7, 1]]);
    expect(behind[0]!.gap).toBeCloseTo(-10);
  });

  it('nothing on a side without a class neighbour, at most `max` per side', () => {
    const cars = [at(0, 10.5), at(1, 10.9), ...[9.55, 9.6, 9.65, 9.7].map((p, i) => at(2 + i, p))];
    const { ahead, behind } = betweenRows(cars, 0, 1, null, info, 100, 3);
    expect(ahead.map((r) => r.carIdx)).toEqual([2, 3, 4]);
    expect(behind).toEqual([]);
  });

  it('neighbour more than a lap away: everything on the way counts', () => {
    const { ahead } = betweenRows([at(0, 10.5), at(1, 12.0), at(2, 9.9), at(3, 11.2)], 0, 1, null, info, 100);
    // car 2: 40 % ahead physically, a lap down; car 3: 70 % ahead on our lap -> not shown
    expect(ahead.map((r) => [r.carIdx, r.lapsGap])).toEqual([[2, -1]]);
  });
});

describe('practice and qualifying: ranking by best lap', () => {
  const best = (carIdx: number, t: number | null, classId = 0) => ({ carIdx, best: t, lastLap: t, classId });

  it('fastest first, own class only, cars without a time left out, gap to our best', () => {
    const rows = computeBestStandings([
      best(0, 101.5), best(1, 100.2), best(2, null), best(3, 99.9, 1), best(4, 102.0), best(5, 100.9),
    ], 0, info);
    expect(rows.map((r) => [r.pos, r.carIdx])).toEqual([[1, 1], [2, 5], [3, 0], [4, 4]]);
    expect(rows[0]!.gap).toBeCloseTo(-1.3); // 1.3 s faster than us
    expect(rows[3]!.gap).toBeCloseTo(0.5);
    expect(rows[2]).toMatchObject({ isTeam: true, gap: null, bestLap: 101.5 });
  });

  it('we have no time yet: listed last, no gaps', () => {
    const rows = computeBestStandings([best(0, null), best(1, 100), best(2, 101)], 0, info);
    expect(rows.map((r) => [r.pos, r.carIdx, r.gap])).toEqual([[1, 1, null], [2, 2, null], [3, 0, null]]);
  });

  it('session types from the YAML; only races keep the order on track', () => {
    const sessions = parseSessions('SessionInfo:\n Sessions:\n - SessionNum: 0\n   SessionType: Practice\n - SessionNum: 1\n   SessionType: Open Qualify\n - SessionNum: 2\n   SessionType: Race\n');
    expect([...sessions].map(([n, s]) => [n, s.type])).toEqual([[0, 'Practice'], [1, 'Open Qualify'], [2, 'Race']]);
    expect([0, 1, 2].map((n) => isRaceSession(sessions.get(n)?.type))).toEqual([false, false, true]);
    expect(isRaceSession(undefined)).toBe(true);
  });

  it('session laps: a number for sessions over laps, null for timed ones', () => {
    const sessions = parseSessions(['SessionInfo:', ' Sessions:', ' - SessionNum: 0', '   SessionType: Race', '   SessionLaps: 30', ' - SessionNum: 1', '   SessionType: Race', '   SessionLaps: unlimited', ''].join(String.fromCharCode(10)));
    expect(sessions.get(0)?.laps).toBe(30);
    expect(sessions.get(1)?.laps).toBeNull();
  });

  it('official results from the YAML decide order and best lap', () => {
    const sessions = parseSessions([
      'SessionInfo:', ' Sessions:', ' - SessionNum: 0', '   SessionType: Practice', '   ResultsPositions:',
      '   - Position: 1', '     CarIdx: 4', '     FastestTime: 100.5',
      '   - Position: 2', '     CarIdx: 0', '     FastestTime: 101.0',
      '   - Position: 3', '     CarIdx: 2', '     FastestTime: -1.0000', '',
    ].join('\n'));
    const results = sessions.get(0)!.results;
    expect(results).toEqual([{ carIdx: 4, position: 1, fastest: 100.5 }, { carIdx: 0, position: 2, fastest: 101 }, { carIdx: 2, position: 3, fastest: null }]);
    // Telemetry best laps include an invalid 99.0 of car 1 that the official results don't count.
    const field = officialBestLaps([best(0, 100.8), best(1, 99.0), best(2, 102.0), best(4, 100.5)], results);
    const rows = computeBestStandings(field, 0, info);
    expect(rows.map((r) => [r.pos, r.carIdx, r.bestLap])).toEqual([[1, 4, 100.5], [2, 0, 101]]);
  });

  it('official class position from iRacing decides and is shown (23.11.2026)', () => {
    // Live class positions (CarIdxClassPosition) differ from the order of the best laps.
    const cars = [{ ...best(0, 100.0), official: 3 }, { ...best(1, 100.5), official: 1 }, { ...best(2, 99.8), official: 2 }, best(3, 101), best(4, null)];
    const rows = computeBestStandings(cars, 0, info);
    expect(rows.map((r) => [r.pos, r.carIdx])).toEqual([[1, 1], [2, 2], [3, 0], [4, 3]]);
    expect(bestClassPositions(cars)).toEqual(new Map([[1, 1], [2, 2], [0, 3], [3, 4]]));
    expect(bestProjection(cars, 0, info, null)!.pos).toBe(3);
  });

  it('class position from the YAML when the telemetry has none; the live one wins', () => {
    const sessions = parseSessions([
      'SessionInfo:', ' Sessions:', ' - SessionNum: 0', '   SessionType: Practice', '   ResultsPositions:',
      '   - Position: 1', '     ClassPosition: 0', '     CarIdx: 4', '     FastestTime: 100.5',
      '   - Position: 2', '     ClassPosition: 1', '     CarIdx: 0', '     FastestTime: 101.0', '',
    ].join(String.fromCharCode(10)));
    const results = sessions.get(0)!.results;
    expect(results[1]).toEqual({ carIdx: 0, position: 2, classPosition: 2, fastest: 101 });
    const field = officialBestLaps([best(0, 100.8), { ...best(1, 100.2), official: 1 }, best(4, 100.5)], results);
    expect(field.map((c) => [c.carIdx, c.official, c.best])).toEqual([[0, 2, 101], [1, 1, 100.2], [4, 1, 100.5]]);
  });
});

describe('practice and qualifying: projection of the lap in progress', () => {
  const best = (carIdx: number, t: number | null, classId = 0) => ({ carIdx, best: t, lastLap: t, classId });
  // Us (car 0) P4 with 101.0; ahead 100.0, 100.4, 100.8; behind 101.5.
  const cars = [best(0, 101.0), best(1, 100.0), best(2, 100.4), best(3, 100.8), best(4, 101.5), best(5, 99.0, 1)];

  it('a faster lap moves us up: new position, next car to beat and the time still to find', () => {
    const p = bestProjection(cars, 0, info, 100.6)!;
    expect(p.pos).toBe(3);
    expect(p.target).toMatchObject({ carIdx: 2, pos: 2, bestLap: 100.4 });
    expect(p.needed).toBeCloseTo(0.2);
  });

  it('a slower lap keeps our position; the loss counts towards the car in front', () => {
    const p = bestProjection(cars, 0, info, 101.3)!;
    expect(p.pos).toBe(4);
    expect(p.target?.carIdx).toBe(3);
    expect(p.needed).toBeCloseTo(0.5);
  });

  it('without a lap in progress: our best against the car in front', () => {
    const p = bestProjection(cars, 0, info, null)!;
    expect([p.pos, p.target?.carIdx]).toEqual([4, 3]);
    expect(p.needed).toBeCloseTo(0.2);
  });

  it('fastest of the class: nobody left to beat; a tie does not pass', () => {
    expect(bestProjection(cars, 0, info, 99.5)).toMatchObject({ pos: 1, target: null, needed: null });
    expect(bestProjection(cars, 0, info, 100.4)).toMatchObject({ pos: 3, target: { carIdx: 2 } });
  });

  it('no time at all yet: last, nothing to compare', () => {
    expect(bestProjection([best(0, null), best(1, 100)], 0, info, null)).toMatchObject({ pos: 2, target: null, needed: null });
  });
});

describe('Relative and class standings', () => {
  // GT3 (class 1, faster) and GT4 (class 2); we are car 0 (GT3) at 5.50 laps
  const at = (carIdx: number, progress: number, classId: number, bestLap: number | null = null): CarProgress =>
    ({ carIdx, progress, lastLap: 100, bestLap, classId });
  const cars = [
    at(0, 5.5, 1, 99), at(1, 5.52, 1, 98), at(2, 5.6, 1, 97.5), at(3, 6.3, 1, 97), // 3: a lap up, 0.2 behind on track
    at(4, 4.53, 2, 110), at(5, 5.45, 1, 99.5), at(6, 4.0, 2, 109), at(7, 5.2, 2, 111), // 4: a lap down, 0.03 ahead on track
  ];
  const info = new Map<number, CarInfo>(cars.map((c) => [c.carIdx, {
    number: String(c.carIdx), name: `D${c.carIdx}`, className: c.classId === 1 ? 'GT3' : 'GT4',
    classColor: c.classId === 1 ? '#ffda59' : '#ff5888', classSpeed: c.classId === 1 ? 90 : 70,
  }]));

  it('relative: nearest in front and behind on track, front first, any class, lap status', () => {
    const rows = relativeRows(cars, 0, info, 100, 2);
    expect(rows.map((r) => r.carIdx)).toEqual([4, 1, 0, 5, 3]);
    expect(rows.find((r) => r.carIdx === 4)).toMatchObject({ lap: 'backmarker', pos: 2 }); // GT4 P2 a lap down
    expect(rows.find((r) => r.carIdx === 3)).toMatchObject({ lap: 'lapper', pos: 1 });
    expect(rows.find((r) => r.carIdx === 0)).toMatchObject({ isTeam: true, gap: 0, pos: 4 }); // GT3: 3, 2, 1, us
    expect(rows.find((r) => r.carIdx === 1)!.gap).toBeCloseTo(2);
    expect(rows.find((r) => r.carIdx === 5)!.gap).toBeCloseTo(-5);
  });

  it('relative: a car not over the start line yet is placed by track position only, no lap status', () => {
    // as live on 11.10.2026: we just past the line (lap 0, 0.006), car 9 with lap count −1 at
    // 0.91 – 9.6 % of a lap behind us on track, not a lap up
    const field = [at(0, 0.006, 1), { ...at(9, 0.91, 1), notStarted: true }];
    const r = relativeRows(field, 0, info, 100, 5).find((x) => x.carIdx === 9)!;
    expect(r.lap).toBeUndefined();
    expect(r.gap).toBeCloseTo(-9.6);
  });

  it('relative: no lap status outside races', () => {
    expect(relativeRows(cars, 0, info, 100, 2, () => null, false).some((r) => r.lap)).toBe(false);
  });

  it('class standings: fastest class first, gap to the class leader in s or laps', () => {
    const classes = classStandings(cars, 0, info, () => null, 1, 1);
    expect(classes.map((c) => [c.name, c.own, c.best])).toEqual([['GT3', true, 97], ['GT4', false, 109]]);
    const gt3 = classes[0]!.rows;
    expect(gt3.map((r) => [r.pos, r.carIdx])).toEqual([[1, 3], [3, 1], [4, 0], [5, 5]]); // P1 + us (P4) ± 1
    expect(gt3[1]!.lapsGap).toBe(0); // 0.78 laps behind the leader: a time
    expect(gt3[1]!.gap).toBeCloseTo(78);
    const gt4 = classes[1]!.rows;
    expect(gt4.map((r) => r.carIdx)).toEqual([7]);
  });

  it('class standings: whole laps behind the leader', () => {
    const classes = classStandings([at(0, 5.5, 1), at(1, 7.6, 1)], 0, info);
    expect(classes[0]!.rows.find((r) => r.carIdx === 0)).toMatchObject({ gap: null, lapsGap: -2 });
  });

  it('class standings in qualifying: by best lap, gap = best − leader', () => {
    const field = [
      { carIdx: 0, best: 99, lastLap: 99, classId: 1 }, { carIdx: 1, best: 98, lastLap: 98, classId: 1 },
      { carIdx: 4, best: 110, lastLap: 110, classId: 2 }, { carIdx: 6, best: null, lastLap: null, classId: 2 },
    ];
    const classes = classBestStandings(field, 0, info);
    expect(classes[0]!.rows.map((r) => [r.carIdx, r.gap])).toEqual([[1, 0], [0, 1]]);
    expect(classes[1]!.rows.map((r) => r.carIdx)).toEqual([4]); // no time: not listed
  });
});

describe('focusCar', () => {
  const f = (vars: Record<string, number | number[]>) => ({
    num: (n: string, i = 0) => { const v = vars[n]; return Array.isArray(v) ? v[i]! : (v ?? NaN); },
    has: (n: string) => n in vars,
  }) as never;

  it('own car when it is on track, else the car on camera', () => {
    expect(focusCar(f({ PlayerCarIdx: 1, CamCarIdx: 2, CarIdxLapDistPct: [0.1, 0.2, 0.3] }))).toBe(1);
    // spectator: own entry not on track (pct −1)
    expect(focusCar(f({ PlayerCarIdx: 1, CamCarIdx: 2, CarIdxLapDistPct: [0.1, -1, 0.3] }))).toBe(2);
    // own entry is a spectator slot (not racing)
    expect(focusCar(f({ PlayerCarIdx: 0, CamCarIdx: 2, CarIdxLapDistPct: [0.1, 0.2, 0.3] }), (i) => i === 0)).toBe(2);
  });
});

describe('Grid and formation lap: starting grid (wish 07.12.2026)', () => {
  const frame = (vars: Record<string, number | number[]>) => ({
    num: (n: string, i = 0) => { const v = vars[n]; return Array.isArray(v) ? v[i]! : (v ?? NaN); },
    has: (n: string) => n in vars,
    count: (n: string) => { const v = vars[n]; return Array.isArray(v) ? v.length : 0; },
    bool: (n: string) => vars[n] === 1,
  }) as never;
  // Car 0 (player) starts 3rd but is furthest round the formation lap; car 2 is on pole.
  // CarIdxPosition 1, 2, 3 (as the car numbers) must not count.
  const at = (t: number, state: number) => frame({
    SessionTime: t, SessionNum: 2, SessionState: state, PlayerCarIdx: 0,
    CarIdxLapCompleted: [-1, -1, -1], CarIdxLapDistPct: [0.6, 0.5, 0.4], CarIdxOnPitRoad: [0, 0, 0],
    CarIdxPosition: [1, 2, 3],
  });
  const order = (s: Standings | null) => s?.rows.map((r) => [r.pos, r.carIdx]);
  const grid = parseGrid([
    'QualifyResultsInfo:', ' Results:', ' - Position: 0', '   CarIdx: 2', ' - Position: 1', '   CarIdx: 1', ' - Position: 2', '   CarIdx: 0', '',
  ].join('\n'));

  it('before green the rows follow the qualifying grid, not the order on track or CarIdxPosition', () => {
    const s = new StandingsTracker(() => {});
    s.setGrid(grid);
    expect(order(s.onFrame(at(100, 1)))).toEqual([[1, 2], [2, 1], [3, 0]]);
    expect(s.onFrame(at(102, 3))!.relative!.find((r) => r.carIdx === 0)!.pos).toBe(3);
  });

  it('from the green flag on: live order on track again', () => {
    const s = new StandingsTracker(() => {});
    s.setGrid(grid);
    s.onFrame(at(100, 3));
    expect(order(s.onFrame(at(102, 4)))).toEqual([[1, 0], [2, 1], [3, 2]]);
  });

  it('no qualifying results: order on track also before green', () => {
    const s = new StandingsTracker(() => {});
    s.setGrid(parseGrid('WeekendInfo:\n TrackName: suzuka\n'));
    expect(order(s.onFrame(at(100, 3)))).toEqual([[1, 0], [2, 1], [3, 2]]);
  });
});
