import { agencyUnauthorizedResponse, getAgencySession } from '@/lib/agency-auth';
import { approveAgencyPlan } from '@/lib/agency-plan-server';
import { isPlayAgencyPortalRequest } from '@/lib/play-agency-portal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ orderId: string }> };

/** Agentūra patvirtina savo susidėliotą planą. */
export async function POST(_request: Request, context: RouteContext) {
  const session = await getAgencySession();
  if (!session) return agencyUnauthorizedResponse();
  if (!(await isPlayAgencyPortalRequest())) {
    return Response.json({ error: 'Nerasta' }, { status: 404 });
  }
  const orderId = String((await context.params).orderId || '').trim();
  if (!orderId) return Response.json({ error: 'Trūksta užsakymo' }, { status: 400 });

  try {
    const result = await approveAgencyPlan(session, orderId);
    if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
    return Response.json({ ok: true, orderId: result.order.id, emailSent: result.emailSent });
  } catch (error) {
    console.error('POST /api/agency/orders/[orderId]/approve:', error);
    const message = error instanceof Error ? error.message : 'Nepavyko patvirtinti plano.';
    return Response.json({ error: message }, { status: 500 });
  }
}
