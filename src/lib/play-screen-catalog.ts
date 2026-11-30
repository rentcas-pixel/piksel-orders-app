import { readFile } from 'fs/promises';
import path from 'path';
import type { CampaignScreen } from '@/lib/campaign-calculator';
import { toCampaignScreen } from '@/lib/reklamos-planas-data';

type CatalogFile = { screens?: Array<Record<string, unknown>> };

let cached: { at: number; rows: Array<Record<string, unknown>> } | null = null;
const CACHE_MS = 10 * 60 * 1000;

export async function readPlayScreenCatalogRows(): Promise<Array<Record<string, unknown>>> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.rows;
  const file = await readFile(
    path.join(process.cwd(), 'public/skaiciuokle/screen-catalog.js'),
    'utf8'
  );
  const start = file.indexOf('{');
  const end = file.lastIndexOf('}');
  const parsed = JSON.parse(file.slice(start, end + 1)) as CatalogFile;
  const rows = Array.isArray(parsed.screens) ? parsed.screens : [];
  cached = { at: Date.now(), rows };
  return rows;
}

export function playCatalogRowToScreen(
  row: Record<string, unknown>,
  index: number,
  total: number
): CampaignScreen {
  return toCampaignScreen({
    ...row,
    parameters: row.dimensions,
    price: row.price_by_avg_views_per_day || row.price || {},
    partner: row.owner,
    priority: typeof row.priority === 'number' ? row.priority : total - index,
  });
}

export async function loadPlayScreenCatalog(): Promise<CampaignScreen[]> {
  const rows = await readPlayScreenCatalogRows();
  return rows.map((row, index) => playCatalogRowToScreen(row, index, rows.length));
}
