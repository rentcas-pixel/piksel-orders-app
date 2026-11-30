import { describe, expect, it } from 'vitest';
import {
  classifyMediGrid,
  gridsEqual,
  mediGrid,
  orderWithGrid,
  planMediRebalance,
  type RebalanceCampaign,
} from '@/lib/medi-rebalance';

const full = () => Array.from({ length: 7 }, () => Array(17).fill(true));
const fromHours = (hours: number[]) =>
  Array.from({ length: 7 }, () => Array.from({ length: 17 }, (_, h) => hours.includes(6 + h)));

const campaign = (id: string, grid: boolean[][], screens = ['Compensa']): RebalanceCampaign => ({
  id,
  client: id,
  from: '2026-11-30',
  to: '2026-12-31',
  grid,
  screens,
  media: [{ id: `${id}-clip` }],
});

const TODAY = '2026-11-30';
const screens = [{ screenName: 'Compensa' }, { screenName: 'Panorama' }];

describe('classifyMediGrid', () => {
  it('atpažįsta abi skaičiuoklės Medi fazes', () => {
    expect(classifyMediGrid(mediGrid(0))?.kind).toBe('medi');
    const c = classifyMediGrid(mediGrid(1));
    expect(gridsEqual(c?.options[1], mediGrid(0))).toBe(true);
  });

  it('atpažįsta rankinį „kas 2 val.“ ir perstumia nepraradęs valandų', () => {
    const c = classifyMediGrid(fromHours([7, 9, 11, 13, 15, 17, 19]));
    expect(c?.kind).toBe('rankinis');
    const shifted = c!.options[1][0].map((v, h) => (v ? 6 + h : 0)).filter(Boolean);
    expect(shifted).toEqual([8, 10, 12, 14, 16, 18, 20]);
  });

  it('neliečia pilnų, Min ir gretimų valandų planų', () => {
    expect(classifyMediGrid(full())).toBeNull();
    expect(classifyMediGrid(fromHours([7, 10, 13, 16, 19]))).toBeNull(); // Min
    expect(classifyMediGrid(fromHours([7, 8, 10, 12, 14, 16, 17, 18]))).toBeNull(); // Citadele tipas
  });
});

describe('planMediRebalance', () => {
  it('du Medi tame pačiame ekrane — vienas perstumiamas', () => {
    const result = planMediRebalance({
      campaigns: [campaign('a', mediGrid(0)), campaign('b', mediGrid(0))],
      screens,
      today: TODAY,
    });
    expect(result.changes).toHaveLength(1);
    expect(result.costAfter).toBeLessThan(result.costBefore);
  });

  it('ką tik keliamo orderio nejudina', () => {
    const result = planMediRebalance({
      campaigns: [campaign('naujas', mediGrid(0)), campaign('senas', mediGrid(0))],
      screens,
      today: TODAY,
      fixedIds: ['naujas'],
    });
    expect(result.changes.map((c) => c.id)).toEqual(['senas']);
  });

  it('orderio su ateities forceOn/forceOff nejudina', () => {
    const result = planMediRebalance({
      campaigns: [campaign('a', mediGrid(0)), campaign('b', mediGrid(0))],
      screens: [
        {
          screenName: 'Compensa',
          overrides: {
            a: { 'a-clip': { '2026-12-01': { '7': 'on' } } },
            b: { 'b-clip': { '2026-11-01': { '7': 'on' } } }, // praeitis — netrukdo
          },
        },
      ],
      today: TODAY,
    });
    expect(result.lockedByOverrides).toEqual(['a']);
    expect(result.changes.map((c) => c.id)).toEqual(['b']);
  });

  it('jau subalansuotų neperstumia (nešokinėja)', () => {
    const result = planMediRebalance({
      campaigns: [campaign('a', mediGrid(0)), campaign('b', mediGrid(1))],
      screens,
      today: TODAY,
      minGain: 40,
    });
    expect(result.changes).toEqual([]);
  });

  it('ignoruoja remimą, viadukus, pasibaigusius ir nepublikuotus', () => {
    const result = planMediRebalance({
      campaigns: [
        campaign('barter_x', mediGrid(0)),
        { ...campaign('v', mediGrid(0)), viaduct: true },
        { ...campaign('old', mediGrid(0)), to: '2026-11-01' },
        { ...campaign('off', mediGrid(0)), published: false },
        campaign('a', mediGrid(0)),
      ],
      screens,
      today: TODAY,
    });
    expect(result.flexibleCount).toBe(1);
    expect(result.changes).toEqual([]);
  });

  it('fazę renka visiems orderio ekranams kartu', () => {
    // „platus“ eina per abu ekranus; Compensoje jau yra kitas f0, Panoramoje — f1.
    const result = planMediRebalance({
      campaigns: [
        campaign('platus', mediGrid(0), ['Compensa', 'Panorama']),
        campaign('c0', mediGrid(0), ['Compensa']),
        campaign('c0b', mediGrid(0), ['Compensa']),
        campaign('p1', mediGrid(1), ['Panorama']),
      ],
      screens,
      today: TODAY,
      fixedIds: ['c0', 'c0b', 'p1'],
    });
    // Perstūmus „platų“: Compensoje 2 vs 1, Panoramoje 1 vs 1 — geriau nei 3 vs 0 ir 1 vs 1.
    expect(result.changes.map((c) => c.id)).toEqual(['platus']);
  });
});

describe('orderWithGrid', () => {
  it('pakeičia abi grid vietas ir Live žymę', () => {
    const oldGrid = mediGrid(0);
    const newGrid = mediGrid(1);
    const oldJson = JSON.stringify(oldGrid);
    const order = {
      id: 'x',
      grid: oldGrid,
      details: {
        plan: { grid: oldGrid, intensity: 'Medi' },
        live: {
          status: 'live',
          publishedContentKey: `Klientas::2026-12-01::2026-12-31::${oldJson}::a,b`,
          publishedSnapshot: { gridKey: oldJson, client: 'Klientas' },
        },
      },
    };
    const next = orderWithGrid(order, newGrid);
    const newJson = JSON.stringify(newGrid);
    expect(next.grid).toEqual(newGrid);
    expect(next.details.plan.grid).toEqual(newGrid);
    expect(next.details.plan.intensity).toBe('Medi');
    expect(next.details.live.publishedContentKey).toBe(
      `Klientas::2026-12-01::2026-12-31::${newJson}::a,b`
    );
    expect(next.details.live.publishedSnapshot).toEqual({ gridKey: newJson, client: 'Klientas' });
    expect(order.grid).toBe(oldGrid); // originalas nepakeistas
  });
});
