import { aggregates } from './cloud-stats.ts';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import type { ClientMessage } from '@stintview/protocol';
import { configPath } from './config.ts';
import { IbtSource } from './irsdk/ibt.ts';
import type { TelemetrySource } from './irsdk/layout.ts';
import { Recorder } from './recorder.ts';
import { Spectator, type CameraCommand, type CameraResult, type CameraState } from './spectator.ts';
import { HazardDetector } from './hazard.ts';
import { parseGrid, parseSessions, StandingsTracker } from './standings.ts';
import { countryCode } from './country.ts';
import { parseSessionCars } from './spectator.ts';
import { PitModelStore, PitPlanner, type PitOverride } from './pitstop.ts';
import { importArchive, type ImportProgress } from './pitlane-import.ts';
import { LapLog } from './laps.ts';
import { StintStateStore } from './stint-state.ts';
import { importLapArchive, type LapImportProgress } from './lap-import.ts';

const USAGE = `StintView recorder

  run                       record live from iRacing (default)
  replay <file.ibt> [--speed 1] [--start 0] [--loop]
                            play an .ibt file as if it were live (start in minutes)
  import-pitlane <telemetry dir>
                            read pit lane losses from old .ibt files into pit-model.json
  import-laps <telemetry dir>
                            read lap times from old .ibt files (stint planner) into laps.json

The desktop app runs this as its utility process, shows the data and connects to the planner.
Data folder: ${dirname(configPath())}`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    speed: { type: 'string' }, start: { type: 'string' }, loop: { type: 'boolean' }, help: { type: 'boolean' },
  },
});
const [command = 'run', ...rest] = positionals;

/** Status for the desktop app when running as its utility process (no-op on the command line). */
export type RecorderEvent =
  /** Averages of this PC's laps; the app passes them on only if its user allowed it. */
  | { t: 'training'; rows: ReturnType<typeof aggregates> }
  | { t: 'iracing'; connected: boolean }
  | { t: 'car'; inCar: boolean; driverName: string }
  /** Every message for the team and this PC's displays; the app holds the connection to the planner. */
  | { t: 'telemetry'; msg: ClientMessage }
  | CameraState
  | CameraResult
  | ({ t: 'pit-import'; finished: boolean; error?: string } & Partial<ImportProgress>)
  /** Lap times kept on this PC for the stint planner. */
  | { t: 'laps'; total: number }
  | ({ t: 'lap-import'; finished: boolean; error?: string } & Partial<LapImportProgress>);
interface ParentPort {
  postMessage(m: RecorderEvent): void;
  on(event: 'message', fn: (e: { data: CameraCommand | { t: 'pit-settings'; pit: PitOverride } | { t: 'pit-model-reload' } | { t: 'laps-sync' } }) => void): void;
}
const parentPort = (process as { parentPort?: ParentPort }).parentPort;
const report = (e: RecorderEvent) => parentPort?.postMessage(e);
/** The live source reports iRacing going away before record() has set up the recorder. */
let recorderRef: Recorder | null = null;

/**
 * `recordLaps`: keep this PC's laps for the stint planner (live only – replays are no new laps).
 * `live`: iRacing itself, not a replay (pit stop state kept on disk).
 */
async function record(source: TelemetrySource, label: string, spectator?: Spectator, hazard?: HazardDetector, recordLaps = false, live = false) {
  const send = (msg: ClientMessage) => report({ t: 'telemetry', msg });
  const lapLog = new LapLog();
  const reportLaps = () => {
    if (!recordLaps) return;
    const { laps } = lapLog.read();
    report({ t: 'laps', total: laps.length });
    report({ t: 'training', rows: aggregates(laps) });
  };
  reportLaps();
  let inCar = false;
  const recorder = new Recorder((msg) => {
    if (msg.t === 'driving' && msg.driving !== inCar) {
      inCar = msg.driving;
      console.log(inCar ? `[car] ${msg.driverName || 'you'} in the car – streaming` : '[car] left the car – idle');
      report({ t: 'car', inCar, driverName: msg.driverName });
    }
    send(msg);
  }, recordLaps ? (lap) => {
    lapLog.add([lap]);
    reportLaps();
    console.log(`[laps] ${lap.time.toFixed(3)} s, ${lap.fuel.toFixed(2)} l (${lap.session}${lap.wet ? ', wet' : ''})`);
  } : undefined);

  console.log(`[source] ${label}`);
  // Live only: the pit stop state survives a restart mid-race (a replay is not the real session).
  const standings = new StandingsTracker((line) => console.log(line), live ? new StintStateStore() : null);
  const pit = new PitPlanner(undefined, (line) => console.log(line));
  source.start(
    (f) => {
      recorder.onFrame(f);
      // Also while not driving (pit stops are tracked, and this PC's displays get the standings
      // while nobody in the team drives); the app sends the team only what the driver sees.
      const table = standings.onFrame(f, recorder.isDriving);
      if (table) send(table);
      const plan = pit.onFrame(f, recorder.isDriving); // learns from stops also while not driving
      if (plan) send(plan);
      spectator?.onFrame(f, recorder.isDriving);
      // Also while watching (around the focus car): then only for this PC's displays.
      const warning = hazard?.onFrame(f, recorder.isDriving);
      if (warning) send(warning);
    },
    (yaml) => {
      recorder.onSessionInfo(yaml);
      standings.setSessionId(recorder.sessionId);
      spectator?.onSessionInfo(yaml);
      const cars = parseSessionCars(yaml);
      const info = new Map([...cars.drivers].map(([idx, d]) => [idx, { number: d.label, name: d.name, country: countryCode(d.flair), team: d.team, car: d.car, irating: d.irating, license: d.license, estLap: d.estLap,
        className: d.className, classColor: d.classColor, classSpeed: d.classSpeed, notRacing: d.notRacing }]));
      standings.setDrivers(info, cars.trackLength, cars.tires);
      standings.setSessions(parseSessions(yaml));
      standings.setGrid(parseGrid(yaml));
      pit.setSession(yaml, info);
      const cleared = hazard?.onSessionInfo(yaml);
      if (cleared) send(cleared);
    },
  );
  recorderRef = recorder;
  // Camera commands from the desktop app (teammate watching the team car in iRacing).
  parentPort?.on('message', (e) => {
    if (e.data?.t === 'pit-model-reload') {
      console.log('[pit] reloading learned values (archive import finished)');
      return pit.reloadModel();
    }
    if (e.data?.t === 'laps-sync') return reportLaps(); // after an .ibt import
    if (e.data?.t === 'pit-settings') {
      console.log(`[pit] crew values from the app: ${JSON.stringify(e.data.pit)}`);
      return pit.setOverride(e.data.pit);
    }
    if (e.data?.t !== 'camera' || !spectator) return;
    console.log(`[camera] ${e.data.action}${e.data.targetCarIdx !== undefined ? ` car ${e.data.targetCarIdx}` : ''} requested`);
    spectator.command(e.data); // result is reported (and logged) once iRacing's camera moved – or didn't
  });

  const shutdown = () => {
    source.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function main() {
  if (values.help) return console.log(USAGE);
  switch (command) {
    case 'run': {
      const { LiveSource } = await import('./irsdk/live.ts');
      const spectator = new Spectator(report, undefined, (line) => console.log(line));
      const source = new LiveSource((c) => {
        console.log(c ? '[iracing] connected' : '[iracing] waiting for iRacing session…');
        report({ t: 'iracing', connected: c });
        spectator.setConnected(c);
        if (!c) recorderRef?.sourceLost();
      });
      return record(source, 'live iRacing telemetry', spectator, new HazardDetector((line) => console.log(line)), true, true);
    }
    case 'replay': {
      const file = rest[0];
      if (!file) throw new Error('replay needs an .ibt file');
      const source = new IbtSource(file, {
        speed: Number(values.speed ?? 1), startMinutes: Number(values.start ?? 0), loop: values.loop,
      });
      // Tests of the stint planner only: STINTVIEW_REPLAY_LAPS=1 keeps the replayed laps as if driven.
      return record(source, `replay ${file} (${source.durationMinutes.toFixed(0)} min, speed ${values.speed ?? 1}x)`, undefined, undefined, process.env.STINTVIEW_REPLAY_LAPS === '1');
    }
    case 'import-pitlane': {
      // Separate process started by the app's "Boxengassen-Zeiten einlesen" button.
      const dir = rest[0];
      if (!dir) throw new Error('import-pitlane needs the telemetry folder');
      try {
        const r = await importArchive(dir, new PitModelStore(), (p) => report({ t: 'pit-import', finished: false, ...p }));
        console.log(`[pit] archive import: ${r.files} files, ${r.passes} pit lane passes on ${r.tracks} tracks`);
        report({ t: 'pit-import', finished: true, done: r.files, total: r.files, passes: r.passes, tracks: r.tracks });
      } catch (e) {
        report({ t: 'pit-import', finished: true, error: (e as Error).message });
      }
      return;
    }
    case 'import-laps': {
      // Separate process started by the app's "Rundenzeiten einlesen" button.
      const dir = rest[0];
      if (!dir) throw new Error('import-laps needs the telemetry folder');
      try {
        const log = new LapLog();
        const r = await importLapArchive(dir, log, (p) => report({ t: 'lap-import', finished: false, ...p }));
        console.log(`[laps] archive import: ${r.files} files, ${r.laps} laps on ${r.tracks} tracks`);
        report({ t: 'lap-import', finished: true, done: r.files, total: r.files, laps: r.laps, tracks: r.tracks });
      } catch (e) {
        report({ t: 'lap-import', finished: true, error: (e as Error).message });
      }
      return;
    }
    default:
      console.log(USAGE);
      process.exitCode = 1;
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
