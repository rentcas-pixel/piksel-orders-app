/**
 * Medi („kas 2 val.“) orderių valandų perskirstymas ekranuose.
 *
 * Skaičiuoklė Medi planui visada duoda tą pačią fazę, todėl visi tokie orderiai groja
 * tomis pačiomis valandomis. Čia kiekvienam „kas 2 val.“ orderiui parenkama viena iš dviejų
 * fazių (dabartinė arba perstumta 1 val.) taip, kad visuose ekranuose valandos būtų užimtos
 * kuo tolygiau (mažiausia kiekvieno ekrano dienos valandų sklaida).
 *
 * Vienas orderis turi vieną grid visiems savo ekranams, todėl fazė renkama visiems jo
 * ekranams kartu. Orderiai su rankiniais forceOn/forceOff nuo šiandien nejudinami.
 */

export const HOURS = 17; // 6..22

export type RebalanceCampaign = {
  id: string;
  client?: string;
  from?: string;
  to?: string;
  grid?: boolean[][];
  screens?: string[];
  media?: Array<{ id?: string; path?: string }>;
  published?: boolean;
  viaduct?: boolean;
};

/** overrides[campaignId][mediaId][dateIso]["day" | hour] = 'on' | 'off' */
export type RebalanceOverrides = Record<
  string,
  Record<string, Record<string, Record<string, string>>>
>;

export type RebalanceInput = {
  campaigns: RebalanceCampaign[];
  screens: Array<{ screenName: string; overrides?: RebalanceOverrides }>;
  today: string;
  horizonDays?: number;
  /** Šių orderių grid nejudinamas (pvz. ką tik keliamas orderis). */
  fixedIds?: string[];
  /** Kiek turi pagerėti, kad būtų perstumtas jau grojantis orderis. Apsauga nuo šokinėjimo. */
  minGain?: number;
};

export type RebalanceChange = {
  id: string;
  client: string;
  kind: 'medi' | 'rankinis';
  before: boolean[][];
  grid: boolean[][];
};

export type RebalanceResult = {
  changes: RebalanceChange[];
  costBefore: number;
  costAfter: number;
  flexibleCount: number;
  lockedByOverrides: string[];
};

/** Tikslus skaičiuoklės Medi raštas (public/skaiciuokle/app.js applyPreset). */
export function mediGrid(phase: 0 | 1): boolean[][] {
  return Array.from({ length: 7 }, (_, day) =>
    Array.from({ length: HOURS }, (_, h) => (day + h + phase) % 2 === 0)
  );
}

function rowOf(grid: unknown, day: number): boolean[] {
  const row = Array.isArray(grid) ? (grid as unknown[])[day] : null;
  return Array.from({ length: HOURS }, (_, h) => Boolean(Array.isArray(row) && row[h]));
}

function sameGrid(a: unknown, b: boolean[][]): boolean {
  if (!Array.isArray(a) || a.length !== 7) return false;
  return b.every((row, d) => {
    const r = rowOf(a, d);
    return row.every((v, h) => r[h] === v);
  });
}

/**
 * [dabartinis, perstumtas] arba null, jei grid nėra „kas 2 val.“.
 * - tikslus Medi: kita skaičiuoklės fazė;
 * - rankinis: kiekvienos dienos valandos per vieną, tarpai lyginiai, ≥70 % tarpų = 2 val.;
 *   diena perstumiama +1 arba −1 val. taip, kad nė viena valanda nedingtų.
 */
export function classifyMediGrid(
  grid: unknown
): { kind: 'medi' | 'rankinis'; options: [boolean[][], boolean[][]] } | null {
  for (const phase of [0, 1] as const) {
    if (sameGrid(grid, mediGrid(phase))) {
      return { kind: 'medi', options: [mediGrid(phase), mediGrid(phase === 0 ? 1 : 0)] };
    }
  }
  if (!Array.isArray(grid) || grid.length !== 7) return null;
  let gaps = 0;
  let twos = 0;
  let onDays = 0;
  const rows = Array.from({ length: 7 }, (_, d) => rowOf(grid, d));
  for (const row of rows) {
    const on = row.map((v, h) => (v ? h : -1)).filter((h) => h >= 0);
    if (!on.length) continue;
    onDays += 1;
    if (on.length < 3) return null;
    for (let i = 1; i < on.length; i += 1) {
      const gap = on[i] - on[i - 1];
      if (gap % 2 !== 0) return null;
      gaps += 1;
      if (gap === 2) twos += 1;
    }
  }
  if (!onDays || twos / gaps < 0.7) return null;
  const shifted = rows.map((r) => {
    if (!r.some(Boolean)) return r;
    if (!r[HOURS - 1]) return [false, ...r.slice(0, HOURS - 1)];
    if (!r[0]) return [...r.slice(1), false];
    return r;
  });
  return { kind: 'rankinis', options: [rows, shifted] };
}

const norm = (v: string | null | undefined) => String(v || '').trim().toLocaleLowerCase('lt-LT');

function dayIndex(iso: string): number {
  const js = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return js === 0 ? 6 : js - 1;
}

function isoAdd(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function gridHours(grid: unknown, iso: string): boolean[] {
  if (!Array.isArray(grid) || grid.length !== 7) return Array(HOURS).fill(true);
  return rowOf(grid, dayIndex(iso));
}

/** Kaip device-schedule.ts effectiveCampaignHour: grid + ekrano forceOn/forceOff. */
function effectiveHours(
  c: RebalanceCampaign,
  iso: string,
  overrides: RebalanceOverrides | undefined
): boolean[] {
  const base = gridHours(c.grid, iso);
  const ov = overrides?.[c.id];
  if (!ov) return base;
  const ids = c.media?.length
    ? c.media.map((m) => String(m.id || m.path || 'media'))
    : ['__campaign__'];
  return base.map((planned, h) =>
    ids.some((id) => {
      const byDate = ov[id]?.[iso] || {};
      let on = planned;
      if (byDate.day === 'off') on = false;
      if (byDate.day === 'on') on = true;
      if (byDate[String(6 + h)] === 'on') on = true;
      if (byDate[String(6 + h)] === 'off') on = false;
      return on;
    })
  );
}

export function isBarterCampaignId(id: string): boolean {
  return String(id).startsWith('barter_');
}

export function planMediRebalance(input: RebalanceInput): RebalanceResult {
  const horizon = input.horizonDays ?? 42;
  const minGain = input.minGain ?? 0;
  const fixed = new Set((input.fixedIds || []).map(String));
  const dates = Array.from({ length: horizon }, (_, i) => isoAdd(input.today, i));
  const overridesByScreen = new Map(
    input.screens.map((s) => [norm(s.screenName), s.overrides || {}])
  );

  const campaigns = input.campaigns.filter(
    (c) =>
      c.published !== false &&
      c.viaduct !== true &&
      !isBarterCampaignId(c.id) && // remimas prisitaiko pats
      (!c.to || c.to >= input.today)
  );
  const active = (c: RebalanceCampaign, iso: string) =>
    (!c.from || iso >= c.from) && (!c.to || iso <= c.to);
  const screensOf = (c: RebalanceCampaign) =>
    [...new Set((c.screens || []).map(norm))].filter((s) => overridesByScreen.has(s));

  const hasFutureOverrides = (c: RebalanceCampaign) => {
    for (const ov of overridesByScreen.values()) {
      for (const byDate of Object.values(ov?.[c.id] || {})) {
        for (const [iso, keys] of Object.entries(byDate || {})) {
          if (iso >= input.today && Object.keys(keys || {}).length) return true;
        }
      }
    }
    return false;
  };

  // Užimtumas: `${ekranas}|${data}` → [17 valandų]
  const load = new Map<string, number[]>();
  const cell = (s: string, iso: string) => {
    const k = `${s}|${iso}`;
    let row = load.get(k);
    if (!row) {
      row = Array(HOURS).fill(0);
      load.set(k, row);
    }
    return row;
  };

  type Flex = {
    c: RebalanceCampaign;
    kind: 'medi' | 'rankinis';
    options: [boolean[][], boolean[][]];
    phase: 0 | 1;
    cells: Array<{ row: number[]; iso: string }>;
  };
  const flexible: Flex[] = [];
  const lockedByOverrides: string[] = [];

  for (const c of campaigns) {
    const pattern = fixed.has(String(c.id)) ? null : classifyMediGrid(c.grid);
    if (pattern && hasFutureOverrides(c)) lockedByOverrides.push(String(c.client || c.id));
    else if (pattern) {
      const cells = screensOf(c).flatMap((s) =>
        dates.filter((iso) => active(c, iso)).map((iso) => ({ row: cell(s, iso), iso }))
      );
      flexible.push({ c, kind: pattern.kind, options: pattern.options, phase: 0, cells });
      continue;
    }
    for (const s of screensOf(c)) {
      const ov = overridesByScreen.get(s);
      for (const iso of dates) {
        if (!active(c, iso)) continue;
        const row = cell(s, iso);
        effectiveHours(c, iso, ov).forEach((on, h) => {
          if (on) row[h] += 1;
        });
      }
    }
  }

  const apply = (f: Flex, phase: 0 | 1, sign: 1 | -1) => {
    const grid = f.options[phase];
    for (const { row, iso } of f.cells) {
      const hrs = gridHours(grid, iso);
      for (let h = 0; h < HOURS; h += 1) if (hrs[h]) row[h] += sign;
    }
  };
  /**
   * Dienos sklaida: Σv² − (Σv)²/17. Nepriklauso nuo valandų skaičiaus, todėl
   * fazė su 1 valanda mažiau (Medi 59 vs 60 per savaitę) savaime nelaimi.
   */
  const rowCost = (row: number[]) => {
    let sq = 0;
    let sum = 0;
    for (const v of row) {
      sq += v * v;
      sum += v;
    }
    return sq - (sum * sum) / HOURS;
  };
  /** Kaina tik tų dienų, kurias liečia orderis (kitų nesikeičia). */
  const localCost = (f: Flex) => {
    let sum = 0;
    for (const { row } of f.cells) sum += rowCost(row);
    return sum;
  };
  const totalCost = () => {
    let sum = 0;
    for (const row of load.values()) sum += rowCost(row);
    return sum;
  };

  flexible.forEach((f) => apply(f, 0, 1));
  const costBefore = totalCost();

  for (let round = 0, improved = true; improved && round < 50; round += 1) {
    improved = false;
    for (const f of flexible) {
      const other: 0 | 1 = f.phase === 0 ? 1 : 0;
      const base = localCost(f);
      apply(f, f.phase, -1);
      apply(f, other, 1);
      const gain = base - localCost(f);
      // Grįžti į dabartinę fazę — be slenksčio; perstumti — tik jei aiškiai geriau.
      const threshold = other === 0 ? 0 : minGain;
      if (gain > threshold) {
        f.phase = other;
        improved = true;
      } else {
        apply(f, other, -1);
        apply(f, f.phase, 1);
      }
    }
  }

  return {
    changes: flexible
      .filter((f) => f.phase === 1)
      .map((f) => ({
        id: String(f.c.id),
        client: String(f.c.client || f.c.id),
        kind: f.kind,
        before: f.options[0],
        grid: f.options[1],
      })),
    costBefore,
    costAfter: totalCost(),
    flexibleCount: flexible.length,
    lockedByOverrides,
  };
}

/**
 * Orderiui įrašo naują grid (grid + details.plan.grid) ir atnaujina Live žymę
 * (details.live.publishedContentKey, publishedSnapshot.gridKey), kad Play nerodytų
 * „reikia atnaujinti Live“ — grotuvas gauna tą patį grid.
 */
type GridOrder = {
  grid?: unknown;
  details?: {
    plan?: { grid?: unknown } & Record<string, unknown>;
    live?: {
      publishedContentKey?: unknown;
      publishedSnapshot?: { gridKey?: unknown } & Record<string, unknown>;
    } & Record<string, unknown>;
  } & Record<string, unknown>;
};

export function orderWithGrid<T extends object>(order: T, grid: boolean[][]): T {
  const o = order as T & GridOrder;
  const oldJson = JSON.stringify(o.details?.plan?.grid || o.grid || []);
  const next: GridOrder & Record<string, unknown> = { ...o };
  if (next.grid) next.grid = grid;
  if (next.details?.plan?.grid) {
    next.details = { ...next.details, plan: { ...next.details.plan, grid } };
  }
  const live = next.details?.live;
  if (next.details && live) {
    const newJson = JSON.stringify(next.details.plan?.grid || next.grid || []);
    const patched = { ...live };
    if (typeof live.publishedContentKey === 'string' && live.publishedContentKey.includes(oldJson)) {
      patched.publishedContentKey = live.publishedContentKey.replace(oldJson, newJson);
    }
    if (live.publishedSnapshot?.gridKey === oldJson) {
      patched.publishedSnapshot = { ...live.publishedSnapshot, gridKey: newJson };
    }
    next.details = { ...next.details, live: patched };
  }
  return next as T;
}

export function gridsEqual(a: unknown, b: unknown): boolean {
  const n = (g: unknown) =>
    JSON.stringify(Array.from({ length: 7 }, (_, d) => rowOf(g, d)));
  return n(a) === n(b);
}
