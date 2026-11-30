import { describe, expect, it } from 'vitest';
import XLSX from 'xlsx-js-style';
import type { CampaignOrderInput, CampaignScreen } from '@/lib/campaign-calculator';
import { buildReklamosPlanasXlsxBuffer } from '@/lib/export-reklamos-planas';
import {
  playCloudOrderForExport,
  playExportPartnersFromPlan,
  withPayloadScreens,
} from '@/lib/play-cloud-export';
import { loadPlayScreenCatalog } from '@/lib/play-screen-catalog';

describe('play export partners', () => {
  it('counts catalog owners, including screens PocketBase does not have', () => {
    const partners = playExportPartnersFromPlan(
      ['lt01042ateities', 'g690tqd81g8j50v', 'lt01039zirmunai'],
      [
        { catalogId: 'lt01042ateities', owner: 'Piksel' },
        { catalogId: 'lt01041riomerio', owner: 'Piksel' },
        { catalogId: 'g690tqd81g8j50v', owner: 'Owexx' },
        { catalogId: 'lt01039zirmunai', owner: 'Piksel' },
      ],
      [
        { id: 'lt01042ateities', owner: 'Piksel' },
        { id: 'lt01041riomerio', owner: 'Piksel' },
        { id: 'g690tqd81g8j50v', owner: 'Owexx' },
        { id: 'lt01039zirmunai', owner: 'Owexx' },
      ]
    );
    expect(partners).toEqual([
      { id: 'Owexx', name: 'Owexx', slug: 'owexx', screenCount: 2 },
      { id: 'Piksel', name: 'Piksel', slug: 'piksel', screenCount: 2 },
    ]);
  });
});

describe('play cloud excel source', () => {
  it('uses play line prices and keeps the final total', () => {
    const order = playCloudOrderForExport({
      id: 'test-1',
      details: {
        finalPrice: 1045.98,
        total: 1045.98,
        screenPrices: { lt01042ateities: 0.0763 },
        plan: {
          screenRows: [
            { catalogId: 'lt01042ateities', net: 544.78 },
            { catalogId: 'lt01041riomerio', net: 544.78 },
          ],
        },
      },
    });
    const details = order.details as {
      screenPrices: Record<string, number>;
      finalPrice: number;
      total: number;
    };
    expect(details.screenPrices.lt01042ateities).toBe(544.78);
    expect(details.finalPrice).toBeCloseTo(1089.56);
    expect(details.total).toBe(1045.98);
  });

  it('keeps play catalog ids and does not replace them', () => {
    const catalog: CampaignScreen[] = [
      { id: 'lt01042ateities', name: 'Ateities', city: 'Vilnius', ots: 106, price: {} },
      { id: '0n331qw8r35uiek', name: 'Panorama', city: 'Vilnius', ots: 107, price: {} },
    ];
    const extras: CampaignScreen[] = [
      { id: 'lt01041riomerio', name: 'Riomerio', city: 'Vilnius', ots: 106, price: {} },
      { id: 'lt01042ateities', name: 'Kitas', city: 'Vilnius', ots: 1, price: {} },
    ];
    const merged = withPayloadScreens(catalog, extras);
    expect(merged.map((screen) => screen.id)).toEqual([
      'lt01042ateities',
      '0n331qw8r35uiek',
      'lt01041riomerio',
    ]);
    expect(merged[0].name).toBe('Ateities');
  });

  it('writes play catalog prices for the selected screens', async () => {
    const catalog = await loadPlayScreenCatalog();
    const selected = [
      'lt01042ateities',
      'lt01041riomerio',
      'lt01039zirmunai',
      'lt01038savanoriu',
      '0n331qw8r35uiek',
    ];
    const prices: Record<string, number> = {
      lt01042ateities: 230.73,
      lt01041riomerio: 230.73,
      lt01039zirmunai: 230.73,
      lt01038savanoriu: 230.73,
      '0n331qw8r35uiek': 410.5,
    };
    const grid = new Array(17 * 7).fill(0);
    grid[0] = 1;
    const order: CampaignOrderInput = {
      id: 'calc-1',
      client: 'Eurokos',
      agency: 'DDB',
      invoice_id: '1',
      viaduct: false,
      from: '2026-11-27',
      to: '2026-12-06',
      screens: selected,
      grid,
      clip_duration: 10,
      viaduct_frequency: 1,
      discount: 80,
      details_screen_prices: prices,
    };
    const { buffer } = await buildReklamosPlanasXlsxBuffer({
      order,
      partnerId: null,
      screens: catalog,
      bundles: [],
    });
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const nets = (name: string) => {
      const values: unknown[] = [];
      for (const key of Object.keys(sheet)) {
        if (!/^C\d+$/.test(key) || sheet[key]?.v !== name) continue;
        values.push(sheet[`AB${key.slice(1)}`]?.v);
      }
      return values;
    };

    expect(nets('Ateities')).toEqual([230.73]);
    const ateitiesRow = Object.keys(sheet).find(
      (key) => /^C\d+$/.test(key) && sheet[key]?.v === 'Ateities'
    );
    const row = ateitiesRow?.slice(1);
    expect(sheet[`AB${row}`]?.f).toBe(`Z${row}*(1-AA${row})`);
    expect(nets('Riomerio')).toEqual([230.73]);
    expect(nets('Žirmūnai')).toEqual([230.73]);
    expect(nets('Savanorių žiedas')).toEqual([230.73]);
    expect(nets('Panorama')).toEqual([410.5]);
    const link = (name: string) => {
      for (const key of Object.keys(sheet)) {
        if (/^C\d+$/.test(key) && sheet[key]?.v === name) return sheet[key]?.l?.Target;
      }
      return undefined;
    };
    expect(link('Ateities')).toBe('https://www.piksel.lt/ekranai/ateities-gatve');
    expect(link('Riomerio')).toBe('https://www.piksel.lt/ekranai/riomerio');
    expect(link('Žirmūnai')).toBe('https://www.piksel.lt/ekranai/zirmunai');
    expect(link('Savanorių žiedas')).toBe('https://www.piksel.lt/ekranai/savanoriu-ziedas');
    expect(catalog.some((screen) => screen.id === '641rcg36nnq3i9x' && screen.viaduct)).toBe(
      true
    );
  });
});
