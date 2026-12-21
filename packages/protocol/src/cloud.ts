/** Cloud API v1. Membership is scoped to one team. */
export type Actor = { userId: string; memberId: string; teamId: string; role: 'chief' | 'member' };

/** One source lease, carrying ordered MessagePack v3 messages. */
export interface CloudFrame {
  version: 1;
  sourceId: string;
  sessionId: string;
  epoch: number;
  seq: number;
  payloads: Uint8Array[];
}

/** Binary MessagePack on the negotiated stintview.v1 device socket. */
export type CloudControl =
  | { t: 'tier'; tier: 'full' | 'reduced' | 'control' }
  | { t: 'ready'; sourceId: string; carEntryId: string }
  | ({ t: 'lease'; resync?: true } & Pick<CloudFrame, 'sourceId' | 'sessionId' | 'epoch' | 'seq'>);

/** JSON on the planner socket. It says what to load again and carries no plan data. */
export type CloudHint={key:EntryKey;seq:number}|{roster:true}|{inbox:true};

export type EntryKey = {teamId:string;eventId:string;slotId:string;carEntryId:string};
/** Laps, stop service and fuel saving are stored only after an adopted strategy. */
export type PlannedStint={id:string;driverId:string|null;spotterId:string|null;laps?:number;
  service?:{fuel?:number;tyres?:number;repair?:number};saving?:{litresPerLap:number;loss?:number}};
/** minutes: duration set by hand in the live plan. Strategy candidates keep it unchanged. */
export type CloudStint = {id:string;driverId:string|null;spotterId:string|null;from:number;to:number;minutes?:number}&
  Pick<PlannedStint,'laps'|'service'|'saving'>;
/** The parts of a locally computed strategy candidate that the server checks again. */
export type Proposal={version:number;inputRevision:number;running?:number;plan:{stints:PlannedStint[]};times:{id:string;startMs:number;endMs:number}[]};
/** Optional AI view of one candidate: rank and codes only, every number shown comes from the candidate. */
export type ExplanationFactor='fuel'|'stint'|'finish'|'repair'|'driver'|'net'|'stops'|'rest'|'threshold'|'consent'|'conflict';
export type Explanation={candidateId:string;rank:number;factors:ExplanationFactor[]};
export type PlanSettings={
  track:number;car:number;usableLitres:number;reserve:number;manualMinutes:number;pitSeconds:number;
  /** Optional service model. Without it pitSeconds stands for the whole stop. */
  refuelRate?:number;tyreSeconds?:number;simultaneous?:boolean;inSeconds?:number;outSeconds?:number;
  registered?:string[];drivers:{memberId:string;pace?:number;litresPerLap?:number}[];
};
export type Draft={settings:PlanSettings;stints:Pick<CloudStint,'id'|'driverId'|'spotterId'>[]};
export type SessionRef={sessionId:string;carIdx:number;track:number;car:number;kind:string};
export type Binding={key:EntryKey;session:SessionRef};
export type RaceSample={session:SessionRef;position:number;pace:number;road:boolean;fuel:number;lap:number;completed?:number;repair:boolean;penalty:boolean};
export type DutyAction={type:'checkIn'|'heartbeat'|'checkOut'|'spotter'|'release';checkInRef?:string} |
  {type:'correction';role:'driver'|'spotter';memberId:string|null;startMs:number;endMs:number};
export type RaceEvent={at:number}&(
  {type:'announce';position:number;pit:number;pace:number;lap:1|2} |
  {type:'driver';memberId:string;laps?:number} |
  {type:'score';laps:number;uncertain?:boolean} |
  {type:'checkIn'|'heartbeat'|'checkOut'|'spotter'|'release';memberId:string;continuous?:true;checkInRef?:string} |
  Extract<DutyAction,{type:'correction'}> |
  {type:'confirm';stopId:string;regular:boolean} |
  {type:'exit';reason?:'driveThrough'|'penalty'|'repair'|'uncertain'} |
  {type:'finish'|'entry'|'missed'|'cancel'});
export type RaceProgress={
  scored?:number;awaitingScore?:boolean;
  index:number;finishMs:number;pitSeconds:number;binding?:Binding;announcement?:number;gapMs?:number;
  stops:{id:string;at:number;exit?:number;reason?:string;regular?:boolean}[];
  /** Measured consumption of the running stint. rangeMs: when the remaining fuel runs out. */
  usage?:{at:number;lap:number;litres:number;perLap:{litres:number;seconds:number}[]};rangeMs?:number;
  last?:RaceSample;driverId?:string;finished?:boolean;startMs?:number;conflicts?:string[];
};
export type LiveChange={id:string;driverId?:string|null;spotterId?:string|null;minutes?:number};
export type Replan={type:'replan';forecastRevision:number;changes:LiveChange[]};
export type Takeover={
  id:string;memberId:string;sender:string;stintId:string;role:'driver'|'spotter';
  previous:number;start:number;end:number;arrival:number;expires:number;
  version:number;forecastRevision:number;inputRevision:number;accepted?:boolean;
};
export type Action = {type:'ask';forecastRevision:number;changes:LiveChange[]}
  | {type:'answer';requestId:string;accepted:boolean} | Replan | DutyAction | {type:'save';draft:Draft} | {type:'assign';memberId:string}
  | {type:'bind';session:SessionRef|null} | {type:'race';event:RaceEvent;forecastRevision:number}
  | {type:'finalize';acceptWarnings:boolean} | {type:'undo'|'reopen'|'withdraw'}
  | {type:'strategy';candidate?:Proposal;ask?:boolean};
export type Command = {key:EntryKey;commandId:string;baseVersion:number;inputRevision:number;action:Action};
export type Snapshot = {
  key:EntryKey;version:number;inputRevision:number;forecastRevision:number;seq:number;
  serverMs:number;source:string|null;updatedMs:number;
  plan:{stints:CloudStint[]};forecast:{starts:number[];stints?:{id:string;startMs:number;endMs:number;source:string;laps:number;seconds?:number;stopSeconds?:number}[]};
  training?:{memberId:string;track:number;car:number;pace?:number;litresPerLap?:number;samples?:number;at?:number}[];
  settings?:PlanSettings;undo?:Draft;finalized?:boolean;canActivate?:boolean;live?:boolean;
  detected?:SessionRef;sample?:RaceSample;race?:RaceProgress;
  requests?:Takeover[];
  exceptions?:Pick<Takeover,'memberId'|'stintId'|'role'|'start'|'end'>[];
  formerNames?:Record<string,string>;
  events:{seq:number;memberId:string;at:number;type:Action['type'];race?:RaceEvent}[];
};
export type Reply = Snapshot | {error:'conflict';current:Snapshot} | {error:'invalid'|'forbidden'|'expired'|'consent-required'|'race-active'};
