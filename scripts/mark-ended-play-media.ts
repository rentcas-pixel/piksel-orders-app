/**
 * Pasibaigusioms Play kampanijoms pažymi, kad media gauta.
 * Sąlyga: pabaigos data ankščiau nei šiandien. Piksel ir Owexx įeina.
 *
 *   ./node_modules/.bin/tsx scripts/mark-ended-play-media.ts
 *   ./node_modules/.bin/tsx scripts/mark-ended-play-media.ts --apply
 */
import fs from 'fs';
import path from 'path';
import { isOrderCampaignEnded } from '@/lib/app-piksel-match';
import { listCloudOrders, saveCloudOrder } from '@/lib/play-cloud-store';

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
    if (!(key in process.env) || !process.env[key]) process.env[key] = value;
  }
}

type CloudOrder = {
  id?: string;
  client?: string;
  invoice_id?: string;
  approved?: boolean;
  from?: string;
  to?: string;
  media_received?: boolean;
  updated?: string;
};

async function main() {
  loadEnvLocal();
  const apply = process.argv.includes('--apply');
  const orders = (await listCloudOrders()) as CloudOrder[];
  const ended = orders.filter((order) => isOrderCampaignEnded(order));
  const pending = ended.filter((order) => order.media_received !== true);
  const endsToday = orders.filter((order) => {
    const to = String(order.to || '').slice(0, 10);
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return to === today;
  });

  console.log(
    JSON.stringify(
      {
        cloudOrders: orders.length,
        ended: ended.length,
        alreadyMarked: ended.length - pending.length,
        toMark: pending.length,
        endsTodayLeft: endsToday.map((order) => ({
          invoice: order.invoice_id,
          client: order.client,
          to: String(order.to || '').slice(0, 10),
        })),
        sample: pending.slice(0, 8).map((order) => ({
          id: order.id,
          invoice: order.invoice_id,
          client: order.client,
          to: String(order.to || '').slice(0, 10),
        })),
      },
      null,
      2
    )
  );

  if (!apply) {
    console.log('dry-run');
    return;
  }

  const stamp = new Date().toISOString();
  let saved = 0;
  for (const order of pending) {
    if (!order.id) continue;
    await saveCloudOrder({
      ...order,
      media_received: true,
      updated: stamp,
    });
    saved += 1;
  }
  console.log(JSON.stringify({ saved }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
