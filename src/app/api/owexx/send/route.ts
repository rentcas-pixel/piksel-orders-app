import { NextResponse } from 'next/server';
import { sendStoredOrderToOwexx } from '@/lib/owexx-partner-order';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { orderId?: string } | null;
    const orderId = String(body?.orderId || '').trim();
    if (!orderId) {
      return NextResponse.json({ error: 'Trūksta orderId' }, { status: 400 });
    }
    const result = await sendStoredOrderToOwexx(orderId);
    if ('skipped' in result) {
      return NextResponse.json({ ok: true, skipped: true });
    }
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 422 });
    }
    return NextResponse.json({
      ok: true,
      inquiryId: result.inquiryId,
      orderId: result.orderId,
      message:
        result.message ||
        `Owexx užsakymas sukurtas${result.inquiryId ? ` (${result.inquiryId})` : ''}.`,
    });
  } catch (error) {
    console.error('owexx/send', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Owexx nepasiekiamas' },
      { status: 500 }
    );
  }
}
