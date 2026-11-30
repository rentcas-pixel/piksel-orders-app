import { describe, expect, it } from 'vitest';
import {
  buildPlayAgencyKeys,
  collectPlayAgencyOrderIds,
  countPlayAgencyPeriodTabs,
  filterPlayAgencyOrders,
  listPlayAgencyOrdersPage,
  playInvoiceBelongsToAgency,
  playOrderBelongsToAgency,
} from '@/lib/play-agency-orders';
import type { AgencyListFilters } from '@/lib/agency-orders';
import type { Order } from '@/types';

const open = buildPlayAgencyKeys({ name: 'Open', pocketbase_values: ['Open', 'open', 'Open Agency'] });
const publicis = buildPlayAgencyKeys({ name: 'Publicis Groupe', pocketbase_values: ['Publicis Groupe'] });

const today = new Date(2026, 10, 30); // 2026-11-30

const allFilters: AgencyListFilters = { status: '', month: '', year: '', client: '', showStaleUnapproved: true };

function order(partial: Partial<Order> & { id: string }): Order {
  return {
    client: 'Klientas',
    agency: 'Open',
    invoice_id: '',
    approved: true,
    from: '2026-11-20',
    to: '2026-12-10',
    final_price: 100,
    updated: '2026-11-01',
    ...partial,
  } as Order;
}

describe('play agency matching', () => {
  it('matches only the exact agency name, ignoring case and spaces', () => {
    expect(playOrderBelongsToAgency('Open', open)).toBe(true);
    expect(playOrderBelongsToAgency('  open   agency ', open)).toBe(true);
    expect(playOrderBelongsToAgency('PUBLICIS GROUPE', publicis)).toBe(true);
    expect(playOrderBelongsToAgency('OpenX', open)).toBe(false);
    expect(playOrderBelongsToAgency('BPN', open)).toBe(false);
  });

  it('never shows orders without an agency', () => {
    for (const value of ['', '   ', null, undefined]) {
      expect(playOrderBelongsToAgency(value, open)).toBe(false);
    }
    expect(playOrderBelongsToAgency('-', open)).toBe(false);
  });

  it('does not let a broad search reveal other agencies', () => {
    const orders = [order({ id: 'a', agency: 'Open' }), order({ id: 'b', agency: 'BPN', client: 'Open' })];
    const result = filterPlayAgencyOrders(orders, {
      agencyKeys: open,
      searchQuery: 'open',
      filters: allFilters,
      periodTab: 'all',
      referenceDate: today,
    });
    expect(result.map((o) => o.id)).toEqual(['a']);
  });
});

describe('play agency filters', () => {
  const orders = [
    order({ id: 'cur', from: '2026-11-20', to: '2026-12-10' }),
    order({ id: 'fut', from: '2027-01-05', to: '2027-01-20' }),
    order({ id: 'past', from: '2026-10-01', to: '2026-10-15' }),
    order({ id: 'unapproved', approved: false, from: '2026-12-01', to: '2026-12-05' }),
    order({ id: 'bpn', agency: 'BPN' }),
  ];

  it('splits orders into period tabs', () => {
    const counts = countPlayAgencyPeriodTabs(orders, {
      agencyKeys: open,
      searchQuery: '',
      filters: allFilters,
      referenceDate: today,
    });
    expect(counts).toEqual({ all: 4, current: 1, future: 2, past: 1 });
  });

  it('respects split billing periods for the current tab', () => {
    const split = order({
      id: 'split',
      from: '2026-11-01',
      to: '2026-12-31',
      ...({ billingPeriods: [{ active_from: '2026-12-15', active_to: '2026-12-31' }] } as object),
    });
    const current = filterPlayAgencyOrders([split], {
      agencyKeys: open,
      searchQuery: '',
      filters: allFilters,
      periodTab: 'current',
      referenceDate: today,
    });
    const future = filterPlayAgencyOrders([split], {
      agencyKeys: open,
      searchQuery: '',
      filters: allFilters,
      periodTab: 'future',
      referenceDate: today,
    });
    expect(current).toHaveLength(0);
    expect(future).toHaveLength(1);
  });

  it('filters by approval status and month', () => {
    const approved = filterPlayAgencyOrders(orders, {
      agencyKeys: open,
      searchQuery: '',
      filters: { ...allFilters, status: 'taip', month: '01', year: '2027' },
      periodTab: 'all',
      referenceDate: today,
    });
    expect(approved.map((o) => o.id)).toEqual(['fut']);
  });

  it('sorts, paginates and returns only portal fields', () => {
    const withSecret = [
      order({ id: 'x', client: 'B', ...({ internalNote: 'slapta' } as object) }),
      order({ id: 'y', client: 'A' }),
    ];
    const page = listPlayAgencyOrdersPage(withSecret, {
      agencyKeys: open,
      searchQuery: '',
      filters: allFilters,
      periodTab: 'all',
      referenceDate: today,
      page: 1,
      perPage: 1,
      sort: 'client',
    });
    expect(page.totalItems).toBe(2);
    expect(page.totalPages).toBe(2);
    expect(page.items[0].id).toBe('y');
    const second = listPlayAgencyOrdersPage(withSecret, {
      agencyKeys: open,
      searchQuery: '',
      filters: allFilters,
      periodTab: 'all',
      referenceDate: today,
      page: 2,
      perPage: 1,
      sort: 'client',
    });
    expect(second.items[0].id).toBe('x');
    expect(second.items[0]).not.toHaveProperty('internalNote');
  });
});

describe('play agency invoices', () => {
  const orders = [
    order({ id: 'test-1', agency: 'Open' }),
    order({ id: 'test-hub-abc', agency: 'Open', details: { hubOrderId: 'pb123' } } as Partial<Order> & { id: string }),
    order({ id: 'test-2', agency: 'BPN' }),
  ];
  const ids = collectPlayAgencyOrderIds(orders, open);

  it('collects own Play ids and Hub original ids', () => {
    expect([...ids].sort()).toEqual(['pb123', 'test-1', 'test-hub-abc']);
  });

  it('shows only own invoices', () => {
    expect(playInvoiceBelongsToAgency({ order_id: 'test-1' }, [], ids, open)).toBe(true);
    expect(playInvoiceBelongsToAgency({ order_id: 'pb123' }, [], ids, open)).toBe(true);
    expect(playInvoiceBelongsToAgency({ order_id: 'combined-1' }, ['test-1'], ids, open)).toBe(true);
    expect(playInvoiceBelongsToAgency({ order_id: 'test-2', buyer_name: 'BPN' }, [], ids, open)).toBe(false);
    expect(playInvoiceBelongsToAgency({ order_id: 'x', buyer_name: 'open agency' }, [], ids, open)).toBe(true);
    expect(playInvoiceBelongsToAgency({ order_id: 'x', buyer_name: 'Open Media UAB' }, [], ids, open)).toBe(false);
  });
});

describe('agency invoice ids on list rows', () => {
  it('links Play id, Hub original id and combined lines, picking the newest', async () => {
    const { attachAgencyInvoiceIds } = await import('@/lib/play-agency-orders');
    const rows = [
      order({ id: 'test-1' }),
      order({ id: 'test-hub-5848', details: { hubOrderId: 'pb5848' } } as Partial<Order> & { id: string }),
      order({ id: 'test-3' }),
      order({ id: 'test-4' }),
    ];
    const invoices = [
      { id: 'inv-old', order_id: 'test-1', invoice_date: '2026-09-01' },
      { id: 'inv-new', order_id: 'test-1', invoice_date: '2026-10-01' },
      { id: 'inv-hub', order_id: 'pb5848', invoice_date: '2026-10-30' },
      { id: 'inv-comb', order_id: 'combined-x', invoice_date: '2026-11-01' },
    ];
    const lines = new Map([['inv-comb', ['test-3']]]);
    const result = attachAgencyInvoiceIds(rows, invoices, lines) as Array<Order & { agency_invoice_id?: string }>;
    expect(result.map((r) => r.agency_invoice_id)).toEqual(['inv-new', 'inv-hub', 'inv-comb', undefined]);
    expect(result.map((r) => r.invoice_issued)).toEqual([true, true, true, false]);
  });
});
