import type { StopModel, StopRequest } from './service';
import type { ServiceBlock } from './availability';

export interface Values { pace?:number; litresPerLap?:number; at?:number; samples?:number }
export interface EstimateInput extends Values {
  usableLitres:number; reserve?:number; manualMinutes?:number;
  live?:Values; training?:Values; team?:Values;
}
export interface RaceParticipant extends Values {
  memberId:string; live?:Values; training?:Values; manualMinutes?:number;
}
export interface Stint {
  id:string; driverId:string|null; spotterId:string|null; laps?:number;
  from?:number; to?:number; service?:Partial<StopRequest>;
}
export interface Plan { stints:Stint[] }
export interface RaceInput extends EstimateInput {
  startMs:number; durationSeconds:number; track:number; car:number; participants:RaceParticipant[];
  service?:StopModel & StopRequest & {laneLoss:number};
  inSeconds?:number; outSeconds?:number; fixedDuties?:ServiceBlock[];
  current?:{id:string;nowMs:number;remainingLaps:number;remainingLapSeconds:number};
  actual?:Record<string,{startMs:number;endMs:number;laps:number}>;
}
export type Basis = 'fixed'|'live'|'training'|'team'|'manual';
export interface Estimate {
  laps:number; seconds:number; pace:number|null; litresPerLap:number|null;
  source:Basis; fuelSource:Basis;
}
export interface ForecastStint extends Estimate {
  id:string; startMs:number; endMs:number; stopSeconds:number;
}
export interface Forecast { starts:number[]; stints:ForecastStint[]; stopsCharged:number }
