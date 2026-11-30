import { headers } from 'next/headers';
import type { AgencyRecord } from '@/lib/agency-auth';
import { getLinkedOrderIdsForInvoice } from '@/lib/agency-invoice-match';
import { listCloudOrders } from '@/lib/play-cloud-store';
import {
  attachAgencyInvoiceIds,
  buildPlayAgencyKeys,
  collectPlayAgencyOrderIds,
  playInvoiceBelongsToAgency,
  playOrderBelongsToAgency,
} from '@/lib/play-agency-orders';
import { isInvoiceListable } from '@/lib/invoice-utils';
import { isPlaySandboxHost } from '@/lib/play-sandbox-paths';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Invoice, Order } from '@/types';

/** Play host (play.piksel.lt arba localhost) — portalas skaito Play užsakymus, ne PocketBase. */
export async function isPlayAgencyPortalRequest(): Promise<boolean> {
  const host = (await headers()).get('host') || '';
  return isPlaySandboxHost(host);
}

const ORDERS_TTL_MS = 30_000;
let ordersCache: { at: number; orders: Order[] } | null = null;

/** Po agentūros pakeitimų – kad sąrašas iškart rodytų naują būseną. */
export function invalidatePlayAgencyOrdersCache(): void {
  ordersCache = null;
}

/** Visi Play užsakymai (be ištrintų). Trumpas cache, kad skirtukų skaičiai nekrautų Supabase kelis kartus. */
export async function loadPlayOrdersForAgencies(): Promise<Order[]> {
  if (ordersCache && Date.now() - ordersCache.at < ORDERS_TTL_MS) return ordersCache.orders;
  const rows = await listCloudOrders();
  const orders = rows.filter(
    (row): row is Order =>
      !!row && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string'
  );
  ordersCache = { at: Date.now(), orders };
  return orders;
}

export function agencyKeysFor(agency: Pick<AgencyRecord, 'name' | 'pocketbase_values'>): Set<string> {
  return buildPlayAgencyKeys(agency);
}

/** Vienas Play užsakymas agentūrai — tik jei jis tos agentūros. */
export function playOrderVisibleToAgency(
  order: Record<string, unknown> | null,
  agency: Pick<AgencyRecord, 'name' | 'pocketbase_values'>
): boolean {
  if (!order) return false;
  return playOrderBelongsToAgency(order.agency, agencyKeysFor(agency));
}

/** Agentūros sąskaitos + sąskaitų eilutės (bendroms sąskaitoms). */
async function loadPlayAgencyInvoiceData(
  agency: Pick<AgencyRecord, 'name' | 'pocketbase_values'>
): Promise<{ invoices: Invoice[]; linesByInvoice: Map<string, string[]> }> {
  const supabase = createSupabaseAdminClient();
  const [orders, invoicesResult, linesResult] = await Promise.all([
    loadPlayOrdersForAgencies(),
    supabase.from('invoices').select('*').order('invoice_date', { ascending: false }),
    supabase.from('invoice_lines').select('invoice_id, order_id'),
  ]);
  if (invoicesResult.error) throw new Error(invoicesResult.error.message);
  if (linesResult.error) throw new Error(linesResult.error.message);

  const keys = agencyKeysFor(agency);
  const agencyOrderIds = collectPlayAgencyOrderIds(orders, keys);

  const linesByInvoice = new Map<string, string[]>();
  for (const line of (linesResult.data ?? []) as { invoice_id: string; order_id: string }[]) {
    const list = linesByInvoice.get(line.invoice_id) ?? [];
    list.push(line.order_id);
    linesByInvoice.set(line.invoice_id, list);
  }

  const invoices = ((invoicesResult.data ?? []) as Invoice[]).filter(
    (invoice) =>
      isInvoiceListable(invoice) &&
      playInvoiceBelongsToAgency(
        invoice,
        getLinkedOrderIdsForInvoice(invoice, linesByInvoice),
        agencyOrderIds,
        keys
      )
  );
  return { invoices, linesByInvoice };
}

export async function listPlayAgencyInvoices(
  agency: Pick<AgencyRecord, 'name' | 'pocketbase_values'>
): Promise<Invoice[]> {
  return (await loadPlayAgencyInvoiceData(agency)).invoices;
}

/** Sąrašo puslapio užsakymams – ar yra sąskaita ir kurią atsisiųsti. */
export async function withPlayAgencyInvoiceIds(
  orders: Order[],
  agency: Pick<AgencyRecord, 'name' | 'pocketbase_values'>
): Promise<Order[]> {
  if (orders.length === 0) return orders;
  const { invoices, linesByInvoice } = await loadPlayAgencyInvoiceData(agency);
  return attachAgencyInvoiceIds(orders, invoices, linesByInvoice);
}
