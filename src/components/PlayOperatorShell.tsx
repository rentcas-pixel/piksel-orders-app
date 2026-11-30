'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import {
  formatOperatorMonthLabel,
  shiftOperatorMonth,
} from '@/lib/play-operator-flags';

export type PlayOperatorNavId = 'orders' | 'monitoring' | 'media' | 'devices' | 'test-orders';

const NAV: { id: PlayOperatorNavId; href: string; label: string }[] = [
  { id: 'orders', href: '/', label: 'Užsakymai' },
  { id: 'monitoring', href: '/monitoring', label: 'Stebėjimas' },
  { id: 'media', href: '/media', label: 'Media' },
  { id: 'devices', href: '/devices', label: 'Devices' },
];

interface PlayOperatorShellProps {
  active: PlayOperatorNavId;
  title: string;
  eyebrow?: string;
  month?: string;
  year?: string;
  onMonthChange?: (month: string, year: string) => void;
  actions?: ReactNode;
  children: ReactNode;
}

export function PlayOperatorShell({
  active,
  title,
  eyebrow = 'PIKSEL / OPERATOR',
  month,
  year,
  onMonthChange,
  actions,
  children,
}: PlayOperatorShellProps) {
  const monthLabel = month && year ? formatOperatorMonthLabel(month, year) : '';

  const handleSignOut = async () => {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    window.location.assign('/login');
  };

  return (
    <div className="min-h-screen bg-[#f3f3f1] px-3 py-3 sm:px-5 sm:py-5">
      <div className="mx-auto flex min-h-[calc(100vh-2.5rem)] max-w-[1180px] overflow-hidden rounded-2xl border border-neutral-200/80 bg-white">
        <aside className="flex w-[132px] shrink-0 flex-col border-r border-neutral-100 bg-[#f7f7f5] px-5 py-6 sm:w-[148px]">
          <Link href="/" className="font-serif text-[28px] font-semibold leading-none tracking-tight text-neutral-900">
            P.
          </Link>
          <nav className="mt-12 flex flex-col gap-3.5 text-[13px] leading-none">
            {NAV.map((item) => {
              const isActive = item.id === active;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className={
                    isActive
                      ? 'font-medium text-neutral-900'
                      : 'text-neutral-400 transition-colors hover:text-neutral-700'
                  }
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto flex flex-col gap-3 pt-8 text-[12px] text-neutral-400">
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="text-left hover:text-neutral-700"
            >
              Atsijungti
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-start justify-between gap-4 px-6 pt-6 sm:px-8 sm:pt-7">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-400">
                {eyebrow}
              </p>
              <h1 className="mt-1.5 text-[28px] font-semibold leading-none tracking-tight text-neutral-900 sm:text-[32px]">
                {title}
              </h1>
            </div>
            <div className="flex shrink-0 items-center gap-3 pt-1">
              {actions}
              {monthLabel && (
                <div className="flex items-center gap-1 text-[13px] text-neutral-400">
                  {onMonthChange && month && year && (
                    <button
                      type="button"
                      aria-label="Ankstesnis mėnuo"
                      className="px-1 hover:text-neutral-700"
                      onClick={() => {
                        const next = shiftOperatorMonth(month, year, -1);
                        onMonthChange(next.month, next.year);
                      }}
                    >
                      ‹
                    </button>
                  )}
                  <span>{monthLabel}</span>
                  {onMonthChange && month && year && (
                    <button
                      type="button"
                      aria-label="Kitas mėnuo"
                      className="px-1 hover:text-neutral-700"
                      onClick={() => {
                        const next = shiftOperatorMonth(month, year, 1);
                        onMonthChange(next.month, next.year);
                      }}
                    >
                      ›
                    </button>
                  )}
                </div>
              )}
            </div>
          </header>
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </div>
      </div>
    </div>
  );
}
