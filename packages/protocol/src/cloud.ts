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

export type EntryKey = {teamId:string;eventId:string;slotId:string;carEntryId:string};
export type CloudStint = {id:string;driverId:string|null;spotterId:string|null;from:number;to:number};
export type Action = {type:'confirm';plan:CloudStint[]} | {type:'assign';memberId:string};
export type Command = {key:EntryKey;commandId:string;baseVersion:number;inputRevision:number;action:Action};
export type Snapshot = {
  key:EntryKey;version:number;inputRevision:number;forecastRevision:number;seq:number;
  serverMs:number;source:string|null;updatedMs:number;
  plan:{stints:CloudStint[]};forecast:{starts:number[]};
  events:{seq:number;memberId:string;at:number;type:Action['type']}[];
};
export type Reply = Snapshot | {error:'conflict';current:Snapshot} | {error:'invalid'|'forbidden'};
