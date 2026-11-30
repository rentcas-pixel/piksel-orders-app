import { describe, expect, it } from 'vitest';
import { clipIsAwaitingCloud, keepListedClips } from '@/lib/order-clips';

describe('keepListedClips', () => {
  it('negrąžina ką tik ištrinto klipo iš seno sąrašo', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(keepListedClips(rows, new Set(['b']))).toEqual([{ id: 'a' }, { id: 'c' }]);
  });

  it('palieka tą patį sąrašą, kai niekas netrinta', () => {
    const rows = [{ id: 'a' }];
    expect(keepListedClips(rows, new Set())).toBe(rows);
  });
});

describe('clipIsAwaitingCloud', () => {
  const now = Date.parse('2026-11-19T12:00:00.000Z');

  it('senas tik vietinis klipas nebelaukia debesies', () => {
    expect(
      clipIsAwaitingCloud({ createdAt: '2026-11-09T13:46:00.000Z' }, now)
    ).toBe(false);
    expect(
      clipIsAwaitingCloud({ createdAt: '2026-11-13T11:52:00.000Z' }, now)
    ).toBe(false);
  });

  it('ką tik įkeltas klipas dar laukia debesies', () => {
    expect(
      clipIsAwaitingCloud({ createdAt: '2026-11-19T11:55:00.000Z' }, now)
    ).toBe(true);
  });
});
