/** Sutapdina hub orderį su app.piksel.lt kampanijos vardu (pvz. „… - U-5487“). */

export type AppScreenUploadStatus = 'uploaded' | 'missing' | 'unknown' | 'not_applicable';

export function isPikselOwnerLabel(owner: string | null | undefined): boolean {
  const value = String(owner || '').trim().toLowerCase();
  if (!value) return true;
  return value === 'piksel' || value.includes('piksel');
}

/** PocketBase ekranai turi partner ID — Piksel irgi (ne tuščias laukas). */
export function buildPikselScreenIdSet(
  screens: Array<{ id: string; partner?: string | null }>,
  partners: Array<{ id: string; name?: string | null; slug?: string | null }>
): Set<string> {
  const pikselPartnerIds = new Set(
    partners
      .filter((partner) => isPikselOwnerLabel(partner.name) || isPikselOwnerLabel(partner.slug))
      .map((partner) => partner.id)
  );
  const ids = new Set<string>();
  for (const screen of screens) {
    const partnerId = String(screen.partner || '').trim();
    if (!partnerId || pikselPartnerIds.has(partnerId)) ids.add(screen.id);
  }
  return ids;
}

function orderScreenIds(order: {
  screens?: string[] | null;
  details?: {
    plan?: { screenRows?: Array<{ catalogId?: string | null }> };
  };
}): string[] {
  const ids = new Set<string>();
  for (const id of order.screens || []) {
    const cleaned = String(id || '').trim();
    if (cleaned) ids.add(cleaned);
  }
  for (const row of order.details?.plan?.screenRows || []) {
    const cleaned = String(row.catalogId || '').trim();
    if (cleaned) ids.add(cleaned);
  }
  return [...ids];
}

/** app.piksel.lt tikrinam tik kai orderyje yra bent vienas Pikselio ekranas. */
export function orderHasPikselOwnedScreens(
  order: {
    screens?: string[] | null;
    details?: {
      plan?: {
        screenRows?: Array<{
          owner?: string | null;
          partnerName?: string | null;
          catalogId?: string | null;
        }>;
        screenNames?: string[];
      };
    };
  },
  pikselScreenIds?: ReadonlySet<string> | null
): boolean {
  const screenIds = orderScreenIds(order);
  if (screenIds.length > 0 && pikselScreenIds) {
    return screenIds.some((id) => pikselScreenIds.has(id));
  }

  const rows = order.details?.plan?.screenRows || [];
  if (rows.length > 0) {
    return rows.some((row) => isPikselOwnerLabel(row.owner || row.partnerName));
  }
  return (order.details?.plan?.screenNames || []).length > 0;
}

export function orderInvoiceId(order: { invoice_id?: string | number }): string {
  return String(order.invoice_id ?? '').trim();
}

export function orderAppKey(order: { invoice_id?: string | number; viaduct?: boolean }): string {
  const id = orderInvoiceId(order);
  if (!id) return '';
  return `${order.viaduct ? 'V' : 'U'}-${id}`;
}

/** App varduose ieškom numerio (4282), ne tik U-/V- prefikso. */
export function orderAppKeys(order: { invoice_id?: string | number }): string[] {
  const id = orderInvoiceId(order);
  return id ? [`U-${id}`, `V-${id}`, id] : [];
}

export function normalizeAppOrderKey(raw: string): string {
  const match = String(raw || '')
    .trim()
    .toUpperCase()
    .match(/^([UV])[-\s]?(\d{3,6})$/);
  if (!match) return '';
  return `${match[1]}-${match[2]}`;
}

export function extractAppOrderKeys(text: string): string[] {
  const keys = new Set<string>();
  const re = /\b([UV])[-\s]?(\d{3,6})\b/gi;
  for (const match of String(text || '').matchAll(re)) {
    keys.add(`${match[1].toUpperCase()}-${match[2]}`);
  }
  return [...keys];
}

export function collectAppCampaignNames(payload: unknown): string[] {
  const names = new Set<string>();

  const walk = (value: unknown) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed) names.add(trimmed);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!value || typeof value !== 'object') return;
    const row = value as Record<string, unknown>;
    for (const field of ['name', 'title', 'campaignName', 'orderName', 'label']) {
      if (typeof row[field] === 'string') names.add(row[field].trim());
    }
    for (const field of ['names', 'items', 'data', 'results', 'campaigns']) {
      if (row[field] != null) walk(row[field]);
    }
  };

  walk(payload);
  return [...names].filter(Boolean);
}

export function extractAppInvoiceIds(text: string): string[] {
  const ids = new Set<string>();
  for (const key of extractAppOrderKeys(text)) {
    if (key.length > 2) ids.add(key.slice(2));
  }
  for (const match of String(text || '').matchAll(/\b(\d{3,6})\b/g)) {
    ids.add(match[1]);
  }
  return [...ids];
}

export function buildAppOrderKeyIndex(names: string[]): Set<string> {
  const keys = new Set<string>();
  for (const name of names) {
    for (const key of extractAppOrderKeys(name)) {
      keys.add(key);
      keys.add(key.slice(2));
    }
    const whole = normalizeAppOrderKey(name);
    if (whole) {
      keys.add(whole);
      keys.add(whole.slice(2));
    }
    for (const id of extractAppInvoiceIds(name)) keys.add(id);
  }
  return keys;
}

export function matchOrderToAppCampaigns(
  order: { invoice_id?: string | number; viaduct?: boolean },
  names: string[],
  index = buildAppOrderKeyIndex(names)
): { key: string; status: Exclude<AppScreenUploadStatus, 'unknown'>; matchedName?: string } {
  const keys = orderAppKeys(order);
  if (!keys.length) return { key: '', status: 'missing' };
  const key = keys.find((item) => index.has(item)) || orderAppKey(order);
  if (!index.has(key)) return { key, status: 'missing' };
  const invoiceId = orderInvoiceId(order);
  const matchedName = names.find((name) => {
    const extracted = extractAppOrderKeys(name);
    return (
      extracted.some((item) => keys.includes(item)) ||
      extractAppInvoiceIds(name).includes(invoiceId)
    );
  });
  return { key, status: 'uploaded', matchedName };
}

export function isOrderCampaignEnded(order: { to?: string }, now = new Date()): boolean {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = parseDateOnly(order.to);
  return Boolean(to && to < today);
}

export function shouldAlertMissingAppUpload(
  order: {
    approved?: boolean;
    media_received?: boolean;
    from?: string;
    to?: string;
  },
  status: AppScreenUploadStatus,
  now = new Date()
): boolean {
  if (!order.approved || !order.media_received) return false;
  if (status !== 'missing') return false;
  if (isOrderCampaignEnded(order, now)) return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const from = parseDateOnly(order.from);
  if (!from) return true;
  const days = Math.ceil((from.getTime() - today.getTime()) / 86_400_000);
  /** ≤2 d. iki starto, arba kampanija jau vyksta. */
  return days <= 2;
}

function parseDateOnly(value?: string): Date | null {
  const raw = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [year, month, day] = raw.split('-').map(Number);
  return new Date(year, month - 1, day);
}
