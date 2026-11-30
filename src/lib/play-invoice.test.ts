import { describe, expect, it } from 'vitest';
import { isPlayIssuedInvoice, isPlayNativeOrderId } from '@/lib/play-invoice';

describe('play invoice order ids', () => {
  it('treats a Play order as invoiceable', () => {
    expect(isPlayNativeOrderId('test-1730000000000')).toBe(true);
  });

  it('leaves Hub copies and Hub orders out of the Play invoice list', () => {
    expect(isPlayNativeOrderId('test-hub-5354')).toBe(false);
    expect(isPlayNativeOrderId('test-demo-3612')).toBe(false);
    expect(isPlayNativeOrderId('3zze4235z8373or')).toBe(false);
    expect(isPlayIssuedInvoice({ order_id: 'test-1730000000000' })).toBe(true);
    expect(isPlayIssuedInvoice({ order_id: '3zze4235z8373or' })).toBe(false);
  });
});
