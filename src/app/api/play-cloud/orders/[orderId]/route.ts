import { headers } from 'next/headers';
import { requireAppAccess } from '@/lib/app-auth';
import { deleteCloudOrder, getCloudOrder } from '@/lib/play-cloud-store';
import { isPlaySandboxHost } from '@/lib/play-sandbox-paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ orderId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const host = (await headers()).get('host') || '';
  if (!isPlaySandboxHost(host)) {
    return Response.json({ error: 'Nerasta' }, { status: 404 });
  }
  const access = await requireAppAccess();
  if (access.error) return access.error;
  const orderId = String((await context.params).orderId || '').trim();
  if (!orderId) return Response.json({ error: 'Trūksta užsakymo' }, { status: 400 });
  try {
    const order = await getCloudOrder(orderId);
    if (!order) return Response.json({ error: 'Nerasta' }, { status: 404 });
    return Response.json(order, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko nuskaityti užsakymo';
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const host = (await headers()).get('host') || '';
  if (!isPlaySandboxHost(host)) {
    return Response.json({ error: 'Nerasta' }, { status: 404 });
  }
  const access = await requireAppAccess();
  if (access.error) return access.error;
  const orderId = String((await context.params).orderId || '').trim();
  if (!orderId) return Response.json({ error: 'Trūksta užsakymo' }, { status: 400 });
  try {
    await deleteCloudOrder(orderId);
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko ištrinti užsakymo';
    return Response.json({ error: message }, { status: 500 });
  }
}
