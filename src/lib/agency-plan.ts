import type { Order } from '@/types';

/**
 * Agentūros pačios susidėliotas planas Play'uje.
 *
 * Agentūra sukuria juodraštį (tik ekranai), dėlioja jį skaičiuoklėje per
 * kampanijos nuorodą ir patvirtina. Patvirtinus – laiškas Piksel ir
 * vienkartinis pranešimas Play'uje.
 */

/** Kam siunčiamas laiškas apie agentūros patvirtintą planą. */
export function agencyPlanNotifyEmail(): string {
  return process.env.AGENCY_PLAN_NOTIFY_EMAIL?.trim() || 'gabija@piksel.lt';
}

/** Kiek dienų Play'uje rodomas pranešimas apie patvirtintą planą. */
export const AGENCY_APPROVAL_NOTICE_DAYS = 14;

export type AgencyPlanCreatedBy = {
  agencyId: string;
  agencySlug: string;
  email: string;
  at: string;
};

export type AgencyPlanApproval = {
  email: string;
  at: string;
};

type AgencyPlanDetails = {
  createdByAgency?: AgencyPlanCreatedBy;
  agencyApproval?: AgencyPlanApproval;
};

function detailsOf(order: unknown): AgencyPlanDetails {
  const details = (order as { details?: unknown } | null)?.details;
  return details && typeof details === 'object' ? (details as AgencyPlanDetails) : {};
}

export function agencyPlanCreatedBy(order: unknown): AgencyPlanCreatedBy | null {
  const value = detailsOf(order).createdByAgency;
  return value && typeof value === 'object' && value.at ? value : null;
}

export function isAgencyCreatedOrder(order: unknown): boolean {
  return agencyPlanCreatedBy(order) !== null;
}

export function agencyPlanApproval(order: unknown): AgencyPlanApproval | null {
  const value = detailsOf(order).agencyApproval;
  return value && typeof value === 'object' && value.at ? value : null;
}

/** Medi tinklelis – kaip Play „Naujas užsakymas“ ekranams. */
function mediGrid(): boolean[][] {
  return Array.from({ length: 7 }, (_, day) =>
    Array.from({ length: 17 }, (_, hourIndex) => (day + hourIndex) % 2 === 0)
  );
}

function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildAgencyDraftOrder(input: {
  id: string;
  client: string;
  agencyName: string;
  invoiceId: string;
  createdBy: AgencyPlanCreatedBy;
  today?: Date;
}): Order {
  const today = input.today ?? new Date();
  const toDate = new Date(today);
  toDate.setDate(toDate.getDate() + 6);
  const grid = mediGrid();
  return {
    id: input.id,
    client: input.client.trim(),
    agency: input.agencyName,
    invoice_id: input.invoiceId,
    approved: false,
    viaduct: false,
    from: isoDate(today),
    to: isoDate(toDate),
    media_received: false,
    invoice_issued: false,
    final_price: 0,
    invoice_sent: false,
    updated: new Date().toISOString(),
    intensity: 'Medi',
    screens: [],
    grid,
    clip_duration: 10,
    viaduct_frequency: 1,
    on_sale_screens: [],
    on_sale_discount: 0,
    hidden_screens: [],
    details: {
      isTest: true,
      createdByAgency: input.createdBy,
      discount: 80,
      total: 0,
      finalPrice: 0,
      plan: {
        clip_duration: 10,
        intensity: 'Medi',
        mode: 'screens',
        viaduct: false,
        grid,
        viaductFrequency: 1,
        total: 0,
      },
    },
  } as unknown as Order;
}

/** Kampanijos nuorodos įrašas skaičiuoklei (tas pats formatas, kaip kuria skaičiuoklė). */
export function buildAgencyDraftCampaign(order: Order): Record<string, unknown> {
  return {
    name: order.client,
    client_name: order.client,
    agency_name: order.agency,
    order_no: order.invoice_id,
    date_from: order.from,
    date_to: order.to,
    billingPeriods: [],
    clip_duration_seconds: 10,
    intensity: 'Medi',
    grid: (order as unknown as { grid?: boolean[][] }).grid ?? mediGrid(),
    volume_discount: 0,
    period_discount: 0,
    final_price: 0,
    status: 'awaiting_approval',
    locked_for_client: false,
    viaduct: false,
    mode: 'screens',
    viaduct_frequency: 1,
    created_by_agency: true,
  };
}

/** Agentūra viadukų planuoti negali – serveris visada palieka ekranų planą. */
export function enforceScreensOnlyCampaign(campaign: Record<string, unknown>): Record<string, unknown> {
  const intensity = String(campaign.intensity || '');
  return {
    ...campaign,
    viaduct: false,
    mode: 'screens',
    viaduct_frequency: 1,
    intensity: /^Kas\s+\d+\s+min/i.test(intensity) ? 'Medi' : intensity || 'Medi',
    created_by_agency: true,
  };
}

/** Viadukų ekranai agentūros plane neleidžiami (jei kas nors juos atsiųstų). */
export function withoutViaductScreens(
  screens: Array<Record<string, unknown>>,
  viaductScreenIds: Set<string>
): Array<Record<string, unknown>> {
  if (viaductScreenIds.size === 0) return screens;
  return screens.filter((row) => !viaductScreenIds.has(String(row.screen_id || row.catalogId || '')));
}

const money = new Intl.NumberFormat('lt-LT', { style: 'currency', currency: 'EUR' });

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function screenCitySummary(order: Order): string {
  const rows = (order.details?.plan as { screenRows?: Array<{ city?: string }> } | undefined)?.screenRows ?? [];
  const byCity = new Map<string, number>();
  for (const row of rows) {
    const city = String(row.city || 'Kita').trim() || 'Kita';
    byCity.set(city, (byCity.get(city) ?? 0) + 1);
  }
  const count = rows.length || (Array.isArray(order.screens) ? order.screens.length : 0);
  const cities = [...byCity.entries()].map(([city, n]) => `${city} ${n}`).join(', ');
  return cities ? `${count} · ${cities}` : String(count);
}

export function daysInclusive(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

export function buildAgencyPlanApprovedEmail(input: {
  order: Order;
  agencyName: string;
  approvedBy: string;
  approvedAt: Date;
  playUrl: string;
}): { subject: string; html: string; text: string } {
  const { order, agencyName, approvedBy, approvedAt, playUrl } = input;
  const days = daysInclusive(order.from, order.to);
  const period = `${order.from} – ${order.to}${days ? ` (${days} d.)` : ''}`;
  const sum = money.format(Number(order.final_price) || 0);
  const when = approvedAt.toLocaleString('lt-LT', { timeZone: 'Europe/Vilnius' });
  const screens = screenCitySummary(order);
  const subject = `${agencyName} patvirtino planą: ${order.client}`;
  const rows: Array<[string, string]> = [
    ['Kampanija', order.client],
    ['Užsakymo nr.', String(order.invoice_id || '—')],
    ['Agentūra', `${agencyName} (${approvedBy})`],
    ['Laikotarpis', period],
    ['Ekranai', screens],
    ['Suma be PVM', sum],
    ['Patvirtinta', when],
  ];
  const html = `<!doctype html><html><body style="margin:0;background:#f9fafb;font-family:Arial,Helvetica,sans-serif;color:#111827">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:24px">
<h1 style="font-size:18px;margin:0 0 4px">${escapeHtml(agencyName)} patvirtino planą</h1>
<p style="color:#6b7280;margin:0 0 16px;font-size:14px">Agentūra susidėliojo ir patvirtino kampaniją Play portale.</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">
${rows
  .map(
    ([label, value]) =>
      `<tr><td style="padding:7px 0;color:#6b7280;width:130px;vertical-align:top">${escapeHtml(label)}</td><td style="padding:7px 0;font-weight:${label === 'Kampanija' || label === 'Suma be PVM' ? '700' : '400'}">${escapeHtml(value)}</td></tr>`
  )
  .join('\n')}
</table>
<p style="margin:20px 0 0"><a href="${escapeHtml(playUrl)}" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;border-radius:8px;padding:10px 16px;font-weight:600;font-size:14px">Atidaryti Play'uje →</a></p>
</div></div></body></html>`;
  const text = [
    `${agencyName} patvirtino planą`,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    `Atidaryti Play'uje: ${playUrl}`,
  ].join('\n');
  return { subject, html, text };
}

export type AgencyApprovalNotice = {
  orderId: string;
  client: string;
  agency: string;
  from: string;
  to: string;
  screenCount: number;
  finalPrice: number;
  approvedAt: string;
};

/** Neseniai agentūrų patvirtinti planai – pranešimui Play'uje. Naujausi pirmi. */
export function agencyApprovalNotices(
  orders: Order[],
  now: Date = new Date(),
  days = AGENCY_APPROVAL_NOTICE_DAYS
): AgencyApprovalNotice[] {
  const since = now.getTime() - days * 86_400_000;
  return orders
    .map((order) => ({ order, approval: agencyPlanApproval(order) }))
    .filter(({ approval }) => approval && Date.parse(approval.at) >= since)
    .sort((a, b) => String(b.approval!.at).localeCompare(String(a.approval!.at)))
    .map(({ order, approval }) => ({
      orderId: order.id,
      client: order.client,
      agency: order.agency,
      from: order.from,
      to: order.to,
      screenCount: Array.isArray(order.screens) ? order.screens.length : 0,
      finalPrice: Number(order.final_price) || 0,
      approvedAt: approval!.at,
    }));
}

/** Agentūros dar nepatvirtintas planas – skaičiuoklės nuoroda. Kitais atvejais null. */
export function agencyPlanDraftUrl(order: unknown): string | null {
  if (!isAgencyCreatedOrder(order)) return null;
  const record = order as { approved?: boolean; publicToken?: unknown; details?: { publicToken?: unknown } };
  if (record.approved || agencyPlanApproval(order)) return null;
  const token = String(record.details?.publicToken || record.publicToken || '').trim();
  return token ? `/campaign/${encodeURIComponent(token)}` : null;
}
