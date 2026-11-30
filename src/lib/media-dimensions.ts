/**
 * Klipo pločio / aukščio skaitymas iš failo baitų (be naršyklės, be ffprobe).
 * Naudoja serveris: matuoja Supabase faile, kad visi matytų tą pačią rezoliuciją.
 *
 * Palaiko: PNG, JPEG, GIF, WEBP, MP4 / MOV / M4V (tkhd dėžutė).
 */

export type MediaDimensions = { width: number; height: number };

function u16be(b: Uint8Array, o: number) {
  return (b[o] << 8) | b[o + 1];
}
function u16le(b: Uint8Array, o: number) {
  return b[o] | (b[o + 1] << 8);
}
function u24le(b: Uint8Array, o: number) {
  return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
}
function u32be(b: Uint8Array, o: number) {
  return ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
}
function i32be(b: Uint8Array, o: number) {
  return (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
}
function ascii(b: Uint8Array, o: number, n: number) {
  let s = '';
  for (let i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]);
  return s;
}

function valid(width: number, height: number): MediaDimensions | null {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  const w = Math.round(width);
  const h = Math.round(height);
  if (w < 1 || h < 1 || w > 20000 || h > 20000) return null;
  return { width: w, height: h };
}

function readPng(b: Uint8Array): MediaDimensions | null {
  if (b.length < 24 || u32be(b, 0) !== 0x89504e47 || ascii(b, 12, 4) !== 'IHDR') return null;
  return valid(u32be(b, 16), u32be(b, 20));
}

function readGif(b: Uint8Array): MediaDimensions | null {
  if (b.length < 10 || ascii(b, 0, 3) !== 'GIF') return null;
  return valid(u16le(b, 6), u16le(b, 8));
}

function readWebp(b: Uint8Array): MediaDimensions | null {
  if (b.length < 30 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
  const chunk = ascii(b, 12, 4);
  if (chunk === 'VP8X') return valid(u24le(b, 24) + 1, u24le(b, 27) + 1);
  if (chunk === 'VP8L') {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return valid((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
  }
  if (chunk === 'VP8 ') return valid(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
  return null;
}

function readJpeg(b: Uint8Array): MediaDimensions | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let o = 2;
  while (o + 8 < b.length) {
    if (b[o] !== 0xff) {
      o++;
      continue;
    }
    const marker = b[o + 1];
    if (marker === 0xff) {
      o++;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      o += 2;
      continue;
    }
    const len = u16be(b, o + 2);
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) return valid(u16be(b, o + 7), u16be(b, o + 5));
    if (len < 2) return null;
    o += 2 + len;
  }
  return null;
}

/**
 * MP4/MOV: ieško `tkhd` (track header) ir ima pirmą takelį su ne nuliniu dydžiu
 * (garso takelis turi 0 × 0). Pasuktą 90° vaizdą apverčia.
 */
function readMp4(b: Uint8Array): MediaDimensions | null {
  for (let o = 4; o + 4 <= b.length; o++) {
    if (b[o] !== 0x74 || b[o + 1] !== 0x6b || b[o + 2] !== 0x68 || b[o + 3] !== 0x64) continue;
    const body = o + 4;
    const version = b[body];
    if (version !== 0 && version !== 1) continue;
    const matrixAt = body + (version === 1 ? 52 : 40);
    const sizeAt = body + (version === 1 ? 88 : 76);
    if (sizeAt + 8 > b.length) continue;
    const width = u32be(b, sizeAt) / 65536;
    const height = u32be(b, sizeAt + 4) / 65536;
    const size = valid(width, height);
    if (!size) continue;
    const a = i32be(b, matrixAt);
    const rotated = a === 0 && i32be(b, matrixAt + 4) !== 0;
    return rotated ? { width: size.height, height: size.width } : size;
  }
  return null;
}

export function isMp4Like(b: Uint8Array): boolean {
  return b.length >= 12 && ascii(b, 4, 4) === 'ftyp';
}

/** Bando visus formatus. Video atveju `tail` — failo pabaiga (moov dažnai gale). */
export function readMediaDimensions(
  head: Uint8Array,
  tail?: Uint8Array | null
): MediaDimensions | null {
  const image = readPng(head) || readJpeg(head) || readGif(head) || readWebp(head);
  if (image) return image;
  if (!isMp4Like(head)) return null;
  return readMp4(head) || (tail ? readMp4(tail) : null);
}
