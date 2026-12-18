import {covers} from './availability';
import type {Interval} from '../types';

/** Tolerated shift of a start between comparison, request, agreement and adoption. */
export const DRIFT=60000;
const PREP=20*60000;
export type Duty={memberId:string;stintId:string;role:'driver'|'spotter';start:number;end:number};

/** The interval a granted agreement adds for its own duty. Agreed up to the finish, it also covers the final crossing. */
export function agreedInterval(g:Duty,finishMs:number):Interval {
  return [g.start-PREP-DRIFT,g.end>=finishMs ? Number.MAX_SAFE_INTEGER : g.end];
}
/** Whether a granted agreement covers a duty: same member, stint and role, a start at most DRIFT earlier,
 * and lead-in to end within the agreement and the member's own windows. Anything else needs a new agreement. */
export function agreed(g:Duty,duty:Duty,windows:readonly (readonly number[])[],finishMs:number):boolean {
  // Only an earlier start is limited. A later one stays agreed while lead-in and end are covered.
  return g.memberId===duty.memberId && g.stintId===duty.stintId && g.role===duty.role && duty.start>=g.start-DRIFT &&
    covers([agreedInterval(g,finishMs),...windows.map(([a,b])=>[a!,b!] as Interval)],duty.start-PREP,duty.end);
}
/** Whether a request or agreement belongs to a displayed consent despite forecast drift. */
export function matches(a:Omit<Duty,'end'>,b:Omit<Duty,'end'>):boolean {
  return a.memberId===b.memberId && a.stintId===b.stintId && a.role===b.role && Math.abs(a.start-b.start)<=DRIFT;
}
