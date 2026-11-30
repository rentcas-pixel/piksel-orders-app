import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * Hub webhook SMTP monitoring alerts — IŠJUNGTA.
 * Alertai eina tik per player API → Resend.
 */
export async function POST() {
  return NextResponse.json({
    ok: true,
    skipped: true,
    reason:
      'Hub SMTP monitoring alert disabled — alerts go via Resend on player API only',
  });
}
