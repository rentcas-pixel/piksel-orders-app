import { syncTestOrdersFromCloud } from '@/lib/test-orders';

/**
 * Po Live įkėlimo / nuėmimo paprašo serverio perskirstyti Medi („kas 2 val.“) orderių valandas.
 * Niekada nemeta klaidos — Live jau įvyko, perskirstymas tik papildomas.
 * Grąžina trumpą pastabą arba tuščią eilutę.
 */
export async function rebalanceMediAfterLive(orderId?: string): Promise<string> {
  try {
    const response = await fetch('/api/play/rebalance-medi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: orderId || null }),
    });
    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      dryRun?: boolean;
      applied?: Array<{ client: string }>;
      proposed?: Array<{ client: string }>;
    };
    if (!response.ok || !data.ok) return '';
    if (data.dryRun) {
      if (data.proposed?.length) {
        console.info('[medi-rebalance] peržiūra (localhost nerašo):', data.proposed.map((c) => c.client));
      }
      return '';
    }
    const applied = data.applied || [];
    if (!applied.length) return '';
    // Kitų orderių grid pasikeitė debesyje — atnaujinam šios naršyklės kopijas.
    await syncTestOrdersFromCloud().catch(() => {});
    const names = applied.map((c) => c.client);
    return `Medi valandos perskirstytos: ${names.join(', ')}.`;
  } catch {
    return '';
  }
}
