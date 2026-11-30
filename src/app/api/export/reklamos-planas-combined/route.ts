import { NextResponse } from 'next/server';
import { buildReklamosPlanasXlsxBuffer } from '@/lib/export-reklamos-planas';
import {
  asciiDownloadFilename,
  contentDispositionAttachment,
} from '@/lib/reklamos-planas-data';
import type { CampaignOrderInput, CampaignScreen } from '@/lib/campaign-calculator';
import { withPayloadScreens } from '@/lib/play-cloud-export';
import { loadActivePlayScreenCatalog } from '@/lib/play-catalog-store';

export const maxDuration = 60;
export const runtime = 'nodejs';

type CalculatorExportScreen = {
  id?: string;
  catalogId?: string;
  name?: string;
  city?: string;
  type?: string;
  dimensions?: string;
  resolution?: string;
  link?: string;
  ots?: number;
  viaduct?: boolean;
  owner?: string;
  partner?: string;
  priority?: number;
  price?: Record<string, number>;
  priceByAvgViewsPerDay?: Record<string, number>;
  net?: number;
  active?: boolean;
  from?: string;
  to?: string;
  days?: number;
};

type CalculatorExportBody = {
  client?: string;
  agency?: string;
  campaignNo?: string;
  from?: string;
  to?: string;
  clipDuration?: number;
  /** Skaičiuoklė: 7 dienos × 17 val. */
  grid?: boolean[][] | number[];
  selectedScreenIds?: string[];
  /** 0–1 frakcija arba 0–100 procentai */
  volumeDiscount?: number;
  periodDiscount?: number;
  /** Galutinė suma po apimties/laikotarpio */
  total?: number;
  /** Suma po ekranų nuolaidų (prieš apimtį/laikotarpį) */
  finalPrice?: number;
  /** Kampanijos ekrano nuolaida % (default 80) */
  discount?: number;
  viaduct?: boolean;
  viaductFrequency?: number;
  screens?: CalculatorExportScreen[];
  /** Kampanijos bangos (split) — po Excel sheet’ą */
  waves?: Array<{ from?: string; to?: string }>;
  billingPeriods?: Array<{
    from?: string;
    to?: string;
    active_from?: string;
    active_to?: string;
  }>;
};

function normalizePercent(value: unknown): number | undefined {
  if (typeof value !== 'number' || Number.isNaN(value)) return undefined;
  if (value > 0 && value <= 1) return Math.round(value * 1000) / 10;
  return value;
}

function flattenCalculatorGrid(grid: boolean[][] | number[] | undefined): number[] {
  const size = 17 * 7;
  const flat = new Array(size).fill(0);
  if (!grid) return flat;

  if (Array.isArray(grid) && typeof grid[0] === 'number') {
    const source = grid as number[];
    for (let i = 0; i < Math.min(size, source.length); i += 1) {
      flat[i] = source[i] ? 1 : 0;
    }
    return flat;
  }

  if (!Array.isArray(grid) || !Array.isArray(grid[0])) return flat;
  const days = grid as boolean[][];
  for (let day = 0; day < 7; day += 1) {
    const dayRow = days[day] || [];
    for (let hour = 0; hour < 17; hour += 1) {
      flat[day * 17 + hour] = dayRow[hour] ? 1 : 0;
    }
  }
  return flat;
}

function invoiceIdFromCampaignNo(campaignNo: string): string {
  const raw = String(campaignNo || '0').trim();
  return raw.replace(/^[A-Z]-/i, '') || '0';
}

function mapPayloadScreen(screen: CalculatorExportScreen): CampaignScreen | null {
  const id = String(screen.catalogId || screen.id || '').trim();
  if (!id) return null;
  return {
    id,
    name: screen.name || 'Nežinomas',
    city: screen.city,
    type: screen.type,
    parameters: screen.dimensions,
    resolution: screen.resolution,
    link: screen.link,
    ots: Number(screen.ots) || 0,
    viaduct: Boolean(screen.viaduct),
    partner: screen.partner || screen.owner,
    priority: typeof screen.priority === 'number' ? screen.priority : undefined,
    price: screen.price || screen.priceByAvgViewsPerDay || {},
  };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as CalculatorExportBody;
    const from = String(body.from || '').trim();
    const to = String(body.to || '').trim();
    if (!from || !to) {
      return NextResponse.json(
        { error: 'Trūksta kampanijos datos (from/to).' },
        { status: 400 }
      );
    }

    const selectedFromBody = Array.isArray(body.selectedScreenIds)
      ? body.selectedScreenIds.map(String).filter(Boolean)
      : [];
    const payloadScreens = Array.isArray(body.screens) ? body.screens : [];
    const requestedIds = selectedFromBody.length
      ? selectedFromBody
      : payloadScreens
          .filter((screen) => screen.active !== false)
          .map((screen) => String(screen.catalogId || screen.id || ''))
          .filter(Boolean);
    if (!requestedIds.length) {
      return NextResponse.json(
        { error: 'Pasirinkite bent vieną ekraną.' },
        { status: 400 }
      );
    }

    const viaduct = Boolean(body.viaduct);
    const catalog = await loadActivePlayScreenCatalog();
    const extras = payloadScreens
      .map((screen) => mapPayloadScreen(screen))
      .filter((screen): screen is NonNullable<typeof screen> => Boolean(screen));
    const screens = withPayloadScreens(catalog, extras);
    if (!screens.length) {
      return NextResponse.json(
        { error: 'Nepavyko gauti play ekranų katalogo.' },
        { status: 502 }
      );
    }

    const detailsScreenPrices: Record<string, number> = {};
    const detailsScreenPeriods: Record<
      string,
      { from?: string; to?: string; days?: number }
    > = {};
    for (const payloadScreen of payloadScreens) {
      const id = String(payloadScreen.catalogId || payloadScreen.id || '');
      if (!id) continue;
      if (payloadScreen.active === false) continue;
      if (typeof payloadScreen.net === 'number') {
        detailsScreenPrices[id] = payloadScreen.net;
      }
      const from = String(payloadScreen.from || '').trim();
      const to = String(payloadScreen.to || '').trim();
      if (from && to) {
        detailsScreenPeriods[id] = {
          from,
          to,
          days:
            typeof payloadScreen.days === 'number' && payloadScreen.days > 0
              ? payloadScreen.days
              : undefined,
        };
      }
    }

    const volumeDiscount = normalizePercent(body.volumeDiscount);
    const periodDiscount = normalizePercent(body.periodDiscount);
    const invoiceId = invoiceIdFromCampaignNo(String(body.campaignNo || ''));

    const order: CampaignOrderInput = {
      id: `calc-${invoiceId}`,
      client: String(body.client || 'Kampanija').trim() || 'Kampanija',
      agency: String(body.agency || '—').trim() || '—',
      invoice_id: invoiceId,
      viaduct,
      from,
      to,
      screens: requestedIds,
      grid: flattenCalculatorGrid(body.grid),
      clip_duration: Number(body.clipDuration) || 10,
      viaduct_frequency: Number(body.viaductFrequency) > 0 ? Number(body.viaductFrequency) : 1,
      discount:
        typeof body.discount === 'number' && body.discount > 0
          ? body.discount
          : 80,
      details_amount_discount: volumeDiscount,
      details_period_discount: periodDiscount,
      details_screen_prices: Object.keys(detailsScreenPrices).length
        ? detailsScreenPrices
        : undefined,
      details_screen_periods: Object.keys(detailsScreenPeriods).length
        ? detailsScreenPeriods
        : undefined,
      details_final_price:
        typeof body.finalPrice === 'number' ? body.finalPrice : undefined,
      details_total: typeof body.total === 'number' ? body.total : undefined,
    };

    const rawWaves = Array.isArray(body.waves)
      ? body.waves
      : Array.isArray(body.billingPeriods)
        ? body.billingPeriods
        : [];
    const waves = rawWaves
      .map((wave) => {
        const row = wave as {
          from?: string;
          to?: string;
          active_from?: string;
          active_to?: string;
        };
        return {
          from: String(row.from || row.active_from || '').trim(),
          to: String(row.to || row.active_to || '').trim(),
        };
      })
      .filter((wave) => wave.from && wave.to && wave.from <= wave.to);

    const { buffer, filename } = await buildReklamosPlanasXlsxBuffer({
      order,
      partnerId: null,
      screens,
      bundles: [],
      waves: waves.length ? waves : undefined,
    });

    const downloadName = asciiDownloadFilename(filename);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': contentDispositionAttachment(downloadName),
        'Cache-Control': 'no-store',
        'X-Export-Filename': downloadName,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Nepavyko sugeneruoti Excel failo';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
