import { describe, expect, it } from 'vitest';
import { campaignIsNewerThanOrder } from '@/lib/test-orders';

describe('campaignIsNewerThanOrder', () => {
  it('senesnis kampanijos įrašas neperrašo pataisyto užsakymo', () => {
    expect(
      campaignIsNewerThanOrder({ updatedAt: '2026-11-25T09:13:22Z' }, { updated: '2026-11-25T21:20:31Z' })
    ).toBe(false);
  });
  it('naujesnis įrašas (klientas pakeitė per nuorodą) perrašo', () => {
    expect(
      campaignIsNewerThanOrder({ updatedAt: '2026-11-26T10:00:00Z' }, { updated: '2026-11-25T21:20:31Z' })
    ).toBe(true);
  });
  it('vienodas laikas — neperrašo', () => {
    expect(campaignIsNewerThanOrder({ updatedAt: '2026-11-25T10:00:00Z' }, { updated: '2026-11-25T10:00:00Z' })).toBe(false);
  });
  it('be įrašo laiko — neperrašo; užsakymas be laiko — perrašo', () => {
    expect(campaignIsNewerThanOrder({}, { updated: '2026-11-25T10:00:00Z' })).toBe(false);
    expect(campaignIsNewerThanOrder({ updatedAt: '2026-11-25T10:00:00Z' }, {})).toBe(true);
  });
});
