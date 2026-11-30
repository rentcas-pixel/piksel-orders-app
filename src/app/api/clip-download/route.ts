import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Tik iš player serverio – ne atviras proxy. */
const ALLOWED_ORIGIN = 'https://player.piksel.lt';

function safeFilename(raw: string): string {
  const name = raw.replace(/[\\/\r\n"]/g, '_').trim();
  return name || 'klipas';
}

/** Atsiunčia klipą iš player serverio su originaliu (įkėlimo) pavadinimu. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const rawUrl = params.get('url') || '';
  const filename = safeFilename(params.get('name') || '');

  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: 'Blogas adresas' }, { status: 400 });
  }
  if (target.origin !== ALLOWED_ORIGIN) {
    return NextResponse.json({ error: 'Neleidžiamas adresas' }, { status: 400 });
  }

  const upstream = await fetch(target, { cache: 'no-store' });
  if (!upstream.ok || !upstream.body) {
    return NextResponse.json({ error: 'Klipo rasti nepavyko' }, { status: 502 });
  }

  const headers = new Headers();
  headers.set('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
  const length = upstream.headers.get('content-length');
  if (length) headers.set('Content-Length', length);
  const ascii = filename.replace(/[^\x20-\x7E]/g, '_');
  headers.set(
    'Content-Disposition',
    `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  headers.set('Cache-Control', 'no-store');
  return new Response(upstream.body, { status: 200, headers });
}
