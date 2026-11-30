export type CloudClipRecord = {
  id: string;
  orderId: string;
  filename: string;
  mimeType: string;
  storagePath: string;
  previewUrl?: string;
  [key: string]: unknown;
};

type ClipUpload = {
  id: string;
  orderId: string;
  filename?: string;
  mimeType?: string;
  cloudPath?: string;
  blob?: Blob;
  previewUrl?: string;
  [key: string]: unknown;
};

function clipMeta(record: ClipUpload): CloudClipRecord | null {
  const id = String(record.id || '').trim();
  const orderId = String(record.orderId || '').trim();
  if (!id || !orderId) return null;
  const storagePath = String(record.cloudPath || `${orderId}/${id}`);
  const rest: Record<string, unknown> = { ...record };
  delete rest.blob;
  delete rest.previewUrl;
  return {
    ...rest,
    id,
    orderId,
    filename: String(record.filename || ''),
    mimeType: String(record.mimeType || 'application/octet-stream'),
    storagePath,
  };
}

export type CloudOrdersSnapshot = {
  orders: Array<{ id?: string; updated?: string }>;
  deletedIds: string[];
};

/** Paskutinis serverio antspaudas — kol jis nesikeičia, serveris sąrašo nesiunčia. */
let lastCloudOrdersStamp = '';

/**
 * `onlyIfChanged`: jei debesyje niekas nepasikeitė nuo paskutinio karto, grąžina 'unchanged'
 * (serveris tada nesiunčia viso sąrašo).
 */
export async function fetchCloudOrders(options: {
  onlyIfChanged: true;
}): Promise<CloudOrdersSnapshot | 'unchanged' | null>;
export async function fetchCloudOrders(options?: {
  onlyIfChanged?: false;
}): Promise<CloudOrdersSnapshot | null>;
export async function fetchCloudOrders(options?: {
  onlyIfChanged?: boolean;
}): Promise<CloudOrdersSnapshot | 'unchanged' | null> {
  try {
    const params = new URLSearchParams();
    if (options?.onlyIfChanged && lastCloudOrdersStamp) params.set('stamp', lastCloudOrdersStamp);
    const query = params.toString();
    const response = await fetch(`/api/play-cloud/orders${query ? `?${query}` : ''}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      unchanged?: boolean;
      stamp?: string;
      orders?: Array<{ id?: string; updated?: string }>;
      deletedIds?: string[];
    };
    if (body.unchanged) return 'unchanged';
    if (typeof body.stamp === 'string') lastCloudOrdersStamp = body.stamp;
    return {
      orders: Array.isArray(body.orders) ? body.orders : [],
      deletedIds: Array.isArray(body.deletedIds) ? body.deletedIds.map(String) : [],
    };
  } catch {
    return null;
  }
}

export function pushCloudOrder(order: { id?: string }): void {
  const id = String(order.id || '');
  if (!id || id.startsWith('test-demo-')) return;
  void fetch('/api/play-cloud/orders', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(order),
    keepalive: true,
  }).catch(() => {});
}

export function deleteCloudOrder(orderId: string): void {
  const id = String(orderId || '').trim();
  if (!id) return;
  void fetch(`/api/play-cloud/orders/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    keepalive: true,
  }).catch(() => {});
}

const clipListCache = new Map<
  string,
  { at: number; clips: CloudClipRecord[] | null; inflight?: Promise<CloudClipRecord[] | null> }
>();
const CLIP_LIST_TTL_MS = 15_000;

export function invalidateCloudClipList(orderId: string): void {
  const prefix = `${String(orderId || '').trim()}:`;
  if (prefix === ':') return;
  for (const key of clipListCache.keys()) {
    if (key.startsWith(prefix)) clipListCache.delete(key);
  }
}

async function fetchSingleClipList(
  orderId: string,
  signPreviews: boolean
): Promise<CloudClipRecord[] | null> {
  try {
    const params = new URLSearchParams({ orderId });
    if (!signPreviews) params.set('sign', '0');
    const response = await fetch(`/api/play-cloud/clips?${params}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { clips?: CloudClipRecord[] };
    return Array.isArray(body.clips) ? body.clips : [];
  } catch {
    return null;
  }
}

/**
 * Per trumpą langą surenka kelių užsakymų klipų prašymus ir siunčia vieną užklausą
 * (?orderIds=a,b,c). Nepavykus – kiekvienas užsakymas po vieną, kaip anksčiau.
 */
const BATCH_WINDOW_MS = 15;
const BATCH_MAX_ORDERS = 40;
type ClipListWaiter = (clips: CloudClipRecord[] | null) => void;
const pendingBatches = new Map<string, Map<string, ClipListWaiter[]>>();

function queueClipListFetch(orderId: string, signPreviews: boolean): Promise<CloudClipRecord[] | null> {
  const flag = signPreviews ? '1' : '0';
  return new Promise((resolve) => {
    let batch = pendingBatches.get(flag);
    if (!batch) {
      batch = new Map();
      pendingBatches.set(flag, batch);
      setTimeout(() => {
        if (pendingBatches.get(flag) === batch) pendingBatches.delete(flag);
        void flushClipListBatch(batch!, signPreviews);
      }, BATCH_WINDOW_MS);
    }
    const waiters = batch.get(orderId) || [];
    waiters.push(resolve);
    batch.set(orderId, waiters);
  });
}

async function flushClipListBatch(batch: Map<string, ClipListWaiter[]>, signPreviews: boolean) {
  const ids = [...batch.keys()];
  const settle = (id: string, clips: CloudClipRecord[] | null) => {
    for (const waiter of batch.get(id) || []) waiter(clips);
  };
  if (ids.length === 1) {
    settle(ids[0], await fetchSingleClipList(ids[0], signPreviews));
    return;
  }
  for (let i = 0; i < ids.length; i += BATCH_MAX_ORDERS) {
    const chunk = ids.slice(i, i + BATCH_MAX_ORDERS);
    void (async () => {
      let byOrder: Record<string, CloudClipRecord[]> | null = null;
      try {
        const params = new URLSearchParams({ orderIds: chunk.join(',') });
        if (!signPreviews) params.set('sign', '0');
        const response = await fetch(`/api/play-cloud/clips?${params}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (response.ok) {
          const body = (await response.json()) as { clipsByOrder?: Record<string, CloudClipRecord[]> };
          if (body.clipsByOrder && typeof body.clipsByOrder === 'object') byOrder = body.clipsByOrder;
        }
      } catch {
        byOrder = null;
      }
      if (byOrder) {
        for (const id of chunk) settle(id, Array.isArray(byOrder[id]) ? byOrder[id] : []);
        return;
      }
      await Promise.all(chunk.map(async (id) => settle(id, await fetchSingleClipList(id, signPreviews))));
    })();
  }
}

export async function fetchCloudClips(
  orderId: string,
  options?: { signPreviews?: boolean; fresh?: boolean }
): Promise<CloudClipRecord[] | null> {
  const id = String(orderId || '').trim();
  if (!id) return [];
  const signPreviews = options?.signPreviews !== false;
  const key = `${id}:${signPreviews ? '1' : '0'}`;
  const hit = clipListCache.get(key);
  if (!options?.fresh && hit?.inflight) return hit.inflight;
  if (!options?.fresh && hit?.clips && Date.now() - hit.at < CLIP_LIST_TTL_MS) return hit.clips;

  const inflight = queueClipListFetch(id, signPreviews);

  clipListCache.set(key, { at: hit?.at || 0, clips: hit?.clips ?? null, inflight });
  try {
    const clips = await inflight;
    if (clips) clipListCache.set(key, { at: Date.now(), clips });
    else clipListCache.delete(key);
    return clips;
  } finally {
    const current = clipListCache.get(key);
    if (current?.inflight === inflight) {
      clipListCache.set(key, { at: current.at, clips: current.clips });
    }
  }
}

export async function uploadCloudClip(record: ClipUpload): Promise<string | null> {
  const meta = clipMeta(record);
  const file = record.blob;
  if (!meta || !file) return null;
  const signed = await fetch('/api/play-cloud/clips', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'sign', orderId: meta.orderId, clipId: meta.id }),
  });
  if (!signed.ok) return null;
  const signBody = (await signed.json()) as { signedUrl?: string; path?: string };
  if (!signBody.signedUrl || !signBody.path) return null;
  const uploaded = await fetch(signBody.signedUrl, {
    method: 'PUT',
    headers: {
      'content-type': record.mimeType || 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: file,
  });
  if (!uploaded.ok) return null;
  return signBody.path;
}

export async function saveCloudClipMeta(record: ClipUpload): Promise<void> {
  const meta = clipMeta(record);
  if (!meta?.storagePath) return;
  await fetch('/api/play-cloud/clips', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'save', meta }),
  }).catch(() => {});
}

export async function deleteCloudClip(orderId: string, clipId: string): Promise<boolean> {
  const params = new URLSearchParams({ orderId, clipId });
  try {
    const response = await fetch(`/api/play-cloud/clips?${params}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function fetchCloudClipBlob(orderId: string, clipId: string): Promise<Blob | null> {
  try {
    const response = await fetch(
      `/api/play-cloud/clips?orderId=${encodeURIComponent(orderId)}&clipId=${encodeURIComponent(clipId)}`,
      { credentials: 'same-origin', cache: 'no-store' }
    );
    if (!response.ok) return null;
    const body = (await response.json()) as { url?: string };
    if (!body.url) return null;
    const file = await fetch(body.url);
    if (!file.ok) return null;
    return await file.blob();
  } catch {
    return null;
  }
}
