import { subDays } from 'date-fns';
import {
  createCampaignCalculator,
  type CampaignBundle,
  type CampaignScreen,
} from '@/lib/campaign-calculator';
import { fetchOrdersForPeriodTab } from '@/lib/order-list-pipeline';
import { getOrdersServer } from '@/lib/pocketbase-server';
import { PocketBaseService } from '@/lib/pocketbase';
import {
  buildHideStaleUnapprovedClause,
  resolveListMonthYear,
} from '@/lib/orders-filters';
import {
  getPeriodTabPocketBaseFilter,
  isSplitAwarePeriodTab,
  PERIOD_TAB_ORDER_FIELDS,
  type OrderListPeriodTab,
} from '@/lib/order-period-tabs';
import {
  mergePlanScreenIds,
  toCampaignOrderInput,
  toCampaignScreen,
} from '@/lib/reklamos-planas-data';
import { playCloudOrderForExport } from '@/lib/play-cloud-export';
import { agencyMatchesFilter, getCanonicalAgencyLabel } from '@/lib/agency-names';
import { SupabaseService } from '@/lib/supabase-service';
import type { Order } from '@/types';

export type AgencyPeriodTab = OrderListPeriodTab;
export type AgencyViewMode = 'list' | 'calendar';

/** @deprecated Naudoti PERIOD_TAB_ORDER_FIELDS */
export const AGENCY_PERIOD_TAB_ORDER_FIELDS = PERIOD_TAB_ORDER_FIELDS;

export interface AgencyListFilters {
  status: string;
  month: string;
  year: string;
  client: string;
  showStaleUnapproved?: boolean;
}

function escapePocketBaseValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** PocketBase filtras pagal agentūros reikšmes (įvairūs PB įrašų variantai). */
export function buildAgencyMatchClause(matchValues: string[]): string {
  const values = [...new Set(matchValues.map((v) => v.trim()).filter(Boolean))];
  if (values.length === 0) return '';
  if (values.length === 1) return `agency~"${escapePocketBaseValue(values[0])}"`;
  return `(${values.map((v) => `agency~"${escapePocketBaseValue(v)}"`).join(' || ')})`;
}

export function getPeriodFilter(tab: AgencyPeriodTab): string {
  return getPeriodTabPocketBaseFilter(tab);
}

/** @deprecated Naudoti getPeriodTabPocketBaseFilter(tab, { wide: true }) */
export function getPeriodTabWideFilter(tab: AgencyPeriodTab): string {
  return getPeriodTabPocketBaseFilter(tab, { wide: true });
}

export { isSplitAwarePeriodTab };

export function buildAgencyOrdersFilter(params: {
  agency?: string;
  agencyMatchValues?: string[];
  searchQuery: string;
  filters: AgencyListFilters;
  periodTab: AgencyPeriodTab;
  widePeriodTab?: boolean;
}): string {
  const parts: string[] = [];
  const { agency, agencyMatchValues, searchQuery, filters, periodTab, widePeriodTab } = params;

  const matchValues =
    agencyMatchValues && agencyMatchValues.length > 0
      ? agencyMatchValues
      : agency?.trim()
        ? [agency.trim()]
        : [];
  const agencyClause = buildAgencyMatchClause(matchValues);
  if (agencyClause) parts.push(agencyClause);

  if (searchQuery.trim()) {
    parts.push(
      `(client~"${searchQuery}" || agency~"${searchQuery}" || invoice_id~"${searchQuery}")`
    );
  }

  if (filters.status === 'taip') {
    parts.push('approved=true');
  } else if (filters.status === 'ne') {
    parts.push('approved=false');
  }

  if (filters.client.trim()) {
    parts.push(`client~"${filters.client}"`);
  }

  const { month: resolvedMonth, year: resolvedYear } = resolveListMonthYear(
    filters.month,
    filters.year
  );

  if (resolvedMonth && resolvedYear) {
    const y = parseInt(resolvedYear, 10);
    const m = parseInt(resolvedMonth, 10);
    const lastDay = new Date(y, m, 0).getDate();
    const startDate = `${resolvedYear}-${resolvedMonth}-01`;
    const endDate = `${resolvedYear}-${resolvedMonth}-${String(lastDay).padStart(2, '0')}`;
    parts.push(`(from<="${endDate}" && to>="${startDate}")`);
  } else if (resolvedMonth) {
    const m = parseInt(resolvedMonth, 10);
    const monthStr = resolvedMonth;
    const yearFrom = new Date().getFullYear() - 8;
    const yearTo = new Date().getFullYear() + 2;
    const monthClauses: string[] = [];
    for (let y = yearFrom; y <= yearTo; y += 1) {
      const lastDay = new Date(y, m, 0).getDate();
      const startDate = `${y}-${monthStr}-01`;
      const endDate = `${y}-${monthStr}-${String(lastDay).padStart(2, '0')}`;
      monthClauses.push(`(from<="${endDate}" && to>="${startDate}")`);
    }
    parts.push(`(${monthClauses.join(' || ')})`);
  } else if (resolvedYear) {
    parts.push(`(from<="${resolvedYear}-12-31" && to>="${resolvedYear}-01-01")`);
  }

  const periodFilter = getPeriodTabPocketBaseFilter(periodTab, { wide: widePeriodTab });
  if (periodFilter) parts.push(periodFilter);

  if (!filters.showStaleUnapproved) {
    parts.push(buildHideStaleUnapprovedClause());
  }

  return parts.join(' && ');
}

/** Kalendoriaus mėnesiui — be einamos/būsimos/buvusios skirtuko */
export function buildAgencyCalendarFilter(params: {
  agency?: string;
  agencyMatchValues?: string[];
  searchQuery: string;
  filters: Pick<AgencyListFilters, 'status' | 'client'>;
  year: number;
  month: number;
}): string {
  const monthStr = String(params.month).padStart(2, '0');
  const yearStr = String(params.year);
  return buildAgencyOrdersFilter({
    agency: params.agency,
    agencyMatchValues: params.agencyMatchValues,
    searchQuery: params.searchQuery,
    filters: {
      status: params.filters.status,
      client: params.filters.client,
      month: monthStr,
      year: yearStr,
    },
    periodTab: 'all',
  });
}

export type AgencyPeriodCounts = Record<AgencyPeriodTab, number>;

const PERIOD_TABS: AgencyPeriodTab[] = ['all', 'current', 'future', 'past'];

type AgencyOrdersPageResult = {
  items: Order[];
  totalItems: number;
  totalPages: number;
};

type AgencyOrdersFetcher = (params: {
  page: number;
  perPage: number;
  sort: string;
  filter: string;
  fields?: string;
  timeoutMs?: number;
}) => Promise<AgencyOrdersPageResult>;

export type AgencyOrdersFilterParams = {
  agency?: string;
  agencyMatchValues?: string[];
  searchQuery: string;
  filters: AgencyListFilters;
  periodTab: AgencyPeriodTab;
};

export async function fetchAgencyOrdersForPeriodTab(params: {
  filterParams: AgencyOrdersFilterParams;
  page: number;
  perPage: number;
  sort: string;
  fields?: string;
  timeoutMs?: number;
  getOrders: AgencyOrdersFetcher;
}): Promise<AgencyOrdersPageResult> {
  const { filterParams, page, perPage, sort, fields, timeoutMs, getOrders } = params;
  const filter = isSplitAwarePeriodTab(filterParams.periodTab)
    ? buildAgencyOrdersFilter({ ...filterParams, widePeriodTab: true })
    : buildAgencyOrdersFilter(filterParams);

  return fetchOrdersForPeriodTab({
    filter,
    periodTab: filterParams.periodTab,
    page,
    perPage,
    sort,
    fields,
    timeoutMs,
    getOrders,
    getBillingPeriods: (orderIds) => SupabaseService.getOrderBillingPeriods(orderIds),
  });
}

async function countAgencyPeriodTab(params: {
  filterParams: AgencyOrdersFilterParams;
  getOrders: AgencyOrdersFetcher;
}): Promise<number> {
  const result = await fetchAgencyOrdersForPeriodTab({
    filterParams: params.filterParams,
    page: 1,
    perPage: 1,
    sort: '-updated',
    getOrders: params.getOrders,
  });
  return result.totalItems;
}

export async function fetchAgencyPeriodCounts(params: {
  agency: string;
  searchQuery: string;
  filters: AgencyListFilters;
}): Promise<AgencyPeriodCounts> {
  const getOrders: AgencyOrdersFetcher = (opts) =>
    PocketBaseService.getOrders(opts).then((result) => ({
      items: result.items ?? [],
      totalItems: result.totalItems ?? 0,
      totalPages: result.totalPages ?? 1,
    }));

  const entries = await Promise.all(
    PERIOD_TABS.map(async (tab) => {
      const filterParams = { ...params, periodTab: tab };
      const count = await countAgencyPeriodTab({ filterParams, getOrders });
      return [tab, count] as const;
    })
  );
  return Object.fromEntries(entries) as AgencyPeriodCounts;
}

function resolveCityLabel(screen: CampaignScreen): string {
  const display = screen.city_display?.trim();
  if (display) return display;
  const city = screen.city?.trim();
  if (!city) return 'Kita';
  const lower = city.toLowerCase();
  if (lower.includes('viln')) return 'Vilnius';
  if (lower.includes('kaun')) return 'Kaunas';
  return city.charAt(0).toUpperCase() + city.slice(1);
}

function citySortKey(label: string): number {
  const lower = label.toLowerCase();
  if (lower.includes('viln')) return 0;
  if (lower.includes('kaun')) return 1;
  return 2;
}

export interface CityOtsRow {
  label: string;
  ots: number;
  screenCount: number;
}

/** @deprecated Naudoti computeCityOtsBreakdown */
export interface CityOtsSummary {
  vilnius: number;
  kaunas: number;
}

export function computeCityOtsBreakdown(
  order: ReturnType<typeof toCampaignOrderInput>,
  allScreens: CampaignScreen[],
  bundles: CampaignBundle[]
): CityOtsRow[] {
  const calc = createCampaignCalculator(order, allScreens, bundles, null);
  const selectedIds = new Set(order.screens.filter(Boolean));
  const byCity = new Map<string, { ots: number; screenCount: number }>();

  for (const screen of allScreens) {
    if (!selectedIds.has(screen.id) || calc.isScreenDisabled(screen)) continue;
    const label = resolveCityLabel(screen);
    const entry = byCity.get(label) ?? { ots: 0, screenCount: 0 };
    entry.ots += calc.ots(screen);
    entry.screenCount += 1;
    byCity.set(label, entry);
  }

  return Array.from(byCity.entries())
    .map(([label, stats]) => ({
      label,
      ots: stats.ots,
      screenCount: stats.screenCount,
    }))
    .sort((a, b) => {
      const orderDiff = citySortKey(a.label) - citySortKey(b.label);
      if (orderDiff !== 0) return orderDiff;
      return a.label.localeCompare(b.label, 'lt');
    });
}

export function computeCityOts(
  order: ReturnType<typeof toCampaignOrderInput>,
  allScreens: CampaignScreen[],
  bundles: CampaignBundle[]
): CityOtsSummary {
  const rows = computeCityOtsBreakdown(order, allScreens, bundles);
  const result: CityOtsSummary = { vilnius: 0, kaunas: 0 };
  for (const row of rows) {
    const lower = row.label.toLowerCase();
    if (lower.includes('viln')) result.vilnius += row.ots;
    else if (lower.includes('kaun')) result.kaunas += row.ots;
  }
  return result;
}

async function fetchPlayCloudOrder(orderId: string): Promise<Record<string, unknown>> {
  const response = await fetch(`/api/play-cloud/orders/${encodeURIComponent(orderId)}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error('Play užsakymas nerastas.');
  }
  const order = (await response.json()) as Record<string, unknown>;
  if (!order || typeof order !== 'object') {
    throw new Error('Play užsakymas nerastas.');
  }
  return order;
}

async function fetchPlayCatalogScreens(): Promise<CampaignScreen[]> {
  const response = await fetch('/api/play-screen-catalog');
  if (!response.ok) return [];
  const rows = (await response.json()) as unknown;
  if (!Array.isArray(rows)) return [];
    return rows.map((row, index) => {
      const screen = row as Record<string, unknown>;
      return toCampaignScreen({
        ...screen,
        parameters: screen.dimensions,
        price: screen.price_by_avg_views_per_day || screen.price || {},
        partner: screen.owner,
        priority: rows.length - index,
      });
    });
}

export async function loadCampaignExportData(
  orderId: string,
  _fallbackOrder?: Order | null
) {
  if (String(orderId).startsWith('test-')) {
    const cloud = playCloudOrderForExport(await fetchPlayCloudOrder(orderId));
    const screens = await fetchPlayCatalogScreens();
    if (!screens.length) {
      throw new Error('Nepavyko nuskaityti play ekranų katalogo.');
    }
    const campaignOrder = toCampaignOrderInput(cloud);
    campaignOrder.screens = mergePlanScreenIds(campaignOrder.screens, cloud, screens);
    return {
      campaignOrder,
      screens,
      bundles: [],
      fullOrder: cloud,
    };
  }

  const fullOrder = await PocketBaseService.getOrder(orderId);
  const [screenRecords, bundles] = await Promise.all([
    PocketBaseService.getCampaignScreens(!!fullOrder.viaduct),
    PocketBaseService.getBundles(),
  ]);
  const campaignOrder = toCampaignOrderInput(
    fullOrder as unknown as Record<string, unknown>
  );
  const screens = screenRecords.map((r) =>
    toCampaignScreen(r as Record<string, unknown>)
  );
  campaignOrder.screens = mergePlanScreenIds(
    campaignOrder.screens,
    fullOrder as {
      details?: {
        plan?: {
          screenNames?: string[];
          screenRows?: Array<{ catalogId?: string; name?: string; city?: string }>;
        };
      };
    },
    screens
  );
  return { campaignOrder, screens, bundles, fullOrder };
}

export async function fetchAgencyOptions(): Promise<string[]> {
  const result = await PocketBaseService.getOrders({
    page: 1,
    perPage: 500,
    sort: 'agency',
  });
  const labels = new Map<string, string>();
  for (const order of result.items) {
    const raw = (order.agency || '').trim();
    if (!raw || raw === '-') continue;
    const label = getCanonicalAgencyLabel(raw);
    const key = label.toLowerCase();
    if (!labels.has(key)) labels.set(key, label);
  }
  return Array.from(labels.values()).sort((a, b) => a.localeCompare(b, 'lt'));
}

/** PocketBase užsakymų ID, priklausančių agentūrai (sąskaitų filtravimui). */
export async function fetchAgencyOrderIds(agency: string): Promise<Set<string>> {
  return fetchAgencyOrderIdsByValues([agency]);
}

export async function fetchAgencyOrderIdsByValues(matchValues: string[]): Promise<Set<string>> {
  const ids = new Set<string>();
  const filter = buildAgencyMatchClause(matchValues);
  if (!filter) return ids;

  let page = 1;
  let totalPages = 1;
  const primary = matchValues[0] ?? '';

  while (page <= totalPages) {
    const result = await PocketBaseService.getOrders({
      page,
      perPage: 200,
      filter,
      sort: '-updated',
    });
    totalPages = result.totalPages ?? 1;
    for (const order of result.items) {
      if (!primary || agencyMatchesFilter(order.agency ?? '', primary)) {
        ids.add(order.id);
      }
    }
    page += 1;
  }

  return ids;
}

/** Serverio pusėje — agentūrų portalui. */
export async function fetchAgencyOrderIdsServer(matchValues: string[]): Promise<Set<string>> {
  const ids = new Set<string>();
  const filter = buildAgencyMatchClause(matchValues);
  if (!filter) return ids;

  let page = 1;
  let totalPages = 1;
  const primary = matchValues[0] ?? '';

  while (page <= totalPages) {
    const result = await getOrdersServer({
      page,
      perPage: 200,
      filter,
      sort: '-updated',
    });
    totalPages = result.totalPages ?? 1;
    for (const order of result.items) {
      if (!primary || agencyMatchesFilter(order.agency ?? '', primary)) {
        ids.add(order.id);
      }
    }
    page += 1;
  }

  return ids;
}

export function isRecentlyUpdated(updated: string, days = 7): boolean {
  try {
    const updatedDate = new Date(updated);
    return updatedDate >= subDays(new Date(), days);
  } catch {
    return false;
  }
}

export function formatOts(value: number): string {
  return new Intl.NumberFormat('lt-LT', { maximumFractionDigits: 0 }).format(
    Math.round(value)
  );
}
