import { NextResponse } from 'next/server';
import { getPlayCatalog } from '@/lib/play-catalog-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CATALOG_TTL_MS = 20_000;
let catalogCache: { at: number; screens: unknown } | null = null;

export async function GET() {
  try {
    if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
      return NextResponse.json(catalogCache.screens, { headers: { 'cache-control': 'no-store' } });
    }
    const { catalog } = await getPlayCatalog();
    catalogCache = { at: Date.now(), screens: catalog.screens };
    return NextResponse.json(catalog.screens, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Nepavyko nuskaityti katalogo';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
