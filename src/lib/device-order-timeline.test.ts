import { describe, expect, it } from 'vitest';
import {
  buildDeviceOrderTimeline,
  buildDeviceOrderTimelineExcelRows,
  deviceOrderTimelineExportFilename,
  formatTimelineTimestamp,
} from '@/lib/device-order-timeline';
import { orderClipMediaId } from '@/lib/post-campaign-report';

describe('formatTimelineTimestamp', () => {
  it('formats ISO in Europe/Vilnius as YYYY-MM-DD HH:mm:ss', () => {
    const formatted = formatTimelineTimestamp('2026-07-28T08:52:05.000Z');
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });
});

describe('buildDeviceOrderTimeline', () => {
  const orderId = 'order-1';
  const clipA = {
    id: 'c1',
    filename: 'banner.mp4',
    createdAt: '2026-07-28T08:52:05.000Z',
  };
  const clipB = {
    id: 'c2',
    filename: 'other.mp4',
    createdAt: '2026-07-28T08:53:00.000Z',
    displayScreenNames: ['Kitas'],
  };

  it('lists every play appearance when events log exists', () => {
    const mediaIdA = orderClipMediaId(orderId, clipA.id);
    const events = buildDeviceOrderTimeline({
      screenName: 'Panorama',
      campaign: {
        id: orderId,
        client: 'Acme',
        published: true,
        publishedAt: '2026-07-28T08:55:00.000Z',
        screens: ['Panorama'],
        media: [{ id: mediaIdA, path: '/media/banner.mp4' }],
      },
      clips: [clipA, clipB],
      screenPlays: {
        total: 3,
        byDay: { '2026-07-28': 3 },
        byMedia: { [mediaIdA]: 3 },
        byMediaFirstPlayAt: {
          [mediaIdA]: '2026-07-28T09:01:03.000Z',
        },
        firstPlayAt: '2026-07-28T09:01:03.000Z',
        lastPlayAt: '2026-07-28T10:00:00.000Z',
        events: [
          { at: '2026-07-28T09:01:03.000Z', mediaId: mediaIdA },
          { at: '2026-07-28T09:15:00.000Z', mediaId: mediaIdA },
          { at: '2026-07-28T10:00:00.000Z', mediaId: mediaIdA },
        ],
      },
    });

    expect(events.map((e) => e.kind)).toEqual([
      'upload',
      'publish',
      'play',
      'play',
      'play',
    ]);
    expect(events.filter((e) => e.kind === 'play')).toHaveLength(3);
    expect(events[2].detail).toBe('banner.mp4');
    expect(events.some((e) => e.detail === 'other.mp4')).toBe(false);
  });

  it('does not attach a cleared clip to every screen', () => {
    const events = buildDeviceOrderTimeline({
      screenName: 'Panorama',
      campaign: { id: orderId, published: false },
      clips: [
        {
          id: 'c3',
          filename: 'tuscias.mp4',
          createdAt: '2026-07-28T08:52:05.000Z',
          displayScreensManual: true,
        },
      ],
    });
    expect(events.some((event) => event.detail === 'tuscias.mp4')).toBe(false);
  });

  it('falls back to last_play when events and firstPlayAt missing', () => {
    const events = buildDeviceOrderTimeline({
      screenName: 'Panorama',
      campaign: {
        id: orderId,
        published: false,
      },
      screenPlays: {
        total: 1,
        byDay: {},
        lastPlayAt: '2026-07-28T12:00:00.000Z',
      },
    });
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe('last_play');
  });

  it('builds excel rows with header', () => {
    const rows = buildDeviceOrderTimelineExcelRows({
      events: [
        {
          id: '1',
          at: '2026-07-28T09:01:03.000Z',
          kind: 'play',
          label: 'Pasirodė',
          detail: 'banner.mp4',
        },
      ],
      screenName: 'Panorama',
      deviceCode: 'PIK-1',
      campaignId: orderId,
      client: 'Acme',
    });
    expect(rows[0]).toEqual([
      'Laikas',
      'Įvykis',
      'Detalė',
      'Ekranas',
      'Device',
      'Order ID',
      'Klientas',
    ]);
    expect(rows).toHaveLength(2);
    expect(
      deviceOrderTimelineExportFilename({
        screenName: 'Panorama',
        deviceCode: 'PIK-1',
        campaignId: orderId,
        client: 'Acme Co',
      })
    ).toMatch(/^Isklotine_Panorama_PIK-1_Acme/);
  });
});
