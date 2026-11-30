import { describe, expect, it } from 'vitest';
import { gridDayIndexForDate } from '@/lib/device-schedule';
import type { PlayerCampaign } from '@/lib/player-devices';
import { planBarterSchedules, sliceMatchesCampaign } from '@/lib/barter-schedule';

const TUESDAY = '2026-11-03';
const NEXT_TUESDAY = '2026-11-10';

function paid(id: string, screen: string, from: string, to: string, hours: number[]): PlayerCampaign {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 17 }, () => false));
  const day = gridDayIndexForDate(TUESDAY);
  for (const hour of hours) grid[day][hour - 6] = true;
  return { id, client: id, from, to, screens: [screen], grid, published: true };
}

describe('barter schedule slices', () => {
  it('drops the barter from a full hour and brings it back when that order ends', () => {
    const campaigns = Array.from({ length: 10 }, (_, index) =>
      paid(`paid-${index}`, 'Ateities', TUESDAY, TUESDAY, [11])
    );
    const plan = planBarterSchedules({
      screens: [{ screenName: 'Ateities' }],
      campaigns,
      barters: [
        {
          id: 'test-barter',
          client: 'Biluva',
          from: TUESDAY,
          to: NEXT_TUESDAY,
          screenNames: ['Ateities'],
        },
      ],
    });

    expect(plan.unmatched).toEqual([]);
    expect(plan.slices).toHaveLength(2);
    const [fullWeek, later] = plan.slices;
    const tuesday = gridDayIndexForDate(TUESDAY);
    expect(fullWeek.from).toBe(TUESDAY);
    expect(fullWeek.to).toBe('2026-11-09');
    expect(fullWeek.grid[tuesday][11 - 6]).toBe(false);
    expect(fullWeek.grid[tuesday][10 - 6]).toBe(true);
    expect(later.from).toBe(NEXT_TUESDAY);
    expect(later.to).toBe(NEXT_TUESDAY);
    expect(later.grid[tuesday][11 - 6]).toBe(true);
    expect(fullWeek.screen).toBe('Ateities');
  });

  it('treats a hand-turned-off hour as free', () => {
    const campaigns = Array.from({ length: 10 }, (_, index) =>
      paid(`paid-${index}`, 'Ateities', TUESDAY, TUESDAY, [11])
    );
    const plan = planBarterSchedules({
      screens: [
        {
          screenName: 'Ateities',
          overrides: {
            [campaigns[0].id]: {
              __campaign__: { [TUESDAY]: { '11': 'off' } },
            },
          },
        },
      ],
      campaigns,
      barters: [{ id: 'test-barter', from: TUESDAY, to: TUESDAY, screenNames: ['Ateities'] }],
    });
    const tuesday = gridDayIndexForDate(TUESDAY);
    expect(plan.slices).toHaveLength(1);
    expect(plan.slices[0].grid[tuesday][11 - 6]).toBe(true);
  });

  it('keeps one slice when both Tuesdays have room', () => {
    const plan = planBarterSchedules({
      screens: [{ screenName: 'Ateities' }],
      campaigns: [],
      barters: [
        {
          id: 'test-barter',
          from: TUESDAY,
          to: NEXT_TUESDAY,
          screenNames: ['ateities'],
        },
      ],
    });
    expect(plan.slices).toHaveLength(1);
    expect(plan.slices[0].from).toBe(TUESDAY);
    expect(plan.slices[0].to).toBe(NEXT_TUESDAY);
    expect(plan.slices[0].screen).toBe('Ateities');
  });

  it('does not change another screen when only Ateities is full', () => {
    const campaigns = Array.from({ length: 10 }, (_, index) =>
      paid(`paid-${index}`, 'Ateities', TUESDAY, TUESDAY, [11])
    );
    const plan = planBarterSchedules({
      screens: [{ screenName: 'Ateities' }, { screenName: 'Medi' }],
      campaigns,
      barters: [
        {
          id: 'test-barter',
          from: TUESDAY,
          to: TUESDAY,
          screenNames: ['Ateities', 'Medi'],
        },
      ],
    });
    const tuesday = gridDayIndexForDate(TUESDAY);
    const ateitis = plan.slices.find((slice) => slice.screen === 'Ateities');
    const medi = plan.slices.find((slice) => slice.screen === 'Medi');
    expect(ateitis?.grid[tuesday][11 - 6]).toBe(false);
    expect(medi?.grid[tuesday][11 - 6]).toBe(true);
  });

  it('gives the last free seat to the earlier barter', () => {
    const campaigns = Array.from({ length: 9 }, (_, index) =>
      paid(`paid-${index}`, 'Ateities', TUESDAY, TUESDAY, [11])
    );
    const plan = planBarterSchedules({
      screens: [{ screenName: 'Ateities' }],
      campaigns,
      barters: [
        { id: 'test-2', from: TUESDAY, to: TUESDAY, screenNames: ['Ateities'] },
        { id: 'test-1', from: TUESDAY, to: TUESDAY, screenNames: ['Ateities'] },
      ],
    });
    const tuesday = gridDayIndexForDate(TUESDAY);
    const first = plan.slices.find((slice) => slice.orderId === 'test-1');
    const second = plan.slices.find((slice) => slice.orderId === 'test-2');
    expect(first?.grid[tuesday][11 - 6]).toBe(true);
    expect(second?.grid[tuesday][5]).toBe(false);
    expect(second?.grid[tuesday][10 - 6]).toBe(true);
  });

  it('ignores a draft that is not published and a screen the player does not know', () => {
    const hidden = paid('hidden', 'Ateities', TUESDAY, TUESDAY, [11]);
    hidden.published = false;
    const plan = planBarterSchedules({
      screens: [{ screenName: 'Ateities' }],
      campaigns: [
        hidden,
        ...Array.from({ length: 9 }, (_, index) => paid(`paid-${index}`, 'Ateities', TUESDAY, TUESDAY, [11])),
      ],
      barters: [
        {
          id: 'test-barter',
          from: TUESDAY,
          to: TUESDAY,
          screenNames: ['Ateities', 'Nėra tokio'],
        },
      ],
    });
    const tuesday = gridDayIndexForDate(TUESDAY);
    expect(plan.slices[0].grid[tuesday][11 - 6]).toBe(true);
    expect(plan.unmatched).toEqual([{ orderId: 'test-barter', screen: 'Nėra tokio' }]);
  });

  it('does not count an existing barter slice as a paid order', () => {
    const slice = paid('barter_test-old_ateities-1_2026-11-03', 'Ateities', TUESDAY, TUESDAY, [11]);
    const plan = planBarterSchedules({
      screens: [{ screenName: 'Ateities' }],
      campaigns: [
        slice,
        ...Array.from({ length: 9 }, (_, index) => paid(`paid-${index}`, 'Ateities', TUESDAY, TUESDAY, [11])),
      ],
      barters: [{ id: 'test-barter', from: TUESDAY, to: TUESDAY, screenNames: ['Ateities'] }],
    });
    const tuesday = gridDayIndexForDate(TUESDAY);
    expect(plan.slices[0].grid[tuesday][11 - 6]).toBe(true);
    expect(sliceMatchesCampaign(plan.slices[0], { ...plan.slices[0], published: true, screens: ['Ateities'] })).toBe(
      true
    );
  });
});
