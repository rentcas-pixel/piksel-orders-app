import { isPikselOwnerLabel } from '@/lib/app-piksel-match';
import {
  createCampaignCalculator,
  type CampaignBundle,
  type CampaignOrderInput,
  type CampaignScreen,
} from '@/lib/campaign-calculator';
import {
  computePostCampaignDifference,
  computePostCampaignShownViews,
} from '@/lib/reklamos-planas-post-campaign';
import { fetchCampaignPlays, type CampaignPlaysSnapshot, type CampaignScreenPlays } from '@/lib/player-devices';

export type PostCampaignClipReportRow = {
  mediaId: string;
  name: string;
  shownViews: number;
};

export type PostCampaignScreenReportRow = {
  screenId: string;
  name: string;
  city: string;
  plannedViews: number;
  shownViews: number;
  difference: number;
  /** realūs parodymai iš playerio (Panorama ir kt.) */
  source: 'live' | 'estimated';
  /** Live byMedia skaidymas — UI išskleidžia kai ≥2 */
  clips?: PostCampaignClipReportRow[];
};

/** Sutampa su player-bridge / player-sync mediaId formatu. */
export function orderClipMediaId(orderId: string, clipId: string): string {
  return `${orderId}-${clipId}`.replace(/[^a-zA-Z0-9_-]/g, '-');
}

export function buildMediaLabelsFromClips(
  orderId: string,
  clips: Array<{ id: string; filename: string }>
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const clip of clips) {
    const mediaId = orderClipMediaId(orderId, clip.id);
    const name = String(clip.filename || '').trim();
    if (mediaId && name) labels[mediaId] = name;
  }
  return labels;
}

function shortenMediaId(mediaId: string): string {
  const cleaned = String(mediaId || '').trim();
  if (cleaned.length <= 28) return cleaned || 'Klipas';
  return `…${cleaned.slice(-24)}`;
}

function clipsFromByMedia(
  byMedia: Record<string, number> | undefined,
  mediaLabels?: Record<string, string> | null
): PostCampaignClipReportRow[] | undefined {
  if (!byMedia || typeof byMedia !== 'object') return undefined;
  const clips = Object.entries(byMedia)
    .map(([mediaId, count]) => ({
      mediaId,
      name: mediaLabels?.[mediaId] || shortenMediaId(mediaId),
      shownViews: Number(count) || 0,
    }))
    .filter((c) => c.shownViews > 0)
    .sort((a, b) => b.shownViews - a.shownViews || a.name.localeCompare(b.name, 'lt'));
  return clips.length ? clips : undefined;
}

type PlanScreenRowHint = {
  name?: string | null;
  catalogId?: string | null;
  impressions?: number | null;
  city?: string | null;
};

type OrderScreenHints = {
  screens?: string[] | null;
  details?: {
    live?: { screenNames?: string[] | null } | null;
    plan?: {
      screenNames?: string[] | null;
      screenRows?: PlanScreenRowHint[] | null;
    } | null;
    barterScreens?: Array<{ id?: string | null; name?: string | null }> | null;
    barterPlacements?: Array<{ id?: string | null }> | null;
  } | null;
};

/** Piksel ekranai — be partnerio ID (partnerių ekranai turi partner lauką). */
export function isPikselCampaignScreen(screen: CampaignScreen): boolean {
  return !String(screen.partner || '').trim();
}

/**
 * Du Ateities kataloge: Owexx viadukas ir Piksel 1152. Playeris siunčia vieną
 * raktą „ateities“ — Live eilutę paliekam tik Piksel / ne viadukui.
 */
export function preferredScreenForSharedLiveName(
  screens: CampaignScreen[]
): CampaignScreen {
  if (screens.length === 1) return screens[0];
  const pikselOwned = screens.filter((screen) => isPikselOwnerLabel(screen.partner));
  const pool = pikselOwned.length > 0 ? pikselOwned : screens;
  return pool.find((screen) => !screen.viaduct) || pool[0];
}

export function normalizeScreenKey(value: string | null | undefined): string {
  return String(value || '')
    .trim()
    .toLocaleLowerCase('lt-LT');
}

function buildPlannedImpressionsByKey(order: OrderScreenHints): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of order.details?.plan?.screenRows || []) {
    if (typeof row.impressions !== 'number' || !(row.impressions > 0)) continue;
    const value = Math.round(row.impressions);
    const byName = normalizeScreenKey(row.name);
    if (byName) map.set(byName, value);
    const byId = String(row.catalogId || '').trim();
    if (byId) map.set(byId, value);
  }
  return map;
}

/**
 * Test / Live orderiai dažnai turi tik screenNames, ne PB catalog ID.
 * Imame tik plano ekranus. Grotuvo liveScreens yra visi prijungti įrenginiai,
 * ne šios kampanijos planas.
 */
export function resolveCampaignScreenIds(
  order: OrderScreenHints,
  catalog: CampaignScreen[]
): string[] {
  const catalogById = new Map(catalog.map((s) => [s.id, s]));
  const catalogByName = new Map(
    catalog.map((s) => [normalizeScreenKey(s.name), s.id])
  );
  const ids = new Set<string>();

  const addId = (id: string | null | undefined) => {
    const cleaned = String(id || '').trim();
    if (cleaned && catalogById.has(cleaned)) ids.add(cleaned);
  };
  const addName = (name: string | null | undefined) => {
    const key = normalizeScreenKey(name);
    if (!key) return;
    const id = catalogByName.get(key);
    if (id) ids.add(id);
  };

  for (const id of order.screens || []) addId(id);
  for (const row of order.details?.plan?.screenRows || []) {
    addId(row.catalogId);
    addName(row.name);
  }
  for (const name of order.details?.plan?.screenNames || []) addName(name);
  for (const name of order.details?.live?.screenNames || []) addName(name);
  for (const screen of order.details?.barterScreens || []) {
    addId(screen.id);
    addName(screen.name);
  }

  return [...ids];
}

/** Rėmimų parodymai skaičiuojami barter_* gabalo id, ne paties orderio id. */
export function barterPlayCampaignIds(
  details: OrderScreenHints['details']
): string[] {
  const ids = new Set<string>();
  for (const placement of details?.barterPlacements || []) {
    const id = String(placement?.id || '').trim();
    if (id.startsWith('barter_')) ids.add(id);
  }
  return [...ids];
}

function earlierIso(current: string | null | undefined, next: string | null | undefined): string | null {
  const left = String(current || '').trim();
  const right = String(next || '').trim();
  if (!left) return right || null;
  if (!right) return left;
  return left <= right ? left : right;
}

function laterIso(current: string | null | undefined, next: string | null | undefined): string | null {
  const left = String(current || '').trim();
  const right = String(next || '').trim();
  if (!left) return right || null;
  if (!right) return left;
  return left >= right ? left : right;
}

/** Sudeda orderio ir jo barterio gabalų parodymus pagal ekrano vardą. */
export function mergeCampaignPlays(
  campaignId: string,
  parts: Array<CampaignPlaysSnapshot | null | undefined>
): CampaignPlaysSnapshot {
  const screens: Record<string, CampaignScreenPlays> = {};
  const liveScreens = new Set<string>();
  for (const part of parts) {
    if (!part) continue;
    for (const name of part.liveScreens || []) {
      const key = String(name || '').trim();
      if (key) liveScreens.add(key);
    }
    for (const [rawKey, entry] of Object.entries(part.screens || {})) {
      const key = normalizeScreenKey(rawKey);
      if (!key || !entry) continue;
      const current = screens[key];
      if (!current) {
        screens[key] = {
          total: Number(entry.total) || 0,
          byDay: { ...(entry.byDay || {}) },
          ...(entry.byMedia ? { byMedia: { ...entry.byMedia } } : {}),
          ...(entry.byMediaFirstPlayAt
            ? { byMediaFirstPlayAt: { ...entry.byMediaFirstPlayAt } }
            : {}),
          firstPlayAt: entry.firstPlayAt || null,
          lastPlayAt: entry.lastPlayAt || null,
          ...(entry.events?.length ? { events: [...entry.events] } : {}),
        };
        continue;
      }
      current.total += Number(entry.total) || 0;
      for (const [day, count] of Object.entries(entry.byDay || {})) {
        current.byDay[day] = (Number(current.byDay[day]) || 0) + (Number(count) || 0);
      }
      if (entry.byMedia) {
        current.byMedia = current.byMedia || {};
        for (const [mediaId, count] of Object.entries(entry.byMedia)) {
          current.byMedia[mediaId] =
            (Number(current.byMedia[mediaId]) || 0) + (Number(count) || 0);
        }
      }
      if (entry.byMediaFirstPlayAt) {
        current.byMediaFirstPlayAt = current.byMediaFirstPlayAt || {};
        for (const [mediaId, at] of Object.entries(entry.byMediaFirstPlayAt)) {
          current.byMediaFirstPlayAt[mediaId] = earlierIso(
            current.byMediaFirstPlayAt[mediaId],
            at
          ) || at;
        }
      }
      current.firstPlayAt = earlierIso(current.firstPlayAt, entry.firstPlayAt);
      current.lastPlayAt = laterIso(current.lastPlayAt, entry.lastPlayAt);
      if (entry.events?.length) {
        current.events = [...(current.events || []), ...entry.events].sort((a, b) =>
          a.at.localeCompare(b.at)
        );
      }
    }
  }
  return { campaignId, screens, liveScreens: [...liveScreens] };
}

export async function loadOrderPlaySnapshot(
  orderId: string,
  extraCampaignIds: string[] = []
): Promise<{ ok: boolean; data?: CampaignPlaysSnapshot; error?: string }> {
  const ids = [
    ...new Set(
      [orderId, ...extraCampaignIds].map((id) => String(id || '').trim()).filter(Boolean)
    ),
  ];
  const results = await Promise.all(ids.map((id) => fetchCampaignPlays(id)));
  const data = results.flatMap((result) => (result.ok && result.data ? [result.data] : []));
  if (!data.length) {
    return results.find((result) => !result.ok) || { ok: false, error: 'Nepavyko gauti parodymų' };
  }
  return { ok: true, data: mergeCampaignPlays(orderId, data) };
}

function planIdentity(order: OrderScreenHints): { ids: Set<string>; names: Set<string> } | null {
  const ids = new Set<string>();
  const names = new Set<string>();
  const addId = (id: string | null | undefined) => {
    const cleaned = String(id || '').trim();
    if (cleaned) ids.add(cleaned);
  };
  const addName = (name: string | null | undefined) => {
    const key = normalizeScreenKey(name);
    if (key) names.add(key);
  };
  for (const id of order.screens || []) addId(id);
  for (const row of order.details?.plan?.screenRows || []) {
    addId(row.catalogId);
    addName(row.name);
  }
  for (const name of order.details?.plan?.screenNames || []) addName(name);
  for (const name of order.details?.live?.screenNames || []) addName(name);
  for (const screen of order.details?.barterScreens || []) {
    addId(screen.id);
    addName(screen.name);
  }
  if (!ids.size && !names.size) return null;
  return { ids, names };
}

function resolvePlannedViews(
  calcViews: number,
  screen: CampaignScreen,
  plannedByKey: Map<string, number>
): number {
  if (calcViews > 0) return Math.round(calcViews);
  return (
    plannedByKey.get(screen.id) ||
    plannedByKey.get(normalizeScreenKey(screen.name)) ||
    0
  );
}

export function buildPikselPostCampaignReportRows(params: {
  order: CampaignOrderInput & OrderScreenHints;
  screens: CampaignScreen[];
  bundles: CampaignBundle[];
  /** Jei pateikta — live ekranams naudojami realūs parodymai. */
  livePlays?: CampaignPlaysSnapshot | null;
  /** mediaId → failo vardas (iš order clips) */
  mediaLabels?: Record<string, string> | null;
}): PostCampaignScreenReportRow[] {
  const { order, screens, bundles, livePlays, mediaLabels } = params;
  const resolvedIds = resolveCampaignScreenIds(order, screens);
  const orderForCalc: CampaignOrderInput = {
    ...order,
    screens: resolvedIds.length ? resolvedIds : order.screens || [],
  };
  const calc = createCampaignCalculator(orderForCalc, screens, bundles, null);
  const plannedByKey = buildPlannedImpressionsByKey(order);
  const plan = planIdentity(order);
  const liveKeys = new Set(
    Object.keys(livePlays?.screens || {}).map((key) => normalizeScreenKey(key))
  );
  const catalogByName = new Map(
    screens.map((s) => [normalizeScreenKey(s.name), s])
  );

  const liveNameToScreenId = new Map<string, string>();
  for (const key of liveKeys) {
    if (!key) continue;
    const sameName = calc.orderedAllScreens.filter(
      (screen) =>
        !calc.isInactive(screen) && normalizeScreenKey(screen.name) === key
    );
    if (sameName.length === 0) continue;
    liveNameToScreenId.set(key, preferredScreenForSharedLiveName(sameName).id);
  }

  const rows = calc.orderedAllScreens
    .filter((screen) => {
      if (calc.isInactive(screen)) return false;
      const key = normalizeScreenKey(screen.name);
      const liveId = liveNameToScreenId.get(key);
      // Vienas vardas → viena eilutė (Ateities viadukas vs 1152).
      // Plano ekraną rodome ir tada, kai partnerio laukas užpildytas.
      if (liveId) return screen.id === liveId;
      return true;
    })
    .map((screen) => {
      const plannedViews = resolvePlannedViews(
        calc.views(screen),
        screen,
        plannedByKey
      );
      const screenKey = normalizeScreenKey(screen.name);
      const isLive = liveKeys.has(screenKey);
      const liveTotal = livePlays?.screens?.[screenKey]?.total;

      if (isLive) {
        const shownViews = Number(liveTotal) || 0;
        const clips = clipsFromByMedia(
          livePlays?.screens?.[screenKey]?.byMedia,
          mediaLabels
        );
        return {
          screenId: screen.id,
          name: screen.name,
          city: screen.city_display || screen.city || '',
          plannedViews,
          shownViews,
          difference: computePostCampaignDifference(plannedViews, shownViews),
          source: 'live' as const,
          ...(clips ? { clips } : {}),
        };
      }

      const shownViews = computePostCampaignShownViews(
        plannedViews,
        order.id,
        screen.id,
        order.from,
        order.to
      );
      return {
        screenId: screen.id,
        name: screen.name,
        city: screen.city_display || screen.city || '',
        plannedViews,
        shownViews,
        difference: computePostCampaignDifference(plannedViews, shownViews),
        source: 'estimated' as const,
      };
    });

  // Jei kataloge nerasta, bet šitas planas jau turi parodymus — vis tiek parodyk eilutę.
  const seenKeys = new Set(rows.map((r) => normalizeScreenKey(r.name)));
  for (const [screenKey, entry] of Object.entries(livePlays?.screens || {})) {
    const key = normalizeScreenKey(screenKey);
    if (!key || seenKeys.has(key)) continue;
    if (plan && !plan.names.has(key)) continue;
    const catalog = catalogByName.get(key);
    const plannedViews = catalog
      ? resolvePlannedViews(0, catalog, plannedByKey)
      : plannedByKey.get(key) || 0;
    const shownViews = Number(entry?.total) || 0;
    const clips = clipsFromByMedia(entry?.byMedia, mediaLabels);
    rows.push({
      screenId: catalog?.id || `live:${key}`,
      name: catalog?.name || screenKey,
      city: catalog?.city_display || catalog?.city || '',
      plannedViews,
      shownViews,
      difference: computePostCampaignDifference(plannedViews, shownViews),
      source: 'live',
      ...(clips ? { clips } : {}),
    });
  }

  if (!plan) return rows;
  return rows.filter(
    (row) => plan.ids.has(row.screenId) || plan.names.has(normalizeScreenKey(row.name))
  );
}

export function formatReportViews(value: number): string {
  return new Intl.NumberFormat('lt-LT').format(value);
}

/** screenId → realūs parodymai (XLS override). */
export function liveShownViewsByScreenId(
  rows: PostCampaignScreenReportRow[]
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    if (row.source === 'live') out[row.screenId] = row.shownViews;
  }
  return out;
}
