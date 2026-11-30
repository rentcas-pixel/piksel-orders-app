import { format } from 'date-fns';
import { getOrderLiveState } from '@/lib/order-live';
import {
  orderUsesManualMediaMark,
  resolveMediaColumnDisplay,
  type PlanMediaCoverageSummary,
} from '@/lib/order-clips';
import type { AppScreenUploadStatus } from '@/lib/app-piksel-match';
import type { Order } from '@/types';

export type OperatorFlag = 'yes' | 'no' | 'alert' | 'empty';

const MONTH_NAMES_LT = [
  'Sausis',
  'Vasaris',
  'Kovas',
  'Balandis',
  'Gegužė',
  'Birželis',
  'Liepa',
  'Rugpjūtis',
  'Rugsėjis',
  'Spalis',
  'Lapkritis',
  'Gruodis',
];

export function operatorApprovedFlag(approved: boolean): OperatorFlag {
  return approved ? 'yes' : 'no';
}

export function operatorMediaFlag(
  order: {
    approved: boolean;
    media_received: boolean;
    details?: { mediaCoverage?: { ok: number; total: number; unit?: 'resolution' } };
  },
  coverage?: Pick<PlanMediaCoverageSummary, 'ok' | 'total'> | null
): OperatorFlag {
  const display = resolveMediaColumnDisplay(order, coverage ?? null);
  if (display.kind === 'pending') return 'empty';
  if (display.kind === 'complete') return 'yes';
  if (display.kind === 'partial') return 'alert';
  return 'no';
}

/** Kitų ownerių užsakymas: Live siųsti nėra kam, media žymima ranka. */
export function playOrderSkipsLiveAlert(order: {
  screens?: string[] | null;
  details?: {
    plan?: {
      screenRows?: Array<{
        catalogId?: string;
        name?: string;
        city?: string;
        owner?: string;
        type?: string;
        resolution?: string;
      }>;
    };
  };
}): boolean {
  return orderUsesManualMediaMark(
    [...(order.screens || [])],
    order.details?.plan?.screenRows || []
  );
}

/** Patvirtinta, media jau yra (bent dalis), Live dar nepaspaustas. */
export function shouldAlertApprovedMediaWithoutLive(input: {
  approved: boolean;
  live: boolean;
  media: OperatorFlag;
}): boolean {
  if (!input.approved || input.live) return false;
  return input.media === 'yes' || input.media === 'alert';
}

export function operatorScreensFlag(input: {
  approved: boolean;
  live: boolean;
  media: OperatorFlag;
  appUploaded?: boolean;
}): OperatorFlag {
  if (!input.approved) return 'empty';
  if (input.live || input.appUploaded) return 'yes';
  if (input.media === 'yes') return 'alert';
  return 'empty';
}

export function resolveOperatorScreensFlag(
  order: Order,
  media: OperatorFlag,
  appStatus?: AppScreenUploadStatus
): OperatorFlag {
  if (playOrderSkipsLiveAlert(order)) {
    if (!order.approved) return 'empty';
    return media === 'yes' ? 'yes' : 'empty';
  }
  const live = getOrderLiveState(order).status === 'live';
  return operatorScreensFlag({
    approved: !!order.approved,
    live,
    media,
    appUploaded: appStatus === 'uploaded',
  });
}

export function formatOperatorPeriod(from?: string | null, to?: string | null): string {
  const start = formatOperatorDay(from);
  const end = formatOperatorDay(to);
  if (!start && !end) return '—';
  if (!end || start === end) return start || '—';
  return `${start} – ${end}`;
}

export function formatOperatorDay(value?: string | null): string {
  if (!value) return '';
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[2]}.${match[3]}`;
  try {
    return format(new Date(value), 'MM.dd');
  } catch {
    return '';
  }
}

export function formatOperatorPrice(price: number | null | undefined): string {
  return new Intl.NumberFormat('lt-LT', {
    style: 'currency',
    currency: 'EUR',
  }).format(Number(price) || 0);
}

export function formatOperatorMonthLabel(month: string, year: string): string {
  const monthIndex = parseInt(month, 10) - 1;
  const name = MONTH_NAMES_LT[monthIndex];
  if (!name || !year) return '';
  return `${name} ${year}`;
}

export function shiftOperatorMonth(
  month: string,
  year: string,
  delta: number
): { month: string; year: string } {
  const baseMonth = parseInt(month, 10);
  const baseYear = parseInt(year, 10);
  const date = new Date(
    Number.isFinite(baseYear) ? baseYear : new Date().getFullYear(),
    (Number.isFinite(baseMonth) ? baseMonth : new Date().getMonth() + 1) - 1 + delta,
    1
  );
  return {
    month: String(date.getMonth() + 1).padStart(2, '0'),
    year: String(date.getFullYear()),
  };
}

export function currentOperatorMonth(): { month: string; year: string } {
  const now = new Date();
  return {
    month: String(now.getMonth() + 1).padStart(2, '0'),
    year: String(now.getFullYear()),
  };
}
