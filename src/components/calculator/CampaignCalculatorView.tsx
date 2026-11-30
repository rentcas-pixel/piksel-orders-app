'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  createCampaignCalculator,
  type CampaignBundle,
  type CampaignOrderInput,
  type CampaignScreen,
} from '@/lib/campaign-calculator';
import {
  CAMPAIGN_INTENSITY_LABELS,
  buildCampaignIntensityGrid,
  resolveCampaignIntensityIndex,
} from '@/lib/campaign-intensity';
import {
  CAMPAIGN_GRID_COL_COUNT,
  CAMPAIGN_GRID_DAY_LABELS,
  CAMPAIGN_GRID_ROW_COUNT,
  getCampaignGridHourLabel,
} from '@/lib/reklamos-planas-grid';
import { CANONICAL_AGENCY_OPTIONS } from '@/lib/agency-names';
import { AgencySelect } from '@/components/AgencySelect';

const CLIP_DURATIONS = [5, 10, 15, 20] as const;
type BuyerKind = 'agency' | 'client';

function formatInt(n: number): string {
  return Math.round(n).toLocaleString('lt-LT');
}

function formatMoney(n: number): string {
  return n.toLocaleString('lt-LT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatClip(n: number): string {
  return n.toLocaleString('lt-LT', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
}

function emptyMediGrid(): number[] {
  return buildCampaignIntensityGrid('Medi');
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function plusDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + days);
  const yy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export interface CampaignCalculatorViewProps {
  mode: 'new' | 'existing';
  initialOrder?: CampaignOrderInput | null;
  screens: CampaignScreen[];
  bundles: CampaignBundle[];
  loading?: boolean;
  error?: string | null;
}

export function CampaignCalculatorView({
  mode,
  initialOrder,
  screens,
  bundles,
  loading = false,
  error = null,
}: CampaignCalculatorViewProps) {
  const [step, setStep] = useState<'info' | 'main'>(
    mode === 'existing' ? 'main' : 'info'
  );
  const [client, setClient] = useState(initialOrder?.client ?? '');
  const [agency, setAgency] = useState(initialOrder?.agency ?? '');
  const [buyerKind, setBuyerKind] = useState<BuyerKind>(() => {
    const existing = initialOrder?.agency?.trim() || '';
    return existing && !CANONICAL_AGENCY_OPTIONS.includes(existing) ? 'client' : 'agency';
  });
  const [from, setFrom] = useState(initialOrder?.from?.slice(0, 10) || todayIso());
  const [to, setTo] = useState(
    initialOrder?.to?.slice(0, 10) || plusDaysIso(todayIso(), 7)
  );
  const [clipDuration, setClipDuration] = useState(
    initialOrder?.clip_duration ?? 10
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set((initialOrder?.screens || []).filter(Boolean))
  );
  const [grid, setGrid] = useState<number[]>(
    () =>
      initialOrder?.grid?.length
        ? [...initialOrder.grid]
        : emptyMediGrid()
  );
  const [cityFilter, setCityFilter] = useState('');
  const [showFilter, setShowFilter] = useState(false);

  useEffect(() => {
    if (!initialOrder) return;
    setClient(initialOrder.client || '');
    setAgency(initialOrder.agency || '');
    const existing = (initialOrder.agency || '').trim();
    setBuyerKind(existing && !CANONICAL_AGENCY_OPTIONS.includes(existing) ? 'client' : 'agency');
    setFrom(initialOrder.from?.slice(0, 10) || todayIso());
    setTo(initialOrder.to?.slice(0, 10) || plusDaysIso(todayIso(), 7));
    setClipDuration(initialOrder.clip_duration ?? 10);
    setSelectedIds(new Set((initialOrder.screens || []).filter(Boolean)));
    if (initialOrder.grid?.length) setGrid([...initialOrder.grid]);
    setStep('main');
  }, [initialOrder]);

  const draftOrder: CampaignOrderInput = useMemo(
    () => ({
      id: initialOrder?.id || 'draft',
      client: client.trim() || '—',
      agency: agency.trim(),
      invoice_id: initialOrder?.invoice_id ?? '—',
      viaduct: !!initialOrder?.viaduct,
      from,
      to,
      screens: [...selectedIds],
      grid,
      clip_duration: clipDuration,
      viaduct_frequency: initialOrder?.viaduct_frequency || 1,
      discount: initialOrder?.discount ?? 80,
      on_sale_screens: initialOrder?.on_sale_screens,
      on_sale_discount: initialOrder?.on_sale_discount,
      hidden_screens: initialOrder?.hidden_screens,
      details_amount_discount: undefined,
      details_period_discount: undefined,
      details_screen_prices: undefined,
      details_final_price: undefined,
      details_total: undefined,
    }),
    [
      initialOrder,
      client,
      agency,
      from,
      to,
      selectedIds,
      grid,
      clipDuration,
    ]
  );

  const calc = useMemo(
    () => createCampaignCalculator(draftOrder, screens, bundles, null),
    [draftOrder, screens, bundles]
  );

  const totals = calc.totals();
  const intensityIndex = resolveCampaignIntensityIndex(grid);
  const viewsPerHour = calc.getViewsPerHour();

  const visibleScreens = useMemo(() => {
    const q = cityFilter.trim().toLowerCase();
    return calc.orderedCatalogScreens.filter((s) => {
      if (!q) return true;
      const city = (s.city_display || s.city || '').toLowerCase();
      const name = (s.name || '').toLowerCase();
      return city.includes(q) || name.includes(q);
    });
  }, [calc.orderedCatalogScreens, cityFilter]);

  const toggleScreen = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected =
    visibleScreens.length > 0 &&
    visibleScreens.every((s) => selectedIds.has(s.id));

  const toggleAllVisibleScreens = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const s of visibleScreens) next.delete(s.id);
      } else {
        for (const s of visibleScreens) next.add(s.id);
      }
      return next;
    });
  };

  const applyBundle = (bundle: CampaignBundle) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allOn = bundle.screens.every((id) => next.has(id));
      if (allOn) {
        for (const id of bundle.screens) next.delete(id);
      } else {
        for (const id of bundle.screens) next.add(id);
      }
      return next;
    });
  };

  const toggleGridCell = (col: number, row: number) => {
    const index = col * CAMPAIGN_GRID_ROW_COUNT + row;
    setGrid((prev) => {
      const next = [...prev];
      next[index] = next[index] === 1 ? 0 : 1;
      return next;
    });
  };

  const applyIntensity = (label: (typeof CAMPAIGN_INTENSITY_LABELS)[number]) => {
    setGrid(buildCampaignIntensityGrid(label));
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 text-gray-600">
        Kraunama skaičiuoklė…
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gray-50 px-4">
        <p className="text-red-600">{error}</p>
        <Link href="/calculator" className="text-blue-600 underline">
          Nauja skaičiuoklė
        </Link>
      </div>
    );
  }

  if (step === 'info') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-md rounded-lg border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-200 px-6 py-4">
            <h1 className="text-lg font-semibold text-gray-900">
              Kampanijos Informacija
            </h1>
          </div>
          <div className="space-y-4 px-6 py-5">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-gray-700">
                <span className="text-red-500">*</span> Klientas
              </span>
              <input
                value={client}
                onChange={(e) => setClient(e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
            </label>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-gray-700">Tipas</legend>
              <div className="flex gap-4 text-sm text-gray-700">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="calcBuyerKind"
                    checked={buyerKind === 'agency'}
                    onChange={() => {
                      setBuyerKind('agency');
                      setAgency('');
                    }}
                  />
                  Agentūra
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="calcBuyerKind"
                    checked={buyerKind === 'client'}
                    onChange={() => {
                      setBuyerKind('client');
                      setAgency('');
                    }}
                  />
                  Klientas
                </label>
              </div>
            </fieldset>
            {buyerKind === 'agency' ? (
              <div>
                <span className="mb-1 block text-sm font-medium text-gray-700">Agentūra</span>
                <AgencySelect
                  value={agency}
                  options={CANONICAL_AGENCY_OPTIONS}
                  onChange={setAgency}
                />
              </div>
            ) : (
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-gray-700">Klientas</span>
                <input
                  value={agency}
                  onChange={(e) => setAgency(e.target.value)}
                  placeholder="Pvz. RIMI"
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </label>
            )}
          </div>
          <div className="border-t border-gray-200 px-6 py-4">
            <button
              type="button"
              disabled={!client.trim() || !agency.trim()}
              onClick={() => setStep('main')}
              className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
            >
              Išsaugoti ir tęsti
            </button>
            <p className="mt-2 text-center text-xs text-amber-700">
              UI draft — kol kas nerašo į PocketBase / orderių listą
            </p>
          </div>
        </div>
      </div>
    );
  }

  const campaignNo =
    mode === 'existing' && initialOrder
      ? `${calc.invoicePrefix}-${initialOrder.invoice_id}`
      : 'DRAFT';

  return (
    <div className="flex min-h-screen flex-col bg-gray-50 text-gray-900">
      <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-800">
        Hub skaičiuoklė (UI) — pakeitimai lokalūs, į orderius dar nerašoma
      </div>

      <header className="border-b border-gray-200 bg-white px-4 py-3 lg:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-bold tracking-tight">Piksel</span>
              <h1 className="text-xl font-semibold">Skaičiuoklė</h1>
            </div>
            <p className="mt-1 text-xs text-gray-500">
              <Link href="/" className="text-blue-600 hover:underline">
                ← Orderiai
              </Link>
              {mode === 'existing' && initialOrder?.id ? (
                <>
                  {' · '}
                  <span className="font-mono text-gray-600">{initialOrder.id}</span>
                </>
              ) : null}
            </p>
          </div>
          <div className="text-right text-sm text-gray-600">
            <div>
              <span className="text-gray-400">Klientas:</span> {client || '—'}
            </div>
            <div>
              <span className="text-gray-400">Agentūra:</span> {agency || '—'}
            </div>
            <div>
              <span className="text-gray-400">Kampanijos Nr.:</span> {campaignNo}
            </div>
          </div>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 p-4 lg:flex-row lg:p-6">
        {/* Screens */}
        <section className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold">Ekranai</h2>
              <button
                type="button"
                onClick={() => setShowFilter((v) => !v)}
                className="rounded border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50"
              >
                Filtras
              </button>
              {showFilter ? (
                <input
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  placeholder="Miestas / pavadinimas"
                  className="rounded border border-gray-300 px-2 py-1 text-xs outline-none focus:border-blue-500"
                />
              ) : null}
              <button
                type="button"
                onClick={toggleAllVisibleScreens}
                disabled={visibleScreens.length === 0}
                className="rounded border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {allVisibleSelected ? 'Nuimti visus' : 'Pasirinkti visus'}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {bundles.map((b) => {
                const active =
                  b.screens.length > 0 &&
                  b.screens.every((id) => selectedIds.has(id));
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => applyBundle(b)}
                    className={`rounded px-2.5 py-1 text-xs font-medium ${
                      active
                        ? 'bg-red-600 text-white'
                        : 'bg-red-50 text-red-700 ring-1 ring-red-200'
                    }`}
                  >
                    {b.name} ({b.discount}%)
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-h-[calc(100vh-220px)] overflow-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="sticky top-0 bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-3 py-2 font-medium"> </th>
                  <th className="px-3 py-2 font-medium">Ekranas</th>
                  <th className="px-3 py-2 font-medium text-right">Parodymai</th>
                  <th className="px-3 py-2 font-medium text-right">OTS</th>
                  <th className="px-3 py-2 font-medium text-right">Klipo kaina</th>
                  <th className="px-3 py-2 font-medium text-right">CPT</th>
                  <th className="px-3 py-2 font-medium text-right">Kaina be PVM</th>
                  <th className="px-3 py-2 font-medium text-right">Nuolaida</th>
                  <th className="px-3 py-2 font-medium text-right">Kaina</th>
                </tr>
              </thead>
              <tbody>
                {visibleScreens.map((screen) => {
                  const on = selectedIds.has(screen.id);
                  const views = on ? calc.views(screen) : 0;
                  const ots = on ? calc.ots(screen) : 0;
                  const clip = on ? calc.clipPrice(screen) : 0;
                  const cpt = on ? calc.cpt(screen) : 0;
                  const before = on ? calc.totalPrice(screen) : 0;
                  const after = on ? calc.discountPrice(screen) : 0;
                  const disc = on ? calc.getScreenDiscount(screen) : 0;
                  const city = screen.city_display || screen.city || '';
                  return (
                    <tr
                      key={screen.id}
                      className={`border-t border-gray-100 ${
                        on ? 'bg-white' : 'bg-gray-50/80 text-gray-400'
                      }`}
                    >
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          onClick={() => toggleScreen(screen.id)}
                          className={`relative h-5 w-9 rounded-full transition-colors ${
                            on ? 'bg-blue-600' : 'bg-gray-300'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                              on ? 'left-4' : 'left-0.5'
                            }`}
                          />
                        </button>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-gray-900">{screen.name}</div>
                        <div className="text-[11px] text-gray-500">{city}</div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {on ? formatInt(views) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {on ? formatInt(ots) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {on ? formatClip(clip) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {on ? formatMoney(cpt) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {on ? formatMoney(before) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {on ? `${disc}%` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium text-gray-900">
                        {on ? formatMoney(after) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Layout sidebar */}
        <aside className="w-full shrink-0 rounded-lg border border-gray-200 bg-white lg:w-[320px]">
          <div className="border-b border-gray-100 px-4 py-3">
            <h2 className="text-sm font-semibold">Išdėstymo informacija</h2>
          </div>
          <div className="space-y-4 px-4 py-4">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-gray-600">
                  Klipo trukmė (s):
                </label>
                <a
                  href="https://www.piksel.lt/klipai"
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-blue-600 hover:underline"
                >
                  Reikalavimai klipams
                </a>
              </div>
              <select
                value={clipDuration}
                onChange={(e) => setClipDuration(Number(e.target.value))}
                className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
              >
                {CLIP_DURATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d} sekundžių
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                Laikotarpis:
              </label>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                />
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                />
              </div>
            </div>

            <div>
              <div className="mb-2 flex gap-1">
                {CAMPAIGN_INTENSITY_LABELS.map((label, index) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => applyIntensity(label)}
                    className={`flex-1 rounded border px-1 py-1 text-xs font-medium ${
                      intensityIndex === index
                        ? 'border-blue-600 text-blue-700'
                        : 'border-gray-300 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[10px]">
                  <thead>
                    <tr>
                      <th className="p-0.5" />
                      {CAMPAIGN_GRID_DAY_LABELS.map((day, i) => (
                        <th
                          key={`${day}-${i}`}
                          className="p-0.5 text-center font-medium text-gray-500"
                        >
                          {day}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: CAMPAIGN_GRID_ROW_COUNT }, (_, row) => (
                      <tr key={row}>
                        <th className="whitespace-nowrap pr-1 text-right font-normal text-gray-400">
                          {getCampaignGridHourLabel(row)}
                        </th>
                        {Array.from({ length: CAMPAIGN_GRID_COL_COUNT }, (_, col) => {
                          const index = col * CAMPAIGN_GRID_ROW_COUNT + row;
                          const on = grid[index] === 1;
                          return (
                            <td key={col} className="p-0.5">
                              <button
                                type="button"
                                onClick={() => toggleGridCell(col, row)}
                                className={`flex h-5 w-full items-center justify-center rounded-sm border text-[9px] ${
                                  on
                                    ? 'border-green-600 bg-green-50 text-green-700'
                                    : 'border-gray-200 bg-gray-50 text-transparent'
                                }`}
                                title={`${CAMPAIGN_GRID_DAY_LABELS[col]} ${getCampaignGridHourLabel(row)}`}
                              >
                                {on ? '✓' : '·'}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-center text-[11px] text-gray-500">
                {viewsPerHour} parodymų valandoje
              </p>
            </div>
          </div>
        </aside>
      </div>

      <footer className="sticky bottom-0 border-t border-gray-200 bg-white px-4 py-3 text-sm lg:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4 text-gray-600">
            <span>
              Ekranai: <strong className="text-gray-900">{selectedIds.size}</strong>
            </span>
            <span>
              Apimties Nuolaida:{' '}
              <strong className="text-gray-900">{totals.amountDiscount}%</strong>
            </span>
            <span>
              Laikotarpio Nuolaida:{' '}
              <strong className="text-gray-900">{totals.periodDiscount}%</strong>
            </span>
          </div>
          <div className="text-base font-semibold text-gray-900">
            Viso: {formatMoney(totals.total)} €
          </div>
        </div>
      </footer>
    </div>
  );
}
