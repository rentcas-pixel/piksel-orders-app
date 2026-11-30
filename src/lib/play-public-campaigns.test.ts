import { describe, expect, it } from 'vitest';
import {
  mergeOrderWithPlayCampaign,
  orderPatchFromPlayCampaign,
  playCampaignKindForOrderId,
  applyPlayPublicCampaignLock,
  resolvePlayPublicCampaignLock,
} from '@/lib/play-public-campaigns';
import type { Order } from '@/types';

const campaign = {
  token: 'abc12345tokenxx',
  orderId: 'test-1',
  kind: 'test' as const,
  status: 'awaiting_approval',
  locked: false,
  updatedAt: '2026-09-20T10:00:00.000Z',
  campaign: {
    date_from: '2026-09-20',
    date_to: '2026-09-26',
    clip_duration_seconds: 10,
    intensity: 'Medi',
    final_price: 484.22,
    volume_discount: 80,
    period_discount: 1,
  },
  screens: [
    {
      screen_id: 'scr1',
      clip_price: 191.41,
      calculation_snapshot: { name: 'Laisvės kelias', city: 'Vilnius' },
    },
  ],
};

describe('play public campaigns', () => {
  it('marks test- ids as test, others as live', () => {
    expect(playCampaignKindForOrderId('test-123')).toBe('test');
    expect(playCampaignKindForOrderId('abc123xyz')).toBe('live');
  });

  it('builds an order patch from a client-saved campaign', () => {
    const patch = orderPatchFromPlayCampaign(campaign);
    expect(patch.from).toBe('2026-09-20');
    expect(patch.to).toBe('2026-09-26');
    expect(patch.screens).toEqual(['scr1']);
    expect(patch.final_price).toBe(484.22);
    expect(patch.details?.publicToken).toBe('abc12345tokenxx');
    expect(patch.details?.plan?.screenRows?.[0]?.name).toBe('Laisvės kelias');
  });

  it('locks and unlocks a public campaign without wiping the plan', () => {
    const locked = applyPlayPublicCampaignLock(campaign, true);
    expect(locked.locked).toBe(true);
    expect(locked.status).toBe('approved');
    expect(locked.campaign).toEqual(campaign.campaign);
    const unlocked = applyPlayPublicCampaignLock(locked, false);
    expect(unlocked.locked).toBe(false);
    expect(unlocked.status).toBe('awaiting_approval');
    expect(resolvePlayPublicCampaignLock(campaign, true).locked).toBe(true);
    expect(resolvePlayPublicCampaignLock(locked, false).locked).toBe(false);
  });

  it('keeps test clips/live metadata when merging client edits', () => {
    const order: Order = {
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
        live: { status: 'live', publishedAt: '2026-09-01T00:00:00.000Z' },
      },
    };
    const merged = mergeOrderWithPlayCampaign(order, campaign);
    expect(merged.final_price).toBe(484.22);
    expect(merged.details?.isTest).toBe(true);
    expect(merged.details?.live?.status).toBe('live');
    expect(merged.client).toBe('Testas');
  });
});
