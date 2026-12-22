/**
 * Lap times for the stint planner (SPEC A33): every lap this PC's user drives is kept in
 * laps.json (also without a team). The laps stay on this PC; the app sends the planner only
 * averages per track and car (cloud-stats.ts), and only if its user has allowed that.
 * Two processes write it (live recorder, .ibt import), so it is read again before every change.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { LapRecord, LapSession } from '@stintview/planner';
import { configPath } from './config.ts';

export const lapsPath = () => join(dirname(configPath()), 'laps.json');

interface LapFile { laps: LapRecord[]; importedFiles: string[] }

/** Laps kept on this PC; beyond that the oldest ones go. */
const KEEP = 30_000;

export const newLapId = () => randomUUID().replace(/-/g, '').slice(0, 16);

/** iRacing SessionType → planner session kind. */
export function sessionKind(type: string | undefined): LapSession {
  if (/race/i.test(type ?? '')) return 'race';
  if (/qualify/i.test(type ?? '')) return 'qualify';
  return 'practice';
}

export class LapLog {
  constructor(private readonly file = lapsPath()) {}

  read(): LapFile {
    try {
      const d = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<LapFile>;
      return { laps: Array.isArray(d.laps) ? d.laps : [], importedFiles: Array.isArray(d.importedFiles) ? d.importedFiles : [] };
    } catch {
      return { laps: [], importedFiles: [] };
    }
  }

  add(laps: LapRecord[], importedFiles: string[] = []) {
    if (!laps.length && !importedFiles.length) return;
    this.change((d) => {
      d.laps.push(...laps);
      d.importedFiles.push(...importedFiles);
      if (d.laps.length > KEEP) d.laps = d.laps.sort((a, b) => a.at - b.at).slice(-KEEP);
    });
  }

  count(): number {
    return this.read().laps.length;
  }

  private change(fn: (d: LapFile) => void) {
    const d = this.read();
    fn(d);
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(d));
    renameSync(tmp, this.file);
  }
}
