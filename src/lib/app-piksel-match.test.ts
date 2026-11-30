import { describe, expect, it } from 'vitest';
import {
  buildAppOrderKeyIndex,
  collectAppCampaignNames,
  extractAppOrderKeys,
  buildPikselScreenIdSet,
  isOrderCampaignEnded,
  matchOrderToAppCampaigns,
  orderAppKey,
  orderHasPikselOwnedScreens,
  shouldAlertMissingAppUpload,
} from '@/lib/app-piksel-match';

describe('app-piksel-match', () => {
  it('builds U-/V- keys from the order', () => {
    expect(orderAppKey({ invoice_id: '5487' })).toBe('U-5487');
    expect(orderAppKey({ invoice_id: 4282, viaduct: true })).toBe('V-4282');
  });

  it('extracts keys from campaign titles', () => {
    expect(extractAppOrderKeys('Owoxx / UAB Capital Realty - U-5487')).toEqual(['U-5487']);
    expect(extractAppOrderKeys('BYD U-4282 - Vidukai')).toEqual(['U-4282']);
    expect(extractAppOrderKeys('BYD U 4282 - Vidukai')).toEqual(['U-4282']);
    expect(extractAppOrderKeys('Viadukas V 1201')).toEqual(['V-1201']);
  });

  it('reads names from several API payload shapes', () => {
    expect(collectAppCampaignNames(['U-5487', 'Žalgiris'])).toEqual(['U-5487', 'Žalgiris']);
    expect(collectAppCampaignNames({ names: [{ name: 'Client - U-1001' }] })).toEqual([
      'Client - U-1001',
    ]);
    expect(
      collectAppCampaignNames([{ campaignName: '- / Unideco - U-5502', order: 1788871224 }])
    ).toEqual(['- / Unideco - U-5502']);
  });

  it('marks an order uploaded only when the key is present', () => {
    const names = ['Owoxx / UAB Capital Realty - U-5487', 'Žalgiris'];
    const index = buildAppOrderKeyIndex(names);
    expect(matchOrderToAppCampaigns({ invoice_id: '5487' }, names, index).status).toBe(
      'uploaded'
    );
    expect(matchOrderToAppCampaigns({ invoice_id: '9999' }, names, index).status).toBe(
      'missing'
    );
    const byd = ['BYD U 4282 - Vidukai'];
    expect(
      matchOrderToAppCampaigns({ invoice_id: '4282', viaduct: true }, byd).status
    ).toBe('uploaded');
    expect(matchOrderToAppCampaigns({ invoice_id: '4282' }, ['BYD 4282 - Vidukai']).status).toBe(
      'uploaded'
    );
    expect(buildAppOrderKeyIndex(['BYD U 4282 - Vidukai']).has('4282')).toBe(true);
  });

  it('alerts when media is received but the campaign is missing and start is close', () => {
    expect(
      shouldAlertMissingAppUpload(
        {
          approved: true,
          media_received: true,
          from: '2026-09-09',
          to: '2026-09-20',
        },
        'missing',
        new Date(2026, 8, 8)
      )
    ).toBe(true);
    expect(
      shouldAlertMissingAppUpload(
        {
          approved: true,
          media_received: true,
          from: '2026-10-01',
          to: '2026-10-10',
        },
        'missing',
        new Date(2026, 8, 8)
      )
    ).toBe(false);
    expect(
      shouldAlertMissingAppUpload(
        {
          approved: true,
          media_received: true,
          from: '2026-09-01',
          to: '2026-09-20',
        },
        'missing',
        new Date(2026, 8, 8)
      )
    ).toBe(true);
    expect(
      shouldAlertMissingAppUpload(
        {
          approved: true,
          media_received: true,
          from: '2026-09-01',
          to: '2026-09-20',
        },
        'uploaded',
        new Date(2026, 8, 8)
      )
    ).toBe(false);
    expect(
      shouldAlertMissingAppUpload(
        {
          approved: true,
          media_received: true,
          from: '2026-09-09',
          to: '2026-09-20',
        },
        'not_applicable',
        new Date(2026, 8, 8)
      )
    ).toBe(false);
    expect(
      shouldAlertMissingAppUpload(
        {
          approved: true,
          media_received: true,
          from: '2026-08-01',
          to: '2026-08-31',
        },
        'missing',
        new Date(2026, 8, 8)
      )
    ).toBe(false);
    expect(isOrderCampaignEnded({ to: '2026-09-07' }, new Date(2026, 8, 8))).toBe(true);
    expect(isOrderCampaignEnded({ to: '2026-09-08' }, new Date(2026, 8, 8))).toBe(false);
  });

  it('requires at least one Piksel-owned screen', () => {
    expect(
      orderHasPikselOwnedScreens({
        details: {
          plan: {
            screenRows: [
              { owner: 'Owexx' },
              { owner: 'Piksel' },
            ],
          },
        },
      })
    ).toBe(true);
    expect(
      orderHasPikselOwnedScreens({
        details: { plan: { screenRows: [{ owner: 'Owexx' }, { owner: 'Biciulis' }] } },
      })
    ).toBe(false);
    expect(orderHasPikselOwnedScreens({ details: { plan: { screenNames: ['Panorama'] } } })).toBe(
      true
    );
    expect(orderHasPikselOwnedScreens({ details: { plan: { screenRows: [] } } })).toBe(false);

    const pikselIds = buildPikselScreenIdSet(
      [
        { id: 'compensa', partner: 'piksel-id' },
        { id: 'owexx-1', partner: 'owexx-id' },
      ],
      [
        { id: 'piksel-id', name: 'Piksel', slug: 'piksel' },
        { id: 'owexx-id', name: 'Owexx', slug: 'owexx' },
      ]
    );
    expect(pikselIds.has('compensa')).toBe(true);
    expect(pikselIds.has('owexx-1')).toBe(false);
    expect(orderHasPikselOwnedScreens({ screens: ['compensa'] }, pikselIds)).toBe(true);
    expect(orderHasPikselOwnedScreens({ screens: ['owexx-1'] }, pikselIds)).toBe(false);
    expect(
      orderHasPikselOwnedScreens({ screens: ['owexx-1', 'compensa'] }, pikselIds)
    ).toBe(true);
  });
});
