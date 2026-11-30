import { headers } from 'next/headers';
import { requireAppAccess } from '@/lib/app-auth';
import {
  cloudOrdersStamp,
  listCloudOrders,
  listDeletedOrderIds,
  saveCloudOrder,
} from '@/lib/play-cloud-store';
import { isPlaySandboxHost } from '@/lib/play-sandbox-paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function guard() {
  const host = (await headers()).get('host') || '';
  if (!isPlaySandboxHost(host)) {
    return Response.json({ error: 'Nerasta' }, { status: 404 });
  }
  const access = await requireAppAccess();
  if (access.error) return access.error;
  return null;
}

export async function GET(request: Request) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const stamp = await cloudOrdersStamp();
    const known = new URL(request.url).searchParams.get('stamp');
    if (known && known === stamp) {
      // Niekas nepasikeitė — nesiunčiam viso sąrašo (taupom Supabase egress).
      return Response.json({ unchanged: true, stamp }, { headers: { 'cache-control': 'no-store' } });
    }
    const deletedIds = await listDeletedOrderIds();
    const orders = await listCloudOrders(deletedIds);
    return Response.json({ orders, deletedIds, stamp }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko nuskaityti užsakymų';
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const denied = await guard();
  if (denied) return denied;
  const order = (await request.json().catch(() => null)) as { id?: string } | null;
  if (!order?.id) return Response.json({ error: 'Trūksta užsakymo' }, { status: 400 });
  try {
    await saveCloudOrder({ ...order, id: String(order.id) });
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko išsaugoti užsakymo';
    return Response.json({ error: message }, { status: 500 });
  }
}
