import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * Hub-side SMTP fallback — IŠJUNGTA.
 * Alertai eina tik per player API → Resend (HTTPS).
 * Palikta, kad senas cron / rankinis POST negautų klaidos 404.
 */
export async function POST() {
  return NextResponse.json({
    ok: true,
    skipped: true,
    reason: 'Hub SMTP dispatch disabled — use Resend via player API',
    sent: [],
    skippedKeys: [],
    errors: [],
    openCount: 0,
  });
}
