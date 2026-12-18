import type { Miniflare } from 'miniflare';

export interface Env {
  VAPID_PRIVATE?: string;
  VAPID_PUBLIC?: string;
  DB: Awaited<ReturnType<Miniflare['getD1Database']>>;
  PILOT_TEAM_ID?: string;
  PILOT_OTHER_REQUESTS?: string;
  PILOT_OTHER_GB_SECONDS?: string;
  PILOT_USAGE_FLOOR?: string;
  PILOT_CAR_ENTRY_ID?: string;
  ORIGIN: string;
  ADMIN_DISCORD_ID: string;
  DISCORD_CLIENT_ID: string;
  DISCORD_CLIENT_SECRET: string;
  now?: () => number;
  id?: () => string;
  discord?: (url: string, init: RequestInit) => Promise<Response>;
}

export const time = (env: Env) => env.now?.() ?? Date.now();
export const uuid = (env: Env) => env.id?.() ?? crypto.randomUUID();
