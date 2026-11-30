import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isMp4Like, readMediaDimensions, type MediaDimensions } from '@/lib/media-dimensions';

const BUCKET = 'play-order-clips';
const ORDER_PREFIX = 'playorder:';
const CLIP_PREFIX = 'playclip:';
const DELETED_PREFIX = 'playorder-deleted:';
const PACKAGE_PREFIX = 'partnerpackage:';

export type PartnerPackageRecord = {
  clipUrl: string;
  note: string;
  sentAt: string;
};

export type CloudClipMeta = {
  id: string;
  orderId: string;
  filename: string;
  mimeType: string;
  storagePath: string;
  [key: string]: unknown;
};

function orderRowId(id: string) {
  return `${ORDER_PREFIX}${id}`;
}

function clipRowId(orderId: string, clipId: string) {
  return `${CLIP_PREFIX}${orderId}:${clipId}`;
}

function deletedRowId(id: string) {
  return `${DELETED_PREFIX}${id}`;
}

function admin() {
  return createSupabaseAdminClient();
}

let bucketReady = false;

async function ensureBucket() {
  if (bucketReady) return;
  const client = admin();
  const existing = await client.storage.getBucket(BUCKET);
  if (existing.data) {
    bucketReady = true;
    return;
  }
  if (existing.error && !/not found/i.test(existing.error.message || '')) return;
  const created = await client.storage.createBucket(BUCKET, { public: false });
  if (created.error && !/already exists/i.test(created.error.message)) {
    throw new Error(created.error.message);
  }
  bucketReady = true;
}

async function upsertComment(rowId: string, value: unknown) {
  const client = admin();
  const text = JSON.stringify(value);
  const now = new Date().toISOString();
  const { data: existing, error: readError } = await client
    .from('comments')
    .select('id')
    .eq('order_id', rowId)
    .limit(1)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (existing?.id) {
    const { error } = await client
      .from('comments')
      .update({ text, updated_at: now })
      .eq('id', existing.id);
    if (error) throw new Error(error.message);
    return;
  }
  const { error } = await client.from('comments').insert({
    order_id: rowId,
    text,
    visibility: 'internal',
    created_at: now,
    updated_at: now,
  });
  if (error) throw new Error(error.message);
}

async function deleteComment(rowId: string) {
  const { error } = await admin().from('comments').delete().eq('order_id', rowId);
  if (error) throw new Error(error.message);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function partnerPackageRowId(orderId: string) {
  return `${PACKAGE_PREFIX}${orderId}`;
}

/** Paskutinis partneriams išsiųstas laiškas: nuoroda ir pastaba lieka prie užsakymo. */
export async function savePartnerPackage(
  orderId: string,
  input: { clipUrl: string; note?: string | null }
): Promise<void> {
  const id = String(orderId || '').trim();
  const clipUrl = String(input.clipUrl || '').trim();
  if (!id || !clipUrl) return;
  await upsertComment(partnerPackageRowId(id), {
    clipUrl,
    note: String(input.note || '').trim(),
    sentAt: new Date().toISOString(),
  } satisfies PartnerPackageRecord);
}

export async function getPartnerPackage(orderId: string): Promise<PartnerPackageRecord | null> {
  const id = String(orderId || '').trim();
  if (!id) return null;
  const { data, error } = await admin()
    .from('comments')
    .select('text')
    .eq('order_id', partnerPackageRowId(id))
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.text) return null;
  const parsed = parseJson(String(data.text));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const clipUrl = String((parsed as { clipUrl?: unknown }).clipUrl || '').trim();
  if (!clipUrl) return null;
  return {
    clipUrl,
    note: String((parsed as { note?: unknown }).note || '').trim(),
    sentAt: String((parsed as { sentAt?: unknown }).sentAt || ''),
  };
}

export async function listDeletedOrderIds(): Promise<string[]> {
  const { data, error } = await admin()
    .from('comments')
    .select('order_id')
    .like('order_id', `${DELETED_PREFIX}%`)
    .limit(2000);
  if (error) throw new Error(error.message);
  return (data || [])
    .map((row) => String(row.order_id || '').slice(DELETED_PREFIX.length))
    .filter(Boolean);
}

async function orderIsDeleted(id: string): Promise<boolean> {
  const { data, error } = await admin()
    .from('comments')
    .select('id')
    .eq('order_id', deletedRowId(id))
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data?.id);
}

/**
 * Pigus „ar kas pasikeitė“ antspaudas: tik kiekis + naujausias updated_at,
 * be užsakymų JSON. Leidžia polling'ui nesiųsti viso sąrašo, kai niekas nesikeitė.
 */
export async function cloudOrdersStamp(): Promise<string> {
  const [orders, deleted] = await Promise.all([
    admin()
      .from('comments')
      .select('updated_at', { count: 'exact' })
      .like('order_id', `${ORDER_PREFIX}%`)
      .order('updated_at', { ascending: false })
      .limit(1),
    admin()
      .from('comments')
      .select('id', { count: 'exact', head: true })
      .like('order_id', `${DELETED_PREFIX}%`),
  ]);
  if (orders.error) throw new Error(orders.error.message);
  if (deleted.error) throw new Error(deleted.error.message);
  const latest = String(orders.data?.[0]?.updated_at || '');
  return `${orders.count ?? 0}|${latest}|${deleted.count ?? 0}`;
}

export async function listCloudOrders(deletedIds?: string[]): Promise<unknown[]> {
  const deleted = new Set(deletedIds ?? (await listDeletedOrderIds()));
  const { data, error } = await admin()
    .from('comments')
    .select('text, updated_at')
    .like('order_id', `${ORDER_PREFIX}%`)
    .order('updated_at', { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  const byId = new Map<string, unknown>();
  for (const row of data || []) {
    const parsed = parseJson(String(row.text || ''));
    if (!parsed || typeof parsed !== 'object') continue;
    const id = String((parsed as { id?: string }).id || '').trim();
    if (!id || deleted.has(id) || byId.has(id)) continue;
    byId.set(id, parsed);
  }
  return [...byId.values()];
}

export async function getCloudOrder(orderId: string): Promise<Record<string, unknown> | null> {
  const id = String(orderId || '').trim();
  if (!id) return null;
  if (await orderIsDeleted(id)) return null;
  const { data, error } = await admin()
    .from('comments')
    .select('text')
    .eq('order_id', orderRowId(id))
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.text) return null;
  const parsed = parseJson(String(data.text));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

export async function saveCloudOrder(order: { id: string }) {
  const id = String(order.id || '').trim();
  if (!id) throw new Error('Trūksta užsakymo id');
  if (await orderIsDeleted(id)) return;
  await upsertComment(orderRowId(id), order);
}

export async function deleteCloudOrder(orderId: string) {
  const id = String(orderId || '').trim();
  if (!id) return;
  await upsertComment(deletedRowId(id), { id, deletedAt: new Date().toISOString() });
  const clips = await listCloudClips(id);
  await Promise.all(clips.map((clip) => deleteCloudClip(id, clip.id)));
  await deleteComment(orderRowId(id));
}

export async function listCloudClips(orderId: string): Promise<CloudClipMeta[]> {
  const id = String(orderId || '').trim();
  if (!id) return [];
  const { data, error } = await admin()
    .from('comments')
    .select('text')
    .like('order_id', `${CLIP_PREFIX}${id}:%`)
    .limit(500);
  if (error) throw new Error(error.message);
  const clips: CloudClipMeta[] = [];
  for (const row of data || []) {
    const parsed = parseJson(String(row.text || '')) as CloudClipMeta | null;
    if (!parsed?.id || !parsed.storagePath) continue;
    clips.push(parsed);
  }
  return clips;
}

const BATCH_CHUNK = 20;
const BATCH_ROW_LIMIT = 2000;
const SAFE_BATCH_ID = /^[A-Za-z0-9_.-]+$/;

/** Kelių užsakymų klipai viena DB užklausa (po 20 užsakymų); keisti id – po vieną. */
export async function listCloudClipsForOrders(
  orderIds: string[]
): Promise<Record<string, CloudClipMeta[]>> {
  const ids = [...new Set(orderIds.map((id) => String(id || '').trim()).filter(Boolean))];
  const result: Record<string, CloudClipMeta[]> = {};
  for (const id of ids) result[id] = [];
  const safe = ids.filter((id) => SAFE_BATCH_ID.test(id));
  const single = ids.filter((id) => !SAFE_BATCH_ID.test(id));

  const chunks: string[][] = [];
  for (let i = 0; i < safe.length; i += BATCH_CHUNK) chunks.push(safe.slice(i, i + BATCH_CHUNK));

  await Promise.all([
    ...chunks.map(async (chunk) => {
      const filter = chunk.map((id) => `order_id.like.${CLIP_PREFIX}${id}:*`).join(',');
      const { data, error } = await admin()
        .from('comments')
        .select('order_id,text')
        .or(filter)
        .limit(BATCH_ROW_LIMIT);
      if (error) throw new Error(error.message);
      if ((data || []).length >= BATCH_ROW_LIMIT) {
        // Per daug eilučių vienai užklausai – saugiau po vieną.
        await Promise.all(chunk.map(async (id) => (result[id] = await listCloudClips(id))));
        return;
      }
      const allowed = new Set(chunk);
      for (const row of data || []) {
        const parsed = parseJson(String(row.text || '')) as CloudClipMeta | null;
        if (!parsed?.id || !parsed.storagePath) continue;
        // order_id = playclip:<užsakymas>:<klipas>; užsakymo id dvitaškių neturi (SAFE_BATCH_ID).
        const rest = String(row.order_id || '').slice(CLIP_PREFIX.length);
        const orderId = rest.slice(0, rest.indexOf(':'));
        if (!allowed.has(orderId)) continue;
        result[orderId].push(parsed);
      }
    }),
    ...single.map(async (id) => {
      result[id] = await listCloudClips(id);
    }),
  ]);
  return result;
}

export async function downloadCloudClipFiles(
  orderId: string,
  onlyIds?: string[]
): Promise<Array<{ name: string; mime: string; bytes: Buffer }>> {
  const allow = onlyIds ? new Set(onlyIds) : null;
  const clips = await listCloudClips(orderId);
  const files: Array<{ name: string; mime: string; bytes: Buffer }> = [];
  for (const clip of clips) {
    if (allow && !allow.has(clip.id)) continue;
    const { data, error } = await admin().storage.from(BUCKET).download(clip.storagePath);
    if (error || !data) continue;
    const bytes = Buffer.from(await data.arrayBuffer());
    if (!bytes.length) continue;
    files.push({
      name: clip.filename || 'klipas.mp4',
      mime: clip.mimeType || 'application/octet-stream',
      bytes,
    });
  }
  return files;
}

export async function signCloudClipUpload(orderId: string, clipId: string) {
  await ensureBucket();
  const path = `${orderId}/${clipId}`;
  const { data, error } = await admin().storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) throw new Error(error?.message || 'Nepavyko paruošti įkėlimo');
  return { signedUrl: data.signedUrl, path: data.path || path };
}

async function readCloudClipMeta(orderId: string, clipId: string): Promise<CloudClipMeta | null> {
  const { data, error } = await admin()
    .from('comments')
    .select('text')
    .eq('order_id', clipRowId(orderId, clipId))
    .limit(1)
    .maybeSingle();
  if (error || !data?.text) return null;
  const parsed = parseJson(String(data.text)) as CloudClipMeta | null;
  return parsed?.id ? parsed : null;
}

/** Laukai, kuriuos išmatuoja / nustato serveris — naršyklė jų tuščiais neperrašo. */
const KEPT_FACTS = [
  'width',
  'height',
  'resolutionKey',
  'resolutionLabel',
  'serverMeasuredAt',
  'serverPath',
  'serverMediaId',
  'onServerAt',
] as const;

function isBlank(value: unknown) {
  return value == null || value === '' || value === 0;
}

/** Sujungia naują įrašą su esamu: tušti nauji faktai neištrina jau žinomų. */
export function mergeCloudClipFacts(incoming: CloudClipMeta, existing: CloudClipMeta | null) {
  if (!existing) return incoming;
  const next: CloudClipMeta = { ...incoming };
  const serverMeasured = typeof existing.serverMeasuredAt === 'string';
  for (const key of KEPT_FACTS) {
    if (isBlank(next[key]) && !isBlank(existing[key])) next[key] = existing[key];
  }
  // Serverio matavimas laimi prieš naršyklės (ta pati tiesa visiems).
  if (serverMeasured && !isBlank(existing.width) && !isBlank(existing.height)) {
    next.width = existing.width;
    next.height = existing.height;
    next.resolutionKey = existing.resolutionKey;
    next.resolutionLabel = existing.resolutionLabel;
  }
  return next;
}

export async function saveCloudClipMeta(meta: CloudClipMeta) {
  const orderId = String(meta.orderId || '').trim();
  const clipId = String(meta.id || '').trim();
  if (!orderId || !clipId || !meta.storagePath) throw new Error('Trūksta klipo duomenų');
  const existing = await readCloudClipMeta(orderId, clipId);
  const merged = mergeCloudClipFacts(meta, existing);
  await upsertComment(clipRowId(orderId, clipId), merged);
  return merged;
}

const HEAD_BYTES = 256 * 1024;
const TAIL_BYTES = 2 * 1024 * 1024;
/** Nepavykusį matavimą kartojam ne dažniau nei kas 10 min (sąrašas tikrinamas kas 3 s). */
const MEASURE_RETRY_MS = 10 * 60 * 1000;

/** Viena išorinė užklausa (Supabase / player) ilgiau nelaukiama. */
const FETCH_TIMEOUT_MS = 8000;
/** Klipų sąrašas dėl matavimų ilgiau nelaukia — kas nespėjo, bus kitą kartą. */
const LIST_FILL_BUDGET_MS = 6000;

const PLAYER_MEDIA_BASE = (process.env.PLAYER_API_BASE || 'https://player.piksel.lt').replace(/\/$/, '');

async function fetchRange(
  url: string,
  start: number,
  end: number
): Promise<{ bytes: Uint8Array; total: number | null } | null> {
  const response = await fetch(url, {
    headers: { Range: `bytes=${start}-${end}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) return null;
  const total = Number(String(response.headers.get('content-range') || '').split('/')[1]);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { bytes, total: Number.isFinite(total) && total > 0 ? total : null };
}

/** Išmatuoja failą pagal URL: pradžia, o video atveju (moov gale) — ir pabaiga. */
export async function measureMediaUrl(url: string): Promise<MediaDimensions | null> {
  const head = await fetchRange(url, 0, HEAD_BYTES - 1);
  if (!head?.bytes.length) return null;
  const fromHead = readMediaDimensions(head.bytes);
  if (fromHead || !isMp4Like(head.bytes)) return fromHead;
  const total = head.total;
  if (!total || total <= head.bytes.length) return null;
  const tail = await fetchRange(url, Math.max(head.bytes.length, total - TAIL_BYTES), total - 1);
  return readMediaDimensions(head.bytes, tail?.bytes);
}

/**
 * Išmatuoja klipą: pirma Supabase failą, o jei jo nėra (klipas prijungtas iš Media) —
 * tą patį failą player.piksel.lt serveryje.
 */
export async function measureCloudClipFile(
  clip: Pick<CloudClipMeta, 'storagePath'> & { serverPath?: unknown }
): Promise<MediaDimensions | null> {
  const signed = clip.storagePath ? await signStoragePath(clip.storagePath) : null;
  const fromCloud = signed ? await measureMediaUrl(signed).catch(() => null) : null;
  if (fromCloud) return fromCloud;
  const serverPath = typeof clip.serverPath === 'string' ? clip.serverPath.trim() : '';
  if (!serverPath.startsWith('/media/')) return null;
  return measureMediaUrl(`${PLAYER_MEDIA_BASE}${serverPath}`).catch(() => null);
}

export function clipNeedsServerMeasure(clip: CloudClipMeta, now = Date.now()): boolean {
  if (!clip.storagePath) return false;
  if (typeof clip.serverMeasuredAt === 'string') return false;
  const failedAt = Date.parse(String(clip.serverMeasureFailedAt || ''));
  return Number.isNaN(failedAt) || now - failedAt > MEASURE_RETRY_MS;
}

/** Išmatuoja ir įrašo rezoliuciją. Grąžina atnaujintą įrašą (arba tą patį). */
export async function measureAndSaveCloudClip(clip: CloudClipMeta): Promise<CloudClipMeta> {
  const now = new Date().toISOString();
  let size: MediaDimensions | null = null;
  try {
    size = await measureCloudClipFile(clip);
  } catch {
    size = null;
  }
  const current = (await readCloudClipMeta(clip.orderId, clip.id)) || clip;
  const next: CloudClipMeta = size
    ? {
        ...current,
        width: size.width,
        height: size.height,
        resolutionKey: `${size.width}x${size.height}`,
        resolutionLabel: `${size.width} × ${size.height}`,
        serverMeasuredAt: now,
      }
    : { ...current, serverMeasureFailedAt: now };
  if (!size) delete next.serverMeasuredAt;
  else delete next.serverMeasureFailedAt;
  await upsertComment(clipRowId(clip.orderId, clip.id), next);
  return next;
}

/** Tas pats vardų valymas kaip piksel-api-server `safeFileName`. */
export function playerSafeFileName(value: string): string {
  const leaf = String(value || '').split(/[\\/]/).pop() || '';
  const dot = leaf.lastIndexOf('.');
  const extension = dot > 0 ? leaf.slice(dot) : '';
  const base = (extension ? leaf.slice(0, -extension.length) : leaf || 'media')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .slice(0, 80);
  return `${base || 'media'}${extension.toLowerCase()}`;
}

/** Kur „Įkelti“ padeda failą player.piksel.lt (žr. player-bridge uploadClip + serverio PUT). */
export function expectedPlayerMedia(clip: Pick<CloudClipMeta, 'orderId' | 'id' | 'filename'>) {
  const mediaId = `${clip.orderId}-${clip.id}`.replace(/[^a-zA-Z0-9_-]/g, '-');
  const fileName = `${mediaId}-${playerSafeFileName(clip.filename)}`;
  return { mediaId, path: `/media/${encodeURIComponent(fileName)}` };
}

export function clipNeedsServerPathCheck(clip: CloudClipMeta, now = Date.now()): boolean {
  if (typeof clip.serverPath === 'string' && clip.serverPath.trim()) return false;
  if (!clip.orderId || !clip.id || !clip.filename) return false;
  const checkedAt = Date.parse(String(clip.serverPathCheckedAt || ''));
  return Number.isNaN(checkedAt) || now - checkedAt > MEASURE_RETRY_MS;
}

/** Ar failas jau guli player.piksel.lt — jei taip, įrašo serverio kelią visiems. */
export async function findAndSaveServerPath(clip: CloudClipMeta): Promise<CloudClipMeta> {
  const expected = expectedPlayerMedia(clip);
  let found = false;
  try {
    const response = await fetch(`${PLAYER_MEDIA_BASE}${expected.path}`, {
      headers: { Range: 'bytes=0-0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    found = response.status === 200 || response.status === 206;
    // Kūno nelaukiam (Next.js fetch'e `await body.cancel()` gali pakibti visam laikui).
    void response.body?.cancel().catch(() => {});
  } catch {
    found = false;
  }
  const current = (await readCloudClipMeta(clip.orderId, clip.id)) || clip;
  if (typeof current.serverPath === 'string' && current.serverPath.trim()) return current;
  const now = new Date().toISOString();
  const next: CloudClipMeta = found
    ? {
        ...current,
        serverPath: expected.path,
        serverMediaId: expected.mediaId,
        onServerAt: typeof current.onServerAt === 'string' ? current.onServerAt : now,
      }
    : { ...current, serverPathCheckedAt: now };
  if (found) delete next.serverPathCheckedAt;
  await upsertComment(clipRowId(clip.orderId, clip.id), next);
  return next;
}

/** Sąraše užpildo trūkstamus faktus: serverio kelią ir rezoliuciją (po kelis vienu metu). */
export async function measureMissingCloudClips(clips: CloudClipMeta[]): Promise<CloudClipMeta[]> {
  const todo = clips
    .filter((clip) => clipNeedsServerPathCheck(clip) || clipNeedsServerMeasure(clip))
    .slice(0, 6);
  if (todo.length === 0) return clips;
  const updated = new Map<string, CloudClipMeta>();
  const work = Promise.all(
    todo.map(async (clip) => {
      try {
        let next = clip;
        if (clipNeedsServerPathCheck(next)) next = await findAndSaveServerPath(next);
        if (clipNeedsServerMeasure(next)) next = await measureAndSaveCloudClip(next);
        updated.set(clip.id, next);
      } catch {
        /* kitą kartą */
      }
    })
  );
  // Sąrašas niekada nelaukia ilgiau nei biudžetas; kas nespėjo — užsibaigs fone.
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, LIST_FILL_BUDGET_MS))]);
  return clips.map((clip) => updated.get(clip.id) || clip);
}

/**
 * Pasirašytos nuorodos galioja 1 val.; tą pačią nuorodą grąžinam iki 45 min.
 * Taip naršyklė gali panaudoti savo cache (ta pati URL), o ne kaskart iš naujo
 * siųstis video iš Supabase Storage, ir nedarom Storage užklausos kiekvienam klipui.
 */
const SIGNED_URL_TTL_S = 60 * 60;
const SIGNED_URL_REUSE_MS = 45 * 60 * 1000;
const signedUrlCache = new Map<string, { url: string; at: number }>();

export async function signStoragePath(storagePath: string): Promise<string | null> {
  const path = String(storagePath || '').trim();
  if (!path) return null;
  const hit = signedUrlCache.get(path);
  if (hit && Date.now() - hit.at < SIGNED_URL_REUSE_MS) return hit.url;
  const { data, error } = await admin()
    .storage.from(BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_S);
  if (error || !data?.signedUrl) {
    signedUrlCache.delete(path);
    return null;
  }
  if (signedUrlCache.size > 2000) signedUrlCache.clear();
  signedUrlCache.set(path, { url: data.signedUrl, at: Date.now() });
  return data.signedUrl;
}

export async function cloudClipDownloadUrl(orderId: string, clipId: string): Promise<string | null> {
  const clips = await listCloudClips(orderId);
  const clip = clips.find((item) => item.id === clipId);
  if (!clip?.storagePath) return null;
  return signStoragePath(clip.storagePath);
}

export async function deleteCloudClip(orderId: string, clipId: string) {
  const clips = await listCloudClips(orderId);
  const clip = clips.find((item) => item.id === clipId);
  const storagePath = clip?.storagePath || `${orderId}/${clipId}`;
  await admin().storage.from(BUCKET).remove([storagePath]);
  signedUrlCache.delete(storagePath);
  await deleteComment(clipRowId(orderId, clipId));
}
