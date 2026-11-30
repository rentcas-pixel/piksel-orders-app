'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { EditOrderModal } from '@/components/EditOrderModal';
import { AgencyApprovalToast } from '@/components/AgencyApprovalToast';
import { InvoiceModal } from '@/components/InvoiceModal';
import { OrdersTable } from '@/components/OrdersTable';
import { PortalFiltersBar } from '@/components/PortalFiltersBar';
import { AgencySelect } from '@/components/AgencySelect';
import { useDebounce, useDebouncedSearchQuery } from '@/hooks/useDebounce';
import { CANONICAL_AGENCY_OPTIONS } from '@/lib/agency-names';
import { InvoiceService } from '@/lib/invoice-service';
import { isHubImportedOrder } from '@/lib/hub-play-import';
import { isPlayNativeOrderId, syncPlayOrderInvoiceIssuedFlag } from '@/lib/play-invoice';
import { modalBtnPrimary, modalBtnSecondary } from '@/lib/portal-ui';
import type { OrdersListFilters } from '@/lib/orders-filters';
import {
  createTestOrderDraft,
  getTestOrder,
  getTestOrderActivityMap,
  listTestOrders,
  subscribeTestOrders,
  syncTestOrdersFromCloud,
  upsertTestOrder,
  type TestOrder,
} from '@/lib/test-orders';
import type { Invoice, Order } from '@/types';

type BuyerKind = 'agency' | 'client';

/** Kas kiek tikrinti debesį dėl kitų žmonių pakeitimų (tik pasikeitus siunčiamas sąrašas). */
const ORDERS_POLL_MS = 15_000;

const EMPTY_FILTERS: OrdersListFilters = {
  status: '',
  month: '',
  year: '',
  dateFrom: '',
  dateTo: '',
  client: '',
  agency: '',
  media_received: '',
  invoice_sent: '',
};

function orderFieldIsFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
  return Boolean(el.closest('[role="dialog"]'));
}

function sameOpenOrder(prev: TestOrder, next: TestOrder): boolean {
  return (
    next.updated === prev.updated &&
    next.client === prev.client &&
    next.agency === prev.agency &&
    next.from === prev.from &&
    next.to === prev.to &&
    next.final_price === prev.final_price &&
    Number(next.details?.total || 0) === Number(prev.details?.total || 0) &&
    next.approved === prev.approved &&
    next.media_received === prev.media_received &&
    next.viaduct === prev.viaduct &&
    next.intensity === prev.intensity &&
    next.invoice_issued === prev.invoice_issued &&
    next.invoice_sent === prev.invoice_sent &&
    (next.screens || []).join() === (prev.screens || []).join() &&
    JSON.stringify(next.grid || null) === JSON.stringify(prev.grid || null) &&
    String(next.details?.planChangedAt || '') === String(prev.details?.planChangedAt || '') &&
    String(next.details?.live?.publishedAt || '') === String(prev.details?.live?.publishedAt || '') &&
    String(next.details?.live?.status || '') === String(prev.details?.live?.status || '')
  );
}

/** Play užsakymai — buvę test orderiai. Hub PocketBase čia neskaitomas. */
export function PlayOrdersPanel() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [orders, setOrders] = useState<TestOrder[]>([]);
  const [editing, setEditing] = useState<TestOrder | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [client, setClient] = useState('');
  const [buyerKind, setBuyerKind] = useState<BuyerKind>('agency');
  const [agency, setAgency] = useState('');
  const [draftBarter, setDraftBarter] = useState(false);
  const [orderPlan, setOrderPlan] = useState<'screens' | 'viaducts'>('screens');
  const [barterOpen, setBarterOpen] = useState(false);
  const [agencyList, setAgencyList] = useState<readonly string[]>(CANONICAL_AGENCY_OPTIONS);
  const [invoicingOrder, setInvoicingOrder] = useState<Order | null>(null);
  const [invoicingInvoice, setInvoicingInvoice] = useState<Invoice | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState<OrdersListFilters>(EMPTY_FILTERS);

  const debouncedSearch = useDebouncedSearchQuery(searchQuery);
  const debouncedClient = useDebounce(filters.client, 400);
  const debouncedAgency = useDebounce(filters.agency, 400);
  const debouncedFilters = useMemo(
    () => ({ ...filters, client: debouncedClient, agency: debouncedAgency }),
    [filters, debouncedClient, debouncedAgency]
  );

  const refresh = useCallback(() => {
    setOrders(listTestOrders());
  }, []);

  const refreshEditing = useCallback(() => {
    setOrders(listTestOrders());
    const keepTyping = orderFieldIsFocused();
    setEditing((prev) => {
      if (!prev) return prev;
      const next = getTestOrder(prev.id);
      if (!next) return prev;
      if (sameOpenOrder(prev, next) || keepTyping) return prev;
      return next;
    });
  }, []);

  useEffect(() => {
    [
      '/skaiciuokle/styles.css?v=20260921-softg',
      '/skaiciuokle/plan-paint.js?v=20261022-zirmunai',
      '/skaiciuokle/app.js?v=20261028-katalogas',
      '/skaiciuokle/screen-catalog.js?v=20261102-nauji',
    ].forEach((href) => {
      if (document.querySelector(`link[rel="prefetch"][href="${href}"]`)) return;
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.href = href;
      document.head.appendChild(link);
    });
    let cancel = false;
    void syncTestOrdersFromCloud().finally(() => {
      if (cancel) return;
      refresh();
      const openId = searchParams.get('open');
      if (openId) {
        const order = getTestOrder(openId);
        if (order) setEditing(order);
        window.history.replaceState({}, '', '/');
      }
    });
    return () => {
      cancel = true;
    };
  }, [refresh, searchParams]);

  useEffect(
    () => subscribeTestOrders(() => refreshEditing(), { hydrateFromCampaigns: false }),
    [refreshEditing]
  );

  useEffect(() => {
    let cancel = false;
    let inflight = false;
    const pull = () => {
      if (cancel || inflight || document.visibilityState === 'hidden') return;
      inflight = true;
      void syncTestOrdersFromCloud({ onlyIfChanged: true }).finally(() => {
        inflight = false;
        if (!cancel) refreshEditing();
      });
    };
    // Buvo 3 s su pilnu sąrašu — tai ir suvalgė Supabase egress kvotą.
    const timer = window.setInterval(pull, ORDERS_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') pull();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancel = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshEditing]);

  useEffect(() => {
    let cancel = false;
    void fetch('/api/play-agencies', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((names: unknown) => {
        if (cancel || !Array.isArray(names) || !names.length) return;
        setAgencyList(names.map((name) => String(name)).filter(Boolean));
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, []);

  const activityMap = useMemo(() => getTestOrderActivityMap(orders), [orders]);

  const agencyOptions = agencyList;

  const handleLocalInvoiceToggle = useCallback(
    (order: Order, field: 'invoice_issued' | 'invoice_sent', value: boolean) => {
      const fresh = getTestOrder(order.id) || (order as TestOrder);
      upsertTestOrder({
        ...fresh,
        [field]: value,
      });
      refresh();
    },
    [refresh]
  );

  const handleOrderUpdated = useCallback(
    (order: Order) => {
      refresh();
      const fresh = getTestOrder(order.id);
      if (fresh) setEditing(fresh);
    },
    [refresh]
  );

  const handleGenerateInvoice = async (order: Order) => {
    if (!isPlayNativeOrderId(order.id) || isHubImportedOrder(order)) return;
    const existing = await InvoiceService.resolveExistingOrderInvoice(order, {
      billingMonth: filters.month,
      billingYear: filters.year,
    });
    setInvoicingInvoice(existing);
    setInvoicingOrder(order);
  };

  const handleInvoiceSaved = () => {
    const orderId = invoicingOrder?.id;
    if (!orderId) return;
    void syncPlayOrderInvoiceIssuedFlag(orderId).finally(refresh);
  };

  const resetCreateForm = () => {
    setClient('');
    setBuyerKind('agency');
    setAgency('');
    setDraftBarter(false);
    setOrderPlan('screens');
    setBarterOpen(false);
  };

  const handleCreateContinue = () => {
    const name = client.trim();
    const agencyName = agency.trim();
    if (!name) return alert('Įrašykite pavadinimą');
    if (!agencyName) {
      return alert(buyerKind === 'agency' ? 'Pasirinkite agentūrą' : 'Įrašykite klientą');
    }
    const draft = createTestOrderDraft({
      client: name,
      agency: agencyName,
      barter: draftBarter,
      viaduct: orderPlan === 'viaducts',
    });
    setCreateOpen(false);
    resetCreateForm();
    router.push(`/skaiciuokle/index.html?testOrderId=${encodeURIComponent(draft.id)}#calculator`);
  };

  return (
    <>
      <div className="mb-4 flex justify-end">
        <button type="button" className={modalBtnPrimary} onClick={() => setCreateOpen(true)}>
          Sukurti
        </button>
      </div>
      <div className="mb-4">
        <PortalFiltersBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          filters={filters}
          onFiltersChange={setFilters}
          showMonthYear
          showDateRange
          showSearch={false}
        />
      </div>
      <OrdersTable
        searchQuery={debouncedSearch}
        searchInput={searchQuery}
        onSearchInputChange={setSearchQuery}
        filters={debouncedFilters}
        portalStyle
        toolbarTitle="Užsakymai"
        localOrders={orders}
        localActivityMap={activityMap}
        onLocalInvoiceToggle={handleLocalInvoiceToggle}
        onGenerateInvoice={(order) => void handleGenerateInvoice(order)}
        onEditOrder={(order) => setEditing(order as TestOrder)}
      />
      <AgencyApprovalToast
        orders={orders}
        onOpen={(orderId) => {
          const order = getTestOrder(orderId);
          if (order) setEditing(order);
        }}
      />

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800"
            onSubmit={(e) => {
              e.preventDefault();
              handleCreateContinue();
            }}
          >
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Naujas užsakymas</h2>
              <button
                type="button"
                aria-expanded={barterOpen}
                aria-label={barterOpen ? 'Sutraukti barterį' : 'Išskleisti barterį'}
                onClick={() => setBarterOpen((open) => !open)}
                className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-white"
              >
                <svg
                  className={`h-4 w-4 transition-transform ${barterOpen ? 'rotate-90' : ''}`}
                  viewBox="0 0 20 20"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="m7.5 5 5 5-5 5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
            {barterOpen ? (
              <label className="mt-3.5 flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-white">
                <input
                  type="checkbox"
                  checked={draftBarter}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setDraftBarter(checked);
                    if (checked) setOrderPlan('screens');
                  }}
                  className="h-4 w-4"
                />
                Barteris
              </label>
            ) : null}
            <div className="mt-4 space-y-3">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                Pavadinimas
                <input
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
                  value={client}
                  onChange={(e) => setClient(e.target.value)}
                  placeholder="Pvz. Vasaros kampanija"
                  autoFocus
                />
              </label>
              <fieldset>
                <legend className="text-sm font-medium text-gray-700 dark:text-gray-300">Planas</legend>
                <div
                  className="mt-2 inline-flex gap-1 rounded-[10px] border border-[#e4e9f0] bg-[#f7f9fc] p-1"
                  role="tablist"
                  aria-label="Planas"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={orderPlan === 'screens'}
                    className={`min-h-9 rounded-lg px-4 text-sm font-semibold ${
                      orderPlan === 'screens'
                        ? 'bg-white text-[#172033] shadow-[0_1px_3px_rgba(16,24,40,0.08)]'
                        : 'text-[#5b677a]'
                    }`}
                    onClick={() => setOrderPlan('screens')}
                  >
                    Ekranai
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={orderPlan === 'viaducts'}
                    disabled={draftBarter}
                    className={`min-h-9 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
                      orderPlan === 'viaducts'
                        ? 'bg-white text-[#172033] shadow-[0_1px_3px_rgba(16,24,40,0.08)]'
                        : 'text-[#5b677a]'
                    }`}
                    onClick={() => setOrderPlan('viaducts')}
                  >
                    Viadukai
                  </button>
                </div>
              </fieldset>
              <fieldset>
                <legend className="text-sm font-medium text-gray-700 dark:text-gray-300">Tipas</legend>
                <div className="mt-2 flex gap-4 text-sm text-gray-700 dark:text-gray-300">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="radio"
                      name="buyerKind"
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
                      name="buyerKind"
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
                  <span className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Agentūra
                  </span>
                  <AgencySelect
                    className="mt-1"
                    value={agency}
                    options={agencyOptions}
                    onChange={setAgency}
                    required
                  />
                </div>
              ) : (
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Klientas
                  <input
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
                    value={agency}
                    onChange={(e) => setAgency(e.target.value)}
                    placeholder="Pvz. RIMI"
                    required
                  />
                </label>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={modalBtnSecondary}
                onClick={() => {
                  setCreateOpen(false);
                  resetCreateForm();
                }}
              >
                Atšaukti
              </button>
              <button type="submit" className={modalBtnPrimary}>
                Išsaugoti ir tęsti
              </button>
            </div>
          </form>
        </div>
      )}

      <EditOrderModal
        order={editing}
        isOpen={!!editing}
        onClose={() => setEditing(null)}
        onOrderUpdated={handleOrderUpdated}
        onGenerateInvoice={(order) => void handleGenerateInvoice(order)}
        billingMonth={filters.month}
        billingYear={filters.year}
      />

      <InvoiceModal
        order={invoicingOrder}
        initialInvoice={invoicingInvoice}
        isOpen={!!invoicingOrder}
        onClose={() => {
          setInvoicingOrder(null);
          setInvoicingInvoice(null);
        }}
        onSaved={handleInvoiceSaved}
        billingMonth={filters.month}
        billingYear={filters.year}
      />
    </>
  );
}
