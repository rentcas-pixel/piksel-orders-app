import {
  barterSliceOrderId,
  isBarterSliceId,
  planBarterSchedules,
  sliceMatchesCampaign,
  type BarterSlice,
} from '@/lib/barter-schedule';
import { normalizePlayerScreenName, fetchAdminState, type PlayerCampaign } from '@/lib/player-devices';
import {
  publishStoredCampaign,
  unpublishOrderFromPlayer,
  type PlayerStoredMedia,
} from '@/lib/player-bridge';
import type { DeviceScheduleOverrides } from '@/lib/device-schedule';
import { listOrderClips, type OrderClipRecord } from '@/lib/order-clips';
import { listTestOrders, upsertTestOrder } from '@/lib/test-orders';
import type { Order } from '@/types';

type StoredMedia = PlayerStoredMedia & { screenNames?: string[] };

export type BarterSyncReport = {
  notice: string;
};

type ApplyInput = {
  orders: Order[];
  campaigns: PlayerCampaign[];
  screens: Array<{ screenName: string; overrides?: DeviceScheduleOverrides }>;
  mediaFor: (order: Order) => Promise<StoredMedia[]>;
  publish: (slice: BarterSlice, media: StoredMedia[], order: Order) => Promise<void>;
  unpublish: (id: string) => Promise<void>;
  reload: () => Promise<PlayerCampaign[]>;
};

export async function applyBarterPlan(input: ApplyInput): Promise<{
  notice: string;
  updates: Array<{ id: string; placements: BarterSlice[]; unmatched: string[] }>;
}> {
  const barters = input.orders.filter((order) => order.details?.barter === true);
  const live = barters.filter(
    (order) => order.approved && order.details?.live?.status === 'live'
  );
  const plan = planBarterSchedules({
    barters: live.map(toScheduleOrder),
    campaigns: input.campaigns,
    screens: input.screens,
  });
  const mediaByOrder = new Map<string, StoredMedia[]>();
  for (const order of live) mediaByOrder.set(order.id, await input.mediaFor(order));

  const noMedia = new Set(
    live.filter((order) => !(mediaByOrder.get(order.id) || []).some((item) => item.path)).map((order) => order.id)
  );
  const missingClip = new Set<string>();

  const publishSlice = async (slice: BarterSlice) => {
    const order = live.find((item) => item.id === slice.orderId);
    if (!order || noMedia.has(order.id)) return;
    const media = mediaForScreen(mediaByOrder.get(order.id) || [], slice.screen);
    if (!media.length) {
      missingClip.add(slice.screen);
      return;
    }
    await input.publish(slice, media, order);
  };

  for (const slice of plan.slices) {
    const current = input.campaigns.find((campaign) => campaign.id === slice.id);
    if (sliceMatchesCampaign(slice, current)) continue;
    try {
      await publishSlice(slice);
    } catch {
      /* pakartojimas po perskaitymo */
    }
  }

  const desired = new Set(plan.slices.map((slice) => slice.id));
  for (const id of orphanSliceIds(barters, input.campaigns, desired, noMedia)) {
    try {
      await input.unpublish(id);
    } catch {
      /* kitas bandymas pamatys tą patį id grotuve */
    }
  }

  let seen = input.campaigns;
  try {
    seen = await input.reload();
  } catch {
    seen = input.campaigns;
  }
  const failed: string[] = [];
  for (const slice of plan.slices) {
    if (noMedia.has(slice.orderId)) continue;
    if (!mediaForScreen(mediaByOrder.get(slice.orderId) || [], slice.screen).length) continue;
    const current = seen.find((campaign) => campaign.id === slice.id);
    if (sliceMatchesCampaign(slice, current)) continue;
    try {
      await publishSlice(slice);
    } catch {
      failed.push(slice.id);
    }
  }

  const updates = barters.map((order) => ({
    id: order.id,
    placements: plan.slices.filter((slice) => slice.orderId === order.id),
    unmatched: plan.unmatched.filter((item) => item.orderId === order.id).map((item) => item.screen),
  }));

  return {
    notice: syncNotice(live, plan, missingClip, failed, noMedia),
    updates,
  };
}

let syncChain: Promise<void> = Promise.resolve();

export function syncLiveBarters(): Promise<BarterSyncReport> {
  const run = syncChain.then(() => syncLiveBartersNow());
  syncChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function syncLiveBartersNow(): Promise<BarterSyncReport> {
  const orders = listTestOrders();
  const state = await fetchAdminState();
  if (!state.ok) {
    throw new Error('Nepavyko nuskaityti grotuvo. Barterio valandos nekeistos.');
  }
  if (!state.devices.length) {
    throw new Error('Grotuvas negrąžino ekranų. Barterio valandos nekeistos.');
  }

  const applied = await applyBarterPlan({
    orders,
    campaigns: state.campaigns,
    screens: state.devices.map((device) => ({
      screenName: device.screenName,
      overrides: state.schedules[device.deviceCode] || {},
    })),
    mediaFor: mediaForLocalOrder,
    publish: async (slice, media, order) => {
      await publishStoredCampaign({
        id: slice.id,
        client: order.client || 'Barteris',
        from: slice.from,
        to: slice.to,
        screen: slice.screen,
        grid: slice.grid,
        media,
        clockOverlay: order.details?.clockOverlay?.enabled === true,
      });
    },
    unpublish: (id) => unpublishOrderFromPlayer(id),
    reload: async () => {
      const next = await fetchAdminState();
      if (!next.ok) throw new Error('Nepavyko perskaityti grotuvo');
      return next.campaigns;
    },
  });

  for (const update of applied.updates) {
    const existing = listTestOrders().find((order) => order.id === update.id);
    if (!existing?.details?.barter) continue;
    const samePlacements =
      JSON.stringify(existing.details.barterPlacements || []) === JSON.stringify(update.placements);
    const sameUnmatched =
      JSON.stringify(existing.details.barterUnmatchedScreens || []) === JSON.stringify(update.unmatched);
    if (samePlacements && sameUnmatched) continue;
    upsertTestOrder({
      ...existing,
      details: {
        ...existing.details,
        isTest: true,
        barterPlacements: update.placements,
        barterUnmatchedScreens: update.unmatched,
      },
    });
  }

  return { notice: applied.notice };
}

async function mediaForLocalOrder(order: Order): Promise<StoredMedia[]> {
  const saved = order.details?.barterMedia || [];
  let clips: OrderClipRecord[] = [];
  try {
    clips = await listOrderClips(order.id, undefined, {
      signPreviews: false,
      queueMissingUploads: false,
    });
  } catch {
    clips = [];
  }
  const fromPlayer = clips
    .filter((clip) => String(clip.serverPath || '').trim())
    .map((clip) => ({
      id: clip.serverMediaId || `${order.id}-${clip.id}`,
      path: String(clip.serverPath),
      kind: clip.mimeType?.startsWith('image/') ? 'image' : 'video',
      width: clip.width || undefined,
      height: clip.height || undefined,
      duration: clip.mimeType?.startsWith('image/') ? 10 : undefined,
      screenNames: saved.find((item) => item.id === clip.serverMediaId || item.path === clip.serverPath)
        ?.screenNames,
    }));
  if (fromPlayer.length) return fromPlayer;
  return saved;
}

function toScheduleOrder(order: Order) {
  return {
    id: order.id,
    client: order.client,
    from: order.from,
    to: order.to,
    screenNames: (order.details?.barterScreens || []).map((screen) => screen.name).filter(Boolean),
  };
}

function mediaForScreen(media: StoredMedia[], screen: string): StoredMedia[] {
  const key = normalizePlayerScreenName(screen);
  return media.filter(
    (item) =>
      item.path &&
      (!item.screenNames?.length ||
        item.screenNames.some((name) => normalizePlayerScreenName(name) === key))
  );
}

function orphanSliceIds(
  orders: Order[],
  campaigns: PlayerCampaign[],
  desired: Set<string>,
  keepOrders: Set<string>
): string[] {
  const ids = new Set<string>();
  for (const order of orders) {
    if (keepOrders.has(order.id)) continue;
    for (const slice of order.details?.barterPlacements || []) ids.add(slice.id);
  }
  for (const campaign of campaigns) {
    if (!isBarterSliceId(campaign.id)) continue;
    const owner = barterSliceOrderId(campaign.id);
    if (owner && keepOrders.has(owner)) continue;
    ids.add(campaign.id);
  }
  return [...ids].filter((id) => !desired.has(id));
}

function syncNotice(
  live: Order[],
  plan: { slices: BarterSlice[]; unmatched: Array<{ orderId: string; screen: string }> },
  missingClip: Set<string>,
  failed: string[],
  noMedia: Set<string>
): string {
  const parts: string[] = [];
  const unmatched = [...new Set(plan.unmatched.map((item) => item.screen))];
  if (unmatched.length) {
    parts.push(`Ekranų vardai nesutapo su grotuvu: ${unmatched.join(', ')}. Jų valandos nepakeistos.`);
  }
  if (missingClip.size) {
    parts.push(`Nėra klipo ekranams: ${[...missingClip].join(', ')}.`);
  }
  if (noMedia.size) {
    const names = live.filter((order) => noMedia.has(order.id)).map((order) => order.client || order.id);
    parts.push(`${names.join(', ')}: klipas dar nėra grotuve, valandos nekeistos.`);
  }
  const waiting = live
    .filter((order) => {
      if (noMedia.has(order.id)) return false;
      if (plan.unmatched.some((item) => item.orderId === order.id)) return false;
      return !plan.slices.some((slice) => slice.orderId === order.id);
    })
    .map((order) => order.client || order.id);
  if (waiting.length) {
    parts.push(
      `${waiting.join(', ')}: šiuo metu visos valandos pilnos. Barteris atsiras, kai atsilaisvins vieta.`
    );
  }
  if (failed.length) {
    parts.push('Dalies barterio valandų grotuvas nepriėmė. Bus bandoma kitą kartą.');
  }
  return parts.join(' ');
}
