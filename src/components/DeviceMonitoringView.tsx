'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowPathIcon, MagnifyingGlassIcon, XMarkIcon } from '@heroicons/react/24/outline';
import {
  displayedMonitorStatus,
  isNightPause,
  fetchMonitoring,
  type MonitorIncident,
  type MonitorNowPlaying,
  type MonitorScreen,
  type MonitorStatus,
  type MonitoringSnapshot,
} from '@/lib/player-devices';
import { getPlayerApiBase } from '@/lib/player-bridge';
import { groupIdForDevice, resolveDeviceBoard, UNGROUPED_GROUP_ID } from '@/lib/device-board';

const COLLAPSED_KEY = 'pikselMonitoringCollapsedGroups';
import { modalBtnPrimary, modalBtnSecondary } from '@/lib/portal-ui';

type FilterKey = 'all' | MonitorStatus;
type SortKey = 'name' | 'sync';
type Screen = MonitorScreen & { status: MonitorStatus };

const HOUR_MS = 60 * 60 * 1000;

function formatAge(ageMs: number | null): string {
  if (ageMs == null || !Number.isFinite(ageMs)) return 'Nėra sync';
  const sec = Math.max(0, Math.round(ageMs / 1000));
  if (sec < 60) return `Prieš ${sec} s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `Prieš ${min} min.`;
  const h = Math.round(min / 60);
  if (h < 48) return `Prieš ${h} val.`;
  return `Prieš ${Math.round(h / 24)} d.`;
}

function statusLabel(status: MonitorStatus): string {
  if (status === 'online') return 'Veikia';
  if (status === 'warning') return 'Reikia dėmesio';
  if (status === 'paused') return 'Ne darbo laikas';
  return 'Atsijungęs';
}

function statusClass(status: MonitorStatus): string {
  if (status === 'online') return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200';
  if (status === 'warning') return 'bg-amber-50 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200';
  if (status === 'paused') return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300';
  return 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-200';
}

const INCIDENT_LABEL: Record<string, string> = {
  offline: 'atsijungęs',
  stuck: 'stringa',
  covered: 'uždengta',
  black: 'juodas',
  empty: 'tuščias',
  recovered: 'atsistatė',
};

function incidentClass(type: string): string {
  if (type === 'offline') return 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-200';
  if (type === 'stuck' || type === 'covered')
    return 'bg-amber-50 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200';
  if (type === 'black' || type === 'empty') return 'bg-gray-800 text-white dark:bg-gray-600';
  return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200';
}

function IncidentTag({ type }: { type: string }) {
  return (
    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${incidentClass(type)}`}>
      {INCIDENT_LABEL[type] || type}
    </span>
  );
}

/** Kodėl ekranas ne „Veikia“ — trumpa priežastis sąrašui. */
function problemOf(screen: Screen): { type: string; text: string } | null {
  if (screen.status === 'paused') return null;
  if (screen.status === 'offline') return { type: 'offline', text: `Nėra sync · ${formatAge(screen.ageMs).toLowerCase()}` };
  if (screen.stuck) return { type: 'stuck', text: screen.stuckReason || 'Grojimas stringa' };
  if (screen.black) return { type: 'black', text: 'Juodas ekranas' };
  if (screen.covered) return { type: 'covered', text: 'Grotuvo langas uždengtas' };
  if ((screen.empty || screen.playlistCount === 0) && !isNightPause()) return { type: 'empty', text: 'Tuščias playlistas' };
  if (screen.status === 'warning') return { type: 'stuck', text: `Vėluoja sync · ${formatAge(screen.ageMs).toLowerCase()}` };
  return null;
}

function rotationClips(screen: MonitorScreen): MonitorNowPlaying[] {
  if (screen.rotation?.length) return screen.rotation;
  return screen.nowPlaying ? [screen.nowPlaying] : [];
}

function nowPlayingName(screen: MonitorScreen): string {
  return screen.reportedNowPlaying?.campaign || screen.nowPlaying?.campaign || '—';
}

/** 24 valandiniai langeliai: 2 = offline, 1 = kita problema, 0 = gerai. Iš incidentų istorijos. */
function last24h(deviceCode: string, incidents: MonitorIncident[], now: number): number[] {
  const buckets = new Array<number>(24).fill(0);
  const start = now - 24 * HOUR_MS;
  for (const inc of incidents) {
    if (inc.deviceCode !== deviceCode) continue;
    const from = Date.parse(inc.openedAt);
    const to = inc.closedAt ? Date.parse(inc.closedAt) : now;
    if (!Number.isFinite(from) || to < start) continue;
    const level = inc.type === 'offline' ? 2 : 1;
    for (let i = 0; i < 24; i++) {
      const bFrom = start + i * HOUR_MS;
      const bTo = bFrom + HOUR_MS;
      if (from < bTo && to > bFrom) buckets[i] = Math.max(buckets[i], level);
    }
  }
  return buckets;
}

function UptimeBar({ buckets }: { buckets: number[] }) {
  const bad = buckets.filter((b) => b > 0).length;
  return (
    <div
      className="flex h-4 items-end gap-px"
      title={bad ? `${bad} val. iš 24 su problemomis` : 'Paskutinės 24 val. be problemų'}
    >
      {buckets.map((b, i) => (
        <i
          key={i}
          className={`block w-[3px] rounded-[1px] ${
            b === 2 ? 'h-1 bg-rose-400' : b === 1 ? 'h-2 bg-amber-400' : 'h-4 bg-emerald-400'
          }`}
        />
      ))}
    </div>
  );
}

function ClipPreview({
  clip,
  screenName,
  screenshotUrl,
  live,
}: {
  clip: MonitorNowPlaying | null;
  screenName?: string;
  screenshotUrl?: string | null;
  /** false = sąrašo miniatiūra: video nestartuoja (25 video vienu metu per sunku). */
  live: boolean;
}) {
  if (screenshotUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={screenshotUrl} alt="" className="h-full w-full object-cover" loading="lazy" />;
  }
  const url = clip?.url;
  const kind = clip?.kind || 'video';
  if (!url) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-0.5 bg-gradient-to-br from-slate-900 via-slate-800 to-sky-900 px-2 text-center text-white">
        <strong className="text-[11px] font-semibold leading-tight">
          {clip?.campaign || 'Nėra playlist'}
        </strong>
        {live && <small className="text-[11px] text-white/60">{screenName}</small>}
      </div>
    );
  }
  if (kind === 'image') {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />;
  }
  return live ? (
    <video key={url} src={url} className="h-full w-full object-cover" autoPlay muted loop playsInline preload="metadata" />
  ) : (
    <video key={url} src={`${url}#t=1`} className="h-full w-full object-cover" muted playsInline preload="metadata" />
  );
}

const isWebUrl = (url?: string) => !!url && /^https?:\/\//i.test(url);

/**
 * Klipas, kurį grotuvas paskutinį kartą pranešė kaip grojamą (heartbeat kiekvieno klipo pradžioje).
 * Grotuvas gali siųsti lokalų cache kelią — tada URL imam iš serverio playlisto pagal id / kampaniją.
 */
function playingClip(screen: MonitorScreen): MonitorNowPlaying | null {
  const reported = screen.reportedNowPlaying;
  if (!reported?.id) return screen.nowPlaying;
  if (isWebUrl(reported.url)) return reported;
  const clips = rotationClips(screen);
  const match =
    clips.find((c) => c.id === reported.id) ||
    (reported.campaignId ? clips.find((c) => c.campaignId === reported.campaignId) : undefined);
  return { ...reported, url: match?.url, kind: match?.kind || reported.kind };
}

/** Rodo tai, kas realiai groja ekrane — be savo laikmačio, keičiasi su kiekvienu heartbeat. */
function NowPlayingPreview({ screen }: { screen: MonitorScreen }) {
  const clip = playingClip(screen);
  const reported = !!screen.reportedNowPlaying?.id;
  return (
    <>
      <ClipPreview clip={clip} screenName={screen.device.screenName} screenshotUrl={screen.screenshotUrl} live />
      <span
        className={`absolute bottom-2 left-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold ${
          reported || screen.screenshotUrl ? 'text-emerald-300' : 'text-white'
        }`}
      >
        {screen.screenshotUrl ? 'LIVE SHOT' : reported ? 'DABAR GROJA' : 'PLAYLISTO PRADŽIA'} · {clip?.campaign || '—'}
      </span>
    </>
  );
}

function ScreenRow({
  screen,
  buckets,
  onOpen,
}: {
  screen: Screen;
  buckets: number[];
  onOpen: () => void;
}) {
  const d = screen.device;
  const problem = problemOf(screen);
  const accent =
    screen.status === 'offline'
      ? 'shadow-[inset_3px_0_0_0_#f43f5e]'
      : screen.status === 'warning'
        ? 'shadow-[inset_3px_0_0_0_#f59e0b]'
        : '';
  return (
    <tr onClick={onOpen} className="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-900/40">
      <td className={`px-3 py-2 ${accent}`}>
        <div className="font-semibold text-gray-900 dark:text-white">{d.screenName || '—'}</div>
        <div className="font-mono text-[10.5px] text-gray-400">{d.deviceCode}</div>
        {d.activeHours && (
          <div className="text-[10.5px] text-gray-500 dark:text-gray-400">
            {d.activeHours.from}–{d.activeHours.to}
          </div>
        )}
      </td>
      <td className="px-3 py-2">
        <div
          className={`relative aspect-[2/1] w-28 overflow-hidden rounded-md bg-slate-900 ${
            screen.status === 'offline' ? 'grayscale opacity-60' : ''
          }`}
        >
          <ClipPreview
            clip={playingClip(screen)}
            screenName={d.screenName}
            screenshotUrl={screen.screenshotUrl}
            live={false}
          />
        </div>
      </td>
      <td className="px-3 py-2">
        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${statusClass(screen.status)}`}>
          ● {statusLabel(screen.status)}
        </span>
        {!problem && screen.playlistCount === 0 && isNightPause() && (
          <div className="mt-1 text-[11px] text-gray-400">Nakties pauzė 23–06</div>
        )}
        {problem && (
          <div className="mt-1 flex max-w-[15rem] items-center gap-1.5 text-[11px] text-gray-500">
            <IncidentTag type={problem.type} />
            <span className="truncate" title={problem.text}>
              {problem.text}
            </span>
          </div>
        )}
      </td>
      <td className="max-w-[12rem] px-3 py-2">
        <div className="truncate font-semibold text-gray-900 dark:text-white">{nowPlayingName(screen)}</div>
      </td>
      <td className="max-w-[16rem] px-3 py-2">
        <div className="text-gray-700 dark:text-gray-200">{screen.campaignCount} kamp.</div>
        <div className="truncate text-[11px] text-gray-400" title={screen.campaigns.join(', ')}>
          {screen.campaigns.join(' · ') || '—'}
        </div>
      </td>
      <td
        className={`whitespace-nowrap px-3 py-2 text-xs ${
          screen.status === 'offline' ? 'font-semibold text-rose-600' : 'text-gray-500'
        }`}
      >
        {formatAge(screen.ageMs)}
      </td>
      <td className="px-3 py-2">
        <UptimeBar buckets={buckets} />
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right">
        <Link
          href={`/devices/${encodeURIComponent(d.deviceCode)}/scheduling`}
          onClick={(e) => e.stopPropagation()}
          className="text-[11px] font-medium text-blue-600 hover:text-blue-800 dark:text-blue-400"
        >
          Scheduling →
        </Link>
      </td>
    </tr>
  );
}

export function DeviceMonitoringView() {
  const [data, setData] = useState<MonitoringSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [sort, setSort] = useState<SortKey>('name');
  const [query, setQuery] = useState('');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    try {
      const raw = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) || '[]') as unknown;
      if (Array.isArray(raw)) setCollapsed(new Set(raw.map(String)));
    } catch {
      /* ignore */
    }
  }, []);

  const toggleGroup = (groupId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      try {
        window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const refresh = useCallback(async () => {
    const result = await fetchMonitoring();
    if (!result.ok || !result.data) {
      setError(result.error || 'Nepavyko užkrauti');
      setLoading(false);
      return;
    }
    setData(result.data);
    setError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Klipai keičiasi kas ~10 s — kai atidarytas ekranas, tikrinam kas 2 s, kad peržiūra neatsiliktų visu klipu.
  const liveView = selectedCode != null;
  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), liveView ? 2_000 : 10_000);
    return () => window.clearInterval(timer);
  }, [refresh, liveView]);

  useEffect(() => {
    if (!selectedCode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedCode(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedCode]);

  // SMTP Hub dispatch išjungtas — alertai tik per Resend (player API).

  const screens: Screen[] = useMemo(
    () => (data?.screens || []).map((screen) => ({ ...screen, status: displayedMonitorStatus(screen) })),
    [data]
  );
  const incidents = useMemo(() => data?.incidents || [], [data]);
  const syncedMs = data?.syncedAt ? Date.parse(data.syncedAt) : Date.now();

  const uptime = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const s of screens) map.set(s.device.deviceCode, last24h(s.device.deviceCode, incidents, syncedMs));
    return map;
  }, [screens, incidents, syncedMs]);

  const { problems, healthy } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = screens.filter((s) => {
      if (filter !== 'all' && s.status !== filter) return false;
      if (!q) return true;
      return [s.device.screenName, s.device.deviceCode, nowPlayingName(s), ...s.campaigns]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    const byName = (a: Screen, b: Screen) =>
      String(a.device.screenName || '').localeCompare(String(b.device.screenName || ''), 'lt');
    const cmp =
      sort === 'sync'
        ? (a: Screen, b: Screen) => (b.ageMs ?? Infinity) - (a.ageMs ?? Infinity) || byName(a, b)
        : byName;
    // Bėdos visada viršuje: pirma atsijungę, tada „reikia dėmesio“.
    const rank = (s: Screen) => (s.status === 'offline' ? 0 : 1);
    return {
      problems: list
        .filter((s) => s.status === 'warning' || s.status === 'offline')
        .sort((a, b) => rank(a) - rank(b) || cmp(a, b)),
      healthy: list.filter((s) => s.status === 'online' || s.status === 'paused').sort(cmp),
    };
  }, [screens, filter, query, sort]);

  // Veikiantys ekranai — pagal Devices grupes (serveryje). Bėdos lieka viršuje atskirai.
  const healthyGroups = useMemo(() => {
    const board = resolveDeviceBoard(
      data?.deviceBoard,
      screens.map((s) => s.device)
    ).board;
    const all = [...board.groups, { id: UNGROUPED_GROUP_ID, name: 'Be grupės' }];
    return all
      .map((group) => ({
        ...group,
        screens: healthy.filter((s) => groupIdForDevice(board, s.device.deviceCode) === group.id),
        total: screens.filter((s) => groupIdForDevice(board, s.device.deviceCode) === group.id).length,
      }))
      .filter((group) => group.screens.length > 0);
  }, [data?.deviceBoard, screens, healthy]);
  const showGroupHeaders = healthyGroups.length > 1 || healthyGroups[0]?.id !== UNGROUPED_GROUP_ID;

  const selected = selectedCode ? screens.find((s) => s.device.deviceCode === selectedCode) || null : null;

  const syncedLabel = data?.syncedAt ? new Date(data.syncedAt).toLocaleTimeString('lt-LT') : '—';
  const openIncidentCount = incidents.filter((i) => !i.closedAt).length;

  const counts = {
    all: screens.length,
    online: screens.filter((s) => s.status === 'online').length,
    warning: screens.filter((s) => s.status === 'warning').length,
    offline: screens.filter((s) => s.status === 'offline').length,
    paused: screens.filter((s) => s.status === 'paused').length,
  };

  const chips: { key: FilterKey; label: string; dot?: string }[] = [
    { key: 'all', label: 'Visi' },
    { key: 'online', label: 'Veikia', dot: 'bg-emerald-500' },
    { key: 'warning', label: 'Reikia dėmesio', dot: 'bg-amber-500' },
    { key: 'offline', label: 'Atsijungę', dot: 'bg-rose-500' },
  ];

  const sectionRow = (label: string, count: number, tone: 'bad' | 'ok') => (
    <tr>
      <td
        colSpan={8}
        className={`px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide ${
          tone === 'bad'
            ? 'bg-rose-50/70 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300'
            : 'bg-gray-50 text-gray-500 dark:bg-gray-900/50 dark:text-gray-400'
        }`}
      >
        {label} · {count}
      </td>
    </tr>
  );

  const groupRow = (group: (typeof healthyGroups)[number]) => {
    const isCollapsed = collapsed.has(group.id);
    const paused = group.screens.filter((s) => s.status === 'paused').length;
    const bad = group.total - group.screens.length;
    return (
      <tr>
        <td colSpan={8} className="bg-gray-50 p-0 dark:bg-gray-900/50">
          <button
            type="button"
            onClick={() => toggleGroup(group.id)}
            aria-expanded={!isCollapsed}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            <span className={`inline-block transition-transform ${isCollapsed ? '-rotate-90' : ''}`}>▾</span>
            {group.name} · {group.total}
            <span className="font-normal normal-case tracking-normal text-gray-400">
              {bad > 0
                ? `${bad} su bėdomis (viršuje)`
                : paused > 0
                  ? `veikia · ${paused} ne darbo laikas`
                  : 'visi veikia'}
            </span>
          </button>
        </td>
      </tr>
    );
  };

  const selectedIncidents = selected
    ? incidents.filter((i) => i.deviceCode === selected.device.deviceCode).slice(0, 10)
    : [];
  const selectedProblem = selected ? problemOf(selected) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="mb-1 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-600">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            Ekranų stebėjimas
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Visi ekranai viename lange</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Live iš <code className="text-xs">{getPlayerApiBase()}</code> · atsinaujina kas 10 s · offline ir
            juodo ekrano alertai siunčiami el. paštu
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-right text-xs text-gray-500">
            <div>Paskutinis atnaujinimas</div>
            <div className="font-semibold text-gray-800 dark:text-gray-200">{syncedLabel}</div>
          </div>
          <Link href="/devices" className={modalBtnSecondary}>
            Devices
          </Link>
          <button
            type="button"
            className={modalBtnPrimary}
            onClick={() => {
              setLoading(true);
              void refresh();
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <ArrowPathIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Atnaujinti
            </span>
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
          {error.includes('404') ? ' — reikia atnaujinti player API (monitoring endpoint).' : ''}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white p-2 shadow-sm dark:border-gray-700 dark:bg-gray-800">
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={() => setFilter(chip.key)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition ${
              filter === chip.key
                ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200'
                : 'border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-900/40'
            }`}
          >
            {chip.dot && <span className={`h-2 w-2 rounded-full ${chip.dot}`} />}
            <strong className="font-bold">{counts[chip.key]}</strong>
            {chip.label}
          </button>
        ))}
        <div className="mx-1 hidden h-6 w-px bg-gray-200 dark:bg-gray-700 sm:block" />
        <label className="relative min-w-[12rem] flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ieškoti ekrano, kodo ar kampanijos…"
            className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
          />
        </label>
        <label className="flex items-center gap-1.5 text-sm text-gray-500">
          Rikiuoti
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
          >
            <option value="name">Pavadinimas</option>
            <option value="sync">Seniausias sync</option>
          </select>
        </label>
      </div>

      {loading && !data ? (
        <p className="text-sm text-gray-500">Kraunama…</p>
      ) : problems.length + healthy.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-16 text-center text-sm text-gray-500 dark:border-gray-600 dark:bg-gray-800">
          {screens.length ? 'Nėra ekranų pagal šį filtrą ar paiešką.' : 'Nėra grotuvų. Paleisk Windows Player.'}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-gray-50 text-[10.5px] uppercase tracking-wide text-gray-500 dark:bg-gray-900/50">
              <tr>
                <th className="px-3 py-2 font-medium">Ekranas</th>
                <th className="px-3 py-2 font-medium">Peržiūra</th>
                <th className="px-3 py-2 font-medium">Statusas</th>
                <th className="px-3 py-2 font-medium">Dabar groja</th>
                <th className="px-3 py-2 font-medium">Playlistas</th>
                <th className="px-3 py-2 font-medium">Sync</th>
                <th className="px-3 py-2 font-medium" title="Iš incidentų istorijos">
                  24 val.
                </th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {problems.length > 0 && (
                <Fragment>
                  {sectionRow('Reikia dėmesio', problems.length, 'bad')}
                  {problems.map((s) => (
                    <ScreenRow
                      key={s.device.deviceCode}
                      screen={s}
                      buckets={uptime.get(s.device.deviceCode) || []}
                      onOpen={() => setSelectedCode(s.device.deviceCode)}
                    />
                  ))}
                </Fragment>
              )}
              {healthy.length > 0 && (
                <Fragment>
                  {!showGroupHeaders && problems.length > 0 && sectionRow('Veikia', healthy.length, 'ok')}
                  {healthyGroups.map((group) => (
                    <Fragment key={group.id}>
                      {showGroupHeaders && groupRow(group)}
                      {!(showGroupHeaders && collapsed.has(group.id)) &&
                        group.screens.map((s) => (
                          <ScreenRow
                            key={s.device.deviceCode}
                            screen={s}
                            buckets={uptime.get(s.device.deviceCode) || []}
                            onOpen={() => setSelectedCode(s.device.deviceCode)}
                          />
                        ))}
                    </Fragment>
                  ))}
                </Fragment>
              )}
            </tbody>
          </table>
        </div>
      )}

      {incidents.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-900/40"
          >
            <span>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">Incidentų istorija</span>
              <span className="ml-2 text-xs text-gray-500">
                {openIncidentCount ? (
                  <span className="font-semibold text-rose-600">{openIncidentCount} atviri</span>
                ) : (
                  'atvirų nėra'
                )}{' '}
                · {incidents.length} įrašų
              </span>
            </span>
            <span className="text-xs text-blue-600 dark:text-blue-400">{showHistory ? 'Suskleisti' : 'Rodyti'}</span>
          </button>
          {showHistory && (
            <div className="max-h-80 overflow-y-auto border-t border-gray-100 dark:border-gray-700">
              <table className="min-w-full text-left text-sm">
                <thead className="sticky top-0 bg-gray-50 text-xs uppercase text-gray-500 dark:bg-gray-900">
                  <tr>
                    <th className="px-4 py-2 font-medium">Ekranas</th>
                    <th className="px-4 py-2 font-medium">Tipas</th>
                    <th className="px-4 py-2 font-medium">Pradžia</th>
                    <th className="px-4 py-2 font-medium">Pabaiga</th>
                    <th className="px-4 py-2 font-medium">Detalės</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {incidents.map((inc) => (
                    <tr key={inc.id}>
                      <td className="px-4 py-2 font-medium text-gray-900 dark:text-white">
                        {inc.screenName}
                        <div className="font-mono text-[10px] text-gray-400">{inc.deviceCode}</div>
                      </td>
                      <td className="px-4 py-2">
                        <IncidentTag type={inc.type} />
                      </td>
                      <td className="px-4 py-2 text-xs text-gray-600 dark:text-gray-300">
                        {new Date(inc.openedAt).toLocaleString('lt-LT')}
                      </td>
                      <td className="px-4 py-2 text-xs text-gray-600 dark:text-gray-300">
                        {inc.closedAt ? (
                          new Date(inc.closedAt).toLocaleString('lt-LT')
                        ) : (
                          <span className="font-semibold text-rose-600">tęsiasi</span>
                        )}
                      </td>
                      <td className="max-w-[16rem] truncate px-4 py-2 text-xs text-gray-500">{inc.detail || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50" onClick={() => setSelectedCode(null)}>
          <div className="absolute inset-0 bg-black/40" />
          <aside
            className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col overflow-y-auto bg-white shadow-2xl dark:bg-gray-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 p-4">
              <div>
                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusClass(selected.status)}`}>
                  ● {statusLabel(selected.status)}
                </span>
                <h2 className="mt-1 text-lg font-semibold text-gray-900 dark:text-white">{selected.device.screenName}</h2>
                <p className="font-mono text-xs text-gray-500">
                  {selected.device.deviceCode} · {selected.device.width}×{selected.device.height}
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg bg-gray-100 p-1.5 text-gray-500 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600"
                onClick={() => setSelectedCode(null)}
                aria-label="Uždaryti"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <div
              className={`relative aspect-[2/1] bg-black ${selected.status === 'offline' ? 'grayscale opacity-70' : ''}`}
            >
              <NowPlayingPreview screen={selected} />
            </div>
            {selectedProblem && (
              <div
                className={`mx-4 mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                  selected.status === 'offline'
                    ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                    : 'bg-amber-50 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100'
                }`}
              >
                <IncidentTag type={selectedProblem.type} />
                {selectedProblem.text}
              </div>
            )}
            <div className="mx-4 mt-3 grid grid-cols-3 rounded-lg border border-gray-200 dark:border-gray-700">
              <div className="border-r border-gray-100 px-3 py-2 dark:border-gray-700">
                <div className="text-[11px] text-gray-400">Dabar groja</div>
                <div className="truncate text-sm font-semibold text-gray-900 dark:text-white">{nowPlayingName(selected)}</div>
              </div>
              <div className="border-r border-gray-100 px-3 py-2 dark:border-gray-700">
                <div className="text-[11px] text-gray-400">Sync</div>
                <div className="text-sm font-semibold text-gray-900 dark:text-white">{formatAge(selected.ageMs)}</div>
              </div>
              <div className="px-3 py-2">
                <div className="text-[11px] text-gray-400">Klipų playliste</div>
                <div className="text-sm font-semibold text-gray-900 dark:text-white">{selected.playlistCount}</div>
              </div>
            </div>
            <div className="px-4 pt-4">
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                Rotacija ({selected.campaignCount})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {rotationClips(selected).map((clip) => (
                  <span
                    key={`${clip.campaignId || clip.id}-${clip.url}`}
                    className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-800 dark:bg-gray-700 dark:text-gray-100"
                  >
                    {clip.campaign || clip.id}
                  </span>
                ))}
                {!rotationClips(selected).length && <span className="text-sm text-gray-400">Tuščia</span>}
              </div>
            </div>
            <div className="px-4 pt-4">
              <div className="mb-2 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-gray-400">
                <span>Paskutinės 24 val.</span>
              </div>
              <UptimeBar buckets={uptime.get(selected.device.deviceCode) || []} />
            </div>
            <div className="px-4 pt-4">
              <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-gray-400">Šio ekrano incidentai</div>
              {selectedIncidents.length ? (
                <ul className="divide-y divide-gray-100 text-xs dark:divide-gray-700">
                  {selectedIncidents.map((inc) => (
                    <li key={inc.id} className="flex items-center gap-2 py-1.5 text-gray-600 dark:text-gray-300">
                      <IncidentTag type={inc.type} />
                      <span>
                        {new Date(inc.openedAt).toLocaleString('lt-LT')} →{' '}
                        {inc.closedAt ? new Date(inc.closedAt).toLocaleTimeString('lt-LT') : 'tęsiasi'}
                      </span>
                      <span className="ml-auto truncate text-gray-400">{inc.detail}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-gray-400">Nėra</p>
              )}
            </div>
            <div className="mt-auto flex justify-end gap-2 border-t border-gray-200 p-4 dark:border-gray-700">
              <Link href="/devices" className={modalBtnSecondary}>
                Devices
              </Link>
              <Link
                href={`/devices/${encodeURIComponent(selected.device.deviceCode)}/scheduling`}
                className={modalBtnPrimary}
              >
                Scheduling →
              </Link>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
