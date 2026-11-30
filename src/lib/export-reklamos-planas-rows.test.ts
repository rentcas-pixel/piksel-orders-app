import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import XLSX from 'xlsx-js-style';
import type { CampaignOrderInput, CampaignScreen } from '@/lib/campaign-calculator';
import { buildReklamosPlanasXlsxBuffer } from '@/lib/export-reklamos-planas';

function screens(count: number): CampaignScreen[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `s${index}`,
    name: `Ekranas ${index}`,
    city: 'Vilnius',
    ots: 1,
    priority: count - index,
    price: { '0': 1 },
  }));
}

function order(ids: string[]): CampaignOrderInput {
  const grid = new Array(17 * 7).fill(0);
  grid[0] = 1;
  return {
    id: 'o1',
    client: 'Test',
    agency: 'Test',
    invoice_id: 1,
    viaduct: false,
    from: '2026-10-23',
    to: '2026-10-29',
    screens: ids,
    grid,
    clip_duration: 10,
    viaduct_frequency: 1,
    discount: 0,
  };
}

function cellStyleId(sheetXml: string, address: string) {
  const match = sheetXml.match(new RegExp(`<c r="${address}"[^>]*\\bs="(\\d+)"`));
  return match?.[1] ?? null;
}

function borderIdForStyle(stylesXml: string, styleId: string) {
  const xfs = stylesXml.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] ?? '';
  const xf = [...xfs.matchAll(/<xf\b[^>]*borderId="(\d+)"[^>]*\/>|<xf\b[^>]*>/g)];
  const tag = xf[Number(styleId)]?.[0] ?? '';
  return tag.match(/borderId="(\d+)"/)?.[1] ?? null;
}

describe('reklamos planas excel rows', () => {
  it('keeps borders on screens added past the old 48-screen footer', async () => {
    const list = screens(52);
    const { buffer } = await buildReklamosPlanasXlsxBuffer({
      order: order([list[0].id]),
      partnerId: null,
      screens: list,
      bundles: [],
    });
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const zip = await JSZip.loadAsync(buffer);
    const sheetXml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    const stylesXml = await zip.file('xl/styles.xml')!.async('string');
    const borderOf = (address: string) =>
      borderIdForStyle(stylesXml, cellStyleId(sheetXml, address) ?? '');

    // 49-as ekranas prasideda 106 eilutėje: 10 + 48×2.
    expect(sheet['C106']?.v).toBe('Ekranas 48');
    expect(sheet['C112']?.v).toBe('Ekranas 51');
    expect(sheet['T114']?.v).toBe('Viso:');
    expect(borderOf('B106')).toBe(borderOf('B10'));
    expect(borderOf('B112')).toBe(borderOf('B10'));
    expect(borderOf('U106')).toBe(borderOf('U12'));
    expect(cellStyleId(sheetXml, 'B200')).toBeNull();
    expect(sheetXml).toContain('showGridLines="0"');
    expect((sheetXml.match(/<c /g) || []).length).toBeLessThan(4000);
  });

  it('keeps price, totals and final price as formulas when prices are saved', async () => {
    const list = screens(2).map((screen, index) => ({
      ...screen,
      partner: index === 0 ? 'Owexx' : 'Piksel',
    }));
    const priced = {
      ...order([list[0].id]),
      discount: 80,
      details_screen_prices: { s0: 12.5 },
      details_final_price: 1,
      details_total: 1,
      details_amount_discount: 5,
      details_period_discount: 1,
    };
    const { buffer } = await buildReklamosPlanasXlsxBuffer({
      order: priced,
      partnerId: 'Owexx',
      screens: list,
      bundles: [],
    });
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];

    expect(sheet.AB10?.f).toBe('Z10*(1-AA10)');
    expect(sheet.AB10?.v).toBe(12.5);
    expect(sheet.AB12?.f).toBeUndefined();
    expect(sheet.AB14?.f).toBe('SUM(AB10:AB13)');
    expect(sheet.U14?.f).toBe('SUM(U10:U13)');
    expect(sheet.X14?.f).toBe('AVERAGE(X10:X13)');
    expect(sheet.AB20?.f).toBe('AB14*(1-AB16-AB18)');
    expect(sheet.AB16?.v).toBeCloseTo(0.05);
    expect(sheet.AB18?.v).toBeCloseTo(0.01);
    expect(sheet.AB20?.v).toBeCloseTo(12.5 * (1 - 0.05 - 0.01));
  });

  it('writes one sheet per active wave for an owner and for the combined plan', async () => {
    const list = screens(2).map((screen, index) => ({
      ...screen,
      partner: index === 0 ? 'Gijota' : 'Piksel',
    }));
    const priced = {
      ...order([list[0].id, list[1].id]),
      from: '2025-11-02',
      to: '2025-11-29',
    };
    const waves = [
      { from: '2025-11-02', to: '2025-11-15' },
      { from: '2025-11-23', to: '2025-11-29' },
    ];
    const owner = await buildReklamosPlanasXlsxBuffer({
      order: priced,
      partnerId: 'Gijota',
      partnerName: 'Gijota',
      screens: list,
      bundles: [],
      waves,
    });
    const combined = await buildReklamosPlanasXlsxBuffer({
      order: priced,
      partnerId: null,
      screens: list,
      bundles: [],
      waves,
    });
    const sheetNames = ['2025-11-02 - 2025-11-15', '2025-11-23 - 2025-11-29'];
    for (const buffer of [owner.buffer, combined.buffer]) {
      const workbook = XLSX.read(buffer, { type: 'array' });
      expect(workbook.SheetNames).toEqual(sheetNames);
      const first = workbook.Sheets[sheetNames[0]];
      const row = Object.keys(first).find(
        (key) => /^C\d+$/.test(key) && first[key]?.v === 'Ekranas 0'
      );
      expect(row).toBeTruthy();
      expect(first[`H${row!.slice(1)}`]?.v).toBe('2025-11-02');
      expect(first[`I${row!.slice(1)}`]?.v).toBe('2025-11-15');
    }

    const plain = await buildReklamosPlanasXlsxBuffer({
      order: priced,
      partnerId: 'Gijota',
      partnerName: 'Gijota',
      screens: list,
      bundles: [],
    });
    expect(XLSX.read(plain.buffer, { type: 'array' }).SheetNames).toEqual([
      '2025-11-02 - 2025-11-29',
    ]);
  });
});
