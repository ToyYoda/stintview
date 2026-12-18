import { decode, encode } from '@msgpack/msgpack';
export type { Actor, CloudFrame } from './cloud';

export const PROTOCOL_VERSION = 3;

export type Role = 'recorder' | 'overlay';
export type Wheel = 'LF' | 'RF' | 'LR' | 'RR';
export const WHEELS: readonly Wheel[] = ['LF', 'RF', 'LR', 'RR'];

/** Inner / middle / outer triple as reported by iRacing (L/M/R). */
export type Triple = [number, number, number];

// ---------------------------------------------------------------------------
// Client -> server
// ---------------------------------------------------------------------------

export interface Hello {
  t: 'hello';
  v: number;
  token: string;
  role: Role;
  /**
   * Optional server messages this client understands (additive, no version bump):
   * 'messages' = team messages (`message`, `Snapshot.messages`). Older clients omit it.
   */
  features?: string[];
}

/** Colours a team message can have. */
export const MESSAGE_COLORS = ['red', 'amber', 'green', 'blue', 'purple', 'white'] as const;
export type MessageColor = (typeof MESSAGE_COLORS)[number];
/** Longest message text in characters; the server cuts longer ones. */
export const MESSAGE_MAX_LENGTH = 60;

/** A teammate (usually the spotter) sends a short message to the team, any role. */
export interface SendMessage {
  t: 'send-message';
  text: string;
  color: MessageColor;
}

/**
 * Recorder tells the server whether its user is currently in the car.
 * Repeated every few seconds while driving so the server can hand over after a
 * driver change even if the first claim arrived too early.
 */
export interface DrivingState {
  t: 'driving';
  driving: boolean;
  driverName: string;
  /** iRacing session identity (SessionID/SubSessionID); claims from other sessions are refused. */
  session: string;
}

// ---------------------------------------------------------------------------
// Recorder -> server -> overlays (telemetry)
// ---------------------------------------------------------------------------

/** One input sample: steering (rad), throttle 0..1, brake 0..1, clutch 0..1 (1 = engaged). */
export type InputSample = [steer: number, throttle: number, brake: number, clutch: number];

/** Batched pedal/steering samples, sent ~10x/s with ~3 samples each (30 Hz). */
export interface Inputs {
  t: 'inputs';
  /** Session time of the first sample, seconds. */
  st: number;
  /** Sample interval, seconds. */
  dt: number;
  samples: InputSample[];
  steerMax: number;
  speed: number;
  gear: number;
}

/** Slowly changing car state, ~2 Hz. */
export interface Status {
  currentLapTime?: number;
  lastLapTime?: number;
  bestLapTime?: number;
  t: 'status';
  sessionTime: number;
  lap: number;
  lapDistPct: number;
  fuelLevel: number;
  onPitRoad: boolean;
  race?: import('./cloud').RaceSample;
  /** Metres travelled on the current tyre set, per wheel. */
  odometer: Record<Wheel, number>;
  /** iRacing SessionFlags as seen by the driver (irsdk_Flags bits, e.g. local yellow). */
  flags: number;
  /** Fuel plan (since 0.12, optional): seconds left in a timed session, null if over laps. */
  timeRemain?: number | null;
  /** Laps left in a session over laps (SessionLapsRemainEx), null if timed. */
  lapsRemain?: number | null;
  /** Litres the car may carry (tank × series fuel limit). */
  usableTank?: number | null;
}

/** irsdk_Flags bits that mean "incident ahead" for the driver. */
export const YELLOW_FLAGS = 0x0008 /* yellow */ | 0x0100 /* yellowWaving */ | 0x4000 /* caution */ | 0x8000; /* cautionWaving */

export interface FuelLap {
  /** Yellow or caution observed during this lap. Absent on older recorders. */
  yellow?: boolean;
  lap: number;
  used: number;
  lapTime: number;
  /** Lap contained pit road / refuelling – excluded from averages. */
  pit: boolean;
}

/** Sent after every completed lap. */
export interface Fuel {
  t: 'fuel';
  laps: FuelLap[];
  tankCapacity: number;
}

/** Tyre measurement taken by iRacing when the car stops in the pit stall. */
export interface TyreMeasurement {
  lap: number;
  sessionTime: number;
  /** Odometer of the measured set at the time of measurement, metres. */
  odometer: Record<Wheel, number>;
  carcass: Record<Wheel, Triple>;
  /** Tread remaining 0..1. */
  wear: Record<Wheel, Triple>;
}

export interface Tyres {
  t: 'tyres';
  /** Oldest first. The last entry is the most recent measurement. */
  measurements: TyreMeasurement[];
}

export interface SessionInfo {
  /** Track display name including the layout when provided by the recorder. */
  layoutName?: string;
  trackId?: number;
  /** 360 equal-distance yaw samples in milliradians from the driving recorder. */
  headings?: number[];
  t: 'session';
  track: string;
  car: string;
  driverName: string;
  teamName: string;
  sessionType: string;
  /** Team car in this session – spectators use it to point their camera at it. */
  carIdx: number;
  /** CarNumberRaw of the team car (iRacing camera commands take the car number). */
  carNumber: number;
  /** `${SessionID}/${SubSessionID}`: spectators must watch the same event. */
  sessionId: string;
}

export type WeatherKind = 'skies' | 'precip' | 'wetness' | 'declaredWet' | 'airTemp' | 'trackTemp';

/** A real change of the weather (not the 15-minute grid iRacing shows). */
export interface WeatherEvent {
  sessionTime: number;
  /** In-sim time of day, seconds since midnight. */
  timeOfDay: number;
  kind: WeatherKind;
  /** skies 0–3, precip level 0–3, wetness 0–7 (irsdk_TrackWetness), declaredWet 0/1, temperatures in °C */
  from: number;
  to: number;
}

export interface WeatherNow {
  sessionTime: number;
  timeOfDay: number;
  airTemp: number;
  trackTemp: number;
  /** 0 clear, 1 partly cloudy, 2 mostly cloudy, 3 overcast */
  skies: number;
  /** 0..1 */
  precipitation: number;
  /** irsdk_TrackWetness: 0 unknown, 1 dry … 7 extremely wet */
  wetness: number;
  /** Stewards allow rain tyres. */
  declaredWet: boolean;
  /** −1 falling, 0 steady, 1 rising over ~10 min */
  airTrend: number;
  trackTrend: number;
}

/**
 * Current weather and the changes seen so far, every few seconds.
 * Added without a protocol version bump: older clients ignore it.
 */
export interface Weather {
  t: 'weather';
  now: WeatherNow;
  /** Oldest first. */
  events: WeatherEvent[];
}

/**
 * "Incident ahead" as seen from the driver's car – like the iRacing spotter's call, which the
 * SDK doesn't expose: a car ahead that is stopped/very slow or crawling off track.
 * Sent on change and every 2 s while active. Added without a protocol version bump.
 */
export interface Hazard {
  t: 'hazard';
  active: boolean;
  sessionTime: number;
  carIdx: number;
  carNumber: number;
  driverName: string;
  /** Metres ahead of the team car. */
  distance: number;
  reason: 'offtrack' | 'slow';
  /** m/s, null if unknown */
  speed: number | null;
}

export interface StandingRow {
  /** Live fraction of the lap in class standings, absent for cars outside the world. */
  lapDistPct?: number;
  /** Running order on track (within the team car's class). */
  pos: number;
  carIdx: number;
  /** Car number as shown in iRacing, e.g. "07". */
  number: string;
  name: string;
  /** Last lap time in seconds, null if none yet. */
  lastLap: number | null;
  isTeam: boolean;
  /** Gap on track to the team car in seconds, positive = ahead of us; null if unknown. Optional: older recorders. */
  gap?: number | null;
  /** Whole laps ahead (+) of or behind (−) the team car. */
  lapsGap?: number;
  /** Tyre age in laps. Team car: exact (tyre odometer). Others: laps since their last pit stop. null = unknown. */
  tyreLaps?: number | null;
  /** Car is on pit road right now. */
  inPit?: boolean;
  /** Driver's country (iRacing flair) as lower-case ISO code for the flag, e.g. "de", "gb-eng". */
  country?: string | null;
  /** Only in `lapping`: we are about to lap them (backmarker) or they are about to lap us (lapper). */
  lap?: 'backmarker' | 'lapper';
  /** Only in `lapping` and `between`: other car class than ours. */
  otherClass?: boolean;
  /** Practice/qualifying (mode 'best'): best lap time in seconds, null if none yet. */
  bestLap?: number | null;
  /** Team name in team races (iRacing's TeamRacing), else null – the Position panel then hides the column. Since 0.20. */
  team?: string | null;
  /** Car as iRacing names it ("Porsche 911 GT3 R (992)"); the overlay shows the make's emblem. Since 0.19. */
  car?: string | null;
  /** Tyre compound fitted now, as iRacing names it ("Hard", "Soft", "Wet"); null = unknown. Since 0.19. */
  compound?: string | null;
  /** Current driver's iRating (null = unknown, e.g. AI). Since 0.19. */
  irating?: number | null;
  /** Current driver's licence: iRacing's "A 3.45" and the licence colour "#rrggbb". Since 0.19. */
  license?: { text: string; color: string } | null;
  /** iRacing's colour of the car's class "#rrggbb" (CarClassColor). Since 0.22, Relative and class standings. */
  classColor?: string | null;
}

/** One class in the class standings (since 0.22): fastest class first. */
export interface ClassStandings {
  classId: number;
  /** iRacing's short class name, e.g. "NECGT3 2026". */
  name: string;
  /** "#rrggbb" */
  color: string;
  /** The team car's class. */
  own: boolean;
  /** Fastest lap in the class so far (all its cars, also those not listed), null if none. */
  best: number | null;
  /**
   * Race: running order, P1–P3, and in our class also three cars ahead of / behind us.
   * gap = seconds behind the class leader (0 = leader, null = unknown), lapsGap = −laps behind
   * the leader (then gap is null). Practice/qualifying: by best lap, gap = best − leader's best.
   * bestLap and lastLap as iRacing has them.
   */
  rows: StandingRow[];
}

/** P1–P3 and the cars around the team car, about once per second. Additive, no version bump. */
export interface Standings {
  t: 'standings';
  sessionTime: number;
  rows: StandingRow[];
  /**
   * race = running order on track (gap = time on track, + ahead of us);
   * best = practice/qualifying ranking by best lap (gap = their best − ours, + slower). Default race.
   */
  mode?: 'race' | 'best';
  /** Shown in the title in mode 'best': "Training" or "Qualifying". */
  session?: string;
  /**
   * The car right in front of / behind us on track (all classes) if it is a lap down on us
   * (backmarker, shown above our row) or a lap up (lapper, shown below).
   */
  lapping?: StandingRow[];
  /**
   * Duel panel (race only): cars on track between us and the class neighbour in front (ahead)
   * or behind (behind) that are on a different lap than us, any class. Nearest to us first,
   * max 3 per side; gap = physical gap in s, lapsGap = laps ahead (+) / behind (−) in the race.
   */
  between?: { ahead: StandingRow[]; behind: StandingRow[] };
  /**
   * Duel panel in mode 'best' (since 0.14): where the lap in progress would put us.
   * lapTime = projected time of this lap (own best + live delta), null when not on a timed lap;
   * pos = class position with that lap (our position if it doesn't improve it);
   * target = the next car to beat from there, needed = seconds still to find on it.
   */
  projection?: { lapTime: number | null; pos: number; target: StandingRow | null; needed: number | null };
  /**
   * Relative panel (since 0.22): the 5 cars nearest in front of and behind us on track, any class,
   * also in the pits, and our own row; in order on track, front first. pos = position in the
   * car's class, gap = seconds on track (+ in front), lap = 'backmarker' when a lap or more
   * down on us, 'lapper' when a lap or more up.
   */
  relative?: StandingRow[];
  /** Class standings panel (since 0.22): every class, fastest first. */
  classes?: ClassStandings[];
  /**
   * Bottom line of the Relative and Position panels (since 0.24.1): the team car's lap now
   * (iRacing's Lap), the session's laps if it is limited by laps (else null) and the time
   * left in the session ("remaining"; null if unlimited).
   */
  clock?: { lap: number | null; lapsTotal: number | null; timeRemain: number | null };
}

/** A car around us after the stop (all classes: traffic matters regardless of class). */
export interface RejoinCar {
  carIdx: number;
  number: string;
  name: string;
  country?: string | null;
  sameClass: boolean;
  /** Seconds on track after our stop, + = ahead of us, within one lap. */
  gap: number;
  /** On pit road right now (will probably not be where predicted). */
  inPit: boolean;
  /** Current position in its own class (running order on track); missing from recorders before 0.17. */
  pos?: number | null;
  /** Laps between that car and us in the race after the stop: + = laps ahead (lapping us), − = backmarker. */
  laps?: number;
}

/** "If we pit now": stop duration from the pit settings in the car, and where we rejoin. */
export interface Pitplan {
  t: 'pitplan';
  sessionTime: number;
  /** Litres that go in, and how long that takes. */
  fuel: number;
  fuelTime: number;
  /** Tyres to change and their time. */
  tyres: number;
  tyreTime: number;
  /** Mandatory repair seconds; optional repair is only done if the driver waits. */
  repair: number;
  optRepair: number;
  /** Fuel and tyres at the same time (IMSA, NEC, DTM) or fuel first, then tyres (standard). */
  simultaneous: boolean;
  /** iRacing sporting regulation: "Standard", "IMSA", "NEC", "DTM". */
  regulation: string;
  /** class = from the class name ("NECGT3 2026"), series = SeriesID table, manual = chosen in the app, default = unknown. */
  regulationFrom: 'class' | 'series' | 'manual' | 'default';
  fillRate: number;
  stationary: number;
  /** Time lost driving through the pit lane (measured on stopping cars), null until measured at this track. */
  laneLoss: number | null;
  laneSamples: number;
  /** measured = live at this track on this PC, archive = team's .ibt archive table. */
  laneFrom: 'measured' | 'archive' | null;
  /** laneLoss + stationary. */
  total: number | null;
  /** Where the fuel rate comes from: iRacing's rule table, measured at own stops, estimate, manual. */
  source: 'rules' | 'measured' | 'default' | 'manual';
  /** Own stops measured for this series/car. */
  stops: number;
  inPit: boolean;
  rejoin: { classPos: number | null; ahead: RejoinCar[]; behind: RejoinCar[] } | null;
}

export type Telemetry = Inputs | Status | Fuel | Tyres | SessionInfo | Weather | Hazard | Standings | Pitplan;
export type TelemetryType = Telemetry['t'];

// ---------------------------------------------------------------------------
// Server -> clients
// ---------------------------------------------------------------------------

export interface Welcome {
  t: 'welcome';
  teamId: string;
  teamName: string;
  memberName: string;
}

export interface ErrorMsg {
  t: 'error';
  code: 'auth' | 'protocol' | 'version';
  message: string;
}

/** To a recorder whose driving claim was refused (another driver is streaming or another session is running). */
export interface Standby {
  t: 'standby';
  reason: 'other-driver' | 'other-session';
}

export interface ActiveDriver {
  t: 'active';
  driverName: string | null;
  memberName: string | null;
  since: number;
}

/** Latest known telemetry of the team, sent to overlays when they connect. */
export interface Snapshot {
  t: 'snapshot';
  active: ActiveDriver;
  telemetry: Telemetry[];
  /** Recent team messages, oldest first; only for clients with the 'messages' feature. */
  messages?: TeamMessage[];
}

/** A team message as relayed by the server, only to clients with the 'messages' feature. */
export interface TeamMessage {
  t: 'message';
  /** Increasing per server run. */
  id: number;
  text: string;
  color: MessageColor;
  /** Team member who sent it. */
  from: string;
  /** Server time (ms since 1970). */
  at: number;
}

export type ClientMessage = Hello | DrivingState | Telemetry | SendMessage;
export type ServerMessage = Welcome | ErrorMsg | Standby | ActiveDriver | Snapshot | Telemetry | TeamMessage;

const TELEMETRY_TYPES = new Set<string>(['inputs', 'status', 'fuel', 'tyres', 'session', 'weather', 'hazard', 'standings', 'pitplan']);

export function isTelemetry(msg: { t: string }): msg is Telemetry {
  return TELEMETRY_TYPES.has(msg.t);
}

export function pack(msg: ClientMessage | ServerMessage): Uint8Array {
  return encode(msg);
}

export function unpack<T extends { t: string }>(data: ArrayBuffer | Uint8Array): T {
  const msg = decode(data instanceof Uint8Array ? data : new Uint8Array(data));
  if (!msg || typeof msg !== 'object' || typeof (msg as { t?: unknown }).t !== 'string') {
    throw new Error('invalid message');
  }
  return msg as T;
}

// ---------------------------------------------------------------------------
// HTTP API (team management)
// ---------------------------------------------------------------------------

export interface CreateTeamRequest { teamName: string; memberName: string }
export interface JoinTeamRequest { inviteCode: string; memberName: string }
export interface TeamCredentials {
  teamId: string;
  teamName: string;
  memberName: string;
  inviteCode: string;
  token: string;
}
