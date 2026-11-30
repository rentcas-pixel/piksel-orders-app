import { NextResponse, type NextRequest } from 'next/server';
import { isLocalDevHost } from '@/lib/code-map/access';
import { analyzeCodeMap } from '@/lib/code-map/analyze';
import { getCodeMapCache, setCodeMapCache } from '@/lib/code-map/cache';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function denied(request: NextRequest) {
  if (!isLocalDevHost(request.headers.get('host'))) {
    return NextResponse.json({ error: 'Kodo žemėlapis veikia tik lokaliai.' }, { status: 404 });
  }
  return null;
}

function optionsFrom(request: NextRequest) {
  const base = request.nextUrl.searchParams.get('base') || 'main';
  const includeWorktree = request.nextUrl.searchParams.get('worktree') !== '0';
  return { base, includeWorktree };
}

export async function GET(request: NextRequest) {
  const block = denied(request);
  if (block) return block;
  const options = optionsFrom(request);
  const cached = getCodeMapCache();
  const same =
    cached &&
    cached.report.baseRequest === options.base &&
    cached.report.includeWorktree === options.includeWorktree;
  if (same && cached) return NextResponse.json(cached.report);
  try {
    const report = await analyzeCodeMap(options);
    setCodeMapCache(report);
    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Analizė nepavyko';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const block = denied(request);
  if (block) return block;
  const options = optionsFrom(request);
  try {
    const previous = getCodeMapCache();
    const report = await analyzeCodeMap(options);
    if (
      previous &&
      previous.report.baseRequest === options.base &&
      previous.report.includeWorktree === options.includeWorktree &&
      previous.report.testRun.ran
    ) {
      report.testRun = previous.report.testRun;
    }
    setCodeMapCache(report);
    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Analizė nepavyko';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
