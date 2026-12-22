/**
 * Dev tool: the app runs it instead of the recorder (STINTVIEW_DEMO=fake-hazard). It raises "Unfall voraus" for ~15 s,
 * so the overlay banner can be checked without a live race.
 * For website shots: STINTVIEW_DEMO_DRIVER / _TRACK / _CAR set the names in the header.
 */
import type { ClientMessage } from '@stintview/protocol';
import { post } from './app-port.ts';

const send = (msg: ClientMessage) => post({ t: 'telemetry', msg });
const session = '999/999';
const driver = process.env.STINTVIEW_DEMO_DRIVER ?? 'Test Fahrer';
const track = process.env.STINTVIEW_DEMO_TRACK ?? 'Teststrecke';
const car = process.env.STINTVIEW_DEMO_CAR ?? 'Testauto';

setTimeout(async () => {
  post({ t: 'iracing', connected: true });
  post({ t: 'car', inCar: true, driverName: driver });
  send({ t: 'driving', driving: true, driverName: driver, session });
  send({
    t: 'session', track, car, driverName: driver, teamName: 'Test',
    sessionType: 'Race', carIdx: 0, carNumber: 7, sessionId: session,
  });
  for (let i = 0; i < 30; i++) {
    const t = 1000 + i / 2;
    send({ t: 'status', sessionTime: t, lap: 3, lapDistPct: 0.4, fuelLevel: 50, onPitRoad: false, odometer: { LF: 0, RF: 0, LR: 0, RR: 0 }, flags: 0 });
    send({ t: 'hazard', active: i < 20, sessionTime: t, carIdx: 12, carNumber: 19, driverName: 'Marco Rossi', distance: 850 - i * 20, reason: 'slow', speed: 0 });
    // Standings sample: P1–P3, then three ahead of / behind the team car at P9.
    const row = (pos: number, lastLap: number, isTeam = false) => ({
      pos, carIdx: pos === 9 ? 0 : 100 + pos, number: String(pos * 3).padStart(2, '0'),
      name: isTeam ? 'Test Fahrer' : `Fahrer P${pos}`, lastLap, isTeam,
      gap: isTeam ? 0 : (9 - pos) * 0.9, lapsGap: pos <= 3 ? 1 : 0,
      country: ['de', 'nl', 'gb', 'gb-eng', 'fr', 'at', 'ch', 'us', null][pos % 9],
      tyreLaps: pos === 11 ? null : (pos * 7) % 23, inPit: pos === 12,
    });
    send({
      t: 'standings', sessionTime: t,
      rows: [row(1, 478.2), row(2, 479.9), row(3, 480.4), row(6, 481.3), row(7, 480.1), row(8, 482.6),
        row(9, 481.0, true), row(10, 480.7), row(11, 483.9), row(12, 481.0)],
    });
    await new Promise((r) => setTimeout(r, 500));
  }
  send({ t: 'driving', driving: false, driverName: driver, session });
  post({ t: 'car', inCar: false, driverName: '' });
}, 3000); // the app connects to the planner first
