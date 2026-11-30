import { describe, expect, it } from 'vitest';
import { clipScreensHeadline, formatUpdatedAgo, groupClipScreens, latestClipTime, type ClipScreenItem } from '@/lib/clip-screen-groups';
import type { ScreenClipAlert } from '@/lib/screen-clip-alert';

const alert = (code: ScreenClipAlert['code']): ScreenClipAlert => ({
  code,
  label: code,
  title: code,
  kind: code === 'sent' ? 'ok' : 'alert',
});

const item = (key: string, hasClip: boolean, a: ScreenClipAlert | null): ClipScreenItem => ({
  key,
  label: key,
  resolution: '1152 × 576',
  hasClip,
  clipName: hasClip ? 'ST.mp4' : null,
  alert: a,
});

describe('groupClipScreens', () => {
  it('PNG test atvejis: 2 be klipo, 5 išjungti, 4 rodo', () => {
    const items = [
      item('Kalvarijų', false, alert('no-clip')),
      item('Urmas', false, alert('no-clip')),
      ...['Panorama', 'Laisvės', 'Narbuto', 'Compensa', 'Senukai'].map((n) => item(n, true, alert('off'))),
      ...['A', 'B', 'C', 'D'].map((n) => item(n, true, alert('sent'))),
    ];
    const g = groupClipScreens(items);
    expect([g.noClip.length, g.off.length, g.notDelivered.length, g.ok.length]).toEqual([2, 5, 0, 4]);
    expect(clipScreensHeadline(g)).toBe('4 iš 11 ekranų rodo klipą');
  });

  it('išjungtas ekranas be klipo lieka „be klipo“ grupėje', () => {
    const g = groupClipScreens([item('X', false, alert('off'))]);
    expect(g.noClip).toHaveLength(1);
    expect(g.off).toHaveLength(0);
  });

  it('kol Live nesiųstas — „turi klipą“', () => {
    const g = groupClipScreens([item('A', true, null), item('B', false, null)]);
    expect(clipScreensHeadline(g)).toBe('1 iš 2 ekranų turi klipą');
  });

  it('nenuėjęs klipas atskiroje grupėje', () => {
    const g = groupClipScreens([item('A', true, alert('not-delivered'))]);
    expect(g.notDelivered).toHaveLength(1);
    expect(clipScreensHeadline(g)).toBe('0 iš 1 ekrano rodo klipą');
  });
});

describe('formatUpdatedAgo', () => {
  it('ką tik / min. / val.', () => {
    expect(formatUpdatedAgo(0, 30_000)).toBe('ką tik');
    expect(formatUpdatedAgo(0, 3 * 60_000)).toBe('prieš 3 min.');
    expect(formatUpdatedAgo(0, 125 * 60_000)).toBe('prieš 2 val.');
    expect(formatUpdatedAgo(0, 3 * 24 * 60 * 60_000)).toBe('prieš 3 d.');
  });
});

describe('latestClipTime', () => {
  it('ima naujausią: failo pakeitimą, įkėlimą arba sukūrimą', () => {
    const t = latestClipTime([
      { createdAt: '2026-11-24T10:00:00Z' },
      { uploadedAt: '2026-11-24T12:00:00Z', createdAt: '2026-11-20T00:00:00Z' },
      { fileChange: { at: '2026-11-24T11:00:00Z' } },
    ]);
    expect(t).toBe(Date.parse('2026-11-24T12:00:00Z'));
  });
  it('be klipų — null', () => {
    expect(latestClipTime([])).toBeNull();
  });
});
