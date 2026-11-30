'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { CampaignCalculatorView } from '@/components/calculator/CampaignCalculatorView';
import { PocketBaseService } from '@/lib/pocketbase';
import {
  toCampaignOrderInput,
  toCampaignScreen,
} from '@/lib/reklamos-planas-data';
import type {
  CampaignBundle,
  CampaignOrderInput,
  CampaignScreen,
} from '@/lib/campaign-calculator';
import { useAppSession } from '@/hooks/useAppSession';

export default function CalculatorOrderPage() {
  const params = useParams();
  const orderId = String(params.orderId || '');
  const { loading: sessionLoading } = useAppSession();
  const [order, setOrder] = useState<CampaignOrderInput | null>(null);
  const [screens, setScreens] = useState<CampaignScreen[]>([]);
  const [bundles, setBundles] = useState<CampaignBundle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;

    async function load() {
      try {
        const fullOrder = await PocketBaseService.getOrder(orderId);
        const [screenRecords, bundleRecords] = await Promise.all([
          PocketBaseService.getCampaignScreens(!!fullOrder.viaduct),
          PocketBaseService.getBundles(),
        ]);
        if (cancelled) return;
        setOrder(
          toCampaignOrderInput(fullOrder as unknown as Record<string, unknown>)
        );
        setScreens(
          screenRecords.map((r) => toCampaignScreen(r as Record<string, unknown>))
        );
        setBundles(bundleRecords);
        setLoading(false);
      } catch {
        if (!cancelled) {
          setError('Nepavyko užkrauti užsakymo skaičiuoklei.');
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  if (sessionLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 text-gray-600">
        Kraunama…
      </div>
    );
  }

  return (
    <CampaignCalculatorView
      mode="existing"
      initialOrder={order}
      screens={screens}
      bundles={bundles}
      loading={loading}
      error={error}
    />
  );
}
