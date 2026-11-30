import { applyBarterPlan } from '@/lib/barter-sync';
import { listCloudClips, listCloudOrders, saveCloudOrder } from '@/lib/play-cloud-store';
import { publishStoredCampaign, unpublishOrderFromPlayer } from '@/lib/player-bridge';
import type { DeviceScheduleOverrides } from '@/lib/device-schedule';
import type { PlayerCampaign, PlayerDevice } from '@/lib/player-devices';
import type { Order } from '@/types';

const PLAYER_API = 'https://player.piksel.lt';

export async function runBarterNightly(): Promise<{ notice: string; updated: number }> {
  const secret = String(process.env.PLAYER_ADMIN_SECRET || '').trim();
  if (!secret) throw new Error('Grotuvo raktas serveryje nenustatytas');

  const orders = (await listCloudOrders()).filter(isOrder);
  const first = await fetchPlayer(secret);
  if (!first.ok) throw new Error(first.error || 'Nepavyko nuskaityti grotuvo');
  if (!first.devices.length) throw new Error('Grotuvas negrąžino ekranų. Barterio valandos nekeistos.');

  const applied = await applyBarterPlan({
    orders,
    campaigns: first.campaigns,
    screens: first.devices.map((device) => ({
      screenName: device.screenName,
      overrides: first.schedules[device.deviceCode] || {},
    })),
    mediaFor: mediaForCloudOrder,
    publish: (slice, media, order) =>
      publishStoredCampaign(
        {
          id: slice.id,
          client: order.client || 'Barteris',
          from: slice.from,
          to: slice.to,
          screen: slice.screen,
          grid: slice.grid,
          media,
          clockOverlay: order.details?.clockOverlay?.enabled === true,
        },
        { secret, base: PLAYER_API }
      ),
    unpublish: (id) => unpublishOrderFromPlayer(id, { secret, base: PLAYER_API }),
    reload: async () => {
      const next = await fetchPlayer(secret);
      if (!next.ok) throw new Error(next.error || 'Nepavyko perskaityti grotuvo');
      return next.campaigns;
    },
  });

  let updated = 0;
  for (const update of applied.updates) {
    const existing = orders.find((order) => order.id === update.id);
    if (!existing?.details) continue;
    const samePlacements =
      JSON.stringify(existing.details.barterPlacements || []) === JSON.stringify(update.placements);
    const sameUnmatched =
      JSON.stringify(existing.details.barterUnmatchedScreens || []) === JSON.stringify(update.unmatched);
    if (samePlacements && sameUnmatched) continue;
    const saved = {
      ...existing,
      details: {
        ...existing.details,
        barterPlacements: update.placements,
        barterUnmatchedScreens: update.unmatched,
      },
    };
    await saveCloudOrder(saved);
    updated += 1;
  }

  return { notice: applied.notice, updated };
}

async function mediaForCloudOrder(order: Order) {
  const saved = order.details?.barterMedia || [];
  if (saved.some((item) => item.path)) return saved;
  const clips = await listCloudClips(order.id);
  return clips
    .filter((clip) => String(clip.serverPath || '').trim())
    .map((clip) => ({
      id: String(clip.serverMediaId || clip.id),
      path: String(clip.serverPath),
      kind: String(clip.mimeType || '').startsWith('image/') ? 'image' : 'video',
      screenNames: Array.isArray(clip.displayScreenNames)
        ? clip.displayScreenNames.map((name) => String(name))
        : undefined,
    }));
}

async function fetchPlayer(secret: string): Promise<{
  ok: boolean;
  devices: PlayerDevice[];
  campaigns: PlayerCampaign[];
  schedules: Record<string, DeviceScheduleOverrides>;
  error?: string;
}> {
  try {
    const response = await fetch(`${PLAYER_API}/api/admin/state?light=1`, {
      headers: { 'x-piksel-secret': secret },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return { ok: false, devices: [], campaigns: [], schedules: {}, error: `API ${response.status}` };
    }
    const body = (await response.json()) as {
      devices?: PlayerDevice[];
      campaigns?: PlayerCampaign[];
      deviceSchedules?: Record<string, { overrides?: DeviceScheduleOverrides }>;
    };
    const schedules: Record<string, DeviceScheduleOverrides> = {};
    for (const [code, value] of Object.entries(body.deviceSchedules || {})) {
      schedules[code] = value?.overrides && typeof value.overrides === 'object' ? value.overrides : {};
    }
    return {
      ok: true,
      devices: Array.isArray(body.devices) ? body.devices : [],
      campaigns: Array.isArray(body.campaigns) ? body.campaigns : [],
      schedules,
    };
  } catch {
    return { ok: false, devices: [], campaigns: [], schedules: {}, error: 'Nepasiekia grotuvo' };
  }
}

function isOrder(value: unknown): value is Order {
  if (!value || typeof value !== 'object') return false;
  const order = value as { id?: unknown };
  return typeof order.id === 'string' && order.id.length > 0;
}
