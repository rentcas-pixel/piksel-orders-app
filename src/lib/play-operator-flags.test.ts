import { describe, expect, it } from 'vitest';
import type { Order } from '@/types';
import {
  currentOperatorMonth,
  formatOperatorPeriod,
  formatOperatorPrice,
  operatorApprovedFlag,
  operatorMediaFlag,
  operatorScreensFlag,
  playOrderSkipsLiveAlert,
  resolveOperatorScreensFlag,
  shouldAlertApprovedMediaWithoutLive,
  shiftOperatorMonth,
} from '@/lib/play-operator-flags';

describe('play-operator-flags', () => {
  it('marks approval as yes/no', () => {
    expect(operatorApprovedFlag(true)).toBe('yes');
    expect(operatorApprovedFlag(false)).toBe('no');
  });

  it('hides media until the campaign is approved', () => {
    expect(
      operatorMediaFlag({ approved: false, media_received: false })
    ).toBe('empty');
    expect(
      operatorMediaFlag({ approved: true, media_received: true })
    ).toBe('yes');
    expect(
      operatorMediaFlag({ approved: true, media_received: false })
    ).toBe('no');
  });

  it('alerts when media coverage is partial', () => {
    expect(
      operatorMediaFlag(
        { approved: true, media_received: false },
        { ok: 2, total: 4 }
      )
    ).toBe('alert');
  });

  it('alerts next to the name when approved media is in but live is off', () => {
    expect(
      shouldAlertApprovedMediaWithoutLive({
        approved: true,
        live: false,
        media: 'alert',
      })
    ).toBe(true);
    expect(
      shouldAlertApprovedMediaWithoutLive({
        approved: true,
        live: false,
        media: 'yes',
      })
    ).toBe(true);
    expect(
      shouldAlertApprovedMediaWithoutLive({
        approved: true,
        live: true,
        media: 'yes',
      })
    ).toBe(false);
    expect(
      shouldAlertApprovedMediaWithoutLive({
        approved: true,
        live: false,
        media: 'no',
      })
    ).toBe(false);
    expect(
      shouldAlertApprovedMediaWithoutLive({
        approved: false,
        live: false,
        media: 'alert',
      })
    ).toBe(false);
  });

  it('alerts screens only when media is ready but not live', () => {
    expect(
      operatorScreensFlag({ approved: false, live: false, media: 'empty' })
    ).toBe('empty');
    expect(
      operatorScreensFlag({ approved: true, live: true, media: 'yes' })
    ).toBe('yes');
    expect(
      operatorScreensFlag({ approved: true, live: false, media: 'yes' })
    ).toBe('alert');
    expect(
      operatorScreensFlag({ approved: true, live: false, media: 'no' })
    ).toBe('empty');
  });

  it('does not ask to press Live when media is marked for other owners', () => {
    const order = {
      id: 'test-1',
      client: 'Kiti',
      agency: '',
      invoice_id: '1',
      approved: true,
      viaduct: false,
      from: '2026-11-01',
      to: '2026-11-10',
      media_received: true,
      invoice_issued: false,
      final_price: 0,
      invoice_sent: false,
      updated: '2026-11-01',
      screens: ['ext'],
      details: {
        plan: {
          screenRows: [{ name: 'Utena', catalogId: 'ext', owner: 'Utena' }],
        },
      },
    } as Order;
    expect(playOrderSkipsLiveAlert(order)).toBe(true);
    expect(resolveOperatorScreensFlag(order, 'yes')).toBe('yes');
  });

  it('formats period and price like the operator table', () => {
    expect(formatOperatorPeriod('2026-09-07', '2026-09-20')).toBe('09.07 – 09.20');
    const price = formatOperatorPrice(1045.98).replace(/\s/g, ' ');
    expect(price).toContain('1');
    expect(price).toContain('045,98');
    expect(price).toContain('€');
  });

  it('shifts calendar months', () => {
    expect(shiftOperatorMonth('09', '2026', 1)).toEqual({ month: '10', year: '2026' });
    expect(shiftOperatorMonth('01', '2026', -1)).toEqual({ month: '12', year: '2025' });
    expect(currentOperatorMonth().year).toMatch(/^\d{4}$/);
  });
});
