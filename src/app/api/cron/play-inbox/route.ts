import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { runInboxWorker } from '@/lib/inbox/worker';
export const runtime = 'nodejs';
export const maxDuration = 300;
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret || ''}`);
  const actual = Buffer.from(request.headers.get('authorization') || '');
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // Explicit Play deployment flag; a shared Hub cron cannot activate this worker.
  if (process.env.PLAY_INBOX_DEPLOYMENT !== 'play') return NextResponse.json({ error: 'Play worker disabled' }, { status: 404 });
  try { return NextResponse.json(await runInboxWorker()); }
  catch (e) { console.error('Play inbox worker:', e); return NextResponse.json({ error: 'Inbox apdorojimas nepavyko.' }, { status: 500 }); }
}
