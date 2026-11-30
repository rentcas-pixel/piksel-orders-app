'use client';

import type { Order } from '@/types';
import { isOrderCampaignEnded, type AppScreenUploadStatus } from '@/lib/app-piksel-match';
import type { PlanMediaCoverageSummary } from '@/lib/order-clips';
import { getOrderLiveState } from '@/lib/order-live';
import { LiveNotPressedAlertMark } from '@/components/LiveNotPressedAlertMark';
import {
  formatOperatorPeriod,
  formatOperatorPrice,
  operatorApprovedFlag,
  operatorMediaFlag,
  playOrderSkipsLiveAlert,
  resolveOperatorScreensFlag,
  shouldAlertApprovedMediaWithoutLive,
  type OperatorFlag,
} from '@/lib/play-operator-flags';

const FLAG_LABEL: Record<OperatorFlag, string> = {
  yes: 'Taip',
  no: 'Ne',
  alert: 'Ne',
  empty: 'Nenurodyta',
};

function FlagCell({ flag }: { flag: OperatorFlag }) {
  const mark = flag === 'yes' ? '✓' : flag === 'empty' ? '—' : '!';
  const className =
    flag === 'yes'
      ? 'bg-[#eaf6ee] text-[#2f6f4e]'
      : flag === 'no'
        ? 'bg-[#fdecd4] text-[#b45309]'
        : flag === 'alert'
          ? 'bg-[#f8e4e4] text-[#b42318]'
          : 'bg-white text-neutral-300';

  return (
    <td className={`w-[88px] p-0 text-center ${className}`} title={FLAG_LABEL[flag]}>
      <div className="flex h-14 items-center justify-center text-[15px] font-medium">{mark}</div>
    </td>
  );
}

interface PlayCampaignsTableProps {
  orders: Order[];
  loading?: boolean;
  mediaCoverageMap?: Record<string, Pick<PlanMediaCoverageSummary, 'ok' | 'total'>>;
  appUploadStatus?: (order: Order) => AppScreenUploadStatus;
  onEditOrder: (order: Order) => void;
  currentPage?: number;
  totalPages?: number;
  totalItems?: number;
  onPageChange?: (page: number) => void;
}

export function PlayCampaignsTable({
  orders,
  loading = false,
  mediaCoverageMap = {},
  appUploadStatus,
  onEditOrder,
  currentPage = 1,
  totalPages = 1,
  totalItems = 0,
  onPageChange,
}: PlayCampaignsTableProps) {
  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center px-8 py-16 text-sm text-neutral-400">
        Kraunama…
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mt-4 min-h-0 flex-1 overflow-x-auto">
        <table className="min-w-full border-collapse">
          <thead>
            <tr className="text-left text-[12px] font-normal text-neutral-400">
              <th className="px-8 pb-3 font-normal">Klientas / agentūra</th>
              <th className="px-3 pb-3 font-normal">Laikotarpis</th>
              <th className="w-[88px] pb-3 text-center font-normal">Patvirtinta</th>
              <th className="w-[88px] pb-3 text-center font-normal">Media</th>
              <th className="w-[88px] pb-3 text-center font-normal">Ekranuose</th>
              <th className="px-8 pb-3 text-right font-normal">Kaina</th>
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-8 py-16 text-center text-sm text-neutral-400">
                  Šį mėnesį kampanijų nėra.
                </td>
              </tr>
            ) : (
              orders.map((order) => {
                const ended = isOrderCampaignEnded(order);
                const media = ended
                  ? 'yes'
                  : operatorMediaFlag(order, mediaCoverageMap[order.id] ?? null);
                const screens = ended
                  ? 'yes'
                  : resolveOperatorScreensFlag(
                      order,
                      media,
                      appUploadStatus?.(order)
                    );
                return (
                  <tr
                    key={order.id}
                    onClick={() => onEditOrder(order)}
                    className="cursor-pointer border-t border-neutral-100 hover:bg-neutral-50/80"
                  >
                    <td className="px-8 py-0">
                      <div className="flex h-14 min-w-0 flex-col justify-center">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <div className="truncate text-[14px] font-semibold leading-tight text-neutral-900">
                            {order.client || '—'}
                          </div>
                          {!ended &&
                            !playOrderSkipsLiveAlert(order) &&
                            shouldAlertApprovedMediaWithoutLive({
                              approved: !!order.approved,
                              live: getOrderLiveState(order).status === 'live',
                              media,
                            }) && <LiveNotPressedAlertMark />}
                        </div>
                        <div className="mt-0.5 truncate text-[12px] text-neutral-400">
                          {order.agency || '—'}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 text-[13px] tabular-nums text-neutral-600">
                      {formatOperatorPeriod(order.from, order.to)}
                    </td>
                    <FlagCell flag={operatorApprovedFlag(!!order.approved)} />
                    <FlagCell flag={media} />
                    <FlagCell flag={screens} />
                    <td className="whitespace-nowrap px-8 text-right text-[13px] tabular-nums text-neutral-900">
                      {formatOperatorPrice(order.final_price)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-auto flex items-center justify-between gap-4 px-8 py-4 text-[12px] text-neutral-400">
        <p>
          <span className="mr-3">✓ Taip</span>
          <span className="mr-3">! Ne</span>
          <span>— Nenurodyta</span>
        </p>
        <div className="flex items-center gap-3">
          {totalPages > 1 && onPageChange && (
            <span className="flex items-center gap-2">
              <button
                type="button"
                className="hover:text-neutral-700 disabled:opacity-30"
                disabled={currentPage <= 1}
                onClick={() => onPageChange(currentPage - 1)}
              >
                ‹
              </button>
              <span>
                {currentPage}/{totalPages}
              </span>
              <button
                type="button"
                className="hover:text-neutral-700 disabled:opacity-30"
                disabled={currentPage >= totalPages}
                onClick={() => onPageChange(currentPage + 1)}
              >
                ›
              </button>
            </span>
          )}
          <p>{totalItems > 0 ? 'Paspausk kampaniją' : ''}</p>
        </div>
      </div>
    </div>
  );
}
