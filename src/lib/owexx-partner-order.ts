import { resolveCampaignIntensityLabel } from '@/lib/campaign-intensity';
import { getPlayCatalog } from '@/lib/play-catalog-store';
import { downloadCloudClipFiles, getCloudOrder, listCloudClips } from '@/lib/play-cloud-store';
import { isClipDeliveryScreen, owexxClipSendDecision, type OrderClipScreen } from '@/lib/order-clips';
import { toCampaignOrderInput } from '@/lib/reklamos-planas-data';
import { unflattenCampaignGrid } from '@/lib/reklamos-planas-grid';
import { owexxPartnerPushEnabled } from '@/lib/owexx-live-push';
import {
  isOwexxOwner,
  owexxCodesForScreen,
  owexxLinkForScreenId,
  owexxPlanCode,
  type OwexxScreenLink,
} from '@/lib/owexx-screen-codes';

const BASE = 'https://www.owexx.com/reklamosplotai/api/partner/v1';

export type OwexxScreenRef = {
  id: string;
  name: string;
  city: string;
  owner?: string;
};

type OwexxJson = {
  error?: string;
  code?: string;
  order?: { id?: string; inquiryId?: string; media?: { status?: string } };
  mediaId?: string;
  uploadUrl?: string;
  unassigned?: Array<{ mediaId?: string; reason?: string; error?: string }>;
};

export type OwexxPushResult =
  | {
      ok: true;
      inquiryId: string;
      orderId: string;
      media: string;
      message?: string;
    }
  | { ok: false; error: string };

function partnerKey(): string | null {
  const key = process.env.OWEXX_PARTNER_API_KEY?.trim();
  return key || null;
}

function clipMime(name: string, mime: string): string {
  const given = mime.trim().toLowerCase();
  if (given && given !== 'application/octet-stream') return mime;
  const lower = name.toLowerCase();
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return mime || 'application/octet-stream';
}

function isIndividualPlan(intensity: string): boolean {
  const key = intensity
    .trim()
    .toLocaleLowerCase('lt-LT')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return key === 'individualus' || key === 'individual';
}

function day(value: unknown): string {
  const match = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] || '';
}

function partnerOrderId(orderId: string, invoiceId: string): string {
  const raw = String(invoiceId || orderId || '').trim() || 'order';
  const safe = raw.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return `PX-${safe || 'order'}`;
}

function collectCodes(screens: OwexxScreenRef[]): {
  codes: string[];
  missing: string[];
} {
  const codes: string[] = [];
  const missing: string[] = [];
  for (const screen of screens) {
    const link: OwexxScreenLink | null = owexxCodesForScreen(screen);
    const label = `${screen.city} ${screen.name}`.trim();
    if (!link) {
      missing.push(label);
      continue;
    }
    codes.push(...link.codes);
  }
  return { codes: [...new Set(codes)], missing };
}

async function owexxJson(path: string, init: RequestInit): Promise<{ status: number; body: OwexxJson }> {
  const key = partnerKey();
  if (!key) throw new Error('OWEXX_PARTNER_API_KEY neįrašytas serveryje');
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${key}`,
      ...(init.body && !(init.body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(60_000),
  });
  const text = await response.text();
  let body: OwexxJson = {};
  if (text) {
    try {
      body = JSON.parse(text) as OwexxJson;
    } catch {
      body = { error: text.slice(0, 300) };
    }
  }
  return { status: response.status, body };
}

function fail(status: number, body: OwexxJson, fallback: string): string {
  const reason = body.error || fallback;
  return body.code ? `${reason} (${body.code})` : `${reason} (${status})`;
}

export async function pushOwexxPartnerOrder(input: {
  orderId: string;
  invoiceId?: string;
  client: string;
  from: unknown;
  to: unknown;
  intensity: string;
  viaduct: boolean;
  viaductFrequency: number;
  clipSeconds: number;
  grid: unknown;
  note?: string;
  screens: OwexxScreenRef[];
  clipIds?: string[];
  heldClipNames?: string[];
}): Promise<OwexxPushResult> {
  if (!partnerKey()) {
    return { ok: false, error: 'OWEXX_PARTNER_API_KEY neįrašytas serveryje' };
  }
  const dateFrom = day(input.from);
  const dateTo = day(input.to);
  if (!dateFrom || !dateTo) {
    return { ok: false, error: 'Owexx užsakymui trūksta datų' };
  }
  const { codes, missing } = collectCodes(input.screens);
  if (missing.length || codes.length === 0) {
    const parts = [];
    if (missing.length) parts.push(`nėra kodo: ${missing.join(', ')}`);
    if (!codes.length && !missing.length) parts.push('nėra Owexx ekranų');
    return { ok: false, error: `Owexx užsakymas nesukurtas. ${parts.join('. ')}` };
  }

  const grid = unflattenCampaignGrid(input.grid);
  const hasHour = grid.some((day) => day.some(Boolean));
  const note = [
    input.note,
    isIndividualPlan(input.intensity) ? 'Išdėstymas individualus. Rodyti pagal grid.' : '',
  ]
    .filter(Boolean)
    .join('\n');
  const created = await owexxJson('/orders', {
    method: 'POST',
    body: JSON.stringify({
      partnerOrderId: partnerOrderId(input.orderId, input.invoiceId || ''),
      screens: codes,
      dateFrom,
      dateTo,
      plan: owexxPlanCode({
        intensity: input.intensity,
        viaduct: input.viaduct,
        viaductFrequency: input.viaductFrequency,
      }),
      clipSeconds: Math.max(1, Math.round(input.clipSeconds || 10)),
      client: { name: input.client || 'Piksel' },
      ...(note ? { note } : {}),
      ...(hasHour ? { grid } : {}),
    }),
  });
  if (created.status !== 200 && created.status !== 201) {
    return { ok: false, error: fail(created.status, created.body, 'Owexx neužsakė') };
  }
  const orderId = String(created.body.order?.id || '');
  const inquiryId = String(created.body.order?.inquiryId || '');
  if (!orderId) {
    return { ok: false, error: 'Owexx priėmė užsakymą, bet negrąžino numerio' };
  }

  let clips: Awaited<ReturnType<typeof downloadCloudClipFiles>> = [];
  try {
    clips = await downloadCloudClipFiles(input.orderId, input.clipIds);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'nepavyko paimti klipų';
    return {
      ok: true,
      inquiryId,
      orderId,
      media: created.body.order?.media?.status || 'no_media',
      message: `Owexx užsakymas sukurtas (${inquiryId || orderId}). Klipų nepavyko paimti: ${reason}`,
    };
  }
  const held = (input.heldClipNames || []).filter(Boolean);
  if (clips.length === 0) {
    const heldNote = held.length ? ` Sulaikyta, nes skirta ne visiems Owexx ekranams: ${held.join(', ')}.` : '';
    return {
      ok: true,
      inquiryId,
      orderId,
      media: created.body.order?.media?.status || 'no_media',
      message: `Owexx užsakymas sukurtas (${inquiryId || orderId}).${heldNote || ' Prisegto klipo debesyje nebuvo, todėl failas nenuėjo.'}`,
    };
  }

  const accepted: string[] = [];
  const rejected: string[] = [];
  for (const clip of clips) {
    const uploaded = await uploadOneClip(orderId, clip);
    if (uploaded.ok) accepted.push(uploaded.mediaId);
    else rejected.push(`${clip.name}: ${uploaded.error}`);
  }
  if (accepted.length) {
    const assigned = await owexxJson(`/orders/${encodeURIComponent(orderId)}/media`, {
      method: 'PUT',
      body: JSON.stringify({ mediaIds: accepted, mode: 'replace' }),
    });
    if (assigned.status !== 200 && assigned.status !== 201) {
      rejected.push(fail(assigned.status, assigned.body, 'klipų priskyrimas nepavyko'));
    }
    for (const row of assigned.body.unassigned || []) {
      rejected.push(row.reason || row.error || row.mediaId || 'nepriskirtas');
    }
  }

  const heldNote = held.length
    ? ` Sulaikyta, nes skirta ne visiems Owexx ekranams: ${held.join(', ')}.`
    : '';
  const message = rejected.length
    ? `Owexx užsakymas sukurtas (${inquiryId || orderId}). Klipai: ${rejected.join('; ')}.${heldNote}`
    : `Owexx užsakymas sukurtas (${inquiryId || orderId}). Klipai įkelti (${accepted.length}).${heldNote}`;
  return {
    ok: true,
    inquiryId,
    orderId,
    media: rejected.length ? 'partial' : 'uploaded',
    message,
  };
}

async function uploadOneClip(
  orderId: string,
  clip: { name: string; mime: string; bytes: Buffer }
): Promise<{ ok: true; mediaId: string } | { ok: false; error: string }> {
  const mime = clipMime(clip.name, clip.mime || '');
  const slot = await owexxJson(`/orders/${encodeURIComponent(orderId)}/media/upload-url`, {
    method: 'POST',
    body: JSON.stringify({
      name: clip.name,
      mime,
      size: clip.bytes.length,
    }),
  });
  if (!slot.body.uploadUrl || !slot.body.mediaId) {
    return { ok: false, error: fail(slot.status, slot.body, 'nėra įkėlimo nuorodos') };
  }
  const put = await fetch(slot.body.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mime },
    body: new Uint8Array(clip.bytes),
    signal: AbortSignal.timeout(120_000),
  });
  if (!put.ok) {
    return { ok: false, error: `failas neįkeltas (${put.status})` };
  }
  const confirmed = await owexxJson(`/orders/${encodeURIComponent(orderId)}/media`, {
    method: 'POST',
    body: JSON.stringify({ mediaId: slot.body.mediaId, name: clip.name }),
  });
  if (confirmed.status !== 200 && confirmed.status !== 201) {
    return { ok: false, error: fail(confirmed.status, confirmed.body, 'klipas atmestas') };
  }
  return { ok: true, mediaId: slot.body.mediaId };
}

export async function sendStoredOrderToOwexx(
  orderId: string
): Promise<OwexxPushResult | { ok: true; skipped: true }> {
  if (!owexxPartnerPushEnabled()) return { ok: true, skipped: true };
  const stored = await getCloudOrder(orderId);
  if (!stored) return { ok: false, error: 'Play užsakymas nerastas.' };
  const order = stored as {
    id?: string;
    screens?: string[];
    invoice_id?: string;
    client?: string;
    from?: string;
    to?: string;
    intensity?: string;
    viaduct?: boolean;
    viaduct_frequency?: number;
    details?: {
      plan?: {
        intensity?: string;
        viaductFrequency?: number;
        screenRows?: Array<Record<string, unknown>>;
      };
    };
  };
  const catalogScreens = (await getPlayCatalog()).catalog.screens;
  const catalogById = new Map(catalogScreens.map((screen) => [screen.id, screen]));
  const details = order.details;
  const rows = Array.isArray(details?.plan?.screenRows) ? details.plan.screenRows : [];
  const rowById = new Map(
    rows
      .map((row) => [String(row.catalogId || row.screen_id || '').trim(), row] as const)
      .filter(([id]) => Boolean(id))
  );
  const screenIds = [
    ...new Set(
      [
        ...(order.screens || []),
        ...rows.map((row) => String(row.catalogId || row.screen_id || '')),
      ]
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    ),
  ];
  const owexxScreens = screenIds.flatMap((id) => {
    const catalogScreen = catalogById.get(id);
    const row = rowById.get(id);
    const owner = String(catalogScreen?.owner || row?.owner || '');
    const known = Boolean(owexxLinkForScreenId(id));
    if (!known && !isOwexxOwner(owner)) return [];
    return [
      {
        id,
        name: String(catalogScreen?.name || row?.name || ''),
        city: String(catalogScreen?.city || row?.city || ''),
        owner: 'Owexx',
      },
    ];
  });
  if (owexxScreens.length === 0) return { ok: true, skipped: true };

  const deliveryScreens: OrderClipScreen[] = screenIds.flatMap((id) => {
    const catalogScreen = catalogById.get(id);
    const row = rowById.get(id);
    const screen: OrderClipScreen = {
      id,
      name: String(catalogScreen?.name || row?.name || ''),
      city: String(catalogScreen?.city || row?.city || ''),
      owner: String(catalogScreen?.owner || row?.owner || ''),
      type: String(catalogScreen?.type || row?.type || ''),
      resolution: String(catalogScreen?.resolution || row?.resolution || ''),
    };
    return isClipDeliveryScreen(screen) ? [screen] : [];
  });
  let clipIds: string[] | undefined;
  let heldClipNames: string[] = [];
  try {
    const cloudClips = await listCloudClips(String(order.id || orderId));
    clipIds = [];
    for (const clip of cloudClips) {
      const names = Array.isArray(clip.displayScreenNames)
        ? clip.displayScreenNames.map((name) => String(name || '').trim()).filter(Boolean)
        : undefined;
      const decision = owexxClipSendDecision(
        {
          filename: String(clip.filename || ''),
          mimeType: String(clip.mimeType || ''),
          width: typeof clip.width === 'number' ? clip.width : null,
          height: typeof clip.height === 'number' ? clip.height : null,
          resolutionKey: typeof clip.resolutionKey === 'string' ? clip.resolutionKey : null,
          uploadKind: (clip.uploadKind === 'static' || clip.uploadKind === 'video'
            ? clip.uploadKind
            : '') as 'video',
          displayScreenNames: names,
          displayScreensManual: clip.displayScreensManual === true,
        },
        deliveryScreens
      );
      if (decision === 'send') clipIds.push(clip.id);
      if (decision === 'hold') heldClipNames.push(String(clip.filename || clip.id));
    }
  } catch (error) {
    console.error('owexx clip filter', error);
    clipIds = undefined;
    heldClipNames = [];
  }

  const campaignOrder = toCampaignOrderInput(order as unknown as Record<string, unknown>);
  const frequency =
    Number(
      (order as { viaduct_frequency?: number }).viaduct_frequency ||
        details?.plan?.viaductFrequency ||
        campaignOrder.viaduct_frequency
    ) || 1;
  return pushOwexxPartnerOrder({
    orderId: String(order.id || orderId),
    invoiceId: String(order.invoice_id || ''),
    client: String(order.client || campaignOrder.client || 'Piksel'),
    from: order.from,
    to: order.to,
    intensity: String(
      order.intensity || details?.plan?.intensity || resolveCampaignIntensityLabel(campaignOrder)
    ),
    viaduct: Boolean(order.viaduct),
    viaductFrequency: frequency,
    clipSeconds: Number(campaignOrder.clip_duration) || 10,
    grid: campaignOrder.grid,
    screens: owexxScreens,
    clipIds,
    heldClipNames,
  });
}
