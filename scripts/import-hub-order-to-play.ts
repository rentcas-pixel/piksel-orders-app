/**
 * Hub užsakymą nukopijuoja į Play debesį (test-hub-{invoice_id}).
 *
 *   npx tsx scripts/import-hub-order-to-play.ts --invoice=5354
 *   npx tsx scripts/import-hub-order-to-play.ts --invoices=5209,5279 --force
 */
import fs from 'fs';
import path from 'path';
import { hubOrderToPlayTestOrder, playHubImportId, type HubImportScreen } from '@/lib/hub-play-import';
import { applyCatalogToScreens, isPikselOwnedScreen } from '@/lib/order-clips';
import { getCloudOrder, listCloudOrders, saveCloudOrder } from '@/lib/play-cloud-store';

const POCKETBASE_URL = process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://get.piksel.lt';

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env) || !process.env[key]) {
      process.env[key] = value;
    }
  }
}

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((item) => item.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function pocketbaseJson(pathname: string, params: Record<string, string>) {
  const url = new URL(`${POCKETBASE_URL}${pathname}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`PocketBase ${response.status} ${url.pathname}`);
  return response.json() as Promise<{
    items?: Array<Record<string, unknown>>;
    totalPages?: number;
  }>;
}

function loadPricingCatalog() {
  const file = path.join(process.cwd(), 'docs/screens-pricing.json');
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    screens?: Array<{
      id?: string;
      name?: string;
      city?: string;
      resolution?: string;
      owner?: string;
      type?: string;
    }>;
  };
  return parsed.screens || [];
}

async function loadPartners() {
  const data = await pocketbaseJson('/api/collections/partners/records', {
    perPage: '50',
    fields: 'id,name',
  });
  return new Map(
    (data.items || []).map((row) => [String(row.id || ''), String(row.name || '').trim()])
  );
}

async function importInvoice(
  invoiceId: string,
  partners: Map<string, string>,
  catalog: ReturnType<typeof loadPricingCatalog>,
  force: boolean
) {
  const playId = playHubImportId(invoiceId);
  const existing = await getCloudOrder(playId);
  if (existing && !force) {
    return {
      status: 'skipped',
      invoice_id: invoiceId,
      id: playId,
      client: String((existing as { client?: string }).client || ''),
    };
  }

  const orders = await pocketbaseJson('/api/collections/orders/records', {
    filter: `invoice_id="${invoiceId}"`,
    perPage: '1',
  });
  const raw = orders.items?.[0];
  if (!raw) throw new Error(`Hub užsakymas ${invoiceId} nerastas`);

  const screenIds = Array.isArray(raw.screens) ? raw.screens.map(String) : [];
  let screens: HubImportScreen[] = [];
  if (screenIds.length) {
    const filter = screenIds.map((id) => `id="${id}"`).join(' || ');
    const screenRows = await pocketbaseJson('/api/collections/screens/records', {
      filter: `(${filter})`,
      perPage: '200',
      fields: 'id,name,city,type,resolution,viaduct,partner',
    });
    screens = (screenRows.items || []).map((row) => ({
      id: String(row.id || ''),
      name: String(row.name || ''),
      city: String(row.city || ''),
      type: String(row.type || ''),
      resolution: String(row.resolution || ''),
      owner: partners.get(String(row.partner || '')) || undefined,
    }));
    screens = applyCatalogToScreens(screens, catalog);
  }

  const order = hubOrderToPlayTestOrder(raw, screens);
  // Hub rankinė (spec.) kaina laikoma atskirai – be jos kopija gautų skaičiuoklės kainą.
  const { SupabaseService } = await import('@/lib/supabase-service');
  const specPrice = await SupabaseService.getOrderSpecPrice(String(raw.id || '')).catch(() => null);
  if (specPrice != null && specPrice > 0) {
    order.final_price = specPrice;
    if (order.details) {
      order.details.total = specPrice;
      order.details.finalPrice = specPrice;
    }
  }
  if (existing && typeof existing === 'object') {
    const prev = existing as {
      media_received?: boolean;
      details?: { live?: unknown };
    };
    order.media_received = Boolean(prev.media_received);
    if (prev.details?.live && order.details) {
      order.details.live = prev.details.live as typeof order.details.live;
    }
  }
  await saveCloudOrder(order);
  const piksel = screens.filter(isPikselOwnedScreen).map((screen) => screen.name);
  const partner = screens
    .filter((screen) => !isPikselOwnedScreen(screen))
    .map((screen) => `${screen.name} (${screen.owner})`);
  return {
    status: existing ? 'updated' : 'imported',
    id: order.id,
    client: order.client,
    invoice_id: order.invoice_id,
    from: order.from,
    to: order.to,
    intensity: order.intensity,
    origin: order.details.origin,
    piksel,
    partner,
  };
}

function dateOnly(value: unknown): string {
  return String(value || '').slice(0, 10);
}

function normName(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function screenOverlapRatio(left: string[], right: string[]): number {
  if (!left.length || !right.length) return 0;
  const known = new Set(left);
  const shared = right.filter((id) => known.has(id)).length;
  return shared / Math.min(left.length, right.length);
}

async function fetchAll(pathname: string, params: Record<string, string>) {
  const items: Array<Record<string, unknown>> = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages && page <= 50) {
    const data = await pocketbaseJson(pathname, {
      ...params,
      page: String(page),
      perPage: '200',
    });
    totalPages = data.totalPages || 1;
    items.push(...(data.items || []));
    page += 1;
  }
  return items;
}

type PlayCard = {
  id: string;
  origin: 'hub' | 'play';
  num: string;
  name: string;
  from: string;
  to: string;
  screens: string[];
  hubOrderId: string;
};

function playCards(rows: unknown[]): PlayCard[] {
  const cards: PlayCard[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const order = row as {
      id?: string;
      invoice_id?: string;
      client?: string;
      from?: string;
      to?: string;
      screens?: string[];
      details?: { origin?: string; hubOrderId?: string; plan?: { screenRows?: Array<{ catalogId?: string; id?: string }> } };
    };
    const id = String(order.id || '');
    const screenIds = new Set<string>();
    for (const screenId of order.screens || []) {
      const value = String(screenId || '').trim();
      if (value) screenIds.add(value);
    }
    for (const screen of order.details?.plan?.screenRows || []) {
      const value = String(screen.catalogId || screen.id || '').trim();
      if (value) screenIds.add(value);
    }
    cards.push({
      id,
      origin: order.details?.origin === 'hub' || id.startsWith('test-hub-') ? 'hub' : 'play',
      num: String(order.invoice_id || '').trim(),
      name: normName(order.client),
      from: dateOnly(order.from),
      to: dateOnly(order.to),
      screens: [...screenIds],
      hubOrderId: String(order.details?.hubOrderId || ''),
    });
  }
  return cards;
}

function matchesManualPlay(raw: Record<string, unknown>, manuals: PlayCard[]): boolean {
  const name = normName(raw.client);
  if (!name) return false;
  const from = dateOnly(raw.from);
  const to = dateOnly(raw.to);
  const screens = Array.isArray(raw.screens) ? raw.screens.map(String) : [];
  return manuals.some((play) => {
    if (play.name !== name) return false;
    if (!(from <= play.to && play.from <= to)) return false;
    const sameDates = from === play.from && to === play.to;
    return sameDates || screenOverlapRatio(screens, play.screens) >= 0.7;
  });
}

async function importLiveApproved(dryRun: boolean, pocketFilter?: string) {
  const today = new Date().toISOString().slice(0, 10);
  const [partners, catalog, rawOrders, cloud] = await Promise.all([
    loadPartners(),
    Promise.resolve(loadPricingCatalog()),
    fetchAll('/api/collections/orders/records', {
      filter: pocketFilter || `to>="${today}"`,
      sort: 'from',
    }),
    listCloudOrders(),
  ]);
  const screenRows = await fetchAll('/api/collections/screens/records', {
    fields: 'id,name,city,type,resolution,partner',
  });
  const screensById = new Map<string, HubImportScreen>();
  for (const row of screenRows) {
    const id = String(row.id || '');
    if (!id) continue;
    screensById.set(id, {
      id,
      name: String(row.name || ''),
      city: String(row.city || ''),
      type: String(row.type || ''),
      resolution: String(row.resolution || ''),
      owner: partners.get(String(row.partner || '')) || undefined,
    });
  }

  const cards = playCards(cloud);
  const manuals = cards.filter((card) => card.origin === 'play');
  const copiedHubIds = new Set(cards.filter((card) => card.hubOrderId).map((card) => card.hubOrderId));
  const copiedByPlayId = new Map(cards.map((card) => [card.id, card.hubOrderId]));

  const approved = rawOrders.filter((order) => order.approved === true);
  const numberCount = new Map<string, number>();
  for (const order of approved) {
    const num = String(order.invoice_id || '').trim();
    if (!num) continue;
    numberCount.set(num, (numberCount.get(num) || 0) + 1);
  }

  const summary = {
    today,
    dryRun,
    hubStillRunningOrFuture: rawOrders.length,
    unapproved: rawOrders.length - approved.length,
    imported: 0,
    skippedAlready: 0,
    skippedManual: 0,
    sharedNumbers: [] as string[],
    manual: [] as string[],
    importedSample: [] as string[],
  };

  for (const raw of approved) {
    const hubId = String(raw.id || '');
    const num = String(raw.invoice_id || '').trim();
    const shared = Boolean(num && (numberCount.get(num) || 0) > 1);
    let playId = shared || !num ? `test-hub-${hubId}` : playHubImportId(num);
    const existingHubId = copiedByPlayId.get(playId);
    if (existingHubId && existingHubId !== hubId) playId = `test-hub-${hubId}`;
    const label = `${num || hubId} ${String(raw.client || '').trim()} ${dateOnly(raw.from)}–${dateOnly(raw.to)}`;
    if (copiedHubIds.has(hubId) || copiedByPlayId.get(playId) === hubId || copiedByPlayId.has(playId)) {
      summary.skippedAlready += 1;
      continue;
    }
    if (matchesManualPlay(raw, manuals)) {
      summary.skippedManual += 1;
      summary.manual.push(label);
      continue;
    }
    if (shared) summary.sharedNumbers.push(label);
    if (dryRun) {
      summary.imported += 1;
      if (summary.importedSample.length < 8) summary.importedSample.push(label);
      continue;
    }

    const screenIds = Array.isArray(raw.screens) ? raw.screens.map(String) : [];
    const screens = applyCatalogToScreens(
      screenIds.map((id) => screensById.get(id) || { id, name: id }),
      catalog
    );
    const order = hubOrderToPlayTestOrder(raw, screens);
  // Hub rankinė (spec.) kaina laikoma atskirai – be jos kopija gautų skaičiuoklės kainą.
  const { SupabaseService } = await import('@/lib/supabase-service');
  const specPrice = await SupabaseService.getOrderSpecPrice(String(raw.id || '')).catch(() => null);
  if (specPrice != null && specPrice > 0) {
    order.final_price = specPrice;
    if (order.details) {
      order.details.total = specPrice;
      order.details.finalPrice = specPrice;
    }
  }
    order.id = playId;
    await saveCloudOrder(order);
    summary.imported += 1;
    if (summary.importedSample.length < 8) summary.importedSample.push(`${playId} ${label}`);
  }

  console.log(JSON.stringify(summary, null, 2));
}

async function main() {
  loadEnvLocal();
  if (hasFlag('live-approved')) {
    await importLiveApproved(hasFlag('dry-run'));
    return;
  }
  if (hasFlag('finished-november')) {
    await importLiveApproved(
      hasFlag('dry-run'),
      'to>="2026-11-01" && to<"2026-11-18"'
    );
    return;
  }
  const invoices = (argValue('invoices') || argValue('invoice') || '5354')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const force = hasFlag('force');
  const [partners, catalog] = await Promise.all([loadPartners(), Promise.resolve(loadPricingCatalog())]);
  const results = [];
  for (const invoiceId of invoices) {
    results.push(await importInvoice(invoiceId, partners, catalog, force));
  }
  console.log(JSON.stringify(results, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
