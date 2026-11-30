import { NextResponse } from 'next/server';
import { getPlayerApiBase } from '@/lib/player-bridge';

export const runtime = 'nodejs';

/**
 * Rankinis / cron health check — paleidžia API monitoring check
 * (incidentai + webhook į /api/monitoring/alert).
 */
export async function POST(request: Request) {
  const secret =
    process.env.ALERT_WEBHOOK_SECRET?.trim() ||
    process.env.MONITORING_ALERT_SECRET?.trim() ||
    '';
  if (secret) {
    const header = request.headers.get('x-alert-secret') || '';
    let bodySecret = '';
    try {
      const body = await request.json();
      bodySecret = String(body?.secret || '');
    } catch {
      /* empty body ok if header set */
    }
    if (header !== secret && bodySecret !== secret) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  const base = getPlayerApiBase();
  try {
    const res = await fetch(`${base}/api/admin/monitoring/check`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.error || `API ${res.status}` },
        { status: 502 }
      );
    }
    return NextResponse.json({ ok: true, base, ...data });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Nepasiekia player API',
      },
      { status: 502 }
    );
  }
}
