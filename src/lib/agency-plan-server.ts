import type { AgencySession } from '@/lib/agency-auth';
import {
  agencyPlanApproval,
  agencyPlanNotifyEmail,
  buildAgencyPlanApprovedEmail,
  isAgencyCreatedOrder,
} from '@/lib/agency-plan';
import { getPlayCatalog } from '@/lib/play-catalog-store';
import { getCloudOrder, saveCloudOrder } from '@/lib/play-cloud-store';
import { invalidatePlayAgencyOrdersCache, playOrderVisibleToAgency } from '@/lib/play-agency-portal';
import {
  applyPlayPublicCampaignLock,
  mergeOrderWithPlayCampaign,
  type PlayPublicCampaignRecord,
} from '@/lib/play-public-campaigns';
import { getPlayPublicCampaignByOrderId, savePlayPublicCampaign } from '@/lib/play-public-campaigns-store';
import { sendResendEmail } from '@/lib/resend-client';
import type { Order } from '@/types';

/** Play katalogo viadukų ID – agentūros plane jų būti negali. */
export async function viaductScreenIds(): Promise<Set<string>> {
  try {
    const { catalog } = await getPlayCatalog();
    return new Set(
      catalog.screens
        .filter((screen) => screen.viaduct)
        .map((screen) => String((screen as { id?: unknown }).id ?? ''))
        .filter(Boolean)
    );
  } catch (error) {
    console.error('agency plan viaduct ids:', error);
    return new Set();
  }
}

/** Kampanijos nuorodos plano pakeitimai – į Play užsakymą (tik agentūros sukurtam). */
export async function syncAgencyPlanOrder(record: PlayPublicCampaignRecord): Promise<Order | null> {
  const current = (await getCloudOrder(record.orderId)) as unknown as Order | null;
  if (!current || !isAgencyCreatedOrder(current)) return null;
  const merged = mergeOrderWithPlayCampaign(current, record);
  await saveCloudOrder(merged as unknown as { id: string });
  invalidatePlayAgencyOrdersCache();
  return merged;
}

export type AgencyPlanApproveResult =
  | { ok: true; order: Order; emailSent: boolean; emailError?: string }
  | { ok: false; status: number; error: string };

function playOrderUrl(orderId: string): string {
  const base = (process.env.PLAY_PUBLIC_URL || 'https://play.piksel.lt').replace(/\/$/, '');
  return `${base}/?open=${encodeURIComponent(orderId)}`;
}

/**
 * Agentūra patvirtina savo planą: kampanija užrakinama, Play užsakymas tampa
 * patvirtintas, Piksel gauna laišką. Pakartotinis patvirtinimas laiško nesiunčia.
 */
export async function approveAgencyPlan(
  session: AgencySession,
  orderId: string
): Promise<AgencyPlanApproveResult> {
  const current = (await getCloudOrder(orderId)) as unknown as Order | null;
  if (!current || !playOrderVisibleToAgency(current as unknown as Record<string, unknown>, session.agency)) {
    return { ok: false, status: 404, error: 'Užsakymas nerastas.' };
  }
  if (!isAgencyCreatedOrder(current)) {
    return { ok: false, status: 403, error: 'Šį užsakymą tvirtina Piksel.' };
  }
  if (agencyPlanApproval(current)) {
    return { ok: true, order: current, emailSent: false };
  }

  const record = await getPlayPublicCampaignByOrderId(orderId);
  if (!record) return { ok: false, status: 409, error: 'Planas nerastas.' };
  const screens = Array.isArray(record.screens) ? record.screens.length : 0;
  if (screens === 0) {
    return { ok: false, status: 400, error: 'Pasirinkite bent vieną ekraną.' };
  }

  const locked = await savePlayPublicCampaign(applyPlayPublicCampaignLock(record, true));
  const approvedAt = new Date();
  const merged = mergeOrderWithPlayCampaign(current, locked);
  const approved: Order = {
    ...merged,
    approved: true,
    updated: approvedAt.toISOString(),
    details: {
      ...(merged.details || {}),
      agencyApproval: { email: session.user.email ?? '', at: approvedAt.toISOString() },
    },
  } as Order;
  await saveCloudOrder(approved as unknown as { id: string });
  invalidatePlayAgencyOrdersCache();

  const email = buildAgencyPlanApprovedEmail({
    order: approved,
    agencyName: session.agency.name,
    approvedBy: session.user.email ?? '—',
    approvedAt,
    playUrl: playOrderUrl(approved.id),
  });
  const sent = await sendResendEmail({
    to: agencyPlanNotifyEmail(),
    subject: email.subject,
    html: email.html,
    text: email.text,
    from: process.env.RESEND_FROM_PLANS?.trim() || undefined,
    tags: [{ name: 'type', value: 'agency-plan-approved' }],
  });
  if (!sent.ok) console.error('agency plan approve email:', sent.error);

  return { ok: true, order: approved, emailSent: sent.ok, emailError: sent.ok ? undefined : sent.error };
}
