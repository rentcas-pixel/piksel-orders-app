'use client';

import { useEffect, useState } from 'react';
import {
  evaluateOrderClips,
  listOrderClips,
  resolveOrderClipScreens,
} from '@/lib/order-clips';
import { fetchAdminState, fetchMonitoring } from '@/lib/player-devices';
import {
  collectOrderScreenAlerts,
  type NamedScreenAlert,
} from '@/lib/screen-clip-alert';
import type { Order } from '@/types';

export function useOrderScreenAlerts(
  order: Order | null,
  liveActive: boolean,
  liveSentScreenNames?: string[]
): { alerts: NamedScreenAlert[]; checked: boolean; screenTotal: number } {
  const [alerts, setAlerts] = useState<NamedScreenAlert[]>([]);
  /** Kiek mūsų ekranų plane – tas pats skaičius kaip „N iš M ekranų rodo klipą“. */
  const [screenTotal, setScreenTotal] = useState(0);
  /** Kuriam užsakymui ekranų būsena jau patikrinta (kol ne – nerodom „viskas gerai“). */
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const [recheck, setRecheck] = useState(0);
  const publishedAt = order?.details?.live?.publishedAt;

  // Ką tik išsiuntus ekranai dar nespėja patvirtinti – perskaičiuojam po kelių sekundžių.
  useEffect(() => {
    const at = Date.parse(String(publishedAt || ''));
    if (!Number.isFinite(at)) return;
    const age = Date.now() - at;
    const timers = [10_000, 30_000, 90_000]
      .filter((delay) => delay > age)
      .map((delay) => window.setTimeout(() => setRecheck((n) => n + 1), delay - age));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [publishedAt]);

  useEffect(() => {
    if (!order?.id) {
      setAlerts([]);
      setScreenTotal(0);
      setCheckedFor(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const [screens, clips, state, monitoring] = await Promise.all([
        resolveOrderClipScreens(order),
        listOrderClips(order.id, undefined, {
          signPreviews: false,
          queueMissingUploads: false,
        }),
        fetchAdminState(),
        fetchMonitoring(),
      ]);
      if (cancelled) return;
      const evaluation = evaluateOrderClips(screens, clips);
      const campaign = state.ok
        ? state.campaigns.find((item) => String(item.id) === String(order.id))
        : undefined;
      const liveNames = liveSentScreenNames?.length
        ? liveSentScreenNames
        : order.details?.live?.screenNames;
      const liveExpected =
        liveActive ||
        (Boolean(campaign) && campaign?.published !== false) ||
        (Array.isArray(liveNames) && liveNames.length > 0);
      setAlerts(
        collectOrderScreenAlerts({
          screens: evaluation.pikselScreens,
          coveredScreenNames: evaluation.publishableScreenNames,
          devices: state.ok ? state.devices : null,
          monitors: monitoring.ok ? monitoring.data?.screens || [] : null,
          liveExpected,
          sentScreenNames: Array.isArray(liveNames) ? liveNames : [],
          orderId: order.id,
          client: order.client,
        })
      );
      setScreenTotal(evaluation.pikselScreens.length);
      setCheckedFor(order.id);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    order?.id,
    order?.client,
    order?.details?.mediaCoverage?.ok,
    order?.details?.mediaCoverage?.total,
    order?.details?.live?.status,
    order?.details?.live?.publishedAt,
    order?.details?.live?.screenNames?.join(','),
    liveActive,
    liveSentScreenNames?.join(','),
    recheck,
  ]);

  return { alerts, checked: !!order?.id && checkedFor === order.id, screenTotal };
}
