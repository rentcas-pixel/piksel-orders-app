import { getCloudOrder } from '@/lib/play-cloud-store';
import { PocketBaseService } from '@/lib/pocketbase';
import type { Order } from '@/types';

function asOrder(value: Record<string, unknown>): Order {
  return value as unknown as Order;
}

/** Play testų užsakymas gyvena debesyje. Kiti — PocketBase. */
export async function loadPlayOrPocketOrder(orderId: string): Promise<Order> {
  const id = String(orderId || '').trim();
  if (!id) throw new Error('Trūksta užsakymo id');
  if (id.startsWith('test-')) {
    const cloud = await getCloudOrder(id);
    if (!cloud) throw new Error('Play užsakymas nerastas.');
    return asOrder(cloud);
  }
  try {
    return await PocketBaseService.getOrder(id);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (!message.includes('404')) throw error;
    const cloud = await getCloudOrder(id);
    if (cloud) return asOrder(cloud);
    throw error;
  }
}
