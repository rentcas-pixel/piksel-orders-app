import { listOrderClips, type OrderClipRecord } from '@/lib/order-clips';
import type { Order } from '@/types';
import type { OrderClipScreen } from '@/lib/order-clips';

export function getPlayerApiBase(): string {
  if (typeof window === 'undefined') return 'http://127.0.0.1:8787';
  try {
    return (
      localStorage.getItem('pikselPlayerApiBase') || 'http://127.0.0.1:8787'
    ).replace(/\/$/, '');
  } catch {
    return 'http://127.0.0.1:8787';
  }
}

export type PlayerInfo = {
  registered?: boolean;
  screenName?: string;
  resolution?: string;
  playerCode?: string;
};

export async function pingPlayerApi(base = getPlayerApiBase()): Promise<{
  ok: boolean;
  info?: PlayerInfo;
  error?: string;
}> {
  try {
    const health = await fetch(`${base}/api/health`, { method: 'GET' });
    if (!health.ok) return { ok: false, error: `Player API ${health.status}` };
    const infoRes = await fetch(`${base}/api/player/info`, { method: 'GET' });
    const info = infoRes.ok ? ((await infoRes.json()) as PlayerInfo) : undefined;
    return { ok: true, info };
  } catch {
    return {
      ok: false,
      error: `Nepavyko pasiekti playerio (${base}). Paleisk Piksel Player tame pačiame PC.`,
    };
  }
}

async function uploadClip(
  base: string,
  orderId: string,
  clip: OrderClipRecord
): Promise<{ id: string; path: string; name: string; kind: string; width: number | null; height: number | null }> {
  if (!clip.blob) throw new Error(`Klipas be failo: ${clip.filename}`);
  const mediaId = `${orderId}-${clip.id}`.replace(/[^a-zA-Z0-9_-]/g, '-');
  const response = await fetch(`${base}/api/admin/media/${encodeURIComponent(mediaId)}`, {
    method: 'PUT',
    headers: {
      'content-type': clip.mimeType || 'application/octet-stream',
      'x-file-name': encodeURIComponent(clip.filename),
    },
    body: clip.blob,
  });
  const result = (await response.json().catch(() => ({}))) as {
    error?: string;
    path?: string;
  };
  if (!response.ok) {
    throw new Error(result.error || `Nepavyko įkelti ${clip.filename}`);
  }
  return {
    id: mediaId,
    path: String(result.path || ''),
    name: clip.filename,
    kind: clip.mimeType.startsWith('image/') ? 'image' : 'video',
    width: clip.width,
    height: clip.height,
  };
}

/** Hub Live → lokalus Piksel Player (8787). */
export async function pushOrderToPlayer(input: {
  order: Order;
  screens: OrderClipScreen[];
}): Promise<{
  base: string;
  uploaded: number;
  playerReceived: boolean;
  playerScreen?: string;
  itemCount?: number;
  reason?: string;
}> {
  const base = getPlayerApiBase();
  const ping = await pingPlayerApi(base);
  if (!ping.ok) throw new Error(ping.error || 'Player nepasiekiamas');

  const clips = await listOrderClips(input.order.id);
  if (!clips.length) throw new Error('Nėra klipų siuntimui');

  const media = [];
  for (const clip of clips) {
    media.push(await uploadClip(base, input.order.id, clip));
  }

  const response = await fetch(`${base}/api/admin/campaigns/publish`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: input.order.id,
      client: input.order.client,
      from: input.order.from,
      to: input.order.to,
      clipDuration: input.order.details?.plan?.clip_duration || input.order.clip_duration || 10,
      screens: input.screens.map((s) => s.name),
      media,
      viaduct: input.order.viaduct === true,
      viaductFrequency:
        input.order.viaduct === true
          ? Number(input.order.viaduct_frequency) ||
            Number(input.order.details?.plan?.viaductFrequency) ||
            1
          : 1,
      mode: input.order.viaduct === true ? 'viaducts' : 'screens',
    }),
  });
  const result = (await response.json().catch(() => ({}))) as {
    error?: string;
    received?: boolean;
    reason?: string;
    screenName?: string;
    itemCount?: number;
  };
  if (!response.ok) {
    throw new Error(result.error || 'Player nepriėmė kampanijos');
  }

  return {
    base,
    uploaded: media.length,
    playerReceived: !!result.received,
    playerScreen: result.screenName,
    itemCount: result.itemCount,
    reason: result.reason,
  };
}

export async function clearPlayerPlaylist(base = getPlayerApiBase()): Promise<void> {
  try {
    await fetch(`${base}/api/admin/campaigns/unpublish`, { method: 'POST' });
  } catch {
    /* offline ok */
  }
}
