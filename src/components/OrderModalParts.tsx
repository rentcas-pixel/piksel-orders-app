'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  CheckCircleIcon,
  CalendarDaysIcon,
  FlagIcon,
  PencilIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { daysInclusiveBetween, parseDateOnlyLocal } from '@/lib/date-utils';

/* ------------------------------------------------------------------ */
/* Formatavimas                                                        */
/* ------------------------------------------------------------------ */

export function formatEur(value: number): string {
  return `${value.toLocaleString('lt-LT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

function todayLocal(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Dienų skirtumas tarp dviejų kalendorinių datų (b - a). */
function dayDiff(a: Date, b: Date): number {
  const aUtc = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const bUtc = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((bUtc - aUtc) / 86_400_000);
}

export function campaignDays(from?: string, to?: string): number {
  const start = from ? parseDateOnlyLocal(from) : null;
  const end = to ? parseDateOnlyLocal(to) : null;
  if (!start || !end) return 0;
  return daysInclusiveBetween(start, end);
}

/** Kiek dienų liko iki pradžios (>0), arba null jei jau prasidėjo / nėra datos. */
export function daysUntilStart(from?: string): number | null {
  const start = from ? parseDateOnlyLocal(from) : null;
  if (!start) return null;
  const diff = dayDiff(todayLocal(), start);
  return diff > 0 ? diff : null;
}

/* ------------------------------------------------------------------ */
/* Ženkliukai                                                          */
/* ------------------------------------------------------------------ */

const pillBase =
  'inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-medium';
const pillMute = 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300';
const pillWarn =
  'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-800/60';
const pillOk =
  'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-800/60';

/** Prieš kampaniją – po kiek dienų prasideda; kampanijos metu – kiek liko; po – baigėsi. */
export function CampaignTimePill({ from, to }: { from?: string; to?: string }) {
  const start = from ? parseDateOnlyLocal(from) : null;
  const end = to ? parseDateOnlyLocal(to) : null;
  if (!start || !end) return null;

  const today = todayLocal();
  const toStart = dayDiff(today, start);
  const left = dayDiff(today, end) + 1;
  const total = daysInclusiveBetween(start, end);

  if (toStart > 0) {
    return (
      <span className={`${pillBase} ${pillMute}`}>
        <CalendarDaysIcon className="h-3.5 w-3.5" />
        {toStart === 1 ? 'Prasideda rytoj' : `Prasideda po ${toStart} d.`}
      </span>
    );
  }

  if (left > 0) {
    const text =
      left === 1 ? 'Paskutinė diena' : `Liko ${left} d.${total > left ? ` iš ${total}` : ''}`;
    return (
      <span className={`${pillBase} ${left <= 3 ? pillWarn : pillMute}`}>
        <ClockIcon className="h-3.5 w-3.5" />
        {text}
      </span>
    );
  }

  const ago = -left + 1;
  return (
    <span className={`${pillBase} ${pillMute}`}>
      <FlagIcon className="h-3.5 w-3.5" />
      {ago <= 30 ? `Baigėsi prieš ${ago} d.` : 'Baigėsi'}
    </span>
  );
}

/** Statuso ženkliukas su meniu „Nepatvirtinta / Patvirtinta“. */
export function OrderStatusPill({
  approved,
  busy,
  liveScreens,
  readOnly,
  onChange,
}: {
  approved: boolean;
  busy?: boolean;
  /** Kiek ekranų dabar rodo (jei Live) – perspėjimui atšaukiant. */
  liveScreens?: number;
  /** Agentūrai – tik ženkliukas, be meniu. */
  readOnly?: boolean;
  onChange?: (approved: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const pick = (next: boolean) => {
    setOpen(false);
    if (next !== approved) onChange?.(next);
  };

  if (readOnly) {
    return (
      <span className={`${pillBase} ${approved ? pillOk : pillWarn}`}>
        {approved ? <CheckIcon className="h-3.5 w-3.5" /> : <ClockIcon className="h-3.5 w-3.5" />}
        {approved ? 'Patvirtinta' : 'Nepatvirtinta'}
      </span>
    );
  }

  const unapproveHint =
    approved && liveScreens
      ? `Klipai bus nuimti nuo ${liveScreens} ${liveScreens === 1 ? 'ekrano' : 'ekranų'}`
      : 'Ekranuose nerodoma';

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`${pillBase} ${approved ? pillOk : pillWarn} cursor-pointer disabled:opacity-60`}
      >
        {approved ? <CheckIcon className="h-3.5 w-3.5" /> : <ClockIcon className="h-3.5 w-3.5" />}
        {busy ? 'Stabdoma…' : approved ? 'Patvirtinta' : 'Nepatvirtinta'}
        <ChevronDownIcon className="h-3 w-3 opacity-70" />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute left-0 top-8 z-40 w-72 rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-black/5 dark:bg-gray-900 dark:ring-white/10"
        >
          <StatusMenuItem
            active={!approved}
            icon={<ClockIcon className="h-4 w-4 text-amber-600" />}
            title="Nepatvirtinta"
            hint={unapproveHint}
            onClick={() => pick(false)}
          />
          <StatusMenuItem
            active={approved}
            icon={<CheckCircleIcon className="h-4 w-4 text-emerald-600" />}
            title="Patvirtinta"
            hint="Galima siųsti planą ir klipus į ekranus"
            onClick={() => pick(true)}
          />
        </div>
      ) : null}
    </span>
  );
}

function StatusMenuItem({
  active,
  icon,
  title,
  hint,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  title: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      onClick={onClick}
      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-800"
    >
      <span className="mt-0.5">{icon}</span>
      <span className="flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-xs text-gray-500 dark:text-gray-400">{hint}</span>
      </span>
      {active ? <CheckIcon className="mt-0.5 h-4 w-4 text-gray-900 dark:text-white" /> : null}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Suma                                                                */
/* ------------------------------------------------------------------ */

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/\s/g, '').replace('€', '').replace(',', '.');
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null;
}

export function OrderSumField({
  value,
  manual,
  calculatorValue,
  multiMonth,
  readOnly,
  onSave,
  onReset,
}: {
  value: number;
  manual: boolean;
  calculatorValue: number;
  multiMonth: boolean;
  readOnly?: boolean;
  onSave: (value: number) => void;
  onReset: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const start = () => {
    if (readOnly) return;
    setDraft(value ? value.toFixed(2).replace('.', ',') : '');
    setError('');
    setEditing(true);
  };

  const save = () => {
    const parsed = parseAmount(draft);
    if (parsed == null || parsed <= 0) {
      setError('Įvesk sumą, pvz. 1840,00');
      return;
    }
    onSave(parsed);
    setEditing(false);
  };

  if (editing) {
    return (
      <div>
        <p className="mb-1 text-xs text-gray-500 dark:text-gray-400">Suma be PVM</p>
        <div className="flex items-center gap-1.5">
          <div className="flex h-9 w-44 items-center rounded-lg border border-gray-900 px-2.5 ring-2 ring-gray-900/10 dark:border-gray-200">
            <input
              ref={inputRef}
              value={draft}
              inputMode="decimal"
              onChange={(e) => {
                setDraft(e.target.value);
                setError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  save();
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setEditing(false);
                }
              }}
              className="w-full bg-transparent text-base font-semibold tabular-nums text-gray-900 outline-none dark:text-white"
            />
            <span className="text-gray-400">€</span>
          </div>
          <button
            type="button"
            onClick={save}
            aria-label="Išsaugoti sumą"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-emerald-600 hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700"
          >
            <CheckIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            aria-label="Atšaukti"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700"
          >
            <XMarkIcon className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
          Skaičiuoklės kaina: {formatEur(calculatorValue)}
          {multiMonth ? ' · padalinsim pagal dienas' : ''}
        </p>
        {error ? <p className="mt-0.5 text-xs text-red-600">{error}</p> : null}
      </div>
    );
  }

  return (
    <div>
      <p className="mb-1 flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        Suma
        {manual ? (
          <span className="rounded bg-amber-100 px-1.5 py-px text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            Rankinė
          </span>
        ) : null}
      </p>
      <button
        type="button"
        onClick={start}
        disabled={readOnly}
        title={readOnly ? undefined : 'Redaguoti sumą'}
        className="group -mx-1.5 inline-flex items-center gap-2 rounded-md px-1.5 py-0.5 text-left enabled:hover:bg-gray-100 dark:enabled:hover:bg-gray-700"
      >
        <span className="text-lg font-semibold tabular-nums text-gray-900 dark:text-white">
          {formatEur(value || 0)}
        </span>
        {readOnly ? null : (
          <PencilIcon className="h-3.5 w-3.5 text-gray-300 group-hover:text-gray-600 dark:text-gray-600 dark:group-hover:text-gray-300" />
        )}
      </button>
      {manual && Math.abs(calculatorValue - value) >= 0.01 ? (
        <p className="mt-0.5 text-xs">
          <span className="text-gray-400 line-through">{formatEur(calculatorValue)}</span>
          {' · '}
          <button
            type="button"
            onClick={onReset}
            className="font-medium text-sky-700 hover:underline dark:text-sky-300"
          >
            Grąžinti skaičiuoklės
          </button>
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* „Ką daryti“                                                         */
/* ------------------------------------------------------------------ */

export type ChecklistState = 'done' | 'next' | 'todo' | 'info';

export function ChecklistRow({
  state,
  title,
  sub,
  onToggle,
  toggleLabel,
  actions,
  icon,
}: {
  state: ChecklistState;
  title: ReactNode;
  sub?: ReactNode;
  /** Jei nurodyta – apskritimas tampa paspaudžiamas (pažymėti / nuimti). */
  onToggle?: () => void;
  toggleLabel?: string;
  actions?: ReactNode;
  /** Vietoj apskritimo (pvz. ataskaitai, kuri neskaičiuojama progrese). */
  icon?: ReactNode;
}) {
  const circleClass =
    state === 'done'
      ? 'bg-emerald-500 text-white'
      : state === 'next'
        ? 'ring-2 ring-inset ring-amber-500 text-amber-600'
        : 'ring-2 ring-inset ring-gray-300 dark:ring-gray-600';

  const circle = icon ? (
    <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center text-gray-400">
      {icon}
    </span>
  ) : (
    <span
      className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${circleClass}`}
    >
      {state === 'done' ? (
        <CheckIcon className="h-3.5 w-3.5" strokeWidth={2.5} />
      ) : state === 'next' ? (
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
      ) : null}
    </span>
  );

  return (
    <div className="flex items-center gap-3 border-b border-gray-100 py-2.5 last:border-b-0 dark:border-gray-700/60">
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-pressed={state === 'done'}
          className="rounded-full transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
        >
          {circle}
        </button>
      ) : (
        circle
      )}
      <div className="min-w-0 flex-1">
        <div
          className={`text-sm ${
            state === 'next'
              ? 'font-semibold text-gray-900 dark:text-white'
              : state === 'done'
                ? 'text-gray-500 dark:text-gray-400'
                : 'text-gray-500 dark:text-gray-400'
          }`}
        >
          {title}
        </div>
        {sub ? <div className="mt-px text-xs text-gray-400 dark:text-gray-500">{sub}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
    </div>
  );
}

export const checklistBtn =
  'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';
export const checklistBtnPrimary =
  'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-500 px-2.5 text-xs font-medium text-white transition-colors hover:bg-amber-600 disabled:opacity-50';

/* ------------------------------------------------------------------ */
/* Sąskaitos pagal mėnesį                                              */
/* ------------------------------------------------------------------ */

export type MonthInvoiceRow = {
  key: string;
  month: number;
  year: number;
  monthName: string;
  days: number;
  amount: number;
  issued: boolean;
  sent: boolean;
  /** Mėnuo jau prasidėjo – galima išrašyti. */
  due: boolean;
  /** Šis mėnuo yra kitas, kurį reikia išrašyti. */
  highlight: boolean;
  /** Mėnuo be aktyvių dienų (kampanija tuo metu neaktyvi) – sąskaitos nėra. */
  inactive?: boolean;
};

const MONTHS_OPEN_KEY = 'piksel.orderModal.monthsOpen';

function monthTone(row: MonthInvoiceRow): { dot: string; label: string } {
  if (row.inactive) {
    return { dot: 'border border-gray-300 bg-transparent dark:border-gray-600', label: 'Neaktyvu' };
  }
  if (row.sent) return { dot: 'bg-emerald-500', label: 'Išsiųsta' };
  if (row.issued) return { dot: 'bg-sky-600', label: 'Išrašyta, neišsiųsta' };
  if (row.due) return { dot: 'bg-amber-500', label: 'Reikia išrašyti' };
  return { dot: 'bg-gray-300 dark:bg-gray-600', label: 'Ateityje' };
}

export function MonthInvoicesSection({
  rows,
  loading,
  onToggle,
}: {
  rows: MonthInvoiceRow[];
  loading: boolean;
  onToggle: (row: MonthInvoiceRow, field: 'invoice_issued' | 'invoice_sent', value: boolean) => void;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem(MONTHS_OPEN_KEY) === '1');
    } catch {
      /* localStorage neprieinamas */
    }
  }, []);

  const toggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(MONTHS_OPEN_KEY, next ? '1' : '0');
      } catch {
        /* localStorage neprieinamas */
      }
      return next;
    });
  };

  const activeRows = rows.filter((r) => !r.inactive);
  const inactiveCount = rows.length - activeRows.length;
  const sentCount = activeRows.filter((r) => r.sent).length;
  const half = Math.ceil(rows.length / 2);

  return (
    <div className="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
      <button
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-white">
          {open ? (
            <ChevronDownIcon className="h-4 w-4 text-gray-400" />
          ) : (
            <ChevronRightIcon className="h-4 w-4 text-gray-400" />
          )}
          Sąskaitos pagal mėnesį
        </span>
        <span className="flex items-center gap-2.5">
          {!open ? (
            <span className="flex gap-[3px]">
              {rows.map((row) => (
                <span
                  key={row.key}
                  title={`${row.monthName} ${row.year}: ${monthTone(row).label}`}
                  className={`h-2 w-2 rounded-full ${monthTone(row).dot}`}
                />
              ))}
            </span>
          ) : null}
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {loading
              ? 'Kraunama…'
              : `${sentCount} iš ${activeRows.length} išsiųsta${
                  inactiveCount > 0 ? ` · ${inactiveCount} mėn. neaktyvūs` : ''
                }`}
          </span>
        </span>
      </button>

      {open ? (
        <div
          className="mt-2.5 grid grid-flow-col gap-x-6"
          style={{ gridTemplateRows: `repeat(${half}, auto)`, gridTemplateColumns: '1fr 1fr' }}
        >
          {rows.map((row) => {
            const tone = monthTone(row);
            if (row.inactive) {
              return (
                <div
                  key={row.key}
                  className="grid grid-cols-[10px_1fr_auto] items-center gap-2 border-b border-gray-100 py-1.5 text-sm dark:border-gray-700/60"
                >
                  <span className={`h-2 w-2 rounded-full ${tone.dot}`} title={tone.label} />
                  <span className="truncate text-gray-400 dark:text-gray-500">{row.monthName}</span>
                  <span className="text-right text-xs text-gray-400 dark:text-gray-500">neaktyvu</span>
                </div>
              );
            }
            return (
              <div
                key={row.key}
                className={`group grid grid-cols-[10px_1fr_auto_auto] items-center gap-2 border-b border-gray-100 py-1.5 text-sm dark:border-gray-700/60 ${
                  row.highlight ? '-mx-2 rounded-md bg-amber-50 px-2 dark:bg-amber-950/30' : ''
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${tone.dot}`} title={tone.label} />
                <span className="truncate text-gray-900 dark:text-gray-100">
                  {row.monthName}
                  <span className="text-gray-400"> · {row.days} d.</span>
                </span>
                <span className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <MonthFlagButton
                    active={row.issued}
                    label={row.issued ? 'Išrašyta – nuimti' : 'Pažymėti išrašyta'}
                    text="Išr."
                    onClick={() => onToggle(row, 'invoice_issued', !row.issued)}
                  />
                  <MonthFlagButton
                    active={row.sent}
                    label={row.sent ? 'Išsiųsta – nuimti' : 'Pažymėti išsiųsta'}
                    text="Išs."
                    onClick={() => onToggle(row, 'invoice_sent', !row.sent)}
                  />
                </span>
                <span className="text-right font-medium tabular-nums text-gray-900 dark:text-white">
                  {formatEur(row.amount)}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function MonthFlagButton({
  active,
  label,
  text,
  onClick,
}: {
  active: boolean;
  label: string;
  text: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`rounded px-1 text-[11px] font-medium ${
        active
          ? 'text-gray-900 dark:text-white'
          : 'text-gray-300 hover:text-gray-500 dark:text-gray-600 dark:hover:text-gray-400'
      }`}
    >
      {text}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Užrašų skirtukai                                                    */
/* ------------------------------------------------------------------ */

export function NotesTabs({
  tabs,
}: {
  tabs: { id: string; label: string; count?: number; content: ReactNode }[];
}) {
  const [active, setActive] = useState(tabs[0]?.id ?? '');
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  return (
    <div>
      <div className="mb-3 flex gap-4 border-b border-gray-100 text-sm dark:border-gray-700/60">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActive(tab.id)}
            className={`-mb-px border-b-2 pb-2 ${
              tab.id === current?.id
                ? 'border-gray-900 font-medium text-gray-900 dark:border-white dark:text-white'
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
            }`}
          >
            {tab.label}
            {tab.count != null ? (
              <span className="ml-1 text-gray-400">({tab.count})</span>
            ) : null}
          </button>
        ))}
      </div>
      {current?.content}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Aktyvūs kampanijos periodai                                         */
/* ------------------------------------------------------------------ */

export type ActivePeriodRange = { from: string; to: string };

const MONTH_SHORT = ['Sau', 'Vas', 'Kov', 'Bal', 'Geg', 'Bir', 'Lie', 'Rgp', 'Rgs', 'Spa', 'Lap', 'Gru'];

export function periodCountLabel(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (last === 1 && lastTwo !== 11) return `${count} periodas`;
  if (last >= 2 && last <= 9 && (lastTwo < 12 || lastTwo > 19)) return `${count} periodai`;
  return `${count} periodų`;
}

function shortDate(value: string): string {
  return value.slice(5, 10);
}

/** Santrauka po datomis: aktyvios dienos, laiko juosta ir periodų ženkliukai. */
export function ActivePeriodsSummary({
  from,
  to,
  periods,
  activeDays,
  error,
  editing,
  onEdit,
}: {
  from: string;
  to: string;
  periods: ActivePeriodRange[];
  activeDays: number;
  error: string | null;
  editing: boolean;
  /** Be jo (agentūrai) – redagavimo mygtukas nerodomas. */
  onEdit?: () => void;
}) {
  const start = parseDateOnlyLocal(from);
  const end = parseDateOnlyLocal(to);
  if (!start || !end || start > end) return null;
  const total = daysInclusiveBetween(start, end);
  const offset = (value: string) => {
    const date = parseDateOnlyLocal(value);
    if (!date) return 0;
    return Math.min(Math.max(dayDiff(start, date), 0), total);
  };
  const segments = periods
    .map((period) => {
      const left = offset(period.from);
      const right = offset(period.to) + 1;
      return { key: `${period.from}-${period.to}`, left, width: Math.max(right - left, 0) };
    })
    .filter((segment) => segment.width > 0);

  const months: Array<{ key: string; label: string; left: number }> = [];
  const walk = new Date(start.getFullYear(), start.getMonth(), 1);
  while (walk <= end) {
    const first = walk < start ? start : walk;
    months.push({
      key: `${walk.getFullYear()}-${walk.getMonth()}`,
      label: MONTH_SHORT[walk.getMonth()] ?? '',
      left: (dayDiff(start, first) / total) * 100,
    });
    walk.setMonth(walk.getMonth() + 1);
  }
  const showMonthLabels = months.length > 1 && months.length <= 14;
  // Trumpas pirmas mėnuo (pvz. nuo 04-20) – nepersidengiant rodom tik pilnų mėnesių pavadinimus.
  const monthLabels = months.filter(
    (month, index) => index !== 0 || months.length < 2 || months[1].left >= 6
  );

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
        <span>
          <span className="font-semibold text-gray-900 dark:text-white">Aktyvu {activeDays} d.</span>
          <span className="text-gray-500 dark:text-gray-400">
            {' '}
            iš {total} · {periodCountLabel(periods.length)}
          </span>
        </span>
        {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          aria-pressed={editing}
          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition-colors ${
            editing
              ? 'bg-amber-200 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
              : 'bg-amber-100 text-amber-700 hover:bg-amber-200 dark:bg-amber-950/50 dark:text-amber-300'
          }`}
        >
          ⇄ {editing ? 'Slėpti' : 'Redaguoti'}
        </button>
        ) : null}
      </div>
      {error ? (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>
      ) : (
        <>
          <div className="relative mt-2 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
            {months.slice(1).map((month) => (
              <span
                key={`tick-${month.key}`}
                className="absolute top-0 h-full w-px bg-white dark:bg-gray-800"
                style={{ left: `${month.left}%` }}
              />
            ))}
            {segments.map((segment) => (
              <span
                key={segment.key}
                className="absolute top-0 h-full rounded-sm bg-sky-500"
                style={{
                  left: `${(segment.left / total) * 100}%`,
                  width: `${(segment.width / total) * 100}%`,
                }}
              />
            ))}
          </div>
          {showMonthLabels ? (
            <div className="relative mt-0.5 h-3.5 text-[10px] text-gray-400">
              {monthLabels.map((month) => (
                <span key={month.key} className="absolute" style={{ left: `${month.left}%` }}>
                  {month.label}
                </span>
              ))}
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            {periods.map((period) => (
              <button
                key={`chip-${period.from}-${period.to}`}
                type="button"
                onClick={onEdit}
                className="inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium tabular-nums text-sky-800 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300"
              >
                <span>{shortDate(period.from)}</span>
                <span className="font-normal text-sky-400 dark:text-sky-600">→</span>
                <span>{shortDate(period.to)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
