import type { Order, Screen } from '@/types';
import type { RevenueAnalysisPeriod } from '@/lib/screen-revenue';

type PlanScreenRow = {
  catalogId?: string;
  name?: string;
  city?: string;
  owner?: string;
  type?: string;
  resolution?: string;
};

function planRows(order: Order): PlanScreenRow[] {
  const plan = (order.details as { plan?: { screenRows?: PlanScreenRow[] } } | undefined)?.plan;
  return Array.isArray(plan?.screenRows) ? plan.screenRows : [];
}

function screenKey(row: PlanScreenRow): string {
  const fold = (value?: string) =>
    String(value || '')
      .trim()
      .toLocaleLowerCase('lt')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const name = fold(row.name);
  return name ? [name, fold(row.city), fold(row.type), fold(row.owner)].join('|') : '';
}

/** id → id, kurį naudoja daugiausia užsakymų su tuo pačiu ekranu (vardas+miestas+tipas+owner). */
function canonicalScreenIds(orders: Order[]): Map<string, string> {
  const countsByKey = new Map<string, Map<string, number>>();
  for (const order of orders) {
    for (const row of planRows(order)) {
      const id = String(row.catalogId || '').trim();
      const key = screenKey(row);
      if (!id || !key) continue;
      const counts = countsByKey.get(key) || new Map<string, number>();
      counts.set(id, (counts.get(id) || 0) + 1);
      countsByKey.set(key, counts);
    }
  }
  const canonical = new Map<string, string>();
  for (const counts of countsByKey.values()) {
    if (counts.size < 2) continue;
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    for (const id of counts.keys()) if (id !== best) canonical.set(id, best);
  }
  return canonical;
}

/**
 * Ekranų pajamos play'uje: tie patys užsakymai kaip play „Užsakymai“ sąraše
 * (ne PocketBase / hub). Ekranų vardus, miestus ir ownerius imam iš užsakymų plano
 * (`details.plan.screenRows`, `catalogId` = `order.screens[]` id).
 * Skaičiavimas lieka toks pat kaip hub (`calculateScreenRevenuesForPeriod`).
 */
export function playScreenRevenueInputs(
  orders: Order[],
  period: Pick<RevenueAnalysisPeriod, 'startDate' | 'endDate'>
): {
  orders: Order[];
  screenNames: Record<string, Screen>;
  ownerByScreenId: Record<string, string>;
} {
  const inPeriod = orders.filter(
    (order) =>
      order.approved === true &&
      Boolean(order.from) &&
      Boolean(order.to) &&
      String(order.from) <= period.endDate &&
      String(order.to) >= period.startDate
  );

  // Tas pats ekranas gali turėti kelis id (iš hub importuoti užsakymai turi senus
  // hub id, play užsakymai — play katalogo id). Sujungiam pagal vardą + miestą +
  // tipą + ownerį ir naudojam id, kurį turi daugiausia užsakymų.
  const canonicalId = canonicalScreenIds(inPeriod);
  const orderList = inPeriod.map((order) => {
    const screens = Array.isArray(order.screens) ? order.screens : [];
    const merged = [...new Set(screens.map((id) => canonicalId.get(String(id)) || String(id)))];
    return merged.length === screens.length && merged.every((id, i) => id === String(screens[i]))
      ? order
      : ({ ...order, screens: merged } as Order);
  });

  const screenNames: Record<string, Screen> = {};
  const ownerByScreenId: Record<string, string> = {};
  // Naujausi užsakymai pirmi — jei ekranas pervadintas, rodom naujausią vardą.
  const newestFirst = [...inPeriod].sort((a, b) =>
    String(b.updated || b.from || '').localeCompare(String(a.updated || a.from || ''))
  );
  for (const order of newestFirst) {
    for (const row of planRows(order)) {
      const rawId = String(row.catalogId || '').trim();
      const id = canonicalId.get(rawId) || rawId;
      if (!id || screenNames[id]) continue;
      screenNames[id] = {
        id,
        name: String(row.name || '').trim() || `ID: ${id.slice(0, 8)}`,
        ...(row.city ? { city: row.city } : {}),
        ...(row.type ? { type: row.type } : {}),
        ...(row.resolution ? { resolution: row.resolution } : {}),
      };
      ownerByScreenId[id] = String(row.owner || '').trim() || 'Nepriskirtas';
    }
  }

  return { orders: orderList, screenNames, ownerByScreenId };
}
