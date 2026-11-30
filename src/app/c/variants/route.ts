import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LOGO = '/Piksel-logo-black-2023.png';

const VARIANTS: Array<{ id: string; name: string; html: string }> = [
  {
    id: '1',
    name: 'Švarus centras',
    html: `
<main style="text-align:center;padding:40px 24px;">
  <img src="${LOGO}" alt="Piksel" width="168" style="display:block;margin:0 auto 32px;max-width:min(200px,68vw);height:auto;" />
  <h1 style="margin:0;font-size:34px;font-weight:700;letter-spacing:-0.03em;color:#0f172a;">Ačiū</h1>
</main>`,
  },
  {
    id: '2',
    name: 'Didelis Ačiū',
    html: `
<main style="text-align:center;padding:48px 24px;">
  <img src="${LOGO}" alt="Piksel" width="120" style="display:block;margin:0 auto 40px;max-width:min(140px,50vw);height:auto;opacity:0.92;" />
  <h1 style="margin:0;font-size:clamp(48px,12vw,88px);font-weight:750;letter-spacing:-0.05em;color:#0f172a;line-height:1;">Ačiū</h1>
</main>`,
  },
  {
    id: '3',
    name: 'Linija tarp',
    html: `
<main style="text-align:center;padding:48px 24px;display:flex;flex-direction:column;align-items:center;gap:0;">
  <img src="${LOGO}" alt="Piksel" width="150" style="display:block;max-width:min(180px,60vw);height:auto;" />
  <div style="width:48px;height:1px;background:#cbd5e1;margin:28px 0;"></div>
  <h1 style="margin:0;font-size:30px;font-weight:650;letter-spacing:-0.02em;color:#0f172a;">Ačiū</h1>
</main>`,
  },
  {
    id: '4',
    name: 'Atmosfera',
    html: `
<main style="text-align:center;padding:56px 24px;min-height:70vh;display:flex;flex-direction:column;align-items:center;justify-content:center;
  background:
    radial-gradient(900px 420px at 50% 0%, #e2e8f0 0%, transparent 55%),
    radial-gradient(700px 380px at 80% 100%, #f1f5f9 0%, transparent 50%);">
  <img src="${LOGO}" alt="Piksel" width="156" style="display:block;margin:0 auto 28px;max-width:min(190px,65vw);height:auto;" />
  <h1 style="margin:0;font-size:36px;font-weight:700;letter-spacing:-0.04em;color:#0f172a;">Ačiū</h1>
</main>`,
  },
  {
    id: '5',
    name: 'Kompaktiškas',
    html: `
<main style="text-align:center;padding:28px 22px;border:1px solid #e2e8f0;border-radius:18px;background:#fff;
  box-shadow:0 16px 40px rgba(15,23,42,0.06);">
  <img src="${LOGO}" alt="Piksel" width="132" style="display:block;margin:0 auto 20px;max-width:min(160px,55vw);height:auto;" />
  <h1 style="margin:0;font-size:26px;font-weight:700;letter-spacing:-0.02em;color:#0f172a;">Ačiū</h1>
</main>`,
  },
];

function pageHtml(activeId: string): string {
  const active = VARIANTS.find((v) => v.id === activeId) || VARIANTS[0];
  const tabs = VARIANTS.map(
    (v) =>
      `<a href="?v=${v.id}" style="text-decoration:none;padding:8px 12px;border-radius:999px;font-size:13px;font-weight:650;${
        v.id === active.id
          ? 'background:#0f172a;color:#fff;'
          : 'background:#fff;color:#475569;border:1px solid #e2e8f0;'
      }">${v.id}. ${v.name}</a>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="lt">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>Ačiū variantai</title>
</head>
<body style="margin:0;min-height:100vh;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a;">
  <div style="position:sticky;top:0;z-index:10;padding:14px 16px;background:rgba(248,250,252,0.92);backdrop-filter:blur(8px);border-bottom:1px solid #e2e8f0;">
    <div style="max-width:920px;margin:0 auto;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:center;">
      ${tabs}
    </div>
    <p style="margin:10px 0 0;text-align:center;font-size:12px;color:#94a3b8;">Pasirink variantą — parašyk numerį, pritaikysiu tikram /c/[token]</p>
  </div>
  <div style="min-height:calc(100vh - 110px);display:flex;align-items:center;justify-content:center;padding:24px;">
    ${active.html}
  </div>
</body>
</html>`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const v = url.searchParams.get('v') || '1';
  return new NextResponse(pageHtml(v), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
