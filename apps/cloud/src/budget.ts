export function budget(inbound: number, activeSeconds: number) {
  return { requests: Math.ceil(inbound / 20), gbSeconds: activeSeconds / 8 };
}

export function tier(usage: number) {
  return usage >= .95 ? 'control' : usage >= .8 ? 'reduced' : 'full';
}

type Usage = { inbound: number; activeSeconds: number; requests: number };

export type ExternalUsage = { requests?: number; gbSeconds?: number; floor?: number };
export function usage(meter: Usage, external: ExternalUsage = {}) {
  const ws = budget(meter.inbound, meter.activeSeconds);
  return Math.max(
    (ws.requests + meter.requests + Math.max(0, external.requests || 0)) / 100000,
    (ws.gbSeconds + Math.max(0, external.gbSeconds || 0)) / 13000,
    external.floor || 0,
  );
}

// Approximate local pilot consumption. Persist with the existing relay checkpoint.
export type Meter = Usage & { lastMs: number };
export function account(previous: Meter | undefined, now: number, inbound: boolean, active: boolean) {
  const midnight = Math.floor(now / 86400000) * 86400000;
  const meter = previous && previous.lastMs >= midnight ? previous :
    { inbound: 0, requests: 0, activeSeconds: 0, lastMs: midnight };
  if (active && previous) meter.activeSeconds += Math.max(0, now - meter.lastMs) / 1000;
  meter.lastMs = now;
  if (inbound) meter.inbound++;
  else meter.requests++;
  return meter;
}
