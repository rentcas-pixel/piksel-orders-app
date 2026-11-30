import { headers } from 'next/headers';
import { requireAppAccess } from '@/lib/app-auth';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { getCloudOrder, saveCloudOrder } from '@/lib/play-cloud-store';
import { isPlaySandboxHost } from '@/lib/play-sandbox-paths';
import {
  gridsEqual,
  orderWithGrid,
  planMediRebalance,
  type RebalanceCampaign,
  type RebalanceOverrides,
} from '@/lib/medi-rebalance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PLAYER_API = 'https://player.piksel.lt';
/** Jau grojantis orderis perstumiamas tik jei sklaida sumažėja daugiau nei tiek. */
const MIN_GAIN = 80;
const LOG_PREFIX = 'medi-rebalance:';

type PlayerCampaign = RebalanceCampaign & Record<string, unknown>;

function vilniusToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vilnius' }).format(new Date());
}

function isLocalHost(host: string): boolean {
  const h = host.split(':')[0].toLowerCase();
  return h === 'localhost' || h === '127.0.0.1';
}

/**
 * Po Live įkėlimo perskirsto Medi („kas 2 val.“) orderių valandas visuose ekranuose.
 * Ką tik keliamo orderio (orderId) grid nejudinamas — jį tuo metu redaguoja naršyklė.
 *
 * localhost visada tik peržiūra (dryRun), nes serveris kalbasi su gyvu grotuvu ir Supabase.
 */
export async function POST(request: Request) {
  const host = (await headers()).get('host') || '';
  if (!isPlaySandboxHost(host)) return Response.json({ error: 'Nerasta' }, { status: 404 });
  const access = await requireAppAccess();
  if (access.error) return access.error;

  const secret = String(process.env.PLAYER_ADMIN_SECRET || '').trim();
  if (!secret) return Response.json({ error: 'Grotuvo raktas serveryje nenustatytas' }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as { orderId?: string; dryRun?: boolean };
  const orderId = String(body.orderId || '').trim();
  const dryRun = body.dryRun === true || (isLocalHost(host) && process.env.MEDI_REBALANCE_LOCAL_WRITE !== '1');

  const stateRes = await fetch(`${PLAYER_API}/api/admin/state?light=1`, {
    headers: { 'x-piksel-secret': secret },
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });
  if (!stateRes.ok) return Response.json({ error: `Grotuvas ${stateRes.status}` }, { status: 502 });
  const state = (await stateRes.json()) as {
    devices?: Array<{ deviceCode: string; screenName: string }>;
    campaigns?: PlayerCampaign[];
    deviceSchedules?: Record<string, { overrides?: RebalanceOverrides }>;
  };
  const devices = Array.isArray(state.devices) ? state.devices : [];
  const campaigns = Array.isArray(state.campaigns) ? state.campaigns : [];
  if (!devices.length) return Response.json({ error: 'Grotuvas negrąžino ekranų' }, { status: 502 });

  const plan = planMediRebalance({
    campaigns,
    screens: devices.map((d) => ({
      screenName: d.screenName,
      overrides: state.deviceSchedules?.[d.deviceCode]?.overrides || {},
    })),
    today: vilniusToday(),
    fixedIds: orderId ? [orderId] : [],
    minGain: MIN_GAIN,
  });

  const applied: Array<{ id: string; client: string; before: boolean[][]; grid: boolean[][] }> = [];
  const skipped: Array<{ id: string; client: string; reason: string }> = [];

  if (!dryRun) {
    for (const change of plan.changes) {
      const campaign = campaigns.find((c) => c.id === change.id);
      const order = await getCloudOrder(change.id).catch(() => null);
      const orderGrid = (order as { details?: { plan?: { grid?: unknown } }; grid?: unknown } | null)
        ?.details?.plan?.grid ?? (order as { grid?: unknown } | null)?.grid;
      if (!campaign || !order) {
        skipped.push({ id: change.id, client: change.client, reason: !campaign ? 'nėra grotuve' : 'nėra Play orderio' });
        continue;
      }
      if (!gridsEqual(orderGrid, change.before)) {
        skipped.push({ id: change.id, client: change.client, reason: 'Play orderio grid ≠ grotuvo' });
        continue;
      }
      const publishRes = await fetch(`${PLAYER_API}/api/admin/campaigns/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-piksel-secret': secret },
        body: JSON.stringify({
          id: campaign.id,
          client: campaign.client,
          from: campaign.from,
          to: campaign.to,
          grid: change.grid,
          clipDuration: campaign.clipDuration,
          screens: campaign.screens,
          media: campaign.media,
          clockOverlay: campaign.clockOverlay === true,
          viaduct: campaign.viaduct === true,
          viaductFrequency: campaign.viaductFrequency || 1,
          mode: campaign.mode || 'screens',
          replaceAll: false,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const publishOut = (await publishRes.json().catch(() => ({}))) as { ok?: boolean };
      if (!publishRes.ok || !publishOut.ok) {
        skipped.push({ id: change.id, client: change.client, reason: `grotuvas ${publishRes.status}` });
        continue;
      }
      await saveCloudOrder(orderWithGrid(order as Record<string, unknown> & { id: string }, change.grid));
      applied.push({ id: change.id, client: change.client, before: change.before, grid: change.grid });
    }

    if (applied.length) {
      // Žurnalas atstatymui: kas, kada, koks buvo grid.
      const now = new Date().toISOString();
      await createSupabaseAdminClient()
        .from('comments')
        .insert({
          order_id: `${LOG_PREFIX}${now}`,
          text: JSON.stringify({ at: now, trigger: orderId || null, applied }),
          visibility: 'internal',
          created_at: now,
          updated_at: now,
        })
        .then(({ error }) => {
          if (error) console.error('medi-rebalance log', error.message);
        });
    }
  }

  return Response.json(
    {
      ok: true,
      dryRun,
      proposed: plan.changes.map((c) => ({ id: c.id, client: c.client, kind: c.kind })),
      applied: applied.map((c) => ({ id: c.id, client: c.client })),
      skipped,
      lockedByOverrides: plan.lockedByOverrides,
      cost: { before: Math.round(plan.costBefore), after: Math.round(plan.costAfter) },
    },
    { headers: { 'cache-control': 'no-store' } }
  );
}
