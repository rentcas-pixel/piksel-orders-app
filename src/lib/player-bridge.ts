import {
  listOrderClips,
  loadOrderClipBlob,
  markOrderClipsOnScreens,
  resolveClipDisplayRange,
  setOrderClipServer,
  type OrderClipRecord,
} from '@/lib/order-clips';
import type { Order } from '@/types';

/** Cloud piksel-api-server (playeriai traukia playlist iš čia). */
const DEFAULT_PLAYER_API = 'https://player.piksel.lt';
const STORAGE_KEY = 'pikselPlayerApiBase';

function isLegacyLocalApi(url: string): boolean {
  const u = url.toLowerCase();
  return (
    u.includes('127.0.0.1') ||
    u.includes('localhost') ||
    /https?:\/\/192\.168\.\d+\.\d+/.test(u) ||
    /https?:\/\/10\.\d+\.\d+\.\d+/.test(u)
  );
}

export function getPlayerApiBase(): string {
  if (typeof window === 'undefined') return DEFAULT_PLAYER_API;
  try {
    const fromStorage = window.localStorage.getItem(STORAGE_KEY);
    if (fromStorage?.trim()) {
      const cleaned = fromStorage.trim().replace(/\/$/, '');
      // Senas LAN / localhost — perjungiam į cloud (Windows player jau ten)
      if (isLegacyLocalApi(cleaned)) {
        window.localStorage.setItem(STORAGE_KEY, DEFAULT_PLAYER_API);
        return DEFAULT_PLAYER_API;
      }
      return cleaned;
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_PLAYER_API;
}

export function setPlayerApiBase(url: string): string {
  const cleaned = (url || DEFAULT_PLAYER_API).trim().replace(/\/$/, '') || DEFAULT_PLAYER_API;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, cleaned);
    } catch {
      /* ignore */
    }
  }
  return cleaned;
}

export async function pingPlayerApi(base = getPlayerApiBase()): Promise<{
  ok: boolean;
  info?: { devices?: number; campaigns?: number };
  error?: string;
}> {
  try {
    const health = await fetch(`${base}/api/health`, { method: 'GET' });
    if (!health.ok) return { ok: false, error: `API health ${health.status}` };
    const body = await health.json().catch(() => ({}));
    // Teisingas serveris: piksel-api-server ({ ok, devices, campaigns })
    // Neteisingas: lokalus V2 player admin ({ service: 'piksel-player' })
    if (body?.service === 'piksel-player') {
      return {
        ok: false,
        error:
          'Šiuo adresu veikia lokalus Player V2 admin, ne piksel-api-server. Paleisk API Mac’e :8787.',
      };
    }
    if (body?.ok !== true) {
      return { ok: false, error: `API neatsako teisingai (${base})` };
    }
    return {
      ok: true,
      info: {
        devices: Number(body.devices) || 0,
        campaigns: Number(body.campaigns) || 0,
      },
    };
  } catch {
    return {
      ok: false,
      error: `Nepasiekia piksel-api-server (${base}). Mac’e: cd piksel-api-server && npm start`,
    };
  }
}

let cachedPlayerAdminSecret: string | null = null;

/** Raktas lieka play serveryje. Naršyklė jo neįsirašo į puslapio kodą. */
async function playerAdminSecret(): Promise<string> {
  if (typeof window === 'undefined') return '';
  if (cachedPlayerAdminSecret) return cachedPlayerAdminSecret;
  try {
    const response = await fetch('/api/play/player-admin-secret', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!response.ok) return '';
    const body = (await response.json().catch(() => ({}))) as { secret?: string };
    const secret = String(body.secret || '').trim();
    if (secret) cachedPlayerAdminSecret = secret;
    return secret;
  } catch {
    return '';
  }
}

export async function withPlayerAdminSecret(
  headers: Record<string, string> = {}
): Promise<Record<string, string>> {
  const secret = await playerAdminSecret();
  if (!secret) return headers;
  return { ...headers, 'x-piksel-secret': secret };
}

export function playerAdminCallError(
  status: number,
  fallback: string,
  result?: { error?: string }
): string {
  if (status === 401) return 'Grotuvo serveris užrakintas.';
  return result?.error || fallback;
}

function playerLockedMessage(response: Response, fallback: string, result?: { error?: string }): string {
  if (response.status === 401) return 'Grotuvo serveris užrakintas. Live raktas nepriimtas.';
  return result?.error || fallback;
}

export function orderClipMediaId(orderId: string, clipId: string): string {
  return `${orderId}-${clipId}`.replace(/[^a-zA-Z0-9_-]/g, '-');
}

function clipKind(clip: Pick<OrderClipRecord, 'mimeType'>): 'image' | 'video' {
  return clip.mimeType?.startsWith('image/') ? 'image' : 'video';
}

function uploadedFromClip(
  orderId: string,
  clip: OrderClipRecord
): {
  id: string;
  path: string;
  width?: number;
  height?: number;
  kind: string;
  duration?: number;
} | null {
  if (!clip.serverPath) return null;
  const kind = clipKind(clip);
  return {
    id: clip.serverMediaId || orderClipMediaId(orderId, clip.id),
    path: clip.serverPath,
    kind,
    width: clip.width || undefined,
    height: clip.height || undefined,
    duration: kind === 'image' ? 10 : undefined,
  };
}

export type ClipUploadProgress = (fraction: number) => void;

/** PUT su progresu (fetch progreso neturi). Be onProgress — paprastas fetch. */
async function putMedia(
  url: string,
  headers: Record<string, string>,
  body: Blob,
  onProgress?: ClipUploadProgress
): Promise<{ ok: boolean; status: number; json: Record<string, unknown>; response?: Response }> {
  if (!onProgress || typeof XMLHttpRequest === 'undefined') {
    const response = await fetch(url, { method: 'PUT', headers, body });
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: response.ok, status: response.status, json, response };
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(xhr.responseText || '{}');
      } catch {
        json = {};
      }
      onProgress(1);
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, json });
    };
    xhr.onerror = () => reject(new Error('Nutrūko ryšys su serveriu'));
    xhr.onabort = () => reject(new Error('Įkėlimas nutrauktas'));
    xhr.send(body);
  });
}

async function uploadClip(
  base: string,
  orderId: string,
  clip: OrderClipRecord & { blob?: Blob },
  onProgress?: ClipUploadProgress
): Promise<{
  id: string;
  path: string;
  width?: number;
  height?: number;
  kind: string;
  duration?: number;
  forScreens?: string[];
  onServerAt?: string;
}> {
  let file = clip.blob;
  if (!file) file = (await loadOrderClipBlob(clip.id)) || undefined;
  if (!file) throw new Error(`Klipas be failo: ${clip.filename}`);
  const mediaId = orderClipMediaId(orderId, clip.id);
  const put = await putMedia(
    `${base}/api/admin/media/${encodeURIComponent(mediaId)}`,
    await withPlayerAdminSecret({
      'content-type': clip.mimeType || 'application/octet-stream',
      'x-file-name': encodeURIComponent(clip.filename),
    }),
    file,
    onProgress
  );
  const result = put.json as { path?: unknown; error?: string };
  if (!put.ok) {
    throw new Error(
      playerLockedMessage(
        put.response ?? ({ status: put.status } as Response),
        `Nepavyko įkelti ${clip.filename}`,
        result
      )
    );
  }
  const kind = clipKind(clip);
  const uploaded = {
    id: mediaId,
    path: String(result.path || ''),
    kind,
    width: clip.width || undefined,
    height: clip.height || undefined,
    duration: kind === 'image' ? 10 : undefined,
  };
  const onServerAt = await setOrderClipServer(clip.id, {
    mediaId: uploaded.id,
    path: uploaded.path,
  });
  return { ...uploaded, onServerAt };
}

/** Įkelia failą į player.piksel.lt iškart (ne per Live). */
export async function pushClipToPlayer(
  orderId: string,
  clip: OrderClipRecord & { blob?: Blob },
  options?: { onProgress?: ClipUploadProgress }
): Promise<{ id: string; path: string; onServerAt?: string }> {
  const existing = uploadedFromClip(orderId, clip);
  if (existing) return { id: existing.id, path: existing.path, onServerAt: clip.onServerAt };
  const uploaded = await uploadClip(getPlayerApiBase(), orderId, clip, options?.onProgress);
  return { id: uploaded.id, path: uploaded.path, onServerAt: uploaded.onServerAt };
}

/** Publikuoti kampaniją į piksel-api-server — Windows playeriai patys pasiima playlist. */
export async function publishOrderToPlayer(
  order: Order,
  screenNames: string[],
  options?: {
    clipIds?: string[];
    /** clipId → ekranų vardai (rezoliucija + tipas) */
    clipScreenMap?: Record<string, string[]>;
  }
): Promise<{
  base: string;
  playerScreen?: string;
  itemCount: number;
  received: boolean;
  onlineDevices?: string[];
}> {
  const base = getPlayerApiBase();

  const allClips = await listOrderClips(order.id);
  const allowed = options?.clipIds?.length
    ? new Set(options.clipIds.map(String))
    : null;
  const clips = allowed
    ? allClips.filter((clip) => allowed.has(String(clip.id)))
    : allClips;
  if (!clips.length) throw new Error('Nėra tinkamos rezoliucijos klipų siuntimui');
  if (!screenNames.length) throw new Error('Nėra ekranų, kuriems tinka įkelti klipai');

  const media = await Promise.all(
    clips.map(async (clip) => {
      const uploaded =
        uploadedFromClip(order.id, clip) || (await uploadClip(base, order.id, clip));
      const forScreens = options?.clipScreenMap?.[clip.id];
      const range = resolveClipDisplayRange(clip, order);
      return {
        ...uploaded,
        ...(forScreens?.length ? { forScreens } : {}),
        ...(range.from ? { from: range.from } : {}),
        ...(range.to ? { to: range.to } : {}),
      };
    })
  );

  const clockOverlay = order.details?.clockOverlay?.enabled === true;
  const viaduct = order.viaduct === true;
  const viaductFrequency =
    Number(order.viaduct_frequency) ||
    Number(order.details?.plan?.viaductFrequency) ||
    1;

  const response = await fetch(`${base}/api/admin/campaigns/publish`, {
    method: 'POST',
    headers: await withPlayerAdminSecret({ 'content-type': 'application/json' }),
    body: JSON.stringify({
      id: order.id,
      client: order.client,
      from: order.from,
      to: order.to,
      clipDuration: order.details?.plan?.clip_duration || order.clip_duration || 10,
      grid: order.details?.plan?.grid || order.grid,
      screens: screenNames,
      media: media.map((item) => ({ ...item, clockOverlay })),
      clockOverlay,
      viaduct,
      viaductFrequency: viaduct ? viaductFrequency : 1,
      mode: viaduct ? 'viaducts' : 'screens',
      replaceAll: false,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    throw new Error(playerLockedMessage(response, 'API nepriėmė kampanijos', result));
  }

  try {
    await markOrderClipsOnScreens(
      clips.map((clip) => clip.id),
      new Date().toISOString()
    );
  } catch {
    /* Live jau priimtas — trūkstama laiko eilutė publikacijos neatšaukia. */
  }

  return {
    base,
    playerScreen: screenNames[0],
    itemCount: media.length,
    received: true,
    onlineDevices: [],
  };
}

export type PlayerStoredMedia = {
  id: string;
  path: string;
  kind: string;
  width?: number;
  height?: number;
  duration?: number;
};

/** Įkelia klipą tik jei grotuve jo dar nėra. */
export async function ensureOrderClipsOnPlayer(
  orderId: string,
  clips: Array<OrderClipRecord & { blob?: Blob }>
): Promise<PlayerStoredMedia[]> {
  const base = getPlayerApiBase();
  const stored: PlayerStoredMedia[] = [];
  for (const clip of clips) {
    const existing = uploadedFromClip(orderId, clip);
    const media = existing || (await uploadClip(base, orderId, clip));
    stored.push({
      id: media.id,
      path: media.path,
      kind: media.kind,
      width: media.width,
      height: media.height,
      duration: media.duration,
    });
  }
  return stored;
}

/** Išsiunčia jau grotuve gulintį klipą su kitu periodu ir valandomis. Failo nekelia. */
export async function publishStoredCampaign(
  input: {
    id: string;
    client: string;
    from: string;
    to: string;
    screen: string;
    grid: boolean[][];
    media: PlayerStoredMedia[];
    clockOverlay?: boolean;
  },
  options?: { secret?: string; base?: string }
): Promise<void> {
  if (!input.media.length) throw new Error('Nėra klipo šiam ekranui');
  const base = options?.base || getPlayerApiBase();
  const headers = options?.secret
    ? { 'content-type': 'application/json', 'x-piksel-secret': options.secret }
    : await withPlayerAdminSecret({ 'content-type': 'application/json' });
  const response = await fetch(`${base}/api/admin/campaigns/publish`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id: input.id,
      client: input.client,
      from: input.from,
      to: input.to,
      clipDuration: 10,
      grid: input.grid,
      screens: [input.screen],
      media: input.media.map((item) => ({
        ...item,
        forScreens: [input.screen],
        clockOverlay: input.clockOverlay === true,
      })),
      clockOverlay: input.clockOverlay === true,
      viaduct: false,
      viaductFrequency: 1,
      mode: 'screens',
      replaceAll: false,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    throw new Error(playerLockedMessage(response, 'API nepriėmė barterio valandų', result));
  }
}

export async function unpublishOrderFromPlayer(
  orderId?: string,
  options?: { secret?: string; base?: string }
): Promise<void> {
  const base = options?.base || getPlayerApiBase();
  if (!orderId) return;
  const headers = options?.secret
    ? { 'content-type': 'application/json', 'x-piksel-secret': options.secret }
    : await withPlayerAdminSecret({ 'content-type': 'application/json' });
  let response: Response;
  try {
    response = await fetch(`${base}/api/admin/campaigns/unpublish`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: orderId }),
    });
  } catch {
    throw new Error(`Nepavyko susisiekti su player API (${base})`);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) {
    throw new Error(
      playerLockedMessage(response, `API nepriėmė atšaukimo (${response.status})`, result)
    );
  }
}
