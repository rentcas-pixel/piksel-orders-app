/**
 * Stebi naujus hub užsakymus ir siunčia laišką į renatas@piksel.lt,
 * kai ekranų miestai atitinka sutartą taisyklę.
 * Kaune nuo 3 ekranų irgi siunčia, jei Vilniuje 0, 1 arba 2.
 *
 *   npm run watch:order-alerts
 */
import fs from 'node:fs';
import path from 'node:path';
import { sendResendEmail } from '../src/lib/resend-client';
import {
  buildOrderCityAlertEmail,
  countScreenCities,
  matchOrderCityAlert,
  orderCityAlertDecision,
} from '../src/lib/order-city-alert';

const POCKETBASE_URL = process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://get.piksel.lt';
const POLL_MS = 30_000;
const WAIT_LIMIT_MS = 6 * 60 * 60 * 1000;
const STATE_PATH = path.join(process.cwd(), '.data', 'order-city-alerts.json');

type Decision = 'sent' | 'skip';

type AlertState = {
  since: string;
  decided: Record<string, Decision>;
};

type OrderRow = {
  id?: string;
  client?: string;
  agency?: string;
  invoice_id?: string | number;
  approved?: boolean;
  from?: string;
  to?: string;
  created?: string;
  screens?: string[];
  details?: { isTest?: boolean };
};

type ScreenRow = {
  id?: string;
  city?: string;
};

function loadEnvLocal(): void {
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
    if (!(key in process.env) || !process.env[key]) process.env[key] = value;
  }
}

function pocketbaseNow(): string {
  return new Date().toISOString().replace('T', ' ');
}

function loadState(): AlertState {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')) as AlertState;
    if (parsed?.since && parsed.decided && typeof parsed.decided === 'object') return parsed;
  } catch {
    // pirma paleistis
  }
  const state = { since: pocketbaseNow(), decided: {} };
  saveState(state);
  return state;
}

function saveState(state: AlertState): void {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  const temporary = `${STATE_PATH}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(state, null, 2));
  fs.renameSync(temporary, STATE_PATH);
}

async function pocketbaseRecords<T>(collection: string, params: Record<string, string>): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const url = new URL(`${POCKETBASE_URL}/api/collections/${collection}/records`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    url.searchParams.set('page', String(page));
    url.searchParams.set('perPage', '200');
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`PocketBase ${collection} ${response.status}`);
    }
    const data = (await response.json()) as { items?: T[]; totalPages?: number };
    totalPages = data.totalPages || 1;
    items.push(...(data.items || []));
    page += 1;
  }
  return items;
}

async function loadScreenCities(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const cities = new Map<string, string>();
  for (let offset = 0; offset < unique.length; offset += 40) {
    const chunk = unique.slice(offset, offset + 40);
    const filter = chunk.map((id) => `id="${id.replace(/"/g, '')}"`).join(' || ');
    const rows = await pocketbaseRecords<ScreenRow>('screens', {
      filter: `(${filter})`,
      fields: 'id,city',
    });
    for (const row of rows) {
      if (row.id) cities.set(row.id, String(row.city || ''));
    }
  }
  return cities;
}

function createdMs(value: string | undefined): number {
  const parsed = Date.parse(String(value || '').replace(' ', 'T'));
  return Number.isFinite(parsed) ? parsed : 0;
}

async function poll(state: AlertState): Promise<void> {
  const orders = await pocketbaseRecords<OrderRow>('orders', {
    filter: `created>="${state.since}"`,
    sort: 'created',
    fields: 'id,client,agency,invoice_id,approved,from,to,created,screens,details',
  });
  const fresh = orders.filter((order) => order.id && !state.decided[order.id]);
  if (!fresh.length) return;

  const screenIds = fresh.flatMap((order) => (Array.isArray(order.screens) ? order.screens : []));
  const screenCities = await loadScreenCities(screenIds.map(String));
  const now = Date.now();

  for (const order of fresh) {
    const id = String(order.id);
    const screenIdsForOrder = Array.isArray(order.screens) ? order.screens.map(String) : [];
    const known = screenIdsForOrder
      .filter((screenId) => screenCities.has(screenId))
      .map((screenId) => ({ city: screenCities.get(screenId) }));
    const unresolved = screenIdsForOrder.length - known.length;
    const counts = countScreenCities(known);
    const decision = orderCityAlertDecision({
      isTest: Boolean(order.details?.isTest) || id.startsWith('test-'),
      screenCount: screenIdsForOrder.length,
      unresolvedScreens: unresolved,
      counts,
    });

    if (decision === 'wait' && now - createdMs(order.created) < WAIT_LIMIT_MS) continue;

    if (decision !== 'send') {
      state.decided[id] = 'skip';
      continue;
    }

    const match = matchOrderCityAlert(counts);
    if (!match) {
      state.decided[id] = 'skip';
      continue;
    }

    const email = buildOrderCityAlertEmail({
      client: String(order.client || ''),
      agency: String(order.agency || ''),
      invoiceId: String(order.invoice_id ?? ''),
      from: String(order.from || ''),
      to: String(order.to || ''),
      approved: Boolean(order.approved),
      match,
    });
    const result = await sendResendEmail({
      to: process.env.MONITORING_ALERT_TO?.trim() || 'renatas@piksel.lt',
      from: process.env.RESEND_FROM?.trim() || 'Piksel Monitoring <alerts@piksel.lt>',
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
    if (!result.ok) {
      console.error(`Laiškas neišsiųstas ${order.invoice_id}: ${result.error}`);
      continue;
    }
    state.decided[id] = 'sent';
    console.log(`Išsiųsta: ${email.subject}`);
  }

  saveState(state);
}

async function main(): Promise<void> {
  loadEnvLocal();
  if (!process.env.RESEND_API_KEY?.trim()) {
    console.error('Trūksta RESEND_API_KEY .env.local faile.');
    process.exit(1);
  }
  const state = loadState();
  console.log('Hub užsakymų stebėtojas paleistas');
  console.log(`Nuo: ${state.since}`);
  console.log(`Laiškas: ${process.env.MONITORING_ALERT_TO?.trim() || 'renatas@piksel.lt'}`);
  console.log('Naujas užsakymas, patvirtintas ar ne. Senų užsakymų nesiunčia.\n');

  const tick = async () => {
    try {
      await poll(state);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
    }
  };
  await tick();
  setInterval(tick, POLL_MS);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
