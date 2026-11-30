'use client';

import { useState, useEffect, useCallback, useRef, useMemo, type ReactNode } from 'react';
import {
  XMarkIcon,
  ClipboardDocumentIcon,
  TableCellsIcon,
  ArrowDownTrayIcon,
  CheckCircleIcon,
  DocumentTextIcon,
  PaperAirplaneIcon,
  PlusCircleIcon,
  ArrowsRightLeftIcon,
  BanknotesIcon,
  CalendarDaysIcon,
  ChartBarIcon,
  FilmIcon,
  PhotoIcon,
  CheckIcon,
  ClockIcon,
} from '@heroicons/react/24/outline';
import {
  downloadReklamosPlanas,
  downloadReklamosPlanasCombined,
} from '@/lib/export-reklamos-planas';
import { OrderAtaskaitaModal } from '@/components/OrderAtaskaitaModal';
import Image from 'next/image';
import { Order, Comment, Reminder, FileAttachment } from '@/types';
import { usePlaySandboxEnabled } from '@/hooks/usePlaySandboxEnabled';
import { PocketBaseService } from '@/lib/pocketbase';
import { SupabaseService } from '@/lib/supabase-service';
import { formatDateInputValue, parseDateOnlyLocal } from '@/lib/date-utils';
import { isMultiMonthOrder } from '@/lib/invoice-utils';
import {
  billingPeriodsFromOrder,
  firstCampaignWaves,
  getBillableMonthlyDistribution,
  countBillableDays,
  hasActiveBillingPeriods,
  sortBillingPeriods,
  validateBillingPeriods,
} from '@/lib/order-billing-periods';
import { resolveOrderPrice } from '@/lib/order-price';
import { OrderNumber } from '@/components/OrderNumber';
import { OrderBillingPeriodsSection } from '@/components/OrderBillingPeriodsSection';
import { OrderBillingPeriodsReadOnly } from '@/components/OrderBillingPeriodsReadOnly';
import { OrderSpecPriceSection } from '@/components/OrderSpecPriceSection';
import type { OrderBillingPeriod } from '@/types';
import {
  invoiceToggleRequiresBillingMonth,
  nextInvoiceStatusOnToggle,
  readInvoiceStatusField,
  resolveBillingContext,
  type BillingMonthContext,
} from '@/lib/invoice-month-status';
import { resolveListMonthYear } from '@/lib/orders-filters';
import {
  computeCityOtsBreakdown,
  formatOts,
  loadCampaignExportData,
  type CityOtsRow,
} from '@/lib/agency-orders';
import { playExportPartnersFromPlan } from '@/lib/play-cloud-export';
import {
  modalBtnDanger,
  modalBtnInline,
  modalBtnPrimary,
  modalBtnSecondary,
} from '@/lib/portal-ui';
import { StatusIconButton } from '@/components/StatusIconButton';
import { OrderClipsPanel } from '@/components/OrderClipsPanel';
import { OrderMediaCheckModal } from '@/components/OrderMediaCheckModal';
import { useOrderScreenAlerts } from '@/hooks/useOrderScreenAlerts';
import {
  deleteTestOrder,
  getTestOrder,
  isTestOrder,
  upsertTestOrder,
  type TestOrder,
} from '@/lib/test-orders';
import { getOrderLiveState, reconcileOrderLiveState, publishOrderLive, unpublishOrderLive, orderLiveContentKey, orderLiveNeedsUpdate, buildOrderLiveSnapshot, describeLiveUpdateNotice, snapshotFromLiveState, clipIdsFromLiveStamp, type LiveClipFact, type LiveClipRemoval, type OrderLiveState } from '@/lib/order-live';
import { LivePublishStatus } from '@/components/LivePublishStatus';
import { fetchMonitoring } from '@/lib/player-devices';
import { orderLiveSeenOnPlayer } from '@/lib/screen-clip-alert';
import { unpublishOrderFromPlayer } from '@/lib/player-bridge';
import { syncLiveBarters } from '@/lib/barter-sync';
import { setPlayPublicPlanLock } from '@/lib/play-public-plan-lock';
import { resolvePlanChangedAt } from '@/lib/plan-changed-at';
import { HubOriginMark } from '@/components/HubOriginMark';
import { LiveNotPressedAlertMark } from '@/components/LiveNotPressedAlertMark';
import { isOrderCampaignEnded } from '@/lib/app-piksel-match';
import { orderUsesManualMediaMark } from '@/lib/order-clips';
import {
  operatorMediaFlag,
  playOrderSkipsLiveAlert,
  shouldAlertApprovedMediaWithoutLive,
} from '@/lib/play-operator-flags';
import { isHubImportedOrder } from '@/lib/hub-play-import';
import { isPlayNativeOrderId } from '@/lib/play-invoice';
import { buildClientCampaignShareUrl } from '@/lib/go-campaign-paths';
import { shouldSkipPartnerPlanSend } from '@/lib/partner-contacts';
import {
  ActivePeriodsSummary,
  CampaignTimePill,
  ChecklistRow,
  MonthInvoicesSection,
  NotesTabs,
  OrderStatusPill,
  OrderSumField,
  campaignDays,
  checklistBtn,
  checklistBtnPrimary,
  daysUntilStart,
  formatEur,
  type ChecklistState,
  type MonthInvoiceRow,
} from '@/components/OrderModalParts';

interface EditOrderModalProps {
  order: Order | null;
  isOpen: boolean;
  onClose: () => void;
  onOrderUpdated?: (order: Order) => void;
  onGenerateInvoice?: (order: Order) => void;
  variant?: 'internal' | 'agency';
  billingMonth?: string;
  billingYear?: string;
}

function activeDaysWord(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (last === 0 || (lastTwo >= 10 && lastTwo <= 20)) return 'aktyvių d.';
  return last === 1 ? 'aktyvi d.' : 'aktyvios d.';
}

function billingPeriodsSignature(periods: OrderBillingPeriod[]): string {
  return JSON.stringify(
    sortBillingPeriods(periods).map((period) => [period.active_from, period.active_to])
  );
}

function calculatorEditHref(orderId: string, isLocalTest: boolean, playSandbox: boolean): string {
  if (playSandbox && !isLocalTest) {
    return `/skaiciuokle/index.html?liveOrderId=${encodeURIComponent(orderId)}#calculator`;
  }
  if (isLocalTest) {
    return `/skaiciuokle/index.html?testOrderId=${encodeURIComponent(orderId)}&from=hub#calculator`;
  }
  return `/calculator/${encodeURIComponent(orderId)}`;
}

type OrderExportPartner = {
  id: string;
  name: string;
  slug: string;
  screenCount: number;
};

function LiveStatusBadge({
  alerts,
  className,
  label = 'Live',
  pulse = false,
  title: titleOverride,
  onClick,
}: {
  alerts: { name: string; alert: { label: string; title: string } }[];
  className: string;
  label?: string;
  pulse?: boolean;
  title?: string;
  onClick?: () => void;
}) {
  const hasAlert = alerts.length > 0;
  const title = hasAlert
    ? alerts.map((item) => `${item.name}: ${item.alert.label}`).join('\n')
    : titleOverride || 'Transliacija aktyvi Piksel ekranuose';
  const content = (
    <>
      {hasAlert ? (
        <span className="animate-pulse" aria-hidden>
          ⚠️
        </span>
      ) : (
        <span
          className={`h-1.5 w-1.5 rounded-full bg-current ${pulse ? 'animate-pulse' : ''}`}
          aria-hidden
        />
      )}
      {label}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${className} cursor-pointer hover:opacity-90`}
        title={hasAlert ? `${title}\n\nAtidaryti klipus` : title}
      >
        {content}
      </button>
    );
  }
  return (
    <span className={className} title={title}>
      {content}
    </span>
  );
}

/** Partnerių sąrašas pagal užsakymą – kad pakartotinai atidarius panelė nešokinėtų. */
const exportPartnersCache = new Map<string, OrderExportPartner[]>();

/** Formos pradinės reikšmės iš užsakymo – kad pirmas piešimas nebūtų tuščias. */
function formDataFromOrder(order: Order | null): Partial<Order> {
  if (!order) return {};
  return {
    client: order.client,
    agency: order.agency,
    invoice_id: order.invoice_id,
    from: order.from,
    to: order.to,
    final_price: resolveOrderPrice(order) || 0,
    approved: order.approved,
    media_received: order.media_received,
    viaduct: order.viaduct,
  };
}

function formatSentPackageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('lt-LT', {
    timeZone: 'Europe/Vilnius',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function EditOrderModal({
  order,
  isOpen,
  onClose,
  onOrderUpdated,
  onGenerateInvoice,
  variant = 'internal',
  billingMonth = '',
  billingYear = '',
}: EditOrderModalProps) {
  const isAgency = variant === 'agency';
  const isLocalTest = isTestOrder(order);
  const playSandbox = usePlaySandboxEnabled();
  /** Hub agentūrų portalas – senas langas; Play – naujas (tik skaitymui). */
  const legacyAgencyLayout = isAgency && !playSandbox;
  const exportScreenIdsKey = [...new Set(order?.screens?.filter(Boolean) || [])].join(',');
  const planOwnerKey = (order?.details?.plan?.screenRows || [])
    .map((row) => `${row.catalogId || ''}:${row.owner || ''}`)
    .join('|');
  const billingContext = useMemo(
    (): BillingMonthContext | null => resolveBillingContext(billingMonth, billingYear),
    [billingMonth, billingYear]
  );
  const multiMonthOrder = useMemo(
    () => (order ? isMultiMonthOrder(order) : false),
    [order]
  );
  const collaborationScope = isAgency ? 'agency' : 'internal';
  const readOnlyFieldClass = isAgency
    ? 'read-only:opacity-100 read-only:cursor-default disabled:opacity-100'
    : '';
  const [formData, setFormData] = useState<Partial<Order>>(() => formDataFromOrder(order));
  const [invoiceStatus, setInvoiceStatus] = useState({ invoice_issued: false, invoice_sent: false });
  const [comments, setComments] = useState<Comment[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [printScreens, setPrintScreens] = useState<FileAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [reminderDate, setReminderDate] = useState('');
  const [reminderMessage, setReminderMessage] = useState('');
  const [pendingPrintscreens, setPendingPrintscreens] = useState<FileAttachment[]>([]);
  const [quote, setQuote] = useState<{ link: string; viaduct_link: string } | null>(null);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [modalSection, setModalSection] = useState<'details' | 'clips'>('details');
  const [liveState, setLiveState] = useState<OrderLiveState>({ status: 'idle' });
  const [liveOpenNotice, setLiveOpenNotice] = useState('');
  const {
    alerts: liveScreenAlerts,
    checked: screenAlertsChecked,
    screenTotal: planScreenTotal,
  } = useOrderScreenAlerts(
    isOpen ? order : null,
    liveState.status === 'live',
    liveState.screenNames
  );
  const [exportPartners, setExportPartners] = useState<OrderExportPartner[]>(
    () => (order ? exportPartnersCache.get(order.id) ?? [] : [])
  );
  const [exportPartnersLoading, setExportPartnersLoading] = useState(
    () => !!order && !isAgency && !exportPartnersCache.has(order.id)
  );
  const [catalogManualMedia, setCatalogManualMedia] = useState<boolean | null>(null);
  const [exportingPartnerId, setExportingPartnerId] = useState<string | null>(null);
  const [exportingCombined, setExportingCombined] = useState(false);
  const [sendingPartnerPlans, setSendingPartnerPlans] = useState(false);
  const [clipsUrl, setClipsUrl] = useState('');
  const [clientShareUrl, setClientShareUrl] = useState('');
  const [clientLinkCopied, setClientLinkCopied] = useState(false);
  const [clientLinkFlash, setClientLinkFlash] = useState(0);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [partnerPackageSentAt, setPartnerPackageSentAt] = useState('');
  const partnerPackageLoadedFor = useRef('');
  const [partnerDeliveryById, setPartnerDeliveryById] = useState<
    Record<string, { plan?: { sent: boolean; confirmed: boolean }; clips?: { sent: boolean; confirmed: boolean } }>
  >({});
  const [exportError, setExportError] = useState<string | null>(null);
  const [ataskaitaOpen, setAtaskaitaOpen] = useState(false);
  const [mediaCheckOpen, setMediaCheckOpen] = useState(false);
  const [cityOtsRows, setCityOtsRows] = useState<CityOtsRow[]>([]);
  const [otsLoading, setOtsLoading] = useState(false);
  const [customBillingPeriodsEnabled, setCustomBillingPeriodsEnabled] = useState(false);
  const [billingPeriods, setBillingPeriods] = useState<OrderBillingPeriod[]>([]);
  const [billingPeriodsPanelOpen, setBillingPeriodsPanelOpen] = useState(false);
  /** Paskutinė DB būsena – saugom tik pasikeitus. */
  const billingPeriodsSavedRef = useRef('[]');
  const [isSpecOrder, setIsSpecOrder] = useState(false);
  const [specOrderPanelOpen, setSpecOrderPanelOpen] = useState(false);
  const [monthStatuses, setMonthStatuses] = useState<
    Record<string, { issued: boolean; sent: boolean }>
  >({});
  const [monthStatusesLoading, setMonthStatusesLoading] = useState(false);
  /** Kuriems duomenims jau atėjo atsakymas (pagal užsakymo ID / mėnesių raktą). */
  const [monthStatusesFor, setMonthStatusesFor] = useState('');
  const [liveReadyFor, setLiveReadyFor] = useState<string | null>(null);
  const [invoiceReadyFor, setInvoiceReadyFor] = useState<string | null>(null);
  const [deliveryReadyFor, setDeliveryReadyFor] = useState<string | null>(null);
  const partnerSectionRef = useRef<HTMLDivElement>(null);
  const clipsUrlInputRef = useRef<HTMLInputElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const openedOrderIdRef = useRef<string | null>(null);
  const liveContentKeyRef = useRef<string | null>(null);
  const skipLiveDirtyRef = useRef(false);
  const [liveDirty, setLiveDirty] = useState(false);
  const [liveUpdating, setLiveUpdating] = useState(false);
  const [liveClipStamp, setLiveClipStamp] = useState('');
  const [liveClipFacts, setLiveClipFacts] = useState<LiveClipFact[]>([]);
  const [liveRemovals, setLiveRemovals] = useState<LiveClipRemoval[]>([]);
  const [liveClipsReady, setLiveClipsReady] = useState(false);
  const [liveReceipt, setLiveReceipt] = useState<{ server: boolean; player: boolean } | null>(
    null
  );
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteConfirmRef = useRef<HTMLDivElement>(null);
  const [liveUiOrderId, setLiveUiOrderId] = useState<string | null>(order?.id ?? null);
  if ((order?.id ?? null) !== liveUiOrderId) {
    setLiveUiOrderId(order?.id ?? null);
    setFormData(formDataFromOrder(order));
    setLiveReadyFor(null);
    setInvoiceReadyFor(null);
    setDeliveryReadyFor(null);
    setMonthStatusesFor('');
    const cachedPartners = order ? exportPartnersCache.get(order.id) : undefined;
    setExportPartners(cachedPartners ?? []);
    setExportPartnersLoading(!!order && !isAgency && !cachedPartners);
    setLiveClipsReady(false);
    setLiveState({ status: 'idle' });
    setLiveOpenNotice('');
    setLiveDirty(false);
    setLiveClipStamp('');
    setLiveClipFacts([]);
    setLiveRemovals([]);
    setLiveReceipt(null);
    setLiveUpdating(false);
    liveContentKeyRef.current = null;
    skipLiveDirtyRef.current = false;
  }

  const scheduleOrder = useMemo((): Order | null => {
    if (!order) return null;
    return {
      ...order,
      from: formData.from ?? order.from,
      to: formData.to ?? order.to,
      final_price: formData.final_price ?? order.final_price,
    };
  }, [order, formData.from, formData.to, formData.final_price]);

  const liveViewOrder = useMemo(() => {
    if (!order) return null;
    return {
      ...order,
      client: String(formData.client ?? order.client),
      from: String(formData.from ?? order.from),
      to: String(formData.to ?? order.to),
      intensity: String(formData.intensity ?? order.intensity ?? ''),
    };
  }, [order, formData.client, formData.from, formData.to, formData.intensity]);

  const liveContentKey = useMemo(() => {
    if (!liveViewOrder) return '';
    return orderLiveContentKey(liveViewOrder);
  }, [liveViewOrder]);

  const liveChangeLines = useMemo(() => {
    if (!isOpen || !order || !liveViewOrder || liveState.status !== 'live') return [];
    const published = snapshotFromLiveState(liveState, order);
    const current = buildOrderLiveSnapshot(liveViewOrder, liveClipStamp);
    const publishedIntensity =
      published?.intensity ||
      (!liveState.publishedSnapshot && !liveState.publishedContentKey
        ? String(order.intensity || order.details?.plan?.intensity || '')
        : '');
    return describeLiveUpdateNotice(published, current, {
      publishedClipCount: liveState.clipCount,
      publishedAt: liveState.publishedAt,
      intensityPublished: publishedIntensity,
      intensityCurrent: String(
        liveViewOrder.intensity || order.details?.plan?.intensity || ''
      ),
      planChangedAt: order.details?.planChangedAt,
      clips: liveClipFacts,
      removals: liveRemovals,
      clipsReady: liveClipsReady,
    });
  }, [
    isOpen,
    order,
    liveViewOrder,
    liveState,
    liveClipStamp,
    liveClipFacts,
    liveRemovals,
    liveClipsReady,
  ]);

  const remoteLiveAt = order?.details?.live?.publishedAt || '';
  const remoteLiveStatus = order?.details?.live?.status || '';
  useEffect(() => {
    if (!isOpen || !order || liveUpdating) return;
    const incoming = getOrderLiveState(order);
    const prevAt = Date.parse(String(liveState.publishedAt || ''));
    const nextAt = Date.parse(String(incoming.publishedAt || ''));
    const newerLive =
      incoming.status === 'live' &&
      Number.isFinite(nextAt) &&
      (!Number.isFinite(prevAt) || nextAt > prevAt);
    const stoppedLive = liveState.status === 'live' && incoming.status !== 'live';
    if (!newerLive && !stoppedLive) return;
    if (
      newerLive &&
      incoming.publishedContentKey &&
      incoming.publishedContentKey === liveContentKey
    ) {
      skipLiveDirtyRef.current = true;
    }
    setLiveState(incoming);
  }, [
    isOpen,
    order,
    liveUpdating,
    remoteLiveAt,
    remoteLiveStatus,
    liveState.publishedAt,
    liveState.status,
    liveContentKey,
  ]);

  useEffect(() => {
    if (!isOpen || liveState.status !== 'live') {
      liveContentKeyRef.current = null;
      skipLiveDirtyRef.current = false;
      setLiveDirty(false);
      if (!isOpen) setLiveReceipt(null);
      return;
    }
    if (skipLiveDirtyRef.current) {
      liveContentKeyRef.current = liveContentKey;
      skipLiveDirtyRef.current = false;
      setLiveDirty(false);
      return;
    }
    if (liveContentKeyRef.current == null) {
      const published = String(liveState.publishedContentKey || '');
      liveContentKeyRef.current = published || liveContentKey;
      if (published ? published !== liveContentKey : order ? orderLiveNeedsUpdate(order) : false) {
        setLiveDirty(true);
      }
      return;
    }
    if (liveContentKey !== liveContentKeyRef.current) {
      setLiveDirty(true);
    }
  }, [isOpen, liveState.status, liveState.publishedContentKey, liveContentKey, order]);

  useEffect(() => {
    if (liveDirty) setLiveReceipt(null);
  }, [liveDirty]);

  useEffect(() => {
    if (!liveReceipt?.server || liveDirty) return;
    const ms = liveReceipt.player ? 4000 : 8000;
    const timer = window.setTimeout(() => setLiveReceipt(null), ms);
    return () => window.clearTimeout(timer);
  }, [liveReceipt, liveDirty]);

  useEffect(() => {
    if (!isOpen || !order || !liveReceipt?.server || liveReceipt.player) return;
    let cancelled = false;
    const tick = async () => {
      const monitoring = await fetchMonitoring();
      if (cancelled) return;
      if (
        orderLiveSeenOnPlayer(
          monitoring.ok ? monitoring.data?.screens : null,
          order.id,
          liveState.screenNames,
          clipIdsFromLiveStamp(liveState.publishedSnapshot?.clipStamp)
        )
      ) {
        setLiveReceipt({ server: true, player: true });
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen, order, liveReceipt, liveState.screenNames, liveState.publishedSnapshot?.clipStamp]);

  useEffect(() => {
    if (!isOpen) return;
    [
      '/skaiciuokle/styles.css?v=20260921-softg',
      '/skaiciuokle/plan-paint.js?v=20261022-zirmunai',
      '/skaiciuokle/app.js?v=20261022-zirmunai',
      '/skaiciuokle/screen-catalog.js?v=20261102-nauji',
    ].forEach((href) => {
      if (document.querySelector(`link[rel="prefetch"][href="${href}"]`)) return;
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.href = href;
      document.head.appendChild(link);
    });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !order) {
      openedOrderIdRef.current = null;
      setLiveOpenNotice('');
      setModalSection('details');
      return;
    }

    const orderId = order.id;
    openedOrderIdRef.current = orderId;
    // Tabą resetinam čia, ne po cloud fetch — kitaip Klipai numeta atgal, jei spaudi kol kraunasi.
    setModalSection('details');

    let cancelled = false;

    const loadOrderForm = async () => {
      let specPrice = await SupabaseService.getOrderSpecPrice(orderId);
      if (cancelled) return;

      let latest = order;
      if (isTestOrder(order)) {
        try {
          const response = await fetch(
            `/api/play-cloud/orders/${encodeURIComponent(orderId)}`,
            { credentials: 'same-origin', cache: 'no-store' }
          );
          if (response.ok) {
            const cloud = (await response.json()) as Order;
            if (cloud?.id) latest = cloud;
          }
        } catch {
          latest = order;
        }
      }
      if (cancelled) return;
      if (latest !== order) onOrderUpdated?.(latest);
      // Play'aus hub kopija (test-hub-…) rankinės kainos neturi – imam hub užsakymo spec. kainą.
      const hubOrderId = String(latest.details?.hubOrderId || '').trim();
      if ((specPrice == null || specPrice <= 0) && hubOrderId && hubOrderId !== orderId) {
        try {
          specPrice = await SupabaseService.getOrderSpecPrice(hubOrderId);
        } catch {
          specPrice = null;
        }
        if (cancelled) return;
      }
      const hasSpecPrice = specPrice != null && specPrice > 0;
      setIsSpecOrder(hasSpecPrice);
      setSpecOrderPanelOpen(hasSpecPrice);

      setFormData({
        client: latest.client,
        agency: latest.agency,
        invoice_id: latest.invoice_id,
        from: latest.from,
        to: latest.to,
        final_price: hasSpecPrice ? Number(specPrice) : resolveOrderPrice(latest) || 0,
        approved: latest.approved,
        media_received: latest.media_received,
        viaduct: latest.viaduct,
      });
      setLiveState({ status: 'idle' });
      setLiveOpenNotice('');
      let reconciled = getOrderLiveState(latest);
      try {
        const result = await reconcileOrderLiveState(latest);
        reconciled = result.state;
        if (!cancelled && result.notice) setLiveOpenNotice(result.notice);
      } catch {
        if (!cancelled) {
          setLiveOpenNotice('Live būsena nekeista. Užsakymą galima redaguoti.');
        }
      }
      if (cancelled) return;
      setLiveState(reconciled);
      if (
        reconciled.status === 'idle' &&
        latest.details?.live?.status === 'live' &&
        isTestOrder(latest)
      ) {
        const updated = getTestOrder(orderId);
        if (updated) onOrderUpdated?.(updated);
      }
    };

    void loadOrderForm().finally(() => {
      if (!cancelled) setLiveReadyFor(orderId);
    });
    if (!isTestOrder(order) && !playSandbox) {
      void (async () => {
        try {
          const quoteData =
            (await PocketBaseService.getQuoteByOrderId(orderId)) ??
            (await PocketBaseService.getQuoteByOrderId(order.invoice_id));
          if (!cancelled) setQuote(quoteData);
        } catch {
          if (!cancelled) setQuote(null);
        }
      })();
    } else if (!cancelled) {
      setQuote(null);
    }
    billingPeriodsSavedRef.current = '[]';
    setBillingPeriods([]);
    setCustomBillingPeriodsEnabled(false);
    setBillingPeriodsPanelOpen(false);
    void (async () => {
      try {
        let entries = await SupabaseService.getOrderBillingPeriod(orderId);
        if (!cancelled) billingPeriodsSavedRef.current = billingPeriodsSignature(entries);
        // Play'aus hub kopija (test-hub-…) savo periodų dar neturi – paimam hub užsakymo periodus.
        const hubOrderId = String(order.details?.hubOrderId || '').trim();
        if (entries.length === 0 && hubOrderId && hubOrderId !== orderId) {
          entries = await SupabaseService.getOrderBillingPeriod(hubOrderId);
        }
        if (cancelled) return;
        setBillingPeriods(entries);
        setCustomBillingPeriodsEnabled(entries.length > 0);
      } catch (error) {
        console.error('Failed to load billing periods:', error);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tik naujam orderio ID, ne kiekvienam plano patch'ui
  }, [isOpen, order?.id]);

  useEffect(() => {
    if (!isOpen || !order) return;
    if (openedOrderIdRef.current !== order.id) return;

    setFormData((prev) => {
      const nextPrice = isSpecOrder ? prev.final_price : resolveOrderPrice(order) || 0;
      if (
        prev.client === order.client &&
        prev.agency === order.agency &&
        prev.invoice_id === order.invoice_id &&
        prev.from === order.from &&
        prev.to === order.to &&
        prev.approved === order.approved &&
        prev.media_received === order.media_received &&
        prev.viaduct === order.viaduct &&
        prev.final_price === nextPrice
      ) {
        return prev;
      }
      return {
        ...prev,
        client: order.client,
        agency: order.agency,
        invoice_id: order.invoice_id,
        from: order.from,
        to: order.to,
        approved: order.approved,
        media_received: order.media_received,
        viaduct: order.viaduct,
        final_price: nextPrice,
      };
    });
  }, [isOpen, order, isSpecOrder]);

  useEffect(() => {
    if (!order || !isOpen || isAgency || isSpecOrder || isTestOrder(order) || playSandbox) return;

    let cancelled = false;
    void PocketBaseService.syncOrderPriceIfNeeded(order).then((synced) => {
      if (cancelled) return;
      if (Math.abs(synced.final_price - (order.final_price || 0)) >= 0.01) {
        setFormData((prev) => ({ ...prev, final_price: synced.final_price }));
        onOrderUpdated?.(synced);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [order, isOpen, isAgency, isSpecOrder, onOrderUpdated, playSandbox]);

  useEffect(() => {
    if (!isOpen || !order || isAgency) {
      setExportPartners([]);
      setExportPartnersLoading(false);
      setCatalogManualMedia(null);
      return;
    }

    let cancelled = false;
    setCatalogManualMedia(null);

    const loadExportPartners = async () => {
      const hadPartners = exportPartners.length > 0;
      if (!hadPartners) setExportPartnersLoading(true);
      try {
        let screenIds = [...new Set(order.screens?.filter(Boolean) || [])];
        const planRows = order.details?.plan?.screenRows || [];
        if (screenIds.length === 0 && planRows.length === 0 && !isLocalTest && !playSandbox) {
          const fullOrder = await PocketBaseService.getOrder(order.id);
          screenIds = [...new Set(fullOrder.screens?.filter(Boolean) || [])];
        }

        if (screenIds.length === 0 && planRows.length === 0) {
          if (!cancelled) {
            setExportPartners([]);
            setCatalogManualMedia(false);
          }
          return;
        }

        if (isLocalTest || playSandbox) {
          const response = await fetch('/api/play-screen-catalog', { cache: 'no-store' });
          const catalog = response.ok ? await response.json() : [];
          const catalogRows = Array.isArray(catalog) ? catalog : [];
          const list = playExportPartnersFromPlan(screenIds, planRows, catalogRows);
          if (!cancelled) {
            setExportPartners(list);
            exportPartnersCache.set(order.id, list);
            setCatalogManualMedia(
              playSandbox && orderUsesManualMediaMark(screenIds, planRows, catalogRows)
            );
          }
          return;
        }

        const [screensMap, partners] = await Promise.all([
          PocketBaseService.getScreensWithPartner(screenIds),
          PocketBaseService.getPartners(),
        ]);
        const partnerById = new Map(partners.map((p) => [p.id, p]));
        const screenCountByPartner = new Map<string, number>();

        for (const screenId of screenIds) {
          const partnerId = screensMap[screenId]?.partner;
          if (!partnerId) continue;
          screenCountByPartner.set(partnerId, (screenCountByPartner.get(partnerId) || 0) + 1);
        }

        const list: OrderExportPartner[] = [];
        for (const [partnerId, screenCount] of screenCountByPartner) {
          const partner = partnerById.get(partnerId);
          if (!partner) continue;
          list.push({
            id: partner.id,
            name: partner.name,
            slug: partner.slug || partner.name.toLowerCase(),
            screenCount,
          });
        }

        list.sort((a, b) => a.name.localeCompare(b.name, 'lt'));
        if (!cancelled) {
          setExportPartners(list);
            exportPartnersCache.set(order.id, list);
          setCatalogManualMedia(null);
        }
      } catch {
        if (!cancelled) {
          setExportPartners([]);
          setCatalogManualMedia(null);
        }
      } finally {
        if (!cancelled) setExportPartnersLoading(false);
      }
    };

    loadExportPartners();
    return () => {
      cancelled = true;
    };
  }, [isOpen, isAgency, order?.id, exportScreenIdsKey, planOwnerKey, isLocalTest, playSandbox]);

  useEffect(() => {
    if (!isOpen || !order || !isAgency) {
      setCityOtsRows([]);
      return;
    }

    let cancelled = false;
    const loadOts = async () => {
      setOtsLoading(true);
      try {
        const { campaignOrder, screens, bundles } = await loadCampaignExportData(order.id);
        if (!cancelled) setCityOtsRows(computeCityOtsBreakdown(campaignOrder, screens, bundles));
      } catch {
        if (!cancelled) setCityOtsRows([]);
      } finally {
        if (!cancelled) setOtsLoading(false);
      }
    };
    loadOts();
    return () => {
      cancelled = true;
    };
  }, [isOpen, order, isAgency]);

  const invoiceStatusToggleDisabled = useMemo(
    () => (order ? invoiceToggleRequiresBillingMonth(order, billingContext) : false),
    [order, billingContext]
  );

  const loadInvoiceStatus = useCallback(async () => {
    if (!order) return;

    try {
      if (billingContext) {
        const statusMap = await SupabaseService.getMonthInvoiceStatuses([order], billingContext);
        const status = statusMap[order.id];
        setInvoiceStatus({
          invoice_issued: readInvoiceStatusField(order, status, 'invoice_issued'),
          invoice_sent: readInvoiceStatusField(order, status, 'invoice_sent'),
        });
        return;
      }

      const statusMap = await SupabaseService.getInvoiceStatuses([order.id]);
      const status = statusMap[order.id];
      setInvoiceStatus({
        invoice_issued: readInvoiceStatusField(order, status, 'invoice_issued'),
        invoice_sent: readInvoiceStatusField(order, status, 'invoice_sent'),
      });
    } catch (error) {
      console.error('Error loading invoice status:', error);
      setInvoiceStatus({
        invoice_issued: readInvoiceStatusField(order, null, 'invoice_issued'),
        invoice_sent: false,
      });
    } finally {
      setInvoiceReadyFor(order.id);
    }
  }, [order, billingContext]);

  useEffect(() => {
    if (isOpen) {
      const modalElement = document.querySelector('[role="dialog"]') as HTMLElement;
      if (modalElement) {
        modalElement.focus();
      }
    }
  }, [isOpen]);

  const loadComments = useCallback(async () => {
    if (!order) return;
    try {
      const commentsData = await SupabaseService.getComments(order.id, {
        visibility: isAgency ? 'agency' : undefined,
      });
      const sortedComments = commentsData.sort((a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setComments(sortedComments);
    } catch {
      console.error('Error loading comments');
    }
  }, [order, isAgency]);

  const loadReminders = useCallback(async () => {
    if (!order) return;
    try {
      const remindersData = await SupabaseService.getReminders(order.id, {
        visibility: collaborationScope,
      });
      setReminders(remindersData);
    } catch {
      console.error('Error loading reminders');
    }
  }, [order, collaborationScope]);

  const loadPrintScreens = useCallback(async () => {
    if (!order) return;
    try {
      const printScreensData = await SupabaseService.getPrintscreensForOrder(
        order.id,
        collaborationScope
      );
      setPrintScreens(printScreensData);
      setPendingPrintscreens([]);
    } catch {
      console.error('Error loading print screens');
    }
  }, [order, collaborationScope]);

  const loadPartnerDeliveryStatuses = useCallback(async (orderId: string) => {
    try {
      const res = await fetch(
        `/api/partner-plans/status?orderId=${encodeURIComponent(orderId)}`
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        statuses?: Array<{
          partnerId: string;
          sent: boolean;
          confirmed: boolean;
          stage: string;
        }>;
        sentPackage?: { clipUrl?: string; note?: string; sentAt?: string } | null;
      };
      const map: Record<
        string,
        {
          plan?: { sent: boolean; confirmed: boolean };
          clips?: { sent: boolean; confirmed: boolean };
        }
      > = {};
      for (const row of data.statuses || []) {
        if (row.stage !== 'plan' && row.stage !== 'clips') continue;
        const current = map[row.partnerId] || {};
        current[row.stage] = {
          sent: row.sent,
          confirmed: row.confirmed,
        };
        map[row.partnerId] = current;
      }
      setPartnerDeliveryById(map);
      return data.sentPackage ?? null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !order || isAgency) {
      setPartnerDeliveryById({});
      return;
    }
    const orderId = order.id;
    let cancel = false;
    const pull = () => {
      void loadPartnerDeliveryStatuses(orderId).then((sent) => {
        if (cancel) return;
        setDeliveryReadyFor(orderId);
        if (!sent?.clipUrl) return;
        if (partnerPackageLoadedFor.current === orderId) return;
        partnerPackageLoadedFor.current = orderId;
        setClipsUrl((current) => (current.trim() ? current : sent.clipUrl || ''));
        setDeliveryNote((current) => (current.trim() ? current : sent.note || ''));
        setPartnerPackageSentAt((current) => current || sent.sentAt || '');
      });
    };
    pull();
    const timer = window.setInterval(pull, 30_000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [isOpen, order?.id, isAgency, loadPartnerDeliveryStatuses]);

  useEffect(() => {
    if (order && isOpen) {
      loadComments();
      loadInvoiceStatus();

      const timer = setTimeout(() => {
        loadReminders();
        loadPrintScreens();
      }, 500);

      return () => clearTimeout(timer);
    }
  }, [order, isOpen, isAgency, loadComments, loadReminders, loadPrintScreens, loadInvoiceStatus, billingContext]);

  useEffect(() => {
    if (!isOpen) {
      setAtaskaitaOpen(false);
      setDeleteConfirmOpen(false);
      setDeleting(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!deleteConfirmOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (!deleteConfirmRef.current?.contains(event.target as Node)) {
        setDeleteConfirmOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [deleteConfirmOpen]);

  useEffect(() => {
    setClipsUrl('');
    setDeliveryNote('');
    setPartnerPackageSentAt('');
    partnerPackageLoadedFor.current = '';
  }, [order?.id]);

  useEffect(() => {
    if (!formData.approved) setAtaskaitaOpen(false);
  }, [formData.approved]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('[data-nested-dialog="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (deleteConfirmOpen) {
        setDeleteConfirmOpen(false);
        return;
      }
      if (mediaCheckOpen) {
        setMediaCheckOpen(false);
        return;
      }
      if (ataskaitaOpen) {
        setAtaskaitaOpen(false);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [isOpen, onClose, ataskaitaOpen, deleteConfirmOpen, mediaCheckOpen]);

  const handleInputChange = (field: keyof Order, value: string | number | boolean) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
    if (!isLocalTest || !order) return;
    if (field !== 'client' && field !== 'from' && field !== 'to') return;
    const fresh = getTestOrder(order.id) || (order as TestOrder);
    if (field === 'client') {
      const client = String(value);
      if (client === fresh.client) return;
      upsertTestOrder({ ...fresh, client });
      return;
    }
    const date = String(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    if (date === String(fresh[field] || '')) return;
    const next = { ...fresh, [field]: date };
    const planChangedAt = resolvePlanChangedAt(fresh, next, new Date().toISOString());
    upsertTestOrder({
      ...next,
      details: {
        ...(fresh.details || {}),
        ...(planChangedAt ? { planChangedAt } : {}),
        isTest: true,
      },
    });
  };

  const handleToggleManualMedia = () => {
    if (!order || isAgency) return;
    const next = !formData.media_received;
    handleInputChange('media_received', next);
    if (!isLocalTest) return;
    const fresh = getTestOrder(order.id) || (order as TestOrder);
    const saved = upsertTestOrder({
      ...fresh,
      media_received: next,
    });
    onOrderUpdated?.(saved);
  };

  const handleUpdateLive = async () => {
    if (!order || isAgency || liveUpdating || liveState.status !== 'live') return;
    setLiveUpdating(true);
    try {
      const liveOrder = {
        ...(isLocalTest ? getTestOrder(order.id) || order : order),
        client: String(formData.client ?? order.client),
        from: String(formData.from ?? order.from),
        to: String(formData.to ?? order.to),
      };
      const result = await publishOrderLive(liveOrder);
      setLiveState(result.live);
      skipLiveDirtyRef.current = true;
      liveContentKeyRef.current = liveContentKey;
      setLiveDirty(false);
      setLiveReceipt({ server: true, player: false });
      handleInputChange('media_received', true);
      if (isLocalTest) {
        const updated = getTestOrder(order.id);
        if (updated) onOrderUpdated?.(updated);
      } else {
        onOrderUpdated?.({
          ...order,
          media_received: true,
          details: {
            ...(order.details || {}),
            live: result.live,
          },
        });
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Nepavyko atnaujinti ekranuose.');
    } finally {
      setLiveUpdating(false);
    }
  };

  /** Patvirtinus — iškart įrašom (test); nuimant — tik po sėkmingo Live atšaukimo. */
  const handleApprovedChange = (nextApproved: boolean) => {
    if (!order || approvalBusy) return;

    if (nextApproved) {
      handleInputChange('approved', true);
      if (isLocalTest) {
        const fresh = getTestOrder(order.id) || (order as TestOrder);
        const saved = upsertTestOrder({ ...fresh, approved: true });
        onOrderUpdated?.(saved);
      } else {
        onOrderUpdated?.({ ...order, approved: true });
      }
      void setPlayPublicPlanLock(order.id, true);
      return;
    }

    if (!formData.approved && liveState.status !== 'live') return;

    const previousLive = liveState;
    setApprovalBusy(true);
    void (async () => {
      try {
        if (isLocalTest) {
          await unpublishOrderLive({ ...order, approved: false });
          const updated = getTestOrder(order.id);
          if (updated) onOrderUpdated?.(updated);
        } else {
          await unpublishOrderFromPlayer(order.id);
          onOrderUpdated?.({
            ...order,
            approved: false,
            details: {
              ...(order.details || {}),
              live: { status: 'idle' },
            },
          });
        }
        handleInputChange('approved', false);
        setLiveState({ status: 'idle' });
        if (modalSection === 'clips') {
          setModalSection('details');
        }
        await setPlayPublicPlanLock(order.id, false);
      } catch (err) {
        handleInputChange('approved', true);
        setLiveState(previousLive);
        window.alert(
          err instanceof Error ? err.message : 'Nepavyko nuimti nuo ekranų — patvirtinimas paliktas.'
        );
      } finally {
        setApprovalBusy(false);
      }
    })();
  };

  const handleToggleInvoiceStatus = async (
    field: 'invoice_issued' | 'invoice_sent',
    value: boolean
  ) => {
    if (!order) return;

    if (invoiceToggleRequiresBillingMonth(order, billingContext)) {
      return;
    }

    const previousStatus = { ...invoiceStatus };
    const nextStatus = nextInvoiceStatusOnToggle(invoiceStatus, field, value);
    setInvoiceStatus(nextStatus);

    try {
      if (multiMonthOrder && billingContext?.month && billingContext.year) {
        await SupabaseService.persistInvoiceStatusToggle(order, billingContext, nextStatus);
        return;
      }

      if (!multiMonthOrder) {
        await SupabaseService.upsertInvoiceStatus(order.id, nextStatus);
      }
    } catch (error) {
      console.error('Error updating invoice status:', error);
      setInvoiceStatus(previousStatus);
    }
  };

  const handleSave = async () => {
    if (!order) return;

    if (customBillingPeriodsEnabled && billingPeriods.length > 0) {
      const periodError = validateBillingPeriods(
        billingPeriods,
        formData.from ?? order.from,
        formData.to ?? order.to
      );
      if (periodError) {
        alert(periodError);
        return;
      }
    }
    
    setLoading(true);
    try {
      if (isLocalTest) {
        const fresh = getTestOrder(order.id) || (order as TestOrder);
        const nextApproved =
          typeof formData.approved === 'boolean' ? formData.approved : fresh.approved;
        const nextLive: OrderLiveState =
          nextApproved && liveState.status === 'live' ? liveState : { status: 'idle' };
        const tookDown =
          !nextApproved &&
          (fresh.details?.live?.status === 'live' || liveState.status === 'live');
        if (tookDown) {
          await unpublishOrderFromPlayer(order.id);
        }
        const nextFrom = String(formData.from ?? fresh.from);
        const nextTo = String(formData.to ?? fresh.to);
        const nextIntensity = formData.intensity ?? fresh.intensity;
        const planChangedAt = resolvePlanChangedAt(
          fresh,
          { ...fresh, from: nextFrom, to: nextTo, intensity: nextIntensity },
          new Date().toISOString()
        );
        const saved = upsertTestOrder({
          ...fresh,
          client: String(formData.client ?? fresh.client),
          agency: fresh.agency,
          invoice_id: fresh.invoice_id,
          approved: nextApproved,
          from: nextFrom,
          to: nextTo,
          media_received: !!formData.media_received,
          final_price: Number(formData.final_price ?? fresh.final_price) || 0,
          invoice_sent: invoiceStatus.invoice_sent,
          invoice_issued: invoiceStatus.invoice_issued,
          intensity: nextIntensity,
          screens: fresh.screens,
          grid: fresh.grid,
          clip_duration: fresh.clip_duration ?? fresh.details?.plan?.clip_duration ?? 10,
          viaduct_frequency:
            fresh.viaduct_frequency ?? fresh.details?.plan?.viaductFrequency ?? 1,
          on_sale_screens: fresh.on_sale_screens || [],
          on_sale_discount: fresh.on_sale_discount ?? 0,
          hidden_screens: fresh.hidden_screens || [],
          viaduct: typeof formData.viaduct === 'boolean' ? formData.viaduct : fresh.viaduct,
          details: {
            ...(fresh.details || {}),
            ...(planChangedAt ? { planChangedAt } : {}),
            isTest: true,
            discount: fresh.details?.discount ?? 80,
            total: Number(formData.final_price ?? fresh.final_price) || 0,
            finalPrice: Number(formData.final_price ?? fresh.final_price) || 0,
            live: nextLive,
            clockOverlay:
              formData.details?.clockOverlay ?? fresh.details?.clockOverlay,
          },
        });
        if (!isAgency) {
          const nextPeriods = customBillingPeriodsEnabled ? billingPeriods : [];
          const signature = billingPeriodsSignature(nextPeriods);
          if (signature !== billingPeriodsSavedRef.current) {
            try {
              await SupabaseService.replaceOrderBillingPeriods(order.id, nextPeriods);
              billingPeriodsSavedRef.current = signature;
            } catch (periodError) {
              console.error('Failed to save billing periods:', periodError);
              alert('Nepavyko išsaugoti aktyvių periodų.');
            }
          }
        }
        onOrderUpdated?.(saved);
        if (tookDown || (saved.details?.barter && saved.details.live?.status === 'live')) {
          try {
            await syncLiveBarters();
          } catch (error) {
            alert(error instanceof Error ? error.message : 'Barterio valandų atnaujinti nepavyko.');
          }
        }
        onClose();
        return;
      }

      if (playSandbox) return;

      const nextApproved =
        typeof formData.approved === 'boolean' ? formData.approved : order.approved;
      const wasApproved = !!order.approved;
      const orderPayload = { ...formData };
      delete orderPayload.invoice_sent;

      let specManualPrice: number | null = null;
      if (!isAgency) {
        if (isSpecOrder) {
          specManualPrice = Number(formData.final_price);
          if (!specManualPrice || specManualPrice <= 0) {
            alert('Įveskite spec. užsakymo kainą (didesnę už 0).');
            return;
          }
          await SupabaseService.upsertOrderSpecPrice(order.id, specManualPrice);
          delete orderPayload.final_price;
        } else {
          await SupabaseService.deleteOrderSpecPrice(order.id);
        }
      }

      const updatedOrder = await PocketBaseService.updateOrder(order.id, orderPayload);
      const displayOrder =
        isSpecOrder && specManualPrice != null
          ? { ...updatedOrder, final_price: specManualPrice, is_spec_order: true }
          : { ...updatedOrder, is_spec_order: false };

      try {
        if (multiMonthOrder && billingContext?.month && billingContext.year) {
          await SupabaseService.persistInvoiceStatusToggle(order, billingContext, invoiceStatus);
        } else if (!multiMonthOrder) {
          await SupabaseService.upsertInvoiceStatus(order.id, {
            invoice_issued: invoiceStatus.invoice_issued,
            invoice_sent: invoiceStatus.invoice_sent,
          });
        }
      } catch (invoiceError) {
        // Do not block order save if Supabase invoice status is temporarily unavailable.
        console.error('Failed to save invoice status:', invoiceError);
      }

      if (!isAgency) {
        try {
          await SupabaseService.replaceOrderBillingPeriods(
            order.id,
            customBillingPeriodsEnabled ? billingPeriods : []
          );
        } catch (periodError) {
          console.error('Failed to save billing periods:', periodError);
        }
      }

      // Track approval moment in Supabase when status changes from not approved to approved.
      if (!wasApproved && nextApproved) {
        try {
          await SupabaseService.addApprovalEvent({
            order_id: displayOrder.id,
            snapshot_client: displayOrder.client,
            snapshot_amount: displayOrder.final_price,
          });
        } catch (approvalError) {
          // Do not block order updates if Supabase approval events are not configured yet.
          console.error('Failed to save approval event:', approvalError);
        }
      }

      onOrderUpdated?.(displayOrder);
      if (nextApproved !== wasApproved) {
        void setPlayPublicPlanLock(order.id, nextApproved);
      }
      onClose();
    } catch {
      console.error('Error updating order');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!order || deleting) return;
    setDeleting(true);
    try {
      if (isLocalTest) {
        await unpublishOrderLive(order);
        deleteTestOrder(order.id);
        onOrderUpdated?.(order);
        onClose();
        return;
      }
      if (playSandbox) {
        setDeleting(false);
        return;
      }
      await PocketBaseService.deleteOrder(order.id);
      onOrderUpdated?.(order);
      onClose();
    } catch {
      console.error('Error deleting order');
      setDeleting(false);
      setDeleteConfirmOpen(false);
    }
  };

  const handleAddComment = async () => {
    if (!order || !newComment.trim()) return;
    
    try {
      const comment = await SupabaseService.addComment({
        order_id: order.id,
        text: newComment.trim(),
        visibility: isAgency ? 'agency' : 'internal',
      });
      setComments(prev => [comment, ...prev]);
      setNewComment('');
      
      // Clear contentEditable element
      const contentEditableElement = document.querySelector('[contenteditable="true"]') as HTMLElement;
      if (contentEditableElement) {
        contentEditableElement.textContent = '';
      }
    } catch (error) {
      console.error('Error adding comment:', error);
    }
  };

  const handleStartEditComment = (comment: Comment) => {
    setEditingCommentId(comment.id);
    setEditingCommentText(comment.text || '');
  };

  const handleCancelEditComment = () => {
    setEditingCommentId(null);
    setEditingCommentText('');
  };

  const handleSaveEditedComment = async (commentId: string) => {
    const nextText = editingCommentText.trim();
    if (!nextText) return;

    try {
      const updated = await SupabaseService.updateComment(commentId, nextText);
      setComments(prev => prev.map(c => (c.id === commentId ? { ...c, ...updated } : c)));
      handleCancelEditComment();
    } catch {
      console.error('Error updating comment');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await SupabaseService.deleteComment(commentId);
      setComments(prev => prev.filter(c => c.id !== commentId));
      if (editingCommentId === commentId) {
        handleCancelEditComment();
      }
    } catch {
      console.error('Error deleting comment');
    }
  };

  const handleAddReminder = async () => {
    if (!order || !reminderDate || !reminderMessage.trim()) return;
    
    try {
      const reminder = await SupabaseService.addReminder(
        order.id,
        {
          due_date: reminderDate,
          title: reminderMessage.trim(),
          is_completed: false,
        },
        collaborationScope
      );
      setReminders(prev => [...prev, reminder]);
      setReminderDate('');
      setReminderMessage('');
    } catch {
      console.error('Error adding reminder');
      const tempReminder = {
          id: `temp-${Date.now()}`,
          due_date: reminderDate,
          title: reminderMessage.trim(),
          is_completed: false,
          order_id: order.id,
          created_at: new Date().toISOString()
        } as Reminder;
      
      setReminders(prev => [...prev, tempReminder]);
      setReminderDate('');
      setReminderMessage('');
    }
  };

  const handleDeleteReminder = async (reminderId: string) => {
    try {
      await SupabaseService.deleteReminder(reminderId);
      setReminders(prev => prev.filter(r => r.id !== reminderId));
    } catch {
      console.error('Error deleting reminder');
    }
  };

  const isSpreadsheetAttachment = (f: FileAttachment) => {
    const ft = (f.file_type || '').toLowerCase();
    const name = (f.filename || '').toLowerCase();
    if (name.endsWith('.xls') || name.endsWith('.xlsx')) return true;
    return (
      ft === 'application/vnd.ms-excel' ||
      ft === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      ft.includes('spreadsheetml')
    );
  };

  const handlePrintscreenView = async (printscreen: FileAttachment) => {
    if (isSpreadsheetAttachment(printscreen)) {
      try {
        const res = await fetch(printscreen.file_url);
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = printscreen.filename || 'ataskaita.xlsx';
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(objectUrl);
      } catch {
        window.open(printscreen.file_url, '_blank');
      }
      return;
    }
    window.open(printscreen.file_url, '_blank');
  };

  const handleAttachmentFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const files = Array.from(input.files ?? []);
    if (!files.length || !order) return;

    const acceptFile = (file: File) => {
      const t = (file.type ?? '').toLowerCase();
      const n = file.name.toLowerCase();
      if (t.startsWith('image/')) return true;
      if (/\.xlsx?$/i.test(file.name)) return true;
      if (t === 'application/vnd.ms-excel') return true;
      if (t.includes('spreadsheetml') || t.includes('ms-excel')) return true;
      if (t === 'application/octet-stream' && /\.xlsx?$/i.test(file.name)) return true;
      if (t === 'application/zip' && n.endsWith('.xlsx')) return true;
      return false;
    };

    setAttachmentUploading(true);
    try {
      for (const file of files) {
        if (!acceptFile(file)) continue;
        try {
          const uploadedFile = await SupabaseService.uploadPrintscreen(
            order.id,
            file,
            collaborationScope
          );
          setPendingPrintscreens((prev) => [...prev, uploadedFile]);
        } catch (err) {
          console.error('Error uploading attachment', file.name, err);
        }
      }
    } finally {
      setAttachmentUploading(false);
      input.value = '';
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items || !order) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        
        const file = item.getAsFile();
        if (!file) continue;

        try {
          const uploadedFile = await SupabaseService.uploadPrintscreen(
            order.id,
            file,
            collaborationScope
          );
          
          setPendingPrintscreens(prev => [...prev, uploadedFile]);
          
        } catch {
          console.error('Error uploading printscreen');
        }
      }
    }
  };

  const formatDateForDisplay = (dateString: string) => {
    try {
      return formatDateInputValue(dateString);
    } catch {
      return dateString;
    }
  };

  const calculateWeek = (dateString: string) => {
    try {
      const date = new Date(dateString);
      const jan4 = new Date(date.getFullYear(), 0, 4);
      const jan4Weekday = jan4.getDay() || 7;
      const week1Start = new Date(jan4);
      week1Start.setDate(jan4.getDate() - jan4Weekday + 1);
      
      const daysFromWeek1 = Math.floor((date.getTime() - week1Start.getTime()) / (24 * 60 * 60 * 1000));
      const isoWeekNumber = Math.ceil((daysFromWeek1 + 1) / 7);
      
      return `W${isoWeekNumber}`;
    } catch {
      return '';
    }
  };

  const calculateMonthlyDistribution = (fromDate: string, toDate: string, totalAmount: number) => {
    try {
      if (!fromDate || !toDate || !totalAmount) return [];
      const start = parseDateOnlyLocal(fromDate);
      const end = parseDateOnlyLocal(toDate);
      
      if (!start || !end || isNaN(start.getTime()) || isNaN(end.getTime())) {
        return [];
      }
      
      let manualDayCount = 0;
      let checkDate = new Date(start);
      while (checkDate <= end) {
        manualDayCount++;
        const nextCheckDate = new Date(checkDate);
        nextCheckDate.setDate(nextCheckDate.getDate() + 1);
        checkDate = nextCheckDate;
      }
      
      const monthlyDistribution: Array<{
        month: string;
        year: number;
        days: number;
        amount: number;
        monthName: string;
      }> = [];
      
      const monthNames = [
        'sausis', 'vasaris', 'kovas', 'balandis', 'gegužė', 'birželis',
        'liepa', 'rugpjūtis', 'rugsėjis', 'spalis', 'lapkritis', 'gruodis'
      ];
      
              const currentDate = new Date(start);
      const endDate = new Date(end);
      
      while (currentDate <= endDate) {
        const month = currentDate.getMonth() + 1;
        const year = currentDate.getFullYear();
        const monthKey = `${year}-${month}`;
        
        let monthEntry = monthlyDistribution.find(m => m.month === monthKey);
        
        if (!monthEntry) {
          monthEntry = {
            month: monthKey,
            year: year,
            days: 0,
            amount: 0,
            monthName: monthNames[month - 1]
          };
          monthlyDistribution.push(monthEntry);
        }
        
        monthEntry.days++;
        currentDate.setDate(currentDate.getDate() + 1);
      }
      
      monthlyDistribution.forEach(month => {
        month.amount = (month.days / manualDayCount) * totalAmount;
      });
      
      return monthlyDistribution.map(m => ({
        month: parseInt(m.month.split('-')[1]),
        year: m.year,
        monthName: m.monthName,
        days: m.days,
        amount: m.amount
      }));
    } catch {
      console.error('Error in calculateMonthlyDistribution');
      return [];
    }
  };
  
  const startWeek = formData.from ? calculateWeek(formData.from) : '';
  const endWeek = formData.to ? calculateWeek(formData.to) : '';
  const weeksDisplay = startWeek && endWeek ? `${startWeek} → ${endWeek}` : startWeek || endWeek || '';
  const sumPeriods =
    customBillingPeriodsEnabled && billingPeriods.length > 0
      ? billingPeriods
      : billingPeriodsFromOrder(order);
  const monthlySums =
    formData.from && formData.to && formData.final_price
      ? hasActiveBillingPeriods(sumPeriods)
        ? getBillableMonthlyDistribution(
            formData.from,
            formData.to,
            formData.final_price,
            sumPeriods
          ).map((entry) => ({
            ...entry,
            monthName: [
              'sausis',
              'vasaris',
              'kovas',
              'balandis',
              'gegužė',
              'birželis',
              'liepa',
              'rugpjūtis',
              'rugsėjis',
              'spalis',
              'lapkritis',
              'gruodis',
            ][entry.month - 1] ?? '',
          }))
        : calculateMonthlyDistribution(formData.from, formData.to, formData.final_price)
      : [];

  useEffect(() => {
    if (!isOpen || !order?.id) {
      setClientShareUrl('');
      setClientLinkCopied(false);
      return;
    }
    const origin = window.location.origin;
    const localToken = String(
      order.details?.publicToken ||
        (isLocalTest ? getTestOrder(order.id)?.details?.publicToken : '') ||
        ''
    ).trim();
    if (localToken) {
      setClientShareUrl(buildClientCampaignShareUrl(localToken, origin));
      return;
    }
    let cancelled = false;
    setClientShareUrl('');
    void fetch(`/api/play-campaigns?orderId=${encodeURIComponent(order.id)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((record: { token?: string } | null) => {
        if (cancelled) return;
        const token = String(record?.token || '').trim();
        setClientShareUrl(token ? buildClientCampaignShareUrl(token, origin) : '');
      })
      .catch(() => {
        if (!cancelled) setClientShareUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isLocalTest, order?.id, order?.details?.publicToken]);

  const handleCopyClientLink = async () => {
    if (!clientShareUrl) return;
    try {
      await navigator.clipboard.writeText(clientShareUrl);
      setClientLinkCopied(true);
      setClientLinkFlash((flash) => flash + 1);
      window.setTimeout(() => setClientLinkCopied(false), 1200);
    } catch {
      setClientLinkCopied(false);
    }
  };

  const handlePartnerPlanExcelExport = async (partner: OrderExportPartner) => {
    if (!order) return;
    setExportError(null);
    setExportingPartnerId(partner.id);
    try {
      const { campaignOrder, screens, bundles, fullOrder } = await loadCampaignExportData(
        order.id
      );

      await downloadReklamosPlanas({
        order: campaignOrder,
        partnerId: partner.id,
        partnerName: partner.name,
        screens,
        bundles,
        waves: firstCampaignWaves(fullOrder, order),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Nepavyko sugeneruoti Excel failo';
      setExportError(message);
    } finally {
      setExportingPartnerId(null);
    }
  };

  const handleCombinedPlanExcelExport = async () => {
    if (!order) return;
    setExportError(null);
    setExportingCombined(true);
    try {
      const { campaignOrder, screens, bundles, fullOrder } = await loadCampaignExportData(
        order.id
      );
      await downloadReklamosPlanasCombined({
        order: campaignOrder,
        screens,
        bundles,
        waves: firstCampaignWaves(fullOrder, order),
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Nepavyko sugeneruoti bendro Excel failo';
      setExportError(message);
    } finally {
      setExportingCombined(false);
    }
  };

  const handleSendPartnerPackage = async () => {
    if (!order || exportPartners.length === 0) return;
    const url = clipsUrl.trim();
    if (!url) {
      setExportError('Įklijuokite video nuorodą (WeTransfer ir pan.)');
      return;
    }
    setExportError(null);
    setSendingPartnerPlans(true);
    try {
      const res = await fetch('/api/partner-plans/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          clipUrl: url,
          note: deliveryNote.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        sent?: number;
        errors?: number;
        results?: Array<{ partnerName: string; status: string; error?: string }>;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Nepavyko išsiųsti plano ir klipų');
      }
      await loadPartnerDeliveryStatuses(order.id);
      if ((data.sent || 0) > 0) {
        partnerPackageLoadedFor.current = order.id;
        setPartnerPackageSentAt(new Date().toISOString());
      }
      if ((data.errors || 0) > 0) {
        const firstErr = data.results?.find((r) => r.status === 'error');
        setExportError(
          firstErr?.error ||
            `Išsiųsta ${data.sent || 0}, klaidų: ${data.errors}`
        );
      }
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Nepavyko išsiųsti plano ir klipų'
      );
    } finally {
      setSendingPartnerPlans(false);
    }
  };

  const isOrderApproved = formData.approved ?? order?.approved ?? false;
  const manualMedia =
    playSandbox &&
    (catalogManualMedia ??
      (order
        ? orderUsesManualMediaMark(order.screens || [], order.details?.plan?.screenRows || [])
        : false));
  const endedCampaign = Boolean(order && isOrderCampaignEnded(order));
  const showLiveNotPressedAlert =
    playSandbox &&
    !endedCampaign &&
    !manualMedia &&
    !(order && playOrderSkipsLiveAlert(order)) &&
    shouldAlertApprovedMediaWithoutLive({
      approved: !!isOrderApproved,
      live: liveState.status === 'live',
      media: operatorMediaFlag(
        {
          approved: !!isOrderApproved,
          media_received: !!(
            typeof formData.media_received === 'boolean'
              ? formData.media_received
              : order?.media_received
          ),
          details: formData.details ?? order?.details,
        },
        null
      ),
    });
  const orderForPanels = order
    ? {
        ...(isLocalTest ? getTestOrder(order.id) || order : order),
        client: String(formData.client ?? order.client),
        from: String(formData.from ?? order.from),
        to: String(formData.to ?? order.to),
        approved: !!isOrderApproved,
        media_received:
          typeof formData.media_received === 'boolean'
            ? formData.media_received
            : !!(isLocalTest ? getTestOrder(order.id)?.media_received : order.media_received),
      }
    : null;

  useEffect(() => {
    if (!isOrderApproved && modalSection === 'clips') {
      setModalSection('details');
    }
  }, [isOrderApproved, modalSection]);


  const monthKeysSig =
    monthlySums.length > 1 ? monthlySums.map((m) => `${m.year}-${m.month}`).join(',') : '';

  useEffect(() => {
    if (!isOpen || !order || isAgency || !monthKeysSig) {
      setMonthStatuses({});
      setMonthStatusesLoading(false);
      return;
    }
    let cancelled = false;
    setMonthStatusesLoading(true);
    const keys = monthKeysSig.split(',');
    void Promise.all(
      keys.map(async (key) => {
        const [year, month] = key.split('-');
        try {
          const map = await SupabaseService.getMonthInvoiceStatuses([order], {
            month: month.padStart(2, '0'),
            year,
          });
          const status = map[order.id];
          return [
            key,
            {
              issued: readInvoiceStatusField(order, status, 'invoice_issued'),
              sent: readInvoiceStatusField(order, status, 'invoice_sent'),
            },
          ] as const;
        } catch {
          return [key, { issued: false, sent: false }] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      setMonthStatuses(Object.fromEntries(entries));
      setMonthStatusesFor(monthKeysSig);
      setMonthStatusesLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- kraunam tik pasikeitus užsakymui ar mėnesiams
  }, [isOpen, order?.id, isAgency, monthKeysSig]);

  if (!isOpen || !order) return null;

  const handleToggleMonthInvoice = async (
    row: MonthInvoiceRow,
    field: 'invoice_issued' | 'invoice_sent',
    value: boolean
  ) => {
    const previous = monthStatuses[row.key] ?? { issued: false, sent: false };
    const next = nextInvoiceStatusOnToggle(
      { invoice_issued: previous.issued, invoice_sent: previous.sent },
      field,
      value
    );
    setMonthStatuses((prev) => ({
      ...prev,
      [row.key]: { issued: next.invoice_issued, sent: next.invoice_sent },
    }));
    const billing = { month: String(row.month).padStart(2, '0'), year: String(row.year) };
    const matchesOpenedMonth =
      !!billingContext?.month &&
      parseInt(billingContext.month, 10) === row.month &&
      billingContext.year === String(row.year);
    if (matchesOpenedMonth) setInvoiceStatus(next);
    try {
      await SupabaseService.persistInvoiceStatusToggle(order, billing, next);
    } catch (error) {
      console.error('Error updating month invoice status:', error);
      setMonthStatuses((prev) => ({ ...prev, [row.key]: previous }));
      if (matchesOpenedMonth) {
        setInvoiceStatus({ invoice_issued: previous.issued, invoice_sent: previous.sent });
      }
      window.alert('Nepavyko išsaugoti sąskaitos būsenos.');
    }
  };

  const headerBtn =
    'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';
  const headerBtnActive =
    'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-900 bg-gray-900 px-2.5 text-sm font-medium text-white transition-colors hover:bg-gray-800 dark:border-white dark:bg-white dark:text-gray-900 dark:hover:bg-gray-100';
  const pillClass =
    'inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-medium';
  const dateFieldClass =
    '-mx-1.5 w-[8.75rem] rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-lg font-semibold tabular-nums text-gray-900 hover:border-gray-200 focus:border-gray-300 focus:outline-none dark:text-white dark:hover:border-gray-600';

  const calculatorPrice = resolveOrderPrice(order) || 0;
  const campaignDayCount = campaignDays(formData.from, formData.to);
  const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const MONTH_ACC = ['sausį', 'vasarį', 'kovą', 'balandį', 'gegužę', 'birželį', 'liepą', 'rugpjūtį', 'rugsėjį', 'spalį', 'lapkritį', 'gruodį'];
  const MONTH_GEN = ['sausio', 'vasario', 'kovo', 'balandžio', 'gegužės', 'birželio', 'liepos', 'rugpjūčio', 'rugsėjo', 'spalio', 'lapkričio', 'gruodžio'];
  const monthAcc = (month: number) => MONTH_ACC[month - 1] ?? '';
  const monthGen = (month: number) => MONTH_GEN[month - 1] ?? '';

  const today = new Date();
  const currentMonthIndex = today.getFullYear() * 12 + today.getMonth();
  const MONTH_NOM = ['sausis', 'vasaris', 'kovas', 'balandis', 'gegužė', 'birželis', 'liepa', 'rugpjūtis', 'rugsėjis', 'spalis', 'lapkritis', 'gruodis'];
  const periodsActive = customBillingPeriodsEnabled && billingPeriods.length > 0;
  const periodsError =
    periodsActive && formData.from && formData.to
      ? validateBillingPeriods(billingPeriods, formData.from, formData.to)
      : null;
  const activeDayCount =
    periodsActive && !periodsError && formData.from && formData.to
      ? countBillableDays(formData.from, formData.to, billingPeriods)
      : 0;
  const activeMonthRows: MonthInvoiceRow[] =
    monthlySums.length > 1
      ? monthlySums.map((m) => {
          const key = `${m.year}-${m.month}`;
          const status = monthStatuses[key];
          return {
            key,
            month: m.month,
            year: m.year,
            monthName: capitalize(m.monthName),
            days: m.days,
            amount: m.amount,
            issued: !!status?.issued,
            sent: !!status?.sent,
            due: m.year * 12 + (m.month - 1) <= currentMonthIndex,
            highlight: false,
          };
        })
      : [];
  // Neaktyvūs mėnesiai tarp aktyvių – rodom pilkai, kad matytųsi tarpas.
  const monthRows: MonthInvoiceRow[] = [];
  activeMonthRows.forEach((row, index) => {
    const prev = activeMonthRows[index - 1];
    if (prev) {
      let gapIndex = prev.year * 12 + prev.month;
      const rowIndex = row.year * 12 + row.month - 1;
      while (gapIndex < rowIndex) {
        const year = Math.floor(gapIndex / 12);
        const month = (gapIndex % 12) + 1;
        monthRows.push({
          key: `${year}-${month}`,
          month,
          year,
          monthName: capitalize(MONTH_NOM[month - 1] ?? ''),
          days: 0,
          amount: 0,
          issued: false,
          sent: false,
          due: false,
          highlight: false,
          inactive: true,
        });
        gapIndex += 1;
      }
    }
    monthRows.push(row);
  });
  const nextIssueRow = monthRows.find((row) => row.due && !row.issued && !row.inactive);
  if (nextIssueRow) nextIssueRow.highlight = true;
  const nextSendRow = monthRows.find((row) => row.issued && !row.sent);
  const nextFutureRow = monthRows.find((row) => !row.due && !row.issued && !row.inactive);
  const multiMonthView = activeMonthRows.length > 1;
  const daysNote = (row: MonthInvoiceRow) =>
    periodsActive ? ` · ${row.days} ${activeDaysWord(row.days)}` : '';

  const canGenerateInvoice = Boolean(
    onGenerateInvoice &&
      formData.approved &&
      !isHubImportedOrder(order) &&
      (!playSandbox || isPlayNativeOrderId(order.id))
  );
  const startsIn = daysUntilStart(formData.from);
  const isOwnPartner = (partner: OrderExportPartner) =>
    shouldSkipPartnerPlanSend(partner.slug) || shouldSkipPartnerPlanSend(partner.name);
  const sendablePartners = exportPartners.filter((partner) => !isOwnPartner(partner));
  /** Kol partneriai kraunasi – spėjam iš plano, ar yra kitų ownerių (kad panelė nešokinėtų). */
  const planOwners = (order.details?.plan?.screenRows || [])
    .map((row) => String(row.owner || '').trim())
    .filter(Boolean);
  const expectSendable = exportPartnersLoading
    ? planOwners.length === 0 || planOwners.some((owner) => !shouldSkipPartnerPlanSend(owner))
    : sendablePartners.length > 0;
  const partnersConfirmed = sendablePartners.filter((partner) => {
    const delivery = partnerDeliveryById[partner.id];
    return Boolean(delivery?.plan?.confirmed || delivery?.clips?.confirmed);
  }).length;
  const partnersSent =
    !!partnerPackageSentAt ||
    Object.values(partnerDeliveryById).some((d) => d?.plan?.sent || d?.clips?.sent);
  const partnerScreens = sendablePartners.reduce((sum, p) => sum + p.screenCount, 0);
  const liveScreenCount = liveState.screenNames?.length || 0;
  const publishedAtMs = Date.parse(String(liveState.publishedAt || ''));
  const justPublished =
    liveUpdating || (Number.isFinite(publishedAtMs) && Date.now() - publishedAtMs < 90_000);
  const activeScreenAlerts = justPublished ? [] : liveScreenAlerts;
  // Įspėjimai skaičiuojami visiems mūsų plano ekranams, tad ir „iš N“ – nuo jų, ne nuo išsiųstų.
  const alertScreenTotal = Math.max(planScreenTotal, liveScreenCount);
  const showingScreenCount = Math.max(0, alertScreenTotal - activeScreenAlerts.length);
  const screenProblemText = (() => {
    const counts = { off: 0, missing: 0 };
    for (const item of activeScreenAlerts) {
      if (item.alert.code === 'off') counts.off += 1;
      else counts.missing += 1;
    }
    return [
      counts.off ? `${counts.off} ${counts.off === 1 ? 'išjungtas' : 'išjungti'}` : '',
      counts.missing ? `${counts.missing} negavo klipo` : '',
    ]
      .filter(Boolean)
      .join(', ');
  })();
  const screensBadge = startsIn
    ? {
        label: `Suplanuota · nuo ${formatDateForDisplay(String(formData.from)).slice(5)}`,
        pulse: false,
        title: `Klipai išsiųsti į ${liveScreenCount} ekr. Rodys nuo ${formatDateForDisplay(String(formData.from))}.`,
        className:
          'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-950/40 dark:text-sky-200 dark:ring-sky-800/60',
      }
    : endedCampaign
      ? {
          label: 'Baigta',
          pulse: false,
          title: 'Kampanija baigėsi',
          className: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
        }
      : !screenAlertsChecked && !justPublished
        ? {
            label: 'Tikrinami ekranai…',
            pulse: false,
            title: 'Tikrinama, kurie ekranai rodo klipą',
            className: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
          }
      : activeScreenAlerts.length > 0
        ? {
            label: `${showingScreenCount === 0 ? 'Nerodoma' : 'Rodoma'} · ${showingScreenCount} iš ${alertScreenTotal} ekr.`,
            pulse: false,
            title: `Rodoma ${showingScreenCount} iš ${alertScreenTotal} ekranų (${screenProblemText})`,
            className:
              'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-800/60',
          }
        : {
            label: `Rodoma · ${liveScreenCount} ekr.`,
            pulse: true,
            title: `Rodoma ${liveScreenCount} ekranuose`,
            className: 'bg-emerald-600 text-white',
          };

  const liveReady = liveReadyFor === order.id;
  const invoiceReady = multiMonthView ? monthStatusesFor === monthKeysSig : invoiceReadyFor === order.id;
  const partnersReady = !exportPartnersLoading && deliveryReadyFor === order.id;

  type ChecklistStep = {
    id: string;
    pending?: boolean;
    done: boolean;
    actionable: boolean;
    counted: boolean;
    title: string;
    sub?: string;
    onToggle?: () => void;
    toggleLabel?: string;
    icon?: ReactNode;
    renderActions?: (isNext: boolean) => ReactNode;
  };

  const steps: ChecklistStep[] = [];

  steps.push({
    id: 'approve',
    done: !!isOrderApproved,
    actionable: true,
    counted: true,
    title: isOrderApproved ? 'Patvirtinta' : 'Patvirtinti užsakymą',
    sub: isOrderApproved
      ? undefined
      : `${
          startsIn
            ? `Prasideda ${formatDateForDisplay(String(formData.from))} · po ${startsIn} d.`
            : endedCampaign
              ? 'Kampanija pasibaigusi'
              : 'Kampanija jau vyksta'
        } · kol nepatvirtinta, ekranuose nerodoma`,
    renderActions: isOrderApproved
      ? undefined
      : () => (
          <button
            type="button"
            disabled={approvalBusy}
            onClick={() => handleApprovedChange(true)}
            className={checklistBtnPrimary}
          >
            <CheckIcon className="h-3.5 w-3.5" />
            Patvirtinti
          </button>
        ),
  });

  if (!partnersReady && expectSendable) {
    steps.push({
      id: 'partners',
      pending: true,
      done: false,
      actionable: false,
      counted: true,
      title: 'Planas ir klipai owneriams',
    });
  } else if (partnersReady && sendablePartners.length > 0) {
    steps.push({
      id: 'partners',
      done: partnersSent,
      actionable: !!isOrderApproved,
      counted: true,
      title: partnersSent ? 'Planas ir klipai išsiųsti owneriams' : 'Išsiųsti planą ir klipus owneriams',
      sub: partnersSent
        ? `${partnerPackageSentAt ? `${formatSentPackageTime(partnerPackageSentAt)} · ` : ''}${partnersConfirmed}/${sendablePartners.length} patvirtino`
        : `${sendablePartners.length} ${sendablePartners.length === 1 ? 'owneris' : 'owneriai'} · ${partnerScreens} ekr.`,
      renderActions:
        !partnersSent && isOrderApproved
          ? (isNext) => (
              <button
                type="button"
                onClick={() => {
                  partnerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  window.setTimeout(() => clipsUrlInputRef.current?.focus(), 350);
                }}
                className={isNext ? checklistBtnPrimary : checklistBtn}
              >
                <PaperAirplaneIcon className="h-3.5 w-3.5" />
                Į siuntimą
              </button>
            )
          : undefined,
    });
  }

  const isLive = liveState.status === 'live';
  const partnersClipsConfirmed =
    sendablePartners.length > 0 &&
    sendablePartners.every((partner) => partnerDeliveryById[partner.id]?.clips?.confirmed);
  const mediaMarked = !!formData.media_received;
  if (manualMedia) {
    steps.push({
      id: 'media',
      pending: !partnersReady,
      done: mediaMarked || partnersClipsConfirmed || endedCampaign,
      actionable: !!isOrderApproved && !endedCampaign,
      counted: true,
      title: mediaMarked
        ? 'Klipai išsiųsti partneriams'
        : partnersClipsConfirmed
          ? 'Partneriai patvirtino gavę klipus'
          : 'Pažymėti, kad klipai išsiųsti partneriams',
      sub: mediaMarked
        ? 'Pažymėta ranka · media žalia'
        : partnersClipsConfirmed
          ? `${sendablePartners.length}/${sendablePartners.length} patvirtino · media žalia`
          : 'Mūsų ekranų nėra – klipus partneriai gauna laišku',
      onToggle: endedCampaign ? undefined : () => handleToggleManualMedia(),
      toggleLabel: mediaMarked ? 'Nuimti žymą' : 'Pažymėti, kad klipai išsiųsti',
      renderActions:
        !mediaMarked && !partnersClipsConfirmed && isOrderApproved && !endedCampaign
          ? (isNext) => (
              <button
                type="button"
                onClick={() => handleToggleManualMedia()}
                className={isNext ? checklistBtnPrimary : checklistBtn}
              >
                <CheckIcon className="h-3.5 w-3.5" />
                Pažymėti
              </button>
            )
          : undefined,
    });
  } else steps.push({
    id: 'live',
    pending: !liveReady || (liveState.status === 'live' && !screenAlertsChecked && !justPublished),
    done: isLive || (endedCampaign && !!isOrderApproved),
    actionable: !!isOrderApproved && !endedCampaign,
    counted: true,
    title: isLive
      ? startsIn
        ? 'Klipai išsiųsti į ekranus'
        : 'Klipai ekranuose'
      : endedCampaign && isOrderApproved
        ? 'Kampanija baigėsi'
        : 'Išsiųsti klipus į ekranus',
    sub: isLive
      ? startsIn
        ? `Rodys nuo ${formatDateForDisplay(String(formData.from))} · ${liveScreenCount} ekr.`
        : endedCampaign
          ? 'Kampanija baigėsi'
          : !screenAlertsChecked && !justPublished
            ? `${liveScreenCount} ekr. · tikrinama, kurie rodo…`
            : activeScreenAlerts.length > 0
            ? `${showingScreenCount} iš ${alertScreenTotal} ekr. rodo · ${screenProblemText}`
            : `${liveScreenCount} ${liveScreenCount === 1 ? 'ekranas rodo' : 'ekranai rodo'}`
      : endedCampaign
        ? undefined
        : startsIn
          ? `iki ${formatDateForDisplay(String(formData.from))}`
          : 'Kampanija jau vyksta – ekranai dar nerodo',
    renderActions:
      !isLive && isOrderApproved && !endedCampaign
        ? (isNext) => (
            <button
              type="button"
              onClick={() => setModalSection('clips')}
              className={isNext ? checklistBtnPrimary : checklistBtn}
            >
              <FilmIcon className="h-3.5 w-3.5" />
              Klipai
            </button>
          )
        : undefined,
  });

  const generateInvoiceButton = (isNext: boolean) =>
    canGenerateInvoice ? (
      <button
        type="button"
        onClick={() => onGenerateInvoice?.(order)}
        className={isNext ? checklistBtnPrimary : checklistBtn}
      >
        <DocumentTextIcon className="h-3.5 w-3.5" />
        Išrašyti
      </button>
    ) : null;

  if (multiMonthView) {
    const allIssued = activeMonthRows.every((row) => row.issued);
    const target = nextIssueRow ?? nextFutureRow;
    steps.push({
      id: 'invoice',
      pending: !invoiceReady,
      done: allIssued,
      actionable: !!isOrderApproved && !!nextIssueRow,
      counted: true,
      title: allIssued
        ? 'Visos sąskaitos išrašytos'
        : target
          ? `Išrašyti sąskaitą už ${monthAcc(target.month)}`
          : 'Išrašyti sąskaitą',
      sub: allIssued
        ? undefined
        : nextIssueRow
          ? `${formatEur(nextIssueRow.amount)}${daysNote(nextIssueRow)} · ${order.agency || order.client}`
          : target
            ? `${formatEur(target.amount)}${daysNote(target)} · nuo ${target.year}-${String(target.month).padStart(2, '0')}-01`
            : undefined,
      onToggle: nextIssueRow
        ? () => void handleToggleMonthInvoice(nextIssueRow, 'invoice_issued', true)
        : undefined,
      toggleLabel: nextIssueRow ? `Pažymėti ${monthGen(nextIssueRow.month)} sąskaitą išrašyta` : undefined,
      renderActions: nextIssueRow ? generateInvoiceButton : undefined,
    });
    const allSent = activeMonthRows.every((row) => row.sent);
    steps.push({
      id: 'invoice-sent',
      pending: !invoiceReady,
      done: allSent,
      actionable: !!nextSendRow,
      counted: true,
      title: allSent
        ? 'Visos sąskaitos išsiųstos klientui'
        : nextSendRow
          ? `Išsiųsti ${monthGen(nextSendRow.month)} sąskaitą klientui`
          : 'Išsiųsti sąskaitą klientui',
      onToggle: nextSendRow
        ? () => void handleToggleMonthInvoice(nextSendRow, 'invoice_sent', true)
        : undefined,
      toggleLabel: nextSendRow ? `Pažymėti ${monthGen(nextSendRow.month)} sąskaitą išsiųsta` : undefined,
    });
  } else {
    const issued = invoiceStatus.invoice_issued;
    const sent = invoiceStatus.invoice_sent;
    const singleMonth = monthlySums[0];
    steps.push({
      id: 'invoice',
      pending: !invoiceReady,
      done: issued,
      actionable: !!isOrderApproved,
      counted: true,
      title: issued
        ? 'Sąskaita išrašyta'
        : singleMonth
          ? `Išrašyti sąskaitą už ${monthAcc(singleMonth.month)}`
          : 'Išrašyti sąskaitą',
      sub: `${formatEur(Number(formData.final_price) || 0)} · ${order.agency || order.client}`,
      onToggle: invoiceStatusToggleDisabled
        ? undefined
        : () => void handleToggleInvoiceStatus('invoice_issued', !issued),
      toggleLabel: issued ? 'Nuimti „išrašyta“' : 'Pažymėti išrašyta',
      renderActions: issued ? undefined : generateInvoiceButton,
    });
    steps.push({
      id: 'invoice-sent',
      pending: !invoiceReady,
      done: sent,
      actionable: issued,
      counted: true,
      title: sent ? 'Sąskaita išsiųsta klientui' : 'Išsiųsti sąskaitą klientui',
      onToggle: invoiceStatusToggleDisabled
        ? undefined
        : () => void handleToggleInvoiceStatus('invoice_sent', !sent),
      toggleLabel: sent ? 'Nuimti „išsiųsta“' : 'Pažymėti išsiųsta',
    });
  }

  steps.push({
    id: 'report',
    done: false,
    actionable: false,
    counted: false,
    title: 'Ataskaita po kampanijos',
    sub: formData.to ? `po ${formatDateForDisplay(String(formData.to))}` : undefined,
    icon: <ChartBarIcon className="h-4 w-4" />,
    renderActions: isOrderApproved
      ? () => (
          <button type="button" onClick={() => setAtaskaitaOpen(true)} className={checklistBtn}>
            <ChartBarIcon className="h-3.5 w-3.5" />
            Ataskaita
          </button>
        )
      : undefined,
  });

  const checklistLoading = steps.some((step) => step.pending);
  const nextStepId = checklistLoading
    ? undefined
    : steps.find((step) => step.counted && !step.done && step.actionable)?.id;
  const checklist = steps.map((step) => {
    if (step.pending) {
      return {
        id: step.id,
        state: 'todo' as ChecklistState,
        title: step.id === 'live' ? 'Klipai ekranuose' : step.title,
        sub: 'Tikrinama…',
        onToggle: undefined,
        toggleLabel: undefined,
        icon: undefined,
        actions: undefined,
      };
    }
    const isNext = step.id === nextStepId;
    const state: ChecklistState = step.icon
      ? 'info'
      : step.done
        ? 'done'
        : isNext
          ? 'next'
          : 'todo';
    return {
      id: step.id,
      state,
      title: step.title,
      sub: step.sub,
      onToggle: step.onToggle,
      toggleLabel: step.toggleLabel,
      icon: step.icon,
      actions: step.renderActions?.(isNext),
    };
  });
  const checklistTotal = steps.filter((step) => step.counted).length;
  const checklistDone = steps.filter((step) => step.counted && step.done && !step.pending).length;

  const commentEditor = (
              <div
                contentEditable
                onInput={(e) => setNewComment(e.currentTarget.textContent || '')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleAddComment();
                  }
                }}
                onPaste={handlePaste}
                data-placeholder={
                  isAgency
                    ? 'Rašykite komentarą... (Enter - išsaugoti, Cmd+V - paveikslėlis)'
                    : 'Įveskite komentarą... (Enter - išsaugoti, Cmd+V - paveikslėlis)'
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white h-24 resize-none min-h-[6rem] overflow-y-auto"
                style={{ whiteSpace: 'pre-wrap' }}
              />
  );
  const commentList = (
    <>
              {comments.length > 0 && (
                <div className="mt-4 space-y-2">
                  {comments.map((comment) => (
                    <div key={comment.id} className="bg-gray-50 dark:bg-gray-700 p-3 rounded-lg">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="text-sm text-gray-600 dark:text-gray-400">
                          {new Date(comment.created_at).toLocaleString('lt-LT')}
                        </div>
                        <div className="flex items-center gap-3 text-xs">
                          {editingCommentId === comment.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSaveEditedComment(comment.id)}
                                className="text-blue-600 hover:text-blue-800"
                              >
                                Išsaugoti
                              </button>
                              <button
                                type="button"
                                onClick={handleCancelEditComment}
                                className="text-gray-600 hover:text-gray-800"
                              >
                                Atšaukti
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleStartEditComment(comment)}
                              className="text-blue-600 hover:text-blue-800"
                            >
                              Redaguoti
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteComment(comment.id)}
                            className="text-red-600 hover:text-red-800"
                          >
                            Ištrinti
                          </button>
                        </div>
                      </div>
                      {editingCommentId === comment.id ? (
                        <textarea
                          value={editingCommentText}
                          onChange={(e) => setEditingCommentText(e.target.value)}
                          rows={3}
                          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-sm text-gray-900 dark:text-white"
                        />
                      ) : (
                        <div className="text-sm text-gray-900 dark:text-white whitespace-pre-wrap">
                          {comment.text}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
    </>
  );
  const filesBlock = (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Printscreens ir Excel
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={attachmentInputRef}
                      type="file"
                      className="hidden"
                      accept="image/*,.xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      multiple
                      onChange={handleAttachmentFileChange}
                    />
                    <button
                      type="button"
                      disabled={attachmentUploading}
                      onClick={() => attachmentInputRef.current?.click()}
                      className="text-xs px-2 py-1 rounded border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50"
                    >
                      {attachmentUploading ? 'Įkeliama…' : 'Prisegti failą'}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {pendingPrintscreens.map((printscreen) => (
                    <div key={printscreen.id} className="relative">
                      {printscreen.file_type?.startsWith('image/') ? (
                        <Image
                          src={printscreen.file_url}
                          alt="Printscreen"
                          width={64}
                          height={64}
                          className="w-16 h-16 object-cover rounded border cursor-pointer hover:opacity-80"
                          onClick={() => handlePrintscreenView(printscreen)}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => handlePrintscreenView(printscreen)}
                          title={printscreen.filename}
                          className="w-16 h-16 flex flex-col items-center justify-center gap-0.5 rounded border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/30 text-green-800 dark:text-green-200 hover:opacity-90"
                        >
                          <TableCellsIcon className="w-6 h-6 shrink-0" aria-hidden />
                          <span className="text-[9px] leading-tight px-0.5 max-w-[4rem] truncate">
                            {isSpreadsheetAttachment(printscreen)
                              ? printscreen.filename.replace(/\.[^.]+$/, '')
                              : printscreen.filename}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await SupabaseService.deleteFile(printscreen.id);
                            setPendingPrintscreens((prev) =>
                              prev.filter((p) => p.id !== printscreen.id)
                            );
                            setPrintScreens((prev) => prev.filter((p) => p.id !== printscreen.id));
                          } catch {
                            console.error('Error deleting printscreen');
                          }
                        }}
                        className="absolute -top-1 -right-1 w-4 h-4 bg-black text-white rounded-full text-xs hover:bg-gray-800 flex items-center justify-center"
                      >
                        ×
                      </button>
                    </div>
                  ))}

                  {printScreens.map((printscreen) => (
                    <div key={printscreen.id} className="relative">
                      {printscreen.file_type?.startsWith('image/') ? (
                        <Image
                          src={printscreen.file_url}
                          alt="Printscreen"
                          width={64}
                          height={64}
                          className="w-16 h-16 object-cover rounded border cursor-pointer hover:opacity-80"
                          onClick={() => handlePrintscreenView(printscreen)}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => handlePrintscreenView(printscreen)}
                          title={printscreen.filename}
                          className="w-16 h-16 flex flex-col items-center justify-center gap-0.5 rounded border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/30 text-green-800 dark:text-green-200 hover:opacity-90"
                        >
                          <TableCellsIcon className="w-6 h-6 shrink-0" aria-hidden />
                          <span className="text-[9px] leading-tight px-0.5 max-w-[4rem] truncate">
                            {isSpreadsheetAttachment(printscreen)
                              ? printscreen.filename.replace(/\.[^.]+$/, '')
                              : printscreen.filename}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await SupabaseService.deleteFile(printscreen.id);
                            setPrintScreens((prev) => prev.filter((p) => p.id !== printscreen.id));
                          } catch {
                            console.error('Error deleting printscreen');
                          }
                        }}
                        className="absolute -top-1 -right-1 w-4 h-4 bg-black text-white rounded-full text-xs hover:bg-gray-800 flex items-center justify-center"
                      >
                        ×
                      </button>
                    </div>
                  ))}

                  {pendingPrintscreens.length === 0 && printScreens.length === 0 && (
                    <div className="text-sm text-gray-400 italic">
                      Prisegti failą arba Cmd+V į komentaro lauką įklijuoti paveikslėlį
                    </div>
                  )}
                </div>
              </div>
  );
  const reminderForm = (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Data
              </label>
              <input
                type="date"
                value={reminderDate}
                onChange={(e) => setReminderDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Priminimo žinutė
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={reminderMessage}
                  onChange={(e) => setReminderMessage(e.target.value)}
                  placeholder="Įveskite priminimo žinutę..."
                  className="flex-1 min-w-0 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddReminder}
                  className={modalBtnInline}
                >
                  Pridėti
                </button>
              </div>
            </div>
          </div>
  );
  const reminderList = (
    <>
          {reminders.length > 0 && (
            <div>
              <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">Priminimai</h3>
              <div className="space-y-2">
                {reminders.map((reminder) => (
                  <div
                    key={reminder.id}
                    className="bg-gray-50 dark:bg-gray-700 p-3 rounded-lg flex items-center justify-between"
                  >
                    <div>
                      <div className="text-sm font-medium text-gray-900 dark:text-white">
                        {new Date(reminder.due_date).toLocaleDateString('lt-LT')}
                      </div>
                      <div className="text-sm text-gray-600 dark:text-gray-400">{reminder.title}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteReminder(reminder.id)}
                      className="text-red-600 hover:text-red-800 text-sm"
                    >
                      Ištrinti
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
    </>
  );

  const agencySectionClass = 'border-b border-gray-200 px-6 py-4 dark:border-gray-700';
  const agencySectionTitle = 'text-sm font-semibold text-gray-900 dark:text-white';
  /** Play agentūrų portalo užsakymo turinys – naujas stilius, tik skaitymui. */
  const agencyOrderDetails = (
    <>
      {liveOpenNotice ? (
        <p className="border-b border-gray-200 px-6 py-2.5 text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300" role="status">
          {liveOpenNotice}
        </p>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] border-b border-gray-200 dark:border-gray-700">
        <div className="border-r border-gray-200 px-6 py-4 dark:border-gray-700">
          <div className="flex items-start gap-6">
            <div>
              <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Pradžia</span>
              <span className="block py-0.5 text-lg font-semibold tabular-nums text-gray-900 dark:text-white">
                {formData.from ? formatDateForDisplay(formData.from) : '—'}
              </span>
            </div>
            <div className="border-l border-gray-200 pl-6 dark:border-gray-700">
              <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Pabaiga</span>
              <span className="block py-0.5 text-lg font-semibold tabular-nums text-gray-900 dark:text-white">
                {formData.to ? formatDateForDisplay(formData.to) : '—'}
              </span>
            </div>
          </div>
          {periodsActive && formData.from && formData.to ? (
            <ActivePeriodsSummary
              from={formData.from}
              to={formData.to}
              periods={sortBillingPeriods(billingPeriods)
                .filter((period) => period.active_from && period.active_to)
                .map((period) => ({ from: period.active_from, to: period.active_to }))}
              activeDays={activeDayCount}
              error={periodsError}
              editing={false}
            />
          ) : (
            <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
              {campaignDayCount === 1 ? '1 diena' : `${campaignDayCount} d.`}
              {weeksDisplay ? ` · ${weeksDisplay}` : ''}
            </p>
          )}
        </div>
        <div className="px-6 py-4">
          <OrderSumField
            value={Number(formData.final_price) || 0}
            manual={false}
            calculatorValue={Number(formData.final_price) || 0}
            multiMonth={false}
            readOnly
            onSave={() => undefined}
            onReset={() => undefined}
          />
        </div>
      </div>

      {monthlySums.length > 1 ? (
        <div className={agencySectionClass}>
          <h3 className={`mb-2 ${agencySectionTitle}`}>Sumos pagal mėnesius</h3>
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {monthlySums.map((month) => (
              <div
                key={`${month.year}-${month.month}`}
                className="flex items-center justify-between py-1.5 text-sm"
              >
                <span className="text-gray-700 dark:text-gray-300">
                  {month.monthName.charAt(0).toUpperCase() + month.monthName.slice(1)} {month.year}
                  <span className="text-gray-400 dark:text-gray-500"> · {month.days} d.</span>
                </span>
                <span className="font-medium tabular-nums text-gray-900 dark:text-white">
                  {formatEur(month.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className={agencySectionClass}>
        <div className="mb-2 flex items-center justify-between">
          <h3 className={agencySectionTitle}>OTS pagal miestą</h3>
          {!otsLoading && cityOtsRows.length > 0 ? (
            <span className="text-sm font-semibold tabular-nums text-gray-900 dark:text-white">
              {formatOts(cityOtsRows.reduce((sum, row) => sum + row.ots, 0))}
            </span>
          ) : null}
        </div>
        {otsLoading ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Skaičiuojama…</p>
        ) : cityOtsRows.length > 0 ? (
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {cityOtsRows.map((row) => (
              <div key={row.label} className="flex items-center justify-between py-1.5 text-sm">
                <span className="text-gray-700 dark:text-gray-300">
                  {row.label}
                  <span className="text-gray-400 dark:text-gray-500"> · {row.screenCount} ekr.</span>
                </span>
                <span className="tabular-nums text-gray-900 dark:text-white">{formatOts(row.ots)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">OTS duomenų nėra</p>
        )}
      </div>

      <div className={agencySectionClass}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className={agencySectionTitle}>Reklamos planas</h3>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              Excel su ekranais ir parodymais
            </p>
          </div>
          <button
            type="button"
            disabled={exportingCombined}
            onClick={handleCombinedPlanExcelExport}
            className={headerBtn}
            title="Atsisiųsti reklamos planą (Excel)"
          >
            {exportingCombined ? (
              <span className="h-4 w-4 shrink-0 animate-pulse rounded-full bg-gray-400" />
            ) : (
              <ArrowDownTrayIcon className="h-4 w-4 text-gray-500" />
            )}
            Atsisiųsti .xls
          </button>
        </div>
        {exportError ? (
          <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/50 dark:text-red-200">
            {exportError}
          </p>
        ) : null}
      </div>

      <div className="px-6 py-4">
        <NotesTabs
          tabs={[
            {
              id: 'notes',
              label: 'Užrašai',
              count: comments.length || undefined,
              content: (
                <div>
                  {commentEditor}
                  {commentList}
                </div>
              ),
            },
            {
              id: 'files',
              label: 'Failai',
              count: pendingPrintscreens.length + printScreens.length,
              content: filesBlock,
            },
            {
              id: 'reminders',
              label: 'Priminimai',
              count: reminders.length,
              content: (
                <div className="space-y-4">
                  {reminderForm}
                  {reminderList}
                </div>
              ),
            },
          ]}
        />
      </div>
    </>
  );

  return (
    <>
    <div 
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div className="flex h-full min-w-0">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
          className="m-4 mt-5 flex h-10 w-10 shrink-0 items-center justify-center self-start rounded-full bg-white text-gray-700 shadow-md ring-1 ring-black/5 transition-colors hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
          title="Uždaryti (Esc)"
          aria-label="Uždaryti"
        >
          <XMarkIcon className="h-5 w-5" />
        </button>
      <div
        className={`relative flex h-full shrink-0 flex-col overflow-hidden bg-white shadow-2xl dark:bg-gray-800 ${
          isAgency
            ? 'w-[45rem] max-w-[calc(100vw-5.5rem)]'
            : 'w-[56rem] max-w-[calc(100vw-5.5rem)]'
        }`}
        onClick={(event) => event.stopPropagation()}
      >
        {liveState.status === 'live' ? (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 z-20 h-1 bg-emerald-500"
            aria-hidden
          />
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto">
        {legacyAgencyLayout ? (
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                {formData.client || order.client}
              </h2>
              {showLiveNotPressedAlert ? <LiveNotPressedAlertMark /> : null}
              {clientShareUrl ? (
                <button
                  type="button"
                  onClick={() => void handleCopyClientLink()}
                  className={`inline-flex shrink-0 rounded p-0.5 transition-colors duration-200 ${
                    clientLinkCopied
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-200'
                  }`}
                  title={clientLinkCopied ? 'Nukopijuota' : clientShareUrl}
                  aria-label="Kopijuoti kliento nuorodą"
                >
                  <span key={clientLinkFlash} className={`inline-flex rounded ${clientLinkCopied ? 'copy-ring' : ''}`}>
                    <ClipboardDocumentIcon className={`h-5 w-5 ${clientLinkCopied ? 'copy-pop' : ''}`} />
                  </span>
                </button>
              ) : null}
              <HubOriginMark order={order} />
            </div>
            <p className="text-gray-600 dark:text-gray-400">
              {order.agency || '—'} | <OrderNumber value={order.invoice_id} />
              {isHubImportedOrder(order) ? ' · importuota iš Hub' : ''}
            </p>
            {formData.approved && !isAgency && !playSandbox && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-gray-500 dark:text-gray-400 font-mono tracking-tight select-all">
                  {order.id}
                </span>
              </div>
            )}
          </div>
          
          <div className="flex items-center gap-4">
            {playSandbox && !isAgency && (
              <button
                type="button"
                title="Tikrinti klipų rezoliucijas"
                aria-label="Tikrinti klipų rezoliucijas"
                onClick={() => setMediaCheckOpen(true)}
                className="inline-flex items-center rounded-md px-2.5 py-1.5 text-sm font-medium text-gray-700 ring-1 ring-inset ring-gray-300 transition-colors hover:bg-gray-50 dark:text-gray-300 dark:ring-gray-600 dark:hover:bg-gray-700"
              >
                Tikrinti
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                window.open(
                  calculatorEditHref(order.id, isLocalTest, playSandbox),
                  '_blank',
                  'noopener,noreferrer'
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-gray-700 ring-1 ring-inset ring-gray-300 transition-colors hover:bg-gray-50 dark:text-gray-300 dark:ring-gray-600 dark:hover:bg-gray-700"
              title="Redaguoti planą skaičiuoklėje (naujas langas)"
            >
              <CalendarDaysIcon className="h-4 w-4" />
              Planas
            </button>
            {isOrderApproved && (
              <button
                type="button"
                onClick={() => setModalSection((s) => (s === 'clips' ? 'details' : 'clips'))}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${
                  modalSection === 'clips'
                    ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                    : 'text-gray-700 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 dark:text-gray-300 dark:ring-gray-600 dark:hover:bg-gray-700'
                }`}
                title="Klipai Piksel ekranams"
                aria-pressed={modalSection === 'clips'}
              >
                <FilmIcon className="h-4 w-4" />
                Klipai
              </button>
            )}

            {manualMedia && !isAgency && (
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Media</span>
                <StatusIconButton
                  active={!!formData.media_received || endedCampaign}
                  label={
                    formData.media_received || endedCampaign ? 'Media gauta' : 'Media negauta'
                  }
                  icon={PhotoIcon}
                  activeTone="green"
                  disabled={endedCampaign}
                  onClick={() => handleToggleManualMedia()}
                />
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Sąskaita</span>
              <div className="flex items-center gap-0.5">
                <StatusIconButton
                  active={invoiceStatus.invoice_issued}
                  label={
                    invoiceStatusToggleDisabled
                      ? 'Pasirinkite konkretų mėnesį kelių mėnesių užsakymui'
                      : invoiceStatus.invoice_issued
                        ? 'Sąskaita išrašyta'
                        : 'Sąskaita neišrašyta'
                  }
                  icon={DocumentTextIcon}
                  disabled={isAgency || invoiceStatusToggleDisabled}
                  onClick={() =>
                    void handleToggleInvoiceStatus(
                      'invoice_issued',
                      !invoiceStatus.invoice_issued
                    )
                  }
                />
                {onGenerateInvoice &&
                  formData.approved &&
                  !isAgency &&
                  order &&
                  !isHubImportedOrder(order) &&
                  (!playSandbox || isPlayNativeOrderId(order.id)) && (
                  <button
                    type="button"
                    title="Išrašyti sąskaitą"
                    aria-label="Išrašyti sąskaitą"
                    onClick={() => onGenerateInvoice(order)}
                    className="inline-flex rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-700 dark:hover:text-white"
                  >
                    <PlusCircleIcon className="h-5 w-5" strokeWidth={1.5} />
                  </button>
                )}
              </div>
            </div>

            {!isAgency && (
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Išsiųsta</span>
              <StatusIconButton
                active={invoiceStatus.invoice_sent}
                label={
                  invoiceStatusToggleDisabled
                    ? 'Pasirinkite konkretų mėnesį kelių mėnesių užsakymui'
                    : invoiceStatus.invoice_sent
                      ? 'Sąskaita išsiųsta'
                      : 'Sąskaita neišsiųsta'
                }
                icon={PaperAirplaneIcon}
                disabled={invoiceStatusToggleDisabled}
                onClick={() =>
                  void handleToggleInvoiceStatus('invoice_sent', !invoiceStatus.invoice_sent)
                }
              />
            </div>
            )}
        </div>
        </div>
        ) : (
        <div className="border-b border-gray-200 px-6 pb-4 pt-5 dark:border-gray-700">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {isAgency ? (
                  <h2 className="min-w-0 flex-1 truncate py-0.5 text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
                    {formData.client || order.client}
                  </h2>
                ) : (
                <input
                  type="text"
                  value={formData.client ?? ''}
                  onChange={(e) => handleInputChange('client', e.target.value)}
                  aria-label="Pavadinimas"
                  title="Redaguoti pavadinimą"
                  className="-mx-1.5 min-w-0 flex-1 truncate rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-2xl font-bold tracking-tight text-gray-900 hover:border-gray-200 focus:border-gray-300 focus:outline-none dark:text-white dark:hover:border-gray-600 dark:focus:border-gray-500"
                />
                )}
                {showLiveNotPressedAlert && !isAgency ? <LiveNotPressedAlertMark /> : null}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
                <span>{order.agency || '—'}</span>
                <span className="text-gray-300 dark:text-gray-600">·</span>
                <OrderNumber value={order.invoice_id} />
                <HubOriginMark order={order} />
                {clientShareUrl ? (
                  <button
                    type="button"
                    onClick={() => void handleCopyClientLink()}
                    className={`inline-flex shrink-0 rounded p-0.5 transition-colors duration-200 ${
                      clientLinkCopied
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200'
                    }`}
                    title={clientLinkCopied ? 'Nukopijuota' : `Kopijuoti kliento nuorodą: ${clientShareUrl}`}
                    aria-label="Kopijuoti kliento nuorodą"
                  >
                    <span key={clientLinkFlash} className={`inline-flex rounded ${clientLinkCopied ? 'copy-ring' : ''}`}>
                      <ClipboardDocumentIcon className={`h-4 w-4 ${clientLinkCopied ? 'copy-pop' : ''}`} />
                    </span>
                  </button>
                ) : null}
                {formData.approved && !playSandbox ? (
                  <span className="select-all font-mono text-xs tracking-tight text-gray-400">
                    {order.id}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {playSandbox && !isAgency && (
                <button
                  type="button"
                  title="Tikrinti klipų rezoliucijas"
                  aria-label="Tikrinti klipų rezoliucijas"
                  onClick={() => setMediaCheckOpen(true)}
                  className={headerBtn}
                >
                  Tikrinti
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  window.open(
                    calculatorEditHref(order.id, isLocalTest, playSandbox),
                    '_blank',
                    'noopener,noreferrer'
                  );
                }}
                className={headerBtn}
                title="Redaguoti planą skaičiuoklėje (naujas langas)"
              >
                <CalendarDaysIcon className="h-4 w-4 text-gray-500" />
                Planas
              </button>
              {isOrderApproved && !isAgency && (
                <button
                  type="button"
                  onClick={() => setModalSection((s) => (s === 'clips' ? 'details' : 'clips'))}
                  className={modalSection === 'clips' ? headerBtnActive : headerBtn}
                  title="Klipai Piksel ekranams"
                  aria-pressed={modalSection === 'clips'}
                >
                  <FilmIcon className="h-4 w-4" />
                  Klipai
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <OrderStatusPill
              approved={!!formData.approved}
              readOnly={isAgency}
              busy={approvalBusy}
              liveScreens={liveState.status === 'live' ? liveState.screenNames?.length || 0 : 0}
              onChange={handleApprovedChange}
            />
            {!liveReady && isOrderApproved && !manualMedia ? (
              <span className={`${pillClass} bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300`}>
                Tikrinami ekranai…
              </span>
            ) : liveState.status === 'live' && formData.approved ? (
              <LiveStatusBadge
                alerts={activeScreenAlerts}
                label={screensBadge.label}
                pulse={screensBadge.pulse}
                title={screensBadge.title}
                onClick={activeScreenAlerts.length > 0 && !isAgency ? () => setModalSection('clips') : undefined}
                className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium ${screensBadge.className}`}
              />
            ) : null}
            <CampaignTimePill from={formData.from} to={formData.to} />
          </div>
        </div>
        )}
        {!isAgency && liveState.status === 'live' ? (
          <LivePublishStatus
            variant={
              liveUpdating
                ? 'sending'
                : !liveClipsReady
                  ? 'hidden'
                  : liveChangeLines.length
                    ? 'pending'
                    : liveReceipt
                      ? 'receipt'
                      : 'hidden'
            }
            changes={liveChangeLines}
            serverAccepted={!!liveReceipt?.server}
            playerAccepted={!!liveReceipt?.player}
            liveBusy={liveUpdating}
            onLive={
              liveChangeLines.length || liveUpdating
                ? () => void handleUpdateLive()
                : undefined
            }
          />
        ) : null}

        <div className={legacyAgencyLayout || modalSection === 'clips' ? 'p-6 space-y-3' : ''}>
          {isOrderApproved && orderForPanels && !(isAgency && !legacyAgencyLayout) ? (
          <div className={modalSection === 'clips' ? '' : 'hidden'}>
            <OrderClipsPanel
              order={orderForPanels}
              liveActive={liveState.status === 'live'}
              liveSentScreenNames={liveState.screenNames}
              liveNeedsUpdate={liveDirty}
              livePublishBusy={liveUpdating}
              publishedClipStamp={liveState.publishedSnapshot?.clipStamp}
              livePublishedAt={liveState.status === 'live' ? liveState.publishedAt : undefined}
              onClipStampChange={setLiveClipStamp}
              onLiveClipFacts={setLiveClipFacts}
              onLiveRemovals={setLiveRemovals}
              onLiveClipsReady={setLiveClipsReady}
              onLivePublishBusy={setLiveUpdating}
              onLiveNeedsUpdate={() => setLiveDirty(true)}
              onLiveChange={(next) => {
                setLiveState(next);
                if (next.status === 'live') {
                  skipLiveDirtyRef.current = true;
                  liveContentKeyRef.current = liveContentKey;
                  setLiveDirty(false);
                  setLiveReceipt({ server: true, player: false });
                } else {
                  liveContentKeyRef.current = null;
                  setLiveDirty(false);
                  setLiveReceipt(null);
                }
                handleInputChange('media_received', next.status === 'live' ? true : !!formData.media_received);
                if (isLocalTest) {
                  const updated = getTestOrder(order.id);
                  if (updated) onOrderUpdated?.(updated);
                } else {
                  onOrderUpdated?.({
                    ...order,
                    media_received: next.status === 'live' ? true : order.media_received,
                    details: {
                      ...(order.details || {}),
                      live: next,
                    },
                  });
                }
              }}
              onClockOverlayChange={(enabled) => {
                const clockOverlay = { enabled, zone: 'bottom' as const };
                setFormData((prev) => ({
                  ...prev,
                  details: {
                    ...(prev.details || order.details || {}),
                    clockOverlay,
                  },
                }));
                if (isLocalTest) {
                  const updated = getTestOrder(order.id);
                  if (updated) onOrderUpdated?.(updated);
                } else {
                  onOrderUpdated?.({
                    ...order,
                    details: {
                      ...(order.details || {}),
                      clockOverlay,
                    },
                  });
                }
              }}
              onMediaCoverageChange={(coverage) => {
                // Tik partnerių ekranai – media žymima ranka, klipų padengimo nesaugom.
                if (manualMedia) return;
                const mediaCoverage = {
                  ok: coverage.ok,
                  total: coverage.total,
                  unit: 'resolution' as const,
                  updatedAt: new Date().toISOString(),
                };
                setFormData((prev) => ({
                  ...prev,
                  details: {
                    ...(prev.details || order.details || {}),
                    mediaCoverage,
                  },
                }));
                if (isLocalTest) {
                  const fresh = getTestOrder(order.id);
                  if (fresh) {
                    const updated = upsertTestOrder(
                      {
                        ...fresh,
                        details: {
                          ...fresh.details,
                          isTest: true,
                          mediaCoverage,
                        },
                      },
                      { keepUpdated: true }
                    );
                    onOrderUpdated?.(updated);
                  }
                  return;
                }
                if (playSandbox) return;
                void PocketBaseService.updateOrder(order.id, {
                  details: {
                    ...(order.details || {}),
                    mediaCoverage,
                  },
                })
                  .then((updated) => onOrderUpdated?.(updated))
                  .catch((err) => {
                    console.error('Nepavyko išsaugoti mediaCoverage:', err);
                  });
              }}
              allowLivePublish={!isAgency}
            />
          </div>
          ) : null}
          {modalSection !== 'clips' && !isAgency ? (
          <>
          {liveOpenNotice ? (
            <p className="border-b border-gray-200 px-6 py-2.5 text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300" role="status">
              {liveOpenNotice}
            </p>
          ) : null}

          <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] border-b border-gray-200 dark:border-gray-700">
            <div className="border-r border-gray-200 px-6 py-4 dark:border-gray-700">
              <div className="flex items-start gap-6">
                <label className="block">
                  <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Pradžia</span>
                  <input
                    type="text"
                    value={formData.from ? formatDateForDisplay(formData.from) : ''}
                    onChange={(e) => handleInputChange('from', e.target.value)}
                    pattern="\d{4}-\d{2}-\d{2}"
                    placeholder="yyyy-mm-dd"
                    className={dateFieldClass}
                  />
                </label>
                <label className="block border-l border-gray-200 pl-6 dark:border-gray-700">
                  <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Pabaiga</span>
                  <input
                    type="text"
                    value={formData.to ? formatDateForDisplay(formData.to) : ''}
                    onChange={(e) => handleInputChange('to', e.target.value)}
                    pattern="\d{4}-\d{2}-\d{2}"
                    placeholder="yyyy-mm-dd"
                    className={dateFieldClass}
                  />
                </label>
              </div>
              {periodsActive && formData.from && formData.to ? (
                <ActivePeriodsSummary
                  from={formData.from}
                  to={formData.to}
                  periods={sortBillingPeriods(billingPeriods)
                    .filter((period) => period.active_from && period.active_to)
                    .map((period) => ({ from: period.active_from, to: period.active_to }))}
                  activeDays={activeDayCount}
                  error={periodsError}
                  editing={billingPeriodsPanelOpen}
                  onEdit={() => setBillingPeriodsPanelOpen((open) => !open)}
                />
              ) : (
              <div className="mt-1.5 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                <span>
                  {campaignDayCount === 1 ? '1 diena' : `${campaignDayCount} d.`}
                  {weeksDisplay ? ` · ${weeksDisplay}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setBillingPeriodsPanelOpen((open) => {
                      const nextOpen = !open;
                      if (!nextOpen && billingPeriods.length === 0) {
                        setCustomBillingPeriodsEnabled(false);
                      }
                      return nextOpen;
                    });
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors ${
                    customBillingPeriodsEnabled || billingPeriodsPanelOpen
                      ? 'bg-amber-100 text-amber-700 hover:bg-amber-200 dark:bg-amber-950/50 dark:text-amber-300'
                      : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300'
                  }`}
                  title="Nestandartinis sąskaitavimas — keli aktyvūs periodai"
                  aria-pressed={billingPeriodsPanelOpen}
                >
                  <ArrowsRightLeftIcon className="h-3.5 w-3.5" />
                  {customBillingPeriodsEnabled || billingPeriodsPanelOpen ? 'Aktyvūs periodai' : null}
                </button>
              </div>
              )}
            </div>
            <div className="px-6 py-4">
              <OrderSumField
                value={Number(formData.final_price) || 0}
                manual={isSpecOrder}
                calculatorValue={calculatorPrice}
                multiMonth={monthlySums.length > 1}
                onSave={(value) => {
                  setIsSpecOrder(Math.abs(value - calculatorPrice) >= 0.01);
                  handleInputChange('final_price', value);
                }}
                onReset={() => {
                  setIsSpecOrder(false);
                  handleInputChange('final_price', calculatorPrice);
                }}
              />
            </div>
          </div>

          {scheduleOrder && billingPeriodsPanelOpen ? (
            <div className="border-b border-gray-200 px-6 pb-4 dark:border-gray-700">
              <OrderBillingPeriodsSection
                order={scheduleOrder}
                hidePreview
                enabled={customBillingPeriodsEnabled}
                periods={billingPeriods}
                onEnabledChange={setCustomBillingPeriodsEnabled}
                onPeriodsChange={setBillingPeriods}
                onClose={() => {
                  setBillingPeriodsPanelOpen(false);
                  if (billingPeriods.length === 0) {
                    setCustomBillingPeriodsEnabled(false);
                  }
                }}
              />
            </div>
          ) : null}

          <div className="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Ką daryti</h3>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {checklistLoading ? 'Tikrinama…' : `${checklistDone} iš ${checklistTotal} atlikta`}
              </span>
            </div>
            <div className="mb-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{
                  width: `${checklistLoading || !checklistTotal ? 0 : (checklistDone / checklistTotal) * 100}%`,
                }}
              />
            </div>
            {checklist.map((step) => (
              <ChecklistRow
                key={step.id}
                state={step.state}
                title={step.title}
                sub={step.sub}
                onToggle={step.onToggle}
                toggleLabel={step.toggleLabel}
                actions={step.actions}
                icon={step.icon}
              />
            ))}
          </div>

          {activeMonthRows.length > 1 ? (
            <MonthInvoicesSection
              rows={monthRows}
              loading={monthStatusesLoading}
              onToggle={(row, field, value) => void handleToggleMonthInvoice(row, field, value)}
            />
          ) : null}

          <div ref={partnerSectionRef} className="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
            <div className="mb-1 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                {expectSendable ? 'Planas ir klipai owneriams' : 'Reklamos planas'}
              </h3>
              <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                {partnerPackageSentAt ? (
                  <span>Išsiųsta {formatSentPackageTime(partnerPackageSentAt)}</span>
                ) : null}
                <button
                  type="button"
                  disabled={!!exportingPartnerId || exportingCombined || sendingPartnerPlans}
                  onClick={handleCombinedPlanExcelExport}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-700"
                  title="Visi tiekėjai viename Excel faile"
                >
                  {exportingCombined ? (
                    <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-gray-400" />
                  ) : (
                    <ArrowDownTrayIcon className="h-3.5 w-3.5" />
                  )}
                  Bendras Excel
                </button>
              </div>
            </div>

            {exportError && (
              <p className="my-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/50 dark:text-red-200">
                {exportError}
              </p>
            )}

            {exportPartnersLoading ? (
              <div aria-label="Kraunami partneriai…">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="flex h-[41px] items-center gap-3 border-t border-gray-100 dark:border-gray-700/60"
                  >
                    <span className="h-3 w-28 animate-pulse rounded bg-gray-100 dark:bg-gray-700" />
                    <span className="ml-auto h-3 w-24 animate-pulse rounded bg-gray-100 dark:bg-gray-700" />
                  </div>
                ))}
              </div>
            ) : exportPartners.length === 0 ? (
              <p className="py-2 text-sm text-gray-500 dark:text-gray-400">Šiame užsakyme partnerių ekranų nėra.</p>
            ) : (
              <div>
                {exportPartners.map((partner) => {
                  const delivery = partnerDeliveryById[partner.id];
                  const confirmed = Boolean(delivery?.plan?.confirmed || delivery?.clips?.confirmed);
                  const sent = Boolean(delivery?.plan?.sent || delivery?.clips?.sent);
                  const isExporting = exportingPartnerId === partner.id;
                  return (
                    <div
                      key={partner.id}
                      className="grid grid-cols-[minmax(0,1fr)_72px_116px_32px] items-center gap-2 border-t border-gray-100 py-2 text-sm dark:border-gray-700/60"
                    >
                      <span className="truncate text-gray-900 dark:text-gray-100">{partner.name}</span>
                      <span className="tabular-nums text-gray-500 dark:text-gray-400">{partner.screenCount} ekr.</span>
                      <span>
                        {isOwnPartner(partner) ? (
                          <span className={`${pillClass} bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300`}>
                            Mūsų ekranai
                          </span>
                        ) : confirmed ? (
                          <span className={`${pillClass} bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-800/60`}>
                            <CheckIcon className="h-3.5 w-3.5" />
                            Patvirtino
                          </span>
                        ) : sent ? (
                          <span className={`${pillClass} bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-800/60`}>
                            <ClockIcon className="h-3.5 w-3.5" />
                            Laukia
                          </span>
                        ) : (
                          <span className={`${pillClass} bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300`}>
                            Nesiųsta
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        disabled={!!exportingPartnerId || exportingCombined || sendingPartnerPlans}
                        onClick={() => handlePartnerPlanExcelExport(partner)}
                        className="justify-self-end rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                        title={`${partner.name}: atsisiųsti Excel (${partner.screenCount} ekr.)`}
                        aria-label={`${partner.name}: atsisiųsti Excel`}
                      >
                        {isExporting ? (
                          <span className="block h-4 w-4 animate-pulse rounded-full bg-sky-400" />
                        ) : (
                          <ArrowDownTrayIcon className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {expectSendable ? (
            <div className="mt-3 space-y-2">
              <input
                ref={clipsUrlInputRef}
                type="url"
                value={clipsUrl}
                onChange={(e) => setClipsUrl(e.target.value)}
                placeholder="Įklijuok video nuorodą (we.tl/…)"
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
              />
              <textarea
                value={deliveryNote}
                onChange={(e) => setDeliveryNote(e.target.value)}
                maxLength={2000}
                rows={2}
                placeholder="Pastaba partneriams (neprivaloma), pvz.: X klipas 08.09–09.01, Y klipas 09.02–10.01"
                className="w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  Vienas laiškas: Excel planas + nuoroda + pastaba
                </span>
                <button
                  type="button"
                  disabled={
                    !!exportingPartnerId ||
                    exportingCombined ||
                    sendingPartnerPlans ||
                    sendablePartners.length === 0 ||
                    !clipsUrl.trim()
                  }
                  onClick={() => void handleSendPartnerPackage()}
                  className={headerBtn}
                  title="Siųsti planą ir klipus visiems owneriams (be Piksel)"
                >
                  {sendingPartnerPlans ? (
                    <span className="h-4 w-4 shrink-0 animate-pulse rounded-full bg-gray-400" />
                  ) : (
                    <PaperAirplaneIcon className="h-4 w-4 shrink-0" />
                  )}
                  {sendingPartnerPlans ? 'Siunčiama…' : 'Siųsti partneriams'}
                </button>
              </div>
            </div>
            ) : null}
          </div>

          <div className="px-6 py-4">
            <NotesTabs
              tabs={[
                {
                  id: 'notes',
                  label: 'Užrašai',
                  count: comments.length || undefined,
                  content: (
                    <div>
                      {commentEditor}
                      {commentList}
                    </div>
                  ),
                },
                {
                  id: 'files',
                  label: 'Failai',
                  count: pendingPrintscreens.length + printScreens.length,
                  content: filesBlock,
                },
                {
                  id: 'reminders',
                  label: 'Priminimai',
                  count: reminders.length,
                  content: (
                    <div className="space-y-4">
                      {reminderForm}
                      {reminderList}
                    </div>
                  ),
                },
              ]}
            />
          </div>
          </>
          ) : null}
          {modalSection !== 'clips' && isAgency && !legacyAgencyLayout ? (
            agencyOrderDetails
          ) : null}
          {modalSection !== 'clips' && legacyAgencyLayout ? (
          <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Pavadinimas
                    </label>
                    <input
                      type="text"
                      value={formData.client || ''}
                      onChange={(e) => handleInputChange('client', e.target.value)}
                      readOnly={isAgency}
                      className={`w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${readOnlyFieldClass}`}
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Statusas
                    </label>
                    {isAgency ? (
                      <div
                        className={`flex items-center gap-2 w-full px-3 py-2 border rounded-lg ${
                          formData.approved
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:border-emerald-700 dark:text-emerald-200'
                            : 'border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:border-amber-700 dark:text-amber-200'
                        }`}
                      >
                        {formData.approved && (
                          <CheckCircleIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )}
                        <span className="text-sm font-medium">
                          {formData.approved ? 'Patvirtinta' : 'Nepatvirtinta'}
                        </span>
                        {liveState.status === 'live' && formData.approved ? (
                          <LiveStatusBadge
                            alerts={liveScreenAlerts}
                            className="ml-auto inline-flex h-[25px] items-center gap-1 rounded-full bg-emerald-600 px-2 text-[10px] font-bold uppercase leading-none tracking-wide text-white"
                          />
                        ) : null}
                      </div>
                    ) : (
                      <div
                        className="relative inline-flex w-full rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-gray-600 dark:bg-gray-900/50"
                        role="group"
                        aria-label="Kampanijos statusas"
                      >
                        {liveState.status === 'live' && formData.approved ? (
                          <LiveStatusBadge
                            alerts={liveScreenAlerts}
                            className="absolute -right-1.5 -top-2 z-10 inline-flex h-[25px] -translate-x-[20px] items-center gap-1 rounded-full bg-emerald-600 px-2 text-[10px] font-bold uppercase leading-none tracking-wide text-white shadow-sm"
                          />
                        ) : null}
                        <button
                          type="button"
                          onClick={() => handleApprovedChange(false)}
                          disabled={approvalBusy}
                          aria-pressed={!formData.approved}
                          className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors disabled:opacity-60 ${
                            !formData.approved
                              ? 'bg-amber-50 text-amber-800 shadow-sm ring-1 ring-amber-200/80 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-800/60'
                              : 'text-gray-500 hover:bg-white/70 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-800/60 dark:hover:text-gray-200'
                          }`}
                        >
                          {approvalBusy ? 'Stabdoma…' : 'Nepatvirtinta'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApprovedChange(true)}
                          disabled={approvalBusy}
                          aria-pressed={!!formData.approved}
                          className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors disabled:opacity-60 ${
                            formData.approved
                              ? 'bg-emerald-50 text-emerald-800 shadow-sm ring-1 ring-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-800/60'
                              : 'text-gray-500 hover:bg-white/70 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-800/60 dark:hover:text-gray-200'
                          }`}
                        >
                          Patvirtinta
                        </button>
                      </div>
                    )}
                  </div>
                  </div>
          {liveOpenNotice ? (
            <p className="text-sm text-gray-600 dark:text-gray-300" role="status">
              {liveOpenNotice}
            </p>
          ) : null}

          <div className="space-y-2">
                  <div>
                    <div className="mb-2 flex items-center gap-2">
                      <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        Transliacijų laikotarpis
                      </label>
                      {!isAgency && (
                        <button
                          type="button"
                          onClick={() => {
                            setBillingPeriodsPanelOpen((open) => {
                              const nextOpen = !open;
                              if (!nextOpen && billingPeriods.length === 0) {
                                setCustomBillingPeriodsEnabled(false);
                              }
                              return nextOpen;
                            });
                          }}
                          className={`inline-flex items-center rounded-md p-1 transition-colors ${
                            customBillingPeriodsEnabled || billingPeriodsPanelOpen
                              ? 'bg-amber-100 text-amber-700 hover:bg-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50'
                              : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:text-gray-500 dark:hover:bg-gray-700 dark:hover:text-gray-300'
                          }`}
                          title="Nestandartinis sąskaitavimas — keli aktyvūs periodai"
                          aria-label="Nestandartinis sąskaitavimas"
                          aria-pressed={billingPeriodsPanelOpen}
                        >
                          <ArrowsRightLeftIcon className="h-4 w-4" />
                        </button>
                      )}
                      {!isAgency && (
                        <button
                          type="button"
                          onClick={() => setSpecOrderPanelOpen((open) => !open)}
                          className={`inline-flex items-center rounded-md p-1 transition-colors ${
                            isSpecOrder || specOrderPanelOpen
                              ? 'bg-amber-100 text-amber-700 hover:bg-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50'
                              : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:text-gray-500 dark:hover:bg-gray-700 dark:hover:text-gray-300'
                          }`}
                          title="Spec. užsakymas — rankinė kaina"
                          aria-label="Spec. užsakymas"
                          aria-pressed={specOrderPanelOpen}
                        >
                          <BanknotesIcon className="h-4 w-4" />
                        </button>
                      )}
                    </div>
              <div className="flex items-center space-x-2">
                <input
                  type="text"
                  value={formData.from ? formatDateForDisplay(formData.from) : ''}
                  onChange={(e) => handleInputChange('from', e.target.value)}
                  pattern="\d{4}-\d{2}-\d{2}"
                  placeholder="yyyy-mm-dd"
                  readOnly={isAgency}
                  className={`flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${readOnlyFieldClass}`}
                />
                <span className="text-gray-500">→</span>
                    <input
                      type="text"
                      value={formData.to ? formatDateForDisplay(formData.to) : ''}
                      onChange={(e) => handleInputChange('to', e.target.value)}
                      pattern="\d{4}-\d{2}-\d{2}"
                      placeholder="yyyy-mm-dd"
                  readOnly={isAgency}
                  className={`flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${readOnlyFieldClass}`}
                    />
                  </div>
                  </div>

                        <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
              <div className="text-sm text-gray-900 dark:text-white">
                <span className="font-normal">Savaitės:</span> <span className="font-semibold">{weeksDisplay}</span>
              </div>
            </div>

            {!isAgency && specOrderPanelOpen && (
              <OrderSpecPriceSection
                enabled={isSpecOrder}
                price={formData.final_price ?? 0}
                onEnabledChange={(enabled) => {
                  setIsSpecOrder(enabled);
                  if (!enabled && order) {
                    setFormData((prev) => ({
                      ...prev,
                      final_price: resolveOrderPrice(order) || 0,
                    }));
                  }
                }}
                onPriceChange={(price) => handleInputChange('final_price', price)}
                onClose={() => setSpecOrderPanelOpen(false)}
                onDisable={() => {
                  if (order) {
                    setFormData((prev) => ({
                      ...prev,
                      final_price: resolveOrderPrice(order) || 0,
                    }));
                  }
                }}
              />
            )}
              </div>


                {formData.from && formData.to && formData.final_price && (
            <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                    <p className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-[5px]">
                      Sumų pasiskirstymas:
                    </p>
                    <div className="space-y-2">
                      {monthlySums.map((month) => (
                        <div key={`${month.year}-${month.month}`} className="text-sm text-gray-900 dark:text-white">
                          {month.monthName.charAt(0).toUpperCase() + month.monthName.slice(1)} {month.year} ({month.days} d.) → {month.amount.toFixed(2)}€
                        </div>
                      ))}
                      <div className="pt-3 border-t border-gray-200 dark:border-gray-600">
                        <div className="text-sm text-gray-900 dark:text-white flex items-center">
                          <span className="font-normal">Viso:</span>{' '}
                          <span className="font-semibold">{formData.final_price?.toFixed(2)}€</span>
                          {quote && (
                            <button
                              onClick={() => {
                                const url = order?.viaduct ? quote.viaduct_link : quote.link;
                                window.open(url, '_blank');
                              }}
                              className="ml-2 text-gray-400 hover:text-gray-600 transition-colors"
                              title="Atidaryti skaičiuoklę"
                            >
                              🔗
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {scheduleOrder && !isAgency && billingPeriodsPanelOpen && (
                  <OrderBillingPeriodsSection
                    order={scheduleOrder}
                    enabled={customBillingPeriodsEnabled}
                    periods={billingPeriods}
                    onEnabledChange={setCustomBillingPeriodsEnabled}
                    onPeriodsChange={setBillingPeriods}
                    onClose={() => {
                      setBillingPeriodsPanelOpen(false);
                      if (billingPeriods.length === 0) {
                        setCustomBillingPeriodsEnabled(false);
                      }
                    }}
                  />
                )}

                {scheduleOrder && isAgency && billingPeriods.length > 0 && (
                  <OrderBillingPeriodsReadOnly order={scheduleOrder} periods={billingPeriods} />
                )}

                {isAgency && (
                  <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                    <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      OTS pagal miestą
                    </p>
                    {otsLoading ? (
                      <p className="text-sm text-gray-500 dark:text-gray-400">Skaičiuojama...</p>
                    ) : cityOtsRows.length > 0 ? (
                      <div className="space-y-1">
                        {cityOtsRows.map((row) => (
                          <div
                            key={row.label}
                            className="text-sm text-gray-900 dark:text-white"
                          >
                            <span className="inline-flex items-baseline gap-2 flex-wrap">
                              <span>
                                {row.label}
                                <span className="text-gray-500 dark:text-gray-400 font-normal">
                                  {' '}
                                  ({row.screenCount} ekr.)
                                </span>
                              </span>
                              <span className="tabular-nums">
                                {formatOts(row.ots)}
                              </span>
                            </span>
                          </div>
                        ))}
                        <div className="pt-3 mt-2 border-t border-gray-200 dark:border-gray-600">
                          <span className="inline-flex items-baseline gap-2 text-sm text-gray-900 dark:text-white">
                            <span className="font-bold">Bendra OTS:</span>
                            <span className="font-bold tabular-nums">
                              {formatOts(cityOtsRows.reduce((sum, row) => sum + row.ots, 0))}
                            </span>
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 dark:text-gray-400">OTS duomenų nėra</p>
                    )}
                  </div>
                )}

                <div className="rounded-lg border border-dashed border-emerald-300/70 bg-gray-50 p-4 dark:border-emerald-700/60 dark:bg-gray-700/80">
                  <div className="mb-3">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
                      <TableCellsIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      Reklamos planas ir klipai
                    </h3>
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      {isAgency
                        ? 'Excel parsisiunčiamas iš užsakymo duomenų'
                        : 'Vienas laiškas owneriams: Excel planas + video nuoroda'}
                    </p>
                  </div>

                  {exportError && (
                    <p className="mb-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/50 dark:text-red-200">
                      {exportError}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {!isAgency && formData.approved && (
                      <button
                        type="button"
                        onClick={() => setAtaskaitaOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200/90 bg-white px-3 py-1.5 text-sm font-medium text-amber-900 transition-colors hover:bg-amber-50 dark:border-amber-800 dark:bg-gray-800 dark:text-amber-200 dark:hover:bg-amber-950/30"
                        title="Parodymų ataskaita — Piksel ekranai (Panorama = realūs)"
                      >
                        <ChartBarIcon className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        Ataskaita
                      </button>
                    )}
                    {exportPartnersLoading && !isAgency ? (
                      <p className="self-center text-sm text-gray-500 dark:text-gray-400">
                        Kraunami partneriai…
                      </p>
                    ) : (
                      <>
                        {!isAgency &&
                          exportPartners.map((partner) => {
                            const isExporting = exportingPartnerId === partner.id;
                            const delivery = partnerDeliveryById[partner.id];
                            const confirmed = Boolean(
                              delivery?.plan?.confirmed || delivery?.clips?.confirmed
                            );
                            const sent = Boolean(
                              delivery?.plan?.sent || delivery?.clips?.sent
                            );
                            const deliveryClass = confirmed
                              ? 'border-emerald-200/90 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
                              : sent
                                ? 'border-amber-200/90 bg-amber-50 text-amber-950 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100'
                                : 'border-gray-200/90 bg-white text-gray-800 hover:bg-sky-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-sky-950/30';
                            return (
                              <button
                                key={partner.id}
                                type="button"
                                disabled={
                                  !!exportingPartnerId ||
                                  exportingCombined ||
                                  sendingPartnerPlans
                                }
                                onClick={() => handlePartnerPlanExcelExport(partner)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${deliveryClass}`}
                                title={`${partner.name}: atsisiųsti Excel (${partner.screenCount} ekr.)`}
                              >
                                {isExporting ? (
                                  <span className="h-4 w-4 shrink-0 animate-pulse rounded-full bg-sky-400" />
                                ) : (
                                  <ArrowDownTrayIcon className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                                )}
                                <span>{partner.name}</span>
                                {isExporting && (
                                  <span className="text-xs text-gray-500">…</span>
                                )}
                                <span className="text-xs opacity-60">
                                  ({partner.screenCount})
                                </span>
                              </button>
                            );
                          })}
                        <button
                          type="button"
                          disabled={
                            !!exportingPartnerId ||
                            exportingCombined ||
                            sendingPartnerPlans
                          }
                          onClick={handleCombinedPlanExcelExport}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200/90 bg-white px-3 py-1.5 text-sm font-medium text-violet-800 transition-colors hover:bg-violet-50 disabled:opacity-50 dark:border-violet-800 dark:bg-gray-800 dark:text-violet-200 dark:hover:bg-violet-950/30"
                          title={
                            isAgency
                              ? 'Atsisiųsti Excel'
                              : 'Visi tiekėjai viename Excel faile'
                          }
                        >
                          {exportingCombined ? (
                            <span className="h-4 w-4 shrink-0 animate-pulse rounded-full bg-violet-400" />
                          ) : (
                            <ArrowDownTrayIcon className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
                          )}
                          {isAgency ? '.xls' : 'Bendras'}
                          {exportingCombined && (
                            <span className="text-xs text-gray-500">…</span>
                          )}
                        </button>
                      </>
                    )}
                  </div>

                  {!isAgency && (
                    <div className="mt-3 space-y-2">
                      {partnerPackageSentAt ? (
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          Išsiųsta {formatSentPackageTime(partnerPackageSentAt)}. Nuoroda ir pastaba lieka šiame užsakyme.
                        </p>
                      ) : null}
                      <input
                        type="url"
                        value={clipsUrl}
                        onChange={(e) => setClipsUrl(e.target.value)}
                        placeholder="https://we.tl/… video nuoroda"
                        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-200 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                      />
                      <textarea
                        value={deliveryNote}
                        onChange={(e) => setDeliveryNote(e.target.value)}
                        maxLength={2000}
                        rows={3}
                        placeholder={
                          'Pastaba owneriams (neprivaloma), pvz.:\nX klipas 08.09–09.01\nY klipas 09.02–10.01'
                        }
                        className="w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-200 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={
                            !!exportingPartnerId ||
                            exportingCombined ||
                            sendingPartnerPlans ||
                            exportPartners.length === 0 ||
                            !clipsUrl.trim()
                          }
                          onClick={() => void handleSendPartnerPackage()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-900 bg-white px-3 py-1.5 text-sm font-medium text-gray-900 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-200 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
                          title="Siųsti planą ir klipus visiems owneriams (be Piksel)"
                        >
                          {sendingPartnerPlans ? (
                            <span className="h-4 w-4 shrink-0 animate-pulse rounded-full bg-gray-400" />
                          ) : (
                            <PaperAirplaneIcon className="h-4 w-4 shrink-0" />
                          )}
                          Siųsti
                          {sendingPartnerPlans && (
                            <span className="text-xs text-gray-500">…</span>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>


          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Komentaras
              </label>
              {commentEditor}

              {commentList}
            </div>

            <div className="space-y-4">
              {filesBlock}
            </div>
          </div>

              {reminderForm}

              {reminderList}
          </>
          ) : null}
        </div>
        </div>

        <div className={`flex shrink-0 items-center gap-3 p-6 border-t border-gray-200 dark:border-gray-700 ${isAgency ? 'justify-end' : 'justify-between'}`}>
          {!isAgency && (
          <div className="relative" ref={deleteConfirmRef}>
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen((open) => !open)}
              disabled={deleting}
              className={modalBtnDanger}
            >
              Ištrinti
            </button>
            {deleteConfirmOpen && (
              <div className="absolute bottom-full left-0 z-30 mb-2 w-64 rounded-xl border border-gray-200 bg-white p-3 shadow-xl dark:border-gray-700 dark:bg-gray-900">
                <p className="text-sm font-medium text-gray-900 dark:text-white">
                  Ar tikrai ištrinti šį užsakymą?
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmOpen(false)}
                    disabled={deleting}
                    className={modalBtnSecondary}
                  >
                    Atšaukti
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    disabled={deleting}
                    className="px-4 py-2 text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
                  >
                    {deleting ? 'Trinama...' : 'Ištrinti'}
                  </button>
                </div>
              </div>
            )}
          </div>
          )}
          
          <div className="flex gap-2 sm:gap-3 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className={modalBtnSecondary}
            >
              Uždaryti
            </button>
            {!isAgency && (
            <button
              type="button"
              onClick={handleSave}
              disabled={loading}
              className={modalBtnPrimary}
            >
              {loading ? 'Išsaugoma...' : 'Išsaugoti'}
            </button>
            )}
          </div>
        </div>
      </div>
      </div>
    </div>
    {playSandbox && (
      <OrderMediaCheckModal
        isOpen={mediaCheckOpen}
        orderId={order.id}
        order={order}
        screenIds={order.screens || []}
        mediaReceived={!!formData.media_received}
        onClose={() => setMediaCheckOpen(false)}
        onMarkMediaReceived={
          manualMedia
            ? () => {
                if (!formData.media_received) handleToggleManualMedia();
                setMediaCheckOpen(false);
              }
            : undefined
        }
      />
    )}
    <OrderAtaskaitaModal
      isOpen={ataskaitaOpen}
      order={order}
      onClose={() => setAtaskaitaOpen(false)}
    />
    </>
  );
}