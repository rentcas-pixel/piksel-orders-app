'use client';

import { isHubImportedOrder } from '@/lib/hub-play-import';
import type { Order } from '@/types';

export function HubOriginMark({ order }: { order: Pick<Order, 'id' | 'details'> }) {
  if (!isHubImportedOrder(order)) return null;
  return (
    <span
      className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
      title="Importuota iš Hub"
    >
      Hub
    </span>
  );
}
