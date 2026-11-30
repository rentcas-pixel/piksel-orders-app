import {
  clipFitsScreenSize,
  clipSizeFromRecord,
  collectRequiredResolutions,
  evaluateMediaResolutions,
  formatResolution,
  parseResolution,
  readFileResolution,
  resolutionKey,
  type RequiredResolution,
} from '@/lib/media-resolution-check';
import { isOwexxOwner, owexxLinkForScreenId } from '@/lib/owexx-screen-codes';
import { owexxLivePushEnabled } from '@/lib/owexx-live-push';
import { PocketBaseService } from '@/lib/pocketbase';
import { isPlaySandboxHost } from '@/lib/play-sandbox-paths';
import { supabase } from '@/lib/supabase';
import { isTestOrder } from '@/lib/test-orders';
import {
  deleteCloudClip,
  fetchCloudClipBlob,
  fetchCloudClips,
  invalidateCloudClipList,
  saveCloudClipMeta,
  uploadCloudClip,
  type CloudClipRecord,
} from '@/lib/play-cloud-client';
import type { Order } from '@/types';

const DB_NAME = 'piksel-order-clips';
const DB_VERSION = 1;
const STORE = 'clips';
const PLAYER_MEDIA_ORIGIN = 'https://player.piksel.lt';

/**
 * Klipai, kuriuos operatorius ką tik ištrynė šiame lange.
 * Lėtas IndexedDB / debesies atsakymas jų negrąžina atgal.
 */
const removedClipIds = new Set<string>();

export function keepListedClips<T extends { id: string }>(
  clips: T[],
  removedIds: ReadonlySet<string>
): T[] {
  if (removedIds.size === 0) return clips;
  return clips.filter((clip) => !removedIds.has(String(clip.id)));
}

function isClipRemoved(id: string): boolean {
  return removedClipIds.has(String(id));
}

export function isClipPendingRemoval(id: string): boolean {
  return isClipRemoved(id);
}

const AWAITING_CLOUD_MS = 10 * 60 * 1000;

/**
 * Klipas ką tik įkeltas šiame kompiuteryje ir dar gali nebūti bendrame sąraše.
 * Senas tik vietinis failas juostos nebekelia.
 */
export function clipIsAwaitingCloud(
  clip: { createdAt?: string | null; uploadedAt?: string | null },
  now = Date.now()
): boolean {
  const stamp = Date.parse(String(clip.createdAt || clip.uploadedAt || ''));
  if (!Number.isFinite(stamp)) return false;
  const age = now - stamp;
  return age >= -60_000 && age < AWAITING_CLOUD_MS;
}

/** Kur operatorius įkėlė klipą — ne failo mime. */
export type ClipUploadKind = 'static' | 'video';

export type ScreenMediaKind = ClipUploadKind | 'unknown';

export type OrderClipScreen = {
  id?: string;
  name: string;
  city?: string;
  resolution?: string | null;
  owner?: string | null;
  partnerName?: string | null;
  /** Skaičiuoklė: Statinis | Video */
  type?: string | null;
};

export type OrderClipRecord = {
  id: string;
  orderId: string;
  filename: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  resolutionKey: string | null;
  resolutionLabel: string | null;
  /** Video zona vs Statinis zona */
  uploadKind: ClipUploadKind;
  createdAt: string;
  /** Kada failas įkeltas šiame kompe. Seni įrašai šio lauko neturi. */
  uploadedAt?: string;
  /** Kada failas realiai nusileido į player serverį. Kelias be šio laiko — ne laikas. */
  onServerAt?: string;
  /** Kada Live publikacija įrašė šį klipą į ekranus. */
  onScreensAt?: string;
  /** Tikras failo pokytis nuo dabar: naujas arba pakeistas. Tuščia, jei niekas nesikeitė. */
  fileChange?: {
    kind: 'added' | 'replaced';
    at: string;
  };
  /** Optional override — jei nėra, Live naudoja order.from / order.to */
  displayFrom?: string;
  displayTo?: string;
  /**
   * Optional override — kuriems plano ekranams rodyti (tik match’inantys).
   * Jei nėra — visi auto-match’inti pagal rezoliuciją/tipą.
   * Tuščias sąrašas kartu su displayScreensManual reiškia: šiam klipui ekranų nėra.
   */
  displayScreenNames?: string[];
  /** Rankinis ekranų pasirinkimas. Be šio ženklo tuščias sąrašas reiškia visus tinkamus. */
  displayScreensManual?: boolean;
  /** Po įkėlimo į player.piksel.lt — Live tik playlist, be pakartotinio upload. */
  serverPath?: string;
  serverMediaId?: string;
  /** Failas jau yra debesyje (Supabase storage kelias). */
  cloudPath?: string;
  /** Kada šio klipo datos / ekranai paskutinį kartą išsaugoti. Naujesnis debesies įrašas laimi. */
  metaUpdatedAt?: string;
  blob?: Blob;
  previewUrl?: string;
};

export type ClipDisplayRange = {
  from: string;
  to: string;
};

/** Efektyvus klipo rodymo langas (override arba kampanijos periodas). */
export function resolveClipDisplayRange(
  clip: Pick<OrderClipRecord, 'displayFrom' | 'displayTo'>,
  order: { from?: string | null; to?: string | null }
): ClipDisplayRange {
  return {
    from: String(clip.displayFrom || order.from || '').trim(),
    to: String(clip.displayTo || order.to || '').trim(),
  };
}

export function clipHasCustomDisplayRange(
  clip: Pick<OrderClipRecord, 'displayFrom' | 'displayTo'>
): boolean {
  return Boolean(
    String(clip.displayFrom || '').trim() || String(clip.displayTo || '').trim()
  );
}

export function clipHasCustomDisplayScreens(
  clip: Pick<OrderClipRecord, 'displayScreenNames'>
): boolean {
  return Array.isArray(clip.displayScreenNames) && clip.displayScreenNames.length > 0;
}

/** Ar klipas turi custom datas ir/ar ekranus. */
export function clipHasCustomSchedule(
  clip: Pick<OrderClipRecord, 'displayFrom' | 'displayTo' | 'displayScreenNames'>
): boolean {
  return clipHasCustomDisplayRange(clip) || clipHasCustomDisplayScreens(clip);
}

export function clipRemotePreviewUrl(
  clip: Pick<OrderClipRecord, 'serverPath'>
): string | undefined {
  const path = String(clip.serverPath || '').trim();
  if (!path) return undefined;
  if (/^https?:\/\//i.test(path)) return path;
  return `${PLAYER_MEDIA_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Plano ekranai, kuriems šis klipas tinka (rezoliucija + tipas). */
export function compatibleScreensForClip(
  clip: Pick<OrderClipRecord, 'resolutionKey' | 'uploadKind' | 'mimeType' | 'width' | 'height'>,
  screens: OrderClipScreen[]
): OrderClipScreen[] {
  const clipKind = resolveClipUploadKind(clip);
  const clipSize = clipSizeFromRecord(clip);
  if (!clipSize) return [];
  const out: OrderClipScreen[] = [];
  const seen = new Set<string>();
  for (const screen of screens) {
    const size = parseResolution(screen.resolution);
    if (!size) continue;
    if (!clipFitsScreenSize(clipSize, size)) continue;
    if (!clipFitsScreen(clipKind, screenMediaKind(screen))) continue;
    const name = String(screen.name || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(screen);
  }
  return out;
}

/**
 * Owexx gauna klipą tik tada, kai jis tinka visiems jų ekranams užsakyme.
 * Vienam ekranui paliktas klipas sulaikomas: jų API negali priskirti vieno failo vienam ekranui.
 */
export function owexxClipSendDecision(
  clip: Pick<
    OrderClipRecord,
    | 'resolutionKey'
    | 'uploadKind'
    | 'mimeType'
    | 'width'
    | 'height'
    | 'displayScreenNames'
    | 'displayScreensManual'
    | 'filename'
  >,
  screens: OrderClipScreen[]
): 'send' | 'hold' | 'skip' {
  const clipSize = clipSizeFromRecord(clip);
  if (!clipSize) return clipScreensAreManual(clip) ? 'hold' : 'send';
  const compatible = compatibleScreensForClip(clip, screens);
  const owexx = compatible.filter((screen) => {
    const owner = String(screen.owner || screen.partnerName || '');
    return isOwexxOwner(owner) || Boolean(owexxLinkForScreenId(String(screen.id || '')));
  });
  if (owexx.length === 0) return 'skip';
  const names = resolveClipDisplayScreens(
    clip,
    compatible.map((screen) => String(screen.name || '').trim()).filter(Boolean)
  );
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const covered = owexx.filter((screen) =>
    wanted.has(String(screen.name || '').trim().toLowerCase())
  );
  return covered.length === owexx.length ? 'send' : 'hold';
}

export function clipScreensAreManual(
  clip: Pick<OrderClipRecord, 'displayScreenNames' | 'displayScreensManual'>
): boolean {
  return clip.displayScreensManual === true || clipHasCustomDisplayScreens(clip);
}

/** Ta pati raiška ir tipas — tada ant klipo atsiranda ekranų ikona. */
export function clipScreenGroupKey(
  clip: Pick<OrderClipRecord, 'resolutionKey' | 'width' | 'height' | 'uploadKind' | 'mimeType' | 'filename'>
): string {
  const size = clipSizeFromRecord(clip);
  if (!size) return '';
  const key = String(clip.resolutionKey || resolutionKey(size)).trim();
  if (!key) return '';
  return `${resolveClipUploadKind(clip)}|${key}`;
}

export function clipCanPickScreens<
  T extends Pick<OrderClipRecord, 'resolutionKey' | 'width' | 'height' | 'uploadKind' | 'mimeType' | 'filename'>,
>(clip: T, clips: T[]): boolean {
  const key = clipScreenGroupKey(clip);
  if (!key) return false;
  let count = 0;
  for (const item of clips) {
    if (clipScreenGroupKey(item) !== key) continue;
    count += 1;
    if (count > 1) return true;
  }
  return false;
}

/** Efektyvūs ekranai: rankinis sąrašas, arba visi auto-match. */
export function resolveClipDisplayScreens(
  clip: Pick<OrderClipRecord, 'displayScreenNames' | 'displayScreensManual'>,
  matchedScreenNames: string[]
): string[] {
  if (!clipScreensAreManual(clip)) return matchedScreenNames;
  if (!clipHasCustomDisplayScreens(clip)) return [];
  const wanted = new Set(
    (clip.displayScreenNames || []).map((n) => String(n || '').trim().toLowerCase()).filter(Boolean)
  );
  return matchedScreenNames.filter((n) => wanted.has(String(n).trim().toLowerCase()));
}

/** Trumpas hintas UI: 03-01–03-07 (mm-dd) */
export function formatClipDisplayRangeHint(range: ClipDisplayRange): string {
  const fmt = (iso: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    return `${m[2]}-${m[3]}`;
  };
  if (!range.from && !range.to) return '';
  if (range.from && range.to) return `${fmt(range.from)}–${fmt(range.to)}`;
  return fmt(range.from || range.to);
}

export function isPikselOwnedScreen(screen: OrderClipScreen): boolean {
  const owner = String(screen.owner || screen.partnerName || '').trim().toLowerCase();
  if (!owner) return true;
  return owner === 'piksel' || owner.includes('piksel');
}

export function pikselScreensOnly(screens: OrderClipScreen[]): OrderClipScreen[] {
  return screens.filter(isPikselOwnedScreen);
}

/** Klipų skirtukas: tik mūsų playeris ir Owexx. Kiti owneriai lieka plane. */
export function isClipDeliveryScreen(screen: OrderClipScreen): boolean {
  if (isPikselOwnedScreen(screen)) return true;
  const owner = String(screen.owner || screen.partnerName || '');
  if (isOwexxOwner(owner)) return true;
  return Boolean(owexxLinkForScreenId(String(screen.id || '')));
}

export function clipDeliveryScreens(screens: OrderClipScreen[]): OrderClipScreen[] {
  return screens.filter(isClipDeliveryScreen);
}

export function isOwexxClipScreen(screen: OrderClipScreen): boolean {
  const owner = String(screen.owner || screen.partnerName || '');
  if (isOwexxOwner(owner)) return true;
  return Boolean(owexxLinkForScreenId(String(screen.id || '')));
}

/** Klipų kortelė. Owexx čia atsiranda tik kai Live kelias į jų sistemą įjungtas. */
export function clipsPanelScreens(
  screens: OrderClipScreen[],
  includeOwexx: boolean
): OrderClipScreen[] {
  const delivery = clipDeliveryScreens(screens);
  if (includeOwexx) return delivery;
  return delivery.filter((screen) => !isOwexxClipScreen(screen));
}

type ManualMediaPlanRow = {
  catalogId?: string;
  name?: string;
  city?: string;
  owner?: string;
  type?: string;
  resolution?: string;
};

/**
 * Užsakymas be Piksel ir Owexx ekranų. Media tada žymima ranka, kaip Hub.
 * Nežinomas owneris nelaikomas „kitu“ — ten gali būti mūsų ekranas.
 */
export function orderUsesManualMediaMark(
  screenIds: string[],
  rows: ManualMediaPlanRow[],
  catalog: Array<{ id?: string; owner?: string }> = []
): boolean {
  const ownerById = new Map(
    catalog.map((screen) => [String(screen.id || '').trim(), String(screen.owner || '').trim()])
  );
  const source: ManualMediaPlanRow[] =
    rows.length > 0
      ? rows
      : screenIds.filter(Boolean).map((id) => ({ catalogId: id }));
  if (source.length === 0) return false;

  const screens = source.map((row) => {
    const id = String(row.catalogId || '').trim();
    const catalogOwner = id ? ownerById.get(id) : '';
    return withKnownScreenOwner({
      id: id || undefined,
      name: row.name || '',
      city: row.city,
      type: row.type,
      resolution: row.resolution,
      owner: (catalogOwner || String(row.owner || '')).trim(),
    });
  });

  if (screens.some((screen) => !String(screen.owner || '').trim())) return false;
  // Kaip Klipų skiltyje: Owexx laikom „mūsų siuntimu“ tik kai Live kelias į Owexx įjungtas.
  return clipsPanelScreens(screens, owexxLivePushEnabled()).length === 0;
}

export function screenMediaKind(screen: {
  type?: string | null;
}): ScreenMediaKind {
  const t = String(screen.type || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (
    t.includes('statin') ||
    t.includes('viaduk') ||
    t === 'static' ||
    t === 'image' ||
    t === 'jpg'
  ) {
    return 'static';
  }
  // Kataloge video = Horizontalus / Vertikalus (orientacija), skaičiuoklėje = Video.
  if (
    t.includes('video') ||
    t.includes('horizontal') ||
    t.includes('vertikal') ||
    t.includes('vertical') ||
    t === 'moving' ||
    t === 'mp4'
  ) {
    return 'video';
  }
  return 'unknown';
}

export function canonicalClipScreenType(raw: string | null | undefined): string | null {
  const kind = screenMediaKind({ type: raw });
  if (kind === 'static') return 'Statinis';
  if (kind === 'video') return 'Video';
  return String(raw || '').trim() || null;
}

export function screenMediaKindLabel(kind: ScreenMediaKind): string {
  if (kind === 'static') return 'statinis';
  if (kind === 'video') return 'video';
  return 'nežinomas';
}

/** Kataloge 3040×240 yra tik viadukai, o jie statiniai. */
function isViaductClipResolution(
  clip: Partial<Pick<OrderClipRecord, 'width' | 'height' | 'resolutionKey'>>
): boolean {
  const size = clipSizeFromRecord(clip);
  return size?.width === 3040 && size?.height === 240;
}

export function resolveClipUploadKind(
  clip: Pick<OrderClipRecord, 'uploadKind' | 'mimeType'> &
    Partial<Pick<OrderClipRecord, 'filename' | 'width' | 'height' | 'resolutionKey'>>
): ClipUploadKind {
  if (isViaductClipResolution(clip)) return 'static';
  const name = String(clip.filename || '');
  if (/stat-/i.test(name)) return 'static';
  if (clip.uploadKind === 'static' || clip.uploadKind === 'video') {
    return clip.uploadKind;
  }
  const mime = String(clip.mimeType || '').toLowerCase();
  if (mime.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(name)) {
    return 'static';
  }
  return 'video';
}

export function clipFitsScreen(
  clipKind: ClipUploadKind,
  screenKind: ScreenMediaKind
): boolean {
  if (screenKind === 'unknown') return true;
  return clipKind === screenKind;
}

function normalizeName(value: string | null | undefined): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export type ClipCatalogRow = {
  id: string;
  name?: string;
  city?: string;
  resolution?: string;
  owner?: string;
  type?: string;
};

function screenNameKeys(name: string | null | undefined, city?: string | null): string[] {
  const n = normalizeName(name);
  const keys = new Set<string>();
  if (n) keys.add(n);
  const c = normalizeName(city);
  if (c && n.endsWith(` ${c}`)) keys.add(n.slice(0, n.length - c.length - 1).trim());
  if (c && n.startsWith(`${c} `)) keys.add(n.slice(c.length + 1).trim());
  return [...keys].filter(Boolean);
}

export function findCatalogMatch(
  screen: Pick<OrderClipScreen, 'id' | 'name' | 'city' | 'resolution' | 'type'>,
  catalog: ClipCatalogRow[]
): ClipCatalogRow | undefined {
  if (screen.id) {
    const byId = catalog.find((row) => String(row.id) === String(screen.id));
    if (byId) return byId;
  }

  const keys = screenNameKeys(screen.name, screen.city);
  const city = normalizeName(screen.city);
  const nameMatches = catalog.filter((row) => {
    const catalogName = normalizeName(row.name);
    if (!catalogName) return false;
    if (keys.includes(catalogName)) return true;
    return keys.some(
      (key) => key.startsWith(`${catalogName} `) || catalogName.startsWith(`${key} `)
    );
  });
  if (nameMatches.length === 0) return undefined;
  const cityMatches = city
    ? nameMatches.filter((row) => normalizeName(row.city) === city)
    : [];
  const pool = cityMatches.length > 0 ? cityMatches : nameMatches;
  return pickCatalogRow(screen, pool);
}

function catalogResolutionKey(value: string | null | undefined): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[.\s×x]/g, '');
}

function pickCatalogRow(
  screen: Pick<OrderClipScreen, 'resolution' | 'type'>,
  rows: ClipCatalogRow[]
): ClipCatalogRow | undefined {
  if (rows.length === 1) return rows[0];
  const wanted = catalogResolutionKey(screen.resolution);
  if (wanted) {
    const byResolution = rows.filter((row) => catalogResolutionKey(row.resolution) === wanted);
    if (byResolution.length === 1) return byResolution[0];
    if (byResolution.length === 0) return undefined;
    rows = byResolution;
  }
  const type = String(screen.type || '');
  if (/horizontal/i.test(type)) {
    return rows.find((row) => /horizontal/i.test(String(row.type || ''))) || rows[0];
  }
  if (/viaduk/i.test(type)) {
    return rows.find((row) => /viaduk/i.test(String(row.type || ''))) || rows[0];
  }
  return rows[0];
}

/** Du Ateities: viadukas yra Owexx, horizontalus ekranas yra Piksel. */
export function withKnownScreenOwner<T extends OrderClipScreen>(screen: T): T {
  if (normalizeName(screen.name) !== 'ateities') return screen;
  const id = String(screen.id || '');
  const resolution = catalogResolutionKey(screen.resolution);
  const type = String(screen.type || '');
  if (id === 'lt01042ateities' || resolution === '1152576' || /horizontal/i.test(type)) {
    return { ...screen, owner: 'Piksel' };
  }
  if (id === '641rcg36nnq3i9x' || resolution === '3040240' || /viaduk/i.test(type)) {
    return { ...screen, owner: 'Owexx' };
  }
  return screen;
}

/** Katalogo owner visada laimi — plane kartais klaidingai būna Piksel. */
export function applyCatalogToScreens(
  screens: OrderClipScreen[],
  catalog: ClipCatalogRow[]
): OrderClipScreen[] {
  const mapped =
    screens.length === 0 || catalog.length === 0
      ? screens
      : screens.map((screen) => {
          const match = findCatalogMatch(screen, catalog);
          if (!match) return screen;
          const matchedById = Boolean(screen.id) && String(match.id) === String(screen.id);
          const sameName = catalog.filter((row) => {
            const catalogName = normalizeName(row.name);
            return catalogName && screenNameKeys(screen.name, screen.city).includes(catalogName);
          });
          const catalogSpec = matchedById || sameName.length === 1;
          return {
            ...screen,
            id: screen.id || match.id,
            resolution: (catalogSpec ? match.resolution : null) || screen.resolution || match.resolution || null,
            owner: match.owner || screen.owner || null,
            type: canonicalClipScreenType((catalogSpec ? match.type : null) || screen.type || match.type),
          };
        });
  return mapped.map(withKnownScreenOwner);
}

const CATALOG_TTL_MS = 5 * 60 * 1000;
const CATALOG_TIMEOUT_MS = 4000;
let catalogCache: { at: number; rows: ClipCatalogRow[] } | null = null;
let catalogInflight: Promise<ClipCatalogRow[]> | null = null;

function clipCatalogRowsFromUnknown(rows: unknown): ClipCatalogRow[] {
  if (!Array.isArray(rows)) return [];
  const mapped: ClipCatalogRow[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const id = String(r.id || '').trim();
    if (!id) continue;
    mapped.push({
      id,
      name: typeof r.name === 'string' ? r.name : undefined,
      city: typeof r.city === 'string' ? r.city : undefined,
      resolution: typeof r.resolution === 'string' ? r.resolution : undefined,
      owner: typeof r.owner === 'string' ? r.owner : undefined,
      type: typeof r.type === 'string' ? r.type : undefined,
    });
  }
  return mapped;
}

async function loadPlayClipCatalog(signal: AbortSignal): Promise<ClipCatalogRow[]> {
  const response = await fetch('/api/play-screen-catalog', {
    cache: 'no-store',
    signal,
  });
  if (!response.ok) return [];
  return clipCatalogRowsFromUnknown(await response.json());
}

async function loadHubClipCatalog(signal: AbortSignal): Promise<ClipCatalogRow[]> {
  const { data, error } = await supabase
    .from('screens')
    .select('id,name,city,resolution,owner,type')
    .eq('is_active', true)
    .abortSignal(signal);
  if (error || !Array.isArray(data)) return [];
  return data as ClipCatalogRow[];
}

/** Ekranų katalogas (su savininkais) – pvz. „tik partnerių ekranai“ nustatymui sąraše. */
export function loadScreenOwnerCatalog(): Promise<Array<{ id?: string; owner?: string }>> {
  return loadClipCatalog();
}

async function loadClipCatalog(): Promise<ClipCatalogRow[]> {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
    return catalogCache.rows;
  }
  if (catalogInflight) return catalogInflight;

  catalogInflight = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CATALOG_TIMEOUT_MS);
      try {
        const playHost =
          typeof window !== 'undefined' && isPlaySandboxHost(window.location.host);
        const rows = playHost
          ? await loadPlayClipCatalog(controller.signal)
          : await loadHubClipCatalog(controller.signal);
        if (rows.length === 0) return catalogCache?.rows || [];
        catalogCache = { at: Date.now(), rows };
        return rows;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return catalogCache?.rows || [];
    } finally {
      catalogInflight = null;
    }
  })();

  return catalogInflight;
}

/** Papildo ekranus owner/resolution/type iš Supabase katalogo. */
export async function enrichScreensFromCatalog(
  screens: OrderClipScreen[]
): Promise<OrderClipScreen[]> {
  if (screens.length === 0) return screens;
  const catalog = await loadClipCatalog();
  if (catalog.length === 0) return screens;
  return applyCatalogToScreens(screens, catalog);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB nepasiekiamas'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error || new Error('IndexedDB klaida'));
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('orderId', 'orderId', { unique: false });
      }
    };
  });
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function waitForTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB klaida'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB aborted'));
  });
}

function guessClipMime(file: File): string {
  if (file.type) return file.type;
  if (/\.(mp4|m4v)$/i.test(file.name)) return 'video/mp4';
  if (/\.mov$/i.test(file.name)) return 'video/quicktime';
  if (/\.webm$/i.test(file.name)) return 'video/webm';
  if (/\.jpe?g$/i.test(file.name)) return 'image/jpeg';
  if (/\.png$/i.test(file.name)) return 'image/png';
  if (/\.webp$/i.test(file.name)) return 'image/webp';
  if (/\.gif$/i.test(file.name)) return 'image/gif';
  return 'application/octet-stream';
}

async function readStoredClip(
  clipId: string
): Promise<(OrderClipRecord & { blob?: Blob }) | undefined> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    return (await idbRequest(tx.objectStore(STORE).get(String(clipId)))) as
      | (OrderClipRecord & { blob?: Blob })
      | undefined;
  } finally {
    db.close();
  }
}

async function rememberCloudPath(clipId: string, cloudPath: string): Promise<void> {
  if (isClipRemoved(clipId)) return;
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const done = waitForTransaction(tx);
    const store = tx.objectStore(STORE);
    const existing = (await idbRequest(store.get(String(clipId)))) as
      | (OrderClipRecord & { blob?: Blob })
      | undefined;
    if (existing) store.put({ ...existing, cloudPath });
    await done;
  } finally {
    db.close();
  }
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function orderClipFromCloud(clip: CloudClipRecord): OrderClipRecord {
  const uploadKind = resolveClipUploadKind({
    uploadKind: clip.uploadKind === 'static' || clip.uploadKind === 'video' ? clip.uploadKind : ('' as ClipUploadKind),
    mimeType: String(clip.mimeType || ''),
    filename: String(clip.filename || ''),
    width: numberOrNull(clip.width) ?? undefined,
    height: numberOrNull(clip.height) ?? undefined,
    resolutionKey: textOrNull(clip.resolutionKey),
  });
  const names = Array.isArray(clip.displayScreenNames)
    ? clip.displayScreenNames.map((name) => String(name || '').trim()).filter(Boolean)
    : [];
  const change = clip.fileChange;
  const fileChange =
    change &&
    typeof change === 'object' &&
    ((change as { kind?: unknown }).kind === 'added' || (change as { kind?: unknown }).kind === 'replaced')
      ? {
          kind: (change as { kind: 'added' | 'replaced' }).kind,
          at: String((change as { at?: unknown }).at || ''),
        }
      : null;

  return {
    id: String(clip.id),
    orderId: String(clip.orderId),
    filename: String(clip.filename || ''),
    mimeType: String(clip.mimeType || 'application/octet-stream'),
    width: numberOrNull(clip.width),
    height: numberOrNull(clip.height),
    resolutionKey: textOrNull(clip.resolutionKey),
    resolutionLabel: textOrNull(clip.resolutionLabel),
    uploadKind,
    createdAt: typeof clip.createdAt === 'string' ? clip.createdAt : new Date().toISOString(),
    ...(typeof clip.uploadedAt === 'string' ? { uploadedAt: clip.uploadedAt } : {}),
    ...(typeof clip.onServerAt === 'string' ? { onServerAt: clip.onServerAt } : {}),
    ...(typeof clip.onScreensAt === 'string' ? { onScreensAt: clip.onScreensAt } : {}),
    ...(fileChange?.at ? { fileChange } : {}),
    ...(typeof clip.displayFrom === 'string' ? { displayFrom: clip.displayFrom } : {}),
    ...(typeof clip.displayTo === 'string' ? { displayTo: clip.displayTo } : {}),
    ...(names.length ? { displayScreenNames: names } : {}),
    ...(clip.displayScreensManual === true ? { displayScreensManual: true } : {}),
    ...(typeof clip.serverPath === 'string' ? { serverPath: clip.serverPath } : {}),
    ...(typeof clip.serverMediaId === 'string' ? { serverMediaId: clip.serverMediaId } : {}),
    cloudPath: clip.storagePath,
  };
}

function saveCloudMetaUnlessRemoved(record: OrderClipRecord): void {
  if (isClipRemoved(record.id) || !record.orderId) return;
  void saveCloudClipMeta(record)
    .then(() => {
      if (isClipRemoved(record.id)) void deleteCloudClip(record.orderId, record.id);
    })
    .catch(() => {});
}

const cloudUploadInflight = new Set<string>();
const cloudUploadRetryAfter = new Map<string, number>();

function queueCloudClipUpload(record: OrderClipRecord & { blob?: Blob }): void {
  const id = String(record.id || '');
  if (!id || !record.blob || record.cloudPath || isClipRemoved(id)) return;
  if (cloudUploadInflight.has(id)) return;
  if ((cloudUploadRetryAfter.get(id) || 0) > Date.now()) return;
  cloudUploadInflight.add(id);
  void (async () => {
    try {
      const path = await uploadCloudClip(record);
      if (!path || isClipRemoved(id)) {
        if (path) await deleteCloudClip(record.orderId, id);
        cloudUploadRetryAfter.set(id, Date.now() + 20_000);
        return;
      }
      const latest = await readStoredClip(id);
      if (!latest || isClipRemoved(id)) {
        await deleteCloudClip(record.orderId, id);
        return;
      }
      await rememberCloudPath(id, path);
      if (isClipRemoved(id)) {
        await deleteCloudClip(record.orderId, id);
        return;
      }
      await saveCloudClipMeta({ ...latest, cloudPath: path });
      invalidateCloudClipList(record.orderId);
      cloudUploadRetryAfter.delete(id);
      if (isClipRemoved(id)) await deleteCloudClip(record.orderId, id);
    } catch {
      cloudUploadRetryAfter.set(id, Date.now() + 20_000);
    } finally {
      cloudUploadInflight.delete(id);
    }
  })();
}

async function readLocalClipRows(
  orderId: string
): Promise<Array<OrderClipRecord & { blob?: Blob }>> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    const index = tx.objectStore(STORE).index('orderId');
    return (await idbRequest(index.getAll(String(orderId)))) as Array<
      OrderClipRecord & { blob?: Blob }
    >;
  } finally {
    db.close();
  }
}

function viewFromRows(
  rows: Array<OrderClipRecord & { blob?: Blob }>,
  remoteById: Map<string, CloudClipRecord>
): OrderClipRecord[] {
  return keepListedClips(rows, removedClipIds)
    .map((row) => {
      const uploadKind = resolveClipUploadKind(row);
      const remotePreview = clipRemotePreviewUrl(row);
      const cloud = remoteById.get(String(row.id));
      const { blob, ...rest } = fillMissingClipFacts(row, cloud);
      return {
        ...rest,
        uploadKind,
        cloudPath: rest.cloudPath || cloud?.storagePath,
        previewUrl: remotePreview || (blob ? URL.createObjectURL(blob) : cloud?.previewUrl),
      };
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function deleteLocalClip(clipId: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const done = waitForTransaction(tx);
    tx.objectStore(STORE).delete(String(clipId));
    await done;
  } finally {
    db.close();
  }
}

export async function loadOrderClipBlob(clipId: string): Promise<Blob | null> {
  const row = await readStoredClip(clipId);
  if (row?.blob) return row.blob;
  if (!row?.orderId || !row.cloudPath) return null;
  const blob = await fetchCloudClipBlob(row.orderId, clipId);
  if (!blob) return null;
  await putOrderClipRecord({ ...row, blob });
  return blob;
}

function clipMetaStamp(value: unknown): number {
  const stamp = Date.parse(String(value || ''));
  return Number.isNaN(stamp) ? 0 : stamp;
}

/**
 * Užpildo vietinio įrašo tuščius faktus (rezoliucija, serverio kelias) iš debesies,
 * nepriklausomai nuo datų. Kitaip sena/pusinė vietinė kopija vienoje naršyklėje
 * rodo „rezoliucija nežinoma · tik šiame kompe“, nors kitur tas pats klipas pilnas.
 */
export function fillMissingClipFacts<T extends OrderClipRecord>(
  row: T,
  cloud: CloudClipRecord | undefined
): T {
  if (!cloud) return row;
  const remote = orderClipFromCloud(cloud);
  let next: T | null = null;
  const fill = <K extends keyof OrderClipRecord>(key: K) => {
    const value = remote[key];
    if (value == null || value === '' || value === 0) return;
    const current = (next ?? row)[key];
    if (current != null && current !== '' && current !== 0) return;
    if (!next) next = { ...row };
    (next as OrderClipRecord)[key] = value;
  };
  const serverMeasured = typeof cloud.serverMeasuredAt === 'string';
  const differs = row.width !== remote.width || row.height !== remote.height;
  if (serverMeasured && remote.width && remote.height && differs) {
    // Serverio išmatuota rezoliucija — viena tiesa visiems kompiuteriams.
    next = {
      ...row,
      width: remote.width,
      height: remote.height,
      resolutionKey: remote.resolutionKey,
      resolutionLabel: remote.resolutionLabel,
    };
  } else if (!(row.width && row.height) && remote.width && remote.height) {
    fill('width');
    fill('height');
    fill('resolutionKey');
    fill('resolutionLabel');
  }
  fill('serverPath');
  fill('serverMediaId');
  fill('onServerAt');
  fill('cloudPath');
  return next ?? row;
}

function copyRemoteClipMeta<T extends OrderClipRecord>(row: T, cloud: CloudClipRecord): T {
  const remote = orderClipFromCloud(cloud);
  const next = { ...row };
  next.filename = remote.filename || row.filename;
  next.mimeType = remote.mimeType || row.mimeType;
  next.uploadKind = remote.uploadKind;
  if (remote.width) next.width = remote.width;
  if (remote.height) next.height = remote.height;
  if (remote.resolutionKey) next.resolutionKey = remote.resolutionKey;
  if (remote.resolutionLabel) next.resolutionLabel = remote.resolutionLabel;
  if (remote.displayFrom) next.displayFrom = remote.displayFrom;
  else delete next.displayFrom;
  if (remote.displayTo) next.displayTo = remote.displayTo;
  else delete next.displayTo;
  if (remote.displayScreenNames?.length) next.displayScreenNames = remote.displayScreenNames;
  else delete next.displayScreenNames;
  if (remote.displayScreensManual) next.displayScreensManual = true;
  else delete next.displayScreensManual;
  if (remote.fileChange) next.fileChange = remote.fileChange;
  else delete next.fileChange;
  if (remote.serverPath) next.serverPath = remote.serverPath;
  if (remote.serverMediaId) next.serverMediaId = remote.serverMediaId;
  if (remote.onServerAt) next.onServerAt = remote.onServerAt;
  if (remote.cloudPath) next.cloudPath = remote.cloudPath;
  if (typeof cloud.metaUpdatedAt === 'string') next.metaUpdatedAt = cloud.metaUpdatedAt;
  return next;
}

function sharedLocalRows(
  rows: Array<OrderClipRecord & { blob?: Blob }>,
  remote: CloudClipRecord[] | null | undefined
): Array<OrderClipRecord & { blob?: Blob }> {
  if (remote == null) return rows;
  const remoteIds = new Set(remote.map((clip) => String(clip.id)));
  return rows.filter((row) => {
    const id = String(row.id);
    if (remoteIds.has(id) || cloudUploadInflight.has(id)) return true;
    return clipIsAwaitingCloud(row);
  });
}

export async function listOrderClips(
  orderId: string,
  onPartial?: (clips: OrderClipRecord[], update?: { remoteReady: boolean }) => void,
  options?: { signPreviews?: boolean; queueMissingUploads?: boolean; fresh?: boolean }
): Promise<OrderClipRecord[]> {
  const loaded: {
    local: Array<OrderClipRecord & { blob?: Blob }>;
    remote: CloudClipRecord[] | null | undefined;
    localReady: boolean;
  } = { local: [], remote: undefined, localReady: false };

  const emit = () => {
    if (!onPartial) return;
    const remoteReady = loaded.remote !== undefined;
    const remoteById = new Map((loaded.remote || []).map((clip) => [String(clip.id), clip]));
    if (loaded.localReady) {
      const localSource = remoteReady
        ? loaded.local
        : loaded.local.filter(
            (row) => cloudUploadInflight.has(String(row.id)) || clipIsAwaitingCloud(row)
          );
      if (!remoteReady && localSource.length === 0) return;
      const localRows = sharedLocalRows(localSource, loaded.remote);
      const localIds = new Set(localRows.map((row) => String(row.id)));
      const extras = keepListedClips(loaded.remote || [], removedClipIds)
        .filter((clip) => !localIds.has(String(clip.id)))
        .map((clip) => orderClipFromCloud(clip));
      onPartial(viewFromRows([...localRows, ...extras], remoteById), { remoteReady });
      return;
    }
    if (loaded.remote && loaded.remote.length) {
      onPartial(
        viewFromRows(
          keepListedClips(loaded.remote, removedClipIds).map((clip) => orderClipFromCloud(clip)),
          remoteById
        ),
        { remoteReady: true }
      );
    }
  };

  await Promise.all([
    readLocalClipRows(orderId).then((rows) => {
      for (const row of rows) {
        if (isClipRemoved(row.id)) void deleteLocalClip(row.id);
      }
      loaded.local = keepListedClips(rows, removedClipIds);
      loaded.localReady = true;
      if (loaded.local.length > 0 || loaded.remote !== undefined) emit();
    }),
    fetchCloudClips(orderId, {
      signPreviews: options?.signPreviews !== false,
      fresh: options?.fresh === true,
    }).then((clips) => {
      loaded.remote = clips;
      if ((clips && clips.length > 0) || loaded.localReady) emit();
    }),
  ]);

  const rows = loaded.local;
  const remoteList = (loaded.remote || []).filter((clip) => !isClipRemoved(clip.id));
  const remoteById = new Map(remoteList.map((clip) => [String(clip.id), clip]));
  const remoteKnown = loaded.remote != null;
  const queueUploads = options?.queueMissingUploads !== false;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (isClipRemoved(row.id)) {
      void deleteLocalClip(row.id);
      continue;
    }
    const cloud = remoteById.get(String(row.id));
    if (cloud && clipMetaStamp(cloud.metaUpdatedAt) > clipMetaStamp(row.metaUpdatedAt)) {
      const patched = copyRemoteClipMeta(row, cloud);
      rows[i] = patched;
      const stored = { ...patched };
      delete stored.previewUrl;
      void putOrderClipRecord(stored);
    } else if (cloud) {
      const filled = fillMissingClipFacts(row, cloud);
      if (filled !== row) {
        rows[i] = filled;
        const stored = { ...filled };
        delete stored.previewUrl;
        void putOrderClipRecord(stored);
      }
    }
    const current = rows[i];
    const awaitingCloud =
      cloudUploadInflight.has(String(current.id)) || clipIsAwaitingCloud(current);
    if (
      queueUploads &&
      remoteKnown &&
      current.blob &&
      !current.cloudPath &&
      !cloud &&
      awaitingCloud
    ) {
      queueCloudClipUpload(current);
    } else if (cloud?.storagePath && current.cloudPath !== cloud.storagePath) {
      void rememberCloudPath(current.id, cloud.storagePath);
    }
  }

  const localIds = new Set(rows.map((row) => String(row.id)));
  for (const clip of remoteList) {
    if (localIds.has(String(clip.id)) || isClipRemoved(clip.id)) continue;
    const stored = orderClipFromCloud(clip);
    await putOrderClipRecord(stored);
    if (!isClipRemoved(stored.id)) rows.push(stored);
  }

  const view = viewFromRows(
    sharedLocalRows(
      rows.filter((row) => !isClipRemoved(row.id)),
      loaded.remote
    ),
    remoteById
  );
  onPartial?.(view, { remoteReady: loaded.remote !== undefined });
  return view;
}

async function putClipRecord(record: OrderClipRecord & { blob: Blob }): Promise<void> {
  await putOrderClipRecord(record);
}

/** Išsaugo klipą be blob (pvz. jau guli player.piksel.lt). */
export async function putOrderClipRecord(
  record: OrderClipRecord & { blob?: Blob }
): Promise<void> {
  if (isClipRemoved(record.id)) return;
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const done = waitForTransaction(tx);
    tx.objectStore(STORE).put(record);
    await done;
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') {
      throw new Error('Naršyklėje nebetelpa tiek klipų. Ištrink senus arba kelk po kelis.');
    }
    throw error;
  } finally {
    db.close();
  }
}

export async function addOrderClip(
  orderId: string,
  file: File,
  uploadKind: ClipUploadKind
): Promise<OrderClipRecord & { blob: Blob }> {
  const mimeType = guessClipMime(file);
  const owned = new Blob([await file.arrayBuffer()], { type: mimeType });
  const uploadedAt = new Date().toISOString();
  const record: OrderClipRecord & { blob: Blob } = {
    id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    orderId: String(orderId),
    filename: file.name,
    mimeType,
    width: null,
    height: null,
    resolutionKey: null,
    resolutionLabel: null,
    uploadKind,
    createdAt: uploadedAt,
    uploadedAt,
    blob: owned,
  };

  await putClipRecord(record);
  queueCloudClipUpload(record);
  return {
    ...record,
    previewUrl: URL.createObjectURL(owned),
  };
}

/**
 * Prijungia klipą, kuris jau guli player.piksel.lt.
 * Failo nekartoja į grotuvą: Live naudoja serverPath.
 */
export async function addOrderClipFromServer(
  orderId: string,
  source: {
    filename: string;
    mimeType: string;
    uploadKind: ClipUploadKind;
    serverPath: string;
    serverMediaId: string;
    width: number;
    height: number;
    onServerAt?: string;
    fileChange?: { kind: 'added' | 'replaced'; at: string };
  }
): Promise<OrderClipRecord> {
  const filename = String(source.filename || '').trim();
  const serverPath = String(source.serverPath || '').trim();
  const serverMediaId = String(source.serverMediaId || '').trim();
  const width = Math.round(source.width);
  const height = Math.round(source.height);
  if (!filename || !serverPath || !serverMediaId) {
    throw new Error('Trūksta Media klipo duomenų');
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new Error('Nepavyko nuskaityti rezoliucijos');
  }
  const changeAt = String(source.fileChange?.at || '').trim();
  const uploadedAt = changeAt || new Date().toISOString();
  const id = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const path = serverPath.startsWith('/') ? serverPath : `/${serverPath}`;
  const record: OrderClipRecord = {
    id,
    orderId: String(orderId),
    filename,
    mimeType: source.mimeType || 'application/octet-stream',
    width,
    height,
    resolutionKey: resolutionKey({ width, height }),
    resolutionLabel: formatResolution({ width, height }),
    uploadKind: source.uploadKind,
    createdAt: uploadedAt,
    uploadedAt,
    onServerAt: source.onServerAt || uploadedAt,
    ...(source.fileChange && changeAt
      ? { fileChange: { kind: source.fileChange.kind, at: changeAt } }
      : {}),
    serverPath: path,
    serverMediaId,
    cloudPath: `${orderId}/${id}`,
  };
  await putOrderClipRecord(record);
  if (!isClipRemoved(record.id)) {
    void saveCloudClipMeta(record)
      .then(() => {
        if (isClipRemoved(record.id)) {
          void deleteCloudClip(record.orderId, record.id);
          return;
        }
        invalidateCloudClipList(record.orderId);
      })
      .catch(() => {});
  }
  return {
    ...record,
    previewUrl: clipRemotePreviewUrl(record),
  };
}

/** Papildo ką tik įkelto klipo rezoliuciją — video metaduomenys gali užtrukti. */
export async function measureOrderClip(
  clip: OrderClipRecord & { blob?: Blob }
): Promise<OrderClipRecord & { blob?: Blob }> {
  if (!clip.blob) return clip;
  const resolution = await readFileResolution(clip.blob as File);
  const measured = {
    ...clip,
    width: resolution.width,
    height: resolution.height,
    resolutionKey: resolution.key,
  };
  const next: OrderClipRecord & { blob: Blob } = {
    ...measured,
    blob: clip.blob,
    resolutionLabel: resolution.label,
    uploadKind: resolveClipUploadKind(measured),
  };
  await putClipRecord(next);
  const stored = await readStoredClip(clip.id);
  if (stored?.cloudPath) saveCloudMetaUnlessRemoved(stored);
  return { ...next, previewUrl: clip.previewUrl || URL.createObjectURL(clip.blob) };
}

export async function removeOrderClip(clipId: string, orderId?: string): Promise<void> {
  const id = String(clipId || '').trim();
  if (!id) return;
  removedClipIds.add(id);
  const ownerId = String(orderId || '').trim();
  let cloudOrderId = ownerId;
  if (!cloudOrderId) {
    const existing = await readStoredClip(id);
    cloudOrderId = String(existing?.orderId || '').trim();
  }
  if (cloudOrderId) {
    const removed = await deleteCloudClip(cloudOrderId, id);
    if (!removed) {
      removedClipIds.delete(id);
      throw new Error('Nepavyko ištrinti klipo');
    }
  }
  try {
    await deleteLocalClip(id);
  } catch {
    void deleteLocalClip(id).catch(() => {});
  }
}

/** Atnaujina klipo metaduomenis (pvz. rodymo datas), blob lieka. */
export async function updateOrderClip(
  clipId: string,
  patch: {
    displayFrom?: string | null;
    displayTo?: string | null;
    displayScreenNames?: string[] | null;
    displayScreensManual?: boolean | null;
  }
): Promise<OrderClipRecord> {
  if (isClipRemoved(clipId)) throw new Error('Klipas nerastas');
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const existing = (await idbRequest(store.get(String(clipId)))) as
      | (OrderClipRecord & { blob?: Blob })
      | undefined;
    if (!existing || isClipRemoved(clipId)) throw new Error('Klipas nerastas');

    const next: OrderClipRecord & { blob?: Blob } = { ...existing };

    if (patch.displayFrom !== undefined) {
      const value = String(patch.displayFrom || '').trim();
      if (value) next.displayFrom = value;
      else delete next.displayFrom;
    }
    if (patch.displayTo !== undefined) {
      const value = String(patch.displayTo || '').trim();
      if (value) next.displayTo = value;
      else delete next.displayTo;
    }
    if (patch.displayScreensManual !== undefined) {
      if (patch.displayScreensManual) next.displayScreensManual = true;
      else delete next.displayScreensManual;
    }
    if (patch.displayScreenNames !== undefined) {
      const names = Array.isArray(patch.displayScreenNames)
        ? [
            ...new Set(
              patch.displayScreenNames
                .map((n) => String(n || '').trim())
                .filter(Boolean)
            ),
          ]
        : [];
      if (names.length) next.displayScreenNames = names;
      else delete next.displayScreenNames;
    }

    if (isClipRemoved(clipId)) throw new Error('Klipas nerastas');
    next.metaUpdatedAt = new Date().toISOString();
    await idbRequest(store.put(next));
    if (next.cloudPath) saveCloudMetaUnlessRemoved(next);

    return {
      ...next,
      uploadKind: resolveClipUploadKind(next),
      previewUrl: next.blob ? URL.createObjectURL(next.blob) : undefined,
    };
  } finally {
    db.close();
  }
}

/** Pažymi, kad failas ką tik nusileido į player.piksel.lt. Laiką rašo tik šiam įkėlimui. */
export async function setOrderClipServer(
  clipId: string,
  server: { mediaId: string; path: string }
): Promise<string | undefined> {
  if (isClipRemoved(clipId)) return undefined;
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const done = waitForTransaction(tx);
    const store = tx.objectStore(STORE);
    const existing = (await idbRequest(store.get(String(clipId)))) as
      | (OrderClipRecord & { blob?: Blob })
      | undefined;
    if (!existing || isClipRemoved(clipId)) {
      await done;
      return undefined;
    }
    const onServerAt = existing.onServerAt || new Date().toISOString();
    const updated = {
      ...existing,
      serverMediaId: server.mediaId,
      serverPath: server.path,
      onServerAt,
    };
    store.put(updated);
    await done;
    // Serverio kelias turi būti bendras — kitaip kitur rodo „dar ne serveryje“.
    if (updated.cloudPath) {
      const { blob: _blob, ...meta } = updated;
      void _blob;
      saveCloudMetaUnlessRemoved(meta);
    }
    return onServerAt;
  } finally {
    db.close();
  }
}

/** Įrašo naujo arba pakeisto failo eilutę. Senų klipų neatgalina. */
export async function setOrderClipFileChange(
  clipId: string,
  fileChange: NonNullable<OrderClipRecord['fileChange']>
): Promise<void> {
  if (isClipRemoved(clipId)) return;
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const done = waitForTransaction(tx);
    const store = tx.objectStore(STORE);
    const existing = (await idbRequest(store.get(String(clipId)))) as
      | (OrderClipRecord & { blob?: Blob })
      | undefined;
    if (!existing || isClipRemoved(clipId)) {
      await done;
      return;
    }
    store.put({ ...existing, fileChange });
    await done;
  } finally {
    db.close();
  }
}

/** Po sėkmingo Live — tik tiems klipams, kurie tikrai išėjo į ekranus. */
export async function markOrderClipsOnScreens(clipIds: string[], at: string): Promise<void> {
  const ids = [...new Set(clipIds.map((id) => String(id || '').trim()).filter(Boolean))];
  const stampedAt = String(at || '').trim();
  if (!ids.length || !stampedAt) return;
  for (const id of ids) {
    if (isClipRemoved(id)) continue;
    const db = await openDb();
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const done = waitForTransaction(tx);
      const store = tx.objectStore(STORE);
      const existing = (await idbRequest(store.get(id))) as
        | (OrderClipRecord & { blob?: Blob })
        | undefined;
      if (!existing || isClipRemoved(id)) {
        await done;
        continue;
      }
      store.put({ ...existing, onScreensAt: stampedAt });
      await done;
    } finally {
      db.close();
    }
  }
}

export function revokeClipPreviewUrls(clips: OrderClipRecord[]): void {
  for (const clip of clips) {
    if (clip.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(clip.previewUrl);
  }
}

export function buildPikselRequirements(screens: OrderClipScreen[]): RequiredResolution[] {
  return collectRequiredResolutions(pikselScreensOnly(screens));
}

export function buildPlanRequirements(screens: OrderClipScreen[]): RequiredResolution[] {
  return collectRequiredResolutions(screens);
}

export type MissingMediaRequirement = {
  key: string;
  label: string;
  mediaKind: ScreenMediaKind;
  screenNames: string[];
};

type ClipMatchAssignment = {
  clipId: string;
  filename: string;
  resolutionKey: string;
  resolutionLabel: string;
  uploadKind: ClipUploadKind;
  screenNames: string[];
};

type ClipMismatch = {
  clipId: string;
  filename: string;
  resolutionLabel: string;
  reason: string;
};

function evaluateClipsAgainstScreens(
  targetScreens: OrderClipScreen[],
  clips: OrderClipRecord[]
) {
  const screensWithRes = targetScreens.filter((s) => parseResolution(s.resolution));
  const missingScreenResolutions =
    targetScreens.length > 0 && screensWithRes.length === 0;

  const matchedAssignments: ClipMatchAssignment[] = [];
  const coveredScreenNames = new Set<string>();

  for (const clip of clips) {
    const clipKind = resolveClipUploadKind(clip);
    const clipSize = clipSizeFromRecord(clip);
    if (!clipSize) continue;
    const autoNames: string[] = [];
    for (const screen of screensWithRes) {
      const size = parseResolution(screen.resolution);
      if (!size) continue;
      if (!clipFitsScreenSize(clipSize, size)) continue;
      if (!clipFitsScreen(clipKind, screenMediaKind(screen))) continue;
      const name = String(screen.name || '').trim();
      if (name) autoNames.push(name);
    }
    const screenNames = resolveClipDisplayScreens(clip, autoNames);
    for (const name of screenNames) coveredScreenNames.add(name);
    if (screenNames.length) {
      matchedAssignments.push({
        clipId: clip.id,
        filename: clip.filename,
        resolutionKey: clip.resolutionKey || resolutionKey(clipSize),
        resolutionLabel: clip.resolutionLabel || clip.resolutionKey || formatResolution(clipSize),
        uploadKind: clipKind,
        screenNames,
      });
    }
  }

  const unmatchedClips: ClipMismatch[] = clips
    .filter((clip) => !matchedAssignments.some((m) => m.clipId === clip.id))
    .map((clip) => {
      const clipKind = resolveClipUploadKind(clip);
      let reason = 'Neatitinka nė vieno plano ekrano';
      const clipSize = clipSizeFromRecord(clip);
      if (!clipSize) {
        reason = 'Nepavyko nuskaityti rezoliucijos';
      } else {
        const sameRes = screensWithRes.filter((screen) => {
          const size = parseResolution(screen.resolution);
          return size && clipFitsScreenSize(clipSize, size);
        });
        if (sameRes.length && !sameRes.some((s) => clipFitsScreen(clipKind, screenMediaKind(s)))) {
          reason =
            clipKind === 'static'
              ? 'Yra ta rezoliucija, bet tik Video ekranams'
              : 'Yra ta rezoliucija, bet tik Statiniams ekranams';
        }
      }
      return {
        clipId: clip.id,
        filename: clip.filename,
        resolutionLabel: clip.resolutionLabel || 'nežinoma',
        reason,
      };
    });

  /** Trūkumai grupuojami rezoliucija + tipas */
  const missingMap = new Map<string, MissingMediaRequirement>();
  for (const screen of screensWithRes) {
    const name = String(screen.name || '').trim();
    if (!name || coveredScreenNames.has(name)) continue;
    const size = parseResolution(screen.resolution)!;
    const resKey = resolutionKey(size);
    const mediaKind = screenMediaKind(screen);
    const key = `${resKey}|${mediaKind}`;
    const existing = missingMap.get(key);
    if (existing) {
      if (!existing.screenNames.includes(name)) existing.screenNames.push(name);
    } else {
      missingMap.set(key, {
        key,
        label: `${formatResolution(size)} · ${screenMediaKindLabel(mediaKind)}`,
        mediaKind,
        screenNames: [name],
      });
    }
  }
  const missing = [...missingMap.values()];

  const coveredClipIds = [...new Set(matchedAssignments.map((item) => item.clipId))];
  const hasMatchingClips = coveredClipIds.length > 0 && coveredScreenNames.size > 0;
  const isComplete =
    screensWithRes.length > 0 &&
    screensWithRes.every((s) => coveredScreenNames.has(String(s.name || '').trim()));

  /** Senas result shape — UI / Live coveredCount */
  const legacyRequired = collectRequiredResolutions(targetScreens);
  const clipResults = clips.map((clip) => ({
    fileName: clip.filename,
    width: clip.width,
    height: clip.height,
    key: clip.resolutionKey,
    label: clip.resolutionLabel,
  }));
  const legacyEval = evaluateMediaResolutions(legacyRequired, clipResults);
  const coveredKeys = legacyRequired
    .map((r) => r.key)
    .filter((key) =>
      screensWithRes.some((screen) => {
        const size = parseResolution(screen.resolution);
        if (!size || resolutionKey(size) !== key) return false;
        return coveredScreenNames.has(String(screen.name || '').trim());
      })
    );

  const result = {
    ...legacyEval,
    coveredKeys,
    missing: missing.map((m) => ({
      key: m.key,
      label: m.label,
      width: 0,
      height: 0,
      screenNames: m.screenNames,
    })),
    isComplete,
  };

  return {
    screens: targetScreens,
    required: legacyRequired,
    result,
    missing,
    matchedAssignments,
    unmatchedClips,
    coveredScreenNames: [...coveredScreenNames],
    coveredClipIds,
    hasMatchingClips,
    isComplete,
    missingScreenResolutions,
    coverageLabel: (() => {
      if (targetScreens.length === 0) return 'Nėra ekranų';
      if (missingScreenResolutions) return 'Trūksta ekranų rezoliucijų';
      if (isComplete) return 'Pilnas komplektas';
      if (clips.length === 0) return 'Klipų dar nėra';
      if (!hasMatchingClips) return 'Nėra tinkamų klipų';
      const requiredKeys = new Set<string>();
      for (const screen of screensWithRes) {
        const size = parseResolution(screen.resolution);
        if (!size) continue;
        requiredKeys.add(`${resolutionKey(size)}|${screenMediaKind(screen)}`);
      }
      const total = requiredKeys.size;
      const ok = Math.max(0, total - missing.length);
      return `Dalinis (${ok}/${total} rez.)`;
    })(),
  };
}

/**
 * Dvi sluoksniai:
 * - plan — visi ekranai (media gauta)
 * - live — tik Piksel (player publish)
 */
export function evaluateOrderClips(
  screens: OrderClipScreen[],
  clips: OrderClipRecord[]
) {
  const plan = evaluateClipsAgainstScreens(screens, clips);
  const live = evaluateClipsAgainstScreens(pikselScreensOnly(screens), clips);

  const canPublish = live.hasMatchingClips;
  const canPublishPartial = canPublish && !live.isComplete;
  const canMarkMediaReceived = plan.hasMatchingClips;

  return {
    plan,
    live,
    allScreens: screens,
    pikselScreens: live.screens,
    required: live.required,
    result: live.result,
    matchedAssignments: live.matchedAssignments,
    unmatchedClips: live.unmatchedClips,
    publishableScreenNames: live.coveredScreenNames,
    publishableClipIds: live.coveredClipIds,
    canPublish,
    canPublishPartial,
    canMarkMediaReceived,
    canPlayPartial: canPublish,
    missingScreenResolutions: live.missingScreenResolutions,
    coverageLabel: plan.coverageLabel,
  };
}

export type PlanMediaCoverageSummary = {
  ok: number;
  total: number;
  isComplete: boolean;
  hasMatchingClips: boolean;
};

export type MediaColumnDisplay =
  | { kind: 'pending' }
  | { kind: 'complete' }
  | { kind: 'partial'; ok: number; total: number }
  | { kind: 'empty' };

/** ok/total = unikalių rezoliucijų (+ tipas) padengimas, ne ekranų skaičius. */
export function summarizePlanMediaCoverage(
  plan: ReturnType<typeof evaluateOrderClips>['plan']
): PlanMediaCoverageSummary {
  const requiredKeys = new Set<string>();
  for (const screen of plan.screens) {
    const size = parseResolution(screen.resolution);
    if (!size) continue;
    requiredKeys.add(`${resolutionKey(size)}|${screenMediaKind(screen)}`);
  }
  const total = requiredKeys.size;
  const missing = plan.missing.length;
  const ok = Math.max(0, total - missing);
  return {
    ok,
    total,
    isComplete: total > 0 && missing === 0,
    hasMatchingClips: plan.hasMatchingClips,
  };
}

/** Plano laukai, kurių `Order.details` tipas dar nedeklaruoja, bet runtime juos turi. */
type OrderClipPlanDetails = {
  plan?: {
    screenRows?: Array<{
      name: string;
      city?: string;
      owner?: string;
      type?: string;
      resolution?: string;
      catalogId?: string;
    }>;
    screenNames?: string[];
  };
};

function orderClipPlan(details: unknown): OrderClipPlanDetails['plan'] {
  if (!details || typeof details !== 'object') return undefined;
  const plan = (details as OrderClipPlanDetails).plan;
  return plan && typeof plan === 'object' ? plan : undefined;
}

/** Ekranai iš order.details.plan (be PocketBase) — greitam lentelės coverage. */
export function screensFromOrderPlan(order: {
  details?: OrderClipPlanDetails | NonNullable<Order['details']>;
}): OrderClipScreen[] {
  const plan = orderClipPlan(order.details);
  const rows = plan?.screenRows || [];
  if (rows.length > 0) {
    return rows.map((row) =>
      withKnownScreenOwner({
        id: row.catalogId,
        name: row.name,
        city: row.city,
        owner: row.owner,
        type: row.type,
        resolution: row.resolution,
      })
    );
  }
  return (plan?.screenNames || []).map((name) => withKnownScreenOwner({ name }));
}

/**
 * Ekranai Live / Klipams: details.plan, o jei nėra — seni PocketBase `screens[]` ID
 * (ta pati logika, kad seni orderiai veiktų be perplanavimo).
 */
export async function resolveOrderClipScreens(order: Order): Promise<OrderClipScreen[]> {
  let nextScreens = screensFromOrderPlan(order);

  if (nextScreens.length === 0 && Array.isArray(order.screens) && order.screens.length > 0) {
    if (isTestOrder(order)) {
      nextScreens = (orderClipPlan(order.details)?.screenNames || []).map((name) => ({
        name,
      }));
    } else {
      const [mediaScreens, withPartner, partners] = await Promise.all([
        PocketBaseService.getScreensForMediaCheck(order.screens),
        PocketBaseService.getScreensWithPartner(order.screens),
        PocketBaseService.getPartners(),
      ]);
      const partnerById = new Map(partners.map((p) => [p.id, p.name]));
      nextScreens = mediaScreens.map((screen) => {
        const full = withPartner[screen.id];
        const partnerName = full?.partner ? partnerById.get(full.partner) : undefined;
        return {
          id: screen.id,
          name: screen.name,
          resolution: screen.resolution,
          partnerName: partnerName || null,
          owner: partnerName || null,
        };
      });
    }
  }

  return enrichScreensFromCatalog(nextScreens);
}

/**
 * Variantas A: — / Taip / 8/10 / Ne
 * 8/10 = padengtos / reikalingos rezoliucijos (ne ekranai).
 * Coverage snapshot (arba live map) turi prioritetą prieš media_received boolean.
 * Seni snapshot’ai be unit:'resolution' ignoruojami (buvo ekranų skaičius).
 */
export function resolveMediaColumnDisplay(
  order: {
    approved: boolean;
    media_received: boolean;
    details?: {
      mediaCoverage?: { ok: number; total: number; unit?: 'resolution' };
    };
  },
  coverageOverride?: { ok: number; total: number } | null
): MediaColumnDisplay {
  if (!order.approved) return { kind: 'pending' };

  const snap = order.details?.mediaCoverage;
  const cov =
    coverageOverride ??
    (snap?.unit === 'resolution' && snap.total > 0 ? snap : null);
  if (cov && cov.total > 0) {
    if (cov.ok <= 0) return { kind: 'empty' };
    if (cov.ok >= cov.total) return { kind: 'complete' };
    return { kind: 'partial', ok: cov.ok, total: cov.total };
  }

  return order.media_received ? { kind: 'complete' } : { kind: 'empty' };
}

/** Skaičiuoja plan coverage iš IndexedDB klipų + plano ekranų (su katalogo rezoliucijomis). */
export async function computeOrderPlanMediaCoverage(order: {
  id: string;
  details?: {
    plan?: {
      screenRows?: Array<{
        name: string;
        city?: string;
        owner?: string;
        type?: string;
        resolution?: string;
        catalogId?: string;
      }>;
      screenNames?: string[];
    };
    mediaCoverage?: { ok: number; total: number; unit?: 'resolution' };
  };
}): Promise<PlanMediaCoverageSummary | null> {
  const rawScreens = screensFromOrderPlan(order);
  if (rawScreens.length === 0) return null;
  const screens = await enrichScreensFromCatalog(rawScreens);
  const clips = await listOrderClips(order.id, undefined, {
    signPreviews: false,
    queueMissingUploads: false,
  });
  const evaluation = evaluateOrderClips(screens, clips);
  return summarizePlanMediaCoverage(evaluation.live);
}

