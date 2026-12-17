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
