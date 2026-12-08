import { describe, expect, it } from 'vitest';
import { decodeText } from './layout.ts';

describe('decodeText', () => {
  it('reads Windows-1252 as iRacing writes it', () => {
    // "Aleš Fojtík" from a real .ibt: š = 0x9A (a control character in Latin-1), í = 0xED.
    expect(decodeText(Buffer.from([0x41, 0x6c, 0x65, 0x9a, 0x20, 0x46, 0x6f, 0x6a, 0x74, 0xed, 0x6b]))).toBe('Aleš Fojtík');
    expect(decodeText(Buffer.from([0xdc, 0x36, 0x30, 0x20, 0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72]))).toBe('Ü60 Müller');
    expect(decodeText(Buffer.from([0x8a, 0x8e, 0x8c, 0x80]))).toBe('ŠŽŒ€');
  });
  it('keeps valid UTF-8', () => {
    expect(decodeText(Buffer.from('Müller Łukasz 佐藤', 'utf8'))).toBe('Müller Łukasz 佐藤');
  });
});
