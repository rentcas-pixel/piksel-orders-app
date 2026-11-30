import { headers } from 'next/headers';
import { requireAppAccess } from '@/lib/app-auth';
import {
  cloudClipDownloadUrl,
  deleteCloudClip,
  clipNeedsServerMeasure,
  listCloudClips,
  listCloudClipsForOrders,
  measureAndSaveCloudClip,
  measureMissingCloudClips,
  saveCloudClipMeta,
  signCloudClipUpload,
  signStoragePath,
  type CloudClipMeta,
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
  const url = new URL(request.url);
  const orderIdsParam = url.searchParams.get('orderIds');
  if (orderIdsParam !== null) return listForOrders(orderIdsParam, url.searchParams.get('sign') !== '0');
  const orderId = String(url.searchParams.get('orderId') || '').trim();
  const clipId = String(url.searchParams.get('clipId') || '').trim();
  if (!orderId) return Response.json({ error: 'Trūksta užsakymo' }, { status: 400 });
  try {
    if (clipId) {
      const downloadUrl = await cloudClipDownloadUrl(orderId, clipId);
      if (!downloadUrl) return Response.json({ error: 'Klipas nerastas' }, { status: 404 });
      return Response.json({ url: downloadUrl }, { headers: { 'cache-control': 'no-store' } });
    }
    const clips = await measureMissingCloudClips(await listCloudClips(orderId));
    const signPreviews = url.searchParams.get('sign') !== '0';
    const withPreview = signPreviews
      ? await Promise.all(
          clips.map(async (clip) => ({
            ...clip,
            previewUrl: (await signStoragePath(clip.storagePath)) || undefined,
          }))
        )
      : clips;
    return Response.json({ clips: withPreview }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko nuskaityti klipų';
    return Response.json({ error: message }, { status: 500 });
  }
}

const MAX_BATCH_ORDERS = 60;

/** Kelių užsakymų klipų sąrašai viena užklausa: { clipsByOrder: { [orderId]: clips[] } }. */
async function listForOrders(param: string, signPreviews: boolean) {
  const ids = [...new Set(param.split(',').map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return Response.json({ error: 'Trūksta užsakymo' }, { status: 400 });
  if (ids.length > MAX_BATCH_ORDERS) {
    return Response.json({ error: 'Per daug užsakymų' }, { status: 400 });
  }
  try {
    const byOrder = await listCloudClipsForOrders(ids);
    const entries = Object.entries(byOrder);
    // measureMissingCloudClips grąžina tą pačią tvarką, tad dalijam atgal pagal eilę.
    const measured = await measureMissingCloudClips(entries.flatMap(([, clips]) => clips));
    const clipsByOrder: Record<string, CloudClipMeta[]> = {};
    let offset = 0;
    const parts = entries.map(([orderId, clips]) => {
      const filled = measured.slice(offset, offset + clips.length);
      offset += clips.length;
      return [orderId, filled] as const;
    });
    await Promise.all(
      parts.map(async ([orderId, filled]) => {
        clipsByOrder[orderId] = signPreviews
          ? await Promise.all(
              filled.map(async (clip) => ({
                ...clip,
                previewUrl: (await signStoragePath(clip.storagePath)) || undefined,
              }))
            )
          : filled;
      })
    );
    return Response.json({ clipsByOrder }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko nuskaityti klipų';
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const denied = await guard();
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    orderId?: string;
    clipId?: string;
    meta?: CloudClipMeta;
  } | null;
  if (!body?.action) return Response.json({ error: 'Trūksta veiksmo' }, { status: 400 });
  try {
    if (body.action === 'sign') {
      const orderId = String(body.orderId || '').trim();
      const clipId = String(body.clipId || '').trim();
      if (!orderId || !clipId) return Response.json({ error: 'Trūksta klipo' }, { status: 400 });
      const signed = await signCloudClipUpload(orderId, clipId);
      return Response.json(signed);
    }
    if (body.action === 'save') {
      if (!body.meta) return Response.json({ error: 'Trūksta klipo' }, { status: 400 });
      let saved = await saveCloudClipMeta(body.meta);
      if (clipNeedsServerMeasure(saved)) saved = await measureAndSaveCloudClip(saved);
      return Response.json({ ok: true, clip: saved });
    }
    return Response.json({ error: 'Nežinomas veiksmas' }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko išsaugoti klipo';
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const denied = await guard();
  if (denied) return denied;
  const url = new URL(request.url);
  const orderId = String(url.searchParams.get('orderId') || '').trim();
  const clipId = String(url.searchParams.get('clipId') || '').trim();
  if (!orderId || !clipId) return Response.json({ error: 'Trūksta klipo' }, { status: 400 });
  try {
    await deleteCloudClip(orderId, clipId);
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko ištrinti klipo';
    return Response.json({ error: message }, { status: 500 });
  }
}
