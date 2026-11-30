import { NextResponse } from 'next/server';
import { requireAppAccess } from '@/lib/app-auth';
import {
  applyPlayPublicCampaignLock,
  normalizePlayCampaignToken,
  normalizePlayPublicCampaign,
  orderPatchFromPlayCampaign,
} from '@/lib/play-public-campaigns';
import {
  getPlayPublicCampaign,
  getPlayPublicCampaignByOrderId,
  savePlayPublicCampaign,
} from '@/lib/play-public-campaigns-store';
import { enforceScreensOnlyCampaign, withoutViaductScreens } from '@/lib/agency-plan';
import { syncAgencyPlanOrder, viaductScreenIds } from '@/lib/agency-plan-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ token: string }> };

async function loadCampaignByToken(token: string) {
  const linked = await getPlayPublicCampaign(token);
  return linked ? (await getPlayPublicCampaignByOrderId(linked.orderId)) || linked : null;
}

export async function GET(_request: Request, context: RouteContext) {
  const token = normalizePlayCampaignToken((await context.params).token);
  if (!token) return NextResponse.json({ error: 'Trūksta nuorodos' }, { status: 400 });
  try {
    const record = await getPlayPublicCampaign(token);
    if (!record) return NextResponse.json({ error: 'Kampanijos nuoroda negalioja' }, { status: 404 });
    return NextResponse.json({
      ...record,
      orderPatch: orderPatchFromPlayCampaign(record),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko nuskaityti nuorodos';
    console.error('play-campaigns token GET:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Užrakinti / atrakinti gali tik darbuotojas — ne klientas su nuoroda. */
export async function PATCH(request: Request, context: RouteContext) {
  const access = await requireAppAccess();
  if (access.error) return access.error;
  const token = normalizePlayCampaignToken((await context.params).token);
  if (!token) return NextResponse.json({ error: 'Trūksta nuorodos' }, { status: 400 });
  const existing = await loadCampaignByToken(token);
  if (!existing) {
    return NextResponse.json({ error: 'Kampanijos nuoroda negalioja' }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.locked !== 'boolean') {
    return NextResponse.json({ error: 'Netinkamas JSON' }, { status: 400 });
  }

  const next = applyPlayPublicCampaignLock(existing, body.locked);
  let saved;
  try {
    saved = await savePlayPublicCampaign(next);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko įrašyti nuorodos';
    console.error('play-campaigns PATCH lock:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  return NextResponse.json({
    ...saved,
    orderPatch: orderPatchFromPlayCampaign(saved),
  });
}

export async function PUT(request: Request, context: RouteContext) {
  const token = normalizePlayCampaignToken((await context.params).token);
  if (!token) return NextResponse.json({ error: 'Trūksta nuorodos' }, { status: 400 });
  const existing = await loadCampaignByToken(token);
  if (!existing) {
    return NextResponse.json({ error: 'Kampanijos nuoroda negalioja' }, { status: 404 });
  }
  if (existing.locked) {
    return NextResponse.json({ error: 'Patvirtintos kampanijos keisti negalima' }, { status: 409 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: 'Netinkamas JSON' }, { status: 400 });

  const agencyPlan = existing.campaign?.created_by_agency === true;
  let campaign = (body.campaign ?? existing.campaign) as Record<string, unknown>;
  let screens = (body.screens ?? existing.screens) as Array<Record<string, unknown>>;
  if (agencyPlan) {
    // Agentūros planas – tik ekranai, net jei naršyklė atsiųstų viadukus.
    campaign = enforceScreensOnlyCampaign(campaign && typeof campaign === 'object' ? campaign : {});
    screens = withoutViaductScreens(Array.isArray(screens) ? screens : [], await viaductScreenIds());
  }
  const next = normalizePlayPublicCampaign({
    ...existing,
    campaign,
    screens,
    status: existing.status,
    locked: existing.locked,
  });
  if (!next) return NextResponse.json({ error: 'Netinkama kampanija' }, { status: 400 });

  let saved;
  try {
    saved = await savePlayPublicCampaign(next);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko įrašyti nuorodos';
    console.error('play-campaigns PUT save:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  if (agencyPlan) {
    // Play užsakymas atnaujinamas iškart – agentūros sąrašas rodo naują kainą ir datas.
    try {
      await syncAgencyPlanOrder(saved);
    } catch (error) {
      console.error('play-campaigns PUT agency order sync:', error);
    }
  }

  return NextResponse.json({
    ...saved,
    orderPatch: orderPatchFromPlayCampaign(saved),
  });
}
