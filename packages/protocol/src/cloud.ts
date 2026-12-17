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
