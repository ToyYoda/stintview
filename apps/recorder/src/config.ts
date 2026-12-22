import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * %APPDATA%\\StintView\\config.json: up to 0.27 the access to the app's own team server, no longer
 * read. What the recorder keeps (laps.json, pit-model.json, …) lives in the same folder.
 */
export const configPath = () =>
  process.env.STINTVIEW_CONFIG ??
  join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'StintView', 'config.json');
