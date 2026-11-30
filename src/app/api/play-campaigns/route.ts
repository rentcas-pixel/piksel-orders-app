import { NextResponse } from 'next/server';
import { requireAppAccess } from '@/lib/app-auth';
import {
  generatePlayCampaignToken,
  normalizePlayCampaignToken,
  normalizePlayPublicCampaign,
  playCampaignKindForOrderId,
  orderPatchFromPlayCampaign,
} from '@/lib/play-public-campaigns';
import {
  getPlayPublicCampaign,
  getPlayPublicCampaignByOrderId,
  savePlayPublicCampaign,
} from '@/lib/play-public-campaigns-store';

/** Naršyklės pasiūlytas tokenas tinka, tik jei jis dar niekam nepriklauso arba priklauso šiam užsakymui. */
async function tokenFreeForOrder(token: string, orderId: string): Promise<boolean> {
  if (!token) return false;
  try {
    const owner = await getPlayPublicCampaign(token);
    return !owner || owner.orderId === orderId;
  } catch (error) {
    console.error('play-campaigns POST token owner:', error);
    return false;
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Nuorodos paieška pagal užsakymą ir kūrimas — tik darbuotojams. Klientas naudoja /[token]. */
export async function GET(request: Request) {
  const access = await requireAppAccess();
  if (access.error) return access.error;
  const orderId = new URL(request.url).searchParams.get('orderId')?.trim() || '';
  if (!orderId) {
    return NextResponse.json({ error: 'Trūksta orderId' }, { status: 400 });
  }
  try {
    const record = await getPlayPublicCampaignByOrderId(orderId);
    if (!record) return NextResponse.json({ error: 'Nerasta' }, { status: 404 });
    return NextResponse.json(record);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko nuskaityti nuorodos';
    console.error('play-campaigns GET:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAppAccess();
  if (access.error) return access.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: 'Netinkamas JSON' }, { status: 400 });

  const orderId = String(body.orderId || '').trim();
  if (!orderId) return NextResponse.json({ error: 'Trūksta orderId' }, { status: 400 });

  let existing = null;
  try {
    existing = await getPlayPublicCampaignByOrderId(orderId);
  } catch (error) {
    console.error('play-campaigns POST lookup:', error);
  }
  const proposed = normalizePlayCampaignToken(body.token);
  const token =
    existing?.token ||
    ((await tokenFreeForOrder(proposed, orderId)) ? proposed : '') ||
    generatePlayCampaignToken();
  const kind = playCampaignKindForOrderId(orderId);
  const record = normalizePlayPublicCampaign({
    ...existing,
    ...body,
    token,
    orderId,
    kind,
    status: String(body.status || existing?.status || 'awaiting_approval'),
    locked: Boolean(body.locked ?? existing?.locked),
  });
  if (!record) return NextResponse.json({ error: 'Netinkama kampanija' }, { status: 400 });
  let saved;
  try {
    saved = await savePlayPublicCampaign(record);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko įrašyti nuorodos';
    console.error('play-campaigns POST save:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  return NextResponse.json({ ...saved, orderPatch: orderPatchFromPlayCampaign(saved) });
}
