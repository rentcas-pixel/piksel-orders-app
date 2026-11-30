import { describe, expect, it } from 'vitest';
import { readMediaDimensions } from '@/lib/media-dimensions';

function bytes(...parts: Array<number[] | string>): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === 'string') for (const ch of part) out.push(ch.charCodeAt(0));
    else out.push(...part);
  }
  return new Uint8Array(out);
}
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];

function tkhd(width: number, height: number, matrixA = 0x00010000, matrixB = 0) {
  const body = [
    0, 0, 0, 7, // version 0 + flags
    ...u32(0), ...u32(0), ...u32(1), ...u32(0), ...u32(250), // times, track id, reserved, duration
    ...new Array(8).fill(0), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
    ...u32(matrixA), ...u32(matrixB), ...u32(0), ...u32(0), ...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000),
    ...u32(width * 65536), ...u32(height * 65536),
  ];
  return [...u32(8 + body.length), ...'tkhd'.split('').map((c) => c.charCodeAt(0)), ...body];
}

const ftyp = [...u32(16), ...'ftypisom'.split('').map((c) => c.charCodeAt(0)), ...u32(0), ...'isom'.split('').map((c) => c.charCodeAt(0))];

describe('readMediaDimensions', () => {
  it('PNG', () => {
    const png = bytes([0x89], 'PNG', [13, 10, 26, 10], u32(13), 'IHDR', u32(1152), u32(576));
    expect(readMediaDimensions(png)).toEqual({ width: 1152, height: 576 });
  });

  it('JPEG', () => {
    const jpg = bytes([0xff, 0xd8, 0xff, 0xe0], u16(4), [0, 0], [0xff, 0xc0], u16(17), [8], u16(240), u16(3040));
    expect(readMediaDimensions(jpg)).toEqual({ width: 3040, height: 240 });
  });

  it('MP4: praleidžia garso takelį (0 × 0) ir ima vaizdo', () => {
    const mp4 = bytes(ftyp, tkhd(0, 0), tkhd(1152, 576));
    expect(readMediaDimensions(mp4)).toEqual({ width: 1152, height: 576 });
  });

  it('MP4: moov gale — randa iš failo pabaigos', () => {
    const head = bytes(ftyp, new Array(64).fill(0));
    const tail = bytes(tkhd(3040, 240));
    expect(readMediaDimensions(head)).toBeNull();
    expect(readMediaDimensions(head, tail)).toEqual({ width: 3040, height: 240 });
  });

  it('MP4: 90° pasuktas vaizdas apverčiamas', () => {
    const mp4 = bytes(ftyp, tkhd(1920, 1080, 0, 0x00010000));
    expect(readMediaDimensions(mp4)).toEqual({ width: 1080, height: 1920 });
  });

  it('nežinomas formatas → null', () => {
    expect(readMediaDimensions(bytes('hello world, not media'))).toBeNull();
  });
});
