'use client';

import { useEffect, useState } from 'react';
import { displayedMonitorStatus, fetchMonitoring } from '@/lib/player-devices';

type Problems = { count: number; level: 'none' | 'warning' | 'offline' };

const POLL_MS = 10_000;
const TITLE_PREFIX = /^\(\d+\)\s+/;

/** Probleminių ekranų skaičius (warning + offline) iš to paties monitoring API kaip Stebėjimas. */
function useMonitoringProblems(): Problems {
  const [problems, setProblems] = useState<Problems>({ count: 0, level: 'none' });

  useEffect(() => {
    let active = true;
    const load = async () => {
      const result = await fetchMonitoring();
      if (!active || !result.ok || !result.data) return;
      let warning = 0;
      let offline = 0;
      for (const screen of result.data.screens) {
        const status = displayedMonitorStatus(screen);
        if (status === 'offline') offline += 1;
        else if (status === 'warning') warning += 1;
      }
      const count = warning + offline;
      setProblems({ count, level: offline ? 'offline' : warning ? 'warning' : 'none' });
    };
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return problems;
}

/** Skirtuko pavadinime „(N) …“, kol yra probleminių ekranų. */
function useTitleCount(count: number) {
  useEffect(() => {
    const apply = () => {
      const base = document.title.replace(TITLE_PREFIX, '');
      const next = count > 0 ? `(${count}) ${base}` : base;
      if (document.title !== next) document.title = next;
    };
    apply();
    const titleEl = document.querySelector('title');
    const observer = titleEl ? new MutationObserver(apply) : null;
    if (titleEl && observer) observer.observe(titleEl, { childList: true, characterData: true, subtree: true });
    return () => {
      observer?.disconnect();
      document.title = document.title.replace(TITLE_PREFIX, '');
    };
  }, [count]);
}

/** Spalvotas taškas ant favicon, kol yra probleminių ekranų. */
function useFaviconDot(level: Problems['level']) {
  useEffect(() => {
    const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));
    if (!links.length) return;
    for (const link of links) {
      if (!link.dataset.originalHref) link.dataset.originalHref = link.href;
    }
    const restore = () => {
      for (const link of links) if (link.dataset.originalHref) link.href = link.dataset.originalHref;
    };
    if (level === 'none') {
      restore();
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const size = 64;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, size, size);
      ctx.beginPath();
      ctx.arc(size - 15, 15, 14, 0, Math.PI * 2);
      ctx.fillStyle = level === 'offline' ? '#e11d48' : '#f59e0b';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      const url = canvas.toDataURL('image/png');
      for (const link of links) link.href = url;
    };
    img.src = links[0].dataset.originalHref || links[0].href;
    return () => {
      cancelled = true;
      restore();
    };
  }, [level]);
}

/** Ženkliukas prie „Stebėjimas“ meniu punkto + skirtuko pavadinimas ir favicon taškas. */
export function MonitoringBadge() {
  const { count, level } = useMonitoringProblems();
  useTitleCount(count);
  useFaviconDot(level);

  if (!count) return null;
  const label =
    level === 'offline'
      ? `${count} ekranai su problemomis, yra atsijungusių`
      : `${count} ekranai reikalauja dėmesio`;
  return (
    <span
      aria-label={label}
      title={label}
      className={`ml-auto inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 text-xs font-medium leading-5 ${
        level === 'offline'
          ? 'bg-rose-600 text-white'
          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
      }`}
    >
      {count}
    </span>
  );
}
