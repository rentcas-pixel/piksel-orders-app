import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { requireAppAccess } from '@/lib/app-auth';
import { getPlayCatalog, savePlayCatalog } from '@/lib/play-catalog-store';
import { isPlaySandboxHost } from '@/lib/play-sandbox-paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function denyOutsidePlay(host: string) {
  if (!isPlaySandboxHost(host)) {
    return NextResponse.json({ error: 'Nerasta' }, { status: 404 });
  }
  return null;
}

export async function GET() {
  const host = (await headers()).get('host') || '';
  const denied = denyOutsidePlay(host);
  if (denied) return denied;
  try {
    const result = await getPlayCatalog();
    return NextResponse.json(result, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko nuskaityti katalogo';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const host = (await headers()).get('host') || '';
  const denied = denyOutsidePlay(host);
  if (denied) return denied;
  const access = await requireAppAccess();
  if (access.error) return access.error;
  try {
    const body = await request.json();
    const catalog = await savePlayCatalog(body);
    return NextResponse.json({ catalog, source: 'cloud' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko išsaugoti katalogo';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
