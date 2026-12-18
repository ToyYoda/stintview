import type { ClassStandings, StandingRow, Standings } from '@stintview/protocol';
import type { Frame } from './irsdk/layout.ts';
import { parseSessionYaml } from './session.ts';

export interface CarProgress {
  carIdx: number;
  /** Laps completed + fraction of the current lap: the running order on track. */
  progress: number;
  /** Last lap time in seconds, null if none yet. */
  lastLap: number | null;
  /** Best lap time in seconds (CarIdxBestLapTime), null if none yet. */
  bestLap?: number | null;
  /** Lap count still −1: not over the start line yet (out of the pits, before the start). */
  notStarted?: boolean;
  classId: number;
  /** iRacing's estimate of the time from the start/finish line to the car's current spot, null if unknown. */
  estTime?: number | null;
  /** iRacing's estimated lap time of the car's class (CarClassEstLapTime): the scale of `estTime`. */
  estLap?: number | null;
  onPitRoad?: boolean;
  /** Session time the car took the chequered flag (race): its progress is frozen at the line from then on. */
  finishedAt?: number;
  /** No longer in the world (left the car, disconnected): last seen values, kept for the order (race). */
  gone?: boolean;
  /**
   * Starting position before the green flag (grid, formation lap): then it decides the order,
   * so everyone sees where they belong at the start (wish 07.12.2026). Unset once racing.
   */
  grid?: number;
}

/**
 * Running order: before the green flag the starting position (cars without one after those
 * with one), else further first; on the same progress the earlier finisher first.
 */
export const byRunningOrder = (a: CarProgress, b: CarProgress) =>
  (a.grid ?? Infinity) - (b.grid ?? Infinity) || b.progress - a.progress || (a.finishedAt ?? Infinity) - (b.finishedAt ?? Infinity);

/** Gap between two finishers on the same lap: the difference of their finish times (+ = `car` ahead). */
function finishGap(car: CarProgress, team: CarProgress): number | null {
  return car.finishedAt !== undefined && team.finishedAt !== undefined && Math.trunc(car.progress - team.progress) === 0
    ? team.finishedAt - car.finishedAt : null;
}

export interface CarInfo {
  number: string; name: string; /** ISO code for the flag, e.g. "de". */ country?: string | null;
  team?: string | null; car?: string | null; irating?: number | null; license?: { text: string; color: string } | null;
  /** CarClassEstLapTime in seconds. */ estLap?: number | null;
  /** Class short name, colour "#rrggbb", relative speed (higher = faster); pace car / spectator. */
  className?: string; classColor?: string; classSpeed?: number; notRacing?: boolean;
}

export interface StandingsExtras {
  /** Tyre age in laps per carIdx (null = unknown). */
  tyreLaps?: (carIdx: number) => number | null;
  /** Diagnostics: odd gaps with their raw values (recorder.log). */
  note?: (line: string) => void;
}

/** Fraction of the lap, 0..1. */
const frac = (progress: number) => progress - Math.floor(progress);

/** Physical offset on track in laps, −0.5..0.5 (+ = in front of us): positions only, no lap counts. */
export function trackOffset(car: CarProgress, team: CarProgress): number {
  const o = frac(car.progress) - frac(team.progress);
  return o > 0.5 ? o - 1 : o <= -0.5 ? o + 1 : o;
}

/**
 * Gap on track in seconds (+ = in front of us, the nearer way round, as in iRacing's Relative):
 * the difference of iRacing's time estimates for the two spots (CarIdxEstTime), one estimated
 * class lap (CarClassEstLapTime) added or taken off when the line lies between the cars. Uses
 * positions only – neither lap counts nor lap times (up to 0.23.0 it went through the race gap
 * and needed our last lap: empty before the first one, and a lap count off by one at the pits
 * gave hundreds of seconds). Without estimates: offset × estimated lap.
 */
export function physicalGap(car: CarProgress, team: CarProgress): number | null {
  const o = trackOffset(car, team);
  const est = car.estTime, ownEst = team.estTime;
  // Scale of the estimate (for crossing the line): our class's estimated lap, else our last lap.
  const ownLap = team.estLap ?? team.lastLap ?? null;
  if (est != null && ownEst != null && est >= 0 && ownEst >= 0 && ownLap) {
    // Another class has another estimated lap: the car's spot on our scale.
    const spot = car.estLap && team.estLap ? est * team.estLap / car.estLap : est;
    const raw = spot - ownEst;
    let dt = raw;
    for (const c of [raw - ownLap, raw + ownLap]) if (Math.abs(c - o * ownLap) < Math.abs(dt - o * ownLap)) dt = c;
    return dt;
  }
  return ownLap ? o * ownLap : null;
}

/**
 * Time gap from the team car to `car` along the track in seconds; positive = `car` is ahead.
 * Uses iRacing's per-car time estimate (`CarIdxEstTime`: time from the line to the car's spot
 * on a reference lap of its class, 0 … `estLap`; accounts for slow and fast sections, like
 * iRacing's Relative) and the team car's last lap for whole laps; falls back to distance ×
 * lap time. The estimate restarts once per lap – not necessarily in the same frame as the
 * position on the lap: of the difference and the difference ± one estimated lap, the one that
 * fits the distance on track best counts (up to 0.20 only a wrap when the signs disagreed, with
 * the real lap: a car right behind us showed > 300 s, race 10.10.2026). Not scaled to the
 * real lap: a pit stop or yellow flag lap as last lap would distort every gap.
 * Way off the distance on track, the distance counts. `note` gets odd cases (a wrap without the
 * line between the cars or the other way round, a gap way off the distance) for the log.
 * Returns null without a reference lap time.
 */
export function trackGap(
  car: CarProgress, team: CarProgress, lapRef: number | null, note?: (line: string) => void,
): number | null {
  const dp = car.progress - team.progress;
  const laps = Math.trunc(dp);
  const rest = dp - laps; // fraction of a lap between the cars, beyond whole laps
  const est = car.estTime, ownEst = team.estTime;
  if (est != null && ownEst != null && est >= 0 && ownEst >= 0) {
    const ownLap = team.estLap ?? lapRef;
    // Another class has another estimated lap: the car's spot on our scale.
    const spot = team.estLap && car.estLap ? est * team.estLap / car.estLap : est;
    const raw = spot - ownEst; // same lap: time between the two spots
    if (!ownLap) return laps === 0 && Math.sign(raw) === Math.sign(rest) ? raw : null;
    const expected = rest * ownLap;
    let dt = raw;
    for (const c of [raw - ownLap, raw + ownLap]) if (Math.abs(c - expected) < Math.abs(dt - expected)) dt = c;
    // Way off the distance on track (> 5 s + 50 %; slow corners differ by up to ~2×): the
    // estimate jumped – take the distance. Seen as "> 300 s" for a car right behind us in the
    // last km of the Nordschleife (race 10.10.2026, not near the line); cause unknown, logged.
    const off = Math.abs(dt - expected) > 5 + 0.5 * Math.abs(expected);
    const estimate = dt;
    if (off) dt = expected;
    if (note) {
      // A wrap is due when the line lies between the two cars (the one in front has crossed it).
      const pct = (p: number) => p - Math.floor(p);
      const across = rest !== 0 && (rest > 0) === (pct(car.progress) < pct(team.progress));
      if (off || (estimate !== raw) !== across) {
        note(`car ${car.carIdx}: ${dt.toFixed(1)} s${off ? ' from the distance' : ''} (estimate ${raw.toFixed(1)}${estimate !== raw ? ` → ${estimate.toFixed(1)}` : ''}, distance ${expected.toFixed(1)}) – `
          + `car ${car.progress.toFixed(4)} est ${est.toFixed(1)}, us ${team.progress.toFixed(4)} est ${ownEst.toFixed(1)}, `
          + `est lap ${ownLap.toFixed(1)}, last lap ${lapRef?.toFixed(1) ?? '–'}`);
      }
    }
    if (lapRef) return dt + laps * lapRef;
    return laps === 0 ? dt : null;
  }
  return lapRef ? dp * lapRef : null;
}

/**
 * The car the panels are about: this PC's car (also while watching it from outside the car), or –
 * for a spectator without a car of their own on track – the car iRacing's camera shows (since
 * 0.24.1: watching a race with nobody of the team connected, the panels stayed empty).
 */
export function focusCar(f: Frame, notRacing: (carIdx: number) => boolean = () => false): number {
  const player = f.num('PlayerCarIdx');
  const onTrack = (i: number) => Number.isInteger(i) && i >= 0 && !notRacing(i) && f.num('CarIdxLapDistPct', i) >= 0;
  if (onTrack(player)) return player;
  const cam = f.has('CamCarIdx') ? f.num('CamCarIdx') : -1;
  return onTrack(cam) ? cam : player;
}

/**
 * Lap time to convert distances and whole laps: the car's last lap, before its first one iRacing's
 * estimated lap of its class (gaps stayed empty until we had completed a lap, 11.10.2026).
 */
export function lapRefOf(c: CarProgress | undefined): number | null {
  return c?.lastLap ?? c?.estLap ?? null;
}

/**
 * Running order on track (not iRacing's once-per-lap official position), within the team
 * car's class when there are several classes. Returns P1–P`top` plus `around` cars ahead of
 * and behind the team car, without duplicates, in position order.
 */
export function computeStandings(
  cars: CarProgress[], teamIdx: number, info: Map<number, CarInfo>, top = 3, around = 3,
  extras: StandingsExtras = {},
): StandingRow[] {
  const team = cars.find((c) => c.carIdx === teamIdx);
  if (!team) return [];
  const field = cars
    .filter((c) => c.classId === team.classId)
    .sort(byRunningOrder);
  const at = field.findIndex((c) => c.carIdx === teamIdx);
  const wanted = new Set<number>();
  for (let i = 0; i < Math.min(top, field.length); i++) wanted.add(i);
  for (let i = Math.max(0, at - around); i <= Math.min(field.length - 1, at + around); i++) wanted.add(i);
  const lapRef = lapRefOf(team);
  return [...wanted].sort((a, b) => a - b).map((i) => {
    const c = field[i]!;
    const d = info.get(c.carIdx);
    const isTeam = c.carIdx === teamIdx;
    return {
      pos: i + 1,
      carIdx: c.carIdx,
      number: d?.number ?? '?',
      name: d?.name ?? '',
      country: d?.country ?? null,
      lastLap: c.lastLap,
      isTeam,
      // Same race lap: the gap on track (wish 11.10.2026, as iRacing's Relative); else the race gap.
      gap: isTeam ? 0 : finishGap(c, team)
        ?? (Math.trunc(c.progress - team.progress) === 0 ? sameLapGap(c, team, lapRef, extras.note) : trackGap(c, team, lapRef)),
      lapsGap: isTeam ? 0 : Math.trunc(c.progress - team.progress),
      tyreLaps: extras.tyreLaps?.(c.carIdx) ?? null,
      inPit: c.onPitRoad ?? false,
    };
  });
}

/**
 * Gap to a class neighbour on the same race lap: on track. Logged when the race gap says
 * something quite different (lap count and position don't match, e.g. at the pits).
 */
function sameLapGap(c: CarProgress, team: CarProgress, lapRef: number | null, note?: (line: string) => void): number | null {
  const gap = physicalGap(c, team);
  if (note && gap !== null) {
    const race = trackGap(c, team, lapRef);
    if (race !== null && Math.abs(race - gap) > 30) {
      note(`car ${c.carIdx}: same race lap, on track ${gap.toFixed(1)} s, race gap ${race.toFixed(1)} s – car ${c.progress.toFixed(4)} est ${c.estTime?.toFixed(1)}, `
        + `us ${team.progress.toFixed(4)} est ${team.estTime?.toFixed(1)}, est lap ${team.estLap?.toFixed(1) ?? '–'}`);
    }
  }
  return gap;
}

/**
 * The car physically right in front of us and right behind us on track, any class, not in
 * the pits. Returned only if it is at least a lap down (the one in front: a backmarker we are
 * about to lap) or a lap up (the one behind: about to lap us).
 */
export function lappingRows(
  cars: CarProgress[], teamIdx: number, info: Map<number, CarInfo>, lapRef: number | null,
  tyreLaps: (carIdx: number) => number | null = () => null,
): StandingRow[] {
  const team = cars.find((c) => c.carIdx === teamIdx);
  if (!team) return [];
  type Near = { c: CarProgress; o: number; laps: number };
  let ahead: Near | null = null;
  let behind: Near | null = null;
  for (const c of cars) {
    if (c.carIdx === teamIdx || c.onPitRoad) continue;
    const diff = c.progress - team.progress;
    const laps = Math.round(diff);
    const o = diff - laps; // physical offset on track in laps, -0.5..0.5
    if (o > 0 && (!ahead || o < ahead.o)) ahead = { c, o, laps };
    if (o < 0 && (!behind || o > behind.o)) behind = { c, o, laps };
  }
  const row = (x: Near, lap: 'backmarker' | 'lapper'): StandingRow =>
    ({ ...physicalRow(x.c, team, x.o, x.laps, info, lapRef, tyreLaps), lap });
  const out: StandingRow[] = [];
  if (ahead && ahead.laps <= -1) out.push(row(ahead, 'backmarker'));
  if (behind && behind.laps >= 1) out.push(row(behind, 'lapper'));
  return out;
}

/**
 * A car near us on track: `o` = physical offset in laps (+ ahead), `laps` = whole laps it is
 * ahead (+) or behind (−) in the race. gap = physical gap on track in seconds.
 */
function physicalRow(
  c: CarProgress, team: CarProgress, o: number, laps: number, info: Map<number, CarInfo>, lapRef: number | null,
  tyreLaps: (carIdx: number) => number | null,
): StandingRow {
  const d = info.get(c.carIdx);
  const gap = physicalGap(c, team);
  return {
    pos: 0, carIdx: c.carIdx, number: d?.number ?? '?', name: d?.name ?? '', country: d?.country ?? null,
    lastLap: c.lastLap, isTeam: false, gap, lapsGap: laps, tyreLaps: tyreLaps(c.carIdx), inPit: false,
    otherClass: c.classId !== team.classId,
  };
}

/** Position of each car in its class by running order on track (carIdx -> position). */
export function classPositions(cars: CarProgress[]): Map<number, number> {
  const out = new Map<number, number>();
  const byClass = new Map<number, CarProgress[]>();
  for (const c of cars) byClass.set(c.classId, [...(byClass.get(c.classId) ?? []), c]);
  for (const field of byClass.values()) {
    field.sort(byRunningOrder).forEach((c, i) => out.set(c.carIdx, i + 1));
  }
  return out;
}

/**
 * Relative panel: the `n` cars nearest in front of and behind us on track – any class, also in
 * the pits – and our own row, front first. pos = position in the car's class; gap = seconds on
 * track (+ in front); in races lap = 'backmarker' a lap or more down on us, 'lapper' a lap or
 * more up (practice/qualifying: no lap status – everyone drives a different number of laps).
 * A car (or we) not over the start line yet has no comparable lap count: only its place on track counts.
 * `positions`: class positions of the whole race field (also cars that finished or left), else from `cars`.
 */
export function relativeRows(
  cars: CarProgress[], teamIdx: number, info: Map<number, CarInfo>, lapRef: number | null, n = 5,
  tyreLaps: (carIdx: number) => number | null = () => null, race = true, positions?: Map<number, number>,
): StandingRow[] {
  const team = cars.find((c) => c.carIdx === teamIdx);
  if (!team) return [];
  const pos = positions ?? classPositions(cars);
  const near = cars.filter((c) => c.carIdx !== teamIdx).map((c) => {
    const diff = c.progress - team.progress;
    const laps = Math.round(diff);
    const o = diff - laps; // physical offset in laps, -0.5..0.5
    // Lap count not comparable: the car as if on our lap, at its place on track.
    if (c.notStarted || team.notStarted) return { c: { ...c, progress: team.progress + o }, o, laps: 0 };
    return { c, o, laps };
  });
  const ahead = near.filter((x) => x.o > 0).sort((a, b) => a.o - b.o).slice(0, n).reverse();
  const behind = near.filter((x) => x.o <= 0).sort((a, b) => b.o - a.o).slice(0, n);
  const row = (x: { c: CarProgress; o: number; laps: number }): StandingRow => ({
    ...physicalRow(x.c, team, x.o, x.laps, info, lapRef, tyreLaps),
    pos: pos.get(x.c.carIdx) ?? 0, inPit: x.c.onPitRoad ?? false,
    ...(race && x.laps < 0 ? { lap: 'backmarker' as const } : race && x.laps > 0 ? { lap: 'lapper' as const } : {}),
  });
  const d = info.get(teamIdx);
  const own: StandingRow = {
    pos: pos.get(teamIdx) ?? 0, carIdx: teamIdx, number: d?.number ?? '?', name: d?.name ?? '', country: d?.country ?? null,
    lastLap: team.lastLap, isTeam: true, gap: 0, lapsGap: 0, tyreLaps: tyreLaps(teamIdx), inPit: team.onPitRoad ?? false,
  };
  return [...ahead.map(row), own, ...behind.map(row)];
}

/** Fastest class first (iRacing's relative speed), then by class id. */
function classOrder(info: Map<number, CarInfo>, cars: { carIdx: number; classId: number }[]) {
  const speed = new Map<number, number>();
  for (const c of cars) if (!speed.has(c.classId)) speed.set(c.classId, info.get(c.carIdx)?.classSpeed ?? 0);
  return [...speed.keys()].sort((a, b) => speed.get(b)! - speed.get(a)! || a - b);
}

/** Rows to list in a class: P1–P`top`, and around us in our own class. */
function listed(count: number, at: number, top: number, around: number) {
  const want = new Set<number>();
  for (let i = 0; i < Math.min(top, count); i++) want.add(i);
  if (at >= 0) for (let i = Math.max(0, at - around); i <= Math.min(count - 1, at + around); i++) want.add(i);
  return [...want].sort((a, b) => a - b);
}

function classHeader(classId: number, member: number | undefined, info: Map<number, CarInfo>) {
  const d = member === undefined ? undefined : info.get(member);
  return { classId, name: d?.className || `Class ${classId}`, color: d?.classColor ?? '#888888' };
}

/**
 * Class standings panel in the race: every class (fastest first) by running order on track,
 * P1–P`top`, in our class also `around` cars ahead of / behind us. gap = seconds behind the
 * class leader on track, or lapsGap = −whole laps behind (gap null then).
 */
export function classStandings(
  cars: CarProgress[], teamIdx: number, info: Map<number, CarInfo>,
  tyreLaps: (carIdx: number) => number | null = () => null, top = 3, around = 3,
): ClassStandings[] {
  const team = cars.find((c) => c.carIdx === teamIdx);
  return classOrder(info, cars).map((classId) => {
    const field = cars.filter((c) => c.classId === classId).sort(byRunningOrder);
    const leader = field[0]!;
    const own = team?.classId === classId;
    const at = own ? field.findIndex((c) => c.carIdx === teamIdx) : -1;
    const best = field.reduce<number | null>((m, c) => (c.bestLap && (m === null || c.bestLap < m) ? c.bestLap : m), null);
    const rows = listed(field.length, at, top, around).map((i): StandingRow => {
      const c = field[i]!;
      const d = info.get(c.carIdx);
      const down = i === 0 ? 0 : Math.max(0, Math.floor(leader.progress - c.progress));
      return {
        pos: i + 1, carIdx: c.carIdx, number: d?.number ?? '?', name: d?.name ?? '', country: d?.country ?? null,
        lastLap: c.lastLap, bestLap: c.bestLap ?? null, isTeam: c.carIdx === teamIdx,
        gap: i === 0 ? 0 : down >= 1 ? null : finishGap(leader, c) ?? trackGap(leader, c, lapRefOf(c) ?? lapRefOf(leader)),
        lapsGap: down ? -down : 0, tyreLaps: tyreLaps(c.carIdx), inPit: c.onPitRoad ?? false,
      };
    });
    return { ...classHeader(classId, leader.carIdx, info), own, best, rows };
  });
}

/**
 * Class standings in practice/qualifying: every class in iRacing's official order (by best lap
 * where there is none yet), gap = best − the class leader's best. Cars without a time last.
 */
export function classBestStandings(
  cars: BestLap[], teamIdx: number, info: Map<number, CarInfo>,
  tyreLaps: (carIdx: number) => number | null = () => null, top = 3, around = 3,
): ClassStandings[] {
  return classOrder(info, cars).map((classId) => {
    const field = cars.filter((c) => c.classId === classId && (c.best !== null || c.official !== undefined || c.carIdx === teamIdx))
      .sort(byBest);
    const own = field.some((c) => c.carIdx === teamIdx);
    const at = field.findIndex((c) => c.carIdx === teamIdx);
    const lead = field[0]?.best ?? null;
    const rows = listed(field.length, at, top, around).map((i): StandingRow => {
      const c = field[i]!;
      const d = info.get(c.carIdx);
      return {
        pos: bestPos(c, i), carIdx: c.carIdx, number: d?.number ?? '?', name: d?.name ?? '', country: d?.country ?? null,
        lastLap: c.lastLap, bestLap: c.best, isTeam: c.carIdx === teamIdx,
        gap: c.best !== null && lead !== null ? c.best - lead : null, lapsGap: 0, tyreLaps: tyreLaps(c.carIdx), inPit: false,
      };
    });
    return { ...classHeader(classId, field[0]?.carIdx ?? cars.find((c) => c.classId === classId)?.carIdx, info), own, best: lead, rows };
  }).filter((c) => c.rows.length > 0);
}

/**
 * Duel panel: cars on track between us and our class neighbours (in front of / behind us in
 * the running order) that are on a different lap than us – cars we are lapping and cars
 * lapping us, any class, not in the pits. Nearest to us first, at most `max` per side.
 */
export function betweenRows(
  cars: CarProgress[], teamIdx: number, frontIdx: number | null, backIdx: number | null,
  info: Map<number, CarInfo>, lapRef: number | null, max = 3,
  tyreLaps: (carIdx: number) => number | null = () => null,
): { ahead: StandingRow[]; behind: StandingRow[] } {
  const team = cars.find((c) => c.carIdx === teamIdx);
  if (!team) return { ahead: [], behind: [] };
  const side = (rivalIdx: number | null, dir: 1 | -1): StandingRow[] => {
    const rival = cars.find((c) => c.carIdx === rivalIdx);
    if (!rival) return [];
    const span = (rival.progress - team.progress) * dir; // race distance to the rival in laps
    if (!(span > 0)) return [];
    const found: { c: CarProgress; o: number; laps: number }[] = [];
    for (const c of cars) {
      if (c.carIdx === teamIdx || c.carIdx === frontIdx || c.carIdx === backIdx || c.onPitRoad) continue;
      const d = (c.progress - team.progress) * dir;
      const o = d - Math.floor(d); // physical distance in that direction, 0..1 lap
      if (!(o > 0 && o < span)) continue;
      const laps = Math.round(c.progress - team.progress - o * dir);
      if (laps !== 0) found.push({ c, o, laps });
    }
    return found.sort((a, b) => a.o - b.o).slice(0, max)
      .map((x) => physicalRow(x.c, team, x.o * dir, x.laps, info, lapRef, tyreLaps));
  };
  return { ahead: side(frontIdx, 1), behind: side(backIdx, -1) };
}

/**
 * Reads all cars from a telemetry frame; cars not on the track (pct < 0) are skipped.
 * `estLap`: iRacing's estimated class lap time per car (session info), for `trackGap`.
 */
export function readProgress(f: Frame, estLap: (carIdx: number) => number | null = () => null): CarProgress[] {
  const n = Math.min(f.count('CarIdxLapCompleted'), f.count('CarIdxLapDistPct'));
  const hasEst = f.has('CarIdxEstTime');
  const hasPit = f.has('CarIdxOnPitRoad');
  const out: CarProgress[] = [];
  for (let i = 0; i < n; i++) {
    const pct = f.num('CarIdxLapDistPct', i);
    const laps = f.num('CarIdxLapCompleted', i);
    // Not in the world: pct −1. Lap count −1 = not over the start line yet (race start, out of the
    // pits): counts as lap 0 – these cars were left out before (Relative showed cars further
    // ahead instead of the nearest ones, 11.10.2026).
    if (!(pct >= 0) || !(laps >= -1)) continue;
    const last = f.has('CarIdxLastLapTime') ? f.num('CarIdxLastLapTime', i) : -1;
    const best = f.has('CarIdxBestLapTime') ? f.num('CarIdxBestLapTime', i) : -1;
    const est = hasEst ? f.num('CarIdxEstTime', i) : -1;
    out.push({
      carIdx: i,
      progress: Math.max(0, laps) + pct,
      notStarted: laps < 0,
      lastLap: last > 0 ? last : null,
      bestLap: best > 0 ? best : null,
      classId: f.has('CarIdxClass') ? f.num('CarIdxClass', i) : 0,
      estTime: est >= 0 ? est : null,
      estLap: estLap(i),
      onPitRoad: hasPit && f.num('CarIdxOnPitRoad', i) === 1,
    });
  }
  return out;
}

/** iRacing's SessionState: 1 = get in car, 2 = warmup, 3 = parade laps, 4 = racing, 5 = checkered, 6 = cool-down. */
const STATE_GET_IN_CAR = 1;
const STATE_RACING = 4;

/** Before the green flag: in the car, warming up or on the formation lap. */
export const beforeGreen = (state: number | null) => state !== null && state >= STATE_GET_IN_CAR && state < STATE_RACING;

/**
 * Before the green flag: each car gets its starting position from the qualifying results
 * (`grid`, carIdx -> position, 1 = first). Not `CarIdxPosition`: not trusted before the start
 * (Philipp, 07.12.2026: may follow the car numbers there). No grid known: order on track.
 */
export function withGrid(cars: CarProgress[], grid: Map<number, number>): CarProgress[] {
  return cars.map((c) => {
    const pos = grid.get(c.carIdx);
    return pos ? { ...c, grid: pos } : c;
  });
}
const STATE_CHECKERED = 5;

/**
 * The field of a race for the order (standings, class standings, positions in the Relative):
 * the cars on track plus those that left it, so nobody moves up when a car ahead leaves the
 * world – after the finish (out of the car on the cool-down lap) or by disconnecting (race
 * 12.10.2026: drivers ahead climbing out after the finish lifted everyone behind). Once the
 * chequered flag is out, a car's next time over the line is its finish: progress frozen there
 * (estTime 0) with the finish time, so the cool-down lap doesn't count and finishers on the same
 * lap keep their finish order. Cars are kept only once the race is on (SessionState ≥ racing).
 */
export class RaceField {
  private kept = new Map<number, CarProgress>();
  private finished = new Map<number, CarProgress>();
  /** Completed laps of each car when the chequered flag came out, null = not out yet. */
  private atFlag: Map<number, number> | null = null;
  private prevLaps = new Map<number, number>();

  reset() {
    this.kept.clear();
    this.finished.clear();
    this.atFlag = null;
    this.prevLaps.clear();
  }

  /** `state`: SessionState, null if unknown (then every car seen is kept, no finish). */
  update(cars: CarProgress[], time: number, state: number | null): CarProgress[] {
    const laps = (c: CarProgress) => (c.notStarted ? -1 : Math.floor(c.progress));
    if (state !== null && state >= STATE_CHECKERED && !this.atFlag) {
      // The leader's lap count may go up in the very frame the flag comes out: the frame before counts.
      this.atFlag = new Map(cars.map((c) => [c.carIdx, this.prevLaps.get(c.carIdx) ?? laps(c)]));
    }
    for (const c of cars) {
      if (this.finished.has(c.carIdx)) continue;
      const base = this.atFlag?.get(c.carIdx);
      if (this.atFlag && base === undefined) this.atFlag.set(c.carIdx, laps(c)); // first seen after the flag
      else if (base !== undefined && laps(c) > base) {
        this.finished.set(c.carIdx, { ...c, progress: laps(c), estTime: 0, notStarted: false, finishedAt: time });
        continue;
      }
      if (state === null || state >= STATE_RACING) this.kept.set(c.carIdx, c);
    }
    this.prevLaps = new Map(cars.map((c) => [c.carIdx, laps(c)]));
    const here = new Set(cars.map((c) => c.carIdx));
    const out = cars.filter((c) => !this.finished.has(c.carIdx));
    for (const c of this.finished.values()) out.push(here.has(c.carIdx) ? c : { ...c, gone: true });
    for (const [idx, c] of this.kept) if (!here.has(idx) && !this.finished.has(idx)) out.push({ ...c, gone: true });
    return out;
  }
}

/**
 * Tyre age of other cars, approximated as laps since their last pit stop: iRacing does not
 * say whether a car got new tyres, only that it was on pit road. Counting starts at the start
 * (a car seen before completing a lap) or when the car leaves the pits; until then: unknown.
 * Not only the first time a car is seen: in the first frames of a new session iRacing may still
 * give a car its lap count from the session before (qualifying) – such cars stayed unknown until
 * their first stop (race 12.10.2026: Stint "–" for some cars).
 * A lower lap count counts only once it lasted `LAPS_BACK_UPDATES` updates (~0.5 s): in the race
 * 23.11.2026 nine cars' stops were back at "since lap 0" by the end – single frames with lap
 * count 0 (as the blank frames, `isBlankFrame`, but with the session number intact) set the
 * start back to 0 ("lap count went back") and passed for "seen from the start".
 */
export class PitStopTracker {
  private sinceLap = new Map<number, number>();
  private onPit = new Map<number, boolean>();
  /** Lap count per car as confirmed (a lower one only after it lasted), and a lower one pending. */
  private laps0 = new Map<number, number>();
  private lower = new Map<number, { laps: number; n: number }>();

  /** The car's lap count, a lower one only once it lasted. */
  private confirmed(carIdx: number, laps: number): number {
    const prev = this.laps0.get(carIdx);
    if (prev === undefined || laps >= prev) {
      this.lower.delete(carIdx);
      this.laps0.set(carIdx, laps);
      return laps;
    }
    const p = this.lower.get(carIdx);
    const n = p?.laps === laps ? p.n + 1 : 1;
    if (n < LAPS_BACK_UPDATES) {
      this.lower.set(carIdx, { laps, n });
      return prev;
    }
    this.lower.delete(carIdx);
    this.laps0.set(carIdx, laps);
    return laps;
  }

  update(cars: { carIdx: number; laps: number; onPitRoad: boolean }[]) {
    for (const car of cars) {
      const c = { ...car, laps: this.confirmed(car.carIdx, car.laps) };
      const was = this.onPit.get(c.carIdx);
      if (!this.sinceLap.has(c.carIdx) && c.laps <= 0) this.sinceLap.set(c.carIdx, 0); // seen from the start
      if (was === true && !c.onPitRoad) this.sinceLap.set(c.carIdx, c.laps); // left the pits
      const since = this.sinceLap.get(c.carIdx);
      if (since !== undefined && c.laps < since) this.sinceLap.set(c.carIdx, c.laps); // lap count went back (reset)
      this.onPit.set(c.carIdx, c.onPitRoad);
    }
  }

  /** Lap the car's count starts at (start or leaving the pits), undefined = unknown. */
  since(carIdx: number): number | undefined {
    return this.sinceLap.get(carIdx);
  }

  /** Puts back a starting lap (own car: a stop without new tyres doesn't count). */
  keep(carIdx: number, lap: number) {
    this.sinceLap.set(carIdx, lap);
  }

  laps(carIdx: number, lapsNow: number): number | null {
    const since = this.sinceLap.get(carIdx);
    return since === undefined ? null : Math.max(0, Math.max(lapsNow, this.laps0.get(carIdx) ?? lapsNow) - since);
  }

  reset() {
    this.sinceLap.clear();
    this.onPit.clear();
    this.laps0.clear();
    this.lower.clear();
  }

  /** What is known, to be kept across a restart of the recorder (`StintStateStore`). */
  state(): PitState {
    return { sinceLap: [...this.sinceLap], onPit: [...this.onPit] };
  }

  /** Takes over a kept state for every car not known yet. */
  restore(s: PitState) {
    for (const [idx, lap] of s.sinceLap) if (!this.sinceLap.has(idx)) this.sinceLap.set(idx, lap);
    for (const [idx, on] of s.onPit) if (!this.onPit.has(idx)) this.onPit.set(idx, on);
  }
}

export interface PitState { sinceLap: [number, number][]; onPit: [number, boolean][] }

/** Where `StandingsTracker` keeps the pit stop state of a session (key = session and SessionNum). */
export interface PitStateStore {
  load(key: string): PitState | null;
  save(key: string, state: PitState): void;
}

/**
 * A car's best lap (practice/qualifying ranking); cars in the garage count too.
 * `official` = iRacing's official position in the class (1 = first), if known: it decides the
 * ranking and is the position shown (wish 23.11.2026: positions in practice/qualifying were off).
 */
export interface BestLap { carIdx: number; best: number | null; lastLap: number | null; classId: number; official?: number }

/** Official position first, then best lap; cars without a time last. */
function byBest(a: BestLap, b: BestLap): number {
  const rank = (c: BestLap) => (c.best === null && c.official === undefined ? 2 : c.official === undefined ? 1 : 0);
  return rank(a) - rank(b) || (a.official ?? 0) - (b.official ?? 0) || (a.best ?? 0) - (b.best ?? 0) || a.carIdx - b.carIdx;
}

/** Practice/qualifying ranking within the team car's class: official order, cars without a time left out (except us, last). */
function rankBest(cars: BestLap[], teamIdx: number): BestLap[] {
  const team = cars.find((c) => c.carIdx === teamIdx);
  if (!team) return [];
  return cars
    .filter((c) => c.classId === team.classId && (c.best !== null || c.official !== undefined || c.carIdx === teamIdx))
    .sort(byBest);
}

/** Shown position: iRacing's official one, else the place in our ranking. */
const bestPos = (c: BestLap, i: number) => c.official ?? i + 1;

/** Practice/qualifying: class position of every car (carIdx -> position), official where iRacing has one. */
export function bestClassPositions(cars: BestLap[]): Map<number, number> {
  const out = new Map<number, number>();
  const byClass = new Map<number, BestLap[]>();
  for (const c of cars) if (c.best !== null || c.official !== undefined) byClass.set(c.classId, [...(byClass.get(c.classId) ?? []), c]);
  for (const field of byClass.values()) field.sort(byBest).forEach((c, i) => out.set(c.carIdx, bestPos(c, i)));
  return out;
}

function bestRow(c: BestLap, pos: number, team: BestLap, info: Map<number, CarInfo>, tyreLaps: (carIdx: number) => number | null): StandingRow {
  const d = info.get(c.carIdx);
  const isTeam = c.carIdx === team.carIdx;
  return {
    pos, carIdx: c.carIdx, number: d?.number ?? '?', name: d?.name ?? '', country: d?.country ?? null,
    lastLap: c.lastLap, isTeam, bestLap: c.best,
    gap: isTeam || c.best === null || team.best === null ? null : c.best - team.best,
    lapsGap: 0, tyreLaps: tyreLaps(c.carIdx), inPit: false,
  };
}

/**
 * Practice and qualifying: ranking by best lap within the team car's class (cars without a
 * time last), P1–P`top` plus `around` cars ahead of and behind us. gap = their best − ours.
 */
export function computeBestStandings(
  cars: BestLap[], teamIdx: number, info: Map<number, CarInfo>, top = 3, around = 3,
  tyreLaps: (carIdx: number) => number | null = () => null,
): StandingRow[] {
  const field = rankBest(cars, teamIdx);
  const at = field.findIndex((c) => c.carIdx === teamIdx);
  if (at < 0) return [];
  const wanted = new Set<number>();
  for (let i = 0; i < Math.min(top, field.length); i++) wanted.add(i);
  for (let i = Math.max(0, at - around); i <= Math.min(field.length - 1, at + around); i++) wanted.add(i);
  return [...wanted].sort((a, b) => a - b).map((i) => bestRow(field[i]!, bestPos(field[i]!, i), field[at]!, info, tyreLaps));
}

/**
 * Practice/qualifying duel: where the lap in progress (`lapTime`, projected; null = none) would
 * put us in the ranking, and the next car to beat from there with the time still to find on it.
 * A lap slower than our best keeps our position; the time to find then includes what we lost.
 */
export function bestProjection(
  cars: BestLap[], teamIdx: number, info: Map<number, CarInfo>, lapTime: number | null,
): NonNullable<Standings['projection']> | null {
  const field = rankBest(cars, teamIdx);
  const at = field.findIndex((c) => c.carIdx === teamIdx);
  if (at < 0) return null;
  const team = field[at]!;
  const others = field.filter((c) => c.carIdx !== teamIdx && c.best !== null);
  const counts = Math.min(team.best ?? Infinity, lapTime ?? Infinity);
  // A tie doesn't pass: the earlier time stays ahead.
  const ahead = others.filter((c) => c.best! <= counts);
  // Not faster than our best: our official position stays.
  const better = lapTime !== null && (team.best === null || lapTime < team.best);
  const pos = counts === Infinity ? bestPos(team, at) : !better && team.official !== undefined ? team.official : ahead.length + 1;
  const target = counts === Infinity ? null : ahead[ahead.length - 1] ?? null;
  const ours = lapTime ?? team.best;
  return {
    lapTime, pos,
    target: target ? bestRow(target, bestPos(target, field.indexOf(target)), team, info, () => null) : null,
    needed: target && ours !== null ? ours - target.best! : null,
  };
}

/**
 * One car in iRacing's official results of a session (session YAML, ResultsPositions).
 * `classPosition`: position in its class, 1 = first (the YAML counts from 0).
 */
export interface OfficialResult { carIdx: number; position: number; classPosition?: number; fastest: number | null }

/**
 * Best laps with iRacing's official results: the fastest (valid) laps of the session YAML replace
 * the telemetry's; the official class position comes from the telemetry (`CarIdxClassPosition`,
 * live) or else the YAML (updated less often). Once there are results, a car without one and
 * without a live official position has no time (its telemetry best may be an invalid lap).
 */
export function officialBestLaps(cars: BestLap[], results: OfficialResult[]): BestLap[] {
  const byCar = new Map(results.map((r) => [r.carIdx, r]));
  return cars.map((c) => {
    const r = byCar.get(c.carIdx);
    const official = c.official ?? (r?.fastest ? r.classPosition : undefined);
    const best = r?.fastest ?? (c.official !== undefined || !results.length ? c.best : null);
    const out: BestLap = { ...c, best };
    if (official !== undefined) out.official = official; else delete out.official;
    return out;
  });
}

/**
 * Best laps of all cars in the frame (also in the garage), from CarIdxBestLapTime; `official` from
 * CarIdxClassPosition (iRacing's live position in the class, 0 = none yet).
 */
export function readBestLaps(f: Frame): BestLap[] {
  const n = f.count('CarIdxBestLapTime');
  const hasPos = f.has('CarIdxClassPosition');
  const out: BestLap[] = [];
  for (let i = 0; i < n; i++) {
    const best = f.num('CarIdxBestLapTime', i);
    const last = f.has('CarIdxLastLapTime') ? f.num('CarIdxLastLapTime', i) : -1;
    const pos = hasPos ? f.num('CarIdxClassPosition', i) : 0;
    out.push({
      carIdx: i, best: best > 0 ? best : null, lastLap: last > 0 ? last : null,
      classId: f.has('CarIdxClass') ? f.num('CarIdxClass', i) : 0,
      ...(pos > 0 && best > 0 ? { official: pos } : {}),
    });
  }
  return out;
}

/** Per session of the event: its type and iRacing's official results so far (empty if none yet). */
export interface SessionResults {
  type: string; results: OfficialResult[];
  /** Laps of a session limited by laps, null if unlimited (timed). */
  laps?: number | null;
}

/**
 * SessionNum -> SessionType ("Practice", "Open Qualify", "Race", ...) and the official results
 * (`ResultsPositions`: overall position, fastest lap; -1 = no time) from the session YAML.
 */
export function parseSessions(text: string): Map<number, SessionResults> {
  type Pos = { Position?: number; ClassPosition?: number; CarIdx?: number; FastestTime?: number };
  const y = parseSessionYaml<{ SessionInfo?: { Sessions?: { SessionNum?: number; SessionType?: string; SessionLaps?: number | string; ResultsPositions?: Pos[] | null }[] } }>(text);
  return new Map((y.SessionInfo?.Sessions ?? []).filter((s) => s.SessionNum !== undefined).map((s) => [s.SessionNum!, {
    type: s.SessionType ?? '',
    // "unlimited" for timed sessions.
    laps: typeof s.SessionLaps === 'number' && s.SessionLaps > 0 ? s.SessionLaps : null,
    results: (s.ResultsPositions ?? [])
      .filter((p) => typeof p.CarIdx === 'number' && typeof p.Position === 'number')
      .map((p) => ({
        carIdx: p.CarIdx!, position: p.Position!, fastest: p.FastestTime! > 0 ? p.FastestTime! : null,
        ...(typeof p.ClassPosition === 'number' && p.ClassPosition >= 0 ? { classPosition: p.ClassPosition + 1 } : {}),
      })),
  }]));
}

/**
 * Starting grid from the qualifying results of the session YAML (`QualifyResultsInfo.Results`,
 * Position counted from 0): carIdx -> position, 1 = first. Empty if there are none.
 */
export function parseGrid(text: string): Map<number, number> {
  type Pos = { Position?: number; CarIdx?: number };
  const y = parseSessionYaml<{ QualifyResultsInfo?: { Results?: Pos[] | null } | null }>(text);
  return new Map((y.QualifyResultsInfo?.Results ?? [])
    .filter((p) => typeof p.CarIdx === 'number' && typeof p.Position === 'number' && p.Position >= 0)
    .map((p) => [p.CarIdx!, p.Position! + 1]));
}

/**
 * Time the lap in progress will end with: own best lap + iRacing's live delta to it.
 * null without a best lap, without a valid delta or on pit road.
 */
export function projectedLap(f: Frame): number | null {
  const best = f.num('LapBestLapTime');
  if (!(best > 0) || !f.bool('LapDeltaToBestLap_OK') || f.bool('OnPitRoad')) return null;
  const delta = f.num('LapDeltaToBestLap');
  return Number.isFinite(delta) ? best + delta : null;
}

/** Races keep the running order on track; everything else ranks by best lap. */
export const isRaceSession = (type: string | undefined) => type === undefined || /race/i.test(type);
const sessionLabel = (type: string) => (/qualify/i.test(type) ? 'Qualifying' : 'Training');

const SEND_EVERY_S = 1;
/** How often the pit stop state is written to disk at most (only when it changed). */
const PIT_STATE_SAVE_S = 10;
/** Class standings panel: every car of every class (wish 11.10.2026; before P1–3 + around us). */
const ALL = 1000;
/** Odd gaps logged per session (diagnostics). */
const MAX_NOTES = 50;
/** Practice/qualifying: the projection of the lap in progress changes all the time. */
const SEND_EVERY_BEST_S = 0.5;
const WHEELS = ['LF', 'RF', 'LR', 'RR'] as const;
/**
 * Frames a new SessionNum must last before it counts as a new session (~3 s at 60 Hz). In the
 * race 22.11.2026 the Stint column was reset again and again mid-race (stint-state.json at the
 * end without a single starting point, the odd-gap log restarting every 1–2 min): frames with
 * another SessionNum. Such frames are left out.
 */
const SESSION_CHANGE_FRAMES = 180;
/** Updates a lower lap count of a car must last before it counts (~0.5 s at 60 Hz), `PitStopTracker`. */
const LAPS_BACK_UPDATES = 30;
/** Ignored SessionNum blips logged per session at most. */
const MAX_BLIP_LOGS = 20;

/**
 * Builds the "standings" message about once per second while driving. Pit stops are
 * tracked on every frame, also while not driving, so the tyre age is known at the next stint.
 */
export class StandingsTracker {
  private info = new Map<number, CarInfo>();
  private lastSent = -Infinity;
  private pits = new PitStopTracker();
  private noted = 0;
  private sessionNum = -1;
  /** Another SessionNum than ours: since how many frames, and the first frame's values (log). */
  private pending: { num: number; frames: number; first: string } | null = null;
  private blips = 0;
  private trackLength = 0;
  /** Own car: shortest tyre odometer last seen off pit road, and whether we were on pit road. */
  private ownOdo: number | null = null;
  private ownOnPit = false;
  private sessions = new Map<number, SessionResults>();
  private grid = new Map<number, number>();
  private field = new RaceField();

  private tires: string[] = [];
  /** iRacing session of this PC (`SessionID/SubSessionID`), null before the session info. */
  private sessionId: string | null = null;
  private restoredKey: string | null = null;
  private lastSave = -Infinity;
  private lastSaved = '';

  /**
   * `store`: keeps the pit stop state (Stint column) of the session, so a restart of StintView
   * mid-race doesn't lose it (12.10.2026: "–" until each car's next stop).
   */
  constructor(private readonly log: (line: string) => void = () => {}, private readonly store: PitStateStore | null = null) {}

  setSessionId(id: string | null) {
    this.sessionId = id;
  }

  /** Kept state of this session after a restart; then about every 10 s what is known now. */
  private keepPits(t: number) {
    if (!this.store || !this.sessionId) return;
    const key = `${this.sessionId}#${this.sessionNum}`;
    if (key !== this.restoredKey) {
      this.restoredKey = key;
      this.lastSaved = '';
      const kept = this.store.load(key);
      if (kept) {
        this.pits.restore(kept);
        this.log(`[standings] stint state of ${kept.sinceLap.length} cars taken over (${key})`);
      }
    }
    if (t - this.lastSave < PIT_STATE_SAVE_S && t >= this.lastSave) return;
    this.lastSave = t;
    const state = this.pits.state();
    const text = JSON.stringify(state);
    if (text === this.lastSaved) return;
    this.lastSaved = text;
    this.store.save(key, state);
  }

  /** Odd gaps for recorder.log, a limited number per session. */
  private note = (line: string) => {
    if (this.noted < MAX_NOTES) this.log(`[gap] ${line}`);
    else if (this.noted === MAX_NOTES) this.log('[gap] more odd gaps this session, not logged');
    this.noted++;
  };

  setDrivers(info: Map<number, CarInfo>, trackLength = 0, tires: string[] = []) {
    this.info = info;
    this.trackLength = trackLength;
    this.tires = tires;
  }

  /** Team, car, tyre compound, iRating and licence on every row (also lapping rows). */
  private decorate(f: Frame, rows: StandingRow[]): StandingRow[] {
    const hasCompound = f.has('CarIdxTireCompound');
    return rows.map((r) => {
      const d = this.info.get(r.carIdx);
      const idx = hasCompound ? f.num('CarIdxTireCompound', r.carIdx) : -1;
      return {
        ...r, team: d?.team ?? null, car: d?.car ?? null, compound: idx >= 0 ? this.tires[idx] ?? null : null,
        irating: d?.irating ?? null, license: d?.license ?? null, classColor: d?.classColor ?? null,
      };
    });
  }

  setSessions(sessions: Map<number, SessionResults>) {
    this.sessions = sessions;
  }

  /** Starting grid from the qualifying results (`parseGrid`), used before the green flag. */
  setGrid(grid: Map<number, number>) {
    this.grid = grid;
  }

  /**
   * Standings about once a second – also while this PC's user is not in the car (since 0.24.1):
   * then main.ts hands them to this PC's displays only, which show them while nobody in the
   * team drives (after qualifying the standings kept still, 11.10.2026).
   */
  /** `driving`: this PC's user is in the car – only then the own tyre odometer counts. */
  onFrame(f: Frame, driving = true): Standings | null {
    if (!this.sameSession(f)) return null;
    const sessionNum = this.sessionNum;
    // Pace car and spectators are not in any standings.
    const cars = readProgress(f, (idx) => this.info.get(idx)?.estLap ?? null).filter((c) => !this.info.get(c.carIdx)?.notRacing);
    const player = f.num('PlayerCarIdx');
    const startBefore = this.pits.since(player);
    this.pits.update(cars.map((c) => ({ carIdx: c.carIdx, laps: Math.floor(c.progress), onPitRoad: c.onPitRoad ?? false })));
    this.ownStop(f, cars.find((c) => c.carIdx === player), startBefore, driving);

    const t = f.num('SessionTime');
    this.keepPits(t);
    const session = this.sessions.get(sessionNum);
    const bestMode = !isRaceSession(session?.type) && f.has('CarIdxBestLapTime');
    // Race order with the cars that finished or left the world – on every frame, so no finish is missed.
    const state = f.has('SessionState') ? f.num('SessionState') : null;
    const raceField = bestMode ? cars : this.field.update(cars, t, state);
    // Grid and formation lap: the starting grid, so everyone knows where they belong at the start.
    const field = !bestMode && beforeGreen(state) ? withGrid(raceField, this.grid) : raceField;
    if (t - this.lastSent < (bestMode ? SEND_EVERY_BEST_S : SEND_EVERY_S) && t >= this.lastSent) return null;
    this.lastSent = t;
    const teamIdx = focusCar(f, (idx) => this.info.get(idx)?.notRacing ?? false);
    const laps = new Map(cars.map((c) => [c.carIdx, Math.floor(c.progress)]));
    // Own car without a known start (StintView started mid-race): from the tyre odometer.
    const ownTyres = driving && teamIdx === player ? this.ownTyreLaps(f) : null;
    const tyreLaps = (idx: number) => this.pits.laps(idx, laps.get(idx) ?? 0) ?? (idx === teamIdx ? ownTyres : null);
    const lapRef = lapRefOf(cars.find((c) => c.carIdx === teamIdx));
    // Relative panel: on track, in every session.
    // Practice/qualifying: iRacing's official class positions (by best lap), not the order on track.
    const best = bestMode ? this.bestField(f, session!) : null;
    const relative = this.decorate(f, relativeRows(cars, teamIdx, this.info, lapRef, 5, tyreLaps, !bestMode,
      best ? bestClassPositions(best) : classPositions(field)));
    // iRacing says ~604800 s for "unlimited".
    const remain = f.has('SessionTimeRemain') ? f.num('SessionTimeRemain') : -1;
    // The team car's lap – also while watching (Lap is the player's own, only while driving).
    const lapNow = f.has('CarIdxLap') ? f.num('CarIdxLap', teamIdx) : f.has('Lap') ? f.num('Lap') : -1;
    const clock = {
      lap: lapNow >= 0 ? lapNow : null, lapsTotal: session?.laps ?? null,
      timeRemain: remain >= 0 && remain < 100_000 ? remain : null,
    };
    const fractions = new Map(cars.map(c => [c.carIdx, f.num('CarIdxLapDistPct', c.carIdx)]));
    const decorateClasses = (cs: ClassStandings[]) => cs.map(c => ({
      ...c, rows: this.decorate(f, c.rows).map(row => ({ ...row, lapDistPct: fractions.get(row.carIdx) })),
    }));
    if (best) {
      const rows = this.decorate(f, computeBestStandings(best, teamIdx, this.info, 3, 3, tyreLaps));
      const projection = bestProjection(best, teamIdx, this.info, projectedLap(f)) ?? undefined;
      const classes = decorateClasses(classBestStandings(best, teamIdx, this.info, tyreLaps, ALL));
      return rows.length ? { t: 'standings', sessionTime: t, rows, mode: 'best', session: sessionLabel(session!.type), projection, relative, classes, clock } : null;
    }
    const rows = this.decorate(f, computeStandings(field, teamIdx, this.info, 3, 3, { tyreLaps, note: this.note }));
    const classes = decorateClasses(classStandings(field, teamIdx, this.info, tyreLaps, ALL));
    const lapping = this.decorate(f, lappingRows(cars, teamIdx, this.info, lapRef, tyreLaps));
    const us = rows.find((r) => r.isTeam);
    const neighbour = (d: number) => (us ? rows.find((r) => r.pos === us.pos + d)?.carIdx ?? null : null);
    const between = betweenRows(cars, teamIdx, neighbour(-1), neighbour(1), this.info, lapRef, 3, tyreLaps);
    // Chips in the duel line show the number only: no need for the extra fields there.
    return rows.length ? { t: 'standings', sessionTime: t, rows, lapping, between, mode: 'race', relative, classes, clock } : null;
  }

  /**
   * Practice/qualifying field: iRacing's official class positions (live from the telemetry, else
   * the session's results) and valid best laps once the session has results, telemetry until then.
   */
  private bestField(f: Frame, session: SessionResults): BestLap[] {
    const telemetry = readBestLaps(f).filter((c) => !this.info.get(c.carIdx)?.notRacing);
    return session.results.length ? officialBestLaps(telemetry, session.results) : telemetry;
  }

  /**
   * Whether the frame belongs to our session. A new SessionNum counts once it lasted
   * `SESSION_CHANGE_FRAMES` frames (then pit stops, race field and log notes start anew); until
   * then its frames are left out – a few frames with another number reset the Stint column of
   * every car mid-race (22.11.2026). The first SessionNum counts at once.
   */
  private sameSession(f: Frame): boolean {
    const num = f.has('SessionNum') ? f.num('SessionNum') : 0;
    const describe = () => `SessionNum ${num}, SessionTime ${f.num('SessionTime').toFixed(1)}, SessionState ${f.has('SessionState') ? f.num('SessionState') : '–'}`
      + `${f.has('SessionUniqueID') ? `, SessionUniqueID ${f.num('SessionUniqueID')}` : ''}`;
    if (num === this.sessionNum) {
      if (this.pending && this.blips++ < MAX_BLIP_LOGS) {
        this.log(`[standings] ignored ${this.pending.frames} frame(s) with another session (${this.pending.first}), back to SessionNum ${num}`);
      }
      this.pending = null;
      return true;
    }
    if (this.pending?.num !== num) this.pending = { num, frames: 0, first: describe() };
    if (this.sessionNum !== -1 && ++this.pending.frames < SESSION_CHANGE_FRAMES) return false;
    if (this.sessionNum !== -1) this.log(`[standings] new session: ${this.pending.first} (was SessionNum ${this.sessionNum})`);
    this.pending = null;
    this.blips = 0;
    this.pits.reset();
    this.field.reset();
    this.noted = 0;
    this.sessionNum = num;
    return true;
  }

  /**
   * Own car while driving: like the others, laps since the start or the last stop – but a stop
   * without new tyres keeps counting (wish 23.11.2026; most daily races change no tyres). New
   * tyres = the shortest tyre odometer is lower when leaving pit road than before entering it.
   * Up to 0.27.1 the own count came from the odometer alone: one lap more than the others (the
   * formation lap and the way out of the pits counted).
   */
  private ownStop(f: Frame, car: CarProgress | undefined, startBefore: number | undefined, driving: boolean) {
    const odo = driving && car ? this.odometer(f) : null;
    if (odo === null || !car) {
      this.ownOdo = null;
      this.ownOnPit = false;
      return;
    }
    const onPit = car.onPitRoad ?? false;
    if (!onPit) {
      const start = this.pits.since(car.carIdx);
      if (this.ownOnPit && startBefore !== undefined && start !== startBefore && this.ownOdo !== null && odo >= this.ownOdo - 1) {
        this.pits.keep(car.carIdx, startBefore);
      }
      this.ownOdo = odo;
    }
    this.ownOnPit = onPit;
  }

  /** Shortest of the four tyre odometers in metres (newest tyre), null without. */
  private odometer(f: Frame): number | null {
    if (!WHEELS.every((w) => f.has(`${w}odometer`))) return null;
    const metres = Math.min(...WHEELS.map((w) => f.num(`${w}odometer`)));
    return metres >= 0 ? metres : null;
  }

  /** Own car without a known start: from the distance the tyres have run since they were fitted. */
  private ownTyreLaps(f: Frame): number | null {
    const metres = this.trackLength > 0 ? this.odometer(f) : null;
    return metres === null ? null : Math.floor(metres / this.trackLength);
  }
}
