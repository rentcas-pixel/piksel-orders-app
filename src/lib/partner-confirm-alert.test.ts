import { describe, expect, it } from 'vitest';
import {
  alertsByOrderId,
  clipsConfirmedByOrderId,
  daysUntilBroadcastStart,
  isPartnerConfirmAlertWindow,
  mediaStartAlertLabel,
  orderPartnerClipsConfirmed,
  partnerClipConfirmClearsMediaAlert,
  shouldAlertMissingMedia,
  unconfirmedPartnerNames,
} from '@/lib/partner-confirm-alert';

const now = new Date(2026, 7, 25);

describe('daysUntilBroadcastStart', () => {
  it('counts calendar days in local time', () => {
    expect(daysUntilBroadcastStart('2026-08-26', now)).toBe(1);
    expect(daysUntilBroadcastStart('2026-08-25', now)).toBe(0);
    expect(daysUntilBroadcastStart('2026-08-24', now)).toBe(-1);
    expect(daysUntilBroadcastStart('2026-09-04', now)).toBe(10);
  });
});

describe('mediaStartAlertLabel', () => {
  it('names today, tomorrow, a later day, and an already started campaign', () => {
    expect(mediaStartAlertLabel('2026-08-25', now)).toBe('startas šiandien');
    expect(mediaStartAlertLabel('2026-08-26', now)).toBe('startas rytoj');
    expect(mediaStartAlertLabel('2026-08-27', now)).toBe('startas po 2 d.');
    expect(mediaStartAlertLabel('2026-08-22', now)).toBe('startas jau prasidėjo');
  });
});

describe('shouldAlertMissingMedia', () => {
  it('alerts when media is missing and start is 2 days away, today, or already past', () => {
    expect(shouldAlertMissingMedia({ mediaMissing: true, from: '2026-08-27' }, now)).toBe(true);
    expect(shouldAlertMissingMedia({ mediaMissing: true, from: '2026-08-25' }, now)).toBe(true);
    expect(shouldAlertMissingMedia({ mediaMissing: true, from: '2026-08-22' }, now)).toBe(true);
  });

  it('stays quiet when media is in or start is still 3 days away', () => {
    expect(shouldAlertMissingMedia({ mediaMissing: false, from: '2026-08-25' }, now)).toBe(false);
    expect(shouldAlertMissingMedia({ mediaMissing: true, from: '2026-08-28' }, now)).toBe(false);
    expect(shouldAlertMissingMedia({ mediaMissing: true, from: '' }, now)).toBe(false);
  });
});

describe('isPartnerConfirmAlertWindow', () => {
  it('opens at 1 day left, today, and overdue', () => {
    expect(isPartnerConfirmAlertWindow(1)).toBe(true);
    expect(isPartnerConfirmAlertWindow(0)).toBe(true);
    expect(isPartnerConfirmAlertWindow(-2)).toBe(true);
    expect(isPartnerConfirmAlertWindow(2)).toBe(false);
    expect(isPartnerConfirmAlertWindow(null)).toBe(false);
  });
});

describe('unconfirmedPartnerNames', () => {
  it('skips Piksel and confirmed partners', () => {
    expect(
      unconfirmedPartnerNames([
        {
          order_id: '1',
          partner_id: 'p',
          partner_name: 'Piksel',
          confirmed_at: null,
        },
        {
          order_id: '1',
          partner_id: 'o',
          partner_name: 'Owexx',
          confirmed_at: null,
        },
        {
          order_id: '1',
          partner_id: 'g',
          partner_name: 'Gijota',
          confirmed_at: '2026-08-25T10:00:00.000Z',
        },
      ])
    ).toEqual(['Owexx']);
  });

  it('treats a partner as confirmed if any stage is confirmed', () => {
    expect(
      unconfirmedPartnerNames([
        {
          order_id: '1',
          partner_id: 'o',
          partner_name: 'Owexx',
          confirmed_at: null,
        },
        {
          order_id: '1',
          partner_id: 'o',
          partner_name: 'Owexx',
          confirmed_at: '2026-08-25T10:00:00.000Z',
        },
      ])
    ).toEqual([]);
  });
});

describe('orderPartnerClipsConfirmed', () => {
  it('is true only when every partner confirmed the clip stage', () => {
    expect(
      orderPartnerClipsConfirmed([
        {
          order_id: '1',
          partner_id: 'o',
          partner_name: 'Owexx',
          stage: 'plan',
          confirmed_at: '2026-11-23T09:46:53.000Z',
        },
        {
          order_id: '1',
          partner_id: 'o',
          partner_name: 'Owexx',
          stage: 'clips',
          confirmed_at: '2026-11-23T09:46:53.000Z',
        },
      ])
    ).toBe(true);
  });

  it('stays false when the clip stage was sent but not confirmed', () => {
    expect(
      orderPartnerClipsConfirmed([
        {
          order_id: '1',
          partner_id: 'o',
          partner_name: 'Owexx',
          stage: 'clips',
          confirmed_at: null,
        },
      ])
    ).toBe(false);
  });

  it('stays false when another partner has not confirmed the clip', () => {
    expect(
      orderPartnerClipsConfirmed([
        {
          order_id: '1',
          partner_id: 'o',
          partner_name: 'Owexx',
          stage: 'clips',
          confirmed_at: '2026-11-23T09:46:53.000Z',
        },
        {
          order_id: '1',
          partner_id: 'g',
          partner_name: 'Gijota',
          stage: 'clips',
          confirmed_at: null,
        },
      ])
    ).toBe(false);
  });
});

describe('clipsConfirmedByOrderId', () => {
  it('marks only orders whose partners confirmed clips', () => {
    expect(
      clipsConfirmedByOrderId([
        {
          order_id: 'a',
          partner_id: 'o',
          partner_name: 'Owexx',
          stage: 'clips',
          confirmed_at: '2026-11-23T09:46:53.000Z',
        },
        {
          order_id: 'b',
          partner_id: 'o',
          partner_name: 'Owexx',
          stage: 'clips',
          confirmed_at: null,
        },
      ])
    ).toEqual({ a: true });
  });
});

describe('partnerClipConfirmClearsMediaAlert', () => {
  it('clears the alert for a partner-only order with a confirmed clip', () => {
    expect(
      partnerClipConfirmClearsMediaAlert({
        clipsConfirmed: true,
        hasPikselScreens: false,
      })
    ).toBe(true);
  });

  it('keeps the alert when a Piksel screen still needs the clip', () => {
    expect(
      partnerClipConfirmClearsMediaAlert({
        clipsConfirmed: true,
        hasPikselScreens: true,
      })
    ).toBe(false);
    expect(
      partnerClipConfirmClearsMediaAlert({
        clipsConfirmed: false,
        hasPikselScreens: false,
      })
    ).toBe(false);
  });
});

describe('alertsByOrderId', () => {
  it('groups names per order', () => {
    expect(
      alertsByOrderId([
        {
          order_id: 'a',
          partner_id: 'o',
          partner_name: 'Owexx',
          confirmed_at: null,
        },
        {
          order_id: 'b',
          partner_id: 'g',
          partner_name: 'Gijota',
          confirmed_at: null,
        },
      ])
    ).toEqual({ a: ['Owexx'], b: ['Gijota'] });
  });
});
