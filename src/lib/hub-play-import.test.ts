import { describe, expect, it } from 'vitest';
import { flattenCampaignGrid } from '@/lib/reklamos-planas-grid';
import {
  hubOrderToPlayTestOrder,
  isHubImportedOrder,
  playHubImportId,
} from '@/lib/hub-play-import';

const mediGrid = Array.from({ length: 119 }, (_, index) => (index % 2 ? 0 : 1));

describe('hub play import', () => {
  it('builds a Play test order with Hub layout and origin', () => {
    const order = hubOrderToPlayTestOrder(
      {
        id: '3zze4235z8373or',
        client: 'UAB SAUNA CITY',
        agency: '-',
        invoice_id: '5354',
        approved: true,
        viaduct: false,
        from: '2026-10-28 00:00:00.000Z',
        to: '2026-11-24 00:00:00.000Z',
        media_received: true,
        final_price: 1213.77,
        screens: ['9e9d2oezptn5ld7', '59x21n5ytqz55l9', 'qj7fbnsq4528au3'],
        grid: mediGrid,
        clip_duration: 10,
        details: {
          discount: 80,
          total: 1213.77312,
          amountDiscount: 2,
          periodDiscount: 4,
          screenPrices: { '9e9d2oezptn5ld7': 645.62 },
        },
      },
      [
        {
          id: '9e9d2oezptn5ld7',
          name: 'Mada',
          city: 'Vilnius',
          type: 'Video',
          resolution: '1152 x 576',
          owner: 'Piksel',
        },
        {
          id: '59x21n5ytqz55l9',
          name: 'Justiniškės',
          city: 'Vilnius',
          type: 'Video',
          resolution: '1152 x 576',
          owner: 'Piksel',
        },
        {
          id: 'qj7fbnsq4528au3',
          name: 'Pilaitė',
          city: 'Vilnius',
          type: 'Statinis',
          resolution: '1152 x 576',
          owner: 'Owexx',
        },
      ]
    );

    expect(order.id).toBe('test-hub-5354');
    expect(playHubImportId('5354')).toBe('test-hub-5354');
    expect(isHubImportedOrder(order)).toBe(true);
    expect(order.details.origin).toBe('hub');
    expect(order.details.hubOrderId).toBe('3zze4235z8373or');
    expect(order.agency).toBe('');
    expect(order.from).toBe('2026-10-28');
    expect(order.to).toBe('2026-11-24');
    expect(order.media_received).toBe(false);
    expect(order.intensity).toBe('Medi');
    expect(order.screens).toEqual(['9e9d2oezptn5ld7', '59x21n5ytqz55l9', 'qj7fbnsq4528au3']);
    expect(order.details.plan?.screenNames).toEqual(['Mada', 'Justiniškės', 'Pilaitė']);
    expect(order.details.plan?.screenRows?.map((row) => row.owner)).toEqual([
      'Piksel',
      'Piksel',
      'Owexx',
    ]);
    expect(flattenCampaignGrid(order.grid)).toEqual(mediGrid);
  });
});
