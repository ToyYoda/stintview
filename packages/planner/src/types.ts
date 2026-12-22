/** Lap times collected by the recorders and what the planner derives from them. */

export type LapSession = 'race' | 'practice' | 'qualify';

/** One completed lap of a team member, recorded live or read from an old .ibt file. */
export interface LapRecord {
  /** Random, given once by the recorder. */
  id: string;
  /** iRacing TrackID (layout) and its name with configuration, e.g. "Suzuka – Grand Prix". */
  track: number;
  trackName: string;
  /** iRacing CarID and the car's name. */
  car: number;
  carName: string;
  /** Lap time in seconds. */
  time: number;
  /** Fuel used on the lap in litres (0 = unknown). */
  fuel: number;
  /** Litres the car may carry in that session (tank × series limit), 0 = unknown. */
  tank: number;
  /** Wall clock at the end of the lap, ms since 1970. */
  at: number;
  session: LapSession;
  /** Track wet (irsdk_TrackWetness ≥ 3): not used for planning dry races. */
  wet: boolean;
  src: 'live' | 'ibt';
}

/** Typical values of one driver on a track/car combination. */
export interface DriverStats {
  /** Laps that count (dry, not qualifying, newest 100). */
  laps: number;
  best: number | null;
  /** Race pace: median of the laps within 3 % of the best one. */
  pace: number | null;
  /** Median fuel per lap of those laps. */
  fuel: number | null;
  /** Largest usable tank seen there. */
  tank: number | null;
}

/** [from, to] in ms since 1970. */
export type Interval = [number, number];
