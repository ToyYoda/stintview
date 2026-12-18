import type { StopModel, StopRequest } from './service';
import type { ServiceBlock } from './availability';

export interface Values { pace?:number; litresPerLap?:number; at?:number; samples?:number }
export interface EstimateInput extends Values {
  usableLitres:number; reserve?:number; manualMinutes?:number;
  live?:Values; training?:Values; team?:Values;
}
export interface RaceParticipant extends Values {
  windows?:import('../types').Interval[]; maxDrive?:number; maxActive?:number; spotterOnly?:boolean;
  memberId:string; live?:Values; training?:Values; manualMinutes?:number;
}
export interface Stint {
  id:string; driverId:string|null; spotterId:string|null; laps?:number;
  from?:number; to?:number; service?:Partial<StopRequest>;
  /** Fuel saving for this stint: target litres per lap and seconds lost per lap (unknown counts as 0). */
  saving?:{litresPerLap:number; loss?:number};
}
export interface Plan { stints:Stint[] }
export interface RaceInput extends EstimateInput {
  /** Locked by index, null roles remain open to search. */
  fixedStints?:Stint[];
  key?:import('./events').EntryKey;
  rules?:{fairShare:boolean; registeredDrivers?:string[]; unchecked?:boolean};
  /** All scored laps, including completed laps of the current stint. */
  credits?:{teamLaps:number; byDriver:Record<string,number>; final?:boolean};
  startMs:number; durationSeconds:number; track:number; car:number; participants:RaceParticipant[];
  service?:StopModel & StopRequest & {laneLoss:number};
  inSeconds?:number; outSeconds?:number; fixedDuties?:ServiceBlock[];
  current?:{id:string;nowMs:number;remainingLaps:number;remainingLapSeconds:number};
  actual?:Record<string,{startMs:number;endMs:number;laps:number}>;
  /** Future stints with a manually set duration: whole span in seconds, stop included. Laps and saving do not change it. */
  fixed?:Record<string,number>;
  strategy?:Strategy;
}
/** Last saved future for alternatives. Actual and current stints stay fixed. */
export interface Strategy {
  plan:Plan; inputRevision:number;
  /** Litres per lap while saving fuel, seconds lost per lap while saving (unknown: threshold only). */
  savingLitresPerLap?:number; savingLoss?:number;
  /** A crash warning alone is no damage: only a secured telemetry value or manual input counts. */
  repair?:{source:'secured'|'manual';seconds:number}|{source:'suspected'};
  /** Declined earlier duties: asking again for the same or an even earlier start is pointless. */
  declined?:Omit<Consent,'previous'|'end'>[];
  /** Granted earlier duties. They cover only the same member, stint and role (see agreement.ts). */
  agreements?:Omit<Consent,'previous'>[];
}
export type StrategyReason='fuel'|'stint'|'finish'|'repair'|'driver';
/** Earlier duty outside confirmed availability, conditional until the person agrees. */
export interface Consent {
  memberId:string; stintId:string; role:'driver'|'spotter'; previous:number; start:number; end:number;
}
export interface Candidate {
  id:string; version:number; inputRevision:number; reason:StrategyReason; plan:Plan;
  /** Index of the running stint at computation. A stop since then makes the candidate outdated. */
  running:number;
  /** Positive is faster: lane, service, in and out time of the rest of the race minus known pace loss. */
  netSeconds:number;
  /** Highest tolerable fuel-saving loss in seconds per lap while it is unknown, else null. */
  threshold:number|null;
  stops:number; times:{id:string;startMs:number;endMs:number}[];
  /** Shortest of the drivers' longest rests in seconds, as solve scores it. */
  rest:number;
  conflicts:Violation[]; consents:Consent[];
}
export type Basis = 'fixed'|'live'|'training'|'team'|'manual';
export interface SolveResult {
  plan:Plan; complete:boolean; status:'optimal'|'timeout'|'impossible'|'missing-estimate'; warnings:Violation[];
}
export interface Estimate {
  laps:number; seconds:number; pace:number|null; litresPerLap:number|null;
  source:Basis; fuelSource:Basis;
}
export interface ForecastStint extends Estimate {
  id:string; startMs:number; endMs:number; stopSeconds:number;
}
export interface Forecast { starts:number[]; stints:ForecastStint[]; stopsCharged:number }
export interface Violation {
  code:'fair-share'|'unknown-laps'|'unchecked'|'overlap'|'max-drive'|'max-active'|
    'same-role'|'open-driver'|'open-spotter'|'unavailable'|'ineligible'|'tank';
  memberId?:string; stintId?:string;
}
export interface ShareReport {
  provisional:boolean; teamLaps:number; minimum:number|null; unknownLaps:number; uncertain:boolean;
  drivers:{memberId:string; actual:number; planned:number; remaining:number}[];
}
