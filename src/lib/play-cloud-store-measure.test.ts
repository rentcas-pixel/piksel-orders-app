import { describe, expect, it } from 'vitest';
import {
  clipNeedsServerMeasure,
  clipNeedsServerPathCheck,
  expectedPlayerMedia,
  mergeCloudClipFacts,
  type CloudClipMeta,
} from '@/lib/play-cloud-store';

const base: CloudClipMeta = {
  id: 'c1',
  orderId: '5534',
  filename: 'ST_1152x576_11.25.mp4',
  mimeType: 'video/mp4',
  storagePath: '5534/c1',
};

describe('mergeCloudClipFacts', () => {
  it('naršyklė su tuščia rezoliucija neištrina serverio išmatuotos', () => {
    const existing = { ...base, width: 1152, height: 576, resolutionKey: '1152x576', resolutionLabel: '1152 × 576', serverMeasuredAt: '2026-11-24T10:00:00Z', serverPath: '/media/x.mp4' };
    const merged = mergeCloudClipFacts({ ...base, width: null, height: null, displayFrom: '2026-11-25' }, existing);
    expect(merged.width).toBe(1152);
    expect(merged.resolutionKey).toBe('1152x576');
    expect(merged.serverPath).toBe('/media/x.mp4');
    expect(merged.serverMeasuredAt).toBe('2026-11-24T10:00:00Z');
    expect(merged.displayFrom).toBe('2026-11-25');
  });

  it('serverio matavimas laimi prieš kitokį naršyklės', () => {
    const existing = { ...base, width: 1152, height: 576, resolutionKey: '1152x576', serverMeasuredAt: '2026-11-24T10:00:00Z' };
    const merged = mergeCloudClipFacts({ ...base, width: 1150, height: 576, resolutionKey: '1150x576' }, existing);
    expect(merged.width).toBe(1152);
    expect(merged.resolutionKey).toBe('1152x576');
  });

  it('be esamo įrašo grąžina naują', () => {
    expect(mergeCloudClipFacts(base, null)).toBe(base);
  });
});

describe('clipNeedsServerMeasure', () => {
  const now = Date.parse('2026-11-24T12:00:00Z');
  it('dar nematuotas klipas — matuojam (net jei naršyklė jau išmatavo)', () => {
    expect(clipNeedsServerMeasure({ ...base, width: 1152, height: 576 }, now)).toBe(true);
  });
  it('jau išmatuotas serveryje — ne', () => {
    expect(clipNeedsServerMeasure({ ...base, serverMeasuredAt: '2026-11-24T10:00:00Z' }, now)).toBe(false);
  });
  it('ką tik nepavykęs — nekartojam iki 10 min', () => {
    expect(clipNeedsServerMeasure({ ...base, serverMeasureFailedAt: '2026-11-24T11:55:00Z' }, now)).toBe(false);
    expect(clipNeedsServerMeasure({ ...base, serverMeasureFailedAt: '2026-11-24T11:40:00Z' }, now)).toBe(true);
  });
});

describe('expectedPlayerMedia', () => {
  it('tas pats vardas, kurį sukuria „Įkelti“ player.piksel.lt', () => {
    expect(
      expectedPlayerMedia({ orderId: '5534', id: 'clip-1732-ab12cd', filename: 'ST_1152×576_11.25.mp4' })
    ).toEqual({
      mediaId: '5534-clip-1732-ab12cd',
      path: '/media/5534-clip-1732-ab12cd-ST_1152-576_11-25.mp4',
    });
  });
});

describe('clipNeedsServerPathCheck', () => {
  const now = Date.parse('2026-11-24T12:00:00Z');
  it('be serverio kelio — tikrinam', () => {
    expect(clipNeedsServerPathCheck(base, now)).toBe(true);
  });
  it('su serverio keliu — ne', () => {
    expect(clipNeedsServerPathCheck({ ...base, serverPath: '/media/x.mp4' }, now)).toBe(false);
  });
  it('ką tik nerastas — kartojam tik po 10 min', () => {
    expect(clipNeedsServerPathCheck({ ...base, serverPathCheckedAt: '2026-11-24T11:58:00Z' }, now)).toBe(false);
  });
});
