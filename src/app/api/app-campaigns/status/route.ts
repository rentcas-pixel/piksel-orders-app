import { NextResponse } from 'next/server';
import { fetchAppCampaignNames, isAppPikselConfigured } from '@/lib/app-piksel-client';
import { buildAppOrderKeyIndex, extractAppOrderKeys } from '@/lib/app-piksel-match';
import { isHubProductionHost, isPlaySandboxHost } from '@/lib/play-sandbox-paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const host = request.headers.get('host') || '';
  if (!isPlaySandboxHost(host) && !isHubProductionHost(host)) {
    return NextResponse.json({ error: 'Tik play / hub' }, { status: 404 });
  }

  if (!isAppPikselConfigured()) {
    return NextResponse.json({
      ok: false,
      configured: false,
      keys: [],
      error: 'Nėra APP_PIKSEL_EMAIL / APP_PIKSEL_PASSWORD',
    });
  }

  try {
    const names = await fetchAppCampaignNames();
    const keys = [...buildAppOrderKeyIndex(names)];
    return NextResponse.json({
      ok: true,
      configured: true,
      keys,
      count: keys.length,
      samples: names.filter((name) => extractAppOrderKeys(name).length > 0).slice(0, 8),
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        keys: [],
        error: error instanceof Error ? error.message : 'Nepavyko pasiekti app.piksel.lt',
      },
      { status: 502 }
    );
  }
}
