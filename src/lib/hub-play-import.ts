import {
  CAMPAIGN_INTENSITY_INDIVIDUAL,
  CAMPAIGN_INTENSITY_LABELS,
  resolveCampaignIntensityIndex,
} from '@/lib/campaign-intensity';
import { flattenCampaignGrid, unflattenCampaignGrid } from '@/lib/reklamos-planas-grid';
import { roundOrderPrice } from '@/lib/order-price';
import type { TestOrder } from '@/lib/test-orders';
import type { Order } from '@/types';

export type HubImportScreen = {
  id: string;
  name: string;
  city?: string;
  type?: string;
  resolution?: string;
  owner?: string;
};

function dateOnly(value: unknown): string {
  return String(value || '').slice(0, 10);
}

function blankAgency(value: unknown): string {
  const text = String(value || '').trim();
  return !text || text === '-' ? '' : text;
}

export function playHubImportId(invoiceId: string): string {
  return `test-hub-${String(invoiceId || '').trim()}`;
}

export function isHubImportedOrder(order: Pick<Order, 'id' | 'details'> | null | undefined): boolean {
  if (!order) return false;
  if (order.details?.origin === 'hub') return true;
  return String(order.id || '').startsWith('test-hub-');
}

export function hubOrderToPlayTestOrder(
  raw: Record<string, unknown>,
  screens: HubImportScreen[]
): TestOrder {
  const invoiceId = String(raw.invoice_id || '').trim();
  const hubOrderId = String(raw.id || '').trim();
  const from = dateOnly(raw.from);
  const to = dateOnly(raw.to);
  const grid = unflattenCampaignGrid(raw.grid);
  const intensityIndex = resolveCampaignIntensityIndex(flattenCampaignGrid(raw.grid));
  const intensity =
    intensityIndex >= 0 ? CAMPAIGN_INTENSITY_LABELS[intensityIndex] : CAMPAIGN_INTENSITY_INDIVIDUAL;
  const screenIds = Array.isArray(raw.screens) ? raw.screens.map((id) => String(id)) : [];
  const byId = new Map(screens.map((screen) => [screen.id, screen]));
  const screenRows = screenIds.map((id) => {
    const screen = byId.get(id);
    return {
      name: screen?.name || id,
      city: screen?.city,
      type: screen?.type,
      resolution: screen?.resolution,
      catalogId: id,
      owner: screen?.owner,
      from,
      to,
    };
  });
  const details =
    raw.details && typeof raw.details === 'object' && !Array.isArray(raw.details)
      ? (raw.details as Record<string, unknown>)
      : {};
  const total = roundOrderPrice(Number(details.total ?? raw.final_price) || 0);
  const clipDuration = Number(raw.clip_duration) || 10;
  const viaduct = raw.viaduct === true;
  const discount = typeof details.discount === 'number' ? details.discount : 80;

  return {
    id: playHubImportId(invoiceId || hubOrderId),
    client: String(raw.client || '').trim() || 'Kampanija',
    agency: blankAgency(raw.agency),
    invoice_id: invoiceId || hubOrderId,
    approved: raw.approved === true,
    viaduct,
    from,
    to,
    media_received: false,
    invoice_issued: false,
    final_price: total,
    invoice_sent: false,
    updated: new Date().toISOString(),
    intensity,
    screens: screenIds,
    grid,
    clip_duration: clipDuration,
    viaduct_frequency: Number(raw.viaduct_frequency) || 1,
    on_sale_screens: Array.isArray(raw.on_sale_screens) ? raw.on_sale_screens.map(String) : [],
    on_sale_discount: Number(raw.on_sale_discount) || 0,
    hidden_screens: Array.isArray(raw.hidden_screens) ? raw.hidden_screens.map(String) : [],
    details: {
      isTest: true,
      origin: 'hub',
      hubOrderId,
      discount,
      total,
      finalPrice: total,
      amountDiscount: typeof details.amountDiscount === 'number' ? details.amountDiscount : undefined,
      periodDiscount: typeof details.periodDiscount === 'number' ? details.periodDiscount : undefined,
      screenPrices:
        details.screenPrices && typeof details.screenPrices === 'object'
          ? (details.screenPrices as Record<string, number>)
          : undefined,
      live: { status: 'idle' },
      plan: {
        grid,
        clip_duration: clipDuration,
        intensity,
        viaduct,
        viaductFrequency: Number(raw.viaduct_frequency) || 1,
        screenNames: screenRows.map((row) => row.name),
        screenRows,
        volumeDiscount:
          typeof details.amountDiscount === 'number' ? details.amountDiscount / 100 : undefined,
        periodDiscount:
          typeof details.periodDiscount === 'number' ? details.periodDiscount / 100 : undefined,
        total,
      },
    },
  };
}
