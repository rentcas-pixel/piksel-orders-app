import type { SupabaseClient } from '@supabase/supabase-js';
import { sanitizeStorageKeySegment } from '@/lib/storage-path';
import { supabase } from '@/lib/supabase';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { calculateVat, VAT_RATE } from '@/lib/invoice-utils';
import { getEffectivePaidAmount, isFullyPaid } from '@/lib/payment-allocation';
import type { ReceivedInvoice, ReceivedInvoiceInput } from '@/types';

function resolveClient(client?: SupabaseClient): SupabaseClient {
  return client ?? supabase;
}

export function createReceivedInvoiceAdminClient(): SupabaseClient {
  return createSupabaseAdminClient();
}

export const EXPENSE_CATEGORIES = [
  { value: 'nuoma', label: 'Nuoma' },
  { value: 'it', label: 'IT / programinė įranga' },
  { value: 'transportas', label: 'Transportas' },
  { value: 'komunaliniai', label: 'Komunaliniai' },
  { value: 'reklama', label: 'Reklama' },
  { value: 'paslaugos', label: 'Paslaugos' },
  { value: 'kita', label: 'Kita' },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]['value'];

export const INVOICE_CURRENCIES = ['EUR', 'USD', 'GBP'] as const;
export type InvoiceCurrency = (typeof INVOICE_CURRENCIES)[number];

export function formatReceivedInvoiceAmount(amount: number, currency: string | null | undefined): string {
  const code = (currency || 'EUR').toUpperCase();
  if (code === 'USD') {
    return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (code === 'GBP') {
    return `£${amount.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `€${amount.toLocaleString('lt-LT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function isForeignCurrencyInvoice(
  invoice: Pick<ReceivedInvoice, 'currency' | 'seller_vat_code' | 'seller_company_code' | 'seller_name'>
): boolean {
  const currency = (invoice.currency || 'EUR').toUpperCase();
  if (currency !== 'EUR') return true;

  const vat = invoice.seller_vat_code?.trim().toUpperCase() ?? '';
  if (vat.startsWith('LT') && vat.length > 2) return false;

  const code = invoice.seller_company_code?.trim() ?? '';
  if (/^\d{9}$/.test(code)) return false;

  const seller = invoice.seller_name.toLowerCase();
  if (
    seller.includes('vercel') ||
    seller.includes('stripe') ||
    seller.includes('github') ||
    seller.includes('openai') ||
    seller.includes('google cloud') ||
    seller.includes('amazon web services') ||
    seller.includes('aws ')
  ) {
    return true;
  }

  return !invoice.seller_vat_code && !invoice.seller_company_code;
}

export function getExpenseCategoryLabel(value: string | null | undefined): string {
  if (!value) return '—';
  return EXPENSE_CATEGORIES.find((c) => c.value === value)?.label ?? value;
}

export function computeReceivedInvoiceTotals(amount: number, vatRate = VAT_RATE) {
  const vat_amount = calculateVat(amount, vatRate);
  const total_amount = Math.round((amount + vat_amount) * 100) / 100;
  return { amount, vat_amount, total_amount };
}

export type ReceivedInvoiceStatus = 'paid' | 'unpaid' | 'overdue';

export function getReceivedInvoiceStatus(
  invoice: Pick<ReceivedInvoice, 'payment_date' | 'due_date' | 'paid_amount' | 'total_amount'>
): ReceivedInvoiceStatus {
  const paid = getEffectivePaidAmount(invoice);
  if (isFullyPaid(Number(invoice.total_amount), paid)) return 'paid';
  if (invoice.due_date) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(invoice.due_date);
    due.setHours(0, 0, 0, 0);
    if (due < today) return 'overdue';
  }
  return 'unpaid';
}

function resolveUploadContentType(file: File): string {
  const name = file.name.toLowerCase();
  if (file.type) return file.type;
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (/\.(jpe?g|png|gif|webp)$/i.test(name)) return 'image/jpeg';
  return 'application/octet-stream';
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeInvoiceDate(value: string | null | undefined): string {
  return (value || '').trim().slice(0, 10);
}

function normalizeCurrency(value: string | null | undefined): string {
  return (value || 'EUR').trim().toUpperCase() || 'EUR';
}

const AMOUNT_MATCH_TOLERANCE = 0.02;

export type ReceivedInvoiceDuplicateFields = Pick<
  ReceivedInvoiceInput,
  | 'seller_name'
  | 'seller_company_code'
  | 'seller_vat_code'
  | 'invoice_number'
  | 'invoice_date'
  | 'total_amount'
  | 'currency'
> & {
  amount?: number | null;
  vat_amount?: number | null;
};

function sellerIdentityKey(
  invoice: Pick<ReceivedInvoiceDuplicateFields, 'seller_name' | 'seller_company_code' | 'seller_vat_code'>
): string | null {
  const code = invoice.seller_company_code?.trim();
  if (code) return `code:${code}`;

  const vat = invoice.seller_vat_code?.trim();
  if (vat) return `vat:${vat.toUpperCase()}`;

  const name = invoice.seller_name?.trim();
  if (name) return `name:${normalizeText(name)}`;

  return null;
}

export function amountsCloseForDuplicate(a: number, b: number): boolean {
  return Math.abs(Number(a) - Number(b)) <= AMOUNT_MATCH_TOLERANCE;
}

const INVOICE_NUMBER_LABEL =
  /\b(nr|no|numeris|number|invoice|serija|s[aą]skaita|sf)\.?/gi;
const SERIES_OPTIONAL_MIN_DIGITS = 4;
const VAT_LAYER_TOLERANCE = 1;

export function canonicalReceivedInvoiceNumber(value: string | null | undefined): string | null {
  const cleaned = (value ?? '')
    .replace(INVOICE_NUMBER_LABEL, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || null;
}

export function looseReceivedInvoiceNumber(value: string | null | undefined): string {
  return (canonicalReceivedInvoiceNumber(value) ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function parseTrailingInvoiceNumber(loose: string): { prefix: string; digits: string } | null {
  const match = loose.match(/^([a-z]*)(\d+)$/);
  if (!match) return null;
  const digits = match[2].replace(/^0+/, '');
  if (!digits) return null;
  return { prefix: match[1], digits };
}

export function compareReceivedInvoiceNumbers(
  a: string | null | undefined,
  b: string | null | undefined
): 'same' | 'series-optional' | 'different' {
  const left = looseReceivedInvoiceNumber(a);
  const right = looseReceivedInvoiceNumber(b);
  if (!left || !right) return 'different';
  if (left === right) return 'same';

  const parsedLeft = parseTrailingInvoiceNumber(left);
  const parsedRight = parseTrailingInvoiceNumber(right);
  if (!parsedLeft || !parsedRight || parsedLeft.digits !== parsedRight.digits) return 'different';
  if (parsedLeft.prefix === parsedRight.prefix) return 'same';
  if (
    (!parsedLeft.prefix || !parsedRight.prefix) &&
    parsedLeft.digits.length >= SERIES_OPTIONAL_MIN_DIGITS
  ) {
    return 'series-optional';
  }
  return 'different';
}

export function preferReceivedInvoiceNumber(
  a: string | null | undefined,
  b: string | null | undefined
): string | null {
  const left = canonicalReceivedInvoiceNumber(a);
  const right = canonicalReceivedInvoiceNumber(b);
  if (!left) return right;
  if (!right) return left;

  const score = (value: string) => (/[a-z]/i.test(value) ? 2 : 1);
  const leftScore = score(left);
  const rightScore = score(right);
  if (leftScore !== rightScore) return leftScore > rightScore ? left : right;
  return left.length >= right.length ? left : right;
}

export function isReceivedInvoiceVatConsistent(invoice: {
  amount?: number | null;
  vat_amount?: number | null;
  total_amount: number;
}): boolean {
  const amount = Number(invoice.amount);
  const vat = Number(invoice.vat_amount ?? 0);
  const total = Number(invoice.total_amount);
  if (!Number.isFinite(amount) || !Number.isFinite(total)) return false;
  if (Math.abs(amount + vat - total) > 0.05) return false;
  if (Math.abs(vat) <= AMOUNT_MATCH_TOLERANCE) return Math.abs(amount - total) <= 0.05;
  const expectedVat = Math.round(amount * 0.21 * 100) / 100;
  return Math.abs(vat - expectedVat) <= 0.05;
}

export function receivedInvoiceAmountsCompatible(
  a: { amount?: number | null; total_amount: number },
  b: { amount?: number | null; total_amount: number }
): boolean {
  if (amountsCloseForDuplicate(Number(a.total_amount), Number(b.total_amount))) return true;
  const netA = a.amount == null ? null : Number(a.amount);
  const netB = b.amount == null ? null : Number(b.amount);
  if (netA != null && Number.isFinite(netA) && Math.abs(netA - Number(b.total_amount)) <= VAT_LAYER_TOLERANCE) {
    return true;
  }
  if (netB != null && Number.isFinite(netB) && Math.abs(netB - Number(a.total_amount)) <= VAT_LAYER_TOLERANCE) {
    return true;
  }
  return false;
}

export function areReceivedInvoiceDuplicates(
  a: ReceivedInvoiceDuplicateFields,
  b: ReceivedInvoiceDuplicateFields
): boolean {
  if (!isSameReceivedInvoiceSeller(a, b)) return false;
  if (normalizeCurrency(a.currency) !== normalizeCurrency(b.currency)) return false;

  const relation = compareReceivedInvoiceNumbers(a.invoice_number, b.invoice_number);
  const sameDate = normalizeInvoiceDate(a.invoice_date) === normalizeInvoiceDate(b.invoice_date);
  const totalsClose = amountsCloseForDuplicate(Number(a.total_amount), Number(b.total_amount));

  if (relation === 'same') return receivedInvoiceAmountsCompatible(a, b);
  if (relation === 'series-optional') return sameDate && totalsClose;

  const leftHasNumber = Boolean(looseReceivedInvoiceNumber(a.invoice_number));
  const rightHasNumber = Boolean(looseReceivedInvoiceNumber(b.invoice_number));
  if (leftHasNumber && rightHasNumber) return false;

  const total = Number(a.total_amount);
  return sameDate && totalsClose && Number.isFinite(total) && total > 0;
}

export function groupReceivedInvoiceDuplicates<
  T extends ReceivedInvoiceDuplicateFields & { id: string },
>(invoices: T[]): T[][] {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let current = id;
    while (parent.get(current) !== current) {
      current = parent.get(current) as string;
    }
    return current;
  };
  const union = (left: string, right: string) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parent.set(leftRoot, rightRoot);
  };

  for (const invoice of invoices) parent.set(invoice.id, invoice.id);
  for (let i = 0; i < invoices.length; i += 1) {
    for (let j = i + 1; j < invoices.length; j += 1) {
      if (areReceivedInvoiceDuplicates(invoices[i], invoices[j])) {
        union(invoices[i].id, invoices[j].id);
      }
    }
  }

  const groups = new Map<string, T[]>();
  for (const invoice of invoices) {
    const root = find(invoice.id);
    const list = groups.get(root) ?? [];
    list.push(invoice);
    groups.set(root, list);
  }
  return [...groups.values()];
}

export function pickReceivedInvoiceSurvivor<
  T extends ReceivedInvoiceDuplicateFields & {
    id: string;
    file_url?: string | null;
    payment_date?: string | null;
    updated_at?: string;
    invoice_number?: string | null;
  },
>(group: T[]): T {
  return [...group].sort((a, b) => {
    const score = (row: T) => {
      let value = 0;
      if (row.file_url) value += 8;
      if (isReceivedInvoiceVatConsistent(row)) value += 4;
      if (row.payment_date) value += 2;
      if (/[a-z]/i.test(canonicalReceivedInvoiceNumber(row.invoice_number) ?? '')) value += 1;
      return value;
    };
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return new Date(b.updated_at ?? 0).getTime() - new Date(a.updated_at ?? 0).getTime();
  })[0];
}

export function sameMonthSameAmountGroupSizes(
  invoices: Array<ReceivedInvoiceDuplicateFields & { id: string; amount?: number | null }>
): Map<string, number> {
  const buckets = new Map<string, string[]>();
  for (const invoice of invoices) {
    const seller = sellerIdentityKey(invoice);
    const month = normalizeInvoiceDate(invoice.invoice_date).slice(0, 7);
    const amount = Number(invoice.amount);
    if (!seller || !/^\d{4}-\d{2}$/.test(month) || !Number.isFinite(amount) || amount <= 0) continue;
    const key = `${seller}|${month}|${Math.round(amount * 100)}|${normalizeCurrency(invoice.currency)}`;
    const list = buckets.get(key) ?? [];
    list.push(invoice.id);
    buckets.set(key, list);
  }

  const sizes = new Map<string, number>();
  for (const ids of buckets.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) sizes.set(id, ids.length);
  }
  return sizes;
}

export function isSameReceivedInvoiceSeller(
  a: Pick<ReceivedInvoiceDuplicateFields, 'seller_name' | 'seller_company_code' | 'seller_vat_code'>,
  b: Pick<ReceivedInvoiceDuplicateFields, 'seller_name' | 'seller_company_code' | 'seller_vat_code'>
): boolean {
  const codeA = a.seller_company_code?.trim();
  const codeB = b.seller_company_code?.trim();
  if (codeA && codeB) return codeA === codeB;

  const vatA = a.seller_vat_code?.trim().toUpperCase();
  const vatB = b.seller_vat_code?.trim().toUpperCase();
  if (vatA && vatB) return vatA === vatB;

  const nameA = a.seller_name?.trim();
  const nameB = b.seller_name?.trim();
  if (nameA && nameB) return normalizeText(nameA) === normalizeText(nameB);

  return false;
}

export function buildReceivedInvoiceDuplicateKey(
  invoice: ReceivedInvoiceDuplicateFields
): string | null {
  const seller = sellerIdentityKey(invoice);
  if (!seller) return null;

  const number = looseReceivedInvoiceNumber(invoice.invoice_number);
  if (number) return `${seller}|nr:${number}`;

  const date = normalizeInvoiceDate(invoice.invoice_date);
  const total = Number(invoice.total_amount);
  if (!date || !Number.isFinite(total) || total <= 0) return null;

  return `${seller}|date:${date}|total:${Math.round(total * 100)}|cur:${normalizeCurrency(invoice.currency)}`;
}

const CURRENCY_NOTE_RE = /(?:^|\n)__currency:([A-Z]{3})(?:\n|$)/;

function decodeCurrency(invoice: ReceivedInvoice): ReceivedInvoice {
  const fromColumn = invoice.currency?.trim();
  if (fromColumn) return { ...invoice, currency: fromColumn.toUpperCase() };
  const match = invoice.notes?.match(CURRENCY_NOTE_RE);
  if (match) return { ...invoice, currency: match[1] };
  return { ...invoice, currency: 'EUR' };
}

function encodeNotesWithCurrency(
  notes: string | null | undefined,
  currency: string | undefined
): string | null {
  const stripped = (notes ?? '').replace(CURRENCY_NOTE_RE, '').trim();
  const code = (currency || 'EUR').toUpperCase();
  if (code === 'EUR') return stripped || null;
  return stripped ? `${stripped}\n__currency:${code}` : `__currency:${code}`;
}

function isMissingCurrencyColumnError(error: { message?: string }): boolean {
  const msg = (error.message ?? '').toLowerCase();
  return msg.includes('currency') && (msg.includes('column') || msg.includes('schema'));
}

function prepareDbPayload(
  input: ReceivedInvoiceInput & { clear_payment?: boolean },
  includeCurrencyColumn: boolean
): Record<string, unknown> {
  const currency = (input.currency || 'EUR').toUpperCase();
  const payload: Record<string, unknown> = {
    invoice_number: canonicalReceivedInvoiceNumber(input.invoice_number),
    seller_name: input.seller_name.trim(),
    seller_company_code: input.seller_company_code?.trim() || null,
    seller_vat_code: input.seller_vat_code?.trim() || null,
    seller_address: input.seller_address?.trim() || null,
    amount: input.amount,
    vat_amount: input.vat_amount,
    total_amount: input.total_amount,
    invoice_date: input.invoice_date,
    due_date: input.due_date?.trim() || null,
    payment_date: input.payment_date || null,
    ...(input.payment_date
      ? { paid_amount: Number(input.total_amount) }
      : input.clear_payment
        ? { paid_amount: 0 }
        : {}),
    category: input.category || null,
    description: input.description?.trim() || null,
    file_url: input.file_url ?? null,
    file_name: input.file_name ?? null,
    notes: includeCurrencyColumn
      ? input.notes?.trim() || null
      : encodeNotesWithCurrency(input.notes, currency),
    updated_at: new Date().toISOString(),
  };

  if (includeCurrencyColumn) {
    payload.currency = currency;
  }

  return payload;
}

export class ReceivedInvoiceService {
  static async getAllForDateRange(startDate: string, endDate: string): Promise<ReceivedInvoice[]> {
    const { data, error } = await supabase
      .from('received_invoices')
      .select('*')
      .gte('invoice_date', startDate)
      .lte('invoice_date', endDate)
      .order('invoice_date', { ascending: false });

    if (error) {
      console.error('received_invoices getAllForDateRange:', error);
      return [];
    }
    return (data ?? []).map(decodeCurrency);
  }

  static async getAll(): Promise<ReceivedInvoice[]> {
    const { data, error } = await supabase
      .from('received_invoices')
      .select('*')
      .order('invoice_date', { ascending: false });

    if (error) {
      console.error('received_invoices getAll:', error);
      return [];
    }
    return (data ?? []).map(decodeCurrency);
  }

  static async getById(id: string): Promise<ReceivedInvoice | null> {
    const { data, error } = await supabase
      .from('received_invoices')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.error('received_invoices getById:', error);
      return null;
    }
    return data ? decodeCurrency(data) : null;
  }

  static async findDuplicate(
    input: ReceivedInvoiceDuplicateFields,
    excludeId?: string,
    client?: SupabaseClient
  ): Promise<ReceivedInvoice | null> {
    const db = resolveClient(client);
    const candidates = await this.loadSellerInvoices(input, excludeId, db);
    const matches = candidates.filter((row) => areReceivedInvoiceDuplicates(input, row));
    if (matches.length === 0) return null;
    return pickReceivedInvoiceSurvivor(matches);
  }

  private static async loadSellerInvoices(
    input: ReceivedInvoiceDuplicateFields,
    excludeId: string | undefined,
    db: SupabaseClient
  ): Promise<ReceivedInvoice[]> {
    const code = input.seller_company_code?.trim();
    const vat = input.seller_vat_code?.trim();
    const name = input.seller_name?.trim();
    if (!code && !vat && !name) return [];

    const rows: ReceivedInvoice[] = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      let query = db.from('received_invoices').select('*').range(from, from + pageSize - 1);
      if (excludeId) query = query.neq('id', excludeId);
      if (code) query = query.eq('seller_company_code', code);
      else if (vat) query = query.eq('seller_vat_code', vat);
      else query = query.ilike('seller_name', name as string);

      const { data, error } = await query;
      if (error) {
        console.error('received_invoices findDuplicate:', error);
        return [];
      }
      rows.push(...(data ?? []).map(decodeCurrency));
      if (!data || data.length < pageSize) break;
    }

    if (!code && !vat && name) {
      const normalized = normalizeText(name);
      return rows.filter((row) => normalizeText(row.seller_name) === normalized);
    }
    return rows;
  }

  static async create(input: ReceivedInvoiceInput, client?: SupabaseClient): Promise<ReceivedInvoice> {
    const db = resolveClient(client);
    let payload = prepareDbPayload(input, true);
    let result = await db.from('received_invoices').insert([payload]).select().single();

    if (result.error && isMissingCurrencyColumnError(result.error)) {
      payload = prepareDbPayload(input, false);
      result = await db.from('received_invoices').insert([payload]).select().single();
    }

    if (result.error) throw result.error;
    return decodeCurrency(result.data);
  }

  static async update(
    id: string,
    input: ReceivedInvoiceInput,
    client?: SupabaseClient
  ): Promise<ReceivedInvoice> {
    const db = resolveClient(client);
    let payload = prepareDbPayload(input, true);
    let result = await db
      .from('received_invoices')
      .update(payload)
      .eq('id', id)
      .select()
      .single();

    if (result.error && isMissingCurrencyColumnError(result.error)) {
      payload = prepareDbPayload(input, false);
      result = await db
        .from('received_invoices')
        .update(payload)
        .eq('id', id)
        .select()
        .single();
    }

    if (result.error) throw result.error;
    return decodeCurrency(result.data);
  }

  static async delete(id: string): Promise<void> {
    const { error } = await supabase.from('received_invoices').delete().eq('id', id);
    if (error) throw error;
  }

  static async markAsPaid(id: string, paymentDate: string): Promise<ReceivedInvoice> {
    const { data: existing, error: fetchError } = await supabase
      .from('received_invoices')
      .select('total_amount')
      .eq('id', id)
      .single();
    if (fetchError) throw fetchError;

    const { data, error } = await supabase
      .from('received_invoices')
      .update({
        payment_date: paymentDate,
        paid_amount: Number(existing.total_amount),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return decodeCurrency(data);
  }

  static async clearPaymentDate(id: string): Promise<ReceivedInvoice> {
    await supabase.from('payment_allocations').delete().eq('received_invoice_id', id);

    const { data, error } = await supabase
      .from('received_invoices')
      .update({
        payment_date: null,
        paid_amount: 0,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return decodeCurrency(data);
  }

  static async uploadFile(
    invoiceId: string,
    file: File,
    client?: SupabaseClient
  ): Promise<{ file_url: string; file_name: string }> {
    const db = resolveClient(client);
    const safeBaseName = file.name.replace(/[/\\]/g, '-');
    const isPdf =
      safeBaseName.toLowerCase().endsWith('.pdf') ||
      (file.type || '').toLowerCase() === 'application/pdf';

    let storagePath: string;
    let body: Blob;
    let contentType: string;

    if (isPdf) {
      const stem =
        sanitizeStorageKeySegment(safeBaseName.replace(/\.pdf$/i, '').trim() || 'invoice');
      const buf = await file.arrayBuffer();
      storagePath = `received-invoices/${invoiceId}/${Date.now()}_${stem}.pdf`;
      body = new Blob([buf], { type: 'application/pdf' });
      contentType = 'application/pdf';

      let uploadError = (
        await db.storage.from('files').upload(storagePath, body, { contentType })
      ).error;

      if (uploadError && /mime|content.?type/i.test(uploadError.message)) {
        storagePath = `received-invoices/${invoiceId}/${Date.now()}_${stem}.png`;
        body = new Blob([buf], { type: 'image/png' });
        contentType = 'image/png';
        uploadError = (
          await db.storage.from('files').upload(storagePath, body, { contentType })
        ).error;
      }

      if (uploadError) throw uploadError;
    } else {
      const safeName = sanitizeStorageKeySegment(safeBaseName);
      storagePath = `received-invoices/${invoiceId}/${Date.now()}_${safeName}`;
      body = file;
      contentType = resolveUploadContentType(file);

      const { error: uploadError } = await db.storage
        .from('files')
        .upload(storagePath, body, { contentType });

      if (uploadError) throw uploadError;
    }

    const { data: urlData } = db.storage.from('files').getPublicUrl(storagePath);
    if (!urlData.publicUrl) {
      throw new Error('Nepavyko gauti failo URL');
    }

    return { file_url: urlData.publicUrl, file_name: file.name };
  }

  static async deduplicateAll(): Promise<{ removed: number }> {
    const all = await this.fetchEveryInvoice();
    const groups = groupReceivedInvoiceDuplicates(all);
    let removed = 0;

    for (const group of groups) {
      if (group.length < 2) continue;
      const survivor = pickReceivedInvoiceSurvivor(group);
      const bestNumber = group.reduce<string | null>(
        (best, row) => preferReceivedInvoiceNumber(best, row.invoice_number),
        null
      );
      const amountSource =
        group.find((row) => isReceivedInvoiceVatConsistent(row)) ?? survivor;
      const paid = group.find((row) => row.payment_date);
      const withFile = group.find((row) => row.file_url);

      const patch: Record<string, unknown> = {};
      if (amountSource.id !== survivor.id) {
        patch.amount = amountSource.amount;
        patch.vat_amount = amountSource.vat_amount;
        patch.total_amount = amountSource.total_amount;
      }
      if (paid && !survivor.payment_date) {
        patch.payment_date = paid.payment_date;
        patch.paid_amount = paid.paid_amount ?? Number(amountSource.total_amount);
      }
      if (!survivor.file_url && withFile) {
        patch.file_url = withFile.file_url;
        patch.file_name = withFile.file_name;
      }
      if (Object.keys(patch).length > 0) {
        patch.updated_at = new Date().toISOString();
        const { error } = await supabase.from('received_invoices').update(patch).eq('id', survivor.id);
        if (error) throw error;
      }

      for (const duplicate of group) {
        if (duplicate.id === survivor.id) continue;
        const { error: allocationError } = await supabase
          .from('payment_allocations')
          .update({ received_invoice_id: survivor.id })
          .eq('received_invoice_id', duplicate.id);
        if (allocationError) console.error('received invoice allocation move:', allocationError);
        await this.delete(duplicate.id);
        removed += 1;
      }

      const canonical = canonicalReceivedInvoiceNumber(bestNumber);
      if (canonical && canonical !== (survivor.invoice_number ?? null)) {
        const { error } = await supabase
          .from('received_invoices')
          .update({ invoice_number: canonical, updated_at: new Date().toISOString() })
          .eq('id', survivor.id);
        if (error) console.error('canonicalize invoice number:', error);
      }
    }

    return { removed };
  }

  private static async fetchEveryInvoice(): Promise<ReceivedInvoice[]> {
    const rows: ReceivedInvoice[] = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from('received_invoices')
        .select('*')
        .order('invoice_date', { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) {
        console.error('received_invoices fetchEveryInvoice:', error);
        return rows;
      }
      rows.push(...(data ?? []).map(decodeCurrency));
      if (!data || data.length < pageSize) break;
    }
    return rows;
  }
}
