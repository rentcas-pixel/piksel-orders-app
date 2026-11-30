import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let cachedScreens: { at: number; body: unknown } | null = null;
const CACHE_MS = 10 * 60 * 1000;

export async function GET() {
  if (cachedScreens && Date.now() - cachedScreens.at < CACHE_MS) {
    return NextResponse.json(cachedScreens.body);
  }
  try {
    const response = await fetch('https://www.piksel.lt/api/screens?scope=all', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      return NextResponse.json(
        { error: `piksel.lt ${response.status}` },
        { status: 502 }
      );
    }
    const screens = Array.isArray(data)
      ? data
      : Array.isArray((data as { screens?: unknown })?.screens)
        ? (data as { screens: unknown[] }).screens
        : Array.isArray((data as { items?: unknown })?.items)
          ? (data as { items: unknown[] }).items
          : [];
    cachedScreens = { at: Date.now(), body: screens };
    return NextResponse.json(screens);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Nepavyko užkrauti ekranų' },
      { status: 502 }
    );
  }
}
