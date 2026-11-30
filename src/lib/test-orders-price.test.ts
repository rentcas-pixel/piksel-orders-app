import { describe, expect, it } from 'vitest';
import { mergeOrderWithPlayCampaign } from '@/lib/play-public-campaigns';
import { normalizeTestOrder, type TestOrder } from '@/lib/test-orders';

const stale: TestOrder = {
  id: 'test-1',
  client: 'Testas',
  agency: 'Media House',
  invoice_id: '1',
  approved: false,
  viaduct: false,
  from: '2026-01-01',
  to: '2026-01-07',
  media_received: false,
  final_price: 10,
  invoice_sent: false,
  updated: '2026-01-01T00:00:00.000Z',
  details: {
    isTest: true,
    total: 10,
    finalPrice: 10,
    plan: { total: 10, screenNames: ['Senasis'] },
  },
};

describe('test order CRM price', () => {
  it('uses the newer plan total instead of a stale final_price', () => {
    const normalized = normalizeTestOrder({
      ...stale,
      details: { ...stale.details, total: 484.22, plan: { total: 484.22 } },
    });
    expect(normalized.final_price).toBe(484.22);
    expect(normalized.details?.total).toBe(484.22);
    expect(normalized.details?.finalPrice).toBe(484.22);
  });

  it('takes the client-saved campaign sum into the CRM order', () => {
    const merged = normalizeTestOrder(
      mergeOrderWithPlayCampaign(stale, {
        token: 'abc12345tokenxx',
        orderId: 'test-1',
        kind: 'test',
        status: 'awaiting_approval',
        locked: false,
        updatedAt: '2026-09-20T10:00:00.000Z',
        campaign: {
          date_from: '2026-09-20',
          date_to: '2026-09-26',
          final_price: 484.22,
        },
        screens: [
          {
            screen_id: 'scr1',
            calculation_snapshot: { name: 'Laisvės kelias' },
          },
        ],
      }) as TestOrder
    );
    expect(merged.final_price).toBe(484.22);
    expect(merged.details?.plan?.screenNames).toEqual(['Laisvės kelias']);
  });
});
