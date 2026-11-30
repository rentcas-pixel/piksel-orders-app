import { headers } from 'next/headers';
import { requireAppAccess } from '@/lib/app-auth';
import { isPlaySandboxHost } from '@/lib/play-sandbox-paths';
import { safePlayerMediaPath } from '@/lib/player-media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PLAYER_ORIGIN = 'https://player.piksel.lt';

/** Tas pats grotuvo failas per Play, kai naršyklė negali jo nuskaityti tiesiai. */
export async function GET(request: Request) {
  const host = (await headers()).get('host') || '';
  if (!isPlaySandboxHost(host)) {
    return Response.json({ error: 'Nerasta' }, { status: 404 });
  }

  const access = await requireAppAccess();
  if (access.error) return access.error;

  const path = safePlayerMediaPath(new URL(request.url).searchParams.get('path'));
  if (!path) return Response.json({ error: 'Blogas kelias' }, { status: 400 });

  let target: URL;
  try {
    target = new URL(path, PLAYER_ORIGIN);
  } catch {
    return Response.json({ error: 'Blogas kelias' }, { status: 400 });
  }
  if (target.origin !== PLAYER_ORIGIN || !target.pathname.startsWith('/media/')) {
    return Response.json({ error: 'Blogas kelias' }, { status: 400 });
  }

  const range = request.headers.get('range');
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      headers: range ? { Range: range } : {},
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return Response.json({ error: 'Nepasiekia grotuvo' }, { status: 502 });
  }
  if (upstream.status >= 300 && upstream.status < 400) {
    return Response.json({ error: 'Nepasiekia grotuvo' }, { status: 502 });
  }

  const headersOut = new Headers();
  const type = upstream.headers.get('content-type');
  if (type) headersOut.set('content-type', type);
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) headersOut.set('content-range', contentRange);
  const length = upstream.headers.get('content-length');
  if (length) headersOut.set('content-length', length);
  headersOut.set('accept-ranges', upstream.headers.get('accept-ranges') || 'bytes');
  headersOut.set('cache-control', 'private, max-age=300');

  return new Response(upstream.body, { status: upstream.status, headers: headersOut });
}
