import { describe, expect, it } from 'vitest';
import type { Order } from '@/types';
import { playScreenRevenueInputs } from '@/lib/play-screen-revenue';
import { calculateScreenRevenuesForPeriod, resolveRevenueAnalysisPeriod } from '@/lib/screen-revenue';

const order = (over: Partial<Order> & { rows?: Array<Record<string, string>> }): Order =>
  ({
    id: over.id || 'o1',
    client: 'Klientas',
    approved: true,
    from: '2026-11-01',
    to: '2026-11-30',
    final_price: 300,
    screens: (over.rows || []).map((r) => r.catalogId),
    updated: '2026-11-20T00:00:00Z',
    ...over,
    details: { plan: { screenRows: over.rows || [] } },
  }) as unknown as Order;

describe('playScreenRevenueInputs', () => {
  const period = resolveRevenueAnalysisPeriod('11', '2026');

  it('ima tik patvirtintus ir laikotarpį kertančius užsakymus', () => {
    const r = playScreenRevenueInputs(
      [
        order({ id: 'a', rows: [{ catalogId: 's1', name: 'Panorama' }] }),
        order({ id: 'b', approved: false, rows: [{ catalogId: 's1', name: 'Panorama' }] }),
        order({ id: 'c', from: '2026-12-01', to: '2026-12-10', rows: [{ catalogId: 's1', name: 'Panorama' }] }),
      ],
      period
    );
    expect(r.orders.map((o) => o.id)).toEqual(['a']);
  });

  it('ekranų vardai, miestai ir owneriai iš plano', () => {
    const r = playScreenRevenueInputs(
      [order({ rows: [{ catalogId: 's1', name: 'Panorama', city: 'Vilnius', owner: 'Piksel' }, { catalogId: 's2', name: 'Urmas' }] })],
      period
    );
    expect(r.screenNames.s1).toMatchObject({ name: 'Panorama', city: 'Vilnius' });
    expect(r.ownerByScreenId).toEqual({ s1: 'Piksel', s2: 'Nepriskirtas' });
  });

  it('su hub skaičiavimu: 300 € / 2 ekranai / visas lapkritis = po 150 €', () => {
    const r = playScreenRevenueInputs(
      [order({ rows: [{ catalogId: 's1', name: 'Panorama' }, { catalogId: 's2', name: 'Urmas' }] })],
      period
    );
    const rev = calculateScreenRevenuesForPeriod(r.orders, r.screenNames, period);
    expect(rev.map((x) => [x.screenName, Math.round(x.totalRevenue)])).toEqual([
      ['Panorama', 150],
      ['Urmas', 150],
    ]);
  });
});

describe('playScreenRevenueInputs — tas pats ekranas su skirtingais id', () => {
  const period = resolveRevenueAnalysisPeriod('11', '2026');
  const play = { name: 'Ateities', city: 'Vilnius', type: 'Video', owner: 'Piksel' };

  it('hub id sujungiamas su play katalogo id (vienas Ateities)', () => {
    const r = playScreenRevenueInputs(
      [
        order({ id: 'p1', rows: [{ catalogId: 'lt01042ateities', ...play }] }),
        order({ id: 'p2', rows: [{ catalogId: 'lt01042ateities', ...play }] }),
        order({ id: 'h1', rows: [{ catalogId: '9hq6y9i9l6s8802', ...play }] }),
      ],
      period
    );
    expect(Object.keys(r.screenNames)).toEqual(['lt01042ateities']);
    expect(r.orders.find((o) => o.id === 'h1')?.screens).toEqual(['lt01042ateities']);
    const rev = calculateScreenRevenuesForPeriod(r.orders, r.screenNames, period);
    expect(rev).toHaveLength(1);
    expect(Math.round(rev[0].totalRevenue)).toBe(900);
  });

  it('skirtingi ekranai tuo pačiu vardu (kitas owner/tipas) lieka atskiri', () => {
    const r = playScreenRevenueInputs(
      [
        order({ id: 'p1', rows: [{ catalogId: 'lt01042ateities', ...play }] }),
        order({ id: 'v1', rows: [{ catalogId: '641rcg36nnq3i9x', name: 'Ateities', city: 'Vilnius', type: 'Statinis', owner: 'Owexx' }] }),
      ],
      period
    );
    expect(Object.keys(r.screenNames).sort()).toEqual(['641rcg36nnq3i9x', 'lt01042ateities']);
  });
});
