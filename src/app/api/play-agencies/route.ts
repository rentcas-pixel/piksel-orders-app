import { NextResponse } from 'next/server';
import { getPlayCatalog } from '@/lib/play-catalog-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { catalog } = await getPlayCatalog();
    return NextResponse.json(catalog.agencies, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko nuskaityti agentūrų';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
