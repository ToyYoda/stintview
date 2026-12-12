/**
 * Binary layout shared by the iRacing live shared memory and .ibt files.
 * See iRacing SDK irsdk_defines.h.
 */

export const HEADER_SIZE = 112;
export const DISK_SUBHEADER_SIZE = 32;
export const VAR_HEADER_SIZE = 144;
export const STATUS_CONNECTED = 1;

export interface Header {
  ver: number;
  status: number;
  tickRate: number;
  sessionInfoUpdate: number;
  sessionInfoLen: number;
  sessionInfoOffset: number;
  numVars: number;
  varHeaderOffset: number;
  numBuf: number;
  bufLen: number;
  /** tickCount + offset for each of the (up to 4) rotating buffers. */
  varBufs: { tickCount: number; bufOffset: number }[];
}

export function readHeader(b: Buffer): Header {
  const numBuf = b.readInt32LE(32);
  const varBufs = [];
  for (let i = 0; i < Math.min(numBuf, 4); i++) {
    varBufs.push({ tickCount: b.readInt32LE(48 + i * 16), bufOffset: b.readInt32LE(52 + i * 16) });
  }
  return {
    ver: b.readInt32LE(0),
    status: b.readInt32LE(4),
    tickRate: b.readInt32LE(8),
    sessionInfoUpdate: b.readInt32LE(12),
    sessionInfoLen: b.readInt32LE(16),
    sessionInfoOffset: b.readInt32LE(20),
    numVars: b.readInt32LE(24),
    varHeaderOffset: b.readInt32LE(28),
    numBuf,
    bufLen: b.readInt32LE(36),
    varBufs,
  };
}

export enum VarType { Char = 0, Bool = 1, Int = 2, BitField = 3, Float = 4, Double = 5 }

export interface VarHeader {
  type: VarType;
  offset: number;
  count: number;
  name: string;
  unit: string;
}

const UTF8 = new TextDecoder('utf-8', { fatal: true });
/** Windows-1252 bytes 0x80–0x9F (own table: Electron's Node treats 'windows-1252' as Latin-1). */
const CP1252_HIGH = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

/** Length of the valid UTF-8 multi-byte character at `i`, 0 if there is none. */
function utf8Length(b: Uint8Array, i: number): number {
  const c = b[i]!;
  const len = c >= 0xc2 && c <= 0xdf ? 2 : c >= 0xe0 && c <= 0xef ? 3 : c >= 0xf0 && c <= 0xf4 ? 4 : 0;
  for (let k = 1; k < len; k++) if (((b[i + k] ?? 0) & 0xc0) !== 0x80) return 0;
  return len;
}

/**
 * Text from iRacing (session YAML, var names): UTF-8 since the update of December 2026, Windows-1252
 * before (older .ibt files). Decided per character, not for the whole text: iRacing cuts "Initials"
 * in the middle of a character (seen live 12.12.2026 with a Chinese name), and those two broken
 * bytes must not turn every other name into "MÃ¼ller".
 */
export function decodeText(b: Uint8Array): string {
  try {
    return UTF8.decode(b);
  } catch {
    const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
    let out = '';
    let done = 0; // everything before is in `out`
    for (let i = 0; i < buf.length; i++) {
      const c = buf[i]!;
      if (c < 0x80) continue;
      const len = utf8Length(buf, i);
      if (len) {
        i += len - 1;
        continue;
      }
      out += buf.toString('utf8', done, i) + String.fromCharCode(c < 0xa0 ? CP1252_HIGH[c - 0x80]! : c);
      done = i + 1;
    }
    return out + buf.toString('utf8', done);
  }
}

const cstr = (b: Buffer, start: number, len: number) => {
  const s = b.subarray(start, start + len);
  const end = s.indexOf(0);
  return decodeText(s.subarray(0, end < 0 ? len : end));
};

export function readVarHeaders(b: Buffer, count: number): Map<string, VarHeader> {
  const vars = new Map<string, VarHeader>();
  for (let i = 0; i < count; i++) {
    const o = i * VAR_HEADER_SIZE;
    const name = cstr(b, o + 16, 32);
    vars.set(name, {
      type: b.readInt32LE(o),
      offset: b.readInt32LE(o + 4),
      count: b.readInt32LE(o + 8),
      name,
      unit: cstr(b, o + 112, 32),
    });
  }
  return vars;
}

/** One telemetry tick. Values are read lazily from the record buffer. */
export class Frame {
  constructor(private readonly vars: Map<string, VarHeader>, private readonly buf: Buffer) {}

  has(name: string) {
    return this.vars.has(name);
  }

  /** Number of entries of an array variable (e.g. 64 for CarIdx*), 0 if missing. */
  count(name: string) {
    return this.vars.get(name)?.count ?? 0;
  }

  /** Numeric value of a scalar variable (bools as 0/1). Missing vars read as NaN. */
  num(name: string, index = 0): number {
    const v = this.vars.get(name);
    if (!v) return NaN;
    switch (v.type) {
      case VarType.Char:
      case VarType.Bool: return this.buf.readUInt8(v.offset + index);
      case VarType.Int: return this.buf.readInt32LE(v.offset + index * 4);
      case VarType.BitField: return this.buf.readUInt32LE(v.offset + index * 4);
      case VarType.Float: return this.buf.readFloatLE(v.offset + index * 4);
      case VarType.Double: return this.buf.readDoubleLE(v.offset + index * 8);
    }
  }

  bool(name: string) {
    return this.num(name) === 1;
  }
}

/**
 * A frame with everything at zero (SessionNum, SessionTime, SessionState, SessionUniqueID): seen
 * live about once a minute in the races of 22./23.11.2026, single frames between normal ones.
 * Taken for a new session, it reset the fuel laps, the Stint column and the displays (empty for
 * a moment, "no data"). A real frame never has SessionState 0 (invalid) at SessionTime 0 with
 * SessionUniqueID 0.
 */
export function isBlankFrame(f: Frame): boolean {
  return f.num('SessionTime') === 0 && f.num('SessionState') === 0
    && (!f.has('SessionUniqueID') || f.num('SessionUniqueID') === 0);
}

export interface TelemetrySource {
  /** Starts delivering frames. `onSessionInfo` fires on start and whenever the YAML changes. */
  start(onFrame: (f: Frame) => void, onSessionInfo: (yaml: string) => void): void;
  stop(): void;
}
