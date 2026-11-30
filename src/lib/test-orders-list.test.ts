import { describe, expect, it } from 'vitest';
import { isTestOrder, mergeCloudTestOrders, type TestOrder } from '@/lib/test-orders';

function order(partial: Partial<TestOrder> & Pick<TestOrder, 'id' | 'client'>): TestOrder {
  return {
    agency: 'Open',
    invoice_id: partial.id.replace(/^test-/, ''),
    approved: false,
    viaduct: false,
    from: '2026-09-21',
    to: '2026-09-27',
    media_received: false,
    final_price: 0,
    invoice_sent: false,
    updated: '2026-09-25T12:00:00.000Z',
    ...partial,
    details: { isTest: true, ...partial.details },
  };
}

describe('saved browser test orders', () => {
  it('keeps stored test rows, including priced client names', () => {
    for (const client of ['Radsybos', 'JYSK', 'Tele2-Pro', 'BRC autocentras', 'Polestar']) {
      expect(isTestOrder(order({ id: `test-${client}`, client, final_price: 100 }))).toBe(true);
    }
    expect(isTestOrder(order({ id: 'test-demo-3582', client: 'Circle K' }))).toBe(true);
    expect(isTestOrder({ id: 'pb-1', details: { isTest: false } })).toBe(false);
  });
});

describe('mergeCloudTestOrders', () => {
  it('keeps the newer copy and sends only local orders missing from the cloud', () => {
    const local = order({
      id: 'test-1',
      client: 'Vietinis',
      final_price: 10,
      updated: '2026-10-22T12:00:00.000Z',
    });
    const olderCloud = order({
      id: 'test-1',
      client: 'Senas',
      final_price: 1,
      updated: '2026-10-22T08:00:00.000Z',
    });
    const onlyCloud = order({
      id: 'test-2',
      client: 'Debesis',
      final_price: 20,
      updated: '2026-10-22T11:00:00.000Z',
    });
    const onlyLocal = order({
      id: 'test-3',
      client: 'Tik cia',
      final_price: 30,
      updated: '2026-10-22T11:30:00.000Z',
    });
    const demo = order({ id: 'test-demo-1', client: 'Circle K', updated: '2026-10-22T11:30:00.000Z' });
    const { merged, push } = mergeCloudTestOrders(
      [local, onlyLocal, demo],
      [olderCloud, onlyCloud]
    );
    expect(merged.map((item) => item.client)).toEqual(['Vietinis', 'Tik cia', 'Debesis']);
    expect(push.map((item) => item.id)).toEqual(['test-1', 'test-3']);
    expect(merged.find((item) => item.id === 'test-1')?.final_price).toBe(10);
  });

  it('drops deleted orders and does not send them back', () => {
    const kept = order({ id: 'test-1', client: 'Judu', updated: '2026-10-22T12:00:00.000Z' });
    const gone = order({ id: 'test-old', client: 'IKEA', updated: '2026-07-24T07:00:00.000Z' });
    const { merged, push } = mergeCloudTestOrders([kept, gone], [kept, gone], ['test-old']);
    expect(merged.map((item) => item.id)).toEqual(['test-1']);
    expect(push).toEqual([]);
  });
});
