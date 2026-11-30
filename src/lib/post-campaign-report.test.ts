import { describe, expect, it } from 'vitest';
import type { CampaignScreen } from '@/lib/campaign-calculator';
import {
  buildMediaLabelsFromClips,
  buildPikselPostCampaignReportRows,
  isPikselCampaignScreen,
  mergeCampaignPlays,
  orderClipMediaId,
  preferredScreenForSharedLiveName,
  resolveCampaignScreenIds,
} from '@/lib/post-campaign-report';
import { flattenCampaignGrid } from '@/lib/reklamos-planas-grid';
import { toCampaignOrderInput } from '@/lib/reklamos-planas-data';

function makeScreen(overrides: Partial<CampaignScreen> & { id: string; name: string }): CampaignScreen {
  return {
    ots: 1,
    price: { '1': 10 },
    ...overrides,
  };
}

describe('flattenCampaignGrid', () => {
  it('flattens day×hour boolean grid used by test orders', () => {
    const days = Array.from({ length: 7 }, () => Array(17).fill(true));
    const flat = flattenCampaignGrid(days);
    expect(flat).toHaveLength(119);
    expect(flat.every((v) => v === 1)).toBe(true);
  });
});

describe('preferredScreenForSharedLiveName', () => {
  const viaduct = makeScreen({
    id: '641rcg36nnq3i9x',
    name: 'Ateities',
    partner: 'Owexx',
    viaduct: true,
  });
  const piksel = makeScreen({
    id: 'lt01042ateities',
    name: 'Ateities',
    partner: 'Piksel',
    viaduct: false,
  });

  it('keeps Piksel 1152 Ateities, not the Owexx viaduct', () => {
    expect(preferredScreenForSharedLiveName([viaduct, piksel]).id).toBe(
      'lt01042ateities'
    );
  });
});

describe('isPikselCampaignScreen', () => {
  it('treats screens without partner as Piksel', () => {
    expect(isPikselCampaignScreen(makeScreen({ id: 'a', name: 'A' }))).toBe(true);
  });

  it('treats partner screens as non-Piksel', () => {
    expect(
      isPikselCampaignScreen(makeScreen({ id: 'c', name: 'C', partner: 'partner-1' }))
    ).toBe(false);
  });
});

describe('resolveCampaignScreenIds', () => {
  const catalog = [
    makeScreen({ id: '0n331qw8r35uiek', name: 'Panorama', city: 'Vilnius' }),
  ];

  it('resolves Panorama from plan screenNames when screens[] is empty', () => {
    const ids = resolveCampaignScreenIds(
      {
        screens: [],
        details: { plan: { screenNames: ['Panorama'] } },
      },
      catalog
    );
    expect(ids).toEqual(['0n331qw8r35uiek']);
  });

  it('does not add every connected player screen', () => {
    const ids = resolveCampaignScreenIds(
      {
        screens: ['0n331qw8r35uiek'],
        details: { plan: { screenNames: ['Panorama'] } },
      },
      [
        ...catalog,
        makeScreen({ id: 'lt01042ateities', name: 'Ateities', city: 'Vilnius' }),
      ]
    );
    expect(ids).toEqual(['0n331qw8r35uiek']);
  });
});

describe('buildPikselPostCampaignReportRows', () => {
  const screens = [
    makeScreen({ id: '0n331qw8r35uiek', name: 'Panorama', city: 'Vilnius', ots: 107 }),
  ];

  it('computes planned ~3570 from flattened grid + live plays', () => {
    const days = Array.from({ length: 7 }, () => Array(17).fill(true));
    const campaignOrder = toCampaignOrderInput({
      id: 'test-1784699114362',
      client: 'Reklaminis laikrodis',
      agency: 'X',
      invoice_id: '1784699114362',
      viaduct: false,
      from: '2026-07-22',
      to: '2026-07-28',
      screens: ['0n331qw8r35uiek'],
      grid: days,
      clip_duration: 10,
      discount: 80,
      details: {
        isTest: true,
        plan: {
          screenNames: ['Panorama'],
          screenRows: [
            { name: 'Panorama', catalogId: '0n331qw8r35uiek', impressions: 3570 },
          ],
          grid: days,
        },
        live: { screenNames: ['Panorama'] },
      },
    });

    const rows = buildPikselPostCampaignReportRows({
      order: {
        ...campaignOrder,
        details: {
          plan: {
            screenNames: ['Panorama'],
            screenRows: [
              { name: 'Panorama', catalogId: '0n331qw8r35uiek', impressions: 3570 },
            ],
          },
          live: { screenNames: ['Panorama'] },
        },
      },
      screens,
      bundles: [],
      livePlays: {
        campaignId: 'test-1784699114362',
        liveScreens: ['panorama'],
        screens: {
          panorama: { total: 42, byDay: { '2026-07-24': 42 } },
        },
      },
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Panorama');
    expect(rows[0].source).toBe('live');
    expect(rows[0].shownViews).toBe(42);
    expect(rows[0].plannedViews).toBe(3570);
  });

  it('attaches clip rows from live byMedia + mediaLabels', () => {
    const orderId = 'test-multi-clip';
    const clipA = 'clipA1';
    const clipB = 'clipB2';
    const mediaA = orderClipMediaId(orderId, clipA);
    const mediaB = orderClipMediaId(orderId, clipB);
    const mediaLabels = buildMediaLabelsFromClips(orderId, [
      { id: clipA, filename: 'banner-a.jpg' },
      { id: clipB, filename: 'banner-b.mp4' },
    ]);
    const days = Array.from({ length: 7 }, () => Array(17).fill(true));
    const campaignOrder = toCampaignOrderInput({
      id: orderId,
      client: 'X',
      agency: 'Y',
      invoice_id: '1',
      viaduct: false,
      from: '2026-07-22',
      to: '2026-07-28',
      screens: ['0n331qw8r35uiek'],
      grid: days,
      clip_duration: 10,
      discount: 0,
      details: {
        isTest: true,
        plan: {
          screenNames: ['Panorama'],
          screenRows: [
            { name: 'Panorama', catalogId: '0n331qw8r35uiek', impressions: 100 },
          ],
          grid: days,
        },
        live: { screenNames: ['Panorama'] },
      },
    });

    const rows = buildPikselPostCampaignReportRows({
      order: {
        ...campaignOrder,
        details: {
          plan: {
            screenNames: ['Panorama'],
            screenRows: [
              { name: 'Panorama', catalogId: '0n331qw8r35uiek', impressions: 100 },
            ],
          },
          live: { screenNames: ['Panorama'] },
        },
      },
      screens,
      bundles: [],
      mediaLabels,
      livePlays: {
        campaignId: orderId,
        liveScreens: ['panorama'],
        screens: {
          panorama: {
            total: 100,
            byDay: { '2026-07-24': 100 },
            byMedia: { [mediaA]: 60, [mediaB]: 40 },
          },
        },
      },
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].shownViews).toBe(100);
    expect(rows[0].clips).toEqual([
      { mediaId: mediaA, name: 'banner-a.jpg', shownViews: 60 },
      { mediaId: mediaB, name: 'banner-b.mp4', shownViews: 40 },
    ]);
  });

  it('does not duplicate Ateities when catalog has Piksel LED and Owexx viaduct', () => {
    const ateitiesScreens = [
      makeScreen({
        id: '641rcg36nnq3i9x',
        name: 'Ateities',
        city: 'Vilnius',
        partner: 'Owexx',
        viaduct: true,
        ots: 81,
      }),
      makeScreen({
        id: 'lt01042ateities',
        name: 'Ateities',
        city: 'Vilnius',
        partner: 'Piksel',
        viaduct: false,
        ots: 106,
      }),
    ];
    const days = Array.from({ length: 7 }, () => Array(17).fill(true));
    const campaignOrder = toCampaignOrderInput({
      id: 'test-mama-jazz',
      client: 'Mama Jazz',
      agency: 'Rėminius',
      invoice_id: '1',
      viaduct: false,
      from: '2026-10-30',
      to: '2026-12-13',
      screens: ['641rcg36nnq3i9x', 'lt01042ateities'],
      grid: days,
      clip_duration: 10,
      discount: 0,
      details: {
        isTest: true,
        plan: {
          screenNames: ['Ateities', 'Ateities'],
          screenRows: [
            { name: 'Ateities', catalogId: '641rcg36nnq3i9x', impressions: 45930 },
            { name: 'Ateities', catalogId: 'lt01042ateities', impressions: 45930 },
          ],
          grid: days,
        },
        live: { screenNames: ['Ateities'] },
      },
    });

    const rows = buildPikselPostCampaignReportRows({
      order: {
        ...campaignOrder,
        details: {
          plan: {
            screenNames: ['Ateities', 'Ateities'],
            screenRows: [
              { name: 'Ateities', catalogId: '641rcg36nnq3i9x', impressions: 45930 },
              { name: 'Ateities', catalogId: 'lt01042ateities', impressions: 45930 },
            ],
          },
          live: { screenNames: ['Ateities'] },
        },
      },
      screens: ateitiesScreens,
      bundles: [],
      livePlays: {
        campaignId: 'test-mama-jazz',
        liveScreens: ['ateities'],
        screens: {
          ateities: { total: 2, byDay: { '2026-10-30': 2 } },
        },
      },
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].screenId).toBe('lt01042ateities');
    expect(rows[0].source).toBe('live');
    expect(rows[0].shownViews).toBe(2);
  });

  it('shows only plan screens and sums barter slice plays', () => {
    const planScreens = [
      makeScreen({ id: '59x21n5ytqz55l9', name: 'Justiniškės', city: 'Vilnius', partner: 'Piksel' }),
      makeScreen({ id: '9e9d2oezptn5ld7', name: 'Mada', city: 'Vilnius', partner: 'Piksel' }),
      makeScreen({ id: 'lt01041riomerio', name: 'Riomerio', city: 'Vilnius', partner: 'Piksel' }),
      makeScreen({ id: 'lt01042ateities', name: 'Ateities', city: 'Vilnius', partner: 'Piksel' }),
    ];
    const plays = mergeCampaignPlays('test-1793632762180', [
      {
        campaignId: 'test-1793632762180',
        liveScreens: ['ateities', 'justiniškės', 'mada', 'riomerio'],
        screens: {},
      },
      {
        campaignId: 'barter_test-1793632762180_justiniskes_2026-11-02',
        liveScreens: ['ateities', 'justiniškės', 'mada', 'riomerio'],
        screens: { 'justiniškės': { total: 132, byDay: { '2026-11-02': 132 } } },
      },
      {
        campaignId: 'barter_test-1793632762180_mada_2026-11-02',
        liveScreens: ['ateities', 'justiniškės', 'mada', 'riomerio'],
        screens: { mada: { total: 141, byDay: { '2026-11-02': 141 } } },
      },
    ]);
    const rows = buildPikselPostCampaignReportRows({
      order: {
        id: 'test-1793632762180',
        client: 'Sargiunas',
        agency: 'Rmms',
        invoice_id: '1793632762180',
        viaduct: false,
        from: '2026-11-02',
        to: '2026-11-02',
        screens: ['59x21n5ytqz55l9', '9e9d2oezptn5ld7', 'lt01041riomerio'],
        grid: [],
        clip_duration: 10,
        viaduct_frequency: 1,
        discount: 0,
        details: {
          plan: {
            screenNames: ['Justiniškės', 'Mada', 'Riomerio'],
            screenRows: [
              { name: 'Justiniškės', catalogId: '59x21n5ytqz55l9', impressions: 0 },
              { name: 'Mada', catalogId: '9e9d2oezptn5ld7', impressions: 0 },
              { name: 'Riomerio', catalogId: 'lt01041riomerio', impressions: 0 },
            ],
          },
          barterScreens: [
            { id: '59x21n5ytqz55l9', name: 'Justiniškės' },
            { id: '9e9d2oezptn5ld7', name: 'Mada' },
            { id: 'lt01041riomerio', name: 'Riomerio' },
          ],
        },
      },
      screens: planScreens,
      bundles: [],
      livePlays: plays,
    });

    expect(rows.map((row) => row.name)).toEqual(['Justiniškės', 'Mada', 'Riomerio']);
    expect(rows.map((row) => row.shownViews)).toEqual([132, 141, 0]);
    expect(rows[0].source).toBe('live');
    expect(rows[2].source).toBe('estimated');
    expect(plays.screens['justiniškės'].total).toBe(132);
    expect(plays.screens.mada.total).toBe(141);
  });
});
