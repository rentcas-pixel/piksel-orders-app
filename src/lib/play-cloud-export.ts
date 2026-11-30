import type { CampaignScreen } from '@/lib/campaign-calculator';

type ScreenRow = {
  catalogId?: string;
  net?: number;
};

/** Play debesyje screenPrices yra klipo kaina, o finalPrice — jau galutinė suma. */
export function playCloudOrderForExport(
  order: Record<string, unknown>
): Record<string, unknown> {
  const details =
    order.details && typeof order.details === 'object' && !Array.isArray(order.details)
      ? { ...(order.details as Record<string, unknown>) }
      : {};
  const plan =
    details.plan && typeof details.plan === 'object' && !Array.isArray(details.plan)
      ? (details.plan as { screenRows?: ScreenRow[] })
      : undefined;
  const rows = Array.isArray(plan?.screenRows) ? plan.screenRows : [];
  const screenPrices: Record<string, number> = {};
  let sum = 0;
  for (const row of rows) {
    const id = String(row?.catalogId || '').trim();
    if (!id || typeof row?.net !== 'number' || Number.isNaN(row.net)) continue;
    screenPrices[id] = row.net;
    sum += row.net;
  }
  if (Object.keys(screenPrices).length > 0) {
    details.screenPrices = screenPrices;
    details.finalPrice = sum;
  }
  return { ...order, details };
}

export type PlayExportPartner = {
  id: string;
  name: string;
  slug: string;
  screenCount: number;
};

type PlanOwnerRow = {
  catalogId?: string;
  owner?: string;
};

/**
 * Play Excel filtruoja pagal katalogo owner vardą („Owexx“), ne pagal PocketBase id.
 * Mygtukų skaičius turi sutapti su planu, įskaitant ekranus, kurių PocketBase neturi.
 */
export function playExportPartnersFromPlan(
  screenIds: string[],
  rows: PlanOwnerRow[],
  catalog: Array<{ id?: string; owner?: string }>
): PlayExportPartner[] {
  const ownerById = new Map(
    catalog.map((screen) => [String(screen.id || '').trim(), String(screen.owner || '').trim()])
  );
  const rowOwnerById = new Map(
    rows.map((row) => [String(row.catalogId || '').trim(), String(row.owner || '').trim()])
  );
  const fromRows = rows.map((row) => String(row.catalogId || '').trim()).filter(Boolean);
  const ids = fromRows.length > 0 ? fromRows : screenIds.map((id) => String(id || '').trim()).filter(Boolean);
  const counts = new Map<string, number>();
  for (const id of ids) {
    const owner = ownerById.get(id) || rowOwnerById.get(id) || '';
    if (!owner) continue;
    counts.set(owner, (counts.get(owner) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, screenCount]) => ({
      id: name,
      name,
      slug: name.toLocaleLowerCase('lt-LT'),
      screenCount,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'lt'));
}

/** Play katalogas yra visas sąrašas. Payload prideda tik tai, ko kataloge nėra. */
export function withPayloadScreens(
  catalog: CampaignScreen[],
  extras: CampaignScreen[]
): CampaignScreen[] {
  const byId = new Map(catalog.map((screen) => [screen.id, screen]));
  for (const screen of extras) {
    if (!screen.id || byId.has(screen.id)) continue;
    byId.set(screen.id, screen);
  }
  return [...byId.values()];
}
