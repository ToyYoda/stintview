import type { RecorderEvent } from '../main.ts';

/** Messages to the desktop app that runs the tool as its recorder. */
const port = (process as { parentPort?: { postMessage(m: RecorderEvent): void; on(e: 'message', fn: () => void): void } }).parentPort;
if (!port) throw new Error('Start it through the desktop app: STINTVIEW_DEMO=<tool>, see CLAUDE.md.');
port.on('message', () => {}); // keeps running after the demo, like the recorder

export const post = (m: RecorderEvent) => port.postMessage(m);
