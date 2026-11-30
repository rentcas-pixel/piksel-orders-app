import { agencyUnauthorizedResponse, getAgencySession } from '@/lib/agency-auth';
import {
  buildAgencyCalendarFilter,
  fetchAgencyOrdersForPeriodTab,
  type AgencyListFilters,
  type AgencyPeriodTab,
} from '@/lib/agency-orders';
import { getOrdersServer } from '@/lib/pocketbase-server';
import { listPlayAgencyOrdersPage } from '@/lib/play-agency-orders';
import {
  agencyKeysFor,
  isPlayAgencyPortalRequest,
  loadPlayOrdersForAgencies,
  invalidatePlayAgencyOrdersCache,
  withPlayAgencyInvoiceIds,
} from '@/lib/play-agency-portal';
import { buildAgencyDraftCampaign, buildAgencyDraftOrder } from '@/lib/agency-plan';
import { listCloudOrders, saveCloudOrder } from '@/lib/play-cloud-store';
import { generatePlayCampaignToken, normalizePlayPublicCampaign } from '@/lib/play-public-campaigns';
import { savePlayPublicCampaign } from '@/lib/play-public-campaigns-store';
import { nextSequentialInvoiceId } from '@/lib/short-order-number';

export const maxDuration = 60;

const AGENCY_ORDER_FIELDS =
  'id,client,agency,invoice_id,approved,from,to,final_price,media_received,invoice_sent,updated,viaduct,screens,details';

function readFilters(searchParams: URLSearchParams): AgencyListFilters {
  return {
    status: searchParams.get('status') ?? 'taip',
    month: searchParams.get('month') ?? '',
    year: searchParams.get('year') ?? String(new Date().getFullYear()),
    client: searchParams.get('client') ?? '',
    showStaleUnapproved: searchParams.get('showStaleUnapproved') === '1',
  };
}

export async function GET(request: Request) {
  const session = await getAgencySession();
  if (!session) return agencyUnauthorizedResponse();

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('mode') ?? 'list';
  const searchQuery = searchParams.get('searchQuery') ?? '';
  const filters = readFilters(searchParams);
  const periodTab = (searchParams.get('periodTab') ?? 'current') as AgencyPeriodTab;
  const page = parseInt(searchParams.get('page') ?? '1', 10);
  const perPage = parseInt(searchParams.get('perPage') ?? '20', 10);
  const sort = searchParams.get('sort') ?? '-updated';
  const matchValues = session.agency.pocketbase_values;

  if (await isPlayAgencyPortalRequest()) {
    const orders = await loadPlayOrdersForAgencies();
    const agencyKeys = agencyKeysFor(session.agency);
    const safePage = Number.isFinite(page) ? page : 1;
    const safePerPage = Math.min(Number.isFinite(perPage) ? perPage : 20, 500);
    if (mode === 'calendar') {
      const calendarYear = parseInt(searchParams.get('calendarYear') ?? String(new Date().getFullYear()), 10);
      const calendarMonth = parseInt(searchParams.get('calendarMonth') ?? String(new Date().getMonth() + 1), 10);
      return Response.json(
        listPlayAgencyOrdersPage(orders, {
          agencyKeys,
          searchQuery,
          filters: {
            status: filters.status,
            client: filters.client,
            month: String(calendarMonth).padStart(2, '0'),
            year: String(calendarYear),
          },
          periodTab: 'all',
          page: safePage,
          perPage: safePerPage,
          sort,
        })
      );
    }
    const pageResult = listPlayAgencyOrdersPage(orders, {
      agencyKeys,
      searchQuery,
      filters,
      periodTab,
      page: safePage,
      perPage: safePerPage,
      sort,
    });
    return Response.json({
      ...pageResult,
      items: await withPlayAgencyInvoiceIds(pageResult.items, session.agency),
    });
  }

  if (mode === 'calendar') {
    const filter = buildAgencyCalendarFilter({
      agencyMatchValues: matchValues,
      searchQuery,
      filters: { status: filters.status, client: filters.client },
      year: parseInt(searchParams.get('calendarYear') ?? String(new Date().getFullYear()), 10),
      month: parseInt(searchParams.get('calendarMonth') ?? String(new Date().getMonth() + 1), 10),
    });
    const result = await getOrdersServer({
      page: Number.isFinite(page) ? page : 1,
      perPage: Number.isFinite(perPage) ? perPage : 20,
      sort,
      filter,
      fields: AGENCY_ORDER_FIELDS,
      timeoutMs: 20000,
    });
    return Response.json(result);
  }

  const result = await fetchAgencyOrdersForPeriodTab({
    filterParams: {
      agencyMatchValues: matchValues,
      searchQuery,
      filters,
      periodTab,
    },
    page: Number.isFinite(page) ? page : 1,
    perPage: Number.isFinite(perPage) ? perPage : 20,
    sort,
    fields: AGENCY_ORDER_FIELDS,
    timeoutMs: 20000,
    getOrders: (opts) =>
      getOrdersServer(opts).then((page) => ({
        items: page.items ?? [],
        totalItems: page.totalItems ?? 0,
        totalPages: page.totalPages ?? 1,
      })),
  });

  return Response.json(result);
}

/** Agentūra sukuria savo plano juodraštį (tik Play, tik ekranai). */
export async function POST(request: Request) {
  const session = await getAgencySession();
  if (!session) return agencyUnauthorizedResponse();
  if (!(await isPlayAgencyPortalRequest())) {
    return Response.json({ error: 'Nerasta' }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as { client?: unknown } | null;
  const client = String(body?.client ?? '').trim().replace(/\s+/g, ' ');
  if (!client) return Response.json({ error: 'Įrašykite pavadinimą.' }, { status: 400 });
  if (client.length > 120) {
    return Response.json({ error: 'Pavadinimas per ilgas.' }, { status: 400 });
  }

  try {
    const existing = (await listCloudOrders()) as Array<{ invoice_id?: string }>;
    const order = buildAgencyDraftOrder({
      id: `test-${Date.now()}`,
      client,
      agencyName: session.agency.name,
      invoiceId: nextSequentialInvoiceId(existing.map((item) => item.invoice_id)),
      createdBy: {
        agencyId: session.agency.id,
        agencySlug: session.agency.slug,
        email: session.user.email ?? '',
        at: new Date().toISOString(),
      },
    });

    const record = normalizePlayPublicCampaign({
      token: generatePlayCampaignToken(),
      orderId: order.id,
      kind: 'test',
      campaign: buildAgencyDraftCampaign(order),
      screens: [],
      status: 'awaiting_approval',
      locked: false,
    });
    if (!record) throw new Error('Nepavyko paruošti plano');
    const saved = await savePlayPublicCampaign(record);

    await saveCloudOrder({
      ...order,
      publicToken: saved.token,
      details: { ...order.details, publicToken: saved.token },
    } as unknown as { id: string });
    invalidatePlayAgencyOrdersCache();

    return Response.json({
      orderId: order.id,
      token: saved.token,
      url: `/campaign/${saved.token}`,
    });
  } catch (error) {
    console.error('POST /api/agency/orders:', error);
    const message = error instanceof Error ? error.message : 'Nepavyko sukurti užsakymo.';
    return Response.json({ error: message }, { status: 500 });
  }
}
