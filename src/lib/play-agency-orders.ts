import { startOfDay } from 'date-fns';
import type { AgencyListFilters, AgencyPeriodCounts, AgencyPeriodTab } from '@/lib/agency-orders';
import { billingPeriodsFromOrder, orderMatchesPeriodTab } from '@/lib/order-billing-periods';
import { paginateItems } from '@/lib/order-period-tabs';
import { isStaleUnapprovedOrder, resolveListMonthYear } from '@/lib/orders-filters';
import { isAgencyCreatedOrder } from '@/lib/agency-plan';
import type { Order } from '@/types';

/**
 * Agentūrų portalas Play duomenims.
 *
 * Skirtingai nei Hub (PocketBase `agency~"..."` – „turi savyje“), čia agentūra
 * sutapatinama tik tiksliai (be didžiųjų raidžių ir papildomų tarpų skirtumo),
 * kad viena agentūra nepamatytų kitos užsakymų.
 */

/** Laukai, kuriuos agentūra gauna (tie patys, kaip Hub portale + split periodai). */
export const PLAY_AGENCY_ORDER_FIELDS = [
  'id',
  'client',
  'agency',
  'invoice_id',
  'approved',
  'from',
  'to',
  'final_price',
  'media_received',
  'invoice_sent',
  'invoice_issued',
  'updated',
  'viaduct',
  'intensity',
  'screens',
  'details',
  'billingPeriods',
] as const;

export function normalizeAgencyName(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** Agentūros pavadinimai, kuriuos laikome „savais“ (agencies.name + pocketbase_values). */
export function buildPlayAgencyKeys(agency: { name: string; pocketbase_values: string[] }): Set<string> {
  const keys = new Set<string>();
  for (const value of [agency.name, ...agency.pocketbase_values]) {
    const key = normalizeAgencyName(value);
    if (key) keys.add(key);
  }
  return keys;
}

export function playOrderBelongsToAgency(orderAgency: unknown, agencyKeys: Set<string>): boolean {
  const key = normalizeAgencyName(orderAgency);
  if (!key) return false;
  return agencyKeys.has(key);
}

function textIncludes(value: unknown, needle: string): boolean {
  return String(value ?? '').toLowerCase().includes(needle);
}

function rangesOverlap(order: Pick<Order, 'from' | 'to'>, start: string, end: string): boolean {
  if (!order.from || !order.to) return false;
  return order.from <= end && order.to >= start;
}

function lastDayOfMonth(year: number, month: number): string {
  return String(new Date(year, month, 0).getDate()).padStart(2, '0');
}

function matchesMonthYear(order: Pick<Order, 'from' | 'to'>, month: string, year: string): boolean {
  const resolved = resolveListMonthYear(month, year);
  if (resolved.month && resolved.year) {
    const y = parseInt(resolved.year, 10);
    const m = parseInt(resolved.month, 10);
    return rangesOverlap(
      order,
      `${resolved.year}-${resolved.month}-01`,
      `${resolved.year}-${resolved.month}-${lastDayOfMonth(y, m)}`
    );
  }
  if (resolved.month) {
    const m = parseInt(resolved.month, 10);
    const now = new Date().getFullYear();
    for (let y = now - 8; y <= now + 2; y += 1) {
      if (
        rangesOverlap(order, `${y}-${resolved.month}-01`, `${y}-${resolved.month}-${lastDayOfMonth(y, m)}`)
      ) {
        return true;
      }
    }
    return false;
  }
  if (resolved.year) {
    return rangesOverlap(order, `${resolved.year}-01-01`, `${resolved.year}-12-31`);
  }
  return true;
}

export type PlayAgencyFilterParams = {
  agencyKeys: Set<string>;
  searchQuery: string;
  filters: AgencyListFilters;
  periodTab: AgencyPeriodTab;
  referenceDate?: Date;
};

export function filterPlayAgencyOrders<T extends Order>(orders: T[], params: PlayAgencyFilterParams): T[] {
  const { agencyKeys, filters, periodTab } = params;
  const referenceDate = params.referenceDate ?? startOfDay(new Date());
  const search = params.searchQuery.trim().toLowerCase();
  const client = filters.client.trim().toLowerCase();

  return orders.filter((order) => {
    if (!playOrderBelongsToAgency(order.agency, agencyKeys)) return false;

    if (
      search &&
      !textIncludes(order.client, search) &&
      !textIncludes(order.agency, search) &&
      !textIncludes(order.invoice_id, search)
    ) {
      return false;
    }

    // Agentūros juodraštis matomas visada – kad nepasimestų už filtro „Patvirtinta“.
    const agencyDraft = !order.approved && isAgencyCreatedOrder(order);
    if (filters.status === 'taip' && !order.approved && !agencyDraft) return false;
    if (filters.status === 'ne' && order.approved) return false;

    if (client && !textIncludes(order.client, client)) return false;

    if (!matchesMonthYear(order, filters.month, filters.year)) return false;

    if (periodTab !== 'all') {
      const periods = billingPeriodsFromOrder(order as Order & { billingPeriods?: unknown });
      if (!orderMatchesPeriodTab(order, periodTab, periods, referenceDate)) return false;
    }

    if (!filters.showStaleUnapproved && !agencyDraft && isStaleUnapprovedOrder(order)) return false;

    return true;
  });
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(Boolean(a)) - Number(Boolean(b));
  return String(a ?? '').localeCompare(String(b ?? ''), 'lt');
}

/** PocketBase stiliaus rūšiavimas: `-updated`, `client`, `-from,client`. */
export function sortPlayOrders<T extends Order>(orders: T[], sort: string): T[] {
  const keys = sort
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => ({ desc: part.startsWith('-'), field: part.replace(/^[-+]/, '') }));
  if (keys.length === 0) return orders;
  return [...orders].sort((left, right) => {
    for (const { field, desc } of keys) {
      const diff = compareValues(
        (left as Record<string, unknown>)[field],
        (right as Record<string, unknown>)[field]
      );
      if (diff !== 0) return desc ? -diff : diff;
    }
    return 0;
  });
}

export function pickPlayAgencyOrderFields<T extends Order>(order: T): Order {
  const picked: Record<string, unknown> = {};
  for (const field of PLAY_AGENCY_ORDER_FIELDS) {
    const value = (order as Record<string, unknown>)[field];
    if (value !== undefined) picked[field] = value;
  }
  return picked as unknown as Order;
}

export function listPlayAgencyOrdersPage(
  orders: Order[],
  params: PlayAgencyFilterParams & { page: number; perPage: number; sort: string }
): { items: Order[]; totalItems: number; totalPages: number } {
  const filtered = sortPlayOrders(filterPlayAgencyOrders(orders, params), params.sort);
  const page = paginateItems(filtered, Math.max(1, params.page), Math.max(1, params.perPage));
  return { ...page, items: page.items.map(pickPlayAgencyOrderFields) };
}

export function countPlayAgencyPeriodTabs(
  orders: Order[],
  params: Omit<PlayAgencyFilterParams, 'periodTab'>
): AgencyPeriodCounts {
  const tabs: AgencyPeriodTab[] = ['all', 'current', 'future', 'past'];
  return Object.fromEntries(
    tabs.map((tab) => [tab, filterPlayAgencyOrders(orders, { ...params, periodTab: tab }).length])
  ) as AgencyPeriodCounts;
}

/** Visi agentūros Play užsakymų ID + Hub originalų ID (sąskaitos Hub kopijoms išrašytos Hub ID). */
export function collectPlayAgencyOrderIds(orders: Order[], agencyKeys: Set<string>): Set<string> {
  const ids = new Set<string>();
  for (const order of orders) {
    if (!playOrderBelongsToAgency(order.agency, agencyKeys)) continue;
    ids.add(order.id);
    const hubOrderId = String(order.details?.hubOrderId ?? '').trim();
    if (hubOrderId) ids.add(hubOrderId);
  }
  return ids;
}

export function playInvoiceBelongsToAgency(
  invoice: { order_id: string; buyer_name?: string | null },
  linkedOrderIds: string[],
  agencyOrderIds: Set<string>,
  agencyKeys: Set<string>
): boolean {
  if (agencyOrderIds.has(invoice.order_id)) return true;
  if (linkedOrderIds.some((id) => agencyOrderIds.has(id))) return true;
  return playOrderBelongsToAgency(invoice.buyer_name, agencyKeys);
}

/** Laukas, kuriuo serveris pažymi užsakymo naujausią agentūrai matomą sąskaitą. */
export const AGENCY_INVOICE_ID_FIELD = 'agency_invoice_id';

type InvoiceRef = { id: string; order_id: string; invoice_date?: string | null };

/**
 * Prie sąrašo užsakymų prideda naujausios sąskaitos ID (`agency_invoice_id`) ir
 * `invoice_issued`. Sąskaita priskiriama pagal Play ID, Hub originalo ID
 * (`details.hubOrderId`) arba bendros sąskaitos eilutes.
 * `invoices` turi būti jau atrinktos agentūrai.
 */
export function attachAgencyInvoiceIds<T extends Order>(
  orders: T[],
  invoices: InvoiceRef[],
  linesByInvoice: Map<string, string[]>
): T[] {
  const latestByOrderId = new Map<string, InvoiceRef>();
  const remember = (orderId: string, invoice: InvoiceRef) => {
    const current = latestByOrderId.get(orderId);
    if (!current || String(invoice.invoice_date ?? '') > String(current.invoice_date ?? '')) {
      latestByOrderId.set(orderId, invoice);
    }
  };
  for (const invoice of invoices) {
    remember(invoice.order_id, invoice);
    for (const orderId of linesByInvoice.get(invoice.id) ?? []) remember(orderId, invoice);
  }

  return orders.map((order) => {
    const hubOrderId = String(order.details?.hubOrderId ?? '').trim();
    const candidates = [order.id, hubOrderId]
      .filter(Boolean)
      .map((id) => latestByOrderId.get(id))
      .filter((invoice): invoice is InvoiceRef => !!invoice)
      .sort((a, b) => String(b.invoice_date ?? '').localeCompare(String(a.invoice_date ?? '')));
    const invoice = candidates[0];
    if (!invoice) return { ...order, invoice_issued: false };
    return { ...order, invoice_issued: true, [AGENCY_INVOICE_ID_FIELD]: invoice.id };
  });
}
