import { NextResponse } from 'next/server';
import { requireAppAccess } from '@/lib/app-auth';
import { getPlayPublicCampaignByOrderId } from '@/lib/play-public-campaigns-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ orderId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const access = await requireAppAccess();
  if (access.error) return access.error;
  const orderId = String((await context.params).orderId || '').trim();
  if (!orderId) return NextResponse.json({ error: 'Trūksta orderId' }, { status: 400 });
  const record = await getPlayPublicCampaignByOrderId(orderId);
  if (!record) return NextResponse.json({ error: 'Nerasta' }, { status: 404 });
  return NextResponse.json({ orderId, record });
}
