import {
  BARTER_HOURS,
  barterCoversDate,
  barterFitsHour,
  earlierBartersOnHour,
  barterOrdersOnScreen,
  type BarterPlacementOrder,
} from '@/lib/barter-placement';
import {
  campaignOnScreen,
  effectiveCampaignHour,
  gridDayIndexForDate,
  type DeviceScheduleOverrides,
} from '@/lib/device-schedule';
import { normalizePlayerScreenName, type PlayerCampaign } from '@/lib/player-devices';

const HOUR_SLOTS = BARTER_HOURS.length;

export type BarterScheduleOrder = BarterPlacementOrder & {
  client?: string;
};

export type BarterSlice = {
  id: string;
  orderId: string;
  screen: string;
  from: string;
  to: string;
  /** 7 dienos (pr–sk) × valandos 6–22. */
  grid: boolean[][];
};

export type BarterPlan = {
  slices: BarterSlice[];
  unmatched: Array<{ orderId: string; screen: string }>;
};

export function isBarterSliceId(id: string | null | undefined): boolean {
  return String(id || '').startsWith('barter_');
}

export function barterSliceOrderId(id: string): string | null {
  if (!isBarterSliceId(id)) return null;
  const match = id
    .slice('barter_'.length)
    .match(/^(.+)_([a-z0-9]+(?:-[a-z0-9]+)*)_(\d{4}-\d{2}-\d{2})$/);
  return match ? match[1] : null;
}

export function barterSliceId(orderId: string, screen: string, from: string): string {
  return `barter_${orderId}_${screenSlug(screen)}_${from}`;
}

export function planBarterSchedules(input: {
  barters: BarterScheduleOrder[];
  campaigns: PlayerCampaign[];
  screens: Array<{ screenName: string; overrides?: DeviceScheduleOverrides }>;
}): BarterPlan {
  const canonical = canonicalScreens(input.screens);
  const barterIds = new Set(input.barters.map((order) => order.id));
  const paid = input.campaigns.filter(
    (campaign) => campaign.published !== false && !barterIds.has(campaign.id) && !isBarterSliceId(campaign.id)
  );
  const slices: BarterSlice[] = [];
  const unmatched: Array<{ orderId: string; screen: string }> = [];

  const ordered = [...input.barters].sort((a, b) => a.id.localeCompare(b.id));
  for (const order of ordered) {
    for (const rawName of order.screenNames) {
      const screen = canonical.get(normalizePlayerScreenName(rawName));
      if (!screen) {
        unmatched.push({ orderId: order.id, screen: rawName });
        continue;
      }
      const onScreen = barterOrdersOnScreen(
        ordered.map((item) => ({
          ...item,
          screenNames: item.screenNames
            .map((name) => canonical.get(normalizePlayerScreenName(name)) || '')
            .filter(Boolean),
        })),
        screen
      );
      slices.push(
        ...slicesForScreen({
          order,
          screen,
          dates: eachDate(order.from, order.to),
          onScreen,
          paid,
          overrides: input.screens.find(
            (item) => normalizePlayerScreenName(item.screenName) === normalizePlayerScreenName(screen)
          )?.overrides,
        })
      );
    }
  }

  return { slices, unmatched };
}

export function gridSignature(grid: unknown): string {
  if (!Array.isArray(grid)) return '';
  return grid
    .map((row) =>
      Array.isArray(row)
        ? Array.from({ length: HOUR_SLOTS }, (_, index) => (row[index] ? '1' : '0')).join('')
        : ''
    )
    .join('|');
}

export function sliceMatchesCampaign(slice: BarterSlice, campaign: PlayerCampaign | undefined): boolean {
  if (!campaign || campaign.published === false) return false;
  if (String(campaign.from || '') !== slice.from || String(campaign.to || '') !== slice.to) return false;
  if (!campaignOnScreen(campaign, slice.screen)) return false;
  return gridSignature(campaign.grid) === gridSignature(slice.grid);
}

function slicesForScreen(input: {
  order: BarterScheduleOrder;
  screen: string;
  dates: string[];
  onScreen: BarterPlacementOrder[];
  paid: PlayerCampaign[];
  overrides?: DeviceScheduleOverrides;
}): BarterSlice[] {
  const masks = new Map<string, boolean[]>();
  for (const date of input.dates) {
    const earlier = earlierBartersOnHour(input.onScreen, input.order.id, date);
    masks.set(
      date,
      BARTER_HOURS.map((hour) =>
        barterFitsHour({
          paidOrders: paidOnHour(input.paid, input.screen, date, hour, input.overrides || {}),
          earlierBartersOnHour: earlier,
        })
      )
    );
  }
  return closeSlices(input.order.id, input.screen, input.dates, masks);
}

/** Ta pati valanda, kurią grotuvas iš tikrųjų suka: planas ir ranka išjungta arba įjungta valanda. */
function paidOnHour(
  campaigns: PlayerCampaign[],
  screen: string,
  date: string,
  hour: number,
  overrides: DeviceScheduleOverrides
): number {
  let count = 0;
  for (const campaign of campaigns) {
    if (!campaignOnScreen(campaign, screen)) continue;
    if (!effectiveCampaignHour(campaign, date, hour, overrides).on) continue;
    count += 1;
  }
  return count;
}

function closeSlices(
  orderId: string,
  screen: string,
  dates: string[],
  masks: Map<string, boolean[]>
): BarterSlice[] {
  const closed: Array<{ from: string; to: string; grid: Array<boolean[] | null> }> = [];
  let current: { from: string; to: string; grid: Array<boolean[] | null> } | null = null;

  for (const date of dates) {
    const mask = masks.get(date);
    if (!mask || !barterCoversDate({ from: dates[0], to: dates[dates.length - 1] }, date)) continue;
    const weekday = gridDayIndexForDate(date);
    if (!current) {
      current = { from: date, to: date, grid: blankWeek() };
      current.grid[weekday] = mask;
      continue;
    }
    const existing = current.grid[weekday];
    if (!existing || maskEquals(existing, mask)) {
      if (!existing) current.grid[weekday] = mask;
      current.to = date;
      continue;
    }
    closed.push(current);
    current = { from: date, to: date, grid: blankWeek() };
    current.grid[weekday] = mask;
  }
  if (current) closed.push(current);

  return closed
    .map((slice) => ({
      id: barterSliceId(orderId, screen, slice.from),
      orderId,
      screen,
      from: slice.from,
      to: slice.to,
      grid: slice.grid.map((row) => row || emptyHours()),
    }))
    .filter((slice) => slice.grid.some((row) => row.some(Boolean)));
}

function canonicalScreens(screens: Array<{ screenName: string }>): Map<string, string> {
  const byNorm = new Map<string, string>();
  for (const screen of screens) {
    const norm = normalizePlayerScreenName(screen.screenName);
    const name = String(screen.screenName || '').trim();
    if (!norm || !name || byNorm.has(norm)) continue;
    byNorm.set(norm, name);
  }
  return byNorm;
}

function blankWeek(): Array<boolean[] | null> {
  return Array.from({ length: 7 }, () => null);
}

function emptyHours(): boolean[] {
  return Array.from({ length: HOUR_SLOTS }, () => false);
}

function maskEquals(left: boolean[], right: boolean[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function eachDate(from: string | undefined, to: string | undefined): string[] {
  const start = String(from || '').trim();
  const end = String(to || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return [];
  const dates: string[] = [];
  let cursor = start;
  while (cursor <= end && dates.length < 400) {
    dates.push(cursor);
    cursor = addIsoDays(cursor, 1);
  }
  return dates;
}

function addIsoDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day + days);
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

function screenSlug(screen: string): string {
  const norm = normalizePlayerScreenName(screen);
  let hash = 0;
  for (const char of norm) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  const ascii = norm.replace(/[^a-z0-9]+/g, '').slice(0, 24) || 'ekranas';
  return `${ascii}-${hash.toString(36)}`;
}
