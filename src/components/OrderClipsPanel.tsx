'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpTrayIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  FilmIcon,
  MagnifyingGlassIcon,
  PlayIcon,
  RectangleStackIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import type { Order } from '@/types';
import {
  addOrderClip,
  addOrderClipFromServer,
  measureOrderClip,
  setOrderClipFileChange,
  clipCanPickScreens,
  clipHasCustomDisplayRange,
  clipHasCustomSchedule,
  clipScreensAreManual,
  clipsPanelScreens,
  compatibleScreensForClip,
  evaluateOrderClips,
  owexxClipSendDecision,
  formatClipDisplayRangeHint,
  clipIsAwaitingCloud,
  isClipPendingRemoval,
  listOrderClips,
  loadOrderClipBlob,
  removeOrderClip,
  resolveClipDisplayRange,
  resolveClipUploadKind,
  resolveOrderClipScreens,
  revokeClipPreviewUrls,
  screenMediaKind,
  screenMediaKindLabel,
  screensFromOrderPlan,
  summarizePlanMediaCoverage,
  updateOrderClip,
  type OrderClipRecord,
  type OrderClipScreen,
} from '@/lib/order-clips';
import { publishOrderLive, unpublishOrderLive, clipIdsFromLiveStamp, orderLiveClipStamp, type LiveClipFact, type LiveClipRemoval, type OrderLiveState } from '@/lib/order-live';
import { owexxLivePushEnabled } from '@/lib/owexx-live-push';
import { isOwexxOwner, owexxLinkForScreenId } from '@/lib/owexx-screen-codes';
import {
  addClipsButtonLabel,
  clipDisplayName,
  fetchPlayerMedia,
  findSameMediaFile,
  formatMediaBytes,
  measurePlayerMediaSize,
  playerMediaMime,
  playerMediaThumbUrl,
  type PlayerMediaFile,
} from '@/lib/player-media';
import {
  classifyNewClipChange,
  clipTimeLines,
  listClipRemovals,
  storedUploadTime,
  recordClipRemoval,
  type ClipRemovalNotice,
} from '@/lib/clip-times';
import { getTestOrder, isTestOrder, upsertTestOrder } from '@/lib/test-orders';
import { pushClipToPlayer } from '@/lib/player-bridge';
import {
  fetchAdminState,
  fetchMonitoring,
  normalizePlayerScreenName,
  screenPlayerStatus,
  type MonitorScreen,
  type PlayerDevice,
  type ScreenPlayerStatus,
} from '@/lib/player-devices';
import { resolveScreenClipAlert } from '@/lib/screen-clip-alert';
import { readFileResolution } from '@/lib/media-resolution-check';
import { clipScreensHeadline, formatUpdatedAgo, groupClipScreens, latestClipTime } from '@/lib/clip-screen-groups';
import { modalBtnPrimary, modalBtnSecondary } from '@/lib/portal-ui';

function clipPreviewKind(clip: OrderClipRecord): 'image' | 'video' {
  const mime = clip.mimeType || '';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  const name = clip.filename.toLowerCase();
  if (/\.(png|jpe?g|gif|webp|svg)$/.test(name)) return 'image';
  return 'video';
}

function filesFromDataTransfer(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const fromFiles = Array.from(dt.files || []);
  if (fromFiles.length) return fromFiles;
  const fromItems: File[] = [];
  for (const item of Array.from(dt.items || [])) {
    if (item.kind !== 'file') continue;
    const file = item.getAsFile();
    if (file) fromItems.push(file);
  }
  return fromItems;
}

type OrderClipsPanelProps = {
  order: Order;
  /** Rodyti Live mygtuką (publish į ekranus) */
  allowLivePublish?: boolean;
  liveActive?: boolean;
  /** Ekranai, į kuriuos paskutinis Live jau nusiuntė playlist */
  liveSentScreenNames?: string[];
  /** Planas / klipai pasikeitė po paskutinio Live */
  liveNeedsUpdate?: boolean;
  livePublishBusy?: boolean;
  publishedClipStamp?: string;
  /** Dabartinio Live publikacijos laikas, jei orderis dabar ekranuose. */
  livePublishedAt?: string;
  onClipStampChange?: (stamp: string) => void;
  onLiveClipFacts?: (clips: LiveClipFact[]) => void;
  onLiveRemovals?: (removals: LiveClipRemoval[]) => void;
  /** True tik kai šio užsakymo klipų sąrašas jau nuskaitytas, ne tuščias tarpinis. */
  onLiveClipsReady?: (ready: boolean) => void;
  onLivePublishBusy?: (busy: boolean) => void;
  onLiveNeedsUpdate?: () => void;
  /** Po per-publish kai keičiasi klipo datos Live ON */
  onLiveChange?: (next: OrderLiveState) => void;
  /** Išsaugo clockOverlay į order.details (Hub / PocketBase) */
  onClockOverlayChange?: (enabled: boolean) => void;
  /** Plano media padengimas lentelės Media stulpeliui (8/10) */
  onMediaCoverageChange?: (coverage: { ok: number; total: number }) => void;
};

/** Atsisiuntimas originaliu pavadinimu: vietinis failas – tiesiai, serverio – per mūsų API. */
function clipDownloadHref(url: string, filename: string): string {
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;
  return `/api/clip-download?url=${encodeURIComponent(url)}&name=${encodeURIComponent(filename)}`;
}

export function OrderClipsPanel({
  order,
  allowLivePublish,
  liveActive,
  liveSentScreenNames,
  liveNeedsUpdate,
  livePublishBusy,
  publishedClipStamp,
  livePublishedAt,
  onClipStampChange,
  onLiveClipFacts,
  onLiveRemovals,
  onLiveClipsReady,
  onLivePublishBusy,
  onLiveNeedsUpdate,
  onLiveChange,
  onClockOverlayChange,
  onMediaCoverageChange,
}: OrderClipsPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const clockMenuRef = useRef<HTMLDivElement>(null);
  const previewRequestRef = useRef(0);
  const [screens, setScreens] = useState<OrderClipScreen[]>([]);
  const [clips, setClips] = useState<OrderClipRecord[]>([]);
  const [clipsKnown, setClipsKnown] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  /** Įkėlimo į player.piksel.lt būsena kiekvienam klipui (tik šioje naršyklėje, kol keliama). */
  const [serverUpload, setServerUpload] = useState<
    Record<string, { state: 'uploading'; percent: number } | { state: 'failed'; error: string }>
  >({});
  const [livePublishPhase, setLivePublishPhase] = useState<'idle' | 'sending' | 'sent'>('idle');
  /** Kurį laiką po siuntimo ekranai dar nespėjo patvirtinti – nerodom raudono „nenuėjo“. */
  const DELIVERY_GRACE_MS = 90_000;
  const [graceNow, setGraceNow] = useState(() => Date.now());
  const publishedAtMs = Date.parse(String(livePublishedAt || ''));
  const deliveryGraceActive =
    livePublishPhase === 'sending' ||
    !!livePublishBusy ||
    (Number.isFinite(publishedAtMs) && graceNow - publishedAtMs < DELIVERY_GRACE_MS);
  useEffect(() => {
    if (!deliveryGraceActive) return;
    const timer = window.setInterval(() => setGraceNow(Date.now()), 3_000);
    return () => window.clearInterval(timer);
  }, [deliveryGraceActive]);
  useEffect(() => {
    setGraceNow(Date.now());
  }, [livePublishedAt, livePublishPhase]);
  const [stoppingLive, setStoppingLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [mediaFiles, setMediaFiles] = useState<PlayerMediaFile[] | null>(null);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaQuery, setMediaQuery] = useState('');
  const [mediaPicked, setMediaPicked] = useState<string[]>([]);
  const [mediaAdding, setMediaAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [clockMenuOpen, setClockMenuOpen] = useState(false);
  const [scheduleClipId, setScheduleClipId] = useState<string | null>(null);
  const [scheduleFrom, setScheduleFrom] = useState('');
  const [scheduleTo, setScheduleTo] = useState('');
  const [scheduleScreenNames, setScheduleScreenNames] = useState<string[]>([]);
  const [screenPickId, setScreenPickId] = useState<string | null>(null);
  const [screenPickNames, setScreenPickNames] = useState<string[]>([]);
  const [screenPickSaving, setScreenPickSaving] = useState(false);
  const screenPickRef = useRef<HTMLDivElement>(null);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [clockOverlayEnabled, setClockOverlayEnabled] = useState(
    () => order.details?.clockOverlay?.enabled === true
  );
  const [playerDevices, setPlayerDevices] = useState<PlayerDevice[] | null>(null);
  const [monitorScreens, setMonitorScreens] = useState<MonitorScreen[] | null>(null);
  const [campaignPublished, setCampaignPublished] = useState<boolean | null>(null);
  const [removals, setRemovals] = useState<ClipRemovalNotice[]>([]);
  const [openClipTimes, setOpenClipTimes] = useState<Record<string, boolean>>({});
  const [okScreensOpen, setOkScreensOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const [previewClip, setPreviewClip] = useState<OrderClipRecord | null>(null);
  const [previewMissingId, setPreviewMissingId] = useState<string | null>(null);
  const clipStamp = useMemo(() => orderLiveClipStamp(clips), [clips]);
  const publishedClipIds = useMemo(
    () => clipIdsFromLiveStamp(publishedClipStamp),
    [publishedClipStamp]
  );

  useEffect(() => {
    if (!clipsKnown) return;
    onClipStampChange?.(clipStamp);
  }, [clipsKnown, clipStamp, onClipStampChange]);

  useEffect(() => {
    if (!previewClip) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewClip(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewClip]);

  useEffect(() => {
    if (!clipsKnown) return;
    onLiveClipFacts?.(
      clips.map((clip) => ({
        id: clip.id,
        filename: clip.filename,
        uploadedAt: clip.uploadedAt || undefined,
        onScreensAt: clip.onScreensAt,
        fileChange: clip.fileChange?.kind ?? null,
        changedAt: clip.fileChange?.at || storedUploadTime(clip),
      }))
    );
  }, [clipsKnown, clips, onLiveClipFacts]);

  useEffect(() => {
    if (!clipsKnown) return;
    onLiveRemovals?.(
      removals.map((row) => ({
        id: row.clipId,
        filename: row.filename,
        at: row.at,
      }))
    );
  }, [clipsKnown, removals, onLiveRemovals]);

  useEffect(() => {
    onLiveClipsReady?.(clipsKnown);
  }, [clipsKnown, onLiveClipsReady]);

  useEffect(() => {
    setRemovals(listClipRemovals(order.id));
  }, [order.id]);

  useEffect(() => {
    if (!mediaOpen || mediaLoaded) return;
    let cancelled = false;
    setMediaLoading(true);
    setMediaError(null);
    void fetchPlayerMedia().then((result) => {
      if (cancelled) return;
      setMediaLoading(false);
      setMediaLoaded(true);
      if (!result.ok) {
        setMediaError(result.error || 'Nepavyko nuskaityti Media');
        setMediaFiles([]);
        return;
      }
      setMediaFiles(result.files);
    });
    return () => {
      cancelled = true;
    };
  }, [mediaOpen, mediaLoaded]);

  useEffect(() => {
    if (!clipsKnown || !liveActive || loading) return;
    if (!publishedClipStamp) return;
    if (publishedClipStamp !== clipStamp) onLiveNeedsUpdate?.();
  }, [clipsKnown, liveActive, loading, publishedClipStamp, clipStamp, onLiveNeedsUpdate]);

  useEffect(() => {
    setClockOverlayEnabled(order.details?.clockOverlay?.enabled === true);
  }, [order.id, order.details?.clockOverlay?.enabled]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void Promise.all([fetchAdminState(), fetchMonitoring()]).then(([state, monitoring]) => {
        if (cancelled) return;
        setPlayerDevices(state.ok ? state.devices : null);
        const campaign = state.ok
          ? state.campaigns.find((item) => String(item.id) === String(order.id))
          : undefined;
        setCampaignPublished(
          state.ok ? Boolean(campaign) && campaign?.published !== false : null
        );
        setMonitorScreens(monitoring.ok ? monitoring.data?.screens || [] : null);
      });
    };
    load();
    const timer = window.setInterval(load, deliveryGraceActive ? 4_000 : 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [order.id, deliveryGraceActive]);

  useEffect(() => {
    if (liveNeedsUpdate && livePublishPhase === 'sent') {
      setLivePublishPhase('idle');
    }
  }, [liveNeedsUpdate, livePublishPhase]);

  useEffect(() => {
    if (!clockMenuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (!clockMenuRef.current?.contains(e.target as Node)) {
        setClockMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [clockMenuOpen]);

  useEffect(() => {
    if (!screenPickId) return;
    const onDoc = (event: MouseEvent) => {
      if (!screenPickRef.current?.contains(event.target as Node)) setScreenPickId(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setScreenPickId(null);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [screenPickId]);

  useEffect(() => {
    setScreenPickId(null);
  }, [order.id]);

  useEffect(() => {
    if (!scheduleClipId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setScheduleClipId(null);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [scheduleClipId]);

  const panelScreens = useMemo(
    () => clipsPanelScreens(screens, owexxLivePushEnabled()),
    [screens]
  );
  const campaignFrom = String(order.from || '').trim();
  const campaignTo = String(order.to || '').trim();
  const scheduleClip = scheduleClipId
    ? clips.find((c) => c.id === scheduleClipId) || null
    : null;
  const scheduleCompatibleScreens = useMemo(() => {
    if (!scheduleClip) return [] as OrderClipScreen[];
    return compatibleScreensForClip(scheduleClip, panelScreens);
  }, [scheduleClip, panelScreens]);

  const openSchedule = (clip: OrderClipRecord) => {
    setClockMenuOpen(false);
    setScreenPickId(null);
    const range = resolveClipDisplayRange(clip, order);
    setScheduleFrom(range.from || campaignFrom);
    setScheduleTo(range.to || campaignTo);
    const compatible = compatibleScreensForClip(clip, panelScreens).map((s) =>
      String(s.name || '').trim()
    );
    const saved = (clip.displayScreenNames || [])
      .map((n) => String(n || '').trim())
      .filter(Boolean);
    const compatibleLower = new Set(compatible.map((n) => n.toLowerCase()));
    const kept = saved.filter((n) => compatibleLower.has(n.toLowerCase()));
    if (clip.displayScreensManual === true || saved.length) {
      setScheduleScreenNames(kept);
    } else {
      setScheduleScreenNames(compatible);
    }
    setScheduleClipId(clip.id);
  };

  const isoDateValue = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? value.trim() : '';

  const saveSchedule = async (clear = false) => {
    if (!scheduleClipId) return;
    setScheduleSaving(true);
    setError(null);
    setMessage(null);
    try {
      let displayFrom: string | null = null;
      let displayTo: string | null = null;
      let displayScreenNames: string[] | null = null;
      let displayScreensManual = false;

      if (!clear) {
        const from = scheduleFrom.trim();
        const to = scheduleTo.trim();
        const isoDate = /^\d{4}-\d{2}-\d{2}$/;
        if (!from || !to) {
          throw new Error('Nurodykite abi datas (Nuo ir Iki).');
        }
        if (!isoDate.test(from) || !isoDate.test(to)) {
          throw new Error('Datos formatas: yyyy-mm-dd');
        }
        if (from > to) {
          throw new Error('„Nuo“ data negali būti vėlesnė už „Iki“.');
        }
        if (campaignFrom && from < campaignFrom) {
          throw new Error('Data negali būti anksčiau už kampanijos pradžią.');
        }
        if (campaignTo && to > campaignTo) {
          throw new Error('Data negali būti vėliau už kampanijos pabaigą.');
        }
        // Default periodas = be override
        const isDefault =
          (!campaignFrom || from === campaignFrom) &&
          (!campaignTo || to === campaignTo);
        if (!isDefault) {
          displayFrom = from;
          displayTo = to;
        }

        const compatibleNames = scheduleCompatibleScreens
          .map((s) => String(s.name || '').trim())
          .filter(Boolean);
        const selected = scheduleScreenNames
          .map((n) => String(n || '').trim())
          .filter(Boolean)
          .filter((n) =>
            compatibleNames.some((c) => c.toLowerCase() === n.toLowerCase())
          );
        const allSelected =
          compatibleNames.length === 0 ||
          (selected.length === compatibleNames.length &&
            compatibleNames.every((c) =>
              selected.some((s) => s.toLowerCase() === c.toLowerCase())
            ));
        displayScreensManual = !allSelected;
        if (displayScreensManual) displayScreenNames = selected;
      }

      await updateOrderClip(scheduleClipId, {
        displayFrom,
        displayTo,
        displayScreenNames,
        displayScreensManual,
      });
      setScheduleClipId(null);
      await loadClips();

      if (liveActive) {
        onLiveNeedsUpdate?.();
        setMessage(
          clear
            ? 'Klipo tvarkaraštis išvalytas. Ekranuose sena versija — paspauskite „Atnaujinti ekranuose“.'
            : 'Klipo datos / ekranai išsaugoti. Ekranuose sena versija — paspauskite „Atnaujinti ekranuose“.'
        );
      } else {
        setMessage(
          clear
            ? 'Klipas vėl rodomas visą kampanijos periodą visuose tinkamuose ekranuose.'
            : 'Klipo rodymo datos / ekranai išsaugoti.'
        );
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Nepavyko išsaugoti datų.';
      setError(text);
    } finally {
      setScheduleSaving(false);
    }
  };

  const toggleScheduleScreen = (name: string) => {
    const key = name.trim().toLowerCase();
    setScheduleScreenNames((prev) => {
      const has = prev.some((n) => n.trim().toLowerCase() === key);
      if (has) return prev.filter((n) => n.trim().toLowerCase() !== key);
      return [...prev, name.trim()];
    });
  };

  const compatibleNamesFor = (clip: OrderClipRecord) =>
    compatibleScreensForClip(clip, panelScreens)
      .map((screen) => String(screen.name || '').trim())
      .filter(Boolean);

  const openScreenPick = (clip: OrderClipRecord) => {
    if (screenPickId === clip.id) {
      setScreenPickId(null);
      return;
    }
    setScheduleClipId(null);
    setClockMenuOpen(false);
    const compatible = compatibleNamesFor(clip);
    const saved = (clip.displayScreenNames || [])
      .map((name) => String(name || '').trim())
      .filter(Boolean);
    if (clipScreensAreManual(clip)) {
      const wanted = new Set(saved.map((name) => name.toLowerCase()));
      setScreenPickNames(compatible.filter((name) => wanted.has(name.toLowerCase())));
    } else {
      setScreenPickNames(compatible);
    }
    setScreenPickId(clip.id);
  };

  const persistScreenPick = async (clip: OrderClipRecord, nextNames: string[]) => {
    const compatible = compatibleNamesFor(clip);
    const selected = nextNames.filter((name) =>
      compatible.some((item) => item.toLowerCase() === name.toLowerCase())
    );
    const all =
      compatible.length > 0 &&
      selected.length === compatible.length &&
      compatible.every((name) => selected.some((item) => item.toLowerCase() === name.toLowerCase()));
    setScreenPickNames(all ? compatible : selected);
    setScreenPickSaving(true);
    setError(null);
    try {
      await updateOrderClip(clip.id, {
        displayScreenNames: all ? null : selected,
        displayScreensManual: !all,
      });
      await loadClips();
      if (liveActive) onLiveNeedsUpdate?.();
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Nepavyko išsaugoti ekranų.';
      setError(text);
    } finally {
      setScreenPickSaving(false);
    }
  };

  const persistClockOverlay = (enabled: boolean) => {
    setClockOverlayEnabled(enabled);
    const clockOverlay = { enabled, zone: 'bottom' as const };
    if (isTestOrder(order)) {
      const fresh = getTestOrder(order.id);
      if (fresh) {
        upsertTestOrder({
          ...fresh,
          details: {
            ...fresh.details,
            isTest: true,
            clockOverlay,
          },
        });
      }
    }
    onClockOverlayChange?.(enabled);
    if (liveActive) onLiveNeedsUpdate?.();
  };

  const orderRef = useRef(order);
  orderRef.current = order;
  const clipLoadGen = useRef(0);
  const loadClips = useCallback(async (options?: { fresh?: boolean }) => {
    const gen = ++clipLoadGen.current;
    const requestedId = String(order.id);
    const apply = (incoming: OrderClipRecord[], update?: { remoteReady: boolean }) => {
      if (gen !== clipLoadGen.current) return;
      if (String(orderRef.current.id) !== requestedId) return;
      const next = incoming.filter((clip) => !isClipPendingRemoval(clip.id));
      if (!update?.remoteReady) {
        setClips((prev) => {
          const prevIds = new Set(prev.map((clip) => clip.id));
          const extras = next.filter(
            (clip) => clipIsAwaitingCloud(clip) && !prevIds.has(clip.id)
          );
          if (!extras.length) return prev;
          return [...extras, ...prev].sort((a, b) =>
            String(b.createdAt).localeCompare(String(a.createdAt))
          );
        });
        return;
      }
      setClips((prev) => {
        const prevById = new Map(prev.map((clip) => [clip.id, clip]));
        const nextIds = new Set(next.map((clip) => clip.id));
        const kept = prev.filter(
          (clip) =>
            !nextIds.has(clip.id) &&
            !isClipPendingRemoval(clip.id) &&
            clipIsAwaitingCloud(clip)
        );
        for (const old of prev) {
          if (nextIds.has(old.id) || kept.some((clip) => clip.id === old.id)) continue;
          if (old.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(old.previewUrl);
        }
        return [...kept, ...next.map((clip) => {
          const existing = prevById.get(clip.id);
          if (existing?.previewUrl) {
            const incomingIsBlob = Boolean(clip.previewUrl?.startsWith('blob:'));
            const existingIsBlob = existing.previewUrl.startsWith('blob:');
            if (incomingIsBlob && !existingIsBlob) return clip;
            if (incomingIsBlob && clip.previewUrl !== existing.previewUrl) {
              URL.revokeObjectURL(clip.previewUrl!);
            }
            return { ...clip, previewUrl: existing.previewUrl };
          }
          return clip;
        })].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      });
    };
    await listOrderClips(order.id, apply, { fresh: options?.fresh === true });
    if (gen === clipLoadGen.current) setClipsKnown(true);
  }, [order.id]);

  const seenPublishedStamp = useRef<string | null>(null);
  useEffect(() => {
    const stamp = publishedClipStamp || '';
    if (seenPublishedStamp.current === null) {
      seenPublishedStamp.current = stamp;
      return;
    }
    if (seenPublishedStamp.current === stamp) return;
    seenPublishedStamp.current = stamp;
    void loadClips();
  }, [publishedClipStamp, loadClips]);

  const loadedOrderIdRef = useRef<string | null>(null);
  const planFingerprint = useMemo(() => {
    const plan = order.details?.plan;
    const rows = plan?.screenRows || [];
    if (rows.length > 0) {
      return rows
        .map((row) => [row.catalogId, row.name, row.city, row.owner, row.type, row.resolution].join('|'))
        .join(';');
    }
    return (plan?.screenNames || []).join(';');
  }, [order.details?.plan]);

  useEffect(() => {
    let cancelled = false;
    const switchedOrder = loadedOrderIdRef.current !== null && loadedOrderIdRef.current !== order.id;
    const immediateScreens = screensFromOrderPlan(orderRef.current);
    if (switchedOrder) {
      setScreens(immediateScreens);
      setClipsKnown(false);
      setClips((prev) => {
        revokeClipPreviewUrls(prev);
        return [];
      });
    } else if (loadedOrderIdRef.current === null && immediateScreens.length > 0) {
      setScreens(immediateScreens);
    }
    setLoading(immediateScreens.length === 0 && loadedOrderIdRef.current !== order.id);
    setError(null);

    const load = async () => {
      try {
        const [enriched] = await Promise.all([
          resolveOrderClipScreens(orderRef.current),
          loadClips(),
        ]);
        if (cancelled) return;
        setScreens(enriched);
        loadedOrderIdRef.current = order.id;
      } catch {
        if (!cancelled) setError('Nepavyko užkrauti ekranų / klipų.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [order.id, planFingerprint, loadClips]);

  useEffect(() => {
    if (!clipsKnown || scheduleClipId) return;
    let cancel = false;
    const pull = () => {
      if (cancel || document.visibilityState === 'hidden') return;
      void loadClips({ fresh: true });
    };
    // Buvo 3 s — kiekvienas kartas skaitė DB ir pasirašinėjo visų klipų Storage nuorodas.
    const timer = window.setInterval(pull, 15_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') pull();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancel = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [clipsKnown, scheduleClipId, loadClips]);

  useEffect(() => {
    return () => revokeClipPreviewUrls(clips);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revoke only on unmount
  }, []);

  const evaluation = useMemo(
    () => evaluateOrderClips(panelScreens, clips),
    [panelScreens, clips]
  );
  const plan = evaluation.plan;
  const displayScreens = plan.screens;
  const coverageSummary = useMemo(
    () => summarizePlanMediaCoverage(evaluation.live),
    [evaluation.live]
  );
  const lastPushedCoverageRef = useRef('');
  /**
   * Užsakymo statusą (matomą visiems) rašom tik iš bendrų duomenų: kai klipų sąrašas
   * atėjo iš debesies ir kiekvienas klipas ten jau yra. Kitaip naršyklė su sena /
   * dar nenusiųsta kopija perrašytų teisingą statusą kitiems.
   */
  const clipsAreShared = clipsKnown && clips.every((clip) => Boolean(clip.cloudPath));

  useEffect(() => {
    if (loading || !onMediaCoverageChange) return;
    if (!clipsAreShared) return;
    if (coverageSummary.total <= 0) return;
    const key = `${coverageSummary.ok}/${coverageSummary.total}`;
    if (lastPushedCoverageRef.current === key) return;
    const prev = order.details?.mediaCoverage;
    if (
      prev?.unit === 'resolution' &&
      prev.ok === coverageSummary.ok &&
      prev.total === coverageSummary.total
    ) {
      lastPushedCoverageRef.current = key;
      return;
    }
    lastPushedCoverageRef.current = key;
    onMediaCoverageChange({ ok: coverageSummary.ok, total: coverageSummary.total });
  }, [
    loading,
    clipsAreShared,
    onMediaCoverageChange,
    order.details?.mediaCoverage,
    coverageSummary.ok,
    coverageSummary.total,
  ]);

  /** Įkelia vieną klipą į player.piksel.lt, rodo progresą / klaidą eilutėje. */
  const uploadClipToServer = async (clip: OrderClipRecord & { blob?: Blob }) => {
    const id = clip.id;
    let lastPercent = -1;
    setServerUpload((prev) => ({ ...prev, [id]: { state: 'uploading', percent: 0 } }));
    try {
      const server = await pushClipToPlayer(order.id, clip, {
        onProgress: (fraction) => {
          const percent = Math.min(100, Math.max(0, Math.round(fraction * 100)));
          if (percent === lastPercent) return;
          lastPercent = percent;
          setServerUpload((prev) => ({ ...prev, [id]: { state: 'uploading', percent } }));
        },
      });
      setClips((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                ...clip,
                previewUrl: item.previewUrl || clip.previewUrl,
                serverMediaId: server.id,
                serverPath: server.path,
                ...(server.onServerAt ? { onServerAt: server.onServerAt } : {}),
              }
            : item
        )
      );
      setServerUpload((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return true;
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Nepavyko įkelti';
      setServerUpload((prev) => ({ ...prev, [id]: { state: 'failed', error } }));
      return false;
    }
  };

  const serverUploadBusy =
    uploading || Object.values(serverUpload).some((item) => item.state === 'uploading');

  useEffect(() => {
    if (!serverUploadBusy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = 'Klipas dar keliamas į serverį. Uždarius langą įkėlimas nutrūks.';
      return event.returnValue;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [serverUploadBusy]);

  const handleFiles = async (files: FileList | File[]) => {
    const list: Array<{ file: File; kind: 'static' | 'video' }> = [];
    for (const file of Array.from(files)) {
      const isImage =
        file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
      const isVideo =
        file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
      if (isImage || /stat-/i.test(file.name)) list.push({ file, kind: 'static' });
      else if (isVideo) list.push({ file, kind: 'video' });
    }
    if (list.length === 0) {
      setError('Įkelkite video (MP4) arba nuotrauką (JPG, PNG).');
      return;
    }

    setUploading(true);
    setError(null);
    setMessage(list.length === 1 ? 'Saugoma…' : `Saugoma 0/${list.length}…`);
    const seenBefore = [...clips];
    const added: Array<OrderClipRecord & { blob?: Blob }> = [];
    const saveErrors: string[] = [];
    let reusedCount = 0;
    try {
      // Jei toks pat failas jau yra Media bibliotekoje — prijungiam jį, o ne keliam kopiją.
      const library = await fetchPlayerMedia().catch(() => null);
      const libraryFiles = library?.ok ? library.files : [];
      const takenPaths = new Set(clips.map((clip) => String(clip.serverPath || '')).filter(Boolean));
      for (let i = 0; i < list.length; i += 1) {
        const file = list[i].file;
        const same = findSameMediaFile(libraryFiles, file);
        if (same) {
          const path = same.path.startsWith('/') ? same.path : `/${same.path}`;
          if (takenPaths.has(path)) {
            saveErrors.push(`${file.name}: jau yra užsakyme`);
            continue;
          }
          const size = await readFileResolution(file).catch(() => null);
          if (size?.width && size.height) {
            try {
              const at = new Date().toISOString();
              const mimeType = file.type || playerMediaMime({ name: file.name, kind: same.kind });
              const uploadKind = resolveClipUploadKind({
                filename: file.name,
                mimeType,
                uploadKind: list[i].kind,
                width: size.width,
                height: size.height,
              });
              const changeKind = classifyNewClipChange(seenBefore, {
                id: 'pending',
                uploadKind,
                mimeType,
                resolutionKey: `${size.width}x${size.height}`,
              });
              const clip = await addOrderClipFromServer(order.id, {
                filename: file.name,
                mimeType,
                uploadKind,
                serverPath: path,
                serverMediaId: same.name,
                width: size.width,
                height: size.height,
                onServerAt: Number.isFinite(Date.parse(same.mtime))
                  ? new Date(same.mtime).toISOString()
                  : at,
                fileChange: { kind: changeKind, at },
              });
              seenBefore.push(clip);
              takenPaths.add(path);
              reusedCount += 1;
              setClips((prev) => [clip, ...prev.filter((c) => c.id !== clip.id)]);
              continue;
            } catch {
              /* nepavyko prijungti — keliam įprastai */
            }
          }
        }
        try {
          const clip = await addOrderClip(order.id, file, list[i].kind);
          added.push(clip);
          setClips((prev) => [clip, ...prev.filter((c) => c.id !== clip.id)]);
          setMessage(`Išsaugota ${added.length}/${list.length}…`);
        } catch (err) {
          saveErrors.push(
            err instanceof Error ? `${file.name}: ${err.message}` : `${file.name}: nepavyko`
          );
        }
      }
      setUploading(false);
      if (!added.length) {
        if (reusedCount) {
          if (liveActive) onLiveNeedsUpdate?.();
          setMessage(
            reusedCount === 1
              ? 'Toks failas jau buvo serveryje — prijungtas iš Media.'
              : `${reusedCount} failai jau buvo serveryje — prijungti iš Media.`
          );
          if (saveErrors.length) setError(saveErrors.join(' '));
          return;
        }
        setMessage(null);
        setError(saveErrors[0] || 'Nepavyko įkelti klipų.');
        return;
      }
      if (liveActive) onLiveNeedsUpdate?.();
      setMessage(`Siunčiama į serverį 0/${added.length}…`);

      let uploadedCount = 0;
      for (let i = 0; i < added.length; i += 1) {
        const clip = added[i];
        const measured = await measureOrderClip(clip).catch(() => clip);
        const changeKind = classifyNewClipChange(seenBefore, measured);
        seenBefore.push(measured);
        const fileChange = {
          kind: changeKind,
          at: measured.uploadedAt || measured.createdAt,
        };
        let stamped = measured;
        if (fileChange.at) {
          try {
            await setOrderClipFileChange(measured.id, fileChange);
            stamped = { ...measured, fileChange };
          } catch {
            /* pokyčio eilutė atsiranda tik jei laikas išsaugotas */
          }
        }
        setClips((prev) =>
          prev.map((item) =>
            item.id === stamped.id
              ? { ...stamped, previewUrl: item.previewUrl || stamped.previewUrl }
              : item
          )
        );
        if (await uploadClipToServer(stamped)) uploadedCount += 1;
        setMessage(`Į serverį ${uploadedCount}/${added.length}…`);
      }

      const localOnly = added.length - uploadedCount;
      if (saveErrors.length) {
        setError(saveErrors.join(' '));
      }
      if (localOnly && !uploadedCount) {
        setError('Failai išsaugoti, bet į player.piksel.lt nenuėjo. Spauskite „Bandyti dar kartą“ prie klipo.');
        setMessage(null);
      } else if (localOnly) {
        setMessage(
          `Į serverį: ${uploadedCount}. ${localOnly} nepavyko — spauskite „Bandyti dar kartą“ prie klipo.`
        );
      } else {
        setMessage(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nepavyko įkelti klipo.');
      setUploading(false);
    }
  };

  const closeMediaPicker = () => {
    setMediaOpen(false);
    setMediaPicked([]);
    setMediaQuery('');
  };

  const toggleMediaPick = (name: string) => {
    setMediaPicked((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  const addSelectedMedia = async () => {
    const picked = (mediaFiles || []).filter((file) => mediaPicked.includes(file.name));
    if (!picked.length || mediaAdding) return;
    setMediaAdding(true);
    setError(null);
    const seenBefore = [...clips];
    const added: OrderClipRecord[] = [];
    const problems: string[] = [];
    const taken = new Set(
      clips.flatMap((clip) => {
        const path = String(clip.serverPath || '').trim();
        const id = String(clip.serverMediaId || '').trim();
        return [
          path ? (path.startsWith('/') ? path : `/${path}`) : '',
          id,
        ].filter(Boolean);
      })
    );
    try {
      for (const file of picked) {
        const filename = clipDisplayName(file.name);
        const path = file.path.startsWith('/') ? file.path : `/${file.path}`;
        if (file.kind !== 'video' && file.kind !== 'image') {
          problems.push(`${filename}: netinka`);
          continue;
        }
        if (taken.has(path) || taken.has(file.name)) {
          problems.push(`${filename}: jau yra užsakyme`);
          continue;
        }
        setMessage(`Nuskaitoma ${filename}…`);
        const size = await measurePlayerMediaSize(file);
        if (!size) {
          problems.push(`${filename}: nepavyko nuskaityti rezoliucijos`);
          continue;
        }
        const mimeType = playerMediaMime({ name: filename, kind: file.kind });
        const uploadKind = resolveClipUploadKind({
          filename,
          mimeType,
          uploadKind: file.kind === 'image' ? 'static' : 'video',
          width: size.width,
          height: size.height,
        });
        const at = new Date().toISOString();
        const changeKind = classifyNewClipChange(seenBefore, {
          id: 'pending',
          uploadKind,
          mimeType,
          resolutionKey: `${size.width}x${size.height}`,
        });
        const clip = await addOrderClipFromServer(order.id, {
          filename,
          mimeType,
          uploadKind,
          serverPath: path,
          serverMediaId: file.name,
          width: size.width,
          height: size.height,
          onServerAt: Number.isFinite(Date.parse(file.mtime))
            ? new Date(file.mtime).toISOString()
            : at,
          fileChange: { kind: changeKind, at },
        });
        seenBefore.push(clip);
        taken.add(path);
        taken.add(file.name);
        added.push(clip);
        setClips((prev) => [clip, ...prev.filter((item) => item.id !== clip.id)]);
      }
      if (added.length && liveActive) onLiveNeedsUpdate?.();
      if (added.length === picked.length) closeMediaPicker();
      else {
        const addedIds = new Set(added.map((clip) => clip.serverMediaId));
        setMediaPicked(
          picked.filter((file) => !addedIds.has(file.name)).map((file) => file.name)
        );
      }
      setMessage(null);
      if (problems.length) setError(problems[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nepavyko pridėti klipo iš Media.');
      setMessage(null);
    } finally {
      setMediaAdding(false);
    }
  };

  const openClipPreview = async (clip: OrderClipRecord) => {
    const request = ++previewRequestRef.current;
    setPreviewMissingId(null);
    setPreviewClip(clip);
    if (clip.previewUrl) return;
    const blob = await loadOrderClipBlob(clip.id);
    if (previewRequestRef.current !== request) return;
    if (!blob) {
      setPreviewMissingId(clip.id);
      return;
    }
    const url = URL.createObjectURL(blob);
    setClips((prev) =>
      prev.map((item) => (item.id === clip.id ? { ...item, previewUrl: url } : item))
    );
    setPreviewClip((current) =>
      current?.id === clip.id ? { ...current, previewUrl: url } : current
    );
  };

  const handleRemove = async (clipId: string) => {
    if (previewClip?.id === clipId) setPreviewClip(null);
    const clip = clips.find((item) => item.id === clipId);
    setClips((prev) => {
      const removed = prev.find((item) => item.id === clipId);
      if (removed?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(removed.previewUrl);
      return prev.filter((item) => item.id !== clipId);
    });
    setError(null);
    try {
      await removeOrderClip(clipId, String(order.id));
      if (clip) {
        const saved = recordClipRemoval({
          clipId: clip.id,
          orderId: String(order.id),
          at: new Date().toISOString(),
          uploadKind: resolveClipUploadKind(clip),
          resolutionKey: clip.resolutionKey,
          filename: clip.filename,
        });
        if (saved) setRemovals(saved);
      }
      if (liveActive) onLiveNeedsUpdate?.();
    } catch {
      setError('Nepavyko ištrinti klipo.');
      await loadClips();
    }
  };

  const handlePublishLive = async () => {
    if (!allowLivePublish || livePublishPhase === 'sending' || livePublishBusy || stoppingLive) return;
    setLivePublishPhase('sending');
    onLivePublishBusy?.(true);
    setError(null);
    setMessage(null);
    const startedAt = Date.now();
    const minSendingMs = 1200;
    const hasPiksel = evaluation.pikselScreens.length > 0;
    const hasOwexx =
      owexxLivePushEnabled() &&
      displayScreens.some(
        (screen) =>
          isOwexxOwner(String(screen.owner || screen.partnerName || '')) ||
          Boolean(owexxLinkForScreenId(String(screen.id || '')))
      );
    const problems: string[] = [];
    let owexxMessage = '';
    try {
      if (hasOwexx) {
        const response = await fetch('/api/owexx/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: order.id }),
        });
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          skipped?: boolean;
          error?: string;
          message?: string;
        };
        if (!response.ok || data.ok === false) {
          problems.push(data.error || 'Owexx nepriėmė užsakymo');
        } else if (!data.skipped) {
          owexxMessage = data.message || 'Owexx užsakymas sukurtas.';
        }
      }

      if (hasPiksel) {
        const liveOrder = isTestOrder(order)
          ? { ...(getTestOrder(order.id) || order), ...order }
          : order;
        const result = await publishOrderLive(liveOrder);
        const elapsed = Date.now() - startedAt;
        if (elapsed < minSendingMs) {
          await new Promise((r) => setTimeout(r, minSendingMs - elapsed));
        }
        onLiveChange?.(result.live);
        await loadClips();
        const lines = [owexxMessage, result.notice].filter(Boolean);
        if (lines.length) setMessage(lines.join(' '));
        if (problems.length) {
          setError(problems.join(' '));
          window.alert(problems.join('\n'));
        }
        setLivePublishPhase('sent');
        return;
      }

      const elapsed = Date.now() - startedAt;
      if (elapsed < minSendingMs) {
        await new Promise((r) => setTimeout(r, minSendingMs - elapsed));
      }
      if (!hasOwexx) {
        throw new Error('Nėra Piksel ekranų šiame orderyje.');
      }
      if (problems.length) {
        throw new Error(problems.join(' '));
      }
      setMessage(owexxMessage);
      setLivePublishPhase('sent');
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Nepavyko išsiųsti į ekranus.';
      setError(text);
      setLivePublishPhase('idle');
      window.alert(text);
    } finally {
      onLivePublishBusy?.(false);
    }
  };

  const handleStopLive = async () => {
    if (!allowLivePublish || !liveActive || livePublishPhase === 'sending' || stoppingLive) return;
    setStoppingLive(true);
    setError(null);
    setMessage(null);
    try {
      const liveOrder = isTestOrder(order) ? getTestOrder(order.id) || order : order;
      const next = await unpublishOrderLive(liveOrder);
      onLiveChange?.(next);
      setMessage('Kampanija nuimta nuo ekranų.');
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Nepavyko nuimti nuo ekranų.';
      setError(text);
      window.alert(text);
    } finally {
      setStoppingLive(false);
    }
  };

  const screenCovered = (screen: OrderClipScreen) => {
    const name = String(screen.name || '').trim().toLowerCase();
    const kind = screenMediaKind(screen);
    return plan.matchedAssignments.some((assignment) => {
      if (!assignment.screenNames.some((n) => n.trim().toLowerCase() === name)) {
        return false;
      }
      if (kind === 'unknown') return true;
      return assignment.uploadKind === kind;
    });
  };

  const matchingClipName = (screen: OrderClipScreen): string | null => {
    const name = String(screen.name || '').trim().toLowerCase();
    const kind = screenMediaKind(screen);
    const hit = plan.matchedAssignments.find((assignment) => {
      if (!assignment.screenNames.some((item) => item.trim().toLowerCase() === name)) return false;
      if (kind === 'unknown') return true;
      return assignment.uploadKind === kind;
    });
    return hit?.filename || null;
  };

  const screenLabel = (screen: OrderClipScreen) => {
    const name = String(screen.name || '').trim();
    const city = String(screen.city || '').trim();
    if (city && name && !name.toLowerCase().includes(city.toLowerCase())) {
      return `${name} ${city}`;
    }
    return name;
  };

  const screenDeviceStatus = (name: string): ScreenPlayerStatus | null => {
    if (!playerDevices) return null;
    return screenPlayerStatus(playerDevices, name);
  };

  const monitorForScreen = (name: string): MonitorScreen | undefined => {
    if (!monitorScreens) return undefined;
    const key = normalizePlayerScreenName(name);
    return monitorScreens.find(
      (item) => normalizePlayerScreenName(item.device.screenName) === key
    );
  };

  const clipDeliveredToScreen = (name: string): boolean | null => {
    const key = normalizePlayerScreenName(name);
    const sentNames = liveSentScreenNames?.length
      ? liveSentScreenNames
      : order.details?.live?.screenNames;
    if (
      liveActive &&
      Array.isArray(sentNames) &&
      sentNames.some((item) => normalizePlayerScreenName(item) === key)
    ) {
      return true;
    }
    if (!monitorScreens) return null;
    const monitor = monitorForScreen(name);
    if (!monitor) return false;
    const orderId = String(order.id);
    if (monitor.rotation?.some((item) => String(item.campaignId) === orderId)) {
      return true;
    }
    const client = normalizePlayerScreenName(order.client);
    return (monitor.campaigns || []).some(
      (item) => normalizePlayerScreenName(item) === client
    );
  };

  const clipsPending = !clipsKnown && clips.length === 0;

  const screenIsOwexx = (screen: OrderClipScreen) =>
    isOwexxOwner(String(screen.owner || screen.partnerName || '')) ||
    Boolean(owexxLinkForScreenId(String(screen.id || '')));

  const screenAlertFor = (name: string, hasClip: boolean, owexx = false) => {
    if (clipsPending) return null;
    const key = normalizePlayerScreenName(name);
    if (owexx) {
      return resolveScreenClipAlert({
        hasClip,
        deviceStatus: null,
        liveExpected: false,
        delivered: null,
      });
    }
    const liveNames = order.details?.live?.screenNames;
    const liveListed =
      Array.isArray(liveNames) &&
      liveNames.some((item) => normalizePlayerScreenName(item) === key);
    const liveExpected = liveActive || campaignPublished === true || liveListed;
    return resolveScreenClipAlert({
      hasClip,
      deviceStatus: screenDeviceStatus(name),
      liveExpected,
      delivered: clipDeliveredToScreen(name),
    });
  };



  const dropHandlers = {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      setDragOverSlot('all');
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      const next = e.relatedTarget as Node | null;
      if (next && e.currentTarget.contains(next)) return;
      setDragOverSlot((prev) => (prev === 'all' ? null : prev));
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setDragOverSlot(null);
      const dropped = filesFromDataTransfer(e.dataTransfer);
      if (dropped.length) void handleFiles(dropped);
    },
  };

  const renderClipCard = (clip: OrderClipRecord) => {
    const kind = resolveClipUploadKind(clip);
    const hasCustomSchedule = clipHasCustomSchedule(clip);
    const hasCustomRange = clipHasCustomDisplayRange(clip);
    const rangeHint = hasCustomRange
      ? formatClipDisplayRangeHint(resolveClipDisplayRange(clip, order))
      : '';
    const timeline = clipTimeLines(clip, {
      publishedAt: liveActive
        ? livePublishedAt || order.details?.live?.publishedAt
        : undefined,
      publishedClipIds,
    });
    const timesOpen = Boolean(openClipTimes[clip.id]);
    const clipTimes =
      timeline.times.length > 0 && timesOpen ? (
        <div className="mt-1.5 space-y-0.5">
          {timeline.times.map((line) => (
            <div key={line.label} className="text-[12.5px] leading-snug text-[#667181] dark:text-gray-400">
              <span className="font-semibold text-[#3d4756] dark:text-gray-200">{line.label}</span> {line.at}
            </div>
          ))}
        </div>
      ) : null;
    const assignment = plan.matchedAssignments.find((item) => item.clipId === clip.id);
    const screenCount = assignment?.screenNames.length || 0;
    const screensChosen = clipScreensAreManual(clip);
    const pickedLabels = screensChosen
      ? (assignment?.screenNames || []).map((name) => {
          const screen = panelScreens.find(
            (item) => String(item.name || '').trim().toLowerCase() === name.trim().toLowerCase()
          );
          return screen ? screenLabel(screen) : name;
        })
      : null;
    const screenCountLabel = screensChosen
      ? ''
      : screenCount === 1
        ? '1 ekranas'
        : screenCount > 1
          ? `${screenCount} ekr.`
          : '';
    const extraOpen = scheduleClipId === clip.id;
    const extraOn = extraOpen || hasCustomSchedule;
    const owexxHold =
      owexxLivePushEnabled() && owexxClipSendDecision(clip, displayScreens) === 'hold'
        ? 'Owexx šito failo negaus: jis skirtas ne visiems jų ekranams.'
        : '';
    return (
      <div
        key={clip.id}
        className="rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-700"
      >
      <div className="flex items-start gap-3">
        <div className="group relative h-12 w-16 shrink-0">
          <div className="flex h-full w-full items-center justify-center overflow-hidden rounded bg-gray-100 dark:bg-gray-900">
            {clip.previewUrl && clipPreviewKind(clip) === 'video' ? (
              <video
                src={`${clip.previewUrl}#t=0.1`}
                muted
                playsInline
                preload="metadata"
                className="h-full w-full object-cover"
              />
            ) : clip.previewUrl && clipPreviewKind(clip) === 'image' ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={clip.previewUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <FilmIcon className="h-5 w-5 text-gray-400" />
            )}
          </div>
          <span className="pointer-events-none absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white">
            <PlayIcon className="h-2.5 w-2.5" />
          </span>
          <button
            type="button"
            title="Peržiūrėti klipą"
            aria-label={`Peržiūrėti ${clip.filename}`}
            onClick={() => void openClipPreview(clip)}
            className="absolute inset-0 rounded"
          />
        </div>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            title="Peržiūrėti klipą"
            onClick={() => void openClipPreview(clip)}
            className="block max-w-full truncate text-left text-sm font-medium text-gray-900 hover:underline dark:text-white"
          >
            {clip.filename}
          </button>
          <div className="text-xs text-gray-500">
            <span className={kind === 'video' ? 'text-blue-600' : 'text-violet-600'}>
              {kind === 'video' ? 'Video' : 'Statinis'}
            </span>
            {' · '}
            {clip.resolutionLabel || 'rezoliucija nežinoma'}
            {screenCountLabel ? (
              <span className="text-emerald-700"> · {screenCountLabel}</span>
            ) : null}
            {plan.unmatchedClips.some((a) => a.clipId === clip.id) ? (
              <span className="text-amber-600"> · neatitinka plano</span>
            ) : null}
            {rangeHint ? (
              <span className="text-emerald-700"> · {rangeHint}</span>
            ) : null}
            {(() => {
              if (clip.serverPath) return <span className="text-emerald-700"> · serveryje</span>;
              const status = serverUpload[clip.id];
              if (status?.state === 'uploading') {
                return (
                  <span className="text-blue-600"> · keliama į serverį… {status.percent} %</span>
                );
              }
              const retry = (
                <button
                  type="button"
                  onClick={() => void uploadClipToServer(clip)}
                  className="ml-1 rounded px-1 font-medium text-blue-600 underline-offset-2 hover:underline"
                >
                  {status?.state === 'failed' ? 'Bandyti dar kartą' : 'Įkelti į serverį'}
                </button>
              );
              if (status?.state === 'failed') {
                return (
                  <span className="text-red-600" title={status.error}>
                    {' · '}nepavyko įkelti{retry}
                  </span>
                );
              }
              return (
                <span className="text-amber-600">
                  {' · '}dar ne serveryje{retry}
                </span>
              );
            })()}
            {timeline.times.length > 0 ? (
              <button
                type="button"
                aria-label="Klipo datos"
                aria-expanded={timesOpen}
                title="Klipo datos"
                onClick={() =>
                  setOpenClipTimes((prev) => ({ ...prev, [clip.id]: !prev[clip.id] }))
                }
                className="ml-0.5 inline-flex align-middle rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-200"
              >
                {timesOpen ? (
                  <ChevronDownIcon className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                )}
              </button>
            ) : null}
          </div>
          {pickedLabels ? (
            pickedLabels.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {pickedLabels.map((label, index) => (
                  <span
                    key={`${label}-${index}`}
                    className="inline-block max-w-full truncate rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                  >
                    {label}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-[11px] font-medium text-gray-400">Ekranų nėra</p>
            )
          ) : null}
          {clipTimes}
        </div>
        <div className="flex shrink-0 items-start gap-0.5">
          {clipCanPickScreens(clip, clips) ? (
            <div
              className="relative"
              ref={screenPickId === clip.id ? screenPickRef : undefined}
            >
              <button
                type="button"
                title={
                  pickedLabels
                    ? pickedLabels.length
                      ? pickedLabels.join(', ')
                      : 'Ekranų nėra'
                    : 'Ekranai šiam klipui'
                }
                aria-label="Ekranai šiam klipui"
                aria-expanded={screenPickId === clip.id}
                onClick={() => openScreenPick(clip)}
                className={`rounded-md p-1.5 ${
                  clipScreensAreManual(clip)
                    ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : 'text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200'
                }`}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="1" y="2" width="6" height="5" rx="1" stroke="currentColor" strokeWidth="1.4" />
                  <rect x="9" y="2" width="6" height="5" rx="1" stroke="currentColor" strokeWidth="1.4" />
                  <rect x="1" y="9" width="6" height="5" rx="1" stroke="currentColor" strokeWidth="1.4" />
                  <rect x="9" y="9" width="6" height="5" rx="1" stroke="currentColor" strokeWidth="1.4" />
                </svg>
              </button>
              {screenPickId === clip.id ? (
                <div
                  role="dialog"
                  aria-label="Ekranai šiam klipui"
                  className="absolute right-0 top-9 z-30 w-60 rounded-xl border border-gray-200 bg-white p-2.5 shadow-lg dark:border-gray-600 dark:bg-gray-800"
                >
                  <p className="text-[13px] font-semibold text-gray-900 dark:text-white">
                    Ekranai šiam klipui
                  </p>
                  <p className="mb-2 mt-0.5 text-[11px] leading-snug text-gray-500">
                    {clip.resolutionLabel || 'Raiška'}.{' '}
                    {clipScreensAreManual(clip)
                      ? screenPickNames.length
                        ? 'Pasirinkta ranka.'
                        : 'Šitam klipui ekranų nėra.'
                      : 'Kol nekeisi, klipas eina į visus šios raiškos ekranus.'}
                  </p>
                  {compatibleScreensForClip(clip, panelScreens).length === 0 ? (
                    <p className="text-sm text-gray-500">Nėra tinkamų plano ekranų.</p>
                  ) : (
                    <ul className="max-h-40 space-y-0.5 overflow-y-auto">
                      {compatibleScreensForClip(clip, panelScreens).map((screen) => {
                        const name = String(screen.name || '').trim();
                        const checked = screenPickNames.some(
                          (item) => item.toLowerCase() === name.toLowerCase()
                        );
                        return (
                          <li key={`${screen.id || name}-${screen.resolution || ''}`}>
                            <label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={screenPickSaving}
                                onChange={() => {
                                  const next = checked
                                    ? screenPickNames.filter(
                                        (item) => item.toLowerCase() !== name.toLowerCase()
                                      )
                                    : [...screenPickNames, name];
                                  void persistScreenPick(clip, next);
                                }}
                                className="h-4 w-4 rounded border-gray-300 text-[#2563eb] focus:ring-[#2563eb]"
                              />
                              <span className="min-w-0 truncate">{screenLabel(screen)}</span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <div className="mt-1.5 flex justify-end gap-3">
                    <button
                      type="button"
                      disabled={screenPickSaving}
                      onClick={() => void persistScreenPick(clip, [])}
                      className="text-xs font-semibold text-[#245fd7] hover:underline disabled:opacity-50"
                    >
                      Išvalyti
                    </button>
                    <button
                      type="button"
                      disabled={screenPickSaving}
                      onClick={() => void persistScreenPick(clip, compatibleNamesFor(clip))}
                      className="text-xs font-semibold text-[#245fd7] hover:underline disabled:opacity-50"
                    >
                      Visi
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
          <button
            type="button"
            title="Ištrinti"
            onClick={() => void handleRemove(clip.id)}
            className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-700"
          >
            <TrashIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
      <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm text-gray-800 dark:text-gray-100">
        <input
          type="checkbox"
          checked={extraOn}
          onChange={() => {
            if (extraOpen) setScheduleClipId(null);
            else openSchedule(clip);
          }}
          className="h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
        />
        Papildomi nustatymai
      </label>
      {owexxHold ? (
        <p className="mt-2 text-xs leading-relaxed text-amber-700 dark:text-amber-300">{owexxHold}</p>
      ) : null}
      </div>
    );
  };

  const mediaQueryText = mediaQuery.trim().toLowerCase();
  const mediaVisible = (mediaFiles || []).filter((file) => {
    if (file.kind !== 'video' && file.kind !== 'image') return false;
    if (!mediaQueryText) return true;
    const label = clipDisplayName(file.name).toLowerCase();
    return label.includes(mediaQueryText) || file.name.toLowerCase().includes(mediaQueryText);
  });
  const mediaOnOrder = new Set(
    clips.flatMap((clip) => {
      const path = String(clip.serverPath || '').trim();
      const id = String(clip.serverMediaId || '').trim();
      return [path ? (path.startsWith('/') ? path : `/${path}`) : '', id].filter(Boolean);
    })
  );
  const screenGroups = groupClipScreens(
    displayScreens.map((screen) => {
      const name = String(screen.name || '').trim();
      const hasClip = screenCovered(screen);
      return {
        key: `${screen.id || name}-${screen.resolution || ''}`,
        label: screenLabel(screen),
        resolution: screen.resolution ? String(screen.resolution) : null,
        kindLabel: screenMediaKind(screen) === 'unknown' ? null : screenMediaKindLabel(screenMediaKind(screen)),
        hasClip,
        clipName: hasClip ? matchingClipName(screen) : null,
        alert: screenAlertFor(name, hasClip, screenIsOwexx(screen)),
      };
    })
  );


  const renderClockControl = (align: 'left' | 'right') => (
          <div className="flex items-center gap-1.5">
            <div className="relative" ref={clockMenuRef}>
              <button
                type="button"
                title="Laikrodžio overlay"
                aria-expanded={clockMenuOpen}
                onClick={() => setClockMenuOpen((v) => !v)}
                className={`rounded-md p-1 transition-colors ${
                  clockOverlayEnabled
                    ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : 'text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200'
                }`}
              >
                <ClockIcon className="h-4 w-4" />
              </button>
              {clockMenuOpen && (
                <div className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} z-20 mt-1 w-72 rounded-xl border border-gray-200 bg-white p-3 shadow-lg dark:border-gray-600 dark:bg-gray-800`}>
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">
                    Laikrodžio overlay
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                    Įjunkite, jei MP4 apačioje palikta tuščia zona. Playeris ten brėš tikrą
                    laiką (HH:mm:ss, Vilnius).
                  </p>
                  <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-gray-800 dark:text-gray-100">
                    <input
                      type="checkbox"
                      checked={clockOverlayEnabled}
                      onChange={(e) => persistClockOverlay(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    Rodyti laikrodį ant klipo
                  </label>
                  <p className="mt-2 text-[11px] text-gray-400">Zona: apačia · po siuntimo į ekranus</p>
                </div>
              )}
            </div>
            {clockOverlayEnabled && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                Laikrodis
              </span>
            )}
          </div>
  );
  /** Kada įkeltas (ar pakeistas) naujausias šio užsakymo klipas. */
  const lastClipAt = latestClipTime(clips);
  const showScreenSummary =
    !(loading && screens.length === 0) && !clipsPending && screenGroups.total > 0;

  return (
    <div className="space-y-4">
      {showScreenSummary ? null : <div className="flex items-center">{renderClockControl('left')}</div>}

      {loading && screens.length === 0 ? (
        <p className="text-sm text-gray-500">Kraunama…</p>
      ) : (
        <>
          {clipsPending ? (
            <p className="text-sm text-gray-500">Kraunama…</p>
          ) : (
          <>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              {...dropHandlers}
              title="Galima tempti failus iš kompiuterio"
              disabled={uploading || mediaAdding}
              onClick={() => fileInputRef.current?.click()}
              className={`flex flex-col items-center rounded-2xl border bg-white p-3 text-center transition-colors disabled:opacity-60 dark:bg-gray-900 ${
                dragOverSlot === 'all'
                  ? 'border-blue-400 bg-blue-50 dark:border-blue-500 dark:bg-blue-950/30'
                  : 'border-gray-300 hover:border-gray-400 dark:border-gray-600'
              }`}
            >
              <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800">
                <ArrowUpTrayIcon className="h-5 w-5" />
              </span>
              <span className="mb-1 text-sm font-semibold text-gray-900 dark:text-white">
                {uploading ? 'Saugoma…' : 'Įkelti'}
              </span>
              <span className="text-[11px] leading-tight text-gray-500 dark:text-gray-400">
                Video eina į video ekranus. 3040×240 eina į viadukus,{' '}
                <span className="font-mono">Stat-</span> — į kitus statinius.
              </span>
            </button>
            <button
              type="button"
              aria-pressed={mediaOpen}
              disabled={mediaAdding}
              onClick={() => setMediaOpen((open) => !open)}
              className="flex flex-col items-center rounded-2xl border border-gray-300 bg-white p-3 text-center transition-colors hover:border-gray-400 disabled:opacity-60 dark:border-gray-600 dark:bg-gray-900"
            >
              <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800">
                <RectangleStackIcon className="h-5 w-5" />
              </span>
              <span className="mb-1 text-sm font-semibold text-gray-900 dark:text-white">Media</span>
              <span className="text-[11px] leading-tight text-gray-500 dark:text-gray-400">
                Klipai, kurie jau yra serveryje.
              </span>
            </button>
          </div>
          {mediaOpen ? (
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
              <div className="px-3 pb-2 pt-3">
                <div className="relative">
                <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  type="search"
                  value={mediaQuery}
                  onChange={(event) => setMediaQuery(event.target.value)}
                  placeholder="Ieškoti Media…"
                  className="h-9 w-full rounded-lg border border-gray-200 bg-gray-50 pl-9 pr-3 text-sm text-gray-900 outline-none focus:ring-1 focus:ring-gray-300 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                />
                </div>
              </div>
              <div className="max-h-[220px] overflow-y-auto">
                {mediaLoading ? (
                  <p className="px-3 py-4 text-sm text-gray-500">Kraunama…</p>
                ) : mediaError ? (
                  <div className="px-3 py-4">
                    <p className="text-sm text-red-600 dark:text-red-400">{mediaError}</p>
                    <button
                      type="button"
                      className="mt-2 text-sm font-medium text-gray-900 underline dark:text-white"
                      onClick={() => {
                        setMediaLoaded(false);
                        setMediaFiles(null);
                      }}
                    >
                      Bandyti dar kartą
                    </button>
                  </div>
                ) : mediaVisible.length === 0 ? (
                  <p className="px-3 py-4 text-sm text-gray-500">
                    {mediaQueryText ? 'Nieko nerasta.' : 'Media tuščia.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                    {mediaVisible.map((file) => {
                      const label = clipDisplayName(file.name);
                      const path = file.path.startsWith('/') ? file.path : `/${file.path}`;
                      const taken = mediaOnOrder.has(path) || mediaOnOrder.has(file.name);
                      const checked = mediaPicked.includes(file.name);
                      const thumb = playerMediaThumbUrl(file);
                      return (
                        <li key={file.path || file.name}>
                          <label
                            className={`flex items-center gap-3 px-3 py-2 ${
                              taken
                                ? 'cursor-default opacity-50'
                                : checked
                                  ? 'cursor-pointer bg-gray-50 dark:bg-gray-800/60'
                                  : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/60'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={taken || mediaAdding}
                              onChange={() => toggleMediaPick(file.name)}
                              className="h-4 w-4 rounded border-gray-300 accent-gray-900"
                            />
                            {thumb ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={thumb}
                                alt=""
                                className="h-12 w-16 rounded border border-gray-200 bg-gray-100 object-cover dark:border-gray-700"
                              />
                            ) : (
                              <span className="flex h-12 w-16 items-center justify-center rounded border border-gray-200 bg-gray-100 text-gray-300 dark:border-gray-700 dark:bg-gray-800">
                                <FilmIcon className="h-5 w-5" />
                              </span>
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-semibold text-gray-900 dark:text-white">
                                {label}
                              </span>
                              <span className="block truncate font-mono text-[11px] text-gray-400">
                                {taken ? 'jau užsakyme' : file.name}
                              </span>
                            </span>
                            <span className="shrink-0 text-[11px] text-gray-400">
                              {formatMediaBytes(file.bytes)}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              <div className="flex justify-end gap-2 border-t border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-950/40">
                <button
                  type="button"
                  onClick={closeMediaPicker}
                  disabled={mediaAdding}
                  className="h-8 rounded-lg border border-gray-200 bg-white px-3 text-[13px] font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                >
                  Atšaukti
                </button>
                <button
                  type="button"
                  onClick={() => void addSelectedMedia()}
                  disabled={mediaPicked.length === 0 || mediaAdding}
                  className="h-8 rounded-lg bg-gray-900 px-3 text-[13px] font-medium text-white hover:bg-gray-800 disabled:opacity-40"
                >
                  {mediaAdding ? 'Pridedama…' : addClipsButtonLabel(mediaPicked.length)}
                </button>
              </div>
            </div>
          ) : null}
          {!clipsPending && screenGroups.total === 0 && screens.length > 0 ? (
            <p className="text-sm text-gray-500">
              Šiame plane nėra mūsų ekranų – klipus partneriai gauna laišku. Kad išsiųsta, pažymėk skiltyje „Ką daryti“.
            </p>
          ) : null}
          {showScreenSummary ? (
            <div className="space-y-3">
              <div className="space-y-2 rounded-2xl bg-gray-50 px-4 py-3 dark:bg-gray-900/40">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[15px] font-semibold text-gray-900 dark:text-white">
                    {clipScreensHeadline(screenGroups)}
                  </p>
                  <div className="flex items-center gap-2">
                    {lastClipAt ? (
                      <span
                        className="text-xs text-gray-500 dark:text-gray-400"
                        title={`Paskutinis klipas įkeltas ${new Date(lastClipAt).toLocaleString('lt-LT')}`}
                      >
                        paskutinis klipas įkeltas {formatUpdatedAgo(lastClipAt, Math.max(nowTick, lastClipAt))}
                      </span>
                    ) : null}
                    {renderClockControl('right')}
                  </div>
                </div>
                <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
                  {screenGroups.ok.length > 0 ? (
                    <div className="bg-emerald-600" style={{ flexGrow: screenGroups.ok.length }} />
                  ) : null}
                  {screenGroups.off.length > 0 ? (
                    <div className="bg-orange-400" style={{ flexGrow: screenGroups.off.length }} />
                  ) : null}
                  {screenGroups.notDelivered.length + screenGroups.noClip.length > 0 ? (
                    <div
                      className="bg-red-500"
                      style={{ flexGrow: screenGroups.notDelivered.length + screenGroups.noClip.length }}
                    />
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
                  <span>
                    {screenGroups.deliveryKnown ? 'Rodo' : 'Turi klipą'} {screenGroups.ok.length}
                  </span>
                  {screenGroups.off.length > 0 ? <span>Išjungti {screenGroups.off.length}</span> : null}
                  {screenGroups.notDelivered.length > 0 ? (
                    <span>Nenuėjo {screenGroups.notDelivered.length}</span>
                  ) : null}
                  {screenGroups.noClip.length > 0 ? <span>Be klipo {screenGroups.noClip.length}</span> : null}
                </div>
              </div>

              {screenGroups.noClip.length > 0 ? (
                <div className="overflow-hidden rounded-2xl border border-red-200 dark:border-red-900/60">
                  <div className="flex items-center gap-2 border-b border-red-100 px-4 py-2.5 dark:border-red-900/40">
                    <ExclamationTriangleIcon className="h-4 w-4 shrink-0 text-red-600" />
                    <h4 className="flex-1 text-sm font-semibold text-red-700 dark:text-red-300">
                      Reikia klipo · {screenGroups.noClip.length}
                    </h4>
                    <span className="text-xs text-gray-500 dark:text-gray-400">Šiems ekranams nėra tinkamo klipo</span>
                  </div>
                  <ul className="divide-y divide-red-50 dark:divide-red-950/40">
                    {screenGroups.noClip.map((item) => (
                      <li key={item.key} className="flex items-center gap-3 px-4 py-2 text-sm">
                        <span className="min-w-0 flex-1 truncate font-medium text-gray-900 dark:text-white">
                          {item.label}
                        </span>
                        <span className="w-36 shrink-0 text-xs text-gray-500 dark:text-gray-400">
                          {item.resolution || '—'}
                          {item.kindLabel ? ` · ${item.kindLabel}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="h-8 shrink-0 rounded-lg border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-900 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                        >
                          Įkelti
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {screenGroups.notDelivered.length > 0 && deliveryGraceActive ? (
                <div className="space-y-2 rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 dark:border-gray-700 dark:bg-gray-900/40">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600 dark:border-gray-600 dark:border-t-gray-300" />
                    <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                      Siunčiama į ekranus · {screenGroups.notDelivered.length}
                    </h4>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Laukiam, kol ekranai patvirtins gavę klipą. Paprastai užtrunka kelias sekundes.
                  </p>
                </div>
              ) : screenGroups.notDelivered.length > 0 ? (
                <div className="space-y-2 rounded-2xl border border-red-200 px-4 py-3 dark:border-red-900/60">
                  <div className="flex items-center gap-2">
                    <ExclamationTriangleIcon className="h-4 w-4 shrink-0 text-red-600" />
                    <h4 className="text-sm font-semibold text-red-700 dark:text-red-300">
                      Klipas nenuėjo · {screenGroups.notDelivered.length}
                    </h4>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Ekranas veikia, bet klipo negavo. Pabandyk „Atnaujinti ekranuose“.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {screenGroups.notDelivered.map((item) => (
                      <span
                        key={item.key}
                        title={item.alert?.title}
                        className="rounded-full bg-red-50 px-2.5 py-1 text-xs text-red-800 dark:bg-red-950/40 dark:text-red-200"
                      >
                        {item.label}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {screenGroups.off.length > 0 ? (
                <div className="space-y-2 rounded-2xl border border-orange-200 px-4 py-3 dark:border-orange-900/60">
                  <div className="flex items-center gap-2">
                    <ClockIcon className="h-4 w-4 shrink-0 text-orange-700" />
                    <h4 className="flex-1 text-sm font-semibold text-orange-800 dark:text-orange-300">
                      Ekranai išjungti · {screenGroups.off.length}
                    </h4>
                    <a
                      href="/monitoring"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300"
                    >
                      Stebėjimas
                    </a>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Klipas paruoštas. Nueis, kai ekranas vėl prisijungs.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {screenGroups.off.map((item) => (
                      <span
                        key={item.key}
                        title={item.alert?.title}
                        className="rounded-full bg-orange-50 px-2.5 py-1 text-xs text-orange-900 dark:bg-orange-950/40 dark:text-orange-200"
                      >
                        {item.label}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {screenGroups.ok.length > 0 ? (
                <div className="overflow-hidden rounded-2xl border border-emerald-200 dark:border-emerald-900/60">
                  <button
                    type="button"
                    aria-expanded={okScreensOpen}
                    onClick={() => setOkScreensOpen((open) => !open)}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20"
                  >
                    <CheckCircleIcon className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span className="flex-1 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                      {screenGroups.deliveryKnown ? 'Rodo klipą' : 'Turi klipą'} · {screenGroups.ok.length}
                    </span>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      {okScreensOpen ? 'Suskleisti' : 'Rodyti'}
                    </span>
                    {okScreensOpen ? (
                      <ChevronDownIcon className="h-4 w-4 text-gray-400" />
                    ) : (
                      <ChevronRightIcon className="h-4 w-4 text-gray-400" />
                    )}
                  </button>
                  {okScreensOpen ? (
                    <ul className="divide-y divide-emerald-50 border-t border-emerald-100 dark:divide-emerald-950/40 dark:border-emerald-900/40">
                      {screenGroups.ok.map((item) => (
                        <li key={item.key} className="flex items-center gap-3 px-4 py-2 text-sm">
                          <span className="min-w-0 flex-1 truncate font-medium text-gray-900 dark:text-white">
                            {item.label}
                          </span>
                          <span className="w-36 shrink-0 text-xs text-gray-500 dark:text-gray-400">
                            {item.resolution || '—'}
                            {item.kindLabel ? ` · ${item.kindLabel}` : ''}
                          </span>
                          <span
                            className="min-w-0 max-w-[40%] truncate text-xs text-gray-500 dark:text-gray-400"
                            title={item.clipName || undefined}
                          >
                            {item.clipName ? clipDisplayName(item.clipName) : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {clips.length > 0 ? (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Klipai · {clips.length}
              </h4>
              {clips.map(renderClipCard)}
            </div>
          ) : null}
          </>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,image/*,.mp4,.mov,.m4v,.webm,.jpg,.jpeg,.png,.webp"
            multiple
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              const selected = e.target.files ? Array.from(e.target.files) : [];
              e.target.value = '';
              if (selected.length) void handleFiles(selected);
            }}
          />

          <div className="flex flex-wrap items-center justify-end gap-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 dark:border-gray-700 dark:bg-gray-900/40">
            <div className="flex flex-wrap gap-2">
              {allowLivePublish && (
                <>
                  {liveActive && livePublishPhase !== 'sending' && (
                    <button
                      type="button"
                      disabled={stoppingLive}
                      onClick={() => void handleStopLive()}
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50"
                    >
                      {stoppingLive ? 'Nuimama…' : 'Nuimti nuo ekranų'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      livePublishPhase === 'sending' ||
                      livePublishBusy ||
                      stoppingLive ||
                      (liveActive && !liveNeedsUpdate)
                    }
                    onClick={() => void handlePublishLive()}
                    className={`rounded-lg px-3 py-2 text-sm font-medium disabled:cursor-not-allowed ${
                      livePublishPhase === 'sending' || livePublishBusy
                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 opacity-80 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                        : liveActive && liveNeedsUpdate
                          ? 'border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                          : liveActive
                            ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                            : 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50'
                    }`}
                  >
                    {livePublishPhase === 'sending' || livePublishBusy
                      ? 'Siunčiama…'
                      : livePublishPhase === 'sent' || (liveActive && !liveNeedsUpdate)
                        ? 'Ekranuose'
                        : liveActive
                          ? 'Atnaujinti ekranuose'
                          : 'Siųsti į ekranus'}
                  </button>
                </>
              )}
            </div>
          </div>

          {message && (
            <p className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>
          )}
          {error && !scheduleClip ? (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          ) : null}
        </>
      )}

      {scheduleClip && typeof document !== 'undefined'
        ? createPortal(
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(15,23,42,0.45)] p-4"
          role="presentation"
          onClick={() => {
            if (!scheduleSaving) setScheduleClipId(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            data-nested-dialog="true"
            aria-labelledby="clip-schedule-title"
            onClick={(event) => event.stopPropagation()}
            className="w-[min(440px,100%)] rounded-2xl border border-[#e5eaf1] bg-white px-[18px] pb-4 pt-[18px] shadow-[0_18px_50px_rgba(15,23,42,0.18)] dark:border-gray-600 dark:bg-gray-800"
          >
            <header className="flex items-center justify-between gap-3">
              <h2
                id="clip-schedule-title"
                className="text-[17px] font-semibold leading-tight text-[#1a2333] dark:text-white"
              >
                Papildomi nustatymai
              </h2>
              <button
                type="button"
                aria-label="Uždaryti"
                disabled={scheduleSaving}
                onClick={() => setScheduleClipId(null)}
                className="px-0.5 text-[22px] leading-none text-[#8a94a6] hover:text-[#475467] disabled:opacity-50 dark:text-gray-400"
              >
                ×
              </button>
            </header>
            <p className="mt-2.5 text-[12.5px] font-medium leading-snug text-[#667085] dark:text-gray-400">
              {scheduleClip.filename}
              {campaignFrom && campaignTo ? `. Kampanija ${campaignFrom} – ${campaignTo}.` : '.'}
            </p>
            <div className="mt-3 grid grid-cols-2 items-end gap-2 rounded-[10px] border border-[#e5eaf1] bg-[#fafbfc] p-2 dark:border-gray-600 dark:bg-gray-900/40">
              <label className="grid gap-[5px] text-[11.5px] font-semibold leading-none text-[#4b5565] dark:text-gray-300">
                Nuo
                <input
                  type="date"
                  value={isoDateValue(scheduleFrom)}
                  min={campaignFrom || undefined}
                  max={campaignTo || undefined}
                  onChange={(event) => setScheduleFrom(event.target.value)}
                  className="h-9 w-full rounded-lg border border-[#dfe4eb] bg-white px-2.5 text-[13px] font-medium text-[#1a2333] dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
              </label>
              <label className="grid gap-[5px] text-[11.5px] font-semibold leading-none text-[#4b5565] dark:text-gray-300">
                Iki
                <input
                  type="date"
                  value={isoDateValue(scheduleTo)}
                  min={campaignFrom || undefined}
                  max={campaignTo || undefined}
                  onChange={(event) => setScheduleTo(event.target.value)}
                  className="h-9 w-full rounded-lg border border-[#dfe4eb] bg-white px-2.5 text-[13px] font-medium text-[#1a2333] dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
              </label>
            </div>
            <div className="mb-1.5 mt-3 flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-[#4b5565] dark:text-gray-300">
                Ekranai
                {scheduleCompatibleScreens.length
                  ? ` (${scheduleScreenNames.length}/${scheduleCompatibleScreens.length})`
                  : ''}
              </span>
              {scheduleCompatibleScreens.length > 0 ? (
                <span className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={scheduleSaving}
                    onClick={() => setScheduleScreenNames([])}
                    className="text-xs font-semibold text-[#245fd7] hover:underline disabled:opacity-50"
                  >
                    Išvalyti
                  </button>
                  <button
                    type="button"
                    disabled={scheduleSaving}
                    onClick={() =>
                      setScheduleScreenNames(
                        scheduleCompatibleScreens.map((screen) => String(screen.name || '').trim())
                      )
                    }
                    className="text-xs font-semibold text-[#245fd7] hover:underline disabled:opacity-50"
                  >
                    Visi
                  </button>
                </span>
              ) : null}
            </div>
            {scheduleCompatibleScreens.length === 0 ? (
              <p className="rounded-lg bg-[#fafbfc] px-3 py-2 text-sm text-[#667085] dark:bg-gray-900/40 dark:text-gray-400">
                Nėra tinkamų plano ekranų šiam klipui.
              </p>
            ) : (
              <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-[10px] border border-[#e5eaf1] p-1.5 dark:border-gray-600">
                {scheduleCompatibleScreens.map((screen) => {
                  const name = String(screen.name || '').trim();
                  const checked = scheduleScreenNames.some(
                    (item) => item.trim().toLowerCase() === name.toLowerCase()
                  );
                  return (
                    <li key={`${screen.id || name}-${screen.resolution || ''}`}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-[#f4f7fc] dark:hover:bg-gray-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={scheduleSaving}
                          onChange={() => toggleScheduleScreen(name)}
                          className="h-4 w-4 rounded border-gray-300 text-[#2563eb] focus:ring-[#2563eb]"
                        />
                        <span className="min-w-0 truncate text-sm text-[#1a2333] dark:text-gray-100">
                          {screenLabel(screen)}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {owexxLivePushEnabled() &&
            owexxClipSendDecision(scheduleClip, displayScreens) === 'hold' ? (
              <p className="mt-2 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
                Owexx šito failo negaus: jis skirtas ne visiems jų ekranams.
              </p>
            ) : null}
            {error ? <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p> : null}
            <footer className="mt-4 flex items-center justify-between gap-2.5">
              <button
                type="button"
                disabled={scheduleSaving}
                onClick={() => void saveSchedule(true)}
                className="h-[34px] rounded-lg border border-[#dce2e9] bg-white px-3 text-sm font-medium text-[#475467] hover:bg-[#f8fafc] disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
              >
                Išvalyti
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={scheduleSaving}
                  onClick={() => setScheduleClipId(null)}
                  className="h-[34px] rounded-lg border border-[#dce2e9] bg-white px-3 text-sm font-medium text-[#475467] hover:bg-[#f8fafc] disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
                >
                  Atšaukti
                </button>
                <button
                  type="button"
                  disabled={scheduleSaving}
                  onClick={() => void saveSchedule(false)}
                  className="h-[34px] rounded-lg border border-[#2563eb] bg-[#2563eb] px-3 text-sm font-medium text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {scheduleSaving ? 'Saugoma…' : 'Išsaugoti'}
                </button>
              </div>
            </footer>
          </section>
        </div>,
        document.body
        )
        : null}

      {previewClip && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clip-preview-title"
          onClick={() => setPreviewClip(null)}
        >
          <div
            className="w-full max-w-3xl rounded-xl bg-white p-5 shadow-xl dark:bg-gray-800"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="clip-preview-title"
              className="truncate text-lg font-semibold text-gray-900 dark:text-white"
            >
              {previewClip.filename}
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              {previewClip.resolutionLabel || 'rezoliucija nežinoma'}
            </p>
            <div className="mt-4 overflow-hidden rounded-lg bg-black">
              {previewClip.previewUrl && clipPreviewKind(previewClip) === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewClip.previewUrl}
                  alt={previewClip.filename}
                  className="max-h-[60vh] w-full object-contain"
                />
              ) : previewClip.previewUrl ? (
                <video
                  key={previewClip.previewUrl}
                  src={previewClip.previewUrl}
                  controls
                  playsInline
                  className="max-h-[60vh] w-full"
                />
              ) : (
                <p className="p-6 text-sm text-gray-300">
                  {previewMissingId === previewClip.id
                    ? 'Peržiūros nėra.'
                    : 'Kraunama peržiūra…'}
                </p>
              )}
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {previewClip.previewUrl ? (
                <a
                  href={clipDownloadHref(previewClip.previewUrl, previewClip.filename)}
                  download={previewClip.filename}
                  className={modalBtnSecondary}
                >
                  Atsisiųsti
                </a>
              ) : null}
              {previewClip.previewUrl ? (
                <a
                  href={previewClip.previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={modalBtnSecondary}
                >
                  Atidaryti URL
                </a>
              ) : null}
              <button
                type="button"
                className={modalBtnPrimary}
                onClick={() => setPreviewClip(null)}
              >
                Uždaryti
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
