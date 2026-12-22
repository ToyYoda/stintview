import {
  isTelemetry,
  type ActiveDriver, type ServerMessage, type TeamMessage, type Telemetry,
} from '@stintview/protocol';

/**
 * The team's data for this PC's display pages. The desktop app's main process holds the one
 * connection to the planner (cloud-link.cjs) and hands each page only the message types its panel
 * shows (`forDisplay`); pages opening later get the state so far from here.
 */

export type FeedConn = 'no-config' | 'connecting' | 'connected' | 'error';

/**
 * Connection state for the header, sent to the pages as a message of its own.
 * `reset`: another team (or none) from now on – what the pages hold is no longer theirs.
 */
export interface FeedState { t: 'feed-conn'; conn: FeedConn; error: string | null; teamName: string; reset?: true }

/** What a page opening later gets first: the state so far, as the planner's snapshot would be. */
export interface FeedSnapshot { state: FeedState; snapshot: Extract<ServerMessage, { t: 'snapshot' }> }

/** Telemetry types every page gets: who drives, which session (resets the rest) – few and small. */
const ALWAYS = new Set<string>(['session', 'driving']);
/** Team messages are kept like the planner keeps them (newest 10). */
const MAX_MESSAGES = 10;

/**
 * `msg` as far as a page that shows `types` needs it (null = not at all); `types` null = everything.
 * Control messages (active driver, team messages, connection state, session) always pass.
 */
export function forDisplay<T extends { t: string }>(msg: T, types: ReadonlySet<string> | null): T | null {
  if (!types) return msg;
  if (msg.t === 'snapshot') {
    const s = msg as unknown as Extract<ServerMessage, { t: 'snapshot' }>;
    return { ...s, telemetry: s.telemetry.filter((m) => ALWAYS.has(m.t) || types.has(m.t)) } as unknown as T;
  }
  if (!isTelemetry(msg) || ALWAYS.has(msg.t)) return msg;
  return types.has(msg.t) ? msg : null;
}

export interface TeamFeedEvents {
  /** Every message of the team except standby. */
  onMessage(msg: ServerMessage): void;
  onState(state: FeedState): void;
}

/** The team's latest state. */
export class TeamFeed {
  private state: FeedState = { t: 'feed-conn', conn: 'connecting', error: null, teamName: '' };
  private active: ActiveDriver = { t: 'active', driverName: null, memberName: null, since: Date.now() };
  /** Latest telemetry per type (not inputs) – what a page that was open all along would hold. */
  private latest = new Map<string, Telemetry>();
  private messages: TeamMessage[] = [];

  constructor(private readonly events: TeamFeedEvents) {}

  snapshot(): FeedSnapshot {
    return {
      state: this.state,
      snapshot: { t: 'snapshot', active: this.active, telemetry: [...this.latest.values()], messages: this.messages },
    };
  }

  setState(patch: Partial<FeedState>) {
    this.state = { ...this.state, ...patch };
    this.events.onState(this.state);
  }

  onMessage(m: ServerMessage) {
    switch (m.t) {
      case 'standby': return; // recorder-only
      case 'active': this.active = m; break;
      case 'snapshot':
        this.active = m.active;
        for (const x of m.telemetry) this.keep(x);
        if (m.messages) this.messages = m.messages.slice(-MAX_MESSAGES);
        break;
      case 'message':
        this.messages = [...this.messages.filter((x) => x.id !== m.id), m].slice(-MAX_MESSAGES);
        break;
      default: if (isTelemetry(m)) this.keep(m);
    }
    this.events.onMessage(m);
  }

  private keep(m: Telemetry) {
    if (m.t !== 'inputs') this.latest.set(m.t, m);
  }
}
