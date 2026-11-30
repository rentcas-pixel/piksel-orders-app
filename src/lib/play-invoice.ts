import { InvoiceService } from '@/lib/invoice-service';
import { getTestOrder, upsertTestOrder } from '@/lib/test-orders';
import type { Invoice } from '@/types';

/** Play sukurtas užsakymas. Hub kopija ir demo eilutė čia neįeina. */
export function isPlayNativeOrderId(orderId: string | null | undefined): boolean {
  const id = String(orderId || '');
  if (!id.startsWith('test-')) return false;
  if (id.startsWith('test-hub-')) return false;
  if (id.startsWith('test-demo-')) return false;
  return true;
}

/** Sąskaita, išrašyta Play užsakymui. Hub sąrašas jos nerodo. */
export function isPlayIssuedInvoice(invoice: Pick<Invoice, 'order_id'>): boolean {
  return isPlayNativeOrderId(invoice.order_id);
}

/** Play sąrašo varnelė seka tikrą sąskaitą, nekeičiant užsakymo vietos sąraše. */
export async function syncPlayOrderInvoiceIssuedFlag(orderId: string): Promise<void> {
  if (!isPlayNativeOrderId(orderId)) return;
  const fresh = getTestOrder(orderId);
  if (!fresh) return;
  const latest = await InvoiceService.getLatestForOrder(orderId);
  upsertTestOrder({ ...fresh, invoice_issued: Boolean(latest) }, { keepUpdated: true });
}
