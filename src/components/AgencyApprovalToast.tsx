'use client';

import { useMemo, useState } from 'react';
import { CheckIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { agencyApprovalNotices, type AgencyApprovalNotice } from '@/lib/agency-plan';
import type { Order } from '@/types';

const SEEN_KEY = 'piksel.agencyApprovalSeen';

function readSeen(): Set<string> {
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.map(String) : []);
  } catch {
    return new Set();
  }
}

function writeSeen(seen: Set<string>) {
  try {
    // Saugom tik naujausius, kad sąrašas neaugtų be galo.
    window.localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-200)));
  } catch {
    // Privatus langas – pranešimas tiesiog gali pasirodyti dar kartą.
  }
}

function noticeKey(notice: AgencyApprovalNotice): string {
  return `${notice.orderId}@${notice.approvedAt}`;
}

const money = new Intl.NumberFormat('lt-LT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

function shortDate(value: string): string {
  return String(value || '').slice(5, 10);
}

/** Mažas pranešimas apie agentūros patvirtintą planą. Kiekviename kompiuteryje – vieną kartą. */
export function AgencyApprovalToast({
  orders,
  onOpen,
}: {
  orders: Order[];
  onOpen: (orderId: string) => void;
}) {
  const [seen, setSeen] = useState<Set<string> | null>(() =>
    typeof window === 'undefined' ? null : readSeen()
  );

  const unseen = useMemo(() => {
    if (!seen) return [];
    return agencyApprovalNotices(orders).filter((notice) => !seen.has(noticeKey(notice)));
  }, [orders, seen]);

  const current = unseen[0];
  if (!current) return null;

  const dismiss = (notice: AgencyApprovalNotice) => {
    const next = new Set(seen ?? []);
    next.add(noticeKey(notice));
    writeSeen(next);
    setSeen(next);
  };

  return (
    <div
      role="status"
      className="fixed bottom-5 right-5 z-[60] w-80 rounded-xl border border-gray-200 bg-white p-3.5 shadow-2xl dark:border-gray-700 dark:bg-gray-800"
    >
      <div className="flex gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
          <CheckIcon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900 dark:text-white">
            {current.agency} patvirtino planą
          </p>
          <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400" title={current.client}>
            {current.client} · {shortDate(current.from)}–{shortDate(current.to)} · {current.screenCount} ekr. ·{' '}
            {money.format(current.finalPrice)}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                dismiss(current);
                onOpen(current.orderId);
              }}
              className="rounded-md border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-800 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700"
            >
              Atidaryti
            </button>
            {unseen.length > 1 ? (
              <span className="text-xs text-gray-400">ir dar {unseen.length - 1}</span>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={() => dismiss(current)}
          aria-label="Uždaryti pranešimą"
          className="self-start rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200"
        >
          <XMarkIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
