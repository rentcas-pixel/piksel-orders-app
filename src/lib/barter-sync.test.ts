import { describe, expect, it } from 'vitest';
import { applyBarterPlan } from '@/lib/barter-sync';
import type { PlayerCampaign } from '@/lib/player-devices';
import type { Order } from '@/types';

function barter(id: string, live: boolean): Order {
  return {
    id,
    client: 'Biluva',
    agency: '',
    invoice_id: id,
    approved: true,
    viaduct: false,
    from: '2026-11-03',
    to: '2026-11-03',
    media_received: true,
    final_price: 0,
    invoice_sent: false,
    updated: '2026-11-03',
    details: {
      isTest: true,
      barter: true,
      barterScreens: [{ id: 'ateities', name: 'Ateities' }],
      live: { status: live ? 'live' : 'idle' },
    },
  };
}

const media = [{ id: 'clip-1', path: '/clips/a.mp4', kind: 'video', screenNames: ['Ateities'] }];

describe('applyBarterPlan', () => {
  it('sends a missing slice once and does not send it again after the player has it', async () => {
    const sent: string[] = [];
    let campaigns: PlayerCampaign[] = [];
    const result = await applyBarterPlan({
      orders: [barter('test-1', true)],
      campaigns,
      screens: [{ screenName: 'Ateities' }],
      mediaFor: async () => media,
      publish: async (slice) => {
        sent.push(slice.id);
        campaigns = [
          {
            id: slice.id,
            from: slice.from,
            to: slice.to,
            screens: [slice.screen],
            grid: slice.grid,
            published: true,
          },
        ];
      },
      unpublish: async () => {
        throw new Error('neturėjo nuimti');
      },
      reload: async () => campaigns,
    });

    expect(sent).toHaveLength(1);
    expect(result.updates[0]?.placements).toHaveLength(1);
    expect(result.notice).toBe('');
  });

  it('removes a barter slice that no longer fits and retries a publish the player did not keep', async () => {
    const removed: string[] = [];
    const sent: string[] = [];
    const orphan: PlayerCampaign = {
      id: 'barter_test-old_ateities-1_2026-11-01',
      from: '2026-11-01',
      to: '2026-11-01',
      screens: ['Ateities'],
      published: true,
    };
    const result = await applyBarterPlan({
      orders: [barter('test-1', true)],
      campaigns: [orphan],
      screens: [{ screenName: 'Ateities' }],
      mediaFor: async () => media,
      publish: async (slice) => {
        sent.push(slice.id);
        if (sent.length > 1) throw new Error('grotuvas nepriėmė');
      },
      unpublish: async (id) => {
        removed.push(id);
      },
      reload: async () => [orphan],
    });

    expect(removed).toEqual(['barter_test-old_ateities-1_2026-11-01']);
    expect(sent).toHaveLength(2);
    expect(result.notice).toContain('nepriėmė');
  });

  it('leaves an existing slice in place when the clip is not on the player yet', async () => {
    const removed: string[] = [];
    const order = barter('test-1', true);
    await applyBarterPlan({
      orders: [order],
      campaigns: [
        {
          id: 'barter_test-1_ateities-1_2026-11-03',
          screens: ['Ateities'],
          published: true,
        },
      ],
      screens: [{ screenName: 'Ateities' }],
      mediaFor: async () => [],
      publish: async () => {
        throw new Error('neturėjo siųsti');
      },
      unpublish: async (id) => {
        removed.push(id);
      },
      reload: async () => [],
    });
    expect(removed).toEqual([]);
  });
});
