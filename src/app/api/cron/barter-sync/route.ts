import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { runBarterNightly } from '@/lib/barter-nightly';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret || ''}`);
  const actual = Buffer.from(request.headers.get('authorization') || '');
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (process.env.PLAY_INBOX_DEPLOYMENT !== 'play') {
    return NextResponse.json({ error: 'Play worker disabled' }, { status: 404 });
  }
  try {
    return NextResponse.json(await runBarterNightly());
  } catch (error) {
    console.error('Barter sync:', error);
    return NextResponse.json({ error: 'Barterio valandų patikrinimas nepavyko.' }, { status: 500 });
  }
}
