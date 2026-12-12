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
  it('keeps the other names when one value is cut in the middle of a character', () => {
    // Live 12.12.2026: "Initials" of a Chinese name holds only the first byte of each character.
    const yaml = Buffer.concat([
      Buffer.from('UserName: "马 宇宸"\nInitials: "', 'utf8'), Buffer.from([0xe9, 0xe5]),
      Buffer.from('"\nUserName: "Christian Glück"\nUserName: "Aleš"\n', 'utf8'),
    ]);
    const text = decodeText(yaml);
    expect(text).toContain('"马 宇宸"');
    expect(text).toContain('"Christian Glück"');
    expect(text).toContain('"Aleš"');
    expect(decodeText(Buffer.from([0xc3, 0xbc, 0xe9]))).toBe('üé'); // broken at the very end
  });
});
