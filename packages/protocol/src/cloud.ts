/** Cloud API v1. Membership is scoped to one team. */
export type Actor = { userId: string; memberId: string; teamId: string; role: 'chief' | 'member' };
