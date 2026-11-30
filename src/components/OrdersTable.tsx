'use client';

import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { ArrowDownTrayIcon, ChevronLeftIcon, ChevronRightIcon, DocumentTextIcon, PaperAirplaneIcon, PlusCircleIcon } from '@heroicons/react/24/outline';
import { ChatBubbleLeftEllipsisIcon } from '@heroicons/react/24/solid';
import { Order, OrderInvoiceStatus } from '@/types';
import { PocketBaseService } from '@/lib/pocketbase';
import { SupabaseService } from '@/lib/supabase-service';
import { format } from 'date-fns';
import { downloadExcel } from '@/lib/export-excel';
import type { TableTheme } from '@/lib/order-design-variants';
import { getTableTheme } from '@/lib/table-theme';
import { buildOrdersListFilter, resolveListMonthYear, isSplitAwareOrdersPeriodTab, type OrdersListFilters, type OrdersPeriodTab } from '@/lib/orders-filters';
import { fetchHubOrdersForPeriodTab } from '@/lib/hub-orders';
import { isMultiMonthOrder } from '@/lib/invoice-utils';
import { orderMatchesBillingPeriodFilter, orderHasNonContinuousBilling } from '@/lib/order-billing-periods';
import { BillingGapsIndicator } from '@/components/BillingGapsIndicator';
import { OrderSpecIndicator } from '@/components/OrderSpecIndicator';
import type { OrderBillingPeriod } from '@/types';
import {
  invoiceToggleRequiresBillingMonth,
  nextInvoiceStatusOnToggle,
  readInvoiceStatusField,
  resolveBillingContext,
} from '@/lib/invoice-month-status';
import { StatusIconButton } from '@/components/StatusIconButton';
import {
  portalExportBtnClass,
  portalStickyThBgClass,
  portalStickyThClass,
  portalStickyTheadClass,
  portalTableScrollClass,
  portalToolbarClass,
} from '@/lib/portal-ui';
import { PortalSearchField } from '@/components/PortalSearchField';
import { getOrderLiveState } from '@/lib/order-live';
import {
  operatorMediaFlag,
  playOrderSkipsLiveAlert,
  shouldAlertApprovedMediaWithoutLive,
} from '@/lib/play-operator-flags';
import { LiveNotPressedAlertMark } from '@/components/LiveNotPressedAlertMark';
import { OrderNumber } from '@/components/OrderNumber';
import { isViaductOrder } from '@/lib/viaduct-order';
import { agencyPlanApproval, isAgencyCreatedOrder } from '@/lib/agency-plan';
import {
  computeOrderPlanMediaCoverage,
  evaluateOrderClips,
  listOrderClips,
  loadScreenOwnerCatalog,
  orderUsesManualMediaMark,
  resolveMediaColumnDisplay,
  resolveOrderClipScreens,
  type PlanMediaCoverageSummary,
} from '@/lib/order-clips';
import { fetchAdminState, fetchMonitoring } from '@/lib/player-devices';
import {
  collectOrderScreenAlerts,
  isListMediaScreenAlert,
  type NamedScreenAlert,
} from '@/lib/screen-clip-alert';
import {
  daysUntilBroadcastStart,
  isPartnerConfirmAlertWindow,
  mediaStartAlertLabel,
  partnerClipConfirmClearsMediaAlert,
  shouldAlertMissingMedia,
} from '@/lib/partner-confirm-alert';
import { resolveOrderPrice } from '@/lib/order-price';
import { HubOriginMark } from '@/components/HubOriginMark';
import { isHubImportedOrder } from '@/lib/hub-play-import';
import { isPlayNativeOrderId } from '@/lib/play-invoice';
import { usePlaySandboxEnabled } from '@/hooks/usePlaySandboxEnabled';
import { useCollapsedColumns } from '@/hooks/useCollapsedColumns';
import { PlayCampaignsTable } from '@/components/PlayCampaignsTable';
import {
  buildPikselScreenIdSet,
  isOrderCampaignEnded,
  orderAppKeys,
  orderHasPikselOwnedScreens,
  shouldAlertMissingAppUpload,
  type AppScreenUploadStatus,
} from '@/lib/app-piksel-match';

const PORTAL_COLUMNS: { id: string; label: string }[] = [
  { id: 'client', label: 'Klientas' },
  { id: 'agency', label: 'Agentūra' },
  { id: 'invoice_id', label: 'Užsakymo Nr.' },
  { id: 'approved', label: 'Statusas' },
  { id: 'from', label: 'Data nuo' },
  { id: 'to', label: 'Data iki' },
  { id: 'media_received', label: 'Media' },
  { id: 'final_price', label: 'Kaina' },
  { id: 'invoice_issued', label: 'Sąskaita' },
  { id: 'invoice_sent', label: 'Išsiųsta' },
];

const PORTAL_COLUMN_IDS = PORTAL_COLUMNS.map((column) => column.id);

function MissingMediaAlertMark() {
  return (
    <span className="shrink-0 text-red-600 animate-pulse" title="Media negauta, startas arti">
      ⚠️
    </span>
  );
}

function MissingMediaTitleAlert({
  title,
  orders,
  onOpenOrder,
}: {
  title: string;
  orders: Order[];
  onOpenOrder: (order: Order) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (orders.length === 0) return null;
  const shown = orders.slice(0, 8);
  const rest = orders.length - shown.length;

  return (
    <div className="relative min-w-0 flex-1" ref={rootRef}>
      <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
        <span>{title}</span>
        <span className="relative inline-flex">
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Media negauta, ${orders.length}. ${open ? 'Slėpti sąrašą' : 'Rodyti sąrašą'}`}
            onClick={() => setOpen((value) => !value)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:bg-gray-800 dark:text-red-200 dark:hover:bg-red-950/40"
          >
            Media negauta · {orders.length}
          </button>
          {open && (
            <div
              role="alert"
              className="absolute left-0 top-full z-30 mt-2 w-[min(28rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-gray-200 bg-white text-sm shadow-lg dark:border-gray-700 dark:bg-gray-800"
            >
              <div className="max-h-64 overflow-auto">
                <table className="w-full border-collapse text-left">
                  <tbody>
                    {shown.map((order, index) => {
                      const last = index === shown.length - 1 && rest === 0;
                      const cellBorder = last
                        ? 'border-gray-200 dark:border-gray-700'
                        : 'border-b border-gray-200 dark:border-gray-700';
                      return (
                        <tr
                          key={order.id}
                          onClick={() => {
                            setOpen(false);
                            onOpenOrder(order);
                          }}
                          className="cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-950/30"
                        >
                          <td
                            className={`border-r px-3 py-2 font-medium text-gray-900 dark:text-white ${cellBorder}`}
                          >
                            {order.client || '—'}
                          </td>
                          <td
                            className={`whitespace-nowrap px-3 py-2 text-gray-500 dark:text-gray-400 ${cellBorder}`}
                          >
                            {mediaStartAlertLabel(order.from)}
                          </td>
                        </tr>
                      );
                    })}
                    {rest > 0 && (
                      <tr>
                        <td
                          colSpan={2}
                          className="px-3 py-2 text-gray-500 dark:text-gray-400"
                        >
                          ir dar {rest}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </span>
      </h2>
    </div>
  );
}

interface OrdersTableProps {
  searchQuery: string;
  searchInput?: string;
  onSearchInputChange?: (query: string) => void;
  filters: OrdersListFilters;
  onEditOrder: (order: Order) => void;
  onGenerateInvoice?: (order: Order) => void;
  variant?: TableTheme;
  portalStyle?: boolean;
  periodTab?: OrdersPeriodTab;
  /** When set, skip PocketBase/Supabase and render these rows with the same portal UI. */
  localOrders?: Order[];
  /** Persist invoice icon toggles for local/sandbox orders (e.g. test-orders localStorage). */
  onLocalInvoiceToggle?: (
    order: Order,
    field: 'invoice_issued' | 'invoice_sent',
    value: boolean
  ) => void;
  /** Optional chat-bubble indicators keyed by order id (local/demo). */
  localActivityMap?: Record<string, boolean>;
  toolbarTitle?: string;
  /** Play operator table — status flags, no invoices. */
  operatorStyle?: boolean;
}

function orderClipScanKey(order: Order): string {
  const live = order.details?.live;
  const plan = order.details?.plan;
  const rows = plan?.screenRows || [];
  const names = rows.length
    ? rows.map((row) => `${row.name}|${row.resolution || ''}|${row.type || ''}`).join(',')
    : (plan?.screenNames || []).join(',');
  const coverage = order.details?.mediaCoverage;
  return [
    order.id,
    live?.status || '',
    (live?.screenNames || []).join(','),
    names,
    coverage?.unit || '',
    coverage?.ok ?? '',
    coverage?.total ?? '',
    order.approved ? '1' : '0',
  ].join(':');
}

export function OrdersTable({
  searchQuery,
  searchInput,
  onSearchInputChange,
  filters,
  onEditOrder,
  onGenerateInvoice,
  variant = 'default',
  portalStyle = false,
  periodTab = 'all',
  localOrders,
  onLocalInvoiceToggle,
  localActivityMap,
  toolbarTitle = 'Kampanijos',
  operatorStyle = false,
}: OrdersTableProps) {
  const isLocalMode = localOrders != null;
  const t = getTableTheme(variant);
  const { isCollapsed, toggle: toggleColumn, reset: resetColumns } = useCollapsedColumns('orders-portal-columns');
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [sortField, setSortField] = useState<string>('updated');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [exporting, setExporting] = useState(false);
  const [invoiceStatuses, setInvoiceStatuses] = useState<Record<string, OrderInvoiceStatus>>({});
  const [orderActivityMap, setOrderActivityMap] = useState<Record<string, boolean>>({});
  const [billingPeriodsMap, setBillingPeriodsMap] = useState<Record<string, OrderBillingPeriod[]>>({});
  const [mediaCoverageMap, setMediaCoverageMap] = useState<
    Record<string, Pick<PlanMediaCoverageSummary, 'ok' | 'total'>>
  >({});
  const [screenAlertMap, setScreenAlertMap] = useState<Record<string, NamedScreenAlert[]>>(
    {}
  );
  const [partnerConfirmAlerts, setPartnerConfirmAlerts] = useState<
    Record<string, string[]>
  >({});
  const [partnerClipsConfirmed, setPartnerClipsConfirmed] = useState<
    Record<string, true>
  >({});
  const playSandbox = usePlaySandboxEnabled();
  const [appCampaignKeys, setAppCampaignKeys] = useState<Set<string> | null>(null);
  const [appCampaignReady, setAppCampaignReady] = useState(false);
  const [pikselScreenIds, setPikselScreenIds] = useState<Set<string> | null>(null);
  const [ownerCatalog, setOwnerCatalog] = useState<Array<{ id?: string; owner?: string }> | null>(
    null
  );

  useEffect(() => {
    if (!playSandbox) return;
    let cancelled = false;
    void loadScreenOwnerCatalog()
      .then((rows) => {
        if (!cancelled && rows.length > 0) setOwnerCatalog(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [playSandbox]);

  useEffect(() => {
    if (isLocalMode) {
      setAppCampaignKeys(new Set());
      setAppCampaignReady(true);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/app-campaigns/status');
        const body = (await res.json()) as { ok?: boolean; keys?: string[]; error?: string };
        if (cancelled) return;
        setAppCampaignKeys(new Set(body.keys || []));
        setAppCampaignReady(body.ok === true);
      } catch {
        if (!cancelled) {
          setAppCampaignKeys(new Set());
          setAppCampaignReady(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLocalMode]);

  useEffect(() => {
    if (isLocalMode) {
      setPikselScreenIds(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const [screens, partners] = await Promise.all([
          PocketBaseService.getAllScreens(),
          PocketBaseService.getPartners(),
        ]);
        if (cancelled) return;
        if (screens.length === 0 || partners.length === 0) return;
        setPikselScreenIds(buildPikselScreenIdSet(screens, partners));
      } catch {
        if (!cancelled) setPikselScreenIds(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLocalMode]);

  const appUploadStatus = (order: Order): AppScreenUploadStatus => {
    if (!order.approved || isOrderCampaignEnded(order)) return 'not_applicable';
    const hasPlanScreens = Boolean(
      order.details?.plan?.screenRows?.length || order.details?.plan?.screenNames?.length
    );
    if (
      (pikselScreenIds || hasPlanScreens) &&
      !orderHasPikselOwnedScreens(order, pikselScreenIds)
    ) {
      return 'not_applicable';
    }
    if (!appCampaignReady || !appCampaignKeys) return 'unknown';
    const keys = orderAppKeys({ invoice_id: order.invoice_id });
    if (keys.length === 0) return 'missing';
    return keys.some((key) => appCampaignKeys.has(key)) ? 'uploaded' : 'missing';
  };

  const partnerClipCoversMedia = (order: Order): boolean =>
    partnerClipConfirmClearsMediaAlert({
      clipsConfirmed: Boolean(partnerClipsConfirmed[order.id]),
      hasPikselScreens:
        playSandbox && ownerCatalog
          ? !partnerOnlyOrder(order)
          : orderHasPikselOwnedScreens(order, pikselScreenIds),
    });

  /** Tik partnerių ekranai: klipų patys nekeliam – media žymima ranka arba partnerių patvirtinimu. */
  const partnerOnlyOrder = (order: Order): boolean => {
    if (!playSandbox) return false;
    if (ownerCatalog) {
      return orderUsesManualMediaMark(
        order.screens || [],
        order.details?.plan?.screenRows || [],
        ownerCatalog
      );
    }
    return (
      !!pikselScreenIds &&
      (order.screens || []).length > 0 &&
      !orderHasPikselOwnedScreens(order, pikselScreenIds)
    );
  };

  const mediaColumnDisplay = (order: Order) => {
    if (playSandbox && isOrderCampaignEnded(order)) return { kind: 'complete' as const };
    if (partnerOnlyOrder(order)) {
      if (!order.approved) return { kind: 'pending' as const };
      return order.media_received || partnerClipCoversMedia(order)
        ? { kind: 'complete' as const }
        : { kind: 'empty' as const };
    }
    const display = resolveMediaColumnDisplay(order, mediaCoverageMap[order.id] ?? null);
    if (display.kind !== 'complete' && partnerClipCoversMedia(order)) {
      return { kind: 'complete' as const };
    }
    return display;
  };

  const mediaIsMissing = (order: Order): boolean => {
    if (!order.approved) return false;
    if (playSandbox && isOrderCampaignEnded(order)) return false;
    if (portalStyle) {
      return mediaColumnDisplay(order).kind === 'empty';
    }
    if (partnerClipCoversMedia(order)) return false;
    return !order.media_received;
  };

  const shouldShowMediaAlert = (order: Order): boolean =>
    shouldAlertMissingMedia({
      mediaMissing: mediaIsMissing(order),
      from: order.from,
    });

  const shouldShowLiveNotPressedAlert = (order: Order): boolean => {
    if (!playSandbox || isOrderCampaignEnded(order)) return false;
    // Tik partnerių ekranai – „Siųsti į ekranus“ nėra ką spausti.
    if (playOrderSkipsLiveAlert(order) || partnerOnlyOrder(order)) return false;
    return shouldAlertApprovedMediaWithoutLive({
      approved: !!order.approved,
      live: getOrderLiveState(order).status === 'live',
      media: operatorMediaFlag(order, mediaCoverageMap[order.id] ?? null),
    });
  };

  const shouldShowAppUploadAlert = (order: Order): boolean => {
    if (isLocalMode) {
      return (screenAlertMap[order.id] || []).some((item) =>
        isListMediaScreenAlert(item.alert)
      );
    }
    return shouldAlertMissingAppUpload(order, appUploadStatus(order));
  };

  const mediaBadgeWithAppAlert = (order: Order, badge: ReactNode) => {
    if (!shouldShowAppUploadAlert(order)) return badge;
    const localAlerts = isLocalMode
      ? (screenAlertMap[order.id] || []).filter((item) =>
          isListMediaScreenAlert(item.alert)
        )
      : [];
    const title = localAlerts.length
      ? localAlerts.map((item) => `${item.name}: ${item.alert.label}`).join('\n')
      : 'Neįkelta į ekranus (app.piksel.lt)';
    return (
      <span className="inline-flex items-center gap-1">
        {badge}
        <span className="shrink-0 text-red-600 animate-pulse" title={title}>
          ⚠️
        </span>
      </span>
    );
  };

  const billingContext = useMemo(
    () => resolveBillingContext(filters.month, filters.year),
    [filters.month, filters.year]
  );

  const getInvoiceStatus = useCallback(
    (orderId: string) => invoiceStatuses[orderId] ?? null,
    [invoiceStatuses]
  );

  const getInvoiceIssued = useCallback(
    (order: Order) => readInvoiceStatusField(order, getInvoiceStatus(order.id), 'invoice_issued'),
    [getInvoiceStatus]
  );

  const getInvoiceSent = useCallback(
    (order: Order) => readInvoiceStatusField(order, getInvoiceStatus(order.id), 'invoice_sent'),
    [getInvoiceStatus]
  );

  const invoiceStatusToggleDisabled = useCallback(
    (order: Order) => invoiceToggleRequiresBillingMonth(order, billingContext),
    [billingContext]
  );

  const hasOrderCommentOrScreenshot = useCallback(
    (orderId: string) => orderActivityMap[orderId] ?? false,
    [orderActivityMap]
  );

  const hasNonContinuousBilling = useCallback(
    (order: Order) => orderHasNonContinuousBilling(order, billingPeriodsMap[order.id]),
    [billingPeriodsMap]
  );

  const handleToggleInvoiceStatus = async (
    order: Order,
    field: 'invoice_issued' | 'invoice_sent',
    value: boolean
  ) => {
    const previousStatus = invoiceStatuses[order.id];
    const currentIssued = readInvoiceStatusField(order, previousStatus, 'invoice_issued');
    const currentSent = readInvoiceStatusField(order, previousStatus, 'invoice_sent');

    if (isLocalMode) {
      const optimisticStatus: OrderInvoiceStatus = {
        order_id: order.id,
        invoice_issued: currentIssued,
        invoice_sent: currentSent,
        updated_at: new Date().toISOString(),
        [field]: value,
      };
      setInvoiceStatuses((prev) => ({
        ...prev,
        [order.id]: optimisticStatus,
      }));
      onLocalInvoiceToggle?.(order, field, value);
      return;
    }

    if (isMultiMonthOrder(order) && billingContext) {
      if (invoiceToggleRequiresBillingMonth(order, billingContext)) {
        return;
      }

      const nextStatus = nextInvoiceStatusOnToggle(
        { invoice_issued: currentIssued, invoice_sent: currentSent },
        field,
        value
      );
      const optimisticStatus: OrderInvoiceStatus = {
        order_id: order.id,
        invoice_issued: nextStatus.invoice_issued,
        invoice_sent: nextStatus.invoice_sent,
        updated_at: new Date().toISOString(),
      };
      setInvoiceStatuses((prev) => ({
        ...prev,
        [order.id]: optimisticStatus,
      }));
      try {
        await SupabaseService.persistInvoiceStatusToggle(order, billingContext, nextStatus);
      } catch (error) {
        console.error('Error updating month invoice flags:', error);
        setInvoiceStatuses((prev) => {
          const next = { ...prev };
          if (previousStatus) next[order.id] = previousStatus;
          else delete next[order.id];
          return next;
        });
      }
      return;
    }

    const optimisticStatus: OrderInvoiceStatus = {
      order_id: order.id,
      invoice_issued: currentIssued,
      invoice_sent: currentSent,
      updated_at: new Date().toISOString(),
      [field]: value,
    };

    setInvoiceStatuses(prev => ({
      ...prev,
      [order.id]: optimisticStatus,
    }));

    try {
      const savedStatus = await SupabaseService.upsertInvoiceStatus(order.id, {
        invoice_issued: optimisticStatus.invoice_issued,
        invoice_sent: optimisticStatus.invoice_sent,
      });
      setInvoiceStatuses(prev => ({
        ...prev,
        [order.id]: savedStatus,
      }));
    } catch (error) {
      console.error('Error updating invoice status:', error);
      setInvoiceStatuses(prev => {
        const next = { ...prev };
        if (previousStatus) {
          next[order.id] = previousStatus;
        } else {
          delete next[order.id];
        }
        return next;
      });
    }
  };



  const getMockOrders = (): Order[] => [
    {
      id: '1',
      client: 'Ansamblis LIETUVA',
      agency: 'PUBLICIS GROUPE',
      invoice_id: '3481',
      approved: true,
      viaduct: false,
      from: '2025-08-25',
      to: '2025-09-07',
      media_received: true,
      final_price: 1150.64,
      invoice_sent: false,
      updated: '2025-08-22T13:37:44Z'
    },
    {
      id: '2',
      client: 'Perlas momentinės 08 25-08 31',
      agency: 'Open',
      invoice_id: '3545',
      approved: true,
      viaduct: false,
      from: '2025-08-25',
      to: '2025-08-31',
      media_received: true,
      final_price: 5618.25,
      invoice_sent: false,
      updated: '2025-08-22T13:34:37Z'
    },
    {
      id: '3',
      client: 'CCC back to school',
      agency: 'OMG',
      invoice_id: '3546',
      approved: false,
      viaduct: true,
      from: '2025-09-08',
      to: '2025-09-14',
      media_received: false,
      final_price: 282.33,
      invoice_sent: false,
      updated: '2025-08-22T13:23:39Z'
    },
    {
      id: '4',
      client: 'Maxima',
      agency: 'DDB',
      invoice_id: '3547',
      approved: true,
      viaduct: false,
      from: '2025-09-01',
      to: '2025-09-15',
      media_received: true,
      final_price: 1250.00,
      invoice_sent: true,
      updated: '2025-08-22T14:00:00Z'
    },
    {
      id: '5',
      client: 'Lidl',
      agency: 'McCann',
      invoice_id: '3548',
      approved: false,
      viaduct: true,
      from: '2025-09-10',
      to: '2025-09-20',
      media_received: false,
      final_price: 890.50,
      invoice_sent: false,
      updated: '2025-08-22T14:30:00Z'
    }
  ];

  const filterMockOrders = useCallback((orders: Order[]): Order[] => {
    let filtered = [...orders];
    
    // Search query filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(order => 
        order.client.toLowerCase().includes(query) ||
        order.agency.toLowerCase().includes(query) ||
        order.invoice_id.toLowerCase().includes(query)
      );
    }
    
    // Status filter
    if (filters.status) {
      if (filters.status === 'taip') {
        filtered = filtered.filter(order => order.approved === true);
      } else if (filters.status === 'ne') {
        filtered = filtered.filter(order => order.approved === false);
      } else if (filters.status === 'live') {
        filtered = filtered.filter(
          (order) => getOrderLiveState(order).status === 'live'
        );
      }
    }
    
    // Client filter
    if (filters.client) {
      filtered = filtered.filter(order => 
        order.client.toLowerCase().includes(filters.client.toLowerCase())
      );
    }
    
    // Agency filter
    if (filters.agency) {
      filtered = filtered.filter(order => 
        order.agency.toLowerCase().includes(filters.agency.toLowerCase())
      );
    }

    // Media received filter
    if (filters.media_received) {
      const received = (order: Order) =>
        order.media_received || (playSandbox && isOrderCampaignEnded(order));
      if (filters.media_received === 'true') {
        filtered = filtered.filter((order) => received(order));
      } else if (filters.media_received === 'false') {
        filtered = filtered.filter((order) => !received(order));
      }
    }

    // Date range filter
    if (filters.dateFrom) {
      filtered = filtered.filter((order) => order.to >= filters.dateFrom);
    }
    if (filters.dateTo) {
      filtered = filtered.filter((order) => order.from <= filters.dateTo);
    }

    // Invoice issued filter (UI label: „Sąskaita“ — same as live hub)
    if (filters.invoice_sent) {
      if (filters.invoice_sent === 'true') {
        filtered = filtered.filter((order) => order.invoice_issued === true);
      } else if (filters.invoice_sent === 'false') {
        filtered = filtered.filter((order) => !order.invoice_issued);
      }
    }
    
    // Mėnuo ir metai. Pasirinktas nuo–iki juos pakeičia, kaip sąskaitose.
    const useCustomRange = Boolean(filters.dateFrom || filters.dateTo);
    const { month: resolvedMonth, year: resolvedYear } = resolveListMonthYear(
      filters.month,
      filters.year
    );
    if (!useCustomRange && resolvedYear) {
      filtered = filtered.filter((order) =>
        orderMatchesBillingPeriodFilter(order, resolvedMonth ?? '', resolvedYear)
      );
    }
    
    return filtered;
  }, [searchQuery, filters, playSandbox]);

  const sortOrders = useCallback((orders: Order[]): Order[] => {
    return [...orders].sort((a, b) => {
      let aValue: string | number | Date;
      let bValue: string | number | Date;
      
      switch (sortField) {
        case 'client':
        case 'agency':
        case 'invoice_id':
          aValue = (a[sortField as keyof Order] as string)?.toLowerCase() || '';
          bValue = (b[sortField as keyof Order] as string)?.toLowerCase() || '';
          break;
        case 'final_price':
          aValue = resolveOrderPrice(a);
          bValue = resolveOrderPrice(b);
          break;
        case 'from':
        case 'to':
        case 'updated':
          aValue = new Date(a[sortField as keyof Order] as string);
          bValue = new Date(b[sortField as keyof Order] as string);
          break;
        case 'approved':
          aValue = a.approved ? 1 : 0;
          bValue = b.approved ? 1 : 0;
          break;
        case 'media_received':
          aValue = a.media_received || (playSandbox && isOrderCampaignEnded(a)) ? 1 : 0;
          bValue = b.media_received || (playSandbox && isOrderCampaignEnded(b)) ? 1 : 0;
          break;
        case 'invoice_issued':
          aValue = a.invoice_issued ? 1 : 0;
          bValue = b.invoice_issued ? 1 : 0;
          break;
        case 'invoice_sent':
          aValue = a.invoice_sent ? 1 : 0;
          bValue = b.invoice_sent ? 1 : 0;
          break;
        default:
          aValue = a[sortField as keyof Order] as string;
          bValue = b[sortField as keyof Order] as string;
      }
      
      if (aValue < bValue) return sortDirection === 'asc' ? -1 : 1;
      if (aValue > bValue) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [sortField, sortDirection, playSandbox]);

  const hubFilterParams = useMemo(
    () => ({ searchQuery, filters, periodTab }),
    [searchQuery, filters, periodTab]
  );

  const buildFilterString = useCallback(() => {
    return buildOrdersListFilter({
      ...hubFilterParams,
      periodTab: portalStyle ? periodTab : undefined,
      widePeriodTab: portalStyle && isSplitAwareOrdersPeriodTab(periodTab),
    });
  }, [hubFilterParams, portalStyle]);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const getSortIcon = (field: string) => {
    if (sortField !== field) {
      return (
        <svg className="w-3 h-3 text-gray-300 dark:text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 9l4-4 4 4m0 6l-4 4-4-4" />
        </svg>
      );
    }
    
    if (sortDirection === 'asc') {
      return (
        <svg className="w-3 h-3 text-blue-500 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 9l4-4 4 4" />
        </svg>
      );
    }
    
    return (
      <svg className="w-3 h-3 text-blue-500 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 15l4 4 4-4" />
      </svg>
    );
  };

  const getStatusText = (approved: boolean) => {
    return approved ? 'Patvirtinta' : 'Nepatvirtinta';
  };

  const getStatusColor = (approved: boolean) => {
    if (approved) return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200';
    return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200';
  };

  const StatusPill = ({ approved }: { approved: boolean }) => {
    if (t.compact) {
      const dot = approved ? 'bg-emerald-500' : 'bg-rose-500';
      const bg = approved
        ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/10 dark:bg-emerald-950/40 dark:text-emerald-300'
        : 'bg-rose-50 text-rose-700 ring-rose-600/10 dark:bg-rose-950/40 dark:text-rose-300';
      return (
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${bg}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
          {getStatusText(approved)}
        </span>
      );
    }
    return (
      <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${getStatusColor(approved)}`}>
        {getStatusText(approved)}
      </span>
    );
  };

  const BoolPill = ({ value, yesLabel = 'Taip', noLabel = 'Ne' }: { value: boolean; yesLabel?: string; noLabel?: string }) => {
    if (t.compact) {
      const dot = value ? 'bg-emerald-500' : 'bg-gray-400';
      const bg = value
        ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/10 dark:bg-emerald-950/40 dark:text-emerald-300'
        : 'bg-gray-50 text-gray-600 ring-gray-500/10 dark:bg-gray-800 dark:text-gray-400';
      return (
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${bg}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
          {value ? yesLabel : noLabel}
        </span>
      );
    }
    return (
      <span
        className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${
          value
            ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
            : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
        }`}
      >
        {value ? yesLabel : noLabel}
      </span>
    );
  };

  const formatDate = (dateString: string) => {
    try {
      return format(new Date(dateString), 'yyyy-MM-dd');
    } catch {
      return dateString;
    }
  };

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat('lt-LT', {
      style: 'currency',
      currency: 'EUR'
    }).format(price);
  };

  const handleExportExcel = useCallback(async () => {
    setExporting(true);
    try {
      const { month: exportMonth, year: exportYear } = resolveListMonthYear(filters.month, filters.year);
      const monthName = exportMonth && exportYear
        ? `${['Sausis','Vasaris','Kovas','Balandis','Gegužė','Birželis','Liepa','Rugpjūtis','Rugsėjis','Spalis','Lapkritis','Gruodis'][parseInt(exportMonth, 10) - 1]}_${exportYear}`
        : 'visi';

      let invoiceFilteredItems: Order[];
      let statusMap: Record<string, OrderInvoiceStatus> = {};

      if (isLocalMode) {
        const source = localOrders ?? [];
        const filtered = filterMockOrders(source);
        const sorted = sortOrders(filtered);
        statusMap = Object.fromEntries(
          sorted.map((item) => [
            item.id,
            invoiceStatuses[item.id] ?? {
              order_id: item.id,
              invoice_issued: !!item.invoice_issued,
              invoice_sent: !!item.invoice_sent,
              updated_at: item.updated,
            },
          ])
        );
        invoiceFilteredItems = filters.invoice_sent
          ? sorted.filter((item) => {
              const issued = readInvoiceStatusField(item, statusMap[item.id], 'invoice_issued');
              return filters.invoice_sent === 'true' ? issued : !issued;
            })
          : sorted;
      } else {
        const filterString = buildFilterString();
        const serverSortField = sortField === 'invoice_issued' || sortField === 'invoice_sent' ? 'updated' : sortField;
        const result = await PocketBaseService.getOrders({
          page: 1,
          perPage: 500,
          sort: `${sortDirection === 'desc' ? '-' : ''}${serverSortField}`,
          filter: filterString,
        });
        const items = result.items || [];
        statusMap = await SupabaseService.getMonthInvoiceStatuses(items, billingContext);
        let periodsMap: Awaited<ReturnType<typeof SupabaseService.getOrderBillingPeriods>> = {};
        if (exportYear && items.length > 0) {
          periodsMap = await SupabaseService.getOrderBillingPeriods(items.map((item) => item.id));
        }
        let exportItems = items;
        if (exportYear) {
          exportItems = exportItems.filter((order) =>
            orderMatchesBillingPeriodFilter(
              order,
              exportMonth ?? '',
              exportYear,
              periodsMap[order.id]
            )
          );
        }
        invoiceFilteredItems = filters.invoice_sent
          ? exportItems.filter((item) => {
              const issued = readInvoiceStatusField(item, statusMap[item.id], 'invoice_issued');
              return filters.invoice_sent === 'true' ? issued : !issued;
            })
          : exportItems;
      }

      const data: unknown[][] = [
        ['Klientas', 'Agentūra', 'Užsakymo Nr.', 'Statusas', 'Data nuo', 'Data iki', 'Media', 'Kaina', 'Sąskaita', 'Išsiųsta'],
        ...invoiceFilteredItems.map((o) => {
          const media = mediaColumnDisplay(o);
          const mediaLabel =
            media.kind === 'pending'
              ? '—'
              : media.kind === 'partial'
                ? `${media.ok}/${media.total}`
                : media.kind === 'complete'
                  ? 'Taip'
                  : 'Ne';
          return [
            o.client,
            o.agency,
            String(o.invoice_id),
            o.approved ? 'Patvirtinta' : 'Nepatvirtinta',
            format(new Date(o.from), 'yyyy-MM-dd'),
            format(new Date(o.to), 'yyyy-MM-dd'),
            mediaLabel,
            resolveOrderPrice(o),
            readInvoiceStatusField(o, statusMap[o.id], 'invoice_issued') ? 'Taip' : 'Ne',
            readInvoiceStatusField(o, statusMap[o.id], 'invoice_sent') ? 'Taip' : 'Ne',
          ];
        }),
      ];
      downloadExcel(data, `Uzsakymai_${monthName}`);
    } catch {
      console.error('Export failed');
    } finally {
      setExporting(false);
    }
  }, [
    filters,
    sortField,
    sortDirection,
    buildFilterString,
    isLocalMode,
    localOrders,
    filterMockOrders,
    sortOrders,
    invoiceStatuses,
    billingContext,
    mediaCoverageMap,
  ]);

  // Reset pagination when search/filters/sort changes to avoid invalid states like "Page 2 of 1"
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchQuery,
    filters.status,
    filters.month,
    filters.year,
    filters.client,
    filters.agency,
    filters.media_received,
    filters.invoice_sent,
    sortField,
    sortDirection,
    periodTab,
  ]);

  useEffect(() => {
    const fetchOrders = async () => {
      if (isLocalMode) {
        const source = localOrders ?? [];
        const filtered = filterMockOrders(source);
        const sorted = sortOrders(filtered);
        const perPage = 20;
        const computedTotalItems = sorted.length;
        const computedTotalPages = Math.max(1, Math.ceil(computedTotalItems / perPage));
        const page = Math.min(currentPage, computedTotalPages);
        const offset = (page - 1) * perPage;
        const paginatedOrders = sorted.slice(offset, offset + perPage);

        const statusMap: Record<string, OrderInvoiceStatus> = {};
        for (const item of source) {
          statusMap[item.id] = {
            order_id: item.id,
            invoice_issued: !!item.invoice_issued,
            invoice_sent: !!item.invoice_sent,
            updated_at: item.updated,
          };
        }
        setInvoiceStatuses(statusMap);
        setOrderActivityMap(localActivityMap ?? {});
        setBillingPeriodsMap({});
        setOrders(paginatedOrders);
        setTotalItems(computedTotalItems);
        setTotalPages(computedTotalPages);
        if (currentPage > computedTotalPages) setCurrentPage(1);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const filterString = buildFilterString();
        const invoiceSort = sortField === 'invoice_issued' || sortField === 'invoice_sent';
        const invoiceFilterActive = Boolean(filters.invoice_sent);
        const { month: resolvedMonth, year: resolvedYear } = resolveListMonthYear(
          filters.month,
          filters.year
        );
        const billingPeriodFilterActive = Boolean(resolvedYear);
        const splitPeriodTabActive = portalStyle && isSplitAwareOrdersPeriodTab(periodTab);
        const needsExpandedFetch =
          invoiceFilterActive ||
          invoiceSort ||
          Boolean(resolvedMonth && resolvedYear) ||
          splitPeriodTabActive;
        const serverSortField = invoiceSort ? 'updated' : sortField;
        const sortString = `${sortDirection === 'desc' ? '-' : ''}${serverSortField}`;
        const getOrders = (opts: Parameters<typeof PocketBaseService.getOrders>[0]) =>
          PocketBaseService.getOrders(opts).then((page) => ({
            items: page.items ?? [],
            totalItems: page.totalItems ?? 0,
            totalPages: page.totalPages ?? 1,
          }));

        let fetchedOrders: Order[];
        let serverTotalPages = 1;
        let serverTotalItems = 0;

        if (splitPeriodTabActive) {
          const result = await fetchHubOrdersForPeriodTab({
            filterParams: hubFilterParams,
            page: needsExpandedFetch ? 1 : currentPage,
            perPage: needsExpandedFetch ? 500 : 20,
            sort: sortString,
            getOrders,
          });
          fetchedOrders = result.items;
          if (!needsExpandedFetch) {
            serverTotalPages = result.totalPages;
            serverTotalItems = result.totalItems;
          }
        } else {
          const result = await PocketBaseService.getOrders({
            page: needsExpandedFetch ? 1 : currentPage,
            perPage: needsExpandedFetch ? 500 : 20,
            sort: sortString,
            filter: filterString,
          });
          fetchedOrders = result.items || [];
          if (!needsExpandedFetch) {
            serverTotalPages = result.totalPages;
            serverTotalItems = result.totalItems;
          }
        }
        const statusMap = await SupabaseService.getMonthInvoiceStatuses(fetchedOrders, billingContext);
        setInvoiceStatuses(statusMap);
        const activityMap = await SupabaseService.getOrderCommentOrScreenshotMap(fetchedOrders.map(item => item.id));
        setOrderActivityMap(activityMap);

        let periodsMap: Awaited<ReturnType<typeof SupabaseService.getOrderBillingPeriods>> = {};
        if (fetchedOrders.length > 0) {
          periodsMap = await SupabaseService.getOrderBillingPeriods(
            fetchedOrders.map((item) => item.id)
          );
        }
        setBillingPeriodsMap(periodsMap);

        let processedOrders = fetchedOrders;
        if (billingPeriodFilterActive) {
          processedOrders = processedOrders.filter((order) =>
            orderMatchesBillingPeriodFilter(
              order,
              resolvedMonth ?? '',
              resolvedYear!,
              periodsMap[order.id]
            )
          );
        }
        if (invoiceFilterActive) {
          processedOrders = processedOrders.filter(item => {
            const isIssued = readInvoiceStatusField(item, statusMap[item.id], 'invoice_issued');
            return filters.invoice_sent === 'true' ? isIssued : !isIssued;
          });
        }

        if (invoiceSort) {
          const invoiceSortField = sortField as 'invoice_issued' | 'invoice_sent';
          processedOrders = [...processedOrders].sort((a, b) => {
            const aValue = readInvoiceStatusField(a, statusMap[a.id], invoiceSortField) ? 1 : 0;
            const bValue = readInvoiceStatusField(b, statusMap[b.id], invoiceSortField) ? 1 : 0;
            if (aValue < bValue) return sortDirection === 'asc' ? -1 : 1;
            if (aValue > bValue) return sortDirection === 'asc' ? 1 : -1;
            return 0;
          });
        }

        if (needsExpandedFetch) {
          const perPage = 20;
          const offset = (currentPage - 1) * perPage;
          const paginatedOrders = processedOrders.slice(offset, offset + perPage);
          const computedTotalItems = processedOrders.length;
          const computedTotalPages = Math.max(1, Math.ceil(computedTotalItems / perPage));
          setOrders(paginatedOrders);
          setTotalItems(computedTotalItems);
          setTotalPages(computedTotalPages);
          if (currentPage > computedTotalPages) setCurrentPage(1);
        } else {
          setOrders(processedOrders);
          setTotalPages(serverTotalPages);
          setTotalItems(serverTotalItems);
        }
      } catch {
        console.error('❌ Failed to fetch orders');
        // For demo purposes, show filtered and sorted mock data
        const mockOrders = getMockOrders();
        const filteredOrders = filterMockOrders(mockOrders);
        const sortedOrders = sortOrders(filteredOrders);
        setOrders(sortedOrders);
        setInvoiceStatuses({});
        setOrderActivityMap({});
        setBillingPeriodsMap({});
        setTotalPages(1);
        setTotalItems(sortedOrders.length);
      } finally {
        setLoading(false);
      }
    };

    fetchOrders();
    // Only depend on primitives to avoid infinite loops from object/function reference changes.
    // buildFilterString, filterMockOrders, sortOrders, calculateSumAsync are derived from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, searchQuery, filters.status, filters.month, filters.year, filters.dateFrom, filters.dateTo, filters.client, filters.agency, filters.media_received, filters.invoice_sent, sortField, sortDirection, portalStyle, periodTab, billingContext?.month, billingContext?.year, isLocalMode, localOrders, localActivityMap]);

  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const clipScanKey = useMemo(() => orders.map(orderClipScanKey).join('\n'), [orders]);

  // Media stulpelis: jei coverage jau įrašyta, klipų nebetraukiam.
  // Skenavimas nekelia failų ir nepasirašo peržiūros nuorodų.
  useEffect(() => {
    const current = ordersRef.current;
    if ((!portalStyle && !operatorStyle) || current.length === 0) {
      setMediaCoverageMap({});
      return;
    }
    let cancelled = false;
    const loadCoverage = async () => {
      const entries = await Promise.all(
        current.map(async (order) => {
          if (playSandbox && isOrderCampaignEnded(order)) return null;
          const snap = order.details?.mediaCoverage;
          if (snap?.unit === 'resolution' && snap.total > 0) {
            return [order.id, { ok: snap.ok, total: snap.total }] as const;
          }
          try {
            const computed = await computeOrderPlanMediaCoverage(order);
            if (computed && computed.total > 0) {
              return [order.id, { ok: computed.ok, total: computed.total }] as const;
            }
          } catch {
            /* snapshot jau patikrintas */
          }
          return null;
        })
      );
      if (cancelled) return;
      const next: Record<string, Pick<PlanMediaCoverageSummary, 'ok' | 'total'>> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      setMediaCoverageMap(next);
    };
    void loadCoverage();
    return () => {
      cancelled = true;
    };
  }, [portalStyle, operatorStyle, clipScanKey, playSandbox]);

  useEffect(() => {
    const current = ordersRef.current;
    if (!isLocalMode || !portalStyle || current.length === 0) {
      setScreenAlertMap({});
      return;
    }
    let cancelled = false;
    const loadScreenAlerts = async () => {
      const [state, monitoring] = await Promise.all([fetchAdminState(), fetchMonitoring()]);
      const entries = await Promise.all(
        current.map(async (order) => {
          try {
            const screens = await resolveOrderClipScreens(order);
            const clips = await listOrderClips(order.id, undefined, {
              signPreviews: false,
              queueMissingUploads: false,
            });
            const evaluation = evaluateOrderClips(screens, clips);
            const live = getOrderLiveState(order);
            const liveNames = live.screenNames || order.details?.live?.screenNames;
            const campaign = state.ok
              ? state.campaigns.find((item) => String(item.id) === String(order.id))
              : undefined;
            const liveExpected =
              live.status === 'live' ||
              (Boolean(campaign) && campaign?.published !== false) ||
              (Array.isArray(liveNames) && liveNames.length > 0);
            const alerts = collectOrderScreenAlerts({
              screens: evaluation.pikselScreens,
              coveredScreenNames: evaluation.publishableScreenNames,
              devices: state.ok ? state.devices : null,
              monitors: monitoring.ok ? monitoring.data?.screens || [] : null,
              liveExpected,
              sentScreenNames: Array.isArray(liveNames) ? liveNames : [],
              orderId: order.id,
              client: order.client,
            });
            return [order.id, alerts] as const;
          } catch {
            return [order.id, [] as NamedScreenAlert[]] as const;
          }
        })
      );
      if (cancelled) return;
      const next: Record<string, NamedScreenAlert[]> = {};
      for (const [id, alerts] of entries) next[id] = alerts;
      setScreenAlertMap(next);
    };
    void loadScreenAlerts();
    return () => {
      cancelled = true;
    };
  }, [isLocalMode, portalStyle, clipScanKey]);

  useEffect(() => {
    if (orders.length === 0) {
      setPartnerConfirmAlerts({});
      setPartnerClipsConfirmed({});
      return;
    }
    const dueIds = orders
      .filter((order) => shouldAlertMissingMedia({ mediaMissing: true, from: order.from }))
      .map((order) => order.id);
    if (dueIds.length === 0) {
      setPartnerConfirmAlerts({});
      setPartnerClipsConfirmed({});
      return;
    }

    let cancelled = false;
    const loadAlerts = async () => {
      try {
        // API priima iki 50 ID – siunčiam dalimis, kad toliau sąraše esantys neiškristų.
        const chunks: string[][] = [];
        for (let i = 0; i < dueIds.length; i += 50) chunks.push(dueIds.slice(i, i + 50));
        const parts = await Promise.all(
          chunks.map(async (ids) => {
            const res = await fetch(
              `/api/partner-plans/unconfirmed-alerts?orderIds=${encodeURIComponent(ids.join(','))}`
            );
            return (await res.json().catch(() => ({}))) as {
              alerts?: Record<string, string[]>;
              clipsConfirmed?: Record<string, true>;
            };
          })
        );
        const data = {
          alerts: Object.assign({}, ...parts.map((part) => part.alerts || {})) as Record<
            string,
            string[]
          >,
          clipsConfirmed: Object.assign(
            {},
            ...parts.map((part) => part.clipsConfirmed || {})
          ) as Record<string, true>,
        };
        if (cancelled) return;
        const alerts: Record<string, string[]> = {};
        for (const order of orders) {
          if (!isPartnerConfirmAlertWindow(daysUntilBroadcastStart(order.from))) continue;
          const names = data.alerts?.[order.id];
          if (names?.length) alerts[order.id] = names;
        }
        setPartnerConfirmAlerts(alerts);
        setPartnerClipsConfirmed(data.clipsConfirmed || {});
      } catch {
        if (!cancelled) {
          setPartnerConfirmAlerts({});
          setPartnerClipsConfirmed({});
        }
      }
    };
    void loadAlerts();
    return () => {
      cancelled = true;
    };
  }, [orders]);























  if (operatorStyle) {
    return (
      <PlayCampaignsTable
        orders={orders}
        loading={loading}
        mediaCoverageMap={mediaCoverageMap}
        appUploadStatus={appUploadStatus}
        onEditOrder={onEditOrder}
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={totalItems}
        onPageChange={setCurrentPage}
      />
    );
  }

  if (loading) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-8">
        <div className="flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
          <span className="ml-2 text-gray-600 dark:text-gray-400">Kraunama...</span>
        </div>
      </div>
    );
  }

  if (portalStyle) {
    const portalSortIcon = (field: string) => {
      if (sortField !== field) return <span className="text-gray-300">↕</span>;
      return sortDirection === 'asc' ? <span>↑</span> : <span>↓</span>;
    };

    const portalStatusBadge = (approved: boolean) => (
      <span
        className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${
          approved
            ? 'bg-green-100/50 text-green-800 dark:bg-green-900/50 dark:text-green-200'
            : 'bg-amber-100/50 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
        }`}
      >
        {approved ? 'Patvirtinta' : 'Nepatvirtinta'}
      </span>
    );

    const portalMediaBadge = (order: Order) => {
      const display = mediaColumnDisplay(order);
      if (display.kind === 'pending') {
        return <span className="text-sm text-gray-400 dark:text-gray-500">—</span>;
      }
      if (display.kind === 'partial') {
        return (
          <span
            className="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            title={`Media: ${display.ok} iš ${display.total} rezoliucijų turi klipus (trūksta ${display.total - display.ok})`}
          >
            {display.ok}/{display.total}
          </span>
        );
      }
      if (display.kind === 'complete') {
        return (
          <span
            className="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-green-100/50 text-green-800 dark:bg-green-900/50 dark:text-green-200"
            title={
              partnerClipCoversMedia(order)
                ? 'Partneris patvirtino, kad klipą gavo'
                : undefined
            }
          >
            Taip
          </span>
        );
      }
      return (
        <span className="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200">
          Ne
        </span>
      );
    };

    const portalInvoiceIcon = (
      order: Order,
      field: 'invoice_issued' | 'invoice_sent',
      on: boolean
    ) => {
      const isIssued = field === 'invoice_issued';
      const Icon = isIssued ? DocumentTextIcon : PaperAirplaneIcon;
      const toggleDisabled = invoiceStatusToggleDisabled(order);
      const label = toggleDisabled
        ? 'Pasirinkite konkretų mėnesį kelių mėnesių užsakymui'
        : isIssued
          ? on
            ? 'Sąskaita išrašyta'
            : 'Sąskaita neišrašyta'
          : on
            ? 'Sąskaita išsiųsta'
            : 'Sąskaita neišsiųsta';

      return (
        <StatusIconButton
          active={on}
          label={label}
          icon={Icon}
          disabled={toggleDisabled}
          onClick={(e) => {
            e.stopPropagation();
            if (toggleDisabled) return;
            handleToggleInvoiceStatus(order, field, !on);
          }}
        />
      );
    };

    const renderPortalCell = (order: Order, field: string): ReactNode => {
      switch (field) {
        case 'client':
          return (
            <div className="min-w-0">
              {isViaductOrder(order) && (
                <div className="mb-0.5 truncate text-xs font-medium text-blue-600 dark:text-blue-400">
                  Viadukai
                </div>
              )}
              <div className="flex items-center gap-2">
                <span className="min-w-0 truncate" title={order.client}>
                  {order.client}
                </span>
                {shouldShowLiveNotPressedAlert(order) && <LiveNotPressedAlertMark />}
                {isAgencyCreatedOrder(order) && (
                  <span
                    className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-violet-100 text-[11px] font-bold text-violet-800 dark:bg-violet-950/60 dark:text-violet-200"
                    title={agencyPlanApproval(order) ? 'Planą susidėliojo ir patvirtino agentūra' : 'Planą dėlioja agentūra'}
                  >
                    A
                  </span>
                )}
                {order.details?.barter === true && (
                  <span
                    className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-violet-100 text-[11px] font-bold text-violet-800 dark:bg-violet-950/60 dark:text-violet-200"
                    title="Rėmimas"
                  >
                    R
                  </span>
                )}
                <HubOriginMark order={order} />
                {partnerConfirmAlerts[order.id]?.length > 0 && (
                  <span
                    className="shrink-0 max-w-[10rem] truncate rounded-full bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-950/50 dark:text-red-300"
                    title={`${partnerConfirmAlerts[order.id].join(', ')} nepatvirtino gavimo`}
                  >
                    {partnerConfirmAlerts[order.id].join(', ')}
                  </span>
                )}
                {hasNonContinuousBilling(order) && <BillingGapsIndicator />}
                {order.is_spec_order && <OrderSpecIndicator />}
                {shouldShowMediaAlert(order) && <MissingMediaAlertMark />}
                {hasOrderCommentOrScreenshot(order.id) && (
                  <span
                    className="shrink-0 inline-flex text-blue-600 dark:text-blue-400"
                    title="Yra komentaras arba screenshotas"
                  >
                    <ChatBubbleLeftEllipsisIcon className="w-4 h-4" />
                  </span>
                )}
              </div>
            </div>
          );
        case 'agency':
          return order.agency || '—';
        case 'invoice_id':
          return <OrderNumber value={order.invoice_id} />;
        case 'approved':
          return portalStatusBadge(order.approved);
        case 'from':
          return formatDate(order.from);
        case 'to':
          return formatDate(order.to);
        case 'media_received':
          return mediaBadgeWithAppAlert(order, portalMediaBadge(order));
        case 'final_price':
          return (
            <span className="tabular-nums">{formatPrice(resolveOrderPrice(order))}</span>
          );
        case 'invoice_issued':
          return (
            <div className="flex items-center gap-1">
              {portalInvoiceIcon(order, 'invoice_issued', getInvoiceIssued(order))}
              {onGenerateInvoice &&
                order.approved &&
                !isHubImportedOrder(order) &&
                (!playSandbox || isPlayNativeOrderId(order.id)) && (
                <button
                  type="button"
                  title="Išrašyti sąskaitą"
                  aria-label="Išrašyti sąskaitą"
                  onClick={(e) => {
                    e.stopPropagation();
                    onGenerateInvoice(order);
                  }}
                  className="inline-flex rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-700 dark:hover:text-white"
                >
                  <PlusCircleIcon className="h-5 w-5" strokeWidth={1.5} />
                </button>
              )}
            </div>
          );
        case 'invoice_sent':
          return portalInvoiceIcon(order, 'invoice_sent', getInvoiceSent(order));
        default:
          return null;
      }
    };

    const portalCellClass = (field: string) => {
      if (field === 'client' || field === 'final_price') {
        return 'px-4 py-3 text-sm font-medium text-gray-900 dark:text-white';
      }
      if (
        field === 'approved' ||
        field === 'media_received' ||
        field === 'invoice_issued' ||
        field === 'invoice_sent'
      ) {
        return 'px-4 py-3';
      }
      return 'px-4 py-3 text-sm text-gray-600 dark:text-gray-300';
    };

    const mediaDeadlineOrders = orders.filter(shouldShowMediaAlert);

    return (
      <>
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
        <div className={`${portalToolbarClass} flex-wrap items-end gap-3`}>
          {mediaDeadlineOrders.length > 0 ? (
            <MissingMediaTitleAlert
              title={toolbarTitle}
              orders={mediaDeadlineOrders}
              onOpenOrder={onEditOrder}
            />
          ) : (
            <h2 className="min-w-0 flex-1 text-lg font-semibold text-gray-900 dark:text-white">
              {toolbarTitle}
            </h2>
          )}
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3">
            {onSearchInputChange && (
              <PortalSearchField
                value={searchInput ?? searchQuery}
                onChange={onSearchInputChange}
                placeholder="Ieškoti pagal klientą, agentūrą, užsakymo nr..."
                className="w-full sm:w-56 md:w-64"
              />
            )}
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting || totalItems === 0}
              className={portalExportBtnClass}
            >
              <ArrowDownTrayIcon className="w-4 h-4" />
              {exporting ? 'Eksportuojama...' : 'Excel'}
            </button>
            <span className="text-sm text-gray-500 dark:text-gray-400">{totalItems} užsakymų</span>
            {PORTAL_COLUMNS.some((column) => isCollapsed(column.id)) && (
              <button
                type="button"
                onClick={resetColumns}
                className="text-sm text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
              >
                Rodyti stulpelius
              </button>
            )}
          </div>
        </div>

        <div className={portalTableScrollClass}>
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className={portalStickyTheadClass}>
              <tr>
                {PORTAL_COLUMNS.map((column) => {
                  const collapsed = isCollapsed(column.id);
                  if (collapsed) {
                    return (
                      <th
                        key={column.id}
                        className={`${portalStickyThClass} !w-11 !min-w-11 !max-w-11 cursor-pointer !px-0 text-center hover:bg-gray-100 dark:hover:bg-gray-800`}
                        title={`Suskleista: ${column.label}. Spausk, kad išskleistum`}
                        aria-label={`Suskleistas stulpelis ${column.label}`}
                        onClick={() => toggleColumn(column.id, PORTAL_COLUMN_IDS)}
                      >
                        <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-100">
                          <ChevronRightIcon className="h-3.5 w-3.5" />
                        </span>
                      </th>
                    );
                  }
                  const canCollapse =
                    PORTAL_COLUMNS.filter((item) => !isCollapsed(item.id)).length > 1;
                  return (
                    <th
                      key={column.id}
                      className={`${portalStickyThClass} group cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800`}
                      onClick={() => handleSort(column.id)}
                    >
                      <span className="inline-flex items-center gap-1">
                        {column.label}
                        {portalSortIcon(column.id)}
                        {canCollapse && (
                          <button
                            type="button"
                            title={`Suskleisti: ${column.label}`}
                            aria-label={`Suskleisti stulpelį ${column.label}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleColumn(column.id, PORTAL_COLUMN_IDS);
                            }}
                            className="rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700 dark:text-gray-500 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                          >
                            <ChevronLeftIcon className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={PORTAL_COLUMNS.length} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                    Kampanijų nerasta.
                  </td>
                </tr>
              ) : (
                orders.map((order) => (
                  <tr
                    key={order.id}
                    onClick={() => onEditOrder(order)}
                    className="hover:bg-blue-50 dark:hover:bg-blue-950/30 cursor-pointer transition-colors"
                  >
                    {PORTAL_COLUMNS.map((column) => {
                      if (isCollapsed(column.id)) {
                        return (
                          <td
                            key={column.id}
                            className="w-11 min-w-11 max-w-11 cursor-pointer px-0"
                            title={`Suskleista: ${column.label}. Spausk, kad išskleistum`}
                            aria-label={`Suskleistas stulpelis ${column.label}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleColumn(column.id, PORTAL_COLUMN_IDS);
                            }}
                          />
                        );
                      }
                      return (
                        <td key={column.id} className={portalCellClass(column.id)}>
                          {renderPortalCell(order, column.id)}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 text-sm rounded border border-gray-300 dark:border-gray-600 disabled:opacity-40"
            >
              Ankstesnis
            </button>
            <span className="text-sm text-gray-500">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => p + 1)}
              className="px-3 py-1 text-sm rounded border border-gray-300 dark:border-gray-600 disabled:opacity-40"
            >
              Kitas
            </button>
          </div>
        )}
      </div>
      </>
    );
  }

  return (
    <div className={t.cardClass}>
      {/* Table Header */}
      <div className={`${t.toolbarPad} border-b ${t.toolbarBorder}`}>
        <div className="flex items-center justify-between">
          {t.showTitle && (
            <div>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Užsakymai</h2>
              {sortField && (
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  Rūšiuojama pagal: <span className="font-medium">{sortField} </span>
                  ({sortDirection === 'asc' ? 'didėjimo' : 'mažėjimo'} tvarka)
                </p>
              )}
            </div>
          )}
          {t.showCount && <p className="text-xs text-gray-500 dark:text-gray-400">{totalItems} užsakymų</p>}
          <div className={`flex items-center gap-2 ${t.compact ? 'ml-auto' : 'gap-4'}`}>
            <button onClick={handleExportExcel} disabled={exporting} className={t.exportBtn}>
              <ArrowDownTrayIcon className="w-3.5 h-3.5" />
              {exporting ? 'Eksportuojama...' : 'Excel'}
            </button>
            <span className={`${t.compact ? 'text-xs' : 'text-sm'} text-gray-500 dark:text-gray-400`}>
              {t.paginationModern ? `${currentPage} / ${totalPages}` : `Puslapis ${currentPage} iš ${totalPages}`}
            </span>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className={portalTableScrollClass}>
        <table className="min-w-full table-fixed divide-y divide-gray-200 dark:divide-gray-700">
          <colgroup>
            <col className="w-[14rem]" />
          </colgroup>
          <thead className={`${t.theadClass} sticky top-0 z-10`}>
            <tr>
              <th 
                className={`w-[14rem] max-w-[14rem] ${t.thClass} ${portalStickyThBgClass}`}
                onClick={() => handleSort('client')}
              >
                <div className="flex items-center space-x-1">
                  <span>Klientas</span>
                  {getSortIcon('client')}
                </div>
              </th>
              <th 
                className={`${t.thClass} ${portalStickyThBgClass} ${t.hideAgency ? 'hidden' : ''}`}
                onClick={() => handleSort('agency')}
              >
                <div className="flex items-center space-x-1">
                  <span>Agentūra</span>
                  {getSortIcon('agency')}
                </div>
              </th>
              <th 
                className={`${t.thClass} ${portalStickyThBgClass}`}
                onClick={() => handleSort('invoice_id')}
              >
                <div className="flex items-center space-x-1">
                  <span>Užsakymo Nr.</span>
                  {getSortIcon('invoice_id')}
                </div>
              </th>
              <th 
                className={`${t.thClass} ${portalStickyThBgClass}`}
                onClick={() => handleSort('approved')}
              >
                <div className="flex items-center space-x-1">
                  <span>Statusas</span>
                  {getSortIcon('approved')}
                </div>
              </th>
              <th 
                className={`${t.thClass} ${portalStickyThBgClass}`}
                onClick={() => handleSort('from')}
              >
                <div className="flex items-center space-x-1">
                  <span>Data nuo</span>
                  {getSortIcon('from')}
                </div>
              </th>
              <th 
                className={`${t.thClass} ${portalStickyThBgClass}`}
                onClick={() => handleSort('to')}
              >
                <div className="flex items-center space-x-1">
                  <span>Data iki</span>
                  {getSortIcon('to')}
                </div>
              </th>
              <th 
                className={`${t.thClass} ${portalStickyThBgClass}`}
                onClick={() => handleSort('media_received')}
              >
                <div className="flex items-center space-x-1">
                  <span>Media</span>
                  {getSortIcon('media_received')}
                </div>
              </th>
              <th 
                className={`${t.thClass} ${portalStickyThBgClass}`}
                onClick={() => handleSort('final_price')}
              >
                <div className="flex items-center space-x-1">
                  <span>Kaina</span>
                  {getSortIcon('final_price')}
                </div>
              </th>
              <th 
                className={`${t.thClass} ${portalStickyThBgClass}`}
                onClick={() => handleSort('invoice_issued')}
              >
                <div className="flex items-center space-x-1">
                  <span>Sąskaita</span>
                  {getSortIcon('invoice_issued')}
                </div>
              </th>
              <th 
                className={`${t.thClass} ${portalStickyThBgClass}`}
                onClick={() => handleSort('invoice_sent')}
              >
                <div className="flex items-center space-x-1">
                  <span>Išsiųsta</span>
                  {getSortIcon('invoice_sent')}
                </div>
              </th>
            </tr>
          </thead>
          <tbody className={t.tbodyClass}>
            {orders.map((order) => (
              <tr key={order.id} className={`${t.rowHover} transition-colors`}
                onClick={() => onEditOrder(order)}
              >
                <td className={`w-[14rem] max-w-[14rem] ${t.clientCellPad}`}>
                  <div className="min-w-0" title={order.client}>
                    {isViaductOrder(order) && (
                      <div className="mb-0.5 truncate text-xs font-medium text-blue-600 dark:text-blue-400">
                        Viadukai
                      </div>
                    )}
                    <div className="flex items-center min-w-0 gap-1">
                      <span className={`truncate min-w-0 flex-1 ${t.clientFont} text-gray-900 dark:text-white`}>
                        {order.client}
                      </span>
                      {shouldShowLiveNotPressedAlert(order) && <LiveNotPressedAlertMark />}
                      {order.details?.barter === true && (
                        <span className="inline-flex shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900 dark:text-amber-200">
                          Remimas
                        </span>
                      )}
                      {partnerConfirmAlerts[order.id]?.length > 0 && (
                        <span
                          className="shrink-0 max-w-[10rem] truncate rounded-full bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-950/50 dark:text-red-300"
                          title={`${partnerConfirmAlerts[order.id].join(', ')} nepatvirtino gavimo`}
                        >
                          {partnerConfirmAlerts[order.id].join(', ')}
                        </span>
                      )}
                      {hasNonContinuousBilling(order) && <BillingGapsIndicator />}
                      {order.is_spec_order && <OrderSpecIndicator />}
                      {shouldShowMediaAlert(order) && <MissingMediaAlertMark />}
                      {hasOrderCommentOrScreenshot(order.id) && (
                        <span
                          className="shrink-0 inline-flex text-blue-600 dark:text-blue-400"
                          title="Yra komentaras arba screenshotas"
                        >
                          <ChatBubbleLeftEllipsisIcon className={t.compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                        </span>
                      )}
                    </div>
                    {t.hideAgency && order.agency && (
                      <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">{order.agency}</p>
                    )}
                  </div>
                </td>
                <td className={`${t.tdPad} whitespace-nowrap ${t.hideAgency ? 'hidden' : ''}`}>
                  <div className={`${t.cellText} text-gray-500 dark:text-gray-400`}>{order.agency || '-'}</div>
                </td>
                <td className={`${t.tdPad} whitespace-nowrap`}>
                  <div className={`${t.cellText} text-gray-900 dark:text-white tabular-nums`}><OrderNumber value={order.invoice_id} /></div>
                </td>
                <td className={`${t.tdPad} whitespace-nowrap`}>
                  <StatusPill approved={order.approved} />
                </td>
                <td className={`${t.tdPad} whitespace-nowrap`}>
                  <div className={`${t.cellText} text-gray-900 dark:text-white tabular-nums`}>{formatDate(order.from)}</div>
                </td>
                <td className={`${t.tdPad} whitespace-nowrap`}>
                  <div className={`${t.cellText} text-gray-900 dark:text-white tabular-nums`}>{formatDate(order.to)}</div>
                </td>
                <td className={`${t.tdPad} whitespace-nowrap`}>
                  {mediaBadgeWithAppAlert(order, <BoolPill value={order.media_received} />)}
                </td>
                <td className={`${t.tdPad} whitespace-nowrap`}>
                  <div className={`${t.cellText} font-medium text-gray-900 dark:text-white tabular-nums`}>
                    {formatPrice(resolveOrderPrice(order))}
                  </div>
                </td>
                <td className={`${t.tdPad} whitespace-nowrap`}>
                  <StatusIconButton
                    active={getInvoiceIssued(order)}
                    label={
                      invoiceStatusToggleDisabled(order)
                        ? 'Pasirinkite konkretų mėnesį kelių mėnesių užsakymui'
                        : getInvoiceIssued(order)
                          ? 'Sąskaita išrašyta'
                          : 'Sąskaita neišrašyta'
                    }
                    icon={DocumentTextIcon}
                    disabled={invoiceStatusToggleDisabled(order)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (invoiceStatusToggleDisabled(order)) return;
                      handleToggleInvoiceStatus(order, 'invoice_issued', !getInvoiceIssued(order));
                    }}
                  />
                </td>
                <td className={`${t.tdPad} whitespace-nowrap`}>
                  <StatusIconButton
                    active={getInvoiceSent(order)}
                    label={
                      invoiceStatusToggleDisabled(order)
                        ? 'Pasirinkite konkretų mėnesį kelių mėnesių užsakymui'
                        : getInvoiceSent(order)
                          ? 'Sąskaita išsiųsta'
                          : 'Sąskaita neišsiųsta'
                    }
                    icon={PaperAirplaneIcon}
                    disabled={invoiceStatusToggleDisabled(order)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (invoiceStatusToggleDisabled(order)) return;
                      handleToggleInvoiceStatus(order, 'invoice_sent', !getInvoiceSent(order));
                    }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className={`${t.toolbarPad} border-t border-gray-200 dark:border-gray-700`}>
          <div className="flex items-center justify-between">
            <div className={`${t.compact ? 'text-xs' : 'text-sm'} text-gray-700 dark:text-gray-300`}>
              {((currentPage - 1) * 20) + 1}–{Math.min(currentPage * 20, totalItems)} / {totalItems}
            </div>
            <div className="flex gap-1.5">
              <button
                onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                disabled={currentPage === 1}
                className={
                  t.paginationModern
                    ? 'px-2.5 py-1 text-xs font-medium text-gray-700 border border-gray-200 rounded-md hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
                    : 'px-3 py-2 text-sm font-medium text-white bg-gray-700 dark:bg-gray-600 border border-gray-600 dark:border-gray-500 rounded-md hover:bg-gray-800 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed'
                }
              >
                ←
              </button>
              <button
                onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                disabled={currentPage === totalPages}
                className={
                  t.paginationModern
                    ? 'px-2.5 py-1 text-xs font-medium text-gray-700 border border-gray-200 rounded-md hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
                    : 'px-3 py-2 text-sm font-medium text-white bg-gray-700 dark:bg-gray-600 border border-gray-600 dark:border-gray-500 rounded-md hover:bg-gray-800 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed'
                }
              >
                →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
