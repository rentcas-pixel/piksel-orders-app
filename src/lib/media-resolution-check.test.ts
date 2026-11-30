import { describe, expect, it } from 'vitest';
import {
  buildMediaBriefHtml,
  buildMediaBriefText,
  clipFitsScreenSize,
  collectRequiredResolutions,
  evaluateMediaResolutions,
  formatResolution,
  parseResolution,
  readFileResolution,
  readMp4SizeFromBuffer,
  resolutionKey,
} from '@/lib/media-resolution-check';

describe('parseResolution', () => {
  it('parses spaced x format', () => {
    expect(parseResolution('1152 x 576')).toEqual({ width: 1152, height: 576 });
  });

  it('parses thousand-separator dots', () => {
    expect(parseResolution('3.040 x 240')).toEqual({ width: 3040, height: 240 });
  });

  it('parses compact and unicode multiply', () => {
    expect(parseResolution('448×672')).toEqual({ width: 448, height: 672 });
    expect(parseResolution('960x576')).toEqual({ width: 960, height: 576 });
  });

  it('returns null for empty/invalid', () => {
    expect(parseResolution('')).toBeNull();
    expect(parseResolution('unknown')).toBeNull();
  });
});

describe('collectRequiredResolutions', () => {
  it('dedupes by resolution and keeps screen names', () => {
    const required = collectRequiredResolutions([
      { name: 'Ozas', resolution: '1152 x 576' },
      { name: 'Senukai', resolution: '1152 x 576' },
      { name: 'Kalvarijų', resolution: '448 x 672' },
      { name: 'Broken', resolution: '' },
    ]);

    expect(required).toHaveLength(2);
    expect(required[0].key).toBe('1152x576');
    expect(required[0].screenNames).toEqual(['Ozas', 'Senukai']);
    expect(required[1].label).toBe(formatResolution({ width: 448, height: 672 }));
  });
});

describe('buildMediaBriefText', () => {
  it('lists resolutions for email copy-paste', () => {
    const required = collectRequiredResolutions([
      { name: 'Ozas', resolution: '1152 x 576' },
      { name: 'Kalvarijų', resolution: '448 x 672' },
    ]);
    const text = buildMediaBriefText(required);
    expect(text).toBe(
      [
        'Reikalingi šie klipai:',
        '',
        '• 1152 × 576 — Ozas',
        '• 448 × 672 — Kalvarijų',
      ].join('\n')
    );

    const html = buildMediaBriefHtml(required);
    expect(html).toContain('<ul');
    expect(html).not.toContain('<strong>');
    expect(html).not.toContain('<table');
    expect(html).toContain('1152 × 576 — Ozas');
    expect(html).toContain('448 × 672 — Kalvarijų');
  });
});

describe('evaluateMediaResolutions', () => {
  it('marks complete when all required keys are covered', () => {
    const required = collectRequiredResolutions([
      { name: 'A', resolution: '1152 x 576' },
      { name: 'B', resolution: '448 x 672' },
    ]);
    const result = evaluateMediaResolutions(required, [
      {
        fileName: 'a.mp4',
        width: 1152,
        height: 576,
        key: resolutionKey({ width: 1152, height: 576 }),
        label: '1152 × 576',
      },
      {
        fileName: 'b.mp4',
        width: 448,
        height: 672,
        key: resolutionKey({ width: 448, height: 672 }),
        label: '448 × 672',
      },
    ]);

    expect(result.isComplete).toBe(true);
    expect(result.missing).toHaveLength(0);
  });

  it('reports missing and unmatched clips', () => {
    const required = collectRequiredResolutions([
      { name: 'A', resolution: '1152 x 576' },
      { name: 'B', resolution: '448 x 672' },
    ]);
    const result = evaluateMediaResolutions(required, [
      {
        fileName: 'extra.mp4',
        width: 1920,
        height: 1080,
        key: '1920x1080',
        label: '1920 × 1080',
      },
    ]);

    expect(result.isComplete).toBe(false);
    expect(result.coveredKeys).toEqual([]);
    expect(result.missing.map((m) => m.key).sort()).toEqual(['1152x576', '448x672']);
    expect(result.unmatchedClips).toHaveLength(1);
  });

  it('counts only matching keys as covered', () => {
    const required = collectRequiredResolutions([
      { name: 'Panorama', resolution: '1152 x 576' },
    ]);
    const result = evaluateMediaResolutions(required, [
      {
        fileName: 'bad.mp4',
        width: 448,
        height: 672,
        key: '448x672',
        label: '448 × 672',
      },
    ]);
    expect(result.coveredKeys).toEqual([]);
    expect(result.missing).toHaveLength(1);
    expect(result.unmatchedClips).toHaveLength(1);
  });

  it('covers a screen with a larger same-aspect clip', () => {
    const required = collectRequiredResolutions([
      { name: 'Artea', resolution: '1152 x 576' },
    ]);
    const result = evaluateMediaResolutions(required, [
      {
        fileName: 'artea-1800.mp4',
        width: 1800,
        height: 900,
        key: '1800x900',
        label: '1800 × 900',
      },
    ]);
    expect(result.isComplete).toBe(true);
    expect(result.coveredKeys).toEqual(['1152x576']);
    expect(result.missing).toHaveLength(0);
    expect(result.unmatchedClips).toHaveLength(0);
  });

  it('rejects a smaller same-aspect clip and a 16:9 clip', () => {
    const required = collectRequiredResolutions([
      { name: 'Artea', resolution: '1152 x 576' },
    ]);
    const smaller = evaluateMediaResolutions(required, [
      {
        fileName: 'small.mp4',
        width: 864,
        height: 432,
        key: '864x432',
        label: '864 × 432',
      },
    ]);
    const widescreen = evaluateMediaResolutions(required, [
      {
        fileName: 'wide.mp4',
        width: 1600,
        height: 900,
        key: '1600x900',
        label: '1600 × 900',
      },
    ]);
    expect(smaller.coveredKeys).toEqual([]);
    expect(smaller.unmatchedClips).toHaveLength(1);
    expect(widescreen.coveredKeys).toEqual([]);
    expect(widescreen.unmatchedClips).toHaveLength(1);
  });
});

describe('clipFitsScreenSize', () => {
  it('accepts exact pixels and proportionally larger clips', () => {
    expect(clipFitsScreenSize({ width: 1152, height: 576 }, { width: 1152, height: 576 })).toBe(true);
    expect(clipFitsScreenSize({ width: 1800, height: 900 }, { width: 1152, height: 576 })).toBe(true);
    expect(clipFitsScreenSize({ width: 864, height: 432 }, { width: 1152, height: 576 })).toBe(false);
    expect(clipFitsScreenSize({ width: 1600, height: 900 }, { width: 1152, height: 576 })).toBe(false);
  });
});

describe('readMp4SizeFromBuffer', () => {
  function concat(...parts: Uint8Array[]) {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  }

  function box(type: string, payload: Uint8Array) {
    const header = new Uint8Array(8);
    const view = new DataView(header.buffer);
    view.setUint32(0, 8 + payload.length);
    header[4] = type.charCodeAt(0);
    header[5] = type.charCodeAt(1);
    header[6] = type.charCodeAt(2);
    header[7] = type.charCodeAt(3);
    return concat(header, payload);
  }

  function tkhd(width: number, height: number) {
    const payload = new Uint8Array(84);
    const view = new DataView(payload.buffer);
    view.setUint32(12, 1);
    view.setUint32(76, Math.round(width * 65536));
    view.setUint32(80, Math.round(height * 65536));
    return box('tkhd', payload);
  }

  it('reads video track size from moov/trak/tkhd', () => {
    const mp4 = concat(
      box('ftyp', new Uint8Array([0x69, 0x73, 0x6f, 0x6d])),
      box('moov', box('trak', tkhd(1152, 576)))
    );
    expect(readMp4SizeFromBuffer(mp4.buffer)).toEqual({ width: 1152, height: 576 });
  });

  it('ignores zero-size audio tracks and prefers the largest video track', () => {
    const mp4 = box(
      'moov',
      concat(box('trak', tkhd(0, 0)), box('trak', tkhd(1920, 1080)), box('trak', tkhd(640, 360)))
    );
    expect(readMp4SizeFromBuffer(mp4.buffer)).toEqual({ width: 1920, height: 1080 });
  });

  it('finds moov after padding (mdat-first files)', () => {
    const padding = new Uint8Array(64);
    const mp4 = concat(padding, box('moov', box('trak', tkhd(448, 672))));
    expect(readMp4SizeFromBuffer(mp4.buffer)).toEqual({ width: 448, height: 672 });
  });

  it('readFileResolution uses the container parser for mp4', async () => {
    const mp4 = concat(
      box('ftyp', new Uint8Array([0x69, 0x73, 0x6f, 0x6d])),
      box('moov', box('trak', tkhd(1152, 576)))
    );
    const file = new File([mp4], 'clip.mp4', { type: 'video/mp4' });
    const result = await readFileResolution(file);
    expect(result.width).toBe(1152);
    expect(result.height).toBe(576);
    expect(result.key).toBe('1152x576');
    expect(result.error).toBeUndefined();
  });
});
