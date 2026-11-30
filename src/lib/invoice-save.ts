import { isPikInvoiceNumber } from '@/lib/company-name-match';
import { periodsOverlap } from '@/lib/invoice-month-status';
import type { Invoice, InvoiceLine, InvoiceSaveInput } from '@/types';

export const INVOICE_PERIOD_OVERLAP_ERROR =
  'Šis laikotarpis persidengia su kita to paties užsakymo sąskaita.';

export const INVOICE_NUMBER_ASSIGN_ERROR =
  'Nepavyko priskirti unikalaus sąskaitos numerio. Bandykite dar kartą.';

export const INVOICE_INSERT_ATTEMPTS = 8;

export function shouldAssignInvoiceNumberOnInsert(invoiceNumber: string): boolean {
  return isPikInvoiceNumber(invoiceNumber);
}

export function findOverlappingInvoice<
  T extends {
    id: string;
    period_from?: string | null;
    period_to?: string | null;
  },
>(
  invoices: T[],
  periodFrom: string | null | undefined,
  periodTo: string | null | undefined,
  excludeId?: string | null
): T | null {
  if (!periodFrom || !periodTo) return null;
  return (
    invoices.find(
      (invoice) =>
        invoice.id !== excludeId &&
        periodsOverlap(invoice.period_from, invoice.period_to, periodFrom, periodTo)
    ) ?? null
  );
}

export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: string; message?: string };
  if (record.code === '23505') return true;
  return /duplicate key value|unique constraint/i.test(record.message ?? '');
}

export function isMissingRpc(error: unknown, fnName: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: string; message?: string };
  if (record.code === 'PGRST202' || record.code === '42883') return true;
  const message = record.message ?? '';
  return (
    message.includes(fnName) &&
    /could not find the function|does not exist|schema cache/i.test(message)
  );
}

export function invoiceToSaveInput(invoice: Invoice): InvoiceSaveInput {
  return {
    order_id: invoice.order_id,
    invoice_number: invoice.invoice_number,
    amount: Number(invoice.amount),
    vat_amount: Number(invoice.vat_amount),
    total_amount: Number(invoice.total_amount),
    invoice_date: invoice.invoice_date,
    due_date: invoice.due_date,
    paid_amount: invoice.paid_amount,
    buyer_name: invoice.buyer_name,
    buyer_company_code: invoice.buyer_company_code ?? null,
    buyer_vat_code: invoice.buyer_vat_code ?? null,
    buyer_address: invoice.buyer_address ?? null,
    line_description: invoice.line_description ?? null,
    period_from: invoice.period_from ?? null,
    period_to: invoice.period_to ?? null,
    file_url: invoice.file_url ?? null,
    file_name: invoice.file_name ?? null,
  };
}

export function snapshotInvoiceLines(lines: InvoiceLine[]) {
  return lines.map((line) => ({
    id: line.id,
    invoice_id: line.invoice_id,
    order_id: line.order_id,
    line_description: line.line_description,
    period_from: line.period_from ?? null,
    period_to: line.period_to ?? null,
    amount: Number(line.amount),
    sort_order: line.sort_order,
    created_at: line.created_at,
  }));
}
