import { describe, expect, it } from 'vitest';
import { fillMissingClipFacts, type OrderClipRecord } from '@/lib/order-clips';
import type { CloudClipRecord } from '@/lib/play-cloud-client';

const local = {
  id: 'c1',
  orderId: '5534',
  filename: 'ST_1152x576_11.25.mp4',
  mimeType: 'video/mp4',
  width: null,
  height: null,
  resolutionKey: null,
  resolutionLabel: null,
  uploadKind: 'video',
  createdAt: '2026-11-24T10:00:00.000Z',
  metaUpdatedAt: '2026-11-24T12:00:00.000Z',
} as unknown as OrderClipRecord;

const cloud = {
  id: 'c1',
  orderId: '5534',
  filename: 'ST_1152x576_11.25.mp4',
  mimeType: 'video/mp4',
  width: 1152,
  height: 576,
  resolutionKey: '1152x576',
  resolutionLabel: '1152 × 576',
  serverPath: '/media/ST_1152x576_11.25.mp4',
  storagePath: 'orders/5534/c1',
  metaUpdatedAt: '2026-11-24T11:00:00.000Z',
} as unknown as CloudClipRecord;

describe('fillMissingClipFacts', () => {
  it('užpildo tuščią rezoliuciją ir serverio kelią iš debesies, net kai vietinė data naujesnė', () => {
    const next = fillMissingClipFacts(local, cloud);
    expect(next.width).toBe(1152);
    expect(next.height).toBe(576);
    expect(next.resolutionKey).toBe('1152x576');
    expect(next.serverPath).toBe('/media/ST_1152x576_11.25.mp4');
    expect(next.cloudPath).toBe('orders/5534/c1');
  });

  it('neperrašo jau žinomos vietinės rezoliucijos', () => {
    const known = { ...local, width: 3040, height: 240, resolutionKey: '3040x240' } as OrderClipRecord;
    const next = fillMissingClipFacts(known, cloud);
    expect(next.width).toBe(3040);
    expect(next.resolutionKey).toBe('3040x240');
  });

  it('be debesies įrašo grąžina tą patį objektą', () => {
    expect(fillMissingClipFacts(local, undefined)).toBe(local);
  });
});

describe('fillMissingClipFacts: serverio matavimas', () => {
  it('serverio išmatuota rezoliucija pakeičia kitokią vietinę', () => {
    const local2 = { ...local, width: 1150, height: 576, resolutionKey: '1150x576', resolutionLabel: '1150 × 576' } as OrderClipRecord;
    const next = fillMissingClipFacts(local2, { ...cloud, serverMeasuredAt: '2026-11-24T11:00:00.000Z' } as CloudClipRecord);
    expect(next.width).toBe(1152);
    expect(next.resolutionLabel).toBe('1152 × 576');
  });
});
