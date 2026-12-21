export interface EntryKey {
  teamId: string;
  eventId: string;
  slotId: string;
  carEntryId: string;
}

export interface CatalogRow {
  source: string;
  id: string; // external event ID
  slot?: string; // stable source slot within event, independent of start time
  season: string;
  seriesId: string;
  layout: string;
  startMs: number;
  officialDay: number; // Sunday = 0, Saturday = 6 in the official schedule
  durationSec: number;
  classes: string[];
  rules: Record<string, unknown>;
}

export function eligible(row: CatalogRow): boolean {
  return row.durationSec >= 21600 || row.seriesId === 'NEC' ||
    (row.seriesId === 'GT Endurance Series by Simucube' && row.officialDay === 6);
}
